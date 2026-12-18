"""Écrit site/db.json (base + objets masqués) et site/presets.json (stuffs optimisés)."""
import json, os
import model
from model import totals, score, validate, ITEMS, DB
from optimize import BLACKLIST
from model import ALLOWED_DOFUS

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, 'site')
res = json.load(open(os.path.join(ROOT, 'results', 'refined.json')))
CELLS = {'hybride': 4, 'dopou': 8}

db = json.loads(json.dumps(DB))
ICON = json.load(open(os.path.join(ROOT, 'data', 'icon_index.json')))
BREEDS = json.load(open(os.path.join(ROOT, 'data', 'breeds.json')))
db['classes'] = sorted([{'id': int(k), 'n': v['n']} for k, v in BREEDS.items()], key=lambda c: c['n'])
for it in db['items']:
    if str(it['id']) in ICON:
        it['ic'] = ICON[str(it['id'])]
    if it['id'] in BLACKLIST:
        it['bl'] = 1
    it.pop('img', None)
    if it['t'] == 'Dofus' and it['n'] not in ALLOWED_DOFUS:
        it['rare'] = 1
json.dump(db, open(os.path.join(SITE, 'db.json'), 'w'), ensure_ascii=False, separators=(',', ':'))

rows, refs = [], {}
for r in res:
    model.M['PUSH_CELLS'] = CELLS[r['profile']]
    t = totals(r['items'], r['element'])
    sc = score(t, r['element'])  # PA/PM réels, comme le site
    rows.append(dict(element=r['element'], profile=r['profile'], mode=r['mode'], a=r['a'], b=r['b'],
                     items=r['items'], names=[ITEMS[i]['n'] for i in r['items']], level=t['_level'],
                     pa=t['pa'], pm=t['pm'], po=t['po'], doPou=t['doPou'], dmg=round(sc['dmg'], 1),
                     ehp=round(sc['ehp'], 1), status=r['status'], errors=validate(r['items'], r['element'])))
    rf = refs.setdefault(r['element'], {}).setdefault(r['profile'], {'dmg': 0, 'ehp': 0})
    rf['dmg'] = max(rf['dmg'], sc['dmg'])
    rf['ehp'] = max(rf['ehp'], sc['ehp'])
for p in rows:
    rf = refs[p['element']][p['profile']]
    p['bal'] = round(p['dmg'] / rf['dmg'] + p['ehp'] / rf['ehp'], 4)
for el in refs:
    for prof in refs[el]:
        cand = [p for p in rows if p['element'] == el and p['profile'] == prof and p['mode'] == 'bal']
        if cand:
            max(cand, key=lambda p: p['bal'])['recommended'] = True
json.dump({'refs': refs, 'presets': rows}, open(os.path.join(SITE, 'presets.json'), 'w'), ensure_ascii=False)
print(len(rows), 'stuffs ;', sum(1 for p in rows if p['errors']), 'avec erreurs')
for p in rows:
    if p.get('recommended'):
        print(p['element'], p['profile'], f"{p['pa']}/{p['pm']}/{p['po']} niv {p['level']} bal {p['bal']} dmg {p['dmg']} ehp {p['ehp']} dopou {p['doPou']}")
