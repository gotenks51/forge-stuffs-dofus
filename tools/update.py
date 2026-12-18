"""Mise à jour complète des données à chaque patch de Dofus.

    python tools/update.py                 télécharge tout et reconstruit le site
    python tools/update.py --hors-ligne    reconstruit depuis les fichiers déjà téléchargés

Sources (aucune clé, aucun compte) :
  - objets et panoplies : API dofusdude (https://api.dofusdu.de), version du jeu comprise
  - classes, sorts, niveaux de sorts, variantes, icônes, portraits : fichiers du jeu exportés
    automatiquement par dofusdude sur GitHub (https://github.com/dofusdude/dofus3-main/releases)
  (DofusDB n'est plus utilisé : sa licence interdit les projets faits avec une IA.)

Étapes :
  1. téléchargement : data/raw/equipment_raw.json, sets_raw.json, version.json ;
     tables et archives d'images du jeu dans data/cache/dofus3-<version>/ (non versionné)
  2. normalisation : stats, conditions, dégâts d'armes, objets masqués (bl), Dofus rares (rare)
  3. icônes de tous les objets -> web/img/items.webp (64 colonnes, cases de 48 px) et champ ic
  4. portraits officiels de chaque classe, mâle et femelle -> web/img/classes/<id>-m.png / -f.png
  5. sorts de chaque classe -> web/spells.json et web/img/spells.webp
  6. web/db.json, puis résumé : objets ajoutés, retirés, modifiés

Remplace tools/prep.py, tools/build_assets.py et tools/export_site.py.
Données et images : propriété d'Ankama (projet de fan non commercial).
"""
import argparse, io, json, os, re, sys, tarfile, time, urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'data', 'raw')
CACHE = os.path.join(ROOT, 'data', 'cache')
WEB = os.path.join(ROOT, 'web')
DOFUSDUDE = 'https://api.dofusdu.de/dofus3/v1/fr'
UA = {'User-Agent': 'DofusStuff-update/1.0 (projet de fan)', 'Accept': 'application/json'}
CELL, COLS = 48, 64

# ---------------------------------------------------------------- normalisation des objets
STAT = {
    'PA': 'pa', 'PM': 'pm', 'Portée': 'po', 'Invocation': 'invo',
    'Vitalité': 'vit', 'Sagesse': 'sag', 'Force': 'for', 'Intelligence': 'int',
    'Chance': 'cha', 'Agilité': 'agi', 'Puissance': 'pui', '% Critique': 'cri',
    'Dommage': 'do', 'Dommage Terre': 'doT', 'Dommage Feu': 'doF', 'Dommage Eau': 'doE',
    'Dommage Air': 'doA', 'Dommage Neutre': 'doN', 'Dommage Critique': 'doCri',
    'Dommage Poussée': 'doPou', 'Soin': 'soin', 'Prospection': 'pp', 'Initiative': 'ini',
    'Tacle': 'tac', 'Fuite': 'fui', 'Retrait PA': 'retPA', 'Retrait PM': 'retPM',
    'Esquive PA': 'esqPA', 'Esquive PM': 'esqPM',
    '% Résistance Terre': 'rT', '% Résistance Feu': 'rF', '% Résistance Eau': 'rE',
    '% Résistance Air': 'rA', '% Résistance Neutre': 'rN',
    'Résistance Terre': 'fT', 'Résistance Feu': 'fF', 'Résistance Eau': 'fE',
    'Résistance Air': 'fA', 'Résistance Neutre': 'fN',
    'Résistance Poussée': 'rPou', 'Résistance Critiques': 'rCri',
    '% Résistance distance': 'rDist', '% Résistance mêlée': 'rMel',
    '% Dommages distance': 'dDist', '% Dommages mêlée': 'dMel',
    "% Dommages d'armes": 'dArm', '% Dommages aux sorts': 'dSort',
    'Puissance Pièges': 'puiPi', 'Dommage Pièges': 'doPi', 'Dommages Renvoyés': 'renv',
    'Pod': 'pod',
}
STAT_ORDER = list(dict.fromkeys(STAT.values()))
WEAPON_TYPES = {'Épée', 'Marteau', 'Bâton', 'Dague', 'Baguette', 'Arc', 'Hache', 'Pelle', 'Lance', 'Faux', 'Pioche'}
SLOT_OF = {'Amulette': 'amu', 'Anneau': 'ring', 'Chapeau': 'hat', 'Cape': 'cape', 'Ceinture': 'belt',
           'Bottes': 'boots', 'Bouclier': 'shield', 'Trophée': 'dofus', 'Dofus': 'dofus', 'Familier': 'pet',
           'Montilier': 'pet', 'Dragodinde': 'pet', 'Muldo': 'pet', 'Volkorne': 'pet'}
for _w in WEAPON_TYPES:
    SLOT_OF[_w] = 'weapon'
ELEM = {'Neutre': 'N', 'Terre': 'T', 'Feu': 'F', 'Eau': 'E', 'Air': 'A', 'du meilleur élément': 'B'}
# Dofus jouables sans quête d'exception : les autres sont « rares » (masqués sauf case cochée)
ALLOWED_DOFUS = {'Dofus Émeraude', 'Dofus Pourpre', 'Dofus Cawotte', 'Dofus Argenté', 'Dokoko', 'Dofus Cacao',
                 'Dofus de la Source', 'Dorigami', 'Dofus des Veilleurs'}
# poids du test « objet de PNJ/MJ » : sans recette et anormalement fort pour son niveau
BL_W = {'for': 1, 'int': 1, 'cha': 1, 'agi': 1, 'pui': 1, 'vit': 0.25, 'pa': 100, 'pm': 90, 'po': 50, 'cri': 10,
        'do': 20, 'doPou': 5, 'sag': 0.3, 'fT': 0.5, 'fF': 0.5, 'fE': 0.5, 'fA': 0.5, 'fN': 0.5,
        'rT': 5, 'rF': 5, 'rE': 5, 'rA': 5, 'rN': 5}


def log(*a):
    print(*a, flush=True)


def val(e):
    lo, hi = e['int_minimum'], e['int_maximum']
    if e.get('ignore_int_max') or hi == 0:
        return lo, lo
    return lo, hi


def cond_tree(c):
    """Arbre de conditions compact : ['and'|'or', [...]] ou [stat, op, valeur]."""
    if c is None:
        return None
    if c.get('is_operand'):
        k = c['condition']
        return [k['element']['name'], k['operator'], k['int_value']]
    return [c['relation'], [cond_tree(x) for x in c['children']]]


def blacklisted(rec, has_recipe):
    n = rec['n']
    if '(MJ)' in n or 'Jarbo' in n or n.startswith('Crack Sparrow'):
        return True
    if rec['slot'] in ('pet', 'dofus') or has_recipe:
        return False
    pw = sum(BL_W.get(c, 0) * max(0, v) for c, lo, v in rec['fx'])
    return pw / (rec['lvl'] + 20) > 10


def build_items(items_raw, sets_raw):
    items = []
    for it in items_raw:
        slot = SLOT_OF.get((it.get('type') or {}).get('name'))
        if not slot:
            continue
        fx, other, wdmg = [], [], []
        for e in it.get('effects') or []:
            name = e['type']['name']
            code = STAT.get(name)
            if code:
                lo, hi = val(e)
                fx.append([code, lo, hi])
            elif e.get('formatted') and not name.startswith(('Échangeable', 'Attitude', 'Lié', 'Titre')):
                m = re.match(r'^(dommages|vol|soins) (Neutre|Terre|Feu|Eau|Air|du meilleur élément)$', name)
                if m:
                    other.append(e['formatted'])  # lignes de dégâts d'arme
                    lo, hi = val(e)
                    wdmg.append([ELEM[m.group(2)], lo, hi, m.group(1)[0]])  # d = dommages, v = vol, s = soins
                elif name == '-special spell-' or name.startswith(':') or '{{spell' in e['formatted']:
                    other.append(re.sub(r'\{\{spell,\d+,\d+::([^}]*)\}\}', r'\1', e['formatted']))
        rec = {'id': it['ankama_id'], 'n': it['name'], 't': it['type']['name'], 'slot': slot, 'lvl': it['level'],
               'set': (it.get('parent_set') or {}).get('id'), 'fx': fx}
        if other:
            rec['other'] = other
        if it.get('conditions'):
            rec['cond'] = cond_tree(it['conditions'])
        if it.get('is_weapon'):
            rg = it.get('range') or {}
            rec['w'] = {'pa': it.get('ap_cost'), 'cc': it.get('critical_hit_probability'),
                        'po': [rg.get('min'), rg.get('max')]}
            if wdmg:
                rec['w'].update(dmg=wdmg, cb=it.get('critical_hit_bonus') or 0, nb=it.get('max_cast_per_turn') or 1)
        if blacklisted(rec, bool(it.get('recipe'))):
            rec['bl'] = 1
        if rec['t'] == 'Dofus' and rec['n'] not in ALLOWED_DOFUS:
            rec['rare'] = 1
        rec['_img'] = (it.get('image_urls') or {}).get('icon')
        items.append(rec)
    items.sort(key=lambda r: r['id'])

    sets = {}
    for s in sets_raw:
        members = [i['id'] for i in items if i['set'] == s['ankama_id']]
        if len(members) < 2:
            continue
        b = {}
        for k, effs in (s.get('effects') or {}).items():
            arr = []
            for e in effs or []:
                code = STAT.get(e['type']['name'])
                if code:
                    arr.append([code, val(e)[1]])
            if arr:
                b[k] = arr
        sets[str(s['ankama_id'])] = {'n': s['name'], 'items': members, 'b': b}
    return items, sets


# ---------------------------------------------------------------- téléchargements
def get(url, tries=4, binary=False):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                data = r.read()
            return data if binary else json.loads(data.decode('utf-8'))
        except Exception as e:  # réseau capricieux : on réessaie
            if k == tries - 1:
                raise RuntimeError(f'{url} : {e}')
            time.sleep(2 ** k)


def raw_path(name):
    return os.path.join(RAW, name)


def save_json(path, obj, compact=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        if compact:
            json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))
        else:
            json.dump(obj, f, ensure_ascii=False)


def load_json(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def tables_dir(version):
    return os.path.join(CACHE, f'dofus3-{version}')


def download_data():
    import spells as SP
    ver = get('https://api.dofusdu.de/dofus3/v1/meta/version')
    version = ver['version']
    log(f'Version du jeu : {version}')
    save_json(raw_path('version.json'), ver)
    log('Objets (dofusdude)…')
    eq = get(f'{DOFUSDUDE}/items/equipment/all')
    save_json(raw_path('equipment_raw.json'), eq)
    log('  ', len(eq['items']), 'équipements')
    log('Panoplies (dofusdude)…')
    st = get(f'{DOFUSDUDE}/sets/all')
    save_json(raw_path('sets_raw.json'), st)
    log('  ', len(st['sets']), 'panoplies')
    d = tables_dir(version)
    os.makedirs(d, exist_ok=True)
    for f in SP.TABLES + SP.ARCHIVES:
        p = os.path.join(d, f)
        if os.path.exists(p) and os.path.getsize(p) > 1000:
            continue
        log(f'Fichiers du jeu : {f}…')
        data = get(SP.RELEASE.format(v=version, f=f), binary=True)
        with open(p + '.part', 'wb') as fh:
            fh.write(data)
        os.replace(p + '.part', p)
    return version


def tar_images(path, names):
    """{nom de fichier: octets} pour les fichiers demandés d'une archive .tar.gz du jeu."""
    out = {}
    if not os.path.exists(path):
        return out
    with tarfile.open(path, 'r:gz') as t:
        for m in t:
            base = m.name.rsplit('/', 1)[-1]
            if m.isfile() and base in names:
                out[base] = t.extractfile(m).read()
    return out


def fetch_icons(items, version, offline):
    """Icône de chaque objet : archive du jeu, sinon téléchargement unitaire (gardé dans data/cache/icons)."""
    d = os.path.join(CACHE, 'icons')
    os.makedirs(d, exist_ok=True)
    urls = sorted({it['_img'] for it in items if it.get('_img')})
    name = lambda u: re.sub(r'[^\w.-]', '_', u.rsplit('/', 1)[-1])
    arch = tar_images(os.path.join(tables_dir(version), 'items_images_64.tar.gz'), {name(u) for u in urls})
    got, errs = {}, []
    for u in urls:
        if name(u) in arch:
            got[u] = arch[name(u)]

    def one(u):
        p = os.path.join(d, name(u))
        if not os.path.exists(p) and not offline:
            try:
                data = get(u, binary=True)
                with open(p, 'wb') as f:
                    f.write(data)
            except Exception as e:
                return u, None, str(e)
        return (u, open(p, 'rb').read(), None) if os.path.exists(p) else (u, None, 'absent')

    with ThreadPoolExecutor(16) as ex:
        for u, data, err in ex.map(one, [u for u in urls if u not in got]):
            if data:
                got[u] = data
            else:
                errs.append(err)
    log(f'  icônes : {len(got)}/{len(urls)} ({len(arch)} depuis l\'archive du jeu)'
        + (f', {len(errs)} introuvable(s)' if errs else ''))
    return got


def build_sheet(items, paths):
    from PIL import Image
    tiles, by = [], {}
    for it in items:
        p = paths.get(it.get('_img'))
        if not p:
            continue
        if p not in by:
            try:
                im = Image.open(io.BytesIO(p)).convert('RGBA')
            except Exception:
                continue
            by[p] = len(tiles)
            tiles.append(im)
        it['ic'] = by[p]
    rows = max(1, (len(tiles) + COLS - 1) // COLS)
    sheet = Image.new('RGBA', (COLS * CELL, rows * CELL), (0, 0, 0, 0))
    for k, im in enumerate(tiles):
        im = im.resize((CELL, CELL), Image.LANCZOS)
        sheet.paste(im, ((k % COLS) * CELL, (k // COLS) * CELL), im)
    out = os.path.join(WEB, 'img', 'items.webp')
    sheet.save(out, 'WEBP', quality=82, method=6)
    n = sum(1 for it in items if 'ic' in it)
    log(f'  planche : {len(tiles)} icônes, {n}/{len(items)} objets avec icône, {os.path.getsize(out) // 1024} Ko')


def portraits(classes, version):
    """Portraits officiels (mâle, femelle) de chaque classe -> web/img/classes/<id>-m.png et -f.png."""
    # Head_<id classe × 10> = mâle, Head_<id classe × 10 + 1> = femelle
    want = {f"Head_{c['id'] * 10 + (x == 'f')}-64.png": (c['id'], x) for c in classes for x in ('m', 'f')}
    imgs = tar_images(os.path.join(tables_dir(version), 'class_head_images_64.tar.gz'), set(want))
    d = os.path.join(WEB, 'img', 'classes')
    for fname, data in imgs.items():
        cid, sex = want[fname]
        with open(os.path.join(d, f'{cid}-{sex}.png'), 'wb') as f:
            f.write(data)
    have = {}
    for c in classes:
        have[c['id']] = [x for x in ('m', 'f') if os.path.exists(os.path.join(d, f"{c['id']}-{x}.png"))]
    log(f'  portraits : {sum(len(v) for v in have.values())} images pour {sum(1 for v in have.values() if v)}/{len(classes)} classes')
    return have


# Première tête de chaque classe (mâle, femelle) : identifiants de skin de la table Heads du jeu.
# Forgelance (20) et Bellaphone (21) n'en ont pas encore : elles gardent le portrait.
HEADS = {1: (2012, 2020), 2: (2028, 2036), 3: (2044, 2052), 4: (2060, 2068), 5: (2076, 2084),
         6: (2092, 2100), 7: (2108, 2116), 8: (2124, 2132), 9: (2140, 2148), 10: (2156, 2164),
         11: (2172, 2180), 12: (2188, 2196), 13: (2204, 2212), 14: (2220, 2228), 15: (2236, 2244),
         16: (3183, 3191), 17: (3289, 3297), 18: (3502, 3510)}
RENDERER = 'https://static.ankama.com/dofus/renderer/look/{}/full/1/300_400-10.png'


def characters(version, offline):
    """Personnage entier (mâle, femelle, couleurs de la classe) rendu par le serveur d'Ankama
    -> web/img/classes/<id>-<m|f>-full.webp ; renvoie {id classe: ['m', 'f']}."""
    from PIL import Image
    import io
    import spells as SP
    d = os.path.join(WEB, 'img', 'classes')
    have = {}
    for b in SP.records(os.path.join(tables_dir(version), 'breeds.json')):
        if b['id'] not in HEADS:
            continue
        for k, (x, sex) in enumerate((('m', 'male'), ('f', 'female'))):
            out = os.path.join(d, f"{b['id']}-{x}-full.webp")
            if not offline:
                parts = b[f'{sex}Look'].strip('{}').split('|')
                cols = SP.arr(b[f'{sex}Colors'])[:5]
                look = '{1|%s,%d|%s|%s}' % (parts[1].split(',')[0], HEADS[b['id']][k],
                                             ','.join(f'{i + 1}={c}' for i, c in enumerate(cols)),
                                             round(int(parts[3]) * 2.4))  # échelle du jeu × 2,4 : ~300 px
                try:
                    im = Image.open(io.BytesIO(get(RENDERER.format(look.encode().hex()), binary=True))).convert('RGBA')
                    box = im.getchannel('A').point(lambda a: 255 if a > 40 else 0).getbbox()
                    # on coupe l'ombre au sol et les marges vides
                    im = im.crop(box) if box else im
                    im.save(out, 'WEBP', quality=88, method=6)
                except Exception as e:
                    log(f"  personnage {b['id']}-{x} : {e}")
            if os.path.exists(out):
                have.setdefault(b['id'], []).append(x)
    log(f'  personnages entiers : {sum(len(v) for v in have.values())} images pour {len(have)} classes')
    return have


def spell_sheet(version, icon_ids):
    """Planche des icônes de sorts -> web/img/spells.webp ; renvoie {iconId: case}."""
    from PIL import Image
    names = {f'sort_{i}-48.png': i for i in icon_ids if i is not None}
    imgs = tar_images(os.path.join(tables_dir(version), 'spell_images_48.tar.gz'), set(names))
    idx, tiles = {}, []
    for fname in sorted(imgs, key=lambda n: names[n]):
        try:
            im = Image.open(io.BytesIO(imgs[fname])).convert('RGBA').resize((CELL, CELL), Image.LANCZOS)
        except Exception:
            continue
        idx[names[fname]] = len(tiles)
        tiles.append(im)
    if not tiles:
        return idx
    rows = (len(tiles) + COLS - 1) // COLS
    sheet = Image.new('RGBA', (COLS * CELL, rows * CELL), (0, 0, 0, 0))
    for k, im in enumerate(tiles):
        sheet.paste(im, ((k % COLS) * CELL, (k // COLS) * CELL), im)
    out = os.path.join(WEB, 'img', 'spells.webp')
    sheet.save(out, 'WEBP', quality=82, method=6)
    log(f'  icônes de sorts : {len(tiles)}, {os.path.getsize(out) // 1024} Ko')
    return idx


# ---------------------------------------------------------------- résumé des changements
def summary(old, new):
    if not old:
        log('Pas de version précédente : rien à comparer.')
        return
    o = {i['id']: i for i in old.get('items', [])}
    n = {i['id']: i for i in new['items']}
    keys = ('n', 'lvl', 'slot', 'set', 'fx', 'cond', 'w')
    added = [n[i] for i in n if i not in o]
    removed = [o[i] for i in o if i not in n]
    changed = [n[i] for i in n if i in o and any(o[i].get(k) != n[i].get(k) for k in keys)]
    log(f'\nRésumé depuis la version précédente ({old.get("version", "?")} -> {new["version"]}) :')
    log(f'  {len(added)} objet(s) ajouté(s), {len(removed)} retiré(s), {len(changed)} modifié(s)')
    for title, lst in (('Ajoutés', added), ('Retirés', removed), ('Modifiés', changed)):
        if lst:
            names = ', '.join(f"{i['n']} ({i['lvl']})" for i in lst[:25])
            log(f'  {title} : {names}' + (f' … et {len(lst) - 25} autres' if len(lst) > 25 else ''))
    for i in changed[:10]:
        a, b = o[i['id']], i
        diffs = [k for k in keys if a.get(k) != b.get(k)]
        log(f"    {b['n']} : " + ', '.join(f'{k} {a.get(k)} -> {b.get(k)}' if k != 'fx' else
                                        'effets ' + fx_diff(a['fx'], b['fx']) for k in diffs))
    so, sn = set(old.get('sets', {})), set(new['sets'])
    log(f'  panoplies : {len(sn - so)} ajoutée(s), {len(so - sn)} retirée(s), {len(sn)} au total')


def fx_diff(a, b):
    da = {e[0]: e[1:] for e in a}
    db = {e[0]: e[1:] for e in b}
    out = []
    for k in sorted(set(da) | set(db)):
        if da.get(k) != db.get(k):
            out.append(f"{k} {da.get(k, '-')}→{db.get(k, '-')}")
    return ' '.join(out)


# ---------------------------------------------------------------- programme
def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--hors-ligne', action='store_true', help='ne rien télécharger : data/raw et data/cache')
    a = ap.parse_args()
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import spells as SP

    version = load_json(raw_path('version.json'))['version'] if a.hors_ligne else download_data()
    items_raw = load_json(raw_path('equipment_raw.json'))['items']
    sets_raw = load_json(raw_path('sets_raw.json'))['sets']
    items, sets = build_items(items_raw, sets_raw)
    log(f'Base : {len(items)} équipements, {len(sets)} panoplies, '
        f'{sum(1 for i in items if i.get("bl"))} masqués (PNJ/MJ), {sum(1 for i in items if i.get("rare"))} Dofus rares')

    log('Icônes des objets…')
    build_sheet(items, fetch_icons(items, version, a.hors_ligne))

    log('Classes et sorts…')
    td = tables_dir(version)
    spells_raw = SP.records(os.path.join(td, 'spells.json'))
    used = SP.class_spell_ids(td)
    sheet = spell_sheet(version, {s.get('iconId') for s in spells_raw if s['id'] in used})
    del spells_raw
    classes, sp = SP.build(version, td, sheet.get, log)
    save_json(os.path.join(WEB, 'spells.json'), sp, compact=True)
    log(f"  web/spells.json : {sum(len(c) for c in sp['classes'].values())} sorts, "
        f"{os.path.getsize(os.path.join(WEB, 'spells.json')) // 1024} Ko")
    art = portraits(classes, version)
    full = characters(version, a.hors_ligne)
    # coûts des caractéristiques par classe (référence ; le moteur suppose les mêmes pour toutes)
    save_json(raw_path('breeds.json'), {str(c['id']): dict(n=c['n'], **c['costs']) for c in classes})
    same = len({json.dumps(c['costs'], sort_keys=True) for c in classes}) == 1
    log('  coûts des caractéristiques : ' + ('identiques pour toutes les classes' if same else
                                              'DIFFÉRENTS selon la classe : à reporter dans core.js et reqsolve.py'))
    db_classes = sorted([dict(id=c['id'], n=c['n'], **({'art': art[c['id']]} if art.get(c['id']) else {}),
                              **({'full': full[c['id']]} if full.get(c['id']) else {}))
                         for c in classes], key=lambda c: c['n'])

    for it in items:
        it.pop('_img', None)
    db = {'version': version, 'updated': time.strftime('%Y-%m-%d'), 'stats': STAT_ORDER,
          'items': items, 'sets': sets, 'classes': db_classes}
    out = os.path.join(WEB, 'db.json')
    old = load_json(out) if os.path.exists(out) else None
    save_json(out, db, compact=True)
    log(f'web/db.json écrit ({os.path.getsize(out) // 1024} Ko).')
    summary(old, db)


if __name__ == '__main__':
    main()
