"""Modèle de personnage Iop + calcul des totaux et du score (référence, sans solveur).

Toutes les constantes du modèle sont ici, et reprises à l'identique dans le site (JS).
"""
import json, os, math

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = json.load(open(os.path.join(ROOT, 'data', 'db.json')))
ITEMS = {i['id']: i for i in DB['items']}
SETS = {int(k): v for k, v in DB['sets'].items()}

ELEMENTS = {  # élément -> (caractéristique, dommages élémentaires)
    'Terre': ('for', 'doT'), 'Feu': ('int', 'doF'), 'Eau': ('cha', 'doE'), 'Air': ('agi', 'doA'),
}

M = dict(
    LEVEL_SCORE=150,     # niveau utilisé pour noter (le niveau réel = objet le plus haut, min 150)
    BASE_PA=7, BASE_PM=3,
    PARCHO=100,          # parchotage complet (For, Int, Cha, Agi, Vita, Sagesse)
    BASE_PER_PA=11.0,    # dégâts de base moyens d'un sort Iop par PA
    PA_PER_CAST=3.5,     # coût moyen d'un sort -> nombre de lancers par tour = PA / 3.5
    SPELL_CRIT=15,       # taux critique de base moyen des sorts (%)
    CRIT_BASE_BONUS=0.2, # un coup critique ajoute ~20 % aux dégâts de base
    PUSH_CELLS=4,        # cases de poussée « bloquées » par tour (ex. 2 poussées de 2 cases)
    PM_BONUS=0.08,       # +8 % de dégâts effectifs par PM au-delà de 5 (on atteint la cible plus souvent)
    PM_CAP=7,            # au-delà de 7 PM, plus de bonus : la cible est atteinte de toute façon
    RES_CAP=50,          # plafond des résistances en PvP
    HP_REF=3000, RES_REF=0.15, HIT_REF=400,
    K_RPOU=0.5, K_RCRI=0.5,
    GELANO_EXO_PM=True,
)
GELANO_ID = next(i['id'] for i in DB['items'] if i['n'] == 'Gelano')
ALLOWED_DOFUS = {'Dofus Émeraude', 'Dofus Pourpre', 'Dofus Cawotte', 'Dofus Argenté', 'Dokoko',
                 'Dofus Cacao', 'Dofus de la Source', 'Dorigami', 'Dofus des Veilleurs'}


def elem_points(points):
    """Points de caractéristique -> stat élémentaire (paliers 1/2/3/4 points par stat)."""
    s, tier = 0, 0
    costs = [(100, 1), (100, 2), (100, 3), (10**9, 4)]
    for width, cost in costs:
        use = min(width, points // cost)
        s += use
        points -= use * cost
        if points < cost:
            break
    return s


def base_stats(element, level):
    char, _ = ELEMENTS[element]
    b = {k: 0 for k in DB['stats']}
    b['pa'] = M['BASE_PA']
    b['pm'] = M['BASE_PM']
    for k in ('for', 'int', 'cha', 'agi', 'vit', 'sag'):
        b[k] = M['PARCHO']
    b[char] += elem_points(5 * (level - 1))
    return b


def item_val(fx_entry):
    code, lo, hi = fx_entry
    return code, hi  # jet parfait (pour un malus, hi est la valeur la moins pénalisante)


def totals(item_ids, element, level=None, exo_gelano=True):
    its = [ITEMS[i] for i in item_ids]
    if level is None:
        level = max([150] + [i['lvl'] for i in its])
    t = base_stats(element, level)
    for it in its:
        for e in it['fx']:
            c, v = item_val(e)
            t[c] = t.get(c, 0) + v
    counts = {}
    for it in its:
        if it['set'] in SETS:
            counts[it['set']] = counts.get(it['set'], 0) + 1
    set_bonus = 0
    for s, c in counts.items():
        b = SETS[s]['b'].get(str(c))
        if b:
            for code, v in b:
                t[code] = t.get(code, 0) + v
        set_bonus += max(0, c - 1)
    if exo_gelano and M['GELANO_EXO_PM'] and GELANO_ID in item_ids:
        t['pm'] += 1
    t['_hp'] = 50 + 5 * level + t['vit']
    t['_level'] = level
    t['_setbonus'] = set_bonus
    t['_sets'] = counts
    return t


COND_STAT = {'PA': 'pa', 'PM': 'pm', 'Force': 'for', 'Intelligence': 'int', 'Chance': 'cha',
             'Agilité': 'agi', 'Vitalité': 'vit', 'Sagesse': 'sag'}


def cond_ok(node, t):
    if node is None:
        return True
    if node[0] in ('and', 'or'):
        r = [cond_ok(c, t) for c in node[1]]
        return all(r) if node[0] == 'and' else any(r)
    name, op, v = node
    if name == 'Bonus de panoplies':
        x = t['_setbonus']
    elif name in COND_STAT:
        x = t[COND_STAT[name]]
    else:
        return name in ('Être abonné', 'Kamas')
    return {'<': x < v, '>': x > v, '=': x == v}[op]


def validate(item_ids, element):
    t = totals(item_ids, element)
    errs = []
    slots = {}
    for i in item_ids:
        it = ITEMS[i]
        slots.setdefault(it['slot'], []).append(it)
        if not cond_ok(it.get('cond'), t):
            errs.append(f"condition non remplie : {it['n']}")
    lim = {'hat': 1, 'cape': 1, 'amu': 1, 'belt': 1, 'boots': 1, 'weapon': 1, 'shield': 1,
           'pet': 1, 'ring': 2, 'dofus': 6}
    for s, l in slots.items():
        if len(l) > lim[s]:
            errs.append(f'trop d’objets en {s}')
        if len({x['id'] for x in l}) != len(l):
            errs.append(f'doublon en {s}')
    return errs


def score(t, element, pa_used=None, pm_used=None):
    """Dégâts par tour (élément + poussée) et PV effectifs, calcul « exact » du modèle."""
    char, dom = ELEMENTS[element]
    L = M['LEVEL_SCORE']
    pa = t['pa'] if pa_used is None else pa_used
    pm = t['pm'] if pm_used is None else pm_used
    c = min(1.0, (M['SPELL_CRIT'] + t['cri']) / 100)
    mult = (100 + t[char] + t['pui']) / 100
    elem = pa * M['BASE_PER_PA'] * mult * (1 + M['CRIT_BASE_BONUS'] * c) \
        + pa / M['PA_PER_CAST'] * (t['do'] + t[dom] + c * t['doCri'])
    push = (L / 2 + 32 + t['doPou']) * M['PUSH_CELLS'] / 4
    pmf = 1 + M['PM_BONUS'] * (min(pm, M['PM_CAP']) - 5)
    dmg = (elem + push) * pmf
    hp = 50 + 5 * L + t['vit']
    r = sum(min(M['RES_CAP'], t[k]) for k in ('rT', 'rF', 'rE', 'rA', 'rN')) / 5 / 100
    f = sum(t[k] for k in ('fT', 'fF', 'fE', 'fA', 'fN')) / 5 / M['HIT_REF']
    ehp = hp / max(0.05, 1 - r - f) + M['K_RPOU'] * t['rPou'] + M['K_RCRI'] * t['rCri']
    return dict(dmg=dmg, elem=elem * pmf, push=push * pmf, ehp=ehp, hp=hp, res=r * 100)
