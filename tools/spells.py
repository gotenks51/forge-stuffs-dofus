"""Classes, portraits et sorts depuis les données du jeu (utilisé par tools/update.py).

Source : exports automatiques des fichiers de Dofus 3 publiés par dofusdude sur GitHub
(https://github.com/dofusdude/dofus3-main/releases, un dossier par version du jeu).
Tables Unity : breeds.json, spells.json, spell_levels.json, spell_variants.json, fr.json (textes).

Sortie web/spells.json :
  {"v": version, "classes": {"<id classe>": [sort, ...]}}
  sort  = {"id", "n" (nom), "ic" (case dans img/spells.webp), "var" (id de la variante), "g": [niveaux]}
  niveau = {"l": niveau du personnage requis, "pa", "po": [min, max], "lt": lancers par tour (0 = illimité),
            "lc": lancers par cible (0 = illimité), "cd": relance en tours, "ic0": relance initiale,
            "cc": % critique de base, "d": [lignes], "c": [lignes en critique], "pou": cases de poussée}
  "rem": {"<id classe>": [PA, PM]} : points de PA et de PM qu'un adversaire de cette classe tente de retirer par tour
  ligne = [élément, min, max, poids, vol]  élément N/T/F/E/A ou B (meilleur élément) ;
          poids = probabilité de l'effet (1 sauf effets aléatoires) ; vol = 1 pour un vol de vie
"""
import json, os

RELEASE = 'https://github.com/dofusdude/dofus3-main/releases/download/{v}/{f}'
TABLES = ['breeds.json', 'spells.json', 'spell_levels.json', 'spell_variants.json', 'fr.json']
ARCHIVES = ['items_images_64.tar.gz', 'spell_images_48.tar.gz', 'class_head_images_64.tar.gz']
# actionId -> (élément, vol)
DMG = {100: ('N', 0), 97: ('T', 0), 99: ('F', 0), 96: ('E', 0), 98: ('A', 0),
       95: ('N', 1), 92: ('T', 1), 94: ('F', 1), 91: ('E', 1), 93: ('A', 1), 2822: ('B', 0)}
PUSH = 5
# retraits de PA/PM sur un ennemi (actionId -> PA ou PM) ; vols compris. Les blocages (Duel, Retraite Anticipée…,
# 20 points ou plus) ne sont pas des retraits esquivables : ignorés.
REMOVE = {101: 'pa', 84: 'pa', 168: 'pa', 1079: 'pa', 127: 'pm', 77: 'pm', 169: 'pm', 1080: 'pm'}
REM_BUDGET = 6   # PA qu'un adversaire consacre au retrait par tour (la moitié de ses PA ; le reste sert à frapper)


def removal(effects):
    out = {'pa': 0.0, 'pm': 0.0}
    for e in effects:
        if e.get('triggers', 'I') != 'I' or e['actionId'] not in REMOVE or not hits_enemy(e.get('targetMask')):
            continue
        lo, hi = e['diceNum'], e['diceSide'] or e['diceNum']
        w = e['random'] / 100 if e.get('random') else 1
        out[REMOVE[e['actionId']]] += (lo + max(lo, hi)) / 2 * w
    return out


def removal_profile(spell_rows):
    """Points de PA / PM qu'un adversaire de la classe tente de retirer par tour, avec REM_BUDGET PA :
    meilleurs sorts de retrait (points par PA), lancers par tour et relance comptés, une variante par paire."""
    res = []
    for k in ('pa', 'pm'):
        opts = []
        for r in spell_rows:
            v = r['rem'][k]
            if v <= 0 or v >= 20 or r['pa'] <= 0:
                continue
            per_turn = min(r['lt'] or 99, r['lc'] or 99)
            if r['cd']:
                per_turn = min(per_turn, 1) / r['cd']
            opts.append((v / r['pa'], v, r['pa'], per_turn, r['pair']))
        opts.sort(reverse=True)
        left, got, used = REM_BUDGET, 0.0, set()
        for _, v, pa, n, pair in opts:
            if pair in used:
                continue
            used.add(pair)
            k_casts = min(n, left / pa)
            got += k_casts * v
            left -= k_casts * pa
            if left <= 1e-9:
                break
        res.append(round(got, 2))
    return res


def records(path):
    with open(path, encoding='utf-8') as f:
        d = json.load(f)
    return [r['data'] for r in d['references']['RefIds']]


def arr(x):
    return x['Array'] if isinstance(x, dict) and 'Array' in x else (x or [])


def hits_enemy(mask):
    """Effet appliqué à un ennemi ordinaire, sans condition d'état ni de famille de monstre."""
    toks = [t for t in (mask or '').split(',') if t]
    if not toks:
        return True
    if any(len(t) != 1 for t in toks):  # E123, *E123, F50000, ICH{…}, imp… : effet conditionnel
        return False
    return 'A' in toks or 'J' in toks


def lines(effects):
    out, push = [], 0
    for e in effects:
        if e.get('triggers', 'I') != 'I':
            continue
        if e['actionId'] == PUSH and hits_enemy(e.get('targetMask')):
            push = max(push, e['diceNum'])
            continue
        if e['actionId'] not in DMG or e.get('duration', 0) or not hits_enemy(e.get('targetMask')):
            continue
        el, steal = DMG[e['actionId']]
        lo, hi = e['diceNum'], e['diceSide'] or e['diceNum']
        w = round(e['random'] / 100, 4) if e.get('random') else 1
        out.append([el, min(lo, hi), max(lo, hi), w, steal])
    return out, push


def class_spell_ids(tables_dir):
    """Identifiants des sorts de classe (sorts de base et leurs variantes)."""
    want = set()
    for b in records(os.path.join(tables_dir, 'breeds.json')):
        want |= set(arr(b['breedSpellsId']))
    for v in records(os.path.join(tables_dir, 'spell_variants.json')):
        want |= set(arr(v['spellIds']))
    return want


def build(version, tables_dir, icon_index, log):
    """Lit les tables du jeu et renvoie (classes, sorts) ; icon_index(iconId) -> case de la planche."""
    T = json.load(open(os.path.join(tables_dir, 'fr.json'), encoding='utf-8'))['entries']
    txt = lambda i: T.get(str(i), '')
    breeds = sorted(records(os.path.join(tables_dir, 'breeds.json')), key=lambda b: b['id'])
    spells = {s['id']: s for s in records(os.path.join(tables_dir, 'spells.json'))}
    variants = records(os.path.join(tables_dir, 'spell_variants.json'))
    want = set()
    for b in breeds:
        want |= set(arr(b['breedSpellsId']))
    for v in variants:
        want |= set(arr(v['spellIds']))
    levels = {}
    for lv in records(os.path.join(tables_dir, 'spell_levels.json')):
        if lv['spellId'] in want:
            levels[lv['id']] = lv

    classes, out, rem = [], {}, {}
    for b in breeds:
        costs = {k: [arr(x['values']) for x in arr(b[f'statsPointsFor{n}'])] for k, n in
                 (('for', 'Strength'), ('int', 'Intelligence'), ('cha', 'Chance'), ('agi', 'Agility'),
                  ('vit', 'Vitality'), ('sag', 'Wisdom'))}
        look = lambda s: int(s.strip('{}').split('|')[1].split(',')[0])
        classes.append({'id': b['id'], 'n': txt(b['shortNameId']), 'costs': costs,
                        'skin': {'m': look(b['maleLook']), 'f': look(b['femaleLook'])}})
        pair = {}
        for v in variants:
            if v['breedId'] == b['id'] and len(arr(v['spellIds'])) == 2:
                a, c = arr(v['spellIds'])
                pair[a], pair[c] = c, a
        order = []
        for sid in arr(b['breedSpellsId']):
            for x in (sid, pair.get(sid)):
                if x and x not in order:
                    order.append(x)
        lst, rem_rows = [], []
        for sid in order:
            s = spells.get(sid)
            if not s:
                continue
            grades = []
            for lid in arr(s['spellLevels']):
                lv = levels.get(lid)
                if not lv:
                    continue
                d, pou = lines(arr(lv['effects']))
                c, pou2 = lines(arr(lv['criticalEffect']))
                g = {'l': lv['minPlayerLevel'], 'pa': lv['apCost'], 'po': [lv['minRange'], lv['range']],
                     'lt': lv['maxCastPerTurn'], 'lc': lv['maxCastPerTarget'], 'cd': lv['minCastInterval'],
                     'ic0': lv['initialCooldown'], 'cc': lv['criticalHitProbability'] if c else 0, 'd': d, 'c': c}
                if max(pou, pou2):
                    g['pou'] = max(pou, pou2)
                grades.append(g)
            if not grades:
                continue
            top = max((levels[l] for l in arr(s['spellLevels']) if l in levels), key=lambda x: x['minPlayerLevel'])
            rm = removal(arr(top['effects']))
            if rm['pa'] or rm['pm']:
                rem_rows.append({'rem': rm, 'pa': top['apCost'], 'lt': top['maxCastPerTurn'], 'lc': top['maxCastPerTarget'],
                                 'cd': top['minCastInterval'], 'pair': min(sid, pair.get(sid) or sid)})
            grades.sort(key=lambda g: g['l'])
            rec = {'id': sid, 'n': txt(s['nameId']), 'var': pair.get(sid), 'g': grades}
            ic = icon_index(s.get('iconId'))
            if ic is not None:
                rec['ic'] = ic
            lst.append(rec)
        out[str(b['id'])] = lst
        rem[str(b['id'])] = removal_profile(rem_rows)
        log(f"  {txt(b['shortNameId'])} : {len(lst)} sorts, {sum(1 for x in lst if x['g'][-1]['d'])} qui font des dégâts")
    return classes, {'v': version, 'classes': out, 'rem': rem}
