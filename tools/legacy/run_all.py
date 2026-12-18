"""Lance toutes les optimisations et écrit results/results.json au fur et à mesure.

Pour chaque élément (Terre, Feu, Eau, Air) et chaque profil de poussée
(hybride : 4 cases/tour, do pou : 8 cases/tour) :
  1. dégâts max pour chaque couple PA/PM
  2. PV effectifs max pour chaque couple PA/PM
  3. équilibré : max D/Dref + E/Eref (refs = meilleurs 1. et 2.), pour chaque couple
"""
import json, os, sys, time
import model
from optimize import solve
from model import totals, score, validate, ITEMS

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'results', 'results.json')
os.makedirs(os.path.dirname(OUT), exist_ok=True)

ELEMS = sys.argv[1].split(',') if len(sys.argv) > 1 else ['Terre', 'Feu', 'Eau', 'Air']
PROFILES = {'hybride': 4, 'dopou': 8}
COMBOS = [(10, 5), (10, 6), (11, 5), (11, 6), (12, 5), (12, 6)]
TL = int(os.environ.get('TL', 60))

res = json.load(open(OUT)) if os.path.exists(OUT) else []


def save():
    json.dump(res, open(OUT, 'w'), ensure_ascii=False, indent=1)


def record(r, el, prof):
    t = totals(r['items'], el)
    sc = score(t, el, r['a'], r['b'])
    r.update(profile=prof, level=t['_level'], errors=validate(r['items'], el),
             score=sc, names=[ITEMS[i]['n'] for i in r['items']])
    res.append(r)
    save()
    print(f"{el:5} {prof:7} {r['mode']:3} {r['a']}/{r['b']} {r['status']:8} {r['secs']:5}s "
          f"D={sc['dmg']:.0f} E={sc['ehp']:.0f} PA/PM={t['pa']}/{t['pm']} lvl={t['_level']} err={r['errors']}",
          flush=True)


for el in ELEMS:
    for prof, cells in PROFILES.items():
        model.M['PUSH_CELLS'] = cells
        done = {(x['mode'], x['a'], x['b']) for x in res if x['element'] == el and x['profile'] == prof}
        D, E = {}, {}
        for a, b in COMBOS:
            for mode in ('dmg', 'ehp'):
                prev = [x for x in res if x['element'] == el and x['profile'] == prof and x['mode'] == mode
                        and x['a'] == a and x['b'] == b]
                if prev:
                    r = prev[0]
                else:
                    r = solve(el, a, b, mode, time_limit=TL)
                    if r is None:
                        print(el, prof, mode, a, b, 'infaisable', flush=True)
                        continue
                    record(r, el, prof)
                (D if mode == 'dmg' else E)[(a, b)] = r['D_lin'] if mode == 'dmg' else r['E_lin']
        if not D:
            continue
        dref, eref = max(D.values()), max(E.values())
        for a, b in COMBOS:
            if (a, b) not in D or ('bal', a, b) in done:
                continue
            r = solve(el, a, b, 'bal', refs=(dref, eref), time_limit=TL)
            if r:
                r['refs'] = [dref, eref]
                r['bal_score'] = r['D_lin'] / dref + r['E_lin'] / eref
                record(r, el, prof)
print('FIN', flush=True)
