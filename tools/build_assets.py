"""Planche de sprites des icônes d'objets + icônes de stats et de classes pour le site.

Sortie : site/img/items.webp (cases de 48 px, 64 par ligne), site/img/stats/*.png,
site/img/classes/*.png, data/icon_index.json {item_id: index}.
"""
import json, re, os, shutil
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = '/home/claude/ext/DofusItems2/images'
DB = json.load(open(os.path.join(ROOT, 'data', 'db.json')))
OUT = os.path.join(ROOT, 'site', 'img')
os.makedirs(os.path.join(OUT, 'stats'), exist_ok=True)
os.makedirs(os.path.join(OUT, 'classes'), exist_ok=True)
CELL, COLS = 48, 64

idx, tiles = {}, []
by_icon = {}
for it in DB['items']:
    m = re.search(r'/item/(\d+)-64', it.get('img') or '')
    if not m:
        continue
    ic = m.group(1)
    p = os.path.join(SRC, ic + '.png')
    if not os.path.exists(p):
        continue
    if ic not in by_icon:
        by_icon[ic] = len(tiles)
        tiles.append(p)
    idx[it['id']] = by_icon[ic]
rows = (len(tiles) + COLS - 1) // COLS
sheet = Image.new('RGBA', (COLS * CELL, rows * CELL), (0, 0, 0, 0))
for k, p in enumerate(tiles):
    im = Image.open(p).convert('RGBA').resize((CELL, CELL), Image.LANCZOS)
    sheet.paste(im, ((k % COLS) * CELL, (k // COLS) * CELL), im)
sheet.save(os.path.join(OUT, 'items.webp'), 'WEBP', quality=82, method=6)
json.dump(idx, open(os.path.join(ROOT, 'data', 'icon_index.json'), 'w'))
print('icônes', len(tiles), 'objets couverts', len(idx), '/', len(DB['items']), 'planche', sheet.size,
      os.path.getsize(os.path.join(OUT, 'items.webp')) // 1024, 'Ko')

STATS = ['pa', 'pm', 'po', 'pv', 'terre', 'feu', 'eau', 'air', 'neutre', 'puissance', 'critique', 'dommages',
         'dommagesCritiques', 'dmgPoussee', 'resPoussee', 'resCrit', 'resTerre', 'resFeu', 'resEau', 'resAir',
         'resNeutre', 'sagesse', 'pp', 'initiative', 'tacle', 'fuite', 'retraitPA', 'retraitPM', 'esquivePA',
         'esquivePM', 'invocation', 'soin', 'multiElement', 'resTous']
for s in STATS:
    shutil.copy(f'/home/claude/ext/Dofus_Build/public/icons/{s}.png', os.path.join(OUT, 'stats', s + '.png'))
for f in os.listdir('/home/claude/ext/Dofus_Build/public/breeds'):
    im = Image.open(f'/home/claude/ext/Dofus_Build/public/breeds/{f}').convert('RGBA').resize((64, 64), Image.LANCZOS)
    im.save(os.path.join(OUT, 'classes', f.replace('symbol_', '')), optimize=False)
print('stats', len(STATS), 'classes', len(os.listdir(os.path.join(OUT, 'classes'))))
