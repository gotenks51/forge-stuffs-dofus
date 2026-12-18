// Moteur : totaux, conditions, score et optimiseur local, pour toute classe et tout niveau.
// La version Python (src/) applique exactement les mêmes formules.
(function (root) {
  const M = {
    PARCHO: 100, BASE_PER_PA: 11.0, PA_PER_CAST: 3.5, SPELL_CRIT: 15, CRIT_BASE_BONUS: 0.2,
    PM_BONUS: 0.08, PM_CAP: 7, RES_CAP: 50, HIT_REF: 400, K_RPOU: 0.5, K_RCRI: 0.5,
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
  //             xpa, xpm, xpo : exos ajoutés à la main }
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
  function autoBase(R) {
    const b = { vit: 0, sag: 0, for: 0, int: 0, cha: 0, agi: 0 };
    const els = R.elements.length ? R.elements : ['Terre'];
    const share = Math.floor(totalPoints(R) / els.length);
    for (const e of els) b[EL[e][0]] += elemPoints(share);
    return b;
  }
  const pointsBase = R => R.base ? Object.fromEntries(CARACS.map(k => [k, Math.max(0, Math.floor(R.base[k] || 0))])) : autoBase(R);
  const parchoOf = (R, k) => R.parcho && R.parcho[k] != null ? Math.max(0, Math.min(M.PARCHO, Math.floor(R.parcho[k]))) : M.PARCHO;
  const pointsLeft = R => { const b = pointsBase(R); return totalPoints(R) - CARACS.reduce((s, k) => s + statCost(k, b[k]), 0); };
  function baseStats(stats, R) {
    const b = {};
    for (const k of stats) b[k] = 0;
    b.pa = R.level >= 100 ? 7 : 6; b.pm = 3;
    const P = pointsBase(R);
    for (const k of CARACS) b[k] = parchoOf(R, k) + P[k];
    b.pa += R.xpa || 0; b.pm += R.xpm || 0; b.po = (b.po || 0) + (R.xpo || 0);
    return b;
  }
  const itemVal = (e, roll) => roll === 'avg' ? Math.round((e[1] + e[2]) / 2) : e[2];

  function totals(db, items, R, gelanoId) {
    const t = baseStats(db.stats, R);
    for (const it of items) for (const e of it.fx) t[e[0]] = (t[e[0]] || 0) + itemVal(e, R.roll);
    const counts = {};
    for (const it of items) if (it.set != null && db.sets[it.set]) counts[it.set] = (counts[it.set] || 0) + 1;
    let setbonus = 0;
    for (const [s, c] of Object.entries(counts)) {
      const b = db.sets[s].b[String(c)];
      if (b) for (const [code, v] of b) t[code] = (t[code] || 0) + v;
      setbonus += Math.max(0, c - 1);
    }
    if (R.exo && items.some(i => i.id === gelanoId)) t.pm += 1;
    t._level = R.level; t._hp = 50 + 5 * R.level + t.vit; t._setbonus = setbonus; t._sets = counts;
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

  function score(t, R) {
    const els = R.elements.length ? R.elements : ['Terre'];
    const c = Math.min(1, (M.SPELL_CRIT + t.cri) / 100);
    let elem = 0;
    for (const e of els) {
      const [ch, dom] = EL[e];
      elem += t.pa * M.BASE_PER_PA * (100 + t[ch] + t.pui) / 100 * (1 + M.CRIT_BASE_BONUS * c)
        + t.pa / M.PA_PER_CAST * (t.do + t[dom] + c * t.doCri);
    }
    elem /= els.length;
    const push = (R.level / 2 + 32 + t.doPou) * (+R.cells) / 4;
    const pmf = 1 + M.PM_BONUS * (Math.min(t.pm, M.PM_CAP) - 5);
    const hp = 50 + 5 * R.level + t.vit;
    const r = RES.reduce((s, k) => s + Math.min(M.RES_CAP, t[k]), 0) / 500;
    const f = FIX.reduce((s, k) => s + t[k], 0) / 5 / M.HIT_REF;
    const ehp = hp / Math.max(0.05, 1 - r - f) + M.K_RPOU * t.rPou + M.K_RCRI * t.rCri;
    return { dmg: (elem + push) * pmf, elem: elem * pmf, push: push * pmf, ehp, hp, res: r * 100 };
  }

  // Valeur à maximiser pour une requête. refs = {dmg, ehp} pour normaliser l'équilibre.
  function objective(sc, t, errs, R, refs) {
    let pen = errs.length * 5 + Math.max(0, R.minpa - t.pa) * 3 + Math.max(0, R.minpm - t.pm) * 3 + Math.max(0, R.minpo - t.po) * 2;
    if (R.mode === 'pvp' && R.goal === 'bal') pen += RES.reduce((s, k) => s + Math.max(0, -t[k]), 0) * 0.05;
    const n = refs || { dmg: 3000, ehp: 7000 };
    let v;
    switch (R.goal) {
      case 'dmg': v = sc.dmg / n.dmg; break;
      case 'ehp': v = sc.ehp / n.ehp; break;
      case 'sag': v = t.sag / 500 + 0.05 * sc.dmg / n.dmg; break;
      case 'pp': v = t.pp / 300 + 0.05 * sc.dmg / n.dmg; break;
      default: v = 2 * (R.w * sc.dmg / n.dmg + (1 - R.w) * sc.ehp / n.ehp);
    }
    return v - pen;
  }

  // ---------- optimiseur local ----------
  const SLOTKEYS = [['hat', 'hat'], ['cape', 'cape'], ['amu', 'amu'], ['belt', 'belt'], ['ring1', 'ring'], ['ring2', 'ring'], ['boots', 'boots'],
    ['weapon', 'weapon'], ['shield', 'shield'], ['pet', 'pet'], ['d1', 'dofus'], ['d2', 'dofus'], ['d3', 'dofus'], ['d4', 'dofus'], ['d5', 'dofus'], ['d6', 'dofus']];

  function makeEval(db, R, gelanoId, BY) {
    return (eq, refs) => {
      const its = Object.values(eq).filter(Boolean).map(id => BY[id]);
      const t = totals(db, its, R, gelanoId);
      const errs = errors(its, t, R);
      const sc = score(t, R);
      return { its, t, sc, errs, obj: objective(sc, t, errs, R, refs) };
    };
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
    for (const [k, s] of SLOTKEYS) P[k] = bySlot[s] || [];
    return P;
  }

  async function localSearch(db, R, start, refs, ctx) {
    const { ev, P, setMoves, tick } = ctx;
    let eq = { ...start }, best = ev(eq, refs).obj;
    for (let pass = 0; pass < 10; pass++) {
      let moved = false;
      for (const [k] of SLOTKEYS) {
        let bid = eq[k];
        for (const id of [null, ...P[k]]) {
          if (id === eq[k]) continue;
          const e2 = { ...eq }; if (id == null) delete e2[k]; else e2[k] = id;
          const o = ev(e2, refs).obj;
          if (o > best + 1e-9) { best = o; bid = id; }
        }
        if (bid !== eq[k]) { if (bid == null) delete eq[k]; else eq[k] = bid; moved = true; }
        if (tick) await tick();
      }
      // mouvements de panoplie : poser 2 ou 3 pièces d'une même panoplie d'un coup
      for (const mv of setMoves) {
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
          for (const id of P[k]) { if (id === eq[k]) continue; const e2 = { ...eq, [k]: id }; sc.push([ev(e2, refs).obj, id]); }
          sc.sort((a, b) => b[0] - a[0]); top[k] = sc.slice(0, ctx.pairK).map(x => x[1]);
        }
        if (tick) await tick();
        let bestE = null;
        for (let a = 0; a < SLOTKEYS.length; a++) for (let b = a + 1; b < SLOTKEYS.length; b++) {
          const ka = SLOTKEYS[a][0], kb = SLOTKEYS[b][0];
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
    const gel = db.items.find(i => i.n === 'Gelano').id;
    const P = pool(db, R);
    const ctx = { ev: makeEval(db, R, gel, BY), P, setMoves: buildSetMoves(db, P), tick: opts.tick, pairK: opts.pairK ?? 6 };
    const say = opts.progress || (() => { });
    const starts = [{}, ...(opts.starts || [])];
    const run = async (goal, refs, label) => {
      const R2 = { ...R, goal };
      const c2 = { ...ctx, ev: makeEval(db, R2, gel, BY) };
      let best = null;
      for (let i = 0; i < starts.length; i++) {
        say(`${label} (départ ${i + 1}/${starts.length})`);
        const r = await localSearch(db, R2, starts[i], refs, c2);
        if (!best || r.obj > best.obj) best = r;
      }
      // perturbations : on retire 3 objets au hasard et on reprend
      let seed = 7;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let k = 0; k < (opts.kicks ?? 4); k++) {
        say(`${label} (perturbation ${k + 1})`);
        const e = { ...best.eq };
        const keys = Object.keys(e);
        for (let j = 0; j < 3 && keys.length; j++) delete e[keys.splice(Math.floor(rnd() * keys.length), 1)[0]];
        const r = await localSearch(db, R2, e, refs, c2);
        if (r.obj > best.obj) best = r;
      }
      return best;
    };
    let refs = opts.refs;
    if (!refs) {
      const d = await run('dmg', { dmg: 3000, ehp: 7000 }, 'Dégâts max');
      const e = await run('ehp', { dmg: 3000, ehp: 7000 }, 'Survie max');
      const dv = ctx.ev(d.eq).sc.dmg, evv = ctx.ev(e.eq).sc.ehp;
      refs = { dmg: dv, ehp: evv };
      starts.push(d.eq, e.eq);
    }
    const res = await run(R.goal, refs, 'Objectif demandé');
    const fin = makeEval(db, R, gel, BY)(res.eq, refs);
    return { eq: res.eq, refs, ev: fin };
  }

  root.Core = { M, EL, LIMIT, SLOTKEYS, CARACS, totals, condOk, condText, errors, score, objective, baseStats, elemPoints, statCost, autoBase, pointsBase, parchoOf, pointsLeft, totalPoints, optimize, pool, usable, makeEval };
  if (typeof module !== 'undefined') module.exports = root.Core;
})(typeof window !== 'undefined' ? window : globalThis);
