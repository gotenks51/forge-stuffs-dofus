"""Optimiseur exact (CP-SAT) de stuffs Iop.

Pour un élément, un minimum de PA (a) et de PM (b), et un mode :
  dmg : maximise les dégâts par tour (élément + poussée)
  ehp : maximise les PV effectifs
  bal : maximise D/Dref + E/Eref (équilibre PvP), avec résistances >= 0 % partout
Respecte : emplacements, anneaux et trophées distincts, bonus de panoplie par nombre d'objets,
conditions d'équipement (arbres ET/OU, y compris « Bonus de panoplies < 2 »),
niveau des objets <= LVL_MAX, exo PM sur le Gelano.
"""
import sys, json, time, argparse
from ortools.sat.python import cp_model
from model import (DB, ITEMS, SETS, M, ELEMENTS, GELANO_ID, ALLOWED_DOFUS, base_stats,
                   item_val, COND_STAT, totals, score, validate)

LVL_MAX = 155


def _blacklist():
    """Objets de PNJ/MJ : sans recette et absurdement forts pour leur niveau."""
    import os
    raw = json.load(open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data', 'equipment_raw.json')))['items']
    has_recipe = {i['ankama_id'] for i in raw if i.get('recipe')}
    W = {'for': 1, 'int': 1, 'cha': 1, 'agi': 1, 'pui': 1, 'vit': 0.25, 'pa': 100, 'pm': 90, 'po': 50,
         'cri': 10, 'do': 20, 'doPou': 5, 'sag': 0.3,
         'fT': 0.5, 'fF': 0.5, 'fE': 0.5, 'fA': 0.5, 'fN': 0.5,
         'rT': 5, 'rF': 5, 'rE': 5, 'rA': 5, 'rN': 5}
    bl = set()
    for it in DB['items']:
        if '(MJ)' in it['n'] or 'Jarbo' in it['n'] or it['n'].startswith('Crack Sparrow'):
            bl.add(it['id']); continue
        if it['slot'] in ('pet', 'dofus') or it['id'] in has_recipe:
            continue
        pw = sum(W.get(c, 0) * max(0, v) for c, lo, v in it['fx'])
        if pw / (it['lvl'] + 20) > 10:
            bl.add(it['id'])
    return bl


BLACKLIST = _blacklist()
SLOT_LIMIT = {'hat': 1, 'cape': 1, 'amu': 1, 'belt': 1, 'boots': 1, 'weapon': 1, 'shield': 1,
              'pet': 1, 'ring': 2, 'dofus': 6}
RES = ('rT', 'rF', 'rE', 'rA', 'rN')
FIX = ('fT', 'fF', 'fE', 'fA', 'fN')
C_REF, SP_REF = 0.30, 1000


def unusable(node):
    if node is None:
        return False
    if node[0] in ('and', 'or'):
        ch = [unusable(c) for c in node[1]]
        return all(ch) if node[0] == 'or' else any(ch)
    return node[0] not in COND_STAT and node[0] not in ('Bonus de panoplies', 'Être abonné', 'Kamas')


def pool(lvl_max=LVL_MAX):
    out = []
    for it in DB['items']:
        if it['lvl'] > lvl_max or unusable(it.get('cond')):
            continue
        if it['id'] in BLACKLIST:
            continue
        if it['t'] == 'Dofus' and it['n'] not in ALLOWED_DOFUS:
            continue
        if not it['fx'] and it['t'] != 'Dofus':
            continue
        out.append(it)
    return out


def lin_coefs(element, a, b):
    char, dom = ELEMENTS[element]
    L = M['LEVEL_SCORE']
    pmf = 1 + M['PM_BONUS'] * (b - 5)
    k = {}
    k[char] = pmf * a * M['BASE_PER_PA'] / 100 * (1 + M['CRIT_BASE_BONUS'] * C_REF)
    k['pui'] = k[char]
    k['cri'] = pmf * a * M['BASE_PER_PA'] * M['CRIT_BASE_BONUS'] * (100 + SP_REF) / 100 / 100
    cast = pmf * a / M['PA_PER_CAST']
    k['do'] = cast
    k[dom] = k.get(dom, 0) + cast
    k['doCri'] = cast * C_REF
    k['doPou'] = pmf * M['PUSH_CELLS'] / 4
    const = pmf * (a * M['BASE_PER_PA'] * (1 + M['CRIT_BASE_BONUS'] * C_REF)
                   + (L / 2 + 32) * M['PUSH_CELLS'] / 4)
    return k, const


def ehp_coefs():
    hp, r = M['HP_REF'], M['RES_REF']
    k_res = hp / (1 - r) ** 2 / 500
    k_fix = hp / (1 - r) ** 2 / (5 * M['HIT_REF'])
    k = {'vit': 1.0, 'rPou': M['K_RPOU'], 'rCri': M['K_RCRI']}
    for f in FIX:
        k[f] = k_fix
    return k, k_res, 50 + 5 * M['LEVEL_SCORE']


def solve(element, a, b, mode, refs=None, time_limit=90, lvl_max=LVL_MAX, workers=2,
          forbid=None, log=False):
    P = [it for it in pool(lvl_max) if not (forbid and it['id'] in forbid)]
    m = cp_model.CpModel()
    x = {it['id']: m.NewBoolVar(f"x{it['id']}") for it in P}
    by_slot = {}
    for it in P:
        by_slot.setdefault(it['slot'], []).append(it['id'])
    for s, ids in by_slot.items():
        m.Add(sum(x[i] for i in ids) <= SLOT_LIMIT[s])

    base = base_stats(element, M['LEVEL_SCORE'])
    needed = set(DB['stats'])
    expr = {k: [] for k in needed}
    const = {k: base.get(k, 0) for k in needed}
    for it in P:
        for e in it['fx']:
            c, v = item_val(e)
            if v:
                expr[c].append((v, x[it['id']]))
    if GELANO_ID in x and M['GELANO_EXO_PM']:
        expr['pm'].append((1, x[GELANO_ID]))

    # panoplies
    setbonus_terms = []
    for sid, s in SETS.items():
        mem = [i for i in s['items'] if i in x]
        if len(mem) < 2:
            continue
        n = len(mem)
        z = [m.NewBoolVar(f's{sid}_{k}') for k in range(n + 1)]
        m.AddExactlyOne(z)
        m.Add(sum(k * z[k] for k in range(n + 1)) == sum(x[i] for i in mem))
        for k in range(2, n + 1):
            for code, v in s['b'].get(str(k), []):
                expr[code].append((v, z[k]))
        e_s = m.NewIntVar(0, n, f'e{sid}')
        m.Add(e_s == sum((k - 1) * z[k] for k in range(2, n + 1)))
        setbonus_terms.append(e_s)
    SB = sum(setbonus_terms) if setbonus_terms else 0

    def tot(code):
        return const[code] + sum(v * var for v, var in expr[code])

    T = {k: tot(k) for k in needed}

    # conditions d'équipement : x_i => condition
    def enforce(node, lit):
        if node[0] in ('and', 'or'):
            if node[0] == 'and':
                for ch in node[1]:
                    enforce(ch, lit)
            else:
                lits = [m.NewBoolVar('') for _ in node[1]]
                m.AddBoolOr(lits).OnlyEnforceIf(lit)
                for ch, l2 in zip(node[1], lits):
                    enforce(ch, l2)
            return
        name, op, v = node
        if name == 'Bonus de panoplies':
            e = SB
        elif name in COND_STAT:
            e = T[COND_STAT[name]]
        else:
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

    m.Add(T['pa'] >= a)
    m.Add(T['pm'] >= b)
    m.Add(T['cri'] + M['SPELL_CRIT'] <= 100)

    # objectifs
    kd, cd = lin_coefs(element, a, b)
    D = sum(int(round(1000 * w)) * T[c] for c, w in kd.items())
    ke, k_res, hp0 = ehp_coefs()
    rcap = []
    for r in RES:
        v = m.NewIntVar(-200, M['RES_CAP'], f'cap{r}')
        m.Add(v <= T[r])
        rcap.append(v)
    E = sum(int(round(1000 * w)) * T[c] for c, w in ke.items()) + int(round(1000 * k_res)) * sum(rcap)

    if mode == 'dmg':
        m.Maximize(D)
    elif mode == 'ehp':
        m.Maximize(E)
    else:
        for r in RES:
            m.Add(T[r] >= 0)
        dref, eref = refs
        wd = int(round(1e7 / dref))
        we = int(round(1e7 / eref))
        m.Maximize(wd * D + we * E)

    sv = cp_model.CpSolver()
    sv.parameters.max_time_in_seconds = time_limit
    sv.parameters.num_workers = workers
    sv.parameters.log_search_progress = log
    t0 = time.time()
    st = sv.Solve(m)
    if st not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return None
    chosen = [i for i, v in x.items() if sv.Value(v)]
    Dv = (sv.Value(D) / 1000 + cd)
    Ev = (sv.Value(E) / 1000 + hp0)
    return dict(element=element, a=a, b=b, mode=mode, items=chosen, D_lin=Dv, E_lin=Ev,
                status='optimal' if st == cp_model.OPTIMAL else 'faisable',
                secs=round(time.time() - t0, 1), gap=sv.BestObjectiveBound() - sv.ObjectiveValue())


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('element')
    ap.add_argument('a', type=int)
    ap.add_argument('b', type=int)
    ap.add_argument('mode')
    ap.add_argument('--tl', type=int, default=60)
    ap.add_argument('--log', action='store_true')
    args = ap.parse_args()
    r = solve(args.element, args.a, args.b, args.mode, refs=(3000, 6000), time_limit=args.tl, log=args.log)
    print(r['status'], r['secs'], 'gap', r['gap'], 'D', round(r['D_lin']), 'E', round(r['E_lin']))
    t = totals(r['items'], args.element)
    print('erreurs:', validate(r['items'], args.element))
    print({k: t[k] for k in ('pa', 'pm', 'po', 'vit', 'for', 'int', 'cha', 'agi', 'pui', 'doPou', 'cri', 'rT', 'rF', 'rE', 'rA', 'rN')}, t['_level'], t['_sets'])
    print(score(t, args.element, args.a, args.b))
    for i in r['items']:
        print('  ', ITEMS[i]['slot'], ITEMS[i]['n'], ITEMS[i]['lvl'])
