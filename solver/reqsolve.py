"""Solveur exact pour une demande envoyée depuis le site (toute classe, tout niveau).

Usage : python3 reqsolve.py demande.json > solution.json
Demande : { cls, level, elements:[...], cells, mode:'pvp'|'pvm', goal:'bal'|'dmg'|'ehp'|'sag'|'pp',
            w, minpa, minpm, minpo, exo, roll, rare, excluded:[ids] }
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
GEL = next(i['id'] for i in DB['items'] if i['n'] == 'Gelano')
M = dict(PARCHO=100, BASE_PER_PA=11.0, PA_PER_CAST=3.5, SPELL_CRIT=15, CRIT_BASE_BONUS=0.2,
         PM_BONUS=0.08, PM_CAP=7, RES_CAP=50, HIT_REF=400, K_RPOU=0.5, K_RCRI=0.5)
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


def auto_base(R):
    b = {k: 0 for k in CARACS}
    share = 5 * (R['level'] - 1) // len(els(R))
    for e in els(R):
        b[EL[e][0]] += elem_points(share)
    return b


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
    b['pa'] += int(R.get('xpa') or 0)
    b['pm'] += int(R.get('xpm') or 0)
    b['po'] = b.get('po', 0) + int(R.get('xpo') or 0)
    return b


def ival(e, roll):
    # comme Math.round en JS : 0,5 arrondi vers le haut (round() de Python arrondit au pair)
    return math.floor((e[1] + e[2]) / 2 + 0.5) if roll == 'avg' else e[2]


def totals(ids, R):
    t = base(R)
    its = [ITEMS[i] for i in ids]
    for it in its:
        for e in it['fx']:
            t[e[0]] = t.get(e[0], 0) + ival(e, R['roll'])
    cnt = {}
    for it in its:
        if it['set'] in SETS:
            cnt[it['set']] = cnt.get(it['set'], 0) + 1
    sb = 0
    for s, c in cnt.items():
        for code, v in SETS[s]['b'].get(str(c), []):
            t[code] = t.get(code, 0) + v
        sb += max(0, c - 1)
    if R['exo'] and GEL in ids:
        t['pm'] += 1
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


def score(t, R):
    c = min(1, (M['SPELL_CRIT'] + t['cri']) / 100)
    elem = 0
    for e in els(R):
        ch, dom = EL[e]
        elem += t['pa'] * M['BASE_PER_PA'] * (100 + t[ch] + t['pui']) / 100 * (1 + M['CRIT_BASE_BONUS'] * c) \
            + t['pa'] / M['PA_PER_CAST'] * (t['do'] + t[dom] + c * t['doCri'])
    elem /= len(els(R))
    push = (R['level'] / 2 + 32 + t['doPou']) * R['cells'] / 4
    pmf = 1 + M['PM_BONUS'] * (min(t['pm'], M['PM_CAP']) - 5)
    hp = 50 + 5 * R['level'] + t['vit']
    r = sum(min(M['RES_CAP'], t[k]) for k in RES) / 500
    f = sum(t[k] for k in FIX) / 5 / M['HIT_REF']
    ehp = hp / max(0.05, 1 - r - f) + M['K_RPOU'] * t['rPou'] + M['K_RCRI'] * t['rCri']
    return dict(dmg=(elem + push) * pmf, elem=elem * pmf, push=push * pmf, ehp=ehp, hp=hp, res=r * 100)


def objective(ids, R, goal, refs):
    t = totals(ids, R)
    sc = score(t, R)
    errs = errors(ids, t, R)
    pen = len(errs) * 5 + max(0, R['minpa'] - t['pa']) * 3 + max(0, R['minpm'] - t['pm']) * 3 \
        + max(0, R['minpo'] - t['po']) * 2
    if R['mode'] == 'pvp' and goal == 'bal':
        pen += sum(max(0, -t[k]) for k in RES) * 0.05
    d, e = refs
    if goal == 'dmg':
        v = sc['dmg'] / d
    elif goal == 'ehp':
        v = sc['ehp'] / e
    elif goal == 'sag':
        v = t['sag'] / 500 + 0.05 * sc['dmg'] / d
    elif goal == 'pp':
        v = t['pp'] / 300 + 0.05 * sc['dmg'] / d
    else:
        v = 2 * (R['w'] * sc['dmg'] / d + (1 - R['w']) * sc['ehp'] / e)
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
    return out


def cp_solve(R, goal, refs, lin, tl=60):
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
        for e in it['fx']:
            v = ival(e, R['roll'])
            if v:
                ex[e[0]].append((v, x[it['id']]))
    if R['exo'] and GEL in x:
        ex['pm'].append((1, x[GEL]))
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
        es = m.NewIntVar(0, n, '')
        m.Add(es == sum((k - 1) * z[k] for k in range(2, n + 1)))
        sbt.append(es)
    SB = sum(sbt) if sbt else 0
    T = {k: b.get(k, 0) + sum(v * var for v, var in ex[k]) for k in DB['stats']}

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
    m.Add(T['cri'] + M['SPELL_CRIT'] <= 100)
    if R['mode'] == 'pvp' and goal == 'bal':
        for r in RES:
            m.Add(T[r] >= 0)
    # linéarisation autour de lin = (pa, pm, c, sp, hp, rf)
    pa, pm, c0, sp, hp0, rf = lin
    pmf = 1 + M['PM_BONUS'] * (min(pm, M['PM_CAP']) - 5)
    kd = {}
    n_el = len(els(R))
    for e in els(R):
        ch, dom = EL[e]
        a = pmf * pa * M['BASE_PER_PA'] / 100 * (1 + M['CRIT_BASE_BONUS'] * c0) / n_el
        kd[ch] = kd.get(ch, 0) + a
        kd['pui'] = kd.get('pui', 0) + a
        cast = pmf * pa / M['PA_PER_CAST'] / n_el
        kd['do'] = kd.get('do', 0) + cast
        kd[dom] = kd.get(dom, 0) + cast
        kd['doCri'] = kd.get('doCri', 0) + cast * c0
    kd['cri'] = pmf * pa * M['BASE_PER_PA'] * M['CRIT_BASE_BONUS'] * (100 + sp) / 1e4
    kd['doPou'] = pmf * R['cells'] / 4
    kd['pa'] = pmf * M['BASE_PER_PA'] * (100 + sp) / 100 * (1 + M['CRIT_BASE_BONUS'] * c0)
    D = sum(int(round(1000 * w)) * T[k] for k, w in kd.items())
    k_res = hp0 / (1 - rf) ** 2 / 500
    k_fix = hp0 / (1 - rf) ** 2 / (5 * M['HIT_REF'])
    ke = {'vit': 1.0, 'rPou': M['K_RPOU'], 'rCri': M['K_RCRI']}
    for f in FIX:
        ke[f] = k_fix
    caps = []
    for r in RES:
        v = m.NewIntVar(-300, M['RES_CAP'], '')
        m.Add(v <= T[r])
        caps.append(v)
    E = sum(int(round(1000 * w)) * T[k] for k, w in ke.items()) + int(round(1000 * k_res)) * sum(caps)
    d, e = refs
    if goal == 'dmg':
        m.Maximize(D)
    elif goal == 'ehp':
        m.Maximize(E)
    elif goal == 'sag':
        m.Maximize(200000 * T['sag'] + D)
    elif goal == 'pp':
        m.Maximize(200000 * T['pp'] + D)
    else:
        m.Maximize(int(round(2e7 * R['w'] / d)) * D + int(round(2e7 * (1 - R['w']) / e)) * E)
    sv = cp_model.CpSolver()
    sv.parameters.max_time_in_seconds = tl
    sv.parameters.num_workers = 2
    st = sv.Solve(m)
    if st not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return None, 'infaisable'
    return [i for i, v in x.items() if sv.Value(v)], 'optimal' if st == cp_model.OPTIMAL else 'faisable'


def lin_point(ids, R):
    t = totals(ids, R)
    ch = [EL[e][0] for e in els(R)]
    r = sum(min(50, t[k]) for k in RES) / 500
    f = sum(t[k] for k in FIX) / 5 / M['HIT_REF']
    return (t['pa'], t['pm'], min(1, (15 + t['cri']) / 100), sum(t[c] for c in ch) / len(ch) + t['pui'],
            50 + 5 * R['level'] + t['vit'], min(0.6, max(0, r + f)))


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
    best = objective([i for i in cur if i], R, goal, refs)[0]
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
                o = objective(ids2, R, goal, refs)[0]
                if o > best + 1e-9:
                    best, cur, moved = o, tr, True
        if not moved:
            break
    return [i for i in cur if i], best


def run_goal(R, goal, refs, log):
    lin = (11, 6, 0.3, 1000, 3000, 0.15)
    best_ids, best_o, status = None, -1e18, 'optimal'
    for it in range(3):
        ids, st = cp_solve(R, goal, refs, lin)
        if ids is None:
            if best_ids is None:
                return None, None, st
            break
        ids, o = polish(ids, R, goal, refs)
        log(f'  {goal} itération {it + 1} : {o:.4f}')
        if o > best_o + 1e-9:
            best_ids, best_o, status = ids, o, st
            lin = lin_point(ids, R)
        else:
            break
    return best_ids, best_o, status


def solve_request(R, log=lambda s: None):
    R = dict(dict(cells=4, mode='pvp', goal='bal', w=0.5, minpa=0, minpm=0, minpo=-99, exo=True, roll='max',
                  rare=False, excluded=[]), **R)
    t0 = time.time()
    if R['goal'] in ('bal',):
        d_ids, _, _ = run_goal(R, 'dmg', (3000, 7000), log)
        e_ids, _, _ = run_goal(R, 'ehp', (3000, 7000), log)
        if d_ids is None:
            return {'status': 'infaisable', 'message': 'Aucun stuff ne respecte ces contraintes (PA, PM, PO).'}
        refs = (score(totals(d_ids, R), R)['dmg'], score(totals(e_ids, R), R)['ehp'])
    else:
        refs = (3000, 7000)
    ids, o, st = run_goal(R, R['goal'], refs, log)
    if ids is None:
        return {'status': 'infaisable', 'message': 'Aucun stuff ne respecte ces contraintes (PA, PM, PO).'}
    obj, sc, t, errs = objective(ids, R, R['goal'], refs)
    return {'status': st, 'items': ids, 'names': [ITEMS[i]['n'] for i in ids], 'refs': {'dmg': refs[0], 'ehp': refs[1]},
            'score': {k: round(v, 1) for k, v in sc.items()}, 'obj': round(obj, 4), 'pa': t['pa'], 'pm': t['pm'],
            'po': t['po'], 'errors': errs, 'secs': round(time.time() - t0, 1)}


if __name__ == '__main__':
    R = json.load(open(sys.argv[1], encoding='utf-8'))
    res = solve_request(R, log=lambda s: print(s, file=sys.stderr, flush=True))
    print(json.dumps(res, ensure_ascii=False))
