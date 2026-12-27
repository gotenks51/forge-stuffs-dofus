"""Moitié Python du test de parité : lit les cas écrits par tests/parity.js et renvoie totaux et scores."""
import json, os, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'solver'))
import reqsolve as rs  # noqa: E402

data = json.load(open(sys.argv[1], encoding='utf-8'))
out = []
for c in data['cases']:
    R = c['R']
    obj, sc, t, errs = rs.objective(c['ids'], R, R['goal'], data['refs'])
    out.append({'cap': t.get('_cap'), 'obj': obj, 'dmg': sc['dmg'], 'ehp': sc['ehp'], 'exo': t['_exo'], 't': {k: t.get(k, 0) for k in data['keys']}, 'g': {k: rs.game_stat(t, k) for k in rs.DERIV}})
sys.stdout.write(json.dumps(out))
