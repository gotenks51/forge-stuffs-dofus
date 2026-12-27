"""Solveur exact pour une demande envoyée depuis le site (toute classe, tout niveau).

Usage : python3 reqsolve.py demande.json > solution.json
Demande : { cls, level, elements:[...], cells, mode:'pvp'|'pvm', goal:'bal'|'dmg'|'pou'|'ehp'|'sag'|'pp',
            w, minpa, minpm, minpo, exos, xpa, xpm, xpo, roll, rare, excluded:[ids] }
exos : 'auto' (choisis par le solveur) | 'none' | 'main' (xpa, xpm, xpo : 0 ou 1).
Formules identiques à site/core.js. Étapes : dégâts max et survie max (références), puis
l'objectif demandé, résolu exactement par CP-SAT sur une linéarisation recentrée deux fois,
puis affiné sur le score réel par recherche locale.
"""
import json, math, os, sys, time
from ortools.sat.python import cp_model

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = json.load(open(os.path.join(ROOT, 'web', 'db.json'), encoding='utf-8'))
ITEMS = {i['id']: i for i in DB['items']}
SETS = {int(k): v for k, v in DB['sets'].items()}
_SP = os.path.join(ROOT, 'web', 'spells.json')
SPELLS = json.load(open(_SP, encoding='utf-8')) if os.path.exists(_SP) else None
M = dict(PARCHO=100, BASE_PER_PA=11.0, PA_PER_CAST=3.5, SPELL_CRIT=15, CRIT_BASE_BONUS=0.2,
         PM_BONUS=0.08, PM_CAP=6, RES_CAP=50, HIT_REF=400, K_RPOU=0.5, K_RCRI=0.5, PVP_RES=30,
         FIGHT_T=4, ATK_PVM=0.7, LEAVE=0.25, OPP_RET=100, OPP_TAC=50)
# effets spéciaux des Dofus (même table que DOFUS_FX dans core.js) : un bit par Dofus dans t['_dfx']
DOFUS_FX = [694, 737, 739, 972, 6980, 7112, 7114, 7115, 7754, 8698, 17078, 18043, 19398, 19629, 20286, 20987, 23408,
            26066, 29136, 34577]
FXBIT = {i: 1 << k for k, i in enumerate(DOFUS_FX)}
RESK = {'Terre': ('rT', 'fT'), 'Feu': ('rF', 'fF'), 'Eau': ('rE', 'fE'), 'Air': ('rA', 'fA'), 'Neutre': ('rN', 'fN')}
EL = {'Terre': ('for', 'doT'), 'Feu': ('int', 'doF'), 'Eau': ('cha', 'doE'), 'Air': ('agi', 'doA')}
COND = {'PA': 'pa', 'PM': 'pm', 'Force': 'for', 'Intelligence': 'int', 'Chance': 'cha', 'Agilité': 'agi',
        'Vitalité': 'vit', 'Sagesse': 'sag'}
LIMIT = {'hat': 1, 'cape': 1, 'amu': 1, 'belt': 1, 'boots': 1, 'weapon': 1, 'shield': 1, 'pet': 1, 'ring': 2, 'dofus': 6}
RES, FIX = ('rT', 'rF', 'rE', 'rA', 'rN'), ('fT', 'fF', 'fE', 'fA', 'fN')
SLOTS = [('hat', 'hat'), ('cape', 'cape'), ('amu', 'amu'), ('belt', 'belt'), ('ring1', 'ring'), ('ring2', 'ring'),
         ('boots', 'boots'), ('weapon', 'weapon'), ('shield', 'shield'), ('pet', 'pet'), ('d1', 'dofus'),
         ('d2', 'dofus'), ('d3', 'dofus'), ('d4', 'dofus'), ('d5', 'dofus'), ('d6', 'dofus')]


def elem_points(p):
    s = 0
    for width, cost in ((100, 1), (100, 2), (100, 3), (10 ** 9, 4)):
        use = min(width, p // cost)
        s += use
        p -= use * cost
        if p < cost:
            break
    return s


def els(R):
    return R['elements'] or ['Terre']


CARACS = ('vit', 'sag', 'for', 'int', 'cha', 'agi')


def stat_cost(k, v):
    v = max(0, int(v or 0))
    if k == 'vit':
        return v
    if k == 'sag':
        return 3 * v
    c = 0
    for width, cost in ((100, 1), (100, 2), (100, 3), (10 ** 9, 4)):
        u = min(width, v)
        c += u * cost
        v -= u
        if not v:
            break
    return c


def auto_base(R):
    # tout dans les éléments ; avec R['_cap'] (R['pts'] = 'best') : chaque élément s'arrête à _cap, le reste en Vitalité
    b = {k: 0 for k in CARACS}
    tot = 5 * (R['level'] - 1)
    share = tot // len(els(R))
    cap = R.get('_cap')
    for e in els(R):
        b[EL[e][0]] += elem_points(share) if cap is None else min(cap, elem_points(share))
    if cap is not None:
        b['vit'] = max(0, tot - sum(stat_cost(k, b[k]) for k in CARACS))
    return b


def cap_list(R):
    full = elem_points(5 * (R['level'] - 1) // len(els(R)))
    return [None] + [c for c in (300, 200, 100, 0) if c < full]


def cap_auto(R):
    return R.get('pts') == 'best' and not R.get('base') and not R.get('_capFixed')


def points_base(R):
    # valeurs obtenues avec les points de caractéristique : répartition manuelle (R['base']) ou auto
    if R.get('base'):
        return {k: max(0, int(R['base'].get(k) or 0)) for k in CARACS}
    return auto_base(R)


def parcho_of(R, k):
    p = R.get('parcho') or {}
    return M['PARCHO'] if p.get(k) is None else max(0, min(M['PARCHO'], int(p[k])))


def base(R):
    b = {k: 0 for k in DB['stats']}
    b['pa'] = 7 if R['level'] >= 100 else 6
    b['pm'] = 3
    P = points_base(R)
    for k in CARACS:
        b[k] = parcho_of(R, k) + P[k]
    return b


def ival(e, roll):
    # comme Math.round en JS : 0,5 arrondi vers le haut (round() de Python arrondit au pair)
    # jets : 'max' parfaits, 'good' bons jets (80 % de la fourchette), 'avg' moyens
    if roll == 'avg':
        return math.floor((e[1] + e[2]) / 2 + 0.5)
    if roll == 'good':
        return math.floor((2 * e[1] + 8 * e[2]) / 10 + 0.5)
    return e[2]


# ---------- exos (même règles que web/core.js) ----------
CAP = {'pa': 12, 'pm': 6, 'po': 6}
EXO = ('pa', 'pm', 'po')
FORGE = {'hat', 'cape', 'amu', 'belt', 'boots', 'ring', 'weapon', 'shield'}
NOEXO = {'pa': 0, 'pm': 0, 'po': 0}
EXO_SETS = [dict(pa=a, pm=b, po=c) for a, b, c in
            ((1, 1, 1), (1, 1, 0), (1, 0, 1), (0, 1, 1), (1, 0, 0), (0, 1, 0), (0, 0, 1), (0, 0, 0))]


def item_lines(it, R):
    """Lignes d'un objet : jets (R['roll']) puis l'exemplaire de l'utilisateur R['ov'][id] = {stat: valeur}
    (jet réglé ou ligne ajoutée en forgemagie) ; PA, PM et PO restent aux exos. Même code que itemLines en JS."""
    ov = (R.get('ov') or {}).get(str(it['id']))
    if not ov:
        return [(e[0], ival(e, R['roll'])) for e in it['fx']]
    out, seen = [], set()
    for e in it['fx']:
        k = e[0]
        if k in ov and k not in EXO:
            if k not in seen:
                out.append((k, int(float(ov[k] or 0))))
                seen.add(k)
        else:
            out.append((k, ival(e, R['roll'])))
    for k, v in ov.items():
        if k != 'x' and k not in seen and k not in EXO and not any(e[0] == k for e in it['fx']):
            out.append((k, int(float(v or 0))))
    return out


def can_exo(it, k):
    return it['slot'] in FORGE and not any(e[0] == k for e in it['fx'])


def fixed_exo(it, R):
    """Exo déjà présent sur l'exemplaire de l'utilisateur (R['ov'][id]['x']) ; même règle que fixedExo en JS."""
    o = (R.get('ov') or {}).get(str(it['id'])) if R else None
    k = o.get('x') if o else None
    return k if k in EXO and can_exo(it, k) else None


def exo_assign(ids, want, R=None):
    out, used = {}, set()
    for i in ids:
        k = fixed_exo(ITEMS[i], R)
        if k and want.get(k) and k not in out:
            out[k] = i
            used.add(i)
    for i in ids:
        if fixed_exo(ITEMS[i], R):
            used.add(i)
    need = [k for k in EXO if want.get(k) and k not in out]

    def go(j):
        if j == len(need):
            return True
        for i in ids:
            if i not in used and can_exo(ITEMS[i], need[j]):
                used.add(i)
                out[need[j]] = i
                if go(j + 1):
                    return True
                used.discard(i)
        return False
    return out if go(0) else None


def exo_mask(it):
    if it['slot'] not in FORGE:
        return 0
    return sum(1 << j for j, k in enumerate(EXO) if not any(e[0] == k for e in it['fx']))


def exo_feasible(masks, x):
    want = (1 if x['pa'] else 0) | (2 if x['pm'] else 0) | (4 if x['po'] else 0)
    for S in range(1, 8):
        if S & want != S:
            continue
        need = (S & 1) + (S >> 1 & 1) + (S >> 2 & 1)
        if sum(1 for m in masks if m & S) < need:
            return False
    return True


def maximal(ok):
    return [x for x in ok if not any(y is not x and all(y[k] >= x[k] for k in EXO) for y in ok)]


def cond_pa_pm(n):
    if not n:
        return False
    if n[0] in ('and', 'or'):
        return any(cond_pa_pm(c) for c in n[1])
    return n[0] in ('PA', 'PM')


def exo_candidates(ids, R):
    mode = R.get('exos') or 'auto'
    F = dict(NOEXO)
    free = []
    for i in ids:
        k = fixed_exo(ITEMS[i], R)
        if k:
            F[k] = 1
        else:
            free.append(i)

    def or_f(x):
        return {k: x[k] | F[k] for k in EXO}
    if mode == 'none':
        return [F]
    if mode == 'main':
        return [or_f(dict(pa=1 if R.get('xpa') else 0, pm=1 if R.get('xpm') else 0, po=1 if R.get('xpo') else 0))]
    masks = [exo_mask(ITEMS[i]) for i in free]
    out, seen = [], set()
    for x in EXO_SETS:
        y = {k: 0 if F[k] else x[k] for k in EXO}
        if not exo_feasible(masks, y):
            continue
        z = or_f(y)
        key = z['pa'] + 2 * z['pm'] + 4 * z['po']
        if key not in seen:
            seen.add(key)
            out.append(z)
    return out


def totals(ids, R, exo=NOEXO):
    t = base(R)
    its = [ITEMS[i] for i in ids]
    t['_wid'] = 0
    t['_dfx'] = 0
    for it in its:
        for k, v in item_lines(it, R):
            t[k] = t.get(k, 0) + v
        if it['slot'] == 'weapon':
            t['_wid'] = it['id']
        t['_dfx'] |= FXBIT.get(it['id'], 0)
    cnt = {}
    for it in its:
        if it['set'] in SETS:
            cnt[it['set']] = cnt.get(it['set'], 0) + 1
    sb = 0
    for s, c in cnt.items():
        for code, v in SETS[s]['b'].get(str(c), []):
            t[code] = t.get(code, 0) + v
        sb += 1 if c >= 2 else 0   # règle 3.7 : nombre de panoplies qui donnent un bonus
    over = {}
    for k in EXO:
        t[k] = t.get(k, 0) + exo.get(k, 0)
        if t[k] > CAP[k]:
            over[k] = t[k] - CAP[k]
            t[k] = CAP[k]
    t['_exo'] = exo
    t['_over'] = over
    t['_sb'] = sb
    return t


def cond_ok(n, t):
    if n is None:
        return True
    if n[0] in ('and', 'or'):
        r = [cond_ok(c, t) for c in n[1]]
        return all(r) if n[0] == 'and' else any(r)
    name, op, v = n
    if name == 'Bonus de panoplies':
        x = t['_sb']
    elif name in COND:
        x = t[COND[name]]
    else:
        return name in ('Être abonné', 'Kamas')
    return {'<': x < v, '>': x > v, '=': x == v}[op]


def usable(n):
    if n is None:
        return True
    if n[0] == 'and':
        return all(usable(c) for c in n[1])
    if n[0] == 'or':
        return any(usable(c) for c in n[1])
    return n[0] in COND or n[0] in ('Bonus de panoplies', 'Être abonné', 'Kamas')


def errors(ids, t, R):
    errs, by = [], {}
    ex = t.get('_exo') or NOEXO
    if any(ex.get(k) for k in EXO) and exo_assign(ids, ex, R) is None:
        errs.append('exos')
    for i in ids:
        it = ITEMS[i]
        by.setdefault(it['slot'], []).append(i)
        if not cond_ok(it.get('cond'), t):
            errs.append(it['n'])
        if it['lvl'] > R['level']:
            errs.append(it['n'] + ' niveau')
    for s, l in by.items():
        if len(l) > LIMIT[s] or len(set(l)) != len(l):
            errs.append(s)
    return errs


# ---------- sorts de la classe (même code que web/core.js) ----------
H = 4
ELSTAT = {'N': 'for', 'T': 'for', 'F': 'int', 'E': 'cha', 'A': 'agi'}
ELDOM = {'N': 'doN', 'T': 'doT', 'F': 'doF', 'E': 'doE', 'A': 'doA'}
EL_CODE = {'Terre': 'T', 'Feu': 'F', 'Eau': 'E', 'Air': 'A'}
_spell_cache = {}


def grade_at(s, level):
    g = None
    for x in s['g']:
        if x['l'] <= level:
            g = x
    return g


def class_spells(R):
    if not SPELLS or R.get('model') == 'generique':
        return None
    lst = SPELLS['classes'].get(str(R.get('cls', 8)))
    if not lst:
        return None
    es = [EL_CODE[e] for e in els(R)]
    push_on = (R.get('cells') or 0) > 0
    key = (R.get('cls', 8), R['level'], ''.join(es), push_on)
    if key in _spell_cache:
        return _spell_cache[key]
    ok = set(es) | {'B'}
    if 'T' in es:
        ok.add('N')
    out = []
    for s in lst:
        g = grade_at(s, R['level'])
        # sorts à dégâts dans ces éléments ; avec la poussée, aussi les sorts qui poussent sans dégâts
        if not g or g['pa'] < 1 or not (g['d'] or (push_on and g.get('pou'))) or not all(l[0] in ok for l in g['d']):
            continue
        out.append({'id': s['id'], 'grp': min(s['id'], s['var']) if s.get('var') else s['id'], 'g': g,
                    'melee': g['po'][1] <= 1})
    _spell_cache[key] = out or None
    return _spell_cache[key]


def best_el(t):
    b, v = 'T', t['for']
    for e, k in (('F', 'int'), ('E', 'cha'), ('A', 'agi')):
        if t[k] > v:
            v, b = t[k], e
    return b


def line_val(t, el, jet, crit, melee, tg, weapon=False):
    if el == 'B':
        el = best_el(t)
    x = jet * max(0, 100 + t[ELSTAT[el]] + t['pui']) / 100 + t['do'] + t[ELDOM[el]] + (t['doCri'] if crit else 0)
    x = x * max(0, 100 + (t['dArm'] if weapon else t['dSort'])) / 100 * max(0, 100 + (t['dMel'] if melee else t['dDist'])) / 100
    if tg:
        x = (x - tg['fix']) * (100 - tg['res']) / 100
    return max(0, x)


def crit_chance(t, g):
    return min(1, max(0, (g['cc'] + t['cri']) / 100)) if g['cc'] else 0


def cast_value(t, sp, tg):
    g = sp['g']
    c = crit_chance(t, g)
    n = k = 0
    for l in g['d']:
        n += l[3] * line_val(t, l[0], (l[1] + l[2]) / 2, False, sp['melee'], tg, sp.get('weapon', False))
    for l in g['c']:
        k += l[3] * line_val(t, l[0], (l[1] + l[2]) / 2, True, sp['melee'], tg, sp.get('weapon', False))
    return (1 - c) * n + c * k


def push_frac(R):
    return max(0, min(8, R.get('cells') or 0)) / 8


def elem_k(R):
    """PvP : l'adversaire a des résistances %, qui réduisent les dégâts élémentaires mais pas la poussée."""
    return 1 - M['PVP_RES'] / 100 if R.get('mode') == 'pvp' else 1


def push_value(t, sp, R):
    """Poussée d'un lancer contre un obstacle : (niveau/2 + 32 + do pou) × cases / 4 × part des poussées bloquées."""
    pou = sp['g'].get('pou') or 0
    return pou * max(0, R['level'] / 2 + 32 + t['doPou']) / 4 * push_frac(R) if pou else 0


def max_casts(g, pa):
    per = min(g['lt'] or 10 ** 9, g['lc'] or 10 ** 9)
    by_pa = H * pa // g['pa']
    if g['cd'] > 0:
        n = math.ceil(max(0, H - g['ic0']) / g['cd']) * (1 if per >= 10 ** 9 else per)
    else:
        n = by_pa if per >= 10 ** 9 else max(0, H - g['ic0']) * per
    return min(n, by_pa)


_wsp = {}


def weapon_spell(wid):
    """Coups de l'arme (CAC) comme un sort de plus : même règles que weaponSpell en JS."""
    if wid in _wsp:
        return _wsp[wid]
    it = ITEMS.get(wid)
    w = it.get('w') if it else None
    lines = [l for l in (w.get('dmg') or []) if l[3] != 's'] if w and (w.get('pa') or 0) >= 1 else []
    cb = (w or {}).get('cb') or 0
    _wsp[wid] = None if not lines else {
        'id': 'w%d' % wid, 'grp': 'w', 'weapon': True, 'melee': (w['po'][1] if w.get('po') else 1) <= 1,
        'g': {'pa': w['pa'], 'cc': w.get('cc') or 0, 'lt': w.get('nb') or 1, 'lc': 0, 'cd': 0, 'ic0': 0,
              'd': [[l[0], l[1], l[2], 1] for l in lines], 'c': [[l[0], l[1] + cb, l[2] + cb, 1] for l in lines]}}
    return _wsp[wid]


def rotation(t, R, tg=None):
    """Meilleure suite de sorts (et coups d'arme) sur H tours (sac à dos à choix multiples, une variante par paire)."""
    L = class_spells(R)
    if not L:
        return None
    W = weapon_spell(t['_wid']) if t.get('_wid') else None
    if W:
        L = L + [W]
    pa = max(1, min(30, t['pa']))
    C = H * pa
    kE = 1 if tg else elem_k(R)
    groups, gi = [], {}
    for sp in L:
        if sp['grp'] not in gi:
            gi[sp['grp']] = len(groups)
            groups.append([])
        groups[gi[sp['grp']]].append(sp)
    dp = [0] * (C + 1)
    pp = [0] * (C + 1)   # part de poussée de la meilleure suite (même choix que rotationValue en JS)
    for grp in groups:
        best = [-1] * (C + 1)
        bp = [0] * (C + 1)
        for sp in grp:
            u = push_value(t, sp, R)
            v, m = cast_value(t, sp, tg) * kE + u, max_casts(sp['g'], pa)
            for k in range(1, m + 1):
                w = k * sp['g']['pa']
                if w > C:
                    break
                if k * v > best[w]:
                    best[w] = k * v
                    bp[w] = k * u
        items = [(w, b, bp[w]) for w, b in enumerate(best) if b >= 0]
        nd, np_ = dp[:], pp[:]
        for c in range(1, C + 1):
            m, mp = dp[c], pp[c]
            for w, b, u in items:
                if w > c:
                    break
                v = dp[c - w] + b
                if v > m:
                    m, mp = v, pp[c - w] + u
            nd[c], np_[c] = m, mp
        dp, pp = nd, np_
    return dp[C] / H, pp[C] / H


DMG_KEYS = ('pa', 'for', 'int', 'cha', 'agi', 'pui', 'do', 'doN', 'doT', 'doF', 'doE', 'doA', 'doCri', 'cri', 'dSort',
            'dMel', 'dDist', 'dArm', 'doPou', '_wid')
_dpt_memo = {}


def spell_dpt(t, R):
    """Dégâts par tour des sorts, mémorisés : seules les stats de DMG_KEYS comptent."""
    if not class_spells(R):
        return None
    key = (R.get('cls', 8), R['level'], tuple(R['elements']), R.get('cells') or 0, R.get('mode')) + tuple(t.get(k, 0) for k in DMG_KEYS)
    v = _dpt_memo.get(key)
    if v is None:
        if len(_dpt_memo) > 200000:
            _dpt_memo.clear()
        v = _dpt_memo[key] = rotation(t, R)
    return v


_melee_cache = {}


def class_melee(R):
    L = class_spells(R)
    if not L:
        return 0.5
    key = (R.get('cls', 8), R['level'], ''.join(R['elements']), R.get('cells'))
    if key not in _melee_cache:
        _melee_cache[key] = math.floor(sum(1 for sp in L if sp['g']['po'][1] <= 2) / len(L) * 100 + 0.5) / 100
    return _melee_cache[key]


def opp_of(R):
    o = R.get('opp') or {}
    return {'cls': int(o.get('cls') or 0), 'ret': M['OPP_RET'] if o.get('ret') is None else float(o['ret']),
            'tac': M['OPP_TAC'] if o.get('tac') is None else float(o['tac']), 'el': o.get('el') or []}


def removal_att(R):
    if R.get('mode') != 'pvp':
        return [0, 0]
    o, rem = opp_of(R), (SPELLS or {}).get('rem') or {}
    if o['cls'] and str(o['cls']) in rem:
        return rem[str(o['cls'])]
    return [1, 1]


def lost_pts(att, ret, esq, mx):
    if att <= 0 or mx <= 0:
        return 0
    L, a = 0.0, att
    while a > 1e-9:
        q = min(1, a)
        p = min(0.9, max(0.1, 0.5 * ret / max(1, esq) * max(0, mx - L) / mx))
        L += q * p
        a -= q
    return min(L, mx)


def fight(t, R):
    """Effets des Dofus et adversaire (même calcul que fight dans core.js)."""
    pvp, o, lvl, T = R.get('mode') == 'pvp', opp_of(R), R['level'], M['FIGHT_T']
    a = 1 if pvp else M['ATK_PVM']
    c = class_melee(R)
    d = t.get('_dfx', 0)
    has = lambda i: d & FXBIT[i]
    F = dict(dMul=0, dDo=0, dPui=0, paB=0, pmB=0, hpFlat=0, hpPct=0, ehpMul=1, esqPA=0, esqPM=0, fui=0, tac=0, src=False)
    rem = removal_att(R)
    if d:
        casts = max(1, t['pa'] / M['PA_PER_CAST'])
        crit = min(1, (M['SPELL_CRIT'] + t['cri']) / 100)
        if has(694): F['dMul'] += 0.05 * a
        if has(737): F['hpFlat'] += lvl * c * T
        if has(739): F['dMul'] += min(10, crit * casts * 2) / 100
        if has(972):
            if rem[0] > 0 and rem[0] >= rem[1]: F['esqPA'] += 25
            elif rem[1] > 0: F['esqPM'] += 25
        if has(6980):
            F['dMul'] += 0.10 * (1 - a)
            F['tac'] += 20 * a
        if has(7112): F['dDo'] += 20 * (1 - 1 / casts)
        if has(7114): F['dMul'] += 0.10 * min(c, 1 - c)
        if has(7115): F['ehpMul'] /= 0.9
        if has(7754):
            F['paB'] += 1 - a
            F['fui'] += 20 * a
        if has(8698): F['dMul'] += 0.05
        if has(17078): F['hpPct'] += 0.10
        if has(18043):
            F['paB'] += c
            F['pmB'] += 1 - c
        if has(19398): F['hpFlat'] += lvl * 0.5 * T * (1 if pvp else 0.5)
        if has(19629): F['hpPct'] += 0.20
        if has(20286):
            F['hpPct'] += 0.30
            F['dMul'] += 0.025
        if has(20987): F['hpFlat'] += 0.35 * lvl * c * 0.5 * T
        if has(23408): F['hpFlat'] += lvl * min(5, T)
        if has(26066):
            F['dPui'] += 60 if (R.get('cells') or 0) > 0 else 25
            F['hpFlat'] += lvl * T * min(1, rem[1] / 3)
        if has(29136): F['dPui'] += 8 * min(t['pm'], 3) * 2
        if has(34577): F['src'] = True
    F['lostPA'] = lost_pts(rem[0], o['ret'], game_stat(t, 'esqPA') + F['esqPA'], t['pa'] + F['paB'])
    F['lostPM'] = lost_pts(rem[1], o['ret'], game_stat(t, 'esqPM') + F['esqPM'], t['pm'] + F['pmB'])
    F['leave'] = M['LEAVE'] * (1 - min(1, max(0, (game_stat(t, 'fui') + F['fui'] + 2) / (2 * (o['tac'] + 2))))) if pvp else 0
    return F


def score(t, R):
    F = fight(t, R)
    if F['dDo'] or F['dPui']:
        t = dict(t, do=t['do'] + F['dDo'], pui=t['pui'] + F['dPui'])
    c = min(1, (M['SPELL_CRIT'] + t['cri']) / 100)
    rot = spell_dpt(t, R)   # (dégâts par tour, dont poussée) ou None
    elem = 0
    if rot is not None:
        elem, push = rot[0] - rot[1], rot[1]
    else:
        for e in els(R):
            ch, dom = EL[e]
            elem += t['pa'] * M['BASE_PER_PA'] * (100 + t[ch] + t['pui']) / 100 * (1 + M['CRIT_BASE_BONUS'] * c) \
                + t['pa'] / M['PA_PER_CAST'] * (t['do'] + t[dom] + c * t['doCri'])
        # modèle générique : cases bloquées par tour ; avec les sorts, la poussée vient des sorts qui poussent
        elem = elem / len(els(R)) * elem_k(R)
        push = (R['level'] / 2 + 32 + t['doPou']) * R['cells'] / 4
    pa_eff = max(0, t['pa'] + F['paB'] - F['lostPA'])
    pm_eff = max(0, t['pm'] + F['pmB'] - F['lostPM'])
    kD = pa_eff / max(1, t['pa']) * (1 - F['leave']) * (1 + F['dMul'])
    pmf = 1 + M['PM_BONUS'] * (min(pm_eff * (1 - F['leave']), M['PM_CAP']) - 5)
    hp = 50 + 5 * R['level'] + t['vit']
    oel = opp_elems(R)
    r = sum(min(M['RES_CAP'], t[RESK[e][0]]) for e in oel) / (100 * len(oel))
    f = sum(t[RESK[e][1]] for e in oel) / len(oel) / M['HIT_REF']
    mit = 1 / max(0.05, 1 - r - f)
    if F['src']:
        mit = 0.5 * mit + 0.5 / max(0.05, 1 - min(0.95, r + 0.3) - f)
    hp_e = hp * (1 + F['hpPct']) + F['hpFlat']
    ehp = hp_e * mit * F['ehpMul'] + M['K_RPOU'] * t['rPou'] + M['K_RCRI'] * t['rCri']
    # dv : valeur des dégâts pour l'optimiseur (= la somme, comme en JS ; minimum de do pou : R['minpou'])
    dmg = dv = (elem + push) * pmf * kD
    return dict(dmg=dmg, dv=dv, elem=elem * pmf * kD, push=push * pmf * kD, ehp=ehp, hp=hp, res=r * 100)


def opp_elems(R):
    o = opp_of(R)
    return o['el'] if R.get('mode') == 'pvp' and o['el'] else ['Terre', 'Feu', 'Eau', 'Air', 'Neutre']


def objective(ids, R, goal, refs, fast=False):
    """Valeur d'un stuff avec les meilleurs exos possibles (même choix que evalStuff en JS)."""
    if not fast and cap_auto(R):   # répartition des points choisie par le site : meilleur palier (même code qu'en JS)
        best = None
        for c in cap_list(R):
            r = objective(ids, dict(R, _cap=c, _capFixed=True), goal, refs)
            if best is None or r[0] > best[0] + 1e-12:
                best = r
                best[2]['_cap'] = c
        return best
    allc = exo_candidates(ids, R)

    def try_all(lst):
        best = None
        for exo in lst:
            r = objective1(ids, R, goal, refs, exo)
            if best is None or r[0] > best[0] + 1e-12:
                best = r
        return best
    top = maximal(allc)
    best = try_all(top)
    if len(allc) > len(top) and any(cond_pa_pm(ITEMS[i].get('cond')) and not cond_ok(ITEMS[i].get('cond'), best[2])
                                    for i in ids):
        best = try_all(allc)
    # exos inutiles retirés (auto) : gardés seulement s'ils améliorent le score (même code que evalStuff en JS)
    if not fast and (R.get('exos') or 'auto') == 'auto':
        for k in EXO:
            if not best[2]['_exo'][k] or any(fixed_exo(ITEMS[i], R) == k for i in ids):
                continue   # l'exo d'un exemplaire reste
            exo = dict(best[2]['_exo'], **{k: 0})
            r = objective1(ids, R, goal, refs, exo)
            if r[0] >= best[0] - 1e-12:
                best = r
    return best


def res_avg(t):
    return sum(min(M['RES_CAP'], t[k]) for k in RES) / 5


# stats « comme en jeu » (même chose que DERIV dans core.js) : part donnée par la base et les caractéristiques
DERIV = {
    'ini': (0, [('for', 1), ('int', 1), ('cha', 1), ('agi', 1)]),
    'tac': (0, [('agi', 10)]), 'fui': (0, [('agi', 10)]),
    'esqPA': (0, [('sag', 10)]), 'esqPM': (0, [('sag', 10)]), 'retPA': (0, [('sag', 10)]), 'retPM': (0, [('sag', 10)]),
    'pp': (100, [('cha', 10)]), 'pod': (1000, [('for', 0.2)]),
}
MINS = ['pv', 'ini', 'fui', 'tac', 'esqPA', 'esqPM', 'retPA', 'retPM', 'pp']
MIN_W = {'pv': 0.002, 'ini': 0.002, 'fui': 0.05, 'tac': 0.05, 'esqPA': 0.05, 'esqPM': 0.05, 'retPA': 0.05, 'retPM': 0.05, 'pp': 0.02}


def deriv_part(t, k):
    d = DERIV.get(k)
    if not d:
        return 0
    v = d[0]
    for c, q in d[1]:
        x = t.get(c, 0)
        v += x if q == 1 else int(round(x * 5)) if q < 1 else x // q
    return v


def game_stat(t, k):
    return t.get(k, 0) + deriv_part(t, k)


def mins_pen(t, R):
    mn = R.get('mins') or {}
    return sum(max(0, mn[k] - (50 + 5 * R['level'] + t['vit'] if k == 'pv' else game_stat(t, k))) * MIN_W[k]
               for k in MINS if mn.get(k))


def objective1(ids, R, goal, refs, exo):
    t = totals(ids, R, exo)
    sc = score(t, R)
    errs = errors(ids, t, R)
    pen = len(errs) * 5 + max(0, R['minpa'] - t['pa']) * 3 + max(0, R['minpm'] - t['pm']) * 3 \
        + max(0, R['minpo'] - t['po']) * 2 + max(0, (R.get('minpou') or 0) - t['doPou']) * 0.01 + mins_pen(t, R)
    if R['mode'] == 'pvp':   # PvP : pas de résistance négative, moyenne minimale de résistances % (plafond 50)
        pen += sum(max(0, -t[k]) for k in RES) * 0.05
        pen += max(0, R.get('minres', 0) - res_avg(t)) * 0.2
    d, e = refs
    if goal == 'dmg':
        v = sc['dv'] / d
    elif goal == 'ehp':
        v = sc['ehp'] / e
    elif goal == 'sag':
        v = t['sag'] / 500 + 0.05 * sc['dv'] / d
    elif goal == 'pp':
        v = game_stat(t, 'pp') / 300 + 0.05 * sc['dv'] / d
    elif goal == 'pou':
        v = sc['push'] / d + 0.2 * sc['dv'] / d
    else:
        v = 2 * (R['w'] * sc['dv'] / d + (1 - R['w']) * sc['ehp'] / e)
    return v - pen, sc, t, errs


def pool(R):
    ex = set(R.get('excluded') or [])
    out = []
    for it in DB['items']:
        if it['lvl'] > R['level'] or it.get('bl') or it['id'] in ex or (it.get('rare') and not R['rare']):
            continue
        if not usable(it.get('cond')) or (not it['fx'] and it['slot'] != 'dofus'):
            continue
        out.append(it)
    # « seulement mes exemplaires » : là où l'utilisateur en a entré, on ne prend qu'eux (comme pool en JS)
    ov = R.get('ov') or {}
    if R.get('mine') and ov:
        mine_slots = {it['slot'] for it in out if ov.get(str(it['id']))}
        out = [it for it in out if it['slot'] not in mine_slots or ov.get(str(it['id']))]
    return out


def cp_solve(R, goal, refs, lin, tl=60, lam=None):
    """Résolution exacte d'une linéarisation de l'objectif autour du point `lin`."""
    P = pool(R)
    m = cp_model.CpModel()
    x = {it['id']: m.NewBoolVar('') for it in P}
    by = {}
    for it in P:
        by.setdefault(it['slot'], []).append(it['id'])
    for s, l in by.items():
        m.Add(sum(x[i] for i in l) <= LIMIT[s])
    b = base(R)
    ex = {k: [] for k in DB['stats']}
    for it in P:
        for k, v in item_lines(it, R):
            if v and k in ex:
                ex[k].append((v, x[it['id']]))
    sbt = []
    for sid, s in SETS.items():
        mem = [i for i in s['items'] if i in x]
        if len(mem) < 2:
            continue
        n = len(mem)
        z = [m.NewBoolVar('') for _ in range(n + 1)]
        m.AddExactlyOne(z)
        m.Add(sum(k * z[k] for k in range(n + 1)) == sum(x[i] for i in mem))
        for k in range(2, n + 1):
            for code, v in s['b'].get(str(k), []):
                ex[code].append((v, z[k]))
        sbt.append(sum(z[k] for k in range(2, n + 1)))   # 1 si la panoplie donne un bonus (règle 3.7)
    SB = sum(sbt) if sbt else 0
    T = {k: b.get(k, 0) + sum(v * var for v, var in ex[k]) for k in DB['stats']}
    if R.get('pts') == 'best' and not R.get('base'):
        # répartition des points choisie par le solveur : paliers 1/2/3/4 points par élément, le reste en Vitalité
        tot = 5 * (R['level'] - 1)
        cost = []
        for st in sorted(set(EL[e][0] for e in els(R))):
            a = [m.NewIntVar(0, 100, '') for _ in range(3)] + [m.NewIntVar(0, tot // 4, '')]
            T[st] = T[st] - b[st] + parcho_of(R, st) + sum(a)
            cost += [a[0], 2 * a[1], 3 * a[2], 4 * a[3]]
        V = m.NewIntVar(0, tot, '')
        m.Add(sum(cost) + V <= tot)
        T['vit'] = T['vit'] - b['vit'] + parcho_of(R, 'vit') + V
    # exos : un PA, un PM, un PO au plus, chacun sur un objet forgemageable distinct qui n'a pas la stat
    # (condition de Hall sur chaque groupe de types), puis plafonds 12 PA / 6 PM / 6 PO
    mode = R.get('exos') or 'auto'
    if mode == 'auto':
        e = {k: m.NewBoolVar('') for k in EXO}
    else:
        e = {k: (1 if mode == 'main' and R.get('x' + k) else 0) for k in EXO}
    # exos déjà sur les exemplaires de l'utilisateur : comptés si l'objet est porté (un seul par type compte) ;
    # ces objets ne portent pas d'autre exo
    fixed = {it['id']: fixed_exo(it, R) for it in P if fixed_exo(it, R)}
    for n in range(1, 8):
        S = [k for j, k in enumerate(EXO) if n >> j & 1]
        el = [x[it['id']] for it in P if it['id'] not in fixed and any(can_exo(it, k) for k in S)]
        m.Add(sum(e[k] for k in S) <= sum(el))
    for k in EXO:
        fk = [x[i] for i, kk in fixed.items() if kk == k]
        if fk:
            c = m.NewBoolVar('')
            for v in fk:
                m.Add(c >= v)
            if isinstance(e[k], int):
                if e[k]:
                    m.Add(c == 1)
                else:
                    m.Add(c <= sum(fk))
            else:
                m.Add(c >= e[k])
                m.Add(c <= e[k] + sum(fk))
            e[k] = c
    for k in EXO:
        raw = m.NewIntVar(-200, 200, '')
        m.Add(raw == T[k] + e[k])
        eff = m.NewIntVar(-200, CAP[k], '')
        m.AddMinEquality(eff, [raw, m.NewConstant(CAP[k])])
        T[k] = eff

    def enforce(n, lit):
        if n[0] in ('and', 'or'):
            if n[0] == 'and':
                for c in n[1]:
                    enforce(c, lit)
            else:
                ls = [m.NewBoolVar('') for _ in n[1]]
                m.AddBoolOr(ls).OnlyEnforceIf(lit)
                for c, l2 in zip(n[1], ls):
                    enforce(c, l2)
            return
        name, op, v = n
        e = SB if name == 'Bonus de panoplies' else T[COND[name]] if name in COND else None
        if e is None:
            return
        if op == '<':
            m.Add(e <= v - 1).OnlyEnforceIf(lit)
        elif op == '>':
            m.Add(e >= v + 1).OnlyEnforceIf(lit)
        else:
            m.Add(e == v).OnlyEnforceIf(lit)

    for it in P:
        if it.get('cond'):
            enforce(it['cond'], x[it['id']])
    m.Add(T['pa'] >= R['minpa'])
    m.Add(T['pm'] >= R['minpm'])
    m.Add(T['po'] >= R['minpo'])
    if R.get('minpou'):
        m.Add(T['doPou'] >= int(R['minpou']))
    # minimums de stats secondaires « comme en jeu » : floor(c / 10) + objets >= m  <=>  c + 10 × objets >= 10 m
    for k, mv in (R.get('mins') or {}).items():
        if k not in MINS or not mv:
            continue
        if k == 'pv':
            m.Add(T['vit'] + 50 + 5 * R['level'] >= int(mv))
            continue
        b0, parts = DERIV[k]
        if k == 'ini':
            m.Add(T['ini'] + sum(T[c] for c, _ in parts) >= int(mv))
        else:
            c, q = parts[0]
            m.Add(T[c] + q * (T[k] + b0) >= q * int(mv))
    m.Add(T['cri'] + M['SPELL_CRIT'] <= 100)
    if R['mode'] == 'pvp':
        for r in RES:
            m.Add(T[r] >= 0)
    # linéarisation autour des totaux t0 : dérivées numériques des dégâts (sorts ou modèle générique)
    t0, hp0, rf = lin
    kd = grad_dmg(t0, R)
    D = sum(int(round(1000 * w)) * T[k] for k, w in kd.items() if w)
    # coups d'arme : valeur propre de chaque arme au point de linéarisation (dégâts avec elle - sans arme)
    if class_spells(R) and goal != 'ehp':
        tw = dict(t0, _wid=0)
        d0 = score(tw, R)['dv']
        for it in P:
            if it['slot'] == 'weapon' and weapon_spell(it['id']):
                gain = score(dict(t0, _wid=it['id']), R)['dv'] - d0
                if gain > 0:
                    D = D + int(round(1000 * gain)) * x[it['id']]
    # effets spéciaux des Dofus : gain propre de chaque Dofus au point de linéarisation (dégâts et survie)
    fx_gain = {}
    for it in P:
        b_ = FXBIT.get(it['id'])
        if b_:
            ta, tb = dict(t0, _dfx=t0.get('_dfx', 0) | b_), dict(t0, _dfx=t0.get('_dfx', 0) & ~b_)
            sa, sb_ = score(ta, R), score(tb, R)
            fx_gain[it['id']] = (sa['dv'] - sb_['dv'], sa['ehp'] - sb_['ehp'])
            if goal != 'ehp' and fx_gain[it['id']][0] > 0:
                D = D + int(round(1000 * fx_gain[it['id']][0])) * x[it['id']]
    # survie = PV / (1 - x) + 0,5 rés poussée + 0,5 rés crit, avec x = S / 2000,
    # S = 4 × somme des rés % (plafonnées à 50) + somme des rés fixes
    caps = {}
    for r in RES:
        v = m.NewIntVar(-300, M['RES_CAP'], '')
        m.Add(v <= T[r])
        caps[r] = v
    if R['mode'] == 'pvp' and R.get('minres', 0) > 0:
        m.Add(sum(caps.values()) >= int(math.ceil(5 * R['minres'] - 1e-9)))
    # survie sur les éléments de l'adversaire : x = S / DEN, DEN = 400 × nombre d'éléments
    oel = opp_elems(R)
    DEN = 400 * len(oel)
    S = 4 * sum(caps[RESK[e][0]] for e in oel) + sum(T[RESK[e][1]] for e in oel)
    m.Add(20 * S <= 19 * DEN)                          # 1 - x >= 0,05 (même borne que le score)
    hpv = T['vit']                                     # PV = constante + vitalité
    if goal == 'ehp' and lam is not None:
        # Dinkelbach : max PV - lam (1 - x), exact pour le rapport ; résistances poussée/crit au point courant
        E = DEN * hpv + int(round(lam)) * S + int(round(DEN / 2 * (1 - rf))) * (T['rPou'] + T['rCri'])
    else:
        # tangente de la survie autour du point (hp0, rf)
        g = 1 / (1 - rf)
        k_s = hp0 * g * g / DEN
        E = int(round(1000 * g)) * hpv + int(round(1000 * k_s)) * S \
            + int(round(1000 * M['K_RPOU'])) * T['rPou'] + int(round(1000 * M['K_RCRI'])) * T['rCri']
    for i, (_, ge) in fx_gain.items():
        if ge > 0:
            E = E + int(round((DEN * (1 - rf) if goal == 'ehp' and lam is not None else 1000) * ge)) * x[i]
    d, e = refs
    if goal == 'dmg':
        m.Maximize(D)
    elif goal == 'ehp':
        m.Maximize(E)
    elif goal == 'sag':
        m.Maximize(200000 * T['sag'] + D)
    elif goal == 'pp':
        m.Maximize(20000 * (10 * T['pp'] + T['cha']) + D)   # prospection = 100 + Chance / 10 + objets
    elif goal == 'pou':
        m.Maximize(200000 * T['doPou'] + D)
    else:
        m.Maximize(int(round(2e7 * R['w'] / d)) * D + int(round(2e7 * (1 - R['w']) / e)) * E)
    sv = cp_model.CpSolver()
    sv.parameters.max_time_in_seconds = tl
    sv.parameters.num_workers = 2
    st = sv.Solve(m)
    if st not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return None, 'infaisable'
    return [i for i, v in x.items() if sv.Value(v)], 'optimal' if st == cp_model.OPTIMAL else 'faisable'


GRAD = {'for': 20, 'int': 20, 'cha': 20, 'agi': 20, 'pui': 20, 'do': 5, 'doT': 5, 'doF': 5, 'doE': 5, 'doA': 5,
        'doN': 5, 'doCri': 5, 'cri': 5, 'doPou': 5, 'dSort': 5, 'dMel': 5, 'dDist': 5, 'dArm': 5, 'pa': 1, 'pm': 1,
        'sag': 20, 'esqPA': 5, 'esqPM': 5, 'fui': 5}   # esquives et fuite : retraits et tacle de l'adversaire


def grad_dmg(t0, R):
    """Dégâts gagnés par point de chaque stat autour de t0 (différences finies centrées)."""
    k = {}
    for s, h in GRAD.items():
        a, b = dict(t0), dict(t0)
        a[s] += h
        b[s] -= h
        k[s] = (score(a, R)['dv'] - score(b, R)['dv']) / (2 * h)
    return k


def start_point(R):
    """Totaux typiques d'un bon stuff, pour la première linéarisation."""
    t = base(R)
    t.update(pa=11, pm=6, cri=15, pui=100)
    if R.get('goal') == 'pou':
        t['doPou'] = 400
    for e in els(R):
        t[EL[e][0]] = max(t[EL[e][0]], 800 * min(1, R['level'] / 200))
    return (t, 3000, 0.15)


def lin_point(ids, R):
    t = objective(ids, R, R['goal'], (3000, 7000))[2]
    oel = opp_elems(R)
    r = sum(min(50, t[RESK[e][0]]) for e in oel) / (100 * len(oel))
    f = sum(t[RESK[e][1]] for e in oel) / len(oel) / M['HIT_REF']
    return (t, 50 + 5 * R['level'] + t['vit'], min(0.95, max(0, r + f)))


def polish(ids, R, goal, refs, passes=8):
    by = {}
    for it in pool(R):
        by.setdefault(it['slot'], []).append(it['id'])
    cur = []
    left = list(ids)
    for k, s in SLOTS:
        pick = next((i for i in left if ITEMS[i]['slot'] == s), None)
        if pick is not None:
            left.remove(pick)
        cur.append(pick)
    best = objective([i for i in cur if i], R, goal, refs, fast=True)[0]
    for _ in range(passes):
        moved = False
        for k, (key, s) in enumerate(SLOTS):
            for cand in [None] + by.get(s, []):
                if cand == cur[k]:
                    continue
                tr = cur[:k] + [cand] + cur[k + 1:]
                ids2 = [i for i in tr if i]
                if len(set(ids2)) != len(ids2):
                    continue
                o = objective(ids2, R, goal, refs, fast=True)[0]
                if o > best + 1e-9:
                    best, cur, moved = o, tr, True
        if not moved:
            break
    return [i for i in cur if i], best


def ratio_point(ids, R):
    """Rapport PV / (1 - x) du stuff (survie sans les rés poussée/crit) et point de linéarisation."""
    lin = lin_point(ids, R)
    t, hp, x = lin
    return hp / max(0.05, 1 - x), lin


def run_goal(R, goal, refs, log):
    """Résout la linéarisation, affine sur le vrai score, puis relinéarise au nouveau point.
    Survie seule : méthode de Dinkelbach (le rapport PV / (1 - rés) est maximisé exactement)."""
    lin = start_point(R)
    lam = 0.0 if goal == 'ehp' else None
    best_ids, best_o, status = None, -1e18, 'optimal'
    for it in range(8 if goal == 'ehp' else 6):
        ids, st = cp_solve(R, goal, refs, lin, tl=30 if goal == 'ehp' else 60, lam=lam)
        if ids is None:
            if best_ids is None:
                return None, None, st
            break
        if cap_auto(R):   # affinage au palier de points le meilleur pour ce stuff, puis vraie valeur
            c = objective(ids, R, goal, refs)[2].get('_cap')
            ids, _ = polish(ids, dict(R, _cap=c, _capFixed=True), goal, refs)
            o = objective(ids, R, goal, refs)[0]
        else:
            ids, o = polish(ids, R, goal, refs)
        log(f'  {goal} itération {it + 1} : {o:.4f}')
        if o > best_o + 1e-9:
            best_ids, best_o, status = ids, o, st
            if lam is not None:
                lam, lin = ratio_point(ids, R)
            else:
                lin = lin_point(ids, R)
        else:
            break
    return best_ids, best_o, status


def solve_request(R, log=lambda s: None):
    R = dict(dict(cells=4, mode='pvp', goal='bal', w=0.5, minpa=0, minpm=0, minpo=-99, exos='auto', roll='good',
                  rare=True, excluded=[], cls=8, model='sorts'), **R)
    t0 = time.time()
    if R['goal'] in ('bal',):
        d_ids, _, _ = run_goal(R, 'dmg', (3000, 7000), log)
        e_ids, _, _ = run_goal(R, 'ehp', (3000, 7000), log)
        if d_ids is None:
            return {'status': 'infaisable', 'message': 'Aucun stuff ne respecte ces contraintes (PA, PM, PO, résistances minimales).'}
        refs = (objective(d_ids, R, 'dmg', (3000, 7000))[1]['dv'], objective(e_ids, R, 'ehp', (3000, 7000))[1]['ehp'])
    else:
        refs = (3000, 7000)
    ids, o, st = run_goal(R, R['goal'], refs, log)
    if ids is None:
        return {'status': 'infaisable', 'message': 'Aucun stuff ne respecte ces contraintes (PA, PM, PO, résistances minimales).'}
    obj, sc, t, errs = objective(ids, R, R['goal'], refs)
    return {'status': st, 'items': ids, 'names': [ITEMS[i]['n'] for i in ids], 'refs': {'dmg': refs[0], 'ehp': refs[1]},
            'score': {k: round(v, 1) for k, v in sc.items()}, 'obj': round(obj, 4), 'pa': t['pa'], 'pm': t['pm'],
            'po': t['po'], 'exos': {k: v for k, v in (exo_assign(ids, t['_exo'], R) or {}).items()},
            'errors': errs, 'secs': round(time.time() - t0, 1)}


if __name__ == '__main__':
    R = json.load(open(sys.argv[1], encoding='utf-8'))
    res = solve_request(R, log=lambda s: print(s, file=sys.stderr, flush=True))
    print(json.dumps(res, ensure_ascii=False))
