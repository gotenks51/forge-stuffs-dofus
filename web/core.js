// Moteur : totaux, conditions, score et optimiseur local, pour toute classe et tout niveau.
// La version Python (src/) applique exactement les mêmes formules.
(function (root) {
  const M = {
    PARCHO: 100, BASE_PER_PA: 11.0, PA_PER_CAST: 3.5, SPELL_CRIT: 15, CRIT_BASE_BONUS: 0.2,
    PM_BONUS: 0.08, PM_CAP: 6, RES_CAP: 50, HIT_REF: 400, K_RPOU: 0.5, K_RCRI: 0.5, PVP_RES: 30,
    // combat (voir fight) : 4 tours ; en PvM, attaqué 7 tours sur 10 ; en PvP, un quart des tours il faut sortir du tacle
    FIGHT_T: 4, ATK_PVM: 0.7, LEAVE: 0.25, OPP_RET: 100, OPP_TAC: 50,
  };
  const EL = { Terre: ['for', 'doT'], Feu: ['int', 'doF'], Eau: ['cha', 'doE'], Air: ['agi', 'doA'] };
  const COND_STAT = { PA: 'pa', PM: 'pm', Force: 'for', Intelligence: 'int', Chance: 'cha', 'Agilité': 'agi', 'Vitalité': 'vit', Sagesse: 'sag' };
  const LIMIT = { hat: 1, cape: 1, amu: 1, belt: 1, boots: 1, weapon: 1, shield: 1, pet: 1, ring: 2, dofus: 6 };
  const RES = ['rT', 'rF', 'rE', 'rA', 'rN'], FIX = ['fT', 'fF', 'fE', 'fA', 'fN'];

  function elemPoints(points) {
    let s = 0;
    for (const [width, cost] of [[100, 1], [100, 2], [100, 3], [1e9, 4]]) {
      const use = Math.min(width, Math.floor(points / cost));
      s += use; points -= use * cost;
      if (points < cost) break;
    }
    return s;
  }

  // Requête : { level, elements:[...], cells, mode:'pvp'|'pvm', goal:'bal'|'dmg'|'ehp'|'sag'|'pp',
  //             w, minpa, minpm, minpo, exo, roll, rare, excluded:[ids],
  //             parcho:{stat:0..100} (100 par défaut), base:{stat:valeur} ou null (= répartition auto),
  //             exos : 'auto' (choisis par l'optimiseur) | 'none' | 'main' (xpa, xpm, xpo : 0 ou 1) }
  const CARACS = ['vit', 'sag', 'for', 'int', 'cha', 'agi'];
  const totalPoints = R => 5 * (R.level - 1);
  function statCost(k, v) { // points de caractéristique pour obtenir v dans la stat
    v = Math.max(0, Math.floor(v || 0));
    if (k === 'vit') return v;
    if (k === 'sag') return 3 * v;
    let c = 0;
    for (const [width, cost] of [[100, 1], [100, 2], [100, 3], [1e9, 4]]) {
      const u = Math.min(width, v); c += u * cost; v -= u;
      if (!v) break;
    }
    return c;
  }
  // répartition auto : tout dans les éléments ; avec R._cap (choisi par le site, R.pts = 'best'), chaque élément
  // s'arrête à _cap et le reste des points va en Vitalité (ex. 300 Force puis Vitalité, comme beaucoup de stuffs PvP)
  function autoBase(R) {
    const b = { vit: 0, sag: 0, for: 0, int: 0, cha: 0, agi: 0 };
    const els = R.elements.length ? R.elements : ['Terre'];
    const share = Math.floor(totalPoints(R) / els.length), cap = R._cap;
    for (const e of els) b[EL[e][0]] += cap == null ? elemPoints(share) : Math.min(cap, elemPoints(share));
    if (cap != null) b.vit = Math.max(0, totalPoints(R) - CARACS.reduce((s, k) => s + statCost(k, b[k]), 0));
    return b;
  }
  // paliers essayés : tout dans les éléments, puis arrêt à 300, 200, 100 ou 0 et le reste en Vitalité
  function capList(R) {
    const els = R.elements.length ? R.elements : ['Terre'];
    const full = elemPoints(Math.floor(totalPoints(R) / els.length));
    return [null, ...[300, 200, 100, 0].filter(c => c < full)];
  }
  const capAuto = R => R.pts === 'best' && !R.base && !R._capFixed;
  const pointsBase = R => R.base ? Object.fromEntries(CARACS.map(k => [k, Math.max(0, Math.floor(R.base[k] || 0))])) : autoBase(R);
  const parchoOf = (R, k) => R.parcho && R.parcho[k] != null ? Math.max(0, Math.min(M.PARCHO, Math.floor(R.parcho[k]))) : M.PARCHO;
  const pointsLeft = R => { const b = pointsBase(R); return totalPoints(R) - CARACS.reduce((s, k) => s + statCost(k, b[k]), 0); };
  // copie rapide des totaux : objets de forme fixe (toutes les stats + _setbonus, _sets)
  const CLONERS = new WeakMap();
  function cloner(stats) {
    let f = CLONERS.get(stats);
    if (!f) {
      const keys = [...new Set([...stats, 'pa', 'pm', 'po', ...CARACS, '_setbonus', '_sets', '_wid', '_dfx'])];
      try { f = new Function('b', 'return {' + keys.map(k => `${JSON.stringify(k)}: b[${JSON.stringify(k)}] || 0`).join(',') + '};'); }
      catch (e) { f = b => { const o = {}; for (const k of keys) o[k] = b[k] || 0; return o; }; } // page qui interdit new Function
      CLONERS.set(stats, f);
    }
    return f;
  }
  function baseStats(stats, R) {
    const b = {};
    for (const k of stats) b[k] = 0;
    b.pa = R.level >= 100 ? 7 : 6; b.pm = 3;
    const P = pointsBase(R);
    for (const k of CARACS) b[k] = parchoOf(R, k) + P[k];
    return cloner(stats)(b);
  }
  // jets : 'max' parfaits, 'good' bons jets (80 % de la fourchette, réaliste), 'avg' moyens ; arrondi 0,5 vers le haut
  const itemVal = (e, roll) => roll === 'avg' ? Math.round((e[1] + e[2]) / 2)
    : roll === 'good' ? Math.floor((2 * e[1] + 8 * e[2]) / 10 + 0.5) : e[2];
  // lignes d'un objet : jets (R.roll), puis l'exemplaire de l'utilisateur, R.ov[id] = {stat: valeur} :
  // valeur exacte d'une ligne de l'objet (jet réglé, overmax) ou ligne ajoutée (forgemagie).
  // PA, PM et PO passent par les exos (règles à part) : jamais par R.ov.
  function itemLines(it, R) {
    const ov = R.ov && R.ov[it.id];
    if (!ov) return it.fx.map(e => [e[0], itemVal(e, R.roll)]);
    const out = [], seen = new Set();
    for (const e of it.fx) {
      const k = e[0];
      if (k in ov && !EXO_SET.has(k)) { if (!seen.has(k)) { out.push([k, Math.trunc(+ov[k] || 0)]); seen.add(k); } }
      else out.push([k, itemVal(e, R.roll)]);
    }
    for (const k in ov) if (k !== 'x' && !seen.has(k) && !EXO_SET.has(k) && !it.fx.some(e => e[0] === k)) out.push([k, Math.trunc(+ov[k] || 0)]);
    return out;
  }

  // ---------- exos (forgemagie exotique) ----------
  // Règles : seuls 1 PA, 1 PM et 1 PO exotiques comptent ; un exo par objet ; l'objet ne doit pas déjà
  // avoir la stat ; objets forgemageables seulement. Plafonds du personnage : 12 PA, 6 PM, 6 PO.
  const CAP = { pa: 12, pm: 6, po: 6 };
  const EXO = ['pa', 'pm', 'po'];
  const EXO_SET = new Set(EXO);
  const FORGE = new Set(['hat', 'cape', 'amu', 'belt', 'boots', 'ring', 'weapon', 'shield']);
  const NOEXO = { pa: 0, pm: 0, po: 0 };
  // ordre d'essai : le plus d'exos d'abord, PA avant PM avant PO
  const EXO_SETS = [[1, 1, 1], [1, 1, 0], [1, 0, 1], [0, 1, 1], [1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]]
    .map(([pa, pm, po]) => ({ pa, pm, po }));
  const canExo = (it, k) => FORGE.has(it.slot) && !it.fx.some(e => e[0] === k);
  // exo déjà présent sur l'exemplaire de l'utilisateur (R.ov[id].x = 'pa' | 'pm' | 'po', ex. cape exo PA achetée)
  const fixedExo = (it, R) => { const o = R && R.ov && R.ov[it.id]; return o && EXO_SET.has(o.x) && canExo(it, o.x) ? o.x : null; };
  // objet qui porte chaque exo demandé (un objet différent par exo), ou null si impossible ;
  // un exo de l'exemplaire reste sur son objet, qui ne peut pas en porter un autre
  function exoAssign(items, want, R) {
    const out = {}, used = new Set();
    for (const it of items) { const k = fixedExo(it, R); if (k && want[k] && !(k in out)) { out[k] = it.id; used.add(it.id); } }
    for (const it of items) if (fixedExo(it, R)) used.add(it.id);
    const need = EXO.filter(k => want[k] && !(k in out));
    const go = j => {
      if (j === need.length) return true;
      for (const it of items) if (!used.has(it.id) && canExo(it, need[j])) {
        used.add(it.id); out[need[j]] = it.id;
        if (go(j + 1)) return true;
        used.delete(it.id);
      }
      return false;
    };
    return go(0) ? out : null;
  }
  // faisable ? (condition de Hall : pour chaque groupe de types, assez d'objets qui peuvent en porter un)
  function exoFeasible(masks, x) {
    const want = (x.pa ? 1 : 0) | (x.pm ? 2 : 0) | (x.po ? 4 : 0);
    for (let S = 1; S < 8; S++) {
      if ((S & want) !== S) continue;
      const need = (S & 1) + (S >> 1 & 1) + (S >> 2 & 1);
      let n = 0;
      for (const m of masks) if (m & S) n++;
      if (n < need) return false;
    }
    return true;
  }
  const exoMask = it => it._xm ?? (it._xm = exoMask0(it));
  const exoMask0 = it => !FORGE.has(it.slot) ? 0 : EXO.reduce((m, k, j) => m | (it.fx.some(e => e[0] === k) ? 0 : 1 << j), 0);
  const condHasPaPm = n => !n ? false : (n[0] === 'and' || n[0] === 'or') ? n[1].some(condHasPaPm) : n[0] === 'PA' || n[0] === 'PM';
  // exos à essayer pour ce stuff
  function exoCandidates(items, R) {
    const mode = R.exos || 'auto', F = { pa: 0, pm: 0, po: 0 }, free = [];
    for (const it of items) { const k = fixedExo(it, R); if (k) F[k] = 1; else free.push(it); }
    const orF = x => ({ pa: x.pa | F.pa, pm: x.pm | F.pm, po: x.po | F.po });
    if (mode === 'none') return [F]; // seulement les exos déjà sur tes exemplaires
    if (mode === 'main') return [orF({ pa: R.xpa ? 1 : 0, pm: R.xpm ? 1 : 0, po: R.xpo ? 1 : 0 })];
    const masks = free.map(exoMask), out = [], seen = new Set();
    for (const x of EXO_SETS) {
      const y = { pa: F.pa ? 0 : x.pa, pm: F.pm ? 0 : x.pm, po: F.po ? 0 : x.po };
      if (!exoFeasible(masks, y)) continue;
      const z = orF(y), key = z.pa + 2 * z.pm + 4 * z.po;
      if (!seen.has(key)) { seen.add(key); out.push(z); }
    }
    return out;
  }
  const maximal = ok => ok.filter(x => !ok.some(y => y !== x && EXO.every(k => y[k] >= x[k])));

  // totaux en deux temps : somme base + objets + panoplies (rawTotals), puis exos et plafonds (finish)
  function totals(db, items, R, exo = NOEXO) { return finish(rawTotals(db, items, R), R, exo); }
  function rawTotals(db, items, R, base) {
    const t = cloner(db.stats)(base || baseStats(db.stats, R));
    for (const it of items) {
      for (const [k, v] of itemLines(it, R)) t[k] = (t[k] || 0) + v;
      if (it.slot === 'weapon') { t._wid = it.id; weaponSpell(it); }
      if (FXBIT[it.id]) t._dfx |= FXBIT[it.id];
    }
    const counts = {};
    for (const it of items) if (it.set != null && db.sets[it.set]) counts[it.set] = (counts[it.set] || 0) + 1;
    let setbonus = 0;
    for (const [s, c] of Object.entries(counts)) {
      const b = db.sets[s].b[String(c)];
      if (b) for (const [code, v] of b) t[code] = (t[code] || 0) + v;
      if (c >= 2) setbonus += 1; // règle 3.7 : nombre de panoplies qui donnent un bonus
    }
    t._setbonus = setbonus; t._sets = counts;
    return t;
  }
  // rawTotals(autres objets) + un objet : même résultat exact, sans tout resommer
  function addItem(db, p, it, R) {
    const t = cloner(db.stats)(p);
    for (const [k, v] of itemLines(it, R)) t[k] = (t[k] || 0) + v;
    if (it.slot === 'weapon') { t._wid = it.id; weaponSpell(it); }
    if (FXBIT[it.id]) t._dfx |= FXBIT[it.id];
    if (it.set != null && db.sets[it.set]) {
      const st = it.set, c = p._sets[st] || 0, B = db.sets[st].b;
      const old = B[String(c)], nw = B[String(c + 1)];
      if (old) for (const [code, v] of old) t[code] -= v;
      if (nw) for (const [code, v] of nw) t[code] = (t[code] || 0) + v;
      if (c === 1) t._setbonus += 1; // la panoplie devient active
      t._sets = Object.assign({}, p._sets); t._sets[st] = c + 1;
    }
    return t;
  }
  function finish(t, R, exo) {
    const over = {};
    for (const k of EXO) {
      t[k] = (t[k] || 0) + (exo[k] || 0);
      if (t[k] > CAP[k]) { over[k] = t[k] - CAP[k]; t[k] = CAP[k]; }
    }
    t._exo = exo; t._over = over;
    t._level = R.level; t._hp = 50 + 5 * R.level + t.vit;
    return t;
  }

  function condOk(node, t) {
    if (!node) return true;
    if (node[0] === 'and' || node[0] === 'or') {
      const r = node[1].map(c => condOk(c, t));
      return node[0] === 'and' ? r.every(Boolean) : r.some(Boolean);
    }
    const [name, op, v] = node;
    let x;
    if (name === 'Bonus de panoplies') x = t._setbonus;
    else if (COND_STAT[name]) x = t[COND_STAT[name]];
    else return name === 'Être abonné' || name === 'Kamas';
    return op === '<' ? x < v : op === '>' ? x > v : x === v;
  }
  function condText(node) {
    if (!node) return '';
    if (node[0] === 'and' || node[0] === 'or') return '(' + node[1].map(condText).join(node[0] === 'and' ? ' et ' : ' ou ') + ')';
    return `${node[0]} ${node[1]} ${node[2]}`;
  }
  function usable(it) { // conditions impossibles à remplir (alignement…)
    const bad = n => !n ? false : (n[0] === 'and' ? n[1].some(bad) : n[0] === 'or' ? n[1].every(bad)
      : !(COND_STAT[n[0]] || ['Bonus de panoplies', 'Être abonné', 'Kamas'].includes(n[0])));
    return !bad(it.cond);
  }

  function errors(items, t, R) {
    const errs = [], by = {};
    if (t._exo && EXO.some(k => t._exo[k]) && !exoAssign(items, t._exo, R))
      errs.push(`Exos ${EXO.filter(k => t._exo[k]).map(k => k.toUpperCase()).join(' + ')} : pas assez d'objets pour les porter (un exo par objet, sur un objet qui n'a pas déjà la stat)`);
    for (const it of items) {
      (by[it.slot] = by[it.slot] || []).push(it);
      if (it.cond && !condOk(it.cond, t)) errs.push(`${it.n} : condition ${condText(it.cond)} non remplie`);
      if (it.lvl > R.level) errs.push(`${it.n} demande le niveau ${it.lvl}`);
    }
    for (const [s, l] of Object.entries(by)) {
      if (l.length > LIMIT[s]) errs.push(`Trop d'objets en ${s}`);
      if (new Set(l.map(x => x.id)).size !== l.length) errs.push(`${l[0].n} équipé deux fois`);
    }
    return errs;
  }

  // ---------- sorts de la classe (même code dans solver/reqsolve.py) ----------
  // Dégâts d'une ligne : jet × (100 + stat + puissance)/100 + dommages + dommages de l'élément (+ do crit),
  // × (100 + % dommages aux sorts)/100 × (100 + % mêlée ou distance)/100, puis contre la cible :
  // (dégâts − rés. fixe) × (100 − rés. %)/100. Dégâts par tour : meilleure suite de sorts sur H tours.
  const H = 4;
  const ELSTAT = { N: 'for', T: 'for', F: 'int', E: 'cha', A: 'agi' };
  const ELDOM = { N: 'doN', T: 'doT', F: 'doF', E: 'doE', A: 'doA' };
  const EL_CODE = { Terre: 'T', Feu: 'F', Eau: 'E', Air: 'A' };
  let SPELLS = null, spellCache = {};
  function setSpells(sp) { SPELLS = sp; spellCache = {}; meleeCache = {}; }
  const gradeAt = (s, level) => { let g = null; for (const x of s.g) if (x.l <= level) g = x; return g; };
  // tous les sorts débloqués de la classe au niveau demandé
  function levelSpells(R) {
    const list = SPELLS && SPELLS.classes[String(R.cls)];
    if (!list) return [];
    const out = [];
    for (const s of list) {
      const g = gradeAt(s, R.level);
      if (!g) continue;
      const gi = s.g.indexOf(g), nx = s.g[gi + 1];
      out.push({ id: s.id, n: s.n, ic: s.ic, var: s.var, grp: s.var ? Math.min(s.id, s.var) : s.id, g, melee: g.po[1] <= 1,
        gi: gi + 1, gn: s.g.length, next: nx ? nx.l : null });
    }
    return out;
  }
  // sorts de la classe pas encore débloqués à ce niveau
  const lockedSpells = R => ((SPELLS && SPELLS.classes[String(R.cls)]) || []).filter(s => s.g[0].l > R.level)
    .map(s => ({ id: s.id, n: s.n, ic: s.ic, l: s.g[0].l, dmg: s.g[0].d.length > 0 })).sort((a, b) => a.l - b.l);
  // sorts utilisés par le score : font des dégâts, dans les éléments choisis (+ meilleur élément, + neutre avec Terre)
  function classSpells(R) {
    if (!SPELLS || R.model === 'generique') return null;
    const els = (R.elements.length ? R.elements : ['Terre']).map(e => EL_CODE[e]);
    const pushOn = +R.cells > 0;
    const key = R.cls + '|' + R.level + '|' + els.join('') + '|' + pushOn;
    if (key in spellCache) return spellCache[key];
    const ok = new Set([...els, 'B']);
    if (els.includes('T')) ok.add('N');
    // sorts à dégâts dans ces éléments ; avec la poussée, aussi les sorts qui poussent sans faire de dégâts
    const out = levelSpells(R).filter(sp => sp.g.pa >= 1 && (sp.g.d.length || (pushOn && sp.g.pou)) && sp.g.d.every(l => ok.has(l[0])));
    return (spellCache[key] = out.length ? out : null);
  }
  function bestEl(t) {
    let b = 'T', v = t.for;
    for (const [e, k] of [['F', 'int'], ['E', 'cha'], ['A', 'agi']]) if (t[k] > v) { v = t[k]; b = e; }
    return b;
  }
  // valeur continue d'une ligne (score) ; tg = {res, fix} ou null
  function lineVal(t, el, jet, crit, melee, tg, weapon) {
    if (el === 'B') el = bestEl(t);
    let x = jet * Math.max(0, 100 + t[ELSTAT[el]] + t.pui) / 100 + t.do + t[ELDOM[el]] + (crit ? t.doCri : 0);
    x = x * Math.max(0, 100 + (weapon ? t.dArm : t.dSort)) / 100 * Math.max(0, 100 + (melee ? t.dMel : t.dDist)) / 100;
    if (tg) x = (x - tg.fix) * (100 - tg.res) / 100;
    return Math.max(0, x);
  }
  const critChance = (t, g) => g.cc ? Math.min(1, Math.max(0, (g.cc + t.cri) / 100)) : 0;
  function castValue(t, sp, tg) {
    const g = sp.g, c = critChance(t, g);
    let n = 0, k = 0;
    for (const l of g.d) n += l[3] * lineVal(t, l[0], (l[1] + l[2]) / 2, false, sp.melee, tg, sp.weapon);
    for (const l of g.c) k += l[3] * lineVal(t, l[0], (l[1] + l[2]) / 2, true, sp.melee, tg, sp.weapon);
    return (1 - c) * n + c * k;
  }
  // dégâts de poussée d'un lancer : (niveau/2 + 32 + do pou) × cases / 4 contre un obstacle (ni critique ni
  // % de résistance), × part des poussées qui finissent contre un obstacle : R.cells 0 / 4 / 8 → 0 / ½ / 1
  const pushFrac = R => Math.max(0, Math.min(8, +R.cells || 0)) / 8;
  // PvP : l'adversaire a des résistances %, qui réduisent les dégâts élémentaires mais pas la poussée
  const elemK = R => R.mode === 'pvp' ? 1 - M.PVP_RES / 100 : 1;
  const pushValue = (t, sp, R) => sp.g.pou ? sp.g.pou * Math.max(0, R.level / 2 + 32 + t.doPou) / 4 * pushFrac(R) : 0;
  function maxCasts(g, pa) {
    const per = Math.min(g.lt || 1e9, g.lc || 1e9), byPa = Math.floor(H * pa / g.pa);
    let n;
    if (g.cd > 0) n = Math.ceil(Math.max(0, H - g.ic0) / g.cd) * (per >= 1e9 ? 1 : per);
    else n = per >= 1e9 ? byPa : Math.max(0, H - g.ic0) * per;
    return Math.min(n, byPa);
  }
  // coups de l'arme (CAC) : un « sort » de plus dans la suite. Lignes de dégâts et de vol de vie (pas les soins),
  // jet moyen ; critique = jet + bonus critique de l'arme ; % dommages d'armes au lieu de % dommages aux sorts
  const WSP = {};
  function weaponSpell(it) {
    if (it.id in WSP) return WSP[it.id];
    const w = it.w, lines = w && w.pa >= 1 ? (w.dmg || []).filter(l => l[3] !== 's') : [];
    const cb = (w && w.cb) || 0;
    return (WSP[it.id] = !lines.length ? null : {
      id: 'w' + it.id, grp: 'w', n: it.n, weapon: true, melee: (w.po ? w.po[1] : 1) <= 1,
      g: { pa: w.pa, cc: w.cc || 0, lt: w.nb || 1, lc: 0, cd: 0, ic0: 0, po: w.po || [1, 1],
        d: lines.map(l => [l[0], l[1], l[2], 1]), c: lines.map(l => [l[0], l[1] + cb, l[2] + cb, 1]) } });
  }
  const weaponOf = t => (t._wid && WSP[t._wid]) || null;
  // meilleure suite de sorts : sac à dos à choix multiples (une variante par paire), PA de H tours
  function rotation(t, R, tg) {
    const L0 = classSpells(R);
    if (!L0) return null;
    const W = weaponOf(t), L = W ? L0.concat([W]) : L0;
    const pa = Math.max(1, Math.min(30, t.pa)), C = H * pa, kE = tg ? 1 : elemK(R);
    const groups = [], gi = {};
    for (const sp of L) { if (!(sp.grp in gi)) { gi[sp.grp] = groups.length; groups.push([]); } groups[gi[sp.grp]].push(sp); }
    let dp = new Array(C + 1).fill(0);
    const picks = [];
    for (const grp of groups) {
      const best = new Array(C + 1).fill(-1), who = new Array(C + 1).fill(null);
      for (const sp of grp) {
        const v = castValue(t, sp, tg) * kE + pushValue(t, sp, R), m = maxCasts(sp.g, pa);
        for (let k = 1; k <= m; k++) {
          const w = k * sp.g.pa;
          if (w > C) break;
          if (k * v > best[w]) { best[w] = k * v; who[w] = [sp.id, k]; }
        }
      }
      const ws = [];
      for (let w = 1; w <= C; w++) if (best[w] >= 0) ws.push(w);
      const nd = dp.slice(), pk = new Array(C + 1).fill(null);
      for (let c = 1; c <= C; c++) for (const w of ws) {
        if (w > c) break;
        const v = dp[c - w] + best[w];
        if (v > nd[c]) { nd[c] = v; pk[c] = w; }
      }
      dp = nd; picks.push([pk, who]);
    }
    const casts = {};
    let c = C, pu = 0;
    for (let i = picks.length - 1; i >= 0; i--) { const w = picks[i][0][c]; if (w) { const [id, k] = picks[i][1][w]; casts[id] = k; c -= w; } }
    for (const sp of L) if (casts[sp.id]) pu += casts[sp.id] * pushValue(t, sp, R);
    return { dpt: dp[C] / H, push: pu / H, casts, H, spells: L, weapon: W };
  }
  // dégâts affichés, comme en jeu (arrondis à chaque étape) ; mult = % dommages aux sorts ou d'armes
  function hit(t, el, jet, crit, melee, tg, weapon) {
    if (el === 'B') el = bestEl(t);
    let x = Math.floor(jet * Math.max(0, 100 + t[ELSTAT[el]] + t.pui) / 100) + t.do + t[ELDOM[el]] + (crit ? t.doCri : 0);
    x = Math.floor(x * Math.max(0, 100 + (weapon ? t.dArm : t.dSort)) / 100);
    x = Math.floor(x * Math.max(0, 100 + (melee ? t.dMel : t.dDist)) / 100);
    if (tg) x = Math.floor((x - tg.fix) * (100 - tg.res) / 100);
    return Math.max(0, x);
  }
  // min, max et moyenne exacte (tous les jets) d'un ensemble de lignes [el, min, max, poids, vol]
  function hitRange(t, lines, crit, melee, tg, weapon, bonus = 0) {
    let lo = 0, hi = 0, avg = 0;
    for (const l of lines) {
      const a = l[1] + bonus, b = l[2] + bonus;
      let s = 0;
      for (let j = a; j <= b; j++) s += hit(t, l[0], j, crit, melee, tg, weapon);
      const m = s / (b - a + 1);
      avg += l[3] * m;
      if (l[3] === 1) { lo += hit(t, l[0], a, crit, melee, tg, weapon); hi += hit(t, l[0], b, crit, melee, tg, weapon); }
    }
    return { min: lo, max: hi, avg };
  }

  // même calcul que rotation(), sans reconstruire la suite (utilisé des milliers de fois par l'optimiseur)
  let BUF = null;
  function rotationValue(t, R) {
    const L = classSpells(R);
    const pa = Math.max(1, Math.min(30, t.pa)), C = H * pa, kE = elemK(R);
    if (!BUF || BUF.n < C + 1) BUF = { n: C + 1, dp: new Float64Array(C + 1), nd: new Float64Array(C + 1), best: new Float64Array(C + 1), ws: new Int32Array(C + 1),
      pp: new Float64Array(C + 1), np: new Float64Array(C + 1), bp: new Float64Array(C + 1) };
    const { best, ws, bp } = BUF;
    let dp = BUF.dp, nd = BUF.nd, pp = BUF.pp, np = BUF.np; // pp : part de poussée de la meilleure suite
    dp.fill(0, 0, C + 1); pp.fill(0, 0, C + 1);
    if (!L.groups) {
      const gi = {}, groups = [];
      for (const sp of L) { if (!(sp.grp in gi)) { gi[sp.grp] = groups.length; groups.push([]); } groups[gi[sp.grp]].push(sp); }
      L.groups = groups;
    }
    const W = weaponOf(t), GR = W ? L.groups.concat([[W]]) : L.groups;
    for (const grp of GR) {
      best.fill(-1, 0, C + 1);
      for (const sp of grp) {
        const u = pushValue(t, sp, R), v = castValue(t, sp, null) * kE + u, m = maxCasts(sp.g, pa);
        for (let k = 1; k <= m; k++) {
          const w = k * sp.g.pa;
          if (w > C) break;
          if (k * v > best[w]) { best[w] = k * v; bp[w] = k * u; }
        }
      }
      let nw = 0;
      for (let w = 1; w <= C; w++) if (best[w] >= 0) ws[nw++] = w;
      nd[0] = dp[0]; np[0] = pp[0];
      for (let c = 1; c <= C; c++) {
        let m = dp[c], mp = pp[c];
        for (let i = 0; i < nw; i++) {
          const w = ws[i];
          if (w > c) break;
          const v = dp[c - w] + best[w];
          if (v > m) { m = v; mp = pp[c - w] + bp[w]; }
        }
        nd[c] = m; np[c] = mp;
      }
      let x = dp; dp = nd; nd = x;
      x = pp; pp = np; np = x;
    }
    BUF.dp = dp; BUF.nd = nd; BUF.pp = pp; BUF.np = np;
    return [dp[C] / H, pp[C] / H];
  }
  // mémoire des dégâts par tour : seules ces stats comptent (le reste du stuff ne change rien)
  const DMG_KEYS = ['pa', 'for', 'int', 'cha', 'agi', 'pui', 'do', 'doN', 'doT', 'doF', 'doE', 'doA', 'doCri', 'cri', 'dSort', 'dMel', 'dDist', 'dArm', 'doPou', '_wid'];
  let dptMemo = new Map();
  function spellDpt(t, R) {
    if (!classSpells(R)) return null;
    let key = R.cls + '|' + R.level + '|' + R.elements.join('') + '|' + R.cells + '|' + R.mode;
    for (const k of DMG_KEYS) key += '|' + t[k];
    let v = dptMemo.get(key);
    if (v === undefined) {
      if (dptMemo.size > 20000) dptMemo = new Map();
      v = rotationValue(t, R);
      dptMemo.set(key, v);
    }
    return v;
  }

  // ---- Combat : effets des Dofus, adversaire (retraits de PA/PM, tacle, éléments) ----
  // Effets spéciaux des Dofus, estimés sur un combat de M.FIGHT_T tours (même table dans reqsolve.py, DOFUS_FX).
  // a = probabilité d'être attaqué entre deux tours (PvP 1, PvM 0,7) ; c = part des tours au contact (sorts de la classe).
  const DOFUS_FX = [
    [694, 'Pourpre : +5 % de dommages finaux en moyenne (+1 % par attaque subie)'],
    [737, 'Émeraude : bouclier de ton niveau par tour au contact d\'un ennemi'],
    [739, 'Turquoise : +1 % de dommages finaux par coup critique (10 au plus)'],
    [972, 'Cawotte : +25 Esquive PA ou PM quand on tente de t\'en retirer'],
    [6980, 'Vulbis : +10 % de dommages si tu n\'as pas été attaqué, sinon +20 Tacle'],
    [7112, 'Tacheté : +20 Dommages après ton premier coup du tour'],
    [7114, 'Ébène : jusqu\'à +10 % en alternant mêlée et distance'],
    [7115, 'Ivoire : une attaque sur 5 réduite de moitié (−10 % de dégâts subis)'],
    [7754, 'Ocre : +1 PA si tu n\'as pas été attaqué, sinon +20 Fuite'],
    [8698, 'Nébuleux : +5 % de dommages finaux en moyenne (+20 % un tour sur deux, −10 % l\'autre)'],
    [17078, 'Dokoko : soin de 10 % de ta vie au 3e tour'],
    [18043, 'Abyssal : +1 PA au contact d\'un ennemi, sinon +1 PM'],
    [19398, 'Forgelave : bouclier de ton niveau quand on te pousse ou te déplace (environ un tour sur deux)'],
    [19629, 'Argenté : soin de 20 % de ta vie une fois par combat'],
    [20286, 'Argenté Scintillant : soin de 30 % de ta vie et +20 % de dommages un tour, une fois par combat'],
    [20987, 'Cacao : bouclier de 35 % de ton niveau quand on t\'attaque à distance au contact'],
    [23408, 'Dorigami : bouclier de ton niveau à chacun des 5 premiers tours'],
    [26066, 'Cauchemar : +100 Puissance un tour après des dommages de poussée ; bouclier quand on te retire des PM'],
    [29136, 'Sylvestre : +8 Puissance par PM utilisé (2 tours)'],
    [34577, 'Source : +30 % de résistances sous la moitié de ta vie (2 tours)'],
  ];
  const FXBIT = {}, FXTXT = {};
  DOFUS_FX.forEach(([id, txt], i) => { FXBIT[id] = 1 << i; FXTXT[id] = txt; });
  const RESK = { Terre: ['rT', 'fT'], Feu: ['rF', 'fF'], Eau: ['rE', 'fE'], Air: ['rA', 'fA'], Neutre: ['rN', 'fN'] };
  // part des tours au contact : sorts de la classe qui frappent à 2 cases ou moins
  let meleeCache = {};
  function classMelee(R) {
    const L = classSpells(R);
    if (!L) return 0.5;
    const key = R.cls + '|' + R.level + '|' + R.elements.join('') + '|' + R.cells;
    if (!(key in meleeCache)) meleeCache[key] = Math.floor(L.filter(sp => sp.g.po[1] <= 2).length / L.length * 100 + 0.5) / 100;
    return meleeCache[key];
  }
  // adversaire (PvP) : classe, retrait (PA et PM), tacle, éléments qui te frappent ; sans classe : 1 PA et 1 PM tentés par tour
  function oppOf(R) {
    const o = R.opp || {};
    return { cls: +o.cls || 0, ret: o.ret == null ? M.OPP_RET : +o.ret, tac: o.tac == null ? M.OPP_TAC : +o.tac, el: o.el || [] };
  }
  function removalAtt(R) {
    if (R.mode !== 'pvp') return [0, 0];
    const o = oppOf(R), rem = SPELLS && SPELLS.rem;
    if (o.cls && rem && rem[String(o.cls)]) return rem[String(o.cls)];
    return [1, 1];
  }
  // points perdus : chaque tentative réussit avec 50 % × retrait / esquive × part des points restants (entre 10 et 90 %)
  function lostPts(att, ret, esq, max) {
    if (att <= 0 || max <= 0) return 0;
    let L = 0, a = att;
    while (a > 1e-9) {
      const q = Math.min(1, a);
      const p = Math.min(0.9, Math.max(0.1, 0.5 * ret / Math.max(1, esq) * Math.max(0, max - L) / max));
      L += q * p; a -= q;
    }
    return Math.min(L, max);
  }
  function fight(t, R) {
    const pvp = R.mode === 'pvp', o = oppOf(R), lvl = R.level, T = M.FIGHT_T;
    const a = pvp ? 1 : M.ATK_PVM, c = classMelee(R), d = t._dfx || 0, has = id => d & FXBIT[id];
    const F = { dMul: 0, dDo: 0, dPui: 0, paB: 0, pmB: 0, hpFlat: 0, hpPct: 0, ehpMul: 1, esqPA: 0, esqPM: 0, fui: 0, tac: 0, src: false, contact: c };
    const rem = removalAtt(R);
    if (d) {
      const casts = Math.max(1, t.pa / M.PA_PER_CAST), crit = Math.min(1, (M.SPELL_CRIT + t.cri) / 100);
      if (has(694)) F.dMul += 0.05 * a;
      if (has(737)) F.hpFlat += lvl * c * T;
      if (has(739)) F.dMul += Math.min(10, crit * casts * 2) / 100;
      if (has(972)) { if (rem[0] > 0 && rem[0] >= rem[1]) F.esqPA += 25; else if (rem[1] > 0) F.esqPM += 25; }
      if (has(6980)) { F.dMul += 0.10 * (1 - a); F.tac += 20 * a; }
      if (has(7112)) F.dDo += 20 * (1 - 1 / casts);
      if (has(7114)) F.dMul += 0.10 * Math.min(c, 1 - c);
      if (has(7115)) F.ehpMul /= 0.9;
      if (has(7754)) { F.paB += 1 - a; F.fui += 20 * a; }
      if (has(8698)) F.dMul += 0.05;
      if (has(17078)) F.hpPct += 0.10;
      if (has(18043)) { F.paB += c; F.pmB += 1 - c; }
      if (has(19398)) F.hpFlat += lvl * 0.5 * T * (pvp ? 1 : 0.5);
      if (has(19629)) F.hpPct += 0.20;
      if (has(20286)) { F.hpPct += 0.30; F.dMul += 0.025; }
      if (has(20987)) F.hpFlat += 0.35 * lvl * c * 0.5 * T;
      if (has(23408)) F.hpFlat += lvl * Math.min(5, T);
      if (has(26066)) { F.dPui += +R.cells > 0 ? 60 : 25; F.hpFlat += lvl * T * Math.min(1, rem[1] / 3); }
      if (has(29136)) F.dPui += 8 * Math.min(t.pm, 3) * 2;
      if (has(34577)) F.src = true;
    }
    F.lostPA = lostPts(rem[0], o.ret, gameStat(t, 'esqPA') + F.esqPA, t.pa + F.paB);
    F.lostPM = lostPts(rem[1], o.ret, gameStat(t, 'esqPM') + F.esqPM, t.pm + F.pmB);
    // tacle : part des PA et PM gardés en fuyant = (Fuite + 2) / (2 × (Tacle + 2)), plafonnée à 1
    F.leave = pvp ? M.LEAVE * (1 - Math.min(1, Math.max(0, (gameStat(t, 'fui') + F.fui + 2) / (2 * (o.tac + 2))))) : 0;
    return F;
  }

  function score(t, R) {
    const els = R.elements.length ? R.elements : ['Terre'];
    const F = fight(t, R), t0 = t;
    if (F.dDo || F.dPui) t = Object.assign({}, t, { do: t.do + F.dDo, pui: t.pui + F.dPui });
    const c = Math.min(1, (M.SPELL_CRIT + t.cri) / 100);
    const rot = spellDpt(t, R); // [dégâts par tour, dont poussée] ou null
    let elem = 0, push;
    if (rot !== null) { elem = rot[0] - rot[1]; push = rot[1]; }
    else for (const e of els) {
      const [ch, dom] = EL[e];
      elem += t.pa * M.BASE_PER_PA * (100 + t[ch] + t.pui) / 100 * (1 + M.CRIT_BASE_BONUS * c)
        + t.pa / M.PA_PER_CAST * (t.do + t[dom] + c * t.doCri);
    }
    // modèle générique : cases bloquées par tour ; avec les sorts, la poussée vient des sorts qui poussent
    if (rot === null) { elem = elem / els.length * elemK(R); push = (R.level / 2 + 32 + t.doPou) * (+R.cells) / 4; }
    // PA et PM en combat : bonus des Dofus, retraits de l'adversaire, tacle
    const paEff = Math.max(0, t.pa + F.paB - F.lostPA), pmEff = Math.max(0, t.pm + F.pmB - F.lostPM);
    const kD = paEff / Math.max(1, t.pa) * (1 - F.leave) * (1 + F.dMul);
    const pmf = 1 + M.PM_BONUS * (Math.min(pmEff * (1 - F.leave), M.PM_CAP) - 5);
    const hp = 50 + 5 * R.level + t.vit;
    // résistances : moyenne sur les éléments de l'adversaire (PvP), sinon les 5
    const oel = R.mode === 'pvp' && oppOf(R).el.length ? oppOf(R).el : ['Terre', 'Feu', 'Eau', 'Air', 'Neutre'];
    const r = oel.reduce((s, e) => s + Math.min(M.RES_CAP, t[RESK[e][0]]), 0) / (100 * oel.length);
    const f = oel.reduce((s, e) => s + t[RESK[e][1]], 0) / oel.length / M.HIT_REF;
    let mit = 1 / Math.max(0.05, 1 - r - f);
    if (F.src) mit = 0.5 * mit + 0.5 / Math.max(0.05, 1 - Math.min(0.95, r + 0.3) - f);
    const hpE = hp * (1 + F.hpPct) + F.hpFlat;
    const ehp = hpE * mit * F.ehpMul + M.K_RPOU * t.rPou + M.K_RCRI * t.rCri;
    // dv : valeur des dégâts pour l'optimiseur (= la somme ; l'essai 2√(sorts × poussée) du mode hybride sacrifiait
    // trop d'élément : remplacé par un minimum de do pou, R.minpou)
    const dmg = (elem + push) * pmf * kD, dv = dmg;
    return { dmg, dv, elem: elem * pmf * kD, push: push * pmf * kD, ehp, hp, res: r * 100, fight: F, paEff, pmEff };
  }

  // Stats « comme en jeu » : les caractéristiques en donnent une partie (Initiative = Force + Intelligence + Chance + Agilité ;
  // Tacle et Fuite = Agilité / 10 ; Esquives et Retraits PA/PM = Sagesse / 10 ; Prospection = 100 + Chance / 10 ;
  // Pods = 1 000 + 5 × Force), le reste vient des objets. Mêmes formules dans reqsolve.py (DERIV).
  const DERIV = {
    ini: [0, [['for', 1], ['int', 1], ['cha', 1], ['agi', 1]]],
    tac: [0, [['agi', 10]]], fui: [0, [['agi', 10]]],
    esqPA: [0, [['sag', 10]]], esqPM: [0, [['sag', 10]]], retPA: [0, [['sag', 10]]], retPM: [0, [['sag', 10]]],
    pp: [100, [['cha', 10]]], pod: [1000, [['for', 0.2]]],
  };
  const MINS = ['pv', 'ini', 'fui', 'tac', 'esqPA', 'esqPM', 'retPA', 'retPM', 'pp'];
  // part donnée par la base et les caractéristiques (division entière, arrondie vers le bas comme en jeu)
  function derivPart(t, k) {
    const d = DERIV[k]; if (!d) return 0;
    let v = d[0];
    for (const [c, q] of d[1]) v += q === 1 ? (t[c] || 0) : q < 1 ? Math.round((t[c] || 0) / q) : Math.floor((t[c] || 0) / q);
    return v;
  }
  const gameStat = (t, k) => k === 'pv' ? t._hp : (t[k] || 0) + derivPart(t, k);
  // minimums de stats secondaires (R.mins = {ini: 3000, fui: 60…}) : pénalité par point manquant (contrainte dans CP-SAT)
  const MIN_W = { pv: 0.002, ini: 0.002, fui: 0.05, tac: 0.05, esqPA: 0.05, esqPM: 0.05, retPA: 0.05, retPM: 0.05, pp: 0.02 };
  function minsPen(t, R) {
    let p = 0;
    if (R.mins) for (const k of MINS) if (R.mins[k]) p += Math.max(0, R.mins[k] - (k === 'pv' ? 50 + 5 * R.level + t.vit : gameStat(t, k))) * MIN_W[k];
    return p;
  }

  // Valeur à maximiser pour une requête. refs = {dmg, ehp} pour normaliser l'équilibre.
  const resAvg = t => RES.reduce((s, k) => s + Math.min(M.RES_CAP, t[k]), 0) / 5;
  function objective(sc, t, errs, R, refs) {
    // R._soft (interne à l'optimiseur du navigateur) : pénalités adoucies pour traverser les zones interdites
    const ks = R._soft ?? 1;
    let pen = ks * (errs.length * 5 + Math.max(0, R.minpa - t.pa) * 3 + Math.max(0, R.minpm - t.pm) * 3 + Math.max(0, R.minpo - t.po) * 2
      + Math.max(0, (R.minpou || 0) - t.doPou) * 0.01 // do pou minimum (stuff hybride)
      + minsPen(t, R)); // minimums d'initiative, fuite, esquives… (R.mins)
    // PvP : pas de résistance négative, et une moyenne minimale de résistances % (plafonnées à 50)
    if (R.mode === 'pvp') {
      pen += RES.reduce((s, k) => s + Math.max(0, -t[k]), 0) * 0.05;
      pen += ks * Math.max(0, (R.minres || 0) - resAvg(t)) * 0.2;
    }
    const n = refs || { dmg: 3000, ehp: 7000 };
    let v;
    switch (R.goal) {
      case 'dmg': v = sc.dv / n.dmg; break;
      case 'ehp': v = sc.ehp / n.ehp; break;
      case 'sag': v = t.sag / 500 + 0.05 * sc.dv / n.dmg; break;
      case 'pp': v = gameStat(t, 'pp') / 300 + 0.05 * sc.dv / n.dmg; break;
      case 'pou': v = sc.push / n.dmg + 0.2 * sc.dv / n.dmg; break;
      default: v = 2 * (R.w * sc.dv / n.dmg + (1 - R.w) * sc.ehp / n.ehp);
    }
    return v - pen;
  }

  // ---------- optimiseur local ----------
  const SLOTKEYS = [['hat', 'hat'], ['cape', 'cape'], ['amu', 'amu'], ['belt', 'belt'], ['ring1', 'ring'], ['ring2', 'ring'], ['boots', 'boots'],
    ['weapon', 'weapon'], ['shield', 'shield'], ['pet', 'pet'], ['d1', 'dofus'], ['d2', 'dofus'], ['d3', 'dofus'], ['d4', 'dofus'], ['d5', 'dofus'], ['d6', 'dofus']];

  // évalue un stuff en choisissant les meilleurs exos ; exo = {pa,pm,po} retenus, carry = objet qui porte chacun
  function evalStuff(db, its, R, refs, base, raw0, fast) {
    // répartition des points choisie par le site : on garde le meilleur palier (hors optimisation : fast)
    if (!fast && capAuto(R)) {
      let best = null;
      for (const c of capList(R)) {
        const r = evalStuff(db, its, { ...R, _cap: c, _capFixed: true }, refs, null, null, false);
        if (!best || r.obj > best.obj + 1e-12) { best = r; best.cap = c; }
      }
      return best;
    }
    const raw = raw0 || rawTotals(db, its, R, base), cl = cloner(db.stats);
    // le score ne baisse jamais avec un exo de plus : on essaie d'abord les ensembles maximaux ;
    // les autres seulement si une condition d'objet (PA/PM) n'est pas remplie
    let best = null;
    const all = exoCandidates(its, R);
    const tryAll = list => {
      for (const exo of list) {
        const t = finish(cl(raw), R, exo);
        const errs = errors(its, t, R);
        const sc = score(t, R);
        const obj = objective(sc, t, errs, R, refs);
        if (!best || obj > best.obj + 1e-12) best = { its, t, sc, errs, obj, exo };
      }
    };
    const top = maximal(all);
    tryAll(top);
    if (all.length > top.length && its.some(it => condHasPaPm(it.cond) && !condOk(it.cond, best.t))) {
      best = null; tryAll(all);
    }
    // exos inutiles retirés (auto) : un exo est gardé seulement s'il améliore le score (ex. exo PO sans
    // intérêt pour les dégâts, exo PA au-delà du plafond). Même valeur, stuff plus simple. Pas pendant
    // l'optimisation (fast) : la valeur est la même.
    if (!fast && (R.exos || 'auto') === 'auto') {
      for (const k of EXO) {
        if (!best.exo[k] || its.some(it => fixedExo(it, R) === k)) continue; // l'exo d'un exemplaire reste
        const exo = Object.assign({}, best.exo, { [k]: 0 });
        const t = finish(cl(raw), R, exo), errs = errors(its, t, R), sc = score(t, R);
        const obj = objective(sc, t, errs, R, refs);
        if (obj >= best.obj - 1e-12) best = { its, t, sc, errs, obj, exo };
      }
    }
    best.carry = exoAssign(its, best.exo, R) || {};
    return best;
  }
  function makeEval(db, R, _unused, BY) {
    const base = baseStats(db.stats, R); // R ne change pas pendant une optimisation
    const ev = (eq, refs) => evalStuff(db, Object.values(eq).filter(Boolean).map(id => BY[id]), R, refs, base, null, true);
    // essais en série sur un emplacement : le reste du stuff n'est sommé qu'une fois
    ev.slot = (eq, k, refs) => {
      const others = [];
      for (const key in eq) if (key !== k && eq[key]) others.push(BY[eq[key]]);
      const part = rawTotals(db, others, R, base);
      return id => id == null ? evalStuff(db, others, R, refs, base, part, true)
        : evalStuff(db, [...others, BY[id]], R, refs, base, addItem(db, part, BY[id], R), true);
    };
    return ev;
  }

  function pool(db, R) {
    const ex = new Set(R.excluded || []);
    const P = {};
    for (const [k, s] of SLOTKEYS) P[k] = [];
    const bySlot = {};
    for (const it of db.items) {
      if (it.lvl > R.level || it.bl || ex.has(it.id) || (it.rare && !R.rare) || !usable(it)) continue;
      if (!it.fx.length && it.slot !== 'dofus') continue;
      (bySlot[it.slot] = bySlot[it.slot] || []).push(it.id);
    }
    // « seulement mes exemplaires » : là où l'utilisateur a entré des exemplaires, on ne prend qu'eux
    if (R.mine && R.ov) for (const s in bySlot) {
      const mine = bySlot[s].filter(id => R.ov[id] && Object.keys(R.ov[id]).length);
      if (mine.length) bySlot[s] = mine;
    }
    for (const [k, s] of SLOTKEYS) P[k] = bySlot[s] || [];
    return P;
  }

  async function localSearch(db, R, start, refs, ctx) {
    const { ev, P, setMoves, tick } = ctx;
    let eq = { ...start }, best = ev(eq, refs).obj;
    for (let pass = 0; pass < 10; pass++) {
      let moved = false;
      for (const [k] of SLOTKEYS) {
        if (ctx.only && !ctx.only.has(k)) continue; // emplacements gardés tels quels
        let bid = eq[k];
        const evK = ev.slot(eq, k, refs);
        for (const id of [null, ...P[k]]) {
          if (id === eq[k]) continue;
          const o = evK(id).obj;
          if (o > best + 1e-9) { best = o; bid = id; }
        }
        if (bid !== eq[k]) { if (bid == null) delete eq[k]; else eq[k] = bid; moved = true; }
        if (tick) await tick();
      }
      // mouvements de panoplie : poser 2 ou 3 pièces d'une même panoplie d'un coup
      for (const mv of ctx.only ? [] : setMoves) {
        const e2 = { ...eq };
        for (const [k, id] of mv) e2[k] = id;
        const o = ev(e2, refs).obj;
        if (o > best + 1e-9) { best = o; eq = e2; moved = true; }
      }
      if (tick) await tick();
      if (!moved && ctx.pairK) {
        // échanges à deux emplacements parmi les meilleurs candidats de chaque emplacement
        const top = {};
        for (const [k] of SLOTKEYS) {
          const sc = [];
          if (ctx.only && !ctx.only.has(k)) { top[k] = []; continue; }
          const evK = ev.slot(eq, k, refs);
          for (const id of P[k]) { if (id === eq[k]) continue; sc.push([evK(id).obj, id]); }
          sc.sort((a, b) => b[0] - a[0]); top[k] = sc.slice(0, ctx.pairK).map(x => x[1]);
          // + les meilleurs objets qui donnent des PA ou des PM : passer un palier demande souvent deux changements
          for (const [stat, n] of [['pa', 3], ['pm', 2]]) {
            let m = 0;
            for (const [, id] of sc) {
              if (m >= n) break;
              if (ctx.BY[id].fx.some(e => e[0] === stat && e[2] > 0)) { m++; if (!top[k].includes(id)) top[k].push(id); }
            }
          }
        }
        if (tick) await tick();
        let bestE = null;
        for (let a = 0; a < SLOTKEYS.length; a++) for (let b = a + 1; b < SLOTKEYS.length; b++) {
          const ka = SLOTKEYS[a][0], kb = SLOTKEYS[b][0];
          if (ctx.only && !(ctx.only.has(ka) && ctx.only.has(kb))) continue;
          for (const ia of top[ka]) for (const ib of top[kb]) {
            const e2 = { ...eq, [ka]: ia, [kb]: ib };
            const o = ev(e2, refs).obj;
            if (o > best + 1e-9) { best = o; bestE = e2; }
          }
        }
        if (bestE) { eq = bestE; moved = true; }
        if (tick) await tick();
      }
      if (!moved) break;
    }
    return { eq, obj: best };
  }

  function buildSetMoves(db, P) {
    const inPool = {};
    for (const [k, s] of SLOTKEYS) for (const id of P[k]) inPool[id] = s;
    const moves = [];
    for (const s of Object.values(db.sets)) {
      const mem = s.items.filter(id => inPool[id]);
      if (mem.length < 2) continue;
      const combos = [];
      for (let i = 0; i < mem.length; i++) for (let j = i + 1; j < mem.length; j++) {
        combos.push([mem[i], mem[j]]);
        for (let l = j + 1; l < mem.length && mem.length <= 8; l++) combos.push([mem[i], mem[j], mem[l]]);
      }
      for (const c of combos) {
        const mv = [], used = {};
        let ok = true;
        for (const id of c) {
          const st = inPool[id];
          const keys = SLOTKEYS.filter(x => x[1] === st).map(x => x[0]).filter(k => !used[k]);
          if (!keys.length) { ok = false; break; }
          used[keys[0]] = 1; mv.push([keys[0], id]);
        }
        if (ok) moves.push(mv);
      }
    }
    return moves;
  }

  // Optimisation complète : références dégâts/survie, puis objectif demandé, plusieurs départs.
  async function optimize(db, R, opts = {}) {
    const BY = opts.BY || Object.fromEntries(db.items.map(i => [i.id, i]));
    const gel = null;
    const P = pool(db, R);
    const ctx = { BY, ev: makeEval(db, R, gel, BY), P, setMoves: buildSetMoves(db, P), tick: opts.tick, pairK: opts.pairK ?? 6 };
    const say = opts.progress || (() => { });
    const starts0All = [{}, ...(opts.starts || [])];
    const run = async (goal, refs, label, extra = null, starts0 = null, nk = opts.kicks ?? 4) => {
      const R2 = { ...R, goal, ...(extra || {}) };
      const starts = starts0 || starts0All;
      const c2 = { ...ctx, ev: makeEval(db, R2, gel, BY) };
      let best = null;
      for (let i = 0; i < starts.length; i++) {
        say(`${label} (départ ${i + 1}/${starts.length})`);
        const r = await localSearch(db, R2, starts[i], refs, c2);
        if (!best || r.obj > best.obj) best = r;
      }
      // perturbations : on retire 3 à 9 objets au hasard et on reprend
      let seed = 7;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let k = 0; k < nk; k++) {
        say(`${label} (perturbation ${k + 1})`);
        const e = { ...best.eq };
        const keys = Object.keys(e);
        const nDrop = [3, 6, 9, 4, 8, 5][k % 6]; // perturbations de plus en plus fortes, en alternance
        for (let j = 0; j < nDrop && keys.length; j++) delete e[keys.splice(Math.floor(rnd() * keys.length), 1)[0]];
        // phase assouplie (pénalités / 10), puis retour à la vraie demande
        const RS = { ...R2, _soft: 0.1 };
        const soft = await localSearch(db, RS, e, refs, { ...c2, ev: makeEval(db, RS, null, BY), pairK: 0 });
        const r = await localSearch(db, R2, soft.eq, refs, c2);
        if (r.obj > best.obj) best = r;
      }
      return best;
    };
    // répartition des points (R.pts = 'best') : après une course, palier le meilleur pour ce stuff, puis on réajuste
    // les objets à ce palier (un stuff à 300 Force + Vitalité ne prend pas les mêmes objets) ; comparaison sur la vraie valeur
    const full = (goal, refs, eq) => evalStuff(db, Object.values(eq).filter(Boolean).map(id => BY[id]), { ...R, goal }, refs, null, null, false);
    const capRun = async (goal, refs, label, extra = null, starts0 = null, nk) => {
      const r = await run(goal, refs, label, extra, starts0, nk);
      if (!capAuto(R)) return r;
      let best = { eq: r.eq, obj: full(goal, refs, r.eq).obj };
      for (let i = 0; i < 3; i++) {
        const c = full(goal, refs, best.eq).cap;
        if (c == null) break;
        const r2 = await run(goal, refs, label + ' + Vitalité', { ...(extra || {}), _cap: c, _capFixed: true }, [best.eq], 1);
        const o = full(goal, refs, r2.eq).obj;
        if (o > best.obj + 1e-9) best = { eq: r2.eq, obj: o }; else break;
      }
      return best;
    };
    let refs = opts.refs;
    // stuff « do pou » comme départ : un stuff élémentaire ne devient pas do pou objet par objet
    // (il faut beaucoup de do pou d'un coup pour que la poussée vaille les sorts élémentaires)
    if (+R.cells > 0 && R.goal !== 'pou' && !opts.noPouStart) {
      const p = await run('pou', refs || { dmg: 3000, ehp: 7000 }, 'Stuff do pou', null, null, 1);
      starts0All.push(p.eq);
    }
    if (!refs) {
      const d = await capRun('dmg', { dmg: 3000, ehp: 7000 }, 'Dégâts max');
      const e = await capRun('ehp', { dmg: 3000, ehp: 7000 }, 'Survie max');
      const dv = full('dmg', null, d.eq).sc.dv, evv = full('ehp', null, e.eq).sc.ehp;
      refs = { dmg: dv, ehp: evv };
      starts0All.push(d.eq, e.eq);
    }
    let res = await capRun(R.goal, refs, 'Objectif demandé');
    if (capAuto(R)) res = { eq: res.eq, obj: full(R.goal, refs, res.eq).obj };
    // paliers de PA/PM : depuis le meilleur stuff, on force 12 PA et/ou 6 PM (le saut demande souvent
    // de changer plusieurs objets à la fois), puis on revient à la vraie demande
    const cR = { ...R, goal: R.goal }, cEv = makeEval(db, cR, null, BY), cur = cEv(res.eq, refs);
    const steps = [];
    if (cur.t.pa < CAP.pa) steps.push({ minpa: CAP.pa });
    if (cur.t.pm < CAP.pm) steps.push({ minpm: CAP.pm });
    if (steps.length === 2) steps.push({ minpa: CAP.pa, minpm: CAP.pm });
    for (const st of steps) {
      say(`Essai ${st.minpa ? st.minpa + ' PA' : ''}${st.minpa && st.minpm ? ' et ' : ''}${st.minpm ? st.minpm + ' PM' : ''}`);
      const a = await run(R.goal, refs, `Essai ${st.minpa ? st.minpa + ' PA' : ''}${st.minpm ? ' ' + st.minpm + ' PM' : ''}`, st, [res.eq], opts.tierKicks ?? 1);
      const b = await localSearch(db, R, a.eq, refs, { ...ctx, ev: cEv });
      if (capAuto(R)) { const o = full(R.goal, refs, b.eq).obj; if (o > res.obj + 1e-9) res = { eq: b.eq, obj: o }; }
      else if (b.obj > res.obj + 1e-9) res = b;
    }
    const fin = capAuto(R) ? full(R.goal, refs, res.eq) : makeEval(db, R, gel, BY)(res.eq, refs);
    return { eq: res.eq, refs, ev: fin };
  }

  // adapter seulement quelques emplacements (par ex. les 6 Dofus et trophées contre un adversaire), le reste gardé
  async function adaptSlots(db, R, eq, keys, refs, opts = {}) {
    const BY = opts.BY || Object.fromEntries(db.items.map(i => [i.id, i]));
    const P = pool(db, R), only = new Set(keys);
    const ctx = { BY, ev: makeEval(db, R, null, BY), P, setMoves: [], tick: opts.tick, pairK: 8, only };
    let best = await localSearch(db, R, eq, refs, ctx);
    if (capAuto(R)) {
      const full = e => evalStuff(db, Object.values(e).filter(Boolean).map(id => BY[id]), R, refs, null, null, false);
      const c = full(best.eq).cap;
      if (c != null) {
        const R2 = { ...R, _cap: c, _capFixed: true };
        const r2 = await localSearch(db, R2, best.eq, refs, { ...ctx, ev: makeEval(db, R2, null, BY) });
        if (full(r2.eq).obj > full(best.eq).obj + 1e-9) best = r2;
      }
      return { eq: best.eq, ev: full(best.eq) };
    }
    return { eq: best.eq, ev: makeEval(db, R, null, BY)(best.eq, refs) };
  }

  // comparateur d'éléments : pour la même demande, meilleur stuff « dégâts » puis stuff équilibré dans chaque
  // élément (mêmes références pour tous : dégâts max tous éléments confondus, survie max). Recherche rapide.
  const ELEMENTS = ['Terre', 'Feu', 'Eau', 'Air'];
  async function compareElements(db, R, opts = {}) {
    const BY = opts.BY || Object.fromEntries(db.items.map(i => [i.id, i]));
    const say = opts.progress || (() => { }), tick = opts.tick;
    const r0 = { dmg: 3000, ehp: 7000 }, rows = [];
    for (const el of ELEMENTS) {
      say(`${el} : dégâts maximum`);
      const d = await optimize(db, { ...R, elements: [el], goal: 'dmg' }, { BY, tick, refs: r0, kicks: 1, tierKicks: 0 });
      rows.push({ el, dmg: d.ev.sc.dmg, dEq: d.eq });
    }
    say('Survie maximum');
    const e = await optimize(db, { ...R, goal: 'ehp' }, { BY, tick, refs: r0, kicks: 0, tierKicks: 0 });
    const refs = { dmg: Math.max(...rows.map(r => r.dmg)), ehp: e.ev.sc.ehp };
    for (const row of rows) {
      say(`${row.el} : stuff équilibré`);
      const Rb = { ...R, elements: [row.el], goal: 'bal', w: R.w || 0.5 };
      const b = await optimize(db, Rb, { BY, tick, refs, kicks: 1, tierKicks: 0, starts: [row.dEq] });
      Object.assign(row, { bal: b.ev.obj, bDmg: b.ev.sc.dmg, bEhp: b.ev.sc.ehp, bRes: resAvg(b.ev.t), bEq: b.eq });
    }
    return { rows, refs };
  }

  // conseil de niveau : meilleur stuff équilibré quelques niveaux plus haut (mêmes références), niveau
  // vraiment nécessaire (objet le plus haut du stuff) et objets qui n'étaient pas portables au niveau demandé
  async function compareLevels(db, R, refs, opts = {}) {
    const BY = opts.BY || Object.fromEntries(db.items.map(i => [i.id, i]));
    const say = opts.progress || (() => { }), out = [];
    const Rb = { ...R, goal: 'bal', w: R.w || 0.5 };
    const here = await optimize(db, Rb, { BY, tick: opts.tick, refs, kicks: 1, tierKicks: 0, starts: opts.starts || [] });
    out.push({ level: R.level, need: R.level, obj: here.ev.obj, dmg: here.ev.sc.dmg, ehp: here.ev.sc.ehp, eq: here.eq, items: [] });
    // frontière des niveaux : meilleur stuff jusqu'à +10, puis on plafonne juste sous le niveau qu'il demande,
    // et ainsi de suite : on voit chaque niveau où un nouvel objet utile devient portable (132, 133…)
    const top = Math.min(200, R.level + (opts.up || 10)), starts = [here.eq];
    for (let cap = top, n = 0; cap > R.level && n < 10; n++) {
      say(`Niveau ${cap}`);
      const r = await optimize(db, { ...Rb, level: cap }, { BY, tick: opts.tick, refs, kicks: 1, tierKicks: 0, starts });
      const its = Object.values(r.eq).filter(Boolean).map(id => BY[id]).filter(Boolean);
      const nw = its.filter(it => it.lvl > R.level);
      const need = Math.max(R.level, ...its.map(it => it.lvl));
      if (need <= R.level) break; // aucun objet de niveau supérieur ne sert : inutile de descendre plus
      // évalué au niveau vraiment nécessaire (points de caractéristique et PV de ce niveau)
      const ev = evalStuff(db, its, { ...Rb, level: need }, refs);
      if (!out.some(o => o.need === need)) out.push({ level: need, need, obj: ev.obj, dmg: ev.sc.dmg, ehp: ev.sc.ehp, eq: r.eq, items: nw.sort((x, y) => y.lvl - x.lvl).map(it => `${it.n} (niv. ${it.lvl})`) });
      cap = need - 1;
    }
    out.sort((x, y) => x.need - y.need);
    out.top = top;
    return out;
  }

  root.Core = { adaptSlots, DOFUS_FX, FXTXT, fight, oppOf, removalAtt, classMelee, capList, DERIV, MINS, derivPart, gameStat, compareLevels, compareElements, ELEMENTS, weaponSpell, resAvg, lockedSpells, CAP, EXO, FORGE, canExo, exoAssign, exoCandidates, evalStuff, H, setSpells, levelSpells, classSpells, rotation, castValue, critChance, hit, hitRange, bestEl, elemK, pushValue, itemLines, itemVal, fixedExo, M, EL, LIMIT, SLOTKEYS, CARACS, totals, condOk, condText, errors, score, objective, baseStats, elemPoints, statCost, autoBase, pointsBase, parchoOf, pointsLeft, totalPoints, optimize, pool, usable, makeEval };
  if (typeof module !== 'undefined') module.exports = root.Core;
})(typeof window !== 'undefined' ? window : globalThis);
