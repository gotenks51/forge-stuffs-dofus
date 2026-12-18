"""Affinage des résultats sur le score réel (non linéaire).

1. Les stuffs « dmg » et « ehp » sont affinés par recherche locale (emplacement par emplacement).
2. Les références (meilleurs dégâts, meilleure survie) sont recalculées.
3. Chaque stuff « bal » est re-résolu en recentrant la linéarisation du solveur sur le meilleur
   stuff connu (2 itérations), puis affiné par recherche locale. On garde le meilleur.
Le score utilisé est exactement celui du site (PA/PM réels).
Écrit results/refined.json (même format que results.json).
"""
import json, os, sys, copy
import model, optimize
from model import totals, score, validate, ITEMS, ELEMENTS
from optimize import solve, pool, SLOT_LIMIT

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
res = json.load(open(os.path.join(ROOT, 'results', 'results.json')))
OUT = os.path.join(ROOT, 'results', 'refined.json')
CELLS = {'hybride': 4, 'dopou': 8}
POOL = pool()
BY_SLOT = {}
for it in POOL:
    BY_SLOT.setdefault(it['slot'], []).append(it['id'])
SLOTS = ['hat', 'cape', 'amu', 'belt', 'boots', 'weapon', 'shield', 'pet', 'ring', 'ring',
         'dofus', 'dofus', 'dofus', 'dofus', 'dofus', 'dofus']


def to_slots(ids):
    cnt, out = {}, []
    for s in SLOTS:
        cnt[s] = cnt.get(s, 0)
    left = list(ids)
    for s in SLOTS:
        pick = next((i for i in left if ITEMS[i]['slot'] == s), None)
        if pick is not None:
            left.remove(pick)
        out.append(pick)
    return out


def objective(ids, el, a, b, mode, refs):
    t = totals(ids, el)
    if validate(ids, el) or t['pa'] < a or t['pm'] < b:
        return -1e9, None
    sc = score(t, el)
    if mode == 'dmg':
        return sc['dmg'], sc
    if mode == 'ehp':
        return sc['ehp'], sc
    if any(t[k] < 0 for k in ('rT', 'rF', 'rE', 'rA', 'rN')):
        return -1e9, None
    return sc['dmg'] / refs[0] + sc['ehp'] / refs[1], sc


def polish(ids, el, a, b, mode, refs, passes=6):
    cur = to_slots(ids)
    best, _ = objective([i for i in cur if i], el, a, b, mode, refs)
    for _ in range(passes):
        moved = False
        for k, s in enumerate(SLOTS):
            for cand in [None] + BY_SLOT.get(s, []):
                if cand == cur[k]:
                    continue
                trial = cur[:k] + [cand] + cur[k + 1:]
                ids2 = [i for i in trial if i]
                if len(set(ids2)) != len(ids2):
                    continue
                o, _ = objective(ids2, el, a, b, mode, refs)
                if o > best + 1e-9:
                    best, cur, moved = o, trial, True
        if not moved:
            break
    return [i for i in cur if i], best


def stat_refs(ids, el):
    t = totals(ids, el)
    char, _ = ELEMENTS[el]
    r = sum(min(50, t[k]) for k in ('rT', 'rF', 'rE', 'rA', 'rN')) / 500
    f = sum(t[k] for k in ('fT', 'fF', 'fE', 'fA', 'fN')) / 5 / model.M['HIT_REF']
    return dict(HP=50 + 5 * 150 + t['vit'], RES=min(0.6, r + f), C=min(1, (15 + t['cri']) / 100), SP=t[char] + t['pui'])


out = []
groups = sorted({(r['element'], r['profile']) for r in res})
for el, prof in groups:
    model.M['PUSH_CELLS'] = CELLS[prof]
    G = [r for r in res if r['element'] == el and r['profile'] == prof]
    best_d, best_e = 0, 0
    for r in G:
        if r['mode'] in ('dmg', 'ehp'):
            ids, o = polish(r['items'], el, r['a'], r['b'], r['mode'], None)
            r2 = dict(r, items=ids, refined=True)
            out.append(r2)
            if r['mode'] == 'dmg':
                best_d = max(best_d, o)
            else:
                best_e = max(best_e, o)
    refs = (best_d, best_e)
    for r in G:
        if r['mode'] != 'bal':
            continue
        a, b = r['a'], r['b']
        cand = [r['items']]
        cur, cur_o = polish(r['items'], el, a, b, 'bal', refs)
        cand_best, best_o = cur, cur_o
        for it in range(2):
            sr = stat_refs(cand_best, el)
            old = (model.M['HP_REF'], model.M['RES_REF'], optimize.C_REF, optimize.SP_REF)
            model.M['HP_REF'], model.M['RES_REF'] = sr['HP'], sr['RES']
            optimize.C_REF, optimize.SP_REF = sr['C'], sr['SP']
            s = solve(el, a, b, 'bal', refs=refs, time_limit=60)
            model.M['HP_REF'], model.M['RES_REF'] = old[0], old[1]
            optimize.C_REF, optimize.SP_REF = old[2], old[3]
            if not s:
                break
            ids, o = polish(s['items'], el, a, b, 'bal', refs)
            if o > best_o + 1e-9:
                cand_best, best_o = ids, o
            else:
                break
        o0, _ = objective(r['items'], el, a, b, 'bal', refs)
        out.append(dict(r, items=cand_best, refined=True, bal_true=best_o, bal_before=o0, refs_true=list(refs)))
        print(f'{el:5} {prof:7} {a}/{b}  {o0:.4f} -> {best_o:.4f}', flush=True)
    json.dump(out, open(OUT, 'w'), ensure_ascii=False, indent=1)
print('FIN', flush=True)
