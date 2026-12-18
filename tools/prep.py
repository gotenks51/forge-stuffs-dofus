"""Prépare une base compacte (objets + panoplies) à partir des données dofusdude 3.8.

Sortie : data/db.json
  stats : liste des codes de stats
  items : [{id,n,t,slot,lvl,set,img,fx:[[code,min,max],...],cond,other:[texte effets non chiffrés]}]
  sets  : {id: {n, items:[ids], b:{count:[[code,val],...]}}}
"""
import json, re, sys, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW_E = os.path.join(ROOT, 'data', 'raw', 'equipment_raw.json')
RAW_S = os.path.join(ROOT, 'data', 'raw', 'sets_raw.json')
OUT = os.path.join(ROOT, 'data', 'db.json')

# nom d'effet dofusdude -> code court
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

WEAPON_TYPES = {'Épée', 'Marteau', 'Bâton', 'Dague', 'Baguette', 'Arc', 'Hache', 'Pelle',
                'Lance', 'Faux', 'Pioche'}
SLOT_OF = {'Amulette': 'amu', 'Anneau': 'ring', 'Chapeau': 'hat', 'Cape': 'cape',
           'Ceinture': 'belt', 'Bottes': 'boots', 'Bouclier': 'shield', 'Trophée': 'dofus',
           'Dofus': 'dofus', 'Familier': 'pet', 'Montilier': 'pet', 'Dragodinde': 'pet',
           'Muldo': 'pet', 'Volkorne': 'pet'}
for w in WEAPON_TYPES:
    SLOT_OF[w] = 'weapon'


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


def main():
    items_raw = json.load(open(RAW_E, encoding='utf-8'))['items']
    sets_raw = json.load(open(RAW_S, encoding='utf-8'))['sets']
    items = []
    for it in items_raw:
        slot = SLOT_OF.get(it['type']['name'])
        if not slot:
            continue
        fx, other = [], []
        for e in it.get('effects', []) or []:
            name = e['type']['name']
            code = STAT.get(name)
            if code:
                lo, hi = val(e)
                fx.append([code, lo, hi])
            elif e.get('formatted') and not name.startswith(('Échangeable', 'Attitude', 'Lié', 'Titre')):
                if name.startswith('dommages ') or name.startswith('vol ') or name.startswith('soins '):
                    other.append(e['formatted'])  # lignes de dégâts d'arme
                elif name == '-special spell-' or name.startswith(':') or '{{spell' in e['formatted']:
                    txt = re.sub(r'\{\{spell,\d+,\d+::([^}]*)\}\}', r'\1', e['formatted'])
                    other.append(txt)
        rec = {
            'id': it['ankama_id'], 'n': it['name'], 't': it['type']['name'], 'slot': slot,
            'lvl': it['level'], 'set': (it.get('parent_set') or {}).get('id'),
            'img': (it.get('image_urls') or {}).get('icon'), 'fx': fx,
        }
        if other:
            rec['other'] = other
        if it.get('conditions'):
            rec['cond'] = cond_tree(it['conditions'])
        if it.get('is_weapon'):
            rec['w'] = {'pa': it.get('ap_cost'), 'cc': it.get('critical_hit_probability'),
                        'po': [it.get('range', {}).get('min'), it.get('range', {}).get('max')]}
        items.append(rec)

    ids = {i['id'] for i in items}
    sets = {}
    for s in sets_raw:
        members = [i['id'] for i in items if i['set'] == s['ankama_id']]
        if len(members) < 2:
            continue
        b = {}
        for k, effs in (s.get('effects') or {}).items():
            if not effs:
                continue
            arr = []
            for e in effs:
                code = STAT.get(e['type']['name'])
                if code:
                    lo, hi = val(e)
                    arr.append([code, hi])
            if arr:
                b[k] = arr
        sets[s['ankama_id']] = {'n': s['name'], 'items': members, 'b': b}
    db = {'version': '3.8', 'stats': STAT_ORDER, 'items': items, 'sets': sets}
    json.dump(db, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('items', len(items), 'sets', len(sets), 'size', os.path.getsize(OUT))


if __name__ == '__main__':
    main()
