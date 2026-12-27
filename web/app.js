{
const C = window.Core;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Math.round(n).toLocaleString('fr-FR');
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const tick = () => new Promise(r => setTimeout(r));

const LABEL = { pv: 'Vie', pa: 'PA', pm: 'PM', po: 'Portée', invo: 'Invocations', vit: 'Vitalité', sag: 'Sagesse', for: 'Force', int: 'Intelligence', cha: 'Chance', agi: 'Agilité', pui: 'Puissance', cri: '% Critique', do: 'Dommages', doT: 'Dom. Terre', doF: 'Dom. Feu', doE: 'Dom. Eau', doA: 'Dom. Air', doN: 'Dom. Neutre', doCri: 'Dom. critiques', doPou: 'Dom. poussée', soin: 'Soins', pp: 'Prospection', ini: 'Initiative', tac: 'Tacle', fui: 'Fuite', retPA: 'Retrait PA', retPM: 'Retrait PM', esqPA: 'Esquive PA', esqPM: 'Esquive PM', rT: '% Rés. Terre', rF: '% Rés. Feu', rE: '% Rés. Eau', rA: '% Rés. Air', rN: '% Rés. Neutre', fT: 'Rés. Terre', fF: 'Rés. Feu', fE: 'Rés. Eau', fA: 'Rés. Air', fN: 'Rés. Neutre', rPou: 'Rés. poussée', rCri: 'Rés. critiques', rDist: '% Rés. distance', rMel: '% Rés. mêlée', dDist: '% Dom. distance', dMel: '% Dom. mêlée', dArm: "% Dom. d'armes", dSort: '% Dom. sorts', puiPi: 'Puissance pièges', doPi: 'Dom. pièges', renv: 'Dom. renvoyés', pod: 'Pods' };
let SI = { pv: 'pv', pa: 'pa', pm: 'pm', po: 'po', vit: 'pv', for: 'terre', int: 'feu', cha: 'eau', agi: 'air', pui: 'puissance', cri: 'critique', do: 'dommages', doT: 'terre', doF: 'feu', doE: 'eau', doA: 'air', doN: 'neutre', doCri: 'dommagesCritiques', doPou: 'dmgPoussee', rPou: 'resPoussee', rCri: 'resCrit', rT: 'resTerre', rF: 'resFeu', rE: 'resEau', rA: 'resAir', rN: 'resNeutre', fT: 'resTerre', fF: 'resFeu', fE: 'resEau', fA: 'resAir', fN: 'resNeutre', sag: 'sagesse', pp: 'pp', ini: 'initiative', tac: 'tacle', fui: 'fuite', retPA: 'retraitPA', retPM: 'retraitPM', esqPA: 'esquivePA', esqPM: 'esquivePM', invo: 'invocation', soin: 'soin', dArm: 'dmgArme', dSort: 'dmgSort', dMel: 'dmgMelee', dDist: 'dmgDistance', rMel: 'resMelee', rDist: 'resDistance', pod: 'pod', puiPi: 'puissancePiege', doPi: 'dmgPiege', renv: 'renvoi' };
const si = k => SI[k] ? `<img class="si" src="img/stats/${SI[k]}.png" alt="">` : '';
const SLOTS = [['hat', 'hat', 'Coiffe'], ['cape', 'cape', 'Cape'], ['amu', 'amu', 'Amulette'], ['belt', 'belt', 'Ceinture'], ['ring1', 'ring', 'Anneau 1'], ['ring2', 'ring', 'Anneau 2'], ['boots', 'boots', 'Bottes'], ['weapon', 'weapon', 'Arme'], ['shield', 'shield', 'Bouclier'], ['pet', 'pet', 'Familier / monture'], ['d1', 'dofus', 'Dofus 1'], ['d2', 'dofus', 'Dofus 2'], ['d3', 'dofus', 'Dofus 3'], ['d4', 'dofus', 'Dofus 4'], ['d5', 'dofus', 'Dofus 5'], ['d6', 'dofus', 'Dofus 6']];
const SLOT = Object.fromEntries(SLOTS.map(s => [s[0], s]));
const ELS = [['Terre', 'terre'], ['Feu', 'feu'], ['Eau', 'eau'], ['Air', 'air']];
const GOALS = [['bal', 'Équilibré', 'resTous'], ['dmg', 'Dégâts max', 'dommages'], ['pou', 'Do pou max', 'dmgPoussee'], ['ehp', 'Survie max', 'pv'], ['sag', 'Sagesse (XP)', 'sagesse'], ['pp', 'Prospection (drop)', 'pp']];
const MODES = [['pvp', 'PvP'], ['pvm', 'PvM']];
const PUSHES = [[0, 'Aucun'], [4, 'Hybride : élément + un minimum de do pou'], [8, 'Do pou d\'abord (toujours contre un obstacle)']];
const SHOW = ['pa', 'pm', 'po', 'vit', 'for', 'int', 'cha', 'agi', 'pui', 'do', 'doT', 'doF', 'doE', 'doA', 'cri', 'doCri', 'doPou', 'sag', 'pp', 'ini', 'tac', 'fui', 'retPA', 'retPM', 'esqPA', 'esqPM', 'rPou', 'rCri', 'invo', 'soin'];

let DB, BY, PRESETS = [], CLS = {};
let S = null, picking = 'hat', hist = [], saved = [], busy = false;
let store = null, shared = null, demandes = [], solutions = {}, local = false;
const refsBySig = {};

const defReq = () => ({ cls: 8, level: 150, elements: ['Terre'], cells: 4, mode: 'pvp', goal: 'bal', w: 0.6, minpa: 11, minpm: 6, minpo: -6, minpou: 320, mins: {}, pts: 'best', opp: { cls: 0, ret: 100, tac: 50, el: [] }, v: 2, minres: 20, exos: 'auto', roll: 'max', rare: true, excluded: [], parcho: null, base: null, xpa: 0, xpm: 0, xpo: 0, sex: 'm', model: 'sorts', tgt: { res: 0, fix: 0 }, ov: {} });
const defaults = () => ({ req: defReq(), eq: {}, name: 'Mon stuff', pel: 'Terre', pprof: 'hybride', pmode: 'bal' });
// do pou minimum par défaut d'un stuff hybride : ≈ 2,1 par niveau (420 au niveau 199, comme les stuffs hybrides joués)
const autoPou = lv => Math.round(lv * 2.1 / 10) * 10;
const sig = R => JSON.stringify([R.cls, R.model, R.level, R.elements, R.cells, R.mode, R.minpa, R.minpm, R.minpo, +R.cells ? R.minpou || 0 : 0, R.mode === 'pvp' ? R.minres || 0 : 0, R.exos, R.roll, R.rare, R.excluded, R.parcho || null, R.base || null, R.xpa || 0, R.xpm || 0, R.xpo || 0, R.ov || {}, !!R.mine, R.mins || {}, R.pts || 'elem', R.mode === 'pvp' ? R.opp || null : null]);
const refs = () => refsBySig[sig(S.req)];

let ROWS = 46, IMGV = ''; // IMGV : version des planches d'icônes (une ancienne planche gardée par le navigateur décalerait tout)
function icon(it, s = 44, cls = '') {
  if (it && it.ic != null) { // positions en % : l'icône garde le bon cadrage quelle que soit sa taille
    const col = it.ic % 64, row = Math.floor(it.ic / 64);
    return `<span class="ico ${cls}" style="width:${s}px;height:${s}px;background-image:url(img/items.webp?v=${IMGV});background-size:6400% ${ROWS * 100}%;background-position:${col / 63 * 100}% ${ROWS > 1 ? row / (ROWS - 1) * 100 : 0}%"></span>`;
  }
  const g = it && GHOST[it.slot];
  if (g && g !== it && g.ic != null) return icon(g, s, 'ghost');
  return `<span class="ico ph" style="width:${s}px;height:${s}px;display:grid;place-items:center;color:var(--mute);font-size:${s / 3}px">${it ? esc(it.n.slice(0, 2)) : ''}</span>`;
}
const MOUNTS = new Set(['Dragodinde', 'Muldo', 'Volkorne', 'Montilier']);
let petKind = 'all';
const GHOST_NAMES = { hat: 'Coiffe du Bouftou', cape: 'Cape du Tofu', amu: 'Amulette du Bouftou', belt: 'Ceinture du Bouftou', boots: 'Bottes du Bouftou', ring: 'Anneau Royal du Bouftou', weapon: 'Marteau du Bouftou', shield: 'Bouclier du Bouftou', pet: 'Bwak de Terre', dofus: 'Dofus Émeraude' };
let GHOST = {};
const items = (eq = S.eq) => Object.values(eq).filter(Boolean).map(id => BY[id]).filter(Boolean);
function evaluate(eq, R = S.req) {
  const rf = refsBySig[sig(R)];
  const ev = C.evalStuff(DB, items(eq), R, rf || { dmg: 3000, ehp: 7000 });
  ev.known = !!rf;
  return ev;
}
const setStatus = m => { $('status').textContent = m; };
const setProg = m => { $('prog').textContent = m; };
function push() { hist.push(JSON.stringify(S.eq)); if (hist.length > 50) hist.shift(); $('undo').disabled = false; }
function snapState() {
  window.claude?.hot?.snapshot?.(() => ({ S, picking }));
  try { if (S) localStorage.setItem('forge-current', JSON.stringify({ S, picking })); } catch (e) { } // le stuff ouvert survit au rechargement
}

// ---------- demande ----------
function renderReq() {
  const R = S.req;
  $('classes').innerHTML = DB.classes.map(c => `<button class="cls" data-cls="${c.id}" aria-pressed="${c.id === R.cls}"><img src="img/classes/${c.id}.png" alt="">${esc(c.n)}</button>`).join('');
  $('sexes').innerHTML = [['m', 'Mâle'], ['f', 'Femelle']].map(([k, n]) => `<button class="chip" data-sex="${k}" aria-pressed="${(R.sex || 'm') === k}">${n}</button>`).join('');
  $('lvl').value = R.level; $('lvlr').value = R.level;
  $('modes').innerHTML = MODES.map(([k, n]) => `<button class="chip" data-mode="${k}" aria-pressed="${R.mode === k}">${n}</button>`).join('');
  $('els').innerHTML = ELS.map(([e, ic]) => `<button class="chip" data-el="${e}" aria-pressed="${R.elements.includes(e)}"><img src="img/stats/${ic}.png" alt="">${e}</button>`).join('');
  $('pushes').innerHTML = PUSHES.map(([v, n]) => `<button class="chip" data-push="${v}" aria-pressed="${+R.cells === v}"><img src="img/stats/dmgPoussee.png" alt="">${n}</button>`).join('');
  $('goals').innerHTML = GOALS.map(([k, n, ic]) => `<button class="chip" data-goal="${k}" aria-pressed="${R.goal === k}"><img src="img/stats/${ic}.png" alt="">${n}</button>`).join('');
  for (const k of ['minpa', 'minpm', 'minpo', 'w', 'roll']) $(k).value = R[k];
  // forgemagie que le site ajoute de lui-même : seulement ce qui se fait couramment (jets parfaits, exos PA/PM/PO)
  const fmOn = R.roll === 'max' && (R.exos || 'auto') === 'auto';
  $('fmauto').innerHTML = [['off', 'Aucune (bons jets, sans exo)', R.exos === 'none' && R.roll === 'good'],
    ['exo', 'Exos seulement (bons jets)', (R.exos || 'auto') === 'auto' && R.roll === 'good'],
    ['std', 'Classique : jets parfaits + exos PA, PM, PO', fmOn]].map(([k, n, on]) => `<button class="chip" data-fm="${k}" aria-pressed="${on}">${n}</button>`).join('');
  $('fmhint').textContent = fmOn
    ? "Chaque objet est compté au jet maximum (on le forgemage jusque-là) et l'optimiseur place jusqu'à 1 exo PA, 1 exo PM et 1 exo PO. Les overmax et autres lignes ajoutées dépendent de la chance en forgemagie : entre ceux que tu as vraiment sur tes objets (Stuff > touche un objet)."
    : "Les overmax et lignes ajoutées que tu as vraiment se règlent objet par objet : Stuff > touche un objet.";
  $('minpou').value = R.minpou || 0; $('minpouw').hidden = !+R.cells;
  const mins = R.mins || {};
  $('mins').innerHTML = C.MINS.map(k => `<label><span>${si(k)} ${esc(SHORT[k])}</span><input type="number" inputmode="numeric" min="0" max="${k === 'ini' || k === 'pv' ? 20000 : 500}" step="${k === 'ini' || k === 'pv' ? 100 : 5}" data-min="${k}" value="${mins[k] || ''}" placeholder="—"></label>`).join('');
  const nMin = C.MINS.filter(k => mins[k]).length;
  $('minsum').textContent = nMin ? `${nMin} minimum${nMin > 1 ? 's' : ''} demandé${nMin > 1 ? 's' : ''}` : 'aucun';
  $('rare').checked = R.rare;
  $('mine').checked = !!R.mine;
  $('minresw').hidden = R.mode !== 'pvp';
  const O = R.opp || (R.opp = { cls: 0, ret: 100, tac: 50, el: [] });
  $('oppw').hidden = R.mode !== 'pvp';
  $('oppcls').innerHTML = `<option value="0">Aucune en particulier</option>` + DB.classes.map(c => `<option value="${c.id}"${+O.cls === c.id ? ' selected' : ''}>${esc(c.n)}</option>`).join('');
  $('oppret').value = O.ret ?? 100; $('opptac').value = O.tac ?? 50;
  $('oppel').innerHTML = ['Terre', 'Feu', 'Eau', 'Air', 'Neutre'].map(e => `<button class="chip" data-oppel="${e}" aria-pressed="${(O.el || []).includes(e)}">${e}</button>`).join('');
  const rm = C.removalAtt(R);
  $('opphint').textContent = (+O.cls ? `Un ${CLS[O.cls] || 'adversaire'} tente de retirer environ ${fmt(rm[0])} PA et ${fmt(rm[1])} PM par tour (d'après ses sorts de retrait, avec la moitié de ses PA). ` : 'Sans classe choisie : 1 PA et 1 PM tentés par tour. ')
    + 'Le site compte ce que tu perds selon ton esquive, la fuite contre son tacle, et tes résistances dans ses éléments.';
  $('wbox').hidden = R.goal !== 'bal';
  $('wchips').innerHTML = [[0.7, 'Dégâts d\'abord'], [0.6, 'Plutôt dégâts'], [0.5, 'Moitié-moitié'], [0.3, 'Survie d\'abord']].map(([v, n]) => `<button class="chip" data-w="${v}" aria-pressed="${+R.w === v}">${n}</button>`).join('');
  $('whint').textContent = +R.w <= 0.5 ? 'Attention : en PvP, ce réglage donne souvent des stuffs très résistants (40 % et plus) mais avec deux fois moins de dégâts.' : '';
  $('minres').innerHTML = [0, 10, 20, 30].map(v => `<button class="chip" data-minres="${v}" aria-pressed="${(R.minres || 0) === v}">${v ? v + ' %' : 'Aucune'}</button>`).join('');
  $('exos').innerHTML = EXOS.map(([k, n]) => `<button class="chip" data-exos="${k}" aria-pressed="${(R.exos || 'auto') === k}">${n}</button>`).join('');
  $('excl').innerHTML = R.excluded.length ? R.excluded.map(id => `<button data-unex="${id}">${esc(BY[id] ? BY[id].n : id)} ✕</button>`).join('') : '<span style="font-size:13px;color:#cfe0c9">Aucun</span>';
  $('bname').value = S.name;
}
function reqLabel(R) {
  return `${CLS[R.cls] || 'Classe'} ${R.level} · ${R.elements.join('/') || 'Terre'}${+R.cells ? (+R.cells > 4 ? ' + do pou' : '/do pou hybride') : ''} · ${R.mode === 'pvp' ? 'PvP' : 'PvM'} · ${(GOALS.find(g => g[0] === R.goal) || [])[1]}`;
}

// ---------- stuff ----------
const LEFT = ['amu', 'shield', 'ring1', 'belt', 'boots'], RIGHT = ['hat', 'weapon', 'ring2', 'cape', 'pet'];
const CLS_COLOR = { 'Féca': '#d9a21f', 'Osamodas': '#299ac2', 'Enutrof': '#a66309', 'Sram': '#3f719e', 'Xélor': '#2a5a66', 'Ecaflip': '#e5531c', 'Eniripsa': '#c2457a', 'Iop': '#de3207', 'Crâ': '#c9670d', 'Sadida': '#6f8a03', 'Sacrieur': '#b3261e', 'Pandawa': '#751516', 'Roublard': '#4f5a3a', 'Zobal': '#c8262e', 'Steamer': '#8a6d38', 'Eliotrope': '#298ca9', 'Huppermage': '#3f8588', 'Ouginak': '#9c6413', 'Forgelance': '#3a6fb0', 'Bellaphone': '#7d3fa0' };
LABEL._hp = 'Points de vie'; SI._hp = 'pv';
// libellés courts des listes de stats (2 colonnes sur téléphone)
const SHORT = { pv: 'Vie', _hp: 'Vie', pp: 'Prospection', pa: 'PA', pm: 'PM', po: 'Portée', ini: 'Initiative', cri: 'Critique', invo: 'Invocations', soin: 'Soins',
  fui: 'Fuite', tac: 'Tacle', esqPA: 'Esquive PA', retPA: 'Retrait PA', esqPM: 'Esquive PM', retPM: 'Retrait PM', pod: 'Pods', renv: 'Renvoi',
  // boîte « Dommages »
  doN: 'Neutre', doT: 'Terre', doF: 'Feu', doE: 'Eau', doA: 'Air', do: 'Dommages', doCri: 'Critiques', doPou: 'Poussée',
  dArm: '% Armes', dSort: '% Sorts', dMel: '% Mêlée', dDist: '% Distance', puiPi: 'Puiss. piège', doPi: 'Pièges',
  // boîte « Résistances »
  fN: 'Neutre', fT: 'Terre', fF: 'Feu', fE: 'Eau', fA: 'Air', rN: '% Neutre', rT: '% Terre', rF: '% Feu', rE: '% Eau', rA: '% Air',
  rCri: 'Critiques', rPou: 'Poussée', rMel: '% Mêlée', rDist: '% Distance', vit: 'Vitalité', sag: 'Sagesse', for: 'Force', int: 'Intelligence', cha: 'Chance', agi: 'Agilité', pui: 'Puissance' };
// listes en paires [gauche, droite], comme dans le jeu
const BOXES = {
  sMain: [['_hp', 'ini'], ['pp', 'cri'], ['pa', 'invo'], ['pm', 'soin'], ['po', null]],
  sCombat: [['fui', 'tac'], ['esqPA', 'retPA'], ['esqPM', 'retPM'], ['pod', 'renv']],
  sDmg: [['doN', 'doCri'], ['doT', 'doPou'], ['doF', 'dArm'], ['doE', 'dSort'], ['doA', 'dMel'], ['do', 'dDist'], ['puiPi', 'doPi']],
  sRes: [['fN', 'rN'], ['fT', 'rT'], ['fF', 'rF'], ['fE', 'rE'], ['fA', 'rA'], ['rCri', 'rPou'], ['rMel', 'rDist']],
};
const XO = { pa: 'xpa', pm: 'xpm', po: 'xpo' };
const EXOS = [['auto', 'Choisis par l\'optimiseur'], ['none', 'Sans exo'], ['main', 'À la main']];
const CAR_ROWS = [['vit', null], ['sag', null], ['for', 'terre'], ['int', 'feu'], ['cha', 'eau'], ['agi', 'air']];
let openStat = null;

function slotBtn(key, ev, area) {
  const [, type, label] = SLOT[key];
  const it = BY[S.eq[key]];
  const bad = it && ((it.cond && !C.condOk(it.cond, ev.t)) || it.lvl > S.req.level);
  return `<button class="slot ${bad ? 'bad' : ''}" style="grid-area:${area}" data-slot="${key}"${it ? ` data-tip="${it.id}"` : ''} aria-pressed="${picking === key && sheetOpen()}" aria-label="${esc(label)}${it ? ' : ' + esc(it.n) : ' (vide)'}" title="${esc(it ? it.n : label)}">
    ${it ? icon(it, 56) + `<span class="lv">${it.lvl}</span>` + exoBadge(it, ev) + (hasOv(it) ? '<span class="fmb" title="Ton exemplaire : jets ou forgemagie réglés">FM</span>' : '') : icon(GHOST[type], 56, 'ghost')}</button>`;
}
const hasOv = it => !!(S.req.ov && S.req.ov[it.id] && Object.keys(S.req.ov[it.id]).length);
const exoOf = (it, ev) => C.EXO.filter(k => ev.exo && ev.exo[k] && ev.carry && ev.carry[k] === it.id);
function exoBadge(it, ev) {
  const x = exoOf(it, ev);
  return x.length ? `<span class="exb" title="Exo ${x[0].toUpperCase()} (forgemagie)">${x[0].toUpperCase()}</span>` : '';
}
// valeur affichée comme en jeu : part des caractéristiques (initiative, fuite, esquives…) et Dommages ajoutés à chaque élément
const ELDO = new Set(['doN', 'doT', 'doF', 'doE', 'doA']);
const shown = (k, t) => k === '_hp' ? t._hp : ELDO.has(k) ? (t[k] || 0) + (t.do || 0) : C.gameStat(t, k);
const DERIV_TXT = { ini: ['Force + Intelligence + Chance + Agilité', t => t.for + t.int + t.cha + t.agi], tac: ['Agilité ÷ 10'], fui: ['Agilité ÷ 10'],
  esqPA: ['Sagesse ÷ 10'], esqPM: ['Sagesse ÷ 10'], retPA: ['Sagesse ÷ 10'], retPM: ['Sagesse ÷ 10'], pp: ['Base 100 + Chance ÷ 10'], pod: ['Base 1 000 + 5 × Force'] };
const repR = ev => ev.cap !== undefined ? { ...S.req, _cap: ev.cap } : S.req; // répartition des points retenue pour ce stuff
function breakdown(k, ev) {
  const R = repR(ev), rows = [], t = ev.t;
  if (k === '_hp') {
    rows.push(['Base : 50 + 5 × niveau ' + R.level, 50 + 5 * R.level], ['Vitalité', t.vit]);
    return [rows, t._hp];
  }
  if (k === 'pa') rows.push([`Base de la classe${R.level >= 100 ? ' (niveau 100+)' : ''}`, R.level >= 100 ? 7 : 6]);
  if (k === 'pm') rows.push(['Base de la classe', 3]);
  if (C.CARACS.includes(k)) {
    rows.push(['Parchemin', C.parchoOf(R, k)]);
    const v = C.pointsBase(R)[k];
    if (v) rows.push([`Points de caractéristique (${fmt(C.statCost(k, v))} points${R.base ? '' : R._cap != null ? ', répartition choisie par le site' : ', répartition auto'})`, v]);
  }
  for (const it of ev.its) {
    const ov = R.ov && R.ov[it.id], added = ov && k in ov && !it.fx.some(e => e[0] === k);
    for (const [s2, v] of C.itemLines(it, R)) if (s2 === k) rows.push([it.n + (added ? ' (forgemagie)' : ov && k in ov ? ' (ton jet)' : ''), v]);
  }
  for (const [sid, c] of Object.entries(t._sets)) for (const [code, v] of (DB.sets[sid].b[String(c)] || [])) if (code === k) rows.push([`Bonus ${DB.sets[sid].n} (${c} objets)`, v]);
  if (ev.exo && ev.exo[k]) rows.push([`Exo ${k.toUpperCase()} (forgemagie)${ev.carry[k] ? ' sur ' + BY[ev.carry[k]].n : ''}${R.exos === 'main' ? ', réglé à la main' : ''}`, 1]);
  if (t._over && t._over[k]) rows.push([`Plafond du jeu : ${C.CAP[k]} ${k.toUpperCase()} au maximum`, -t._over[k]]);
  if (DERIV_TXT[k]) { const d = C.derivPart(t, k); if (d) rows.unshift([`Caractéristiques : ${DERIV_TXT[k][0]}`, d]); }
  if (ELDO.has(k) && t.do) rows.push(['Dommages (comptent pour chaque élément)', t.do]);
  return [rows, shown(k, t)];
}
function srcHtml(k, ev) {
  const [rows, tot] = breakdown(k, ev);
  return `<div class="src"><div style="font-weight:900;color:var(--acc)"><span>${esc(LABEL[k] || k)}</span></div>${rows.length ? rows.map(([n, x]) => `<div><span>${esc(n)}</span><b class="${x < 0 ? 'neg' : ''}">${x > 0 ? '+' : ''}${fmt(x)}</b></div>`).join('') : '<div><span>Aucune source</span><b>0</b></div>'}<div class="tot"><span>Total</span><b>${fmt(tot)}</b></div></div>`;
}
function statRow(k, ev) {
  if (!k) return '<span></span>';
  const v = shown(k, ev.t);
  const on = ev.exo && ev.exo[k];
  const xo = XO[k] ? `<button class="xo ${on ? 'on' : ''}" data-xo="${k}" aria-label="Exo ${k.toUpperCase()} : ${on ? 'oui' : 'non'}. Touche pour le régler à la main." title="Exo ${k.toUpperCase()} (forgemagie)">${on ? '+1' : '+0'}</button>` : '';
  return `<div style="display:flex;align-items:center;gap:4px"><button class="sr ${v ? '' : 'zero'}" data-stat="${k}" aria-expanded="${openStat === k}" style="flex:1">
    <b class="${v < 0 ? 'neg' : ''}">${fmt(v)}</b>${si(k) || '<span></span>'}<span>${esc(SHORT[k] || LABEL[k])}</span></button>${xo}</div>`;
}
function statList(pairs, ev) {
  return pairs.map(([a, b]) => statRow(a, ev) + statRow(b, ev) + (openStat && [a, b].includes(openStat) ? srcHtml(openStat, ev) : '')).join('');
}
function renderCar(ev) {
  const R = repR(ev), t = ev.t, P = C.pointsBase(R), left = C.pointsLeft(R);
  const rows = CAR_ROWS.map(([k, ic]) => `<b>${fmt(t[k])}</b>${si(k)}<button class="nm" data-stat="${k}" aria-expanded="${openStat === k}">${esc(SHORT[k])}</button>
    <span class="pw" title="${ic ? 'Stat + puissance : ce qui compte pour les dégâts' : ''}">${ic ? fmt(t[k] + t.pui) : ''}</span>
    <input type="number" inputmode="numeric" min="0" max="999" data-base="${k}" value="${P[k]}" aria-label="${esc(SHORT[k])} : points investis (valeur obtenue)">
    <input type="number" inputmode="numeric" min="0" max="100" data-parcho="${k}" value="${C.parchoOf(R, k)}" aria-label="${esc(SHORT[k])} : parchemin (0 à 100)">
    ${openStat === k ? srcHtml(k, ev) : ''}`).join('');
  $('car').innerHTML = `<span></span><span></span><span></span><span class="hd pw" title="Stat + puissance">+${si('pui')}</span><span class="hd">Base</span><span class="hd">Parcho</span>${rows}
    <b>${fmt(t.pui)}</b>${si('pui')}<button class="nm" data-stat="pui" aria-expanded="${openStat === 'pui'}">Puissance</button>
    <span class="left ${left < 0 ? 'over' : ''}" title="Points de caractéristique restants">${fmt(left)}</span>
    <span class="pall"><button data-pall="0" aria-label="Tous les parchemins à 0">0</button><button data-pall="100" aria-label="Tous les parchemins à 100">100</button></span>
    ${openStat === 'pui' ? srcHtml('pui', ev) : ''}`;
  $('cmode').innerHTML = `<span>Points (${fmt(C.totalPoints(R))} au niveau ${R.level}) :</span>
    <button class="chip" data-pmode="best" aria-pressed="${!R.base && R.pts === 'best'}">Auto : éléments ou Vitalité</button>
    <button class="chip" data-pmode="auto" aria-pressed="${!R.base && R.pts !== 'best'}">Tout dans mes éléments</button>
    <button class="chip" data-pmode="man" aria-pressed="${!!R.base}">À la main</button>
    <span style="flex-basis:100%">${left < 0 ? `<b class="neg">${fmt(-left)} points de trop.</b> ` : left > 0 && R.base ? `${fmt(left)} points restent à placer. ` : ''}Force, Intelligence, Chance, Agilité : 1 point jusqu'à 100, puis 2, 3 et 4. Vitalité 1 pour 1, Sagesse 3 pour 1.${!R.base && R.pts === 'best' ? ` ${R._cap != null ? `Le site s'arrête à ${R._cap} dans chaque élément et met le reste en Vitalité : c'est mieux pour ta demande.` : 'Le site a comparé : tout dans les éléments est le mieux pour ce stuff.'}` : ''}</span>`;
}
function setTab(tab, scroll = true) {
  for (const p of document.querySelectorAll('[data-panel]')) p.classList.toggle('on', p.dataset.panel === tab);
  for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false');
  S.tab = tab;
  if (scroll && matchMedia('(max-width:999px)').matches) scrollTo({ top: 0 });
  else if (scroll) document.querySelector(`[data-panel=${tab}]`)?.scrollIntoView({ behavior: 'smooth' });
  snapState();
}
function render() {
  const ev = evaluate(S.eq);
  LAST_EV = ev; hideTip();
  const { t, sc, errs } = ev;
  const R = S.req, cname = CLS[R.cls] || 'Iop';
  $('inv').style.setProperty('--cls', CLS_COLOR[cname] || '#de3207');
  $('lvb').textContent = t._level;
  const els = R.elements.length ? R.elements : ['Terre'];
  const dofus = SLOTS.filter(s => s[1] === 'dofus').map(s => s[0]);
  $('doll').innerHTML = LEFT.map((k, i) => slotBtn(k, ev, `${i + 1}/1`)).join('') + RIGHT.map((k, i) => slotBtn(k, ev, `${i + 1}/5`)).join('')
    + `<div class="hero"><div class="fig ${heroFull(R) ? 'full' : ''}">${heroImg(R)}</div>
      <div class="nm">${esc(cname)}</div>
      <div class="els">${els.map(e => `<img src="img/stats/${ELS.find(x => x[0] === e)[1]}.png" alt="${e}" title="${e}">`).join('')}${+R.cells ? '<img src="img/stats/dmgPoussee.png" alt="Do pou" title="Dommages de poussée">' : ''}</div></div>`
    + slotBtn(dofus[0], ev, '5/3') + dofus.slice(1).map((k, i) => slotBtn(k, ev, `6/${i + 1}`)).join('');
  // exos proposés : à forgemager en jeu ; on montre aussi les PA/PM/PO sans eux
  const owned = k => ev.carry[k] && BY[ev.carry[k]] && C.fixedExo(BY[ev.carry[k]], R) === k; // déjà sur ton exemplaire
  const xs = C.EXO.filter(k => ev.exo && ev.exo[k] && !owned(k));
  const note = $('exonote');
  note.hidden = !xs.length;
  if (xs.length) {
    const t0 = C.totals(DB, items(), R, Object.fromEntries(C.EXO.map(k => [k, owned(k) ? 1 : 0])));
    const on = xs.map(k => `1 ${LABEL[k] || k}${ev.carry[k] && BY[ev.carry[k]] ? ' sur ' + esc(BY[ev.carry[k]].n) : ''}`).join(', ');
    note.innerHTML = `<b>Exos à forgemager :</b> ${on}. Les totaux les comptent. `
      + `Sans ces exos : <b>${t0.pa} PA, ${t0.pm} PM, ${t0.po} PO</b>`
      + (R.exos === 'auto' ? ' (choisis « Sans exo » dans la demande pour un stuff sans forgemagie).' : '.');
  }
  const goalLab = (GOALS.find(g => g[0] === R.goal) || [])[1];
  $('big').innerHTML = `
    ${R.goal === 'bal' ? `<div class="hi"><span>Score équilibré</span><strong>${ev.known ? ev.obj.toFixed(3) : '—'}</strong></div>`
      : R.goal === 'sag' ? `<div class="hi"><span>${si('sag')}Sagesse</span><strong>${fmt(t.sag)}</strong></div>`
      : R.goal === 'pp' ? `<div class="hi"><span>${si('pp')}Prospection</span><strong>${fmt(t.pp)}</strong></div>`
      : `<div class="hi"><span>Objectif</span><strong style="font-size:17px">${esc(goalLab)}</strong></div>`}
    <div title="${R.mode === 'pvp' ? `En PvP, l'adversaire a ${C.M.PVP_RES} % de résistances : elles réduisent les dégâts des sorts, pas la poussée.` : ''}"><span>${si('do')}Dégâts / tour</span><strong>${fmt(sc.dmg)}</strong></div>
    <div><span>${si('vit')}PV effectifs</span><strong>${fmt(sc.ehp)}</strong></div>`;
  const pe = sc.dmg ? sc.elem / sc.dmg * 100 : 0;
  $('split').innerHTML = `<div style="font-size:13px;color:var(--mute)">Dégâts estimés${R.mode === 'pvp' ? ` contre un adversaire à ${C.M.PVP_RES} % de rés.` : ''} : ${C.classSpells(R) ? 'sorts' : 'élément (modèle générique)'} ${fmt(sc.elem)} · poussée ${fmt(sc.push)}${ev.known ? '' : ' · lance une optimisation pour obtenir le score'}</div>
    <div class="bar"><i style="width:${pe}%;background:var(--acc)"></i><i style="width:${100 - pe}%;background:var(--gold)"></i></div>`;
  $('fightinfo').innerHTML = fightHtml(ev);
  for (const [id, pairs] of Object.entries(BOXES)) $(id).innerHTML = statList(pairs, ev);
  renderCar(ev);
  renderSpells(ev);
  const sets = Object.entries(t._sets).filter(([, c]) => c > 1);
  $('sets').innerHTML = sets.length ? sets.map(([s, c]) => {
    const b = DB.sets[s].b[String(c)] || [];
    return `<li><b>${esc(DB.sets[s].n)}</b> (${c}/${DB.sets[s].items.length}) : ${b.map(([k, v]) => `${v} ${LABEL[k] || k}`).join(', ') || 'aucun bonus'}</li>`;
  }).join('') : '<li style="color:var(--mute)">Aucune</li>';
  const extra = [];
  if (t.pa < R.minpa) extra.push(`PA ${t.pa} sous le minimum demandé (${R.minpa})`);
  if (t.pm < R.minpm) extra.push(`PM ${t.pm} sous le minimum demandé (${R.minpm})`);
  if (t.po < R.minpo) extra.push(`Portée ${t.po} sous le minimum demandé (${R.minpo})`);
  if (+R.cells && t.doPou < (R.minpou || 0)) extra.push(`Do pou ${t.doPou} sous le minimum demandé (${R.minpou})`);
  for (const k of C.MINS) if (R.mins && R.mins[k] && C.gameStat(t, k) < R.mins[k]) extra.push(`${LABEL[k]} ${fmt(C.gameStat(t, k))} sous le minimum demandé (${fmt(R.mins[k])})`);
  if (R.mode === 'pvp' && C.resAvg(t) < (R.minres || 0)) extra.push(`Résistances moyennes ${fmt(C.resAvg(t))} % sous le minimum demandé (${R.minres} %)`);
  const left = C.pointsLeft(R);
  if (left < 0) extra.push(`${fmt(-left)} points de caractéristique dépensés en trop`);
  $('errs').innerHTML = [...errs, ...extra].map(e => `<li>${esc(e)}</li>`).join('');
  if (sheetOpen()) renderPicker(ev);
  renderCompare(ev);
  snapState();
}
// personnage entier (rendu officiel), sinon portrait du jeu, sinon l'emblème
function heroFull(R) {
  const c = DB.classes.find(x => x.id === +R.cls), sex = R.sex === 'f' ? 'f' : 'm';
  return c && c.full && c.full.includes(sex) ? sex : null;
}
function heroImg(R) {
  const c = DB.classes.find(x => x.id === +R.cls), sex = R.sex === 'f' ? 'f' : 'm';
  const emb = `img/classes/${+R.cls}.png`, full = heroFull(R);
  if (full) return `<img class="body" src="img/classes/${+R.cls}-${full}-full.webp" alt="${esc(c.n)} ${full === 'f' ? 'femelle' : 'mâle'}"><img class="emb" src="${emb}" alt="">`;
  if (!c || !c.art || !c.art.length) return `<img src="${emb}" alt="">`;
  const s = c.art.includes(sex) ? sex : c.art[0];
  return `<img class="art" src="img/classes/${+R.cls}-${s}.png" alt="${esc(c.n)} ${s === 'f' ? 'femelle' : 'mâle'}" onerror="this.onerror=null;this.className='';this.src='${emb}'"><img class="emb" src="${emb}" alt="">`;
}
// ---------- sorts : estimation des dégâts ----------
let SPROWS = 1;
function spIcon(sp, sz = 36) {
  if (sp.ic == null) return `<span class="ico" style="width:${sz}px;height:${sz}px;background:var(--slot)"></span>`;
  const col = sp.ic % 64, row = Math.floor(sp.ic / 64);
  return `<span class="ico" style="width:${sz}px;height:${sz}px;background-image:url(img/spells.webp?v=${IMGV});background-size:6400% ${SPROWS * 100}%;background-position:${col / 63 * 100}% ${SPROWS > 1 ? row / (SPROWS - 1) * 100 : 0}%"></span>`;
}
const ELIC = { N: 'neutre', T: 'terre', F: 'feu', E: 'eau', A: 'air' };
const rng = r => r.min === r.max ? fmt(r.min) : `${fmt(r.min)} à ${fmt(r.max)}`;
function spellRow(sp, t, tg, used, H, R) {
  const g = sp.g, c = C.critChance(t, g);
  const els = [...new Set(g.d.map(l => l[0] === 'B' ? C.bestEl(t) : l[0]))];
  const n = C.hitRange(t, g.d, false, sp.melee, tg), k = g.c.length ? C.hitRange(t, g.c, true, sp.melee, tg) : null;
  const avg = k ? (1 - c) * n.avg + c * k.avg : n.avg;
  const lim = [g.lt ? `${g.lt}/tour` : '', g.lc ? `${g.lc}/cible` : '', g.cd ? `relance ${g.cd}` : ''].filter(Boolean).join(' · ');
  const steal = g.d.some(l => l[4]) ? ' (vol de vie)' : '', rand = g.d.some(l => l[3] < 1) ? ' (effets aléatoires : moyenne pondérée)' : '';
  return `<div class="sp ${used ? 'use' : ''}">${spIcon(sp)}
    <div class="spn"><b>${esc(sp.n)}</b> ${els.map(e => `<img class="si" src="img/stats/${ELIC[e]}.png" alt="${e}">`).join('')}
      <span class="meta">${sp.gn > 1 ? `Grade ${sp.gi}/${sp.gn}${sp.next ? ` (grade ${sp.gi + 1} au niveau ${sp.next})` : ''} · ` : ''}${g.pa} PA · PO ${g.po[0]}–${g.po[1]}${sp.melee ? ' (mêlée)' : ''}${lim ? ' · ' + lim : ''}${g.pou ? ` · pousse ${g.pou}` : ''}</span></div>
    ${used ? `<span class="spu" title="Lancers dans la meilleure suite, par tour en moyenne">×${(used / H).toLocaleString('fr-FR', { maximumFractionDigits: 2 })}/tour</span>` : '<span></span>'}
    <div class="spd"><span>Normal <b>${rng(n)}</b></span>${k ? `<span>Critique <b>${rng(k)}</b> (${Math.round(c * 100)} %)</span>` : '<span class="meta">Pas de critique</span>'}<span>Moyenne <b>${fmt(avg)}</b>${steal}${rand}</span></div>${g.pou ? pushLine(g.pou, avg, t, R) : ''}</div>`;
}
// dégâts de poussée contre un obstacle : (niveau/2 + do pou + 32) × cases restantes / 4, sans critique ni % de résistance
function pushLine(pou, avg, t, R) {
  const base = R.level / 2 + 32 + t.doPou, dmg = k => Math.max(0, Math.floor(base * k / 4));
  return `<div class="spd"><span>Poussée contre un obstacle : <b>${fmt(dmg(1))}</b> (1 case) à <b>${fmt(dmg(pou))}</b> (${pou} cases)</span><span>Coup + poussée ${pou} cases : <b>${fmt(avg + dmg(pou))}</b></span></div>`;
}
function renderSpells(ev) {
  const R = S.req, t = ev.t, box = $('spells');
  const all = C.levelSpells(R).filter(sp => sp.g.d.length || sp.g.pou);
  const tg = { res: +(R.tgt?.res || 0), fix: +(R.tgt?.fix || 0) };
  const rot = C.rotation(t, R, (tg.res || tg.fix) ? tg : null);
  const usedIds = rot ? rot.casts : {};
  const inSc = new Set((C.classSpells(R) || []).map(sp => sp.id));
  const main = all.filter(sp => inSc.has(sp.id)).sort((a, b) => (usedIds[b.id] || 0) - (usedIds[a.id] || 0));
  const other = all.filter(sp => !inSc.has(sp.id));
  const locked = C.lockedSpells(R);
  const wp = Object.values(S.eq).map(id => BY[id]).find(it => it && it.slot === 'weapon' && it.w && it.w.dmg);
  let weapon = '';
  if (wp) {
    const L = wp.w.dmg.filter(l => l[3] !== 's').map(l => [l[0], l[1], l[2], 1, l[3] === 'v' ? 1 : 0]);
    const melee = (wp.w.po?.[1] ?? 1) <= 1, cc = Math.min(1, Math.max(0, ((wp.w.cc || 0) + t.cri) / 100));
    const n = C.hitRange(t, L, false, melee, tg, true), k = C.hitRange(t, L, true, melee, tg, true, wp.w.cb || 0);
    const wu = usedIds['w' + wp.id] || 0, H = rot ? rot.H : C.H;
    weapon = `<div class="sp ${wu ? 'use' : ''}">${icon(wp, 36)}<div class="spn"><b>${esc(wp.n)}</b> <span class="meta">${wp.w.pa} PA · PO ${wp.w.po?.[0] ?? 1}–${wp.w.po?.[1] ?? 1} · ${wp.w.nb || 1}/tour · arme (corps à corps)${wp.w.cb ? ` · +${wp.w.cb} en critique` : ''}</span></div>${wu ? `<span class="spu" title="Coups dans la meilleure suite, par tour en moyenne">×${(wu / H).toLocaleString('fr-FR', { maximumFractionDigits: 2 })}/tour</span>` : '<span></span>'}
      <div class="spd"><span>Normal <b>${rng(n)}</b></span><span>Critique <b>${rng(k)}</b> (${Math.round(cc * 100)} %)</span><span>Moyenne <b>${fmt((1 - cc) * n.avg + cc * k.avg)}</b></span></div></div>`;
  }
  const push = (R.level / 2 + 32 + t.doPou) / 4;
  const model = `<div class="chips" role="group" aria-label="Calcul des dégâts">
      <button class="chip" data-model="sorts" aria-pressed="${R.model !== 'generique'}">Sorts de la classe</button>
      <button class="chip" data-model="generique" aria-pressed="${R.model === 'generique'}">Modèle générique</button></div>`;
  const tgt = `<div class="tgt"><span>Cible :</span><label>% rés.<input type="number" inputmode="numeric" min="-100" max="100" data-tgt="res" value="${tg.res}"></label>
      <label>rés. fixe<input type="number" inputmode="numeric" min="-500" max="500" data-tgt="fix" value="${tg.fix}"></label></div>`;
  let head;
  if (R.model === 'generique') head = `<p class="hint">Modèle générique : 11 dégâts de base par PA, sans tenir compte des sorts. Il sert à comparer ; l'optimiseur l'utilise tant qu'il est choisi.</p>`;
  else if (!rot) head = `<p class="hint">Aucun sort de dégâts de cette classe dans ${esc(R.elements.join('/') || 'Terre')} au niveau ${R.level} : le score utilise le modèle générique.</p>`;
  else {
    const seq = [...(rot.weapon && usedIds[rot.weapon.id] ? [rot.weapon] : []), ...main.filter(sp => usedIds[sp.id])]
      .map(sp => `${esc(sp.n)}${sp.weapon ? ' (arme)' : ''} ×${(usedIds[sp.id] / rot.H).toLocaleString('fr-FR', { maximumFractionDigits: 2 })}`).join(', ');
    head = `<p class="rot">Meilleure suite pour ${t.pa} PA : <b>${fmt(rot.dpt)}</b> dégâts par tour${(tg.res || tg.fix) ? ' contre cette cible' : R.mode === 'pvp' ? ` (sorts contre ${C.M.PVP_RES} % de rés., poussée comprise)` : ' (poussée comprise)'}<br><span class="meta">${seq} (moyenne sur ${rot.H} tours, relances comprises, une variante par paire)<br>Dans le score, avec le bonus de PM et la poussée : ${fmt(ev.sc.dmg)} par tour.</span></p>`;
  }
  box.innerHTML = `<h3>Sorts et dégâts</h3>${model}${tgt}${head}
    <p class="meta" style="margin:0 0 8px">Poussée : ${fmt(push)} par case bloquée (avant résistance à la poussée).</p>
    <div class="spl">${weapon}${main.map(sp => spellRow(sp, t, tg, usedIds[sp.id], rot ? rot.H : C.H, R)).join('') || ''}</div>
    ${other.length ? `<details><summary>Autres éléments (${other.length} sorts, hors score)</summary><div class="spl">${other.map(sp => spellRow(sp, t, tg, 0, C.H, R)).join('')}</div></details>` : ''}
    ${locked.length ? `<details><summary>Pas encore débloqués au niveau ${R.level} (${locked.length} sorts)</summary><div class="lock">${locked.map(sp => `<div>${spIcon(sp, 28)}<span>${esc(sp.n)}</span><b>niveau ${sp.l}</b></div>`).join('')}</div></details>` : ''}`;
}
const sheetOpen = () => $('sheet').classList.contains('open');
function openSheet(key) {
  picking = key; $('q').value = '';
  $('sheet').classList.add('open'); $('sheet').setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  render(); $('plist').scrollTop = 0;
}
function closeSheet() {
  $('sheet').classList.remove('open'); $('sheet').setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
  render();
}

function fxHtml(it) {
  return it.fx.filter(e => e[2] || e[1]).map(e => {
    const v = e[1] === e[2] ? e[2] : `${e[1]} à ${e[2]}`;
    return `<span class="${e[2] < 0 ? 'neg' : ''}">${si(e[0])}${v} ${LABEL[e[0]] || e[0]}</span>`;
  }).join('');
}
// ---------- fiche objet (survol sur PC, dans le sélecteur sur téléphone) ----------
const EL_NAME = { N: 'Neutre', T: 'Terre', F: 'Feu', E: 'Eau', A: 'Air' };
let LAST_EV = null;
// ce que le combat change : retraits de l'adversaire, tacle, effets des Dofus comptés
function fightHtml(ev) {
  const R = S.req, F = ev.sc.fight, O = R.opp || {};
  if (!F) return '';
  const out = [];
  if (R.mode === 'pvp') {
    const who = +O.cls ? `un ${CLS[O.cls]}` : 'un adversaire quelconque';
    out.push(`Contre ${who} : tu perds en moyenne <b>${fmt1(F.lostPA)} PA</b> et <b>${fmt1(F.lostPM)} PM</b> par tour (ton esquive PA ${fmt(C.gameStat(ev.t, 'esqPA') + F.esqPA)}, PM ${fmt(C.gameStat(ev.t, 'esqPM') + F.esqPM)}, contre son retrait ${fmt(O.ret ?? 100)}). PA en combat ≈ <b>${fmt1(ev.sc.paEff)}</b>, PM ≈ <b>${fmt1(ev.sc.pmEff)}</b>.`);
    if (F.leave > 0.001) out.push(`Tacle : quand tu dois t'éloigner de lui, ta fuite (${fmt(C.gameStat(ev.t, 'fui') + F.fui)}) contre son tacle (${fmt(O.tac ?? 50)}) te coûte environ ${Math.round(F.leave * 100)} % de tes PA et PM sur l'ensemble du combat.`);
  }
  const fx = ev.its.filter(it => C.FXTXT[it.id]).map(it => C.FXTXT[it.id]);
  if (fx.length) out.push('Effets des Dofus comptés : ' + fx.map(esc).join(' ; ') + '.');
  return out.map(x => `<p style="margin:4px 0">${x}</p>`).join('');
}
const fmt1 = x => (Math.round(x * 10) / 10).toLocaleString('fr-FR');
function itemCard(it, ev, bare = false, edit = false) {
  const R = S.req, t = ev.t, worn = Object.values(S.eq).includes(it.id);
  const ov = (R.ov && R.ov[it.id]) || {}, lines = C.itemLines(it, R);
  const rollName = R.roll === 'avg' ? 'jet moyen' : R.roll === 'good' ? 'bon jet (80 %)' : 'jet parfait';
  const fx = edit ? fmEditor(it, ov, lines) : lines.filter(([, v], i) => v || it.fx[i]?.[1] || it.fx[i]?.[2]).map(([k, v]) => {
    const e = it.fx.find(x => x[0] === k), span = e && e[1] !== e[2], mine = k in ov;
    return `<li class="${v < 0 ? 'neg' : ''} ${mine ? 'mine' : ''}">${si(k)}<span>${fmt(v)} ${esc(LABEL[k] || k)}</span>${!e ? '<em>forgemagie</em>' : mine ? `<em>ton jet (${fmt(e[1])} à ${fmt(e[2])})</em>` : span ? `<em title="Le calcul prend le ${rollName}">${fmt(e[1])} à ${fmt(e[2])}</em>` : ''}</li>`;
  }).join('');
  const other = (it.other || []).map(x => `<li class="oth">${esc(x)}</li>`).join('')
    + (C.FXTXT[it.id] ? `<li class="oth"><b>Compté par le site :</b> ${esc(C.FXTXT[it.id])}</li>` : '')
    + exoOf(it, ev).map(k => `<li class="exo">${si(k)}<span>1 ${esc(LABEL[k] || k)}</span><em>exo (forgemagie)</em></li>`).join('');
  let weapon = '';
  if (it.w) {
    const w = it.w;
    weapon = `<div class="cw">${w.pa} PA · portée ${w.po?.[0] ?? 1} à ${w.po?.[1] ?? 1} · ${w.nb || 1} fois par tour${w.cc ? ` · critique ${w.cc} %${w.cb ? ` (+${w.cb} dégâts)` : ''}` : ''}</div>`;
  }
  const cond = it.cond ? `<div class="cc ${C.condOk(it.cond, t) ? 'ok' : 'ko'}">Condition : ${esc(C.condText(it.cond).replace(/^\((.*)\)$/, '$1'))} ${C.condOk(it.cond, t) ? '✓' : '✗ non remplie'}</div>` : '';
  const lvl = it.lvl > R.level ? `<div class="cc ko">Niveau ${it.lvl} : trop haut pour un personnage niveau ${R.level}</div>` : '';
  let set = '';
  const st = it.set != null && DB.sets[it.set];
  if (st) {
    const n = t._sets?.[it.set] || 0, tiers = Object.keys(st.b).map(Number).sort((a, b) => a - b);
    set = `<div class="cs"><b>${esc(st.n)}</b> <span class="meta">${worn ? `${n} objet${n > 1 ? 's' : ''} porté${n > 1 ? 's' : ''} sur ${st.items.length}` : `${st.items.length} objets`}</span>
      <div class="ci">${st.items.map(id => BY[id]).filter(Boolean).map(x => `<span class="${Object.values(S.eq).includes(x.id) ? 'on' : ''}" title="${esc(x.n)}">${icon(x, 26)}</span>`).join('')}</div>
      ${tiers.map(k => `<div class="tier ${worn && k === n ? 'on' : ''}"><span>${k} objets</span> ${st.b[k].map(([s, v]) => `${fmt(v)} ${esc(LABEL[s] || s)}`).join(', ')}</div>`).join('')}</div>`;
  }
  const head = bare ? '' : `<div class="ch">${icon(it, 52)}<div><b>${esc(it.n)}</b><span class="meta">${esc(it.t)} · niveau ${it.lvl}${it.rare ? ' · Dofus rare' : ''}</span></div></div>`;
  return `<div class="card">${head}${weapon}<ul class="cfx">${fx}${other}</ul>${cond}${lvl}${set}</div>`;
}
// poids des runes par point (règle du jeu : une ligne ne dépasse pas un poids total de 101, sauf si son jet
// maximum d'origine pèse déjà plus). Stats sans rune (% dommages sorts/mêlée/distance/armes, % rés. mêlée/distance) :
// pas de forgemagie possible. PA, PM, PO : voir les exos.
const FM_W = { vit: 0.25, for: 1, int: 1, cha: 1, agi: 1, sag: 3, pui: 2, puiPi: 2, do: 20, doT: 5, doF: 5, doE: 5, doA: 5, doN: 5, doCri: 5, doPou: 5, doPi: 5,
  cri: 10, rT: 6, rF: 6, rE: 6, rA: 6, rN: 6, fT: 2, fF: 2, fE: 2, fA: 2, fN: 2, rPou: 2, rCri: 2, ini: 0.1, pp: 3, tac: 4, fui: 4,
  esqPA: 7, esqPM: 7, retPA: 7, retPM: 7, soin: 10, invo: 30, pod: 0.25, renv: 10 };
const FM_STATS = Object.keys(FM_W);
// jet le plus haut possible d'une ligne : max(jet maximum d'origine, 101 / poids) ; null si la stat n'a pas de rune
function fmCap(it, k) {
  const e = it.fx.find(x => x[0] === k), w = FM_W[k];
  if (!w) return e ? e[2] : null;
  return Math.max(e ? e[2] : 0, Math.floor(101 / w + 1e-9));
}
function fmEditor(it, ov, lines) {
  const rows = lines.filter(([k]) => !C.EXO.includes(k)).map(([k, v]) => {
    const e = it.fx.find(x => x[0] === k);
    const note = !e ? '<button class="fmx" data-ovdel="' + k + '" aria-label="Retirer cette ligne">✕</button>'
      : `<em>${e[1] === e[2] ? 'fixe' : `${fmt(e[1])} à ${fmt(e[2])}`}${k in ov ? ' · <button class="fmr" data-ovdel="' + k + '">jet par défaut</button>' : ''}</em>`;
    const cap = fmCap(it, k);
    return `<li class="fme ${k in ov ? 'mine' : ''}">${si(k)}<input type="number" inputmode="numeric" data-ovk="${k}" value="${v}"${cap != null ? ` max="${cap}" title="Au plus ${cap} (règle de la forgemagie)"` : ''} aria-label="${esc(LABEL[k] || k)}"><span>${esc(LABEL[k] || k)}${!e ? ' <b class="fmt">FM</b>' : ''}${cap != null && e && cap > e[2] ? ` <small class="meta">(max ${cap})</small>` : ''}</span>${note}</li>`;
  }).join('') + lines.filter(([k]) => C.EXO.includes(k)).map(([k, v]) => `<li>${si(k)}<span>${fmt(v)} ${esc(LABEL[k])}</span><em>fixe</em></li>`).join('');
  const xo = C.EXO.filter(k => C.canExo(it, k));
  const exoRow = xo.length ? `<li class="fma"><span style="flex:1 1 100%;font-size:12.5px;color:var(--mute)">Exo déjà sur ton exemplaire (acheté exo, par exemple) :</span>
    <select data-ovx="1" aria-label="Exo de ton exemplaire"><option value="">Aucun</option>${xo.map(k => `<option value="${k}" ${ov.x === k ? 'selected' : ''}>Exo ${k.toUpperCase()}</option>`).join('')}</select></li>` : '';
  const have = new Set(lines.map(l => l[0]));
  const opts = FM_STATS.filter(k => !have.has(k) && LABEL[k]).map(k => `<option value="${k}">${esc(LABEL[k])} (max ${fmCap(it, k)})</option>`).join('');
  return rows + exoRow + `<li class="fma"><select id="ovaddk" aria-label="Stat à ajouter">${opts}</select><input id="ovaddv" type="number" inputmode="numeric" placeholder="valeur" aria-label="Valeur à ajouter"><button data-ovadd="1">Ajouter</button></li>
    <li class="fmh">Tape le jet exact de ton objet, ou ajoute une ligne de forgemagie (ex. 350 Vitalité). Le site recalcule tout, et l'optimiseur prend ton exemplaire en compte.${Object.keys(ov).length ? ' <button class="fmr" data-ovreset="1">Tout remettre par défaut</button>' : ''}</li>`;
}
function setOv(id, k, v) {
  const R = S.req; R.ov = R.ov || {};
  const o = R.ov[id] = R.ov[id] || {};
  const it = BY[id], e = it && it.fx.find(x => x[0] === k);
  if (v !== null && k !== 'x') { // jamais au-delà de ce que permet la forgemagie
    const cap = fmCap(it, k);
    if (cap == null) v = null; else v = Math.min(v, cap);
    if (v !== null && e) v = Math.max(v, Math.min(e[1], 0));
    if (v !== null && !e && v <= 0) v = null;
  }
  if (v === null) delete o[k]; else o[k] = v;
  if (e && v !== null && v === C.itemVal(e, R.roll)) delete o[k]; // jet identique au jet par défaut : rien à retenir
  if (!Object.keys(o).length) delete R.ov[id];
}
function showTip(el) {
  const it = BY[+el.dataset.tip], tip = $('tip');
  if (!it || !LAST_EV) return;
  tip.innerHTML = itemCard(it, LAST_EV);
  tip.hidden = false;
  const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  let x = r.right + 10, y = r.top;
  if (x + w > innerWidth - 8) x = r.left - w - 10;
  if (x < 8) x = Math.max(8, Math.min(innerWidth - w - 8, r.left));
  y = Math.max(8, Math.min(innerHeight - h - 8, y));
  tip.style.left = x + 'px'; tip.style.top = y + 'px';
}
function hideTip() { const t = $('tip'); if (t) t.hidden = true; }
if (matchMedia('(hover:hover) and (pointer:fine)').matches) {
  document.addEventListener('mouseover', e => {
    const el = e.target.closest?.('[data-tip]');
    if (el) showTip(el); else hideTip();
  });
  addEventListener('scroll', hideTip, true);
}
function candidates(key) {
  const type = SLOT[key][1], R = S.req, ex = new Set(R.excluded);
  return DB.items.filter(i => i.slot === type && i.lvl <= R.level && !i.bl && !ex.has(i.id) && (R.rare || !i.rare) && C.usable(i));
}
function renderPicker(base) {
  $('pslot').textContent = SLOT[picking][2];
  const ci = BY[S.eq[picking]];
  $('cur').innerHTML = ci ? `<div class="curh">${icon(ci, 44)}<span style="flex:1"><b>${esc(ci.n)}</b><br><span style="color:var(--mute);font-size:12px">Équipé · niv. ${ci.lvl}</span></span><button data-unequip="1">Retirer</button></div>
    <details class="curd" open><summary>Ton exemplaire : jets et forgemagie</summary>${itemCard(ci, base, true, true)}</details>`
    : `<span style="color:var(--mute)">Emplacement vide. Les objets sont classés selon ce qu'ils apportent à ta demande.</span>`;
  const q = norm($('q').value.trim());
  let list = candidates(picking);
  $('pkind').hidden = picking !== 'pet';
  if (picking === 'pet') {
    const n = { all: list.length, pet: list.filter(i => !MOUNTS.has(i.t)).length, mount: list.filter(i => MOUNTS.has(i.t)).length };
    $('pkind').innerHTML = [['all', 'Tous'], ['pet', 'Familiers'], ['mount', 'Montures']].map(([k, l]) => `<button class="chip" data-pkind="${k}" aria-pressed="${petKind === k}">${l} (${n[k]})</button>`).join('');
    if (petKind !== 'all') list = list.filter(i => MOUNTS.has(i.t) === (petKind === 'mount'));
  }
  if (q) list = list.filter(i => norm(i.n).includes(q) || norm(i.t).includes(q));
  const cur = S.eq[picking], key = $('sort').value;
  const rows = list.map(it => {
    const ev = evaluate({ ...S.eq, [picking]: it.id }, base.cap !== undefined ? { ...S.req, _cap: base.cap, _capFixed: true } : S.req);
    return { it, ev, d: { score: ev.obj - base.obj, dmg: ev.sc.dmg - base.sc.dmg, ehp: ev.sc.ehp - base.sc.ehp, lvl: it.lvl }, ok: ev.errs.length <= base.errs.length };
  });
  rows.sort((a, b) => key === 'lvl' ? b.d.lvl - a.d.lvl : (b.ok - a.ok) || (b.d[key] - a.d[key]));
  $('plist').innerHTML = rows.slice(0, q ? 150 : 60).map(({ it, ev, d, ok }) => {
    const main = key === 'dmg' ? d.dmg : key === 'ehp' ? d.ehp : d.score;
    const txt = key === 'dmg' || key === 'ehp' ? (main >= 0 ? '+' : '') + fmt(main) : (d.score >= 0 ? '+' : '') + d.score.toFixed(3);
    const set = it.set != null && DB.sets[it.set] ? ` · ${esc(DB.sets[it.set].n)}` : '';
    return `<div class="it ${it.id === cur ? 'cur' : ''}">
      <button class="eqb" data-id="${it.id}" data-tip="${it.id}" aria-label="Équiper ${esc(it.n)}">${icon(it, 48)}
        <span><span class="nm">${esc(it.n)}</span><br><span class="meta">${esc(it.t)} · niv. ${it.lvl}${set}</span></span>
        <span class="dl ${d.score > 0.0005 ? 'up' : d.score < -0.0005 ? 'down' : ''}">${txt}<br><span class="meta">${fmt(ev.sc.dmg)} dmg · ${fmt(ev.sc.ehp)} PV</span></span></button>
      <div class="fx">${fxHtml(it)}</div>
      ${!ok ? `<span class="warn">Crée une erreur : ${esc(ev.errs[ev.errs.length - 1] || '')}</span>` : ''}
      <div class="tools"><button data-ex="${it.id}">Exclure</button></div></div>`;
  }).join('') || '<p style="color:var(--mute)">Aucun objet ne correspond.</p>';
}

// ---------- optimisation ----------
async function runOpt(fromCurrent) {
  if (busy) return; busy = true;
  for (const b of ['opt', 'improve', 'ask']) $(b).disabled = true;
  push();
  const R = S.req;
  const t0 = Date.now();
  try {
    const res = await C.optimize(DB, R, {
      BY, tick, refs: refs(), kicks: fromCurrent ? 2 : 4,
      starts: [S.eq], // les stuffs précalculés n'aident plus l'optimiseur et le ralentissent
      progress: m => { setProg(`Optimisation : ${m}…`); setStatus(`Optimisation : ${m}…`); },
    });
    refsBySig[sig(R)] = res.refs;
    S.eq = res.eq;
    if (!fromCurrent) S.name = reqLabel(R);
    const ev = evaluate(S.eq);
    const msg = `${ev.errs.length ? 'Attention : contraintes non remplies.' : 'Stuff trouvé.'} Score ${ev.obj.toFixed(3)} en ${((Date.now() - t0) / 1000).toFixed(1)} s. Pour l'optimum garanti, demande le calcul exact.`;
    setProg(msg); setStatus(msg);
  } catch (e) { setProg("L'optimisation a échoué : " + e.message); }
  busy = false;
  for (const b of ['opt', 'improve', 'ask']) $(b).disabled = false;
  renderReq(); render(); setTab('stuff');
}

// seulement les Dofus et trophées, pour l'adversaire choisi (le reste du stuff ne bouge pas)
async function adaptDofus() {
  if (busy) return; busy = true;
  for (const b of ['opt', 'improve', 'ask', 'adapt']) $(b).disabled = true;
  push();
  const before = evaluate(S.eq);
  try {
    setStatus('Adaptation des Dofus et trophées…');
    const res = await C.adaptSlots(DB, S.req, S.eq, ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'], refs(), { BY, tick });
    const old = new Set(['d1', 'd2', 'd3', 'd4', 'd5', 'd6'].map(k => S.eq[k]).filter(Boolean));
    const nw = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'].map(k => res.eq[k]).filter(Boolean);
    S.eq = res.eq;
    const added = nw.filter(id => !old.has(id)).map(id => BY[id].n), removed = [...old].filter(id => !nw.includes(id)).map(id => BY[id].n);
    const ev = evaluate(S.eq), O = S.req.opp || {};
    setStatus(added.length ? `Contre ${+O.cls ? 'un ' + CLS[O.cls] : 'cet adversaire'} : ${added.join(', ')} à la place de ${removed.join(', ') || 'rien'} (score ${before.obj.toFixed(3)} → ${ev.obj.toFixed(3)}).` : 'Tes Dofus et trophées sont déjà les meilleurs contre cet adversaire.');
  } catch (e) { setStatus("L'adaptation a échoué : " + e.message); }
  busy = false;
  for (const b of ['opt', 'improve', 'ask', 'adapt']) $(b).disabled = false;
  render();
}

// ---------- conseils : quel élément, quel niveau ----------
let ADV = null;
const pct = (a, b) => (b ? (a / b - 1) * 100 : 0);
const sgn = x => (x >= 0 ? '+' : '−') + Math.abs(x).toLocaleString('fr-FR', { maximumFractionDigits: 0 }) + ' %';
async function runAdvice() {
  if (busy) return; busy = true;
  const R = { ...S.req }, t0 = Date.now();
  $('advise').disabled = true;
  const say = m => { $('advice').innerHTML = `<p class="hint">Conseils : ${esc(m)}…</p>`; };
  try {
    const { rows, refs } = await C.compareElements(DB, R, { BY, tick, progress: say });
    const best = rows.reduce((a, b) => (b.bal > a.bal ? b : a));
    const lv = await C.compareLevels(DB, { ...R, elements: [best.el] }, refs, { BY, tick, progress: say, starts: [best.bEq] });
    ADV = { R, rows, lv, best, secs: (Date.now() - t0) / 1000 };
  } catch (e) { ADV = null; $('advice').innerHTML = `<p class="hint">Les conseils ont échoué : ${esc(e.message)}</p>`; }
  busy = false; $('advise').disabled = false;
  renderAdvice();
}
function renderAdvice() {
  if (!ADV) return;
  const { R, rows, lv, best } = ADV, cname = CLS[R.cls] || 'Classe';
  const byD = [...rows].sort((a, b) => b.dmg - a.dmg), byS = [...rows].sort((a, b) => b.bEhp - a.bEhp);
  const lines = [
    `<b>Pour taper fort</b> : ${byD[0].el} (${fmt(byD[0].dmg)} dégâts par tour, ${sgn(pct(byD[0].dmg, byD[1].dmg))} par rapport à ${byD[1].el}).`,
    `<b>Meilleur compromis dégâts et survie</b> : ${best.el} (${fmt(best.bDmg)} dégâts, ${fmt(best.bEhp)} PV effectifs, ${fmt(best.bRes)} % de résistances).`,
    `<b>Pour plus de survie</b> : ${byS[0].el} (stuff équilibré à ${fmt(byS[0].bEhp)} PV effectifs, ${fmt(byS[0].bRes)} % de résistances).`,
  ];
  const ups = []; let bestObj = lv[0].obj; // seulement les niveaux qui font mieux que tous les niveaux plus bas
  for (const l of lv.slice(1)) if (pct(l.obj, lv[0].obj) >= 2 && l.obj > bestObj * 1.005) { ups.push(l); bestObj = l.obj; }
  const lvTxt = ups.length ? ups.map(l => `<li>Au niveau <b>${l.need}</b> : score équilibré ${sgn(pct(l.obj, lv[0].obj))} (${fmt(l.dmg)} dégâts, ${fmt(l.ehp)} PV effectifs) grâce à ${esc(l.items.slice(0, 6).join(', ') || 'plus de points')}${l.items.length > 6 ? '…' : ''}. <button data-advlv="${l.need}">Passer au niveau ${l.need}</button></li>`).join('')
    : `<li>Monter de quelques niveaux (jusqu'au niveau ${lv.top || lv[lv.length - 1].need}, chaque niveau vérifié) ne change presque rien : le niveau ${R.level} est un bon choix.</li>`;
  $('advice').innerHTML = `<div class="rec">${cname} niveau ${R.level}, ${R.mode === 'pvp' ? 'PvP' : 'PvM'} :<br>${lines.join('<br>')}</div>
    <table><tr><th>Élément</th><th>Dégâts max</th><th>Équilibré : dégâts</th><th>PV eff.</th><th>Rés.</th><th></th></tr>
    ${rows.map(r => `<tr><td>${r.el}</td><td>${fmt(r.dmg)}</td><td>${fmt(r.bDmg)}</td><td>${fmt(r.bEhp)}</td><td>${fmt(r.bRes)} %</td><td><button data-advel="${r.el}">Prendre</button></td></tr>`).join('')}</table>
    <b>Niveau</b> (élément ${best.el}) :<ul style="margin:4px 0 0;padding-left:18px">${lvTxt}</ul>
    <p class="hint">Recherche rapide (${fmt(ADV.secs)} s) ; « Prendre » charge le stuff trouvé, puis « Améliorer ce stuff » l'affine selon ton objectif.</p>`;
}

// ---------- demandes à Claude ----------
async function initShared() {
  try {
    const db = window.claude?.use ? await Promise.race([window.claude.use('db'), new Promise(r => setTimeout(() => r(null), 15000))]) : null;
    if (!db) throw new Error('pas de base partagée');
    shared = db;
    db.collection('demandes').onSnapshot(s => { demandes = s.docs.map(d => ({ key: d.id, ...d.data() })).sort((a, b) => b.at - a.at); renderReqs(); }, () => { });
    db.collection('solutions').onSnapshot(s => { solutions = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); renderReqs(); }, () => { });
    const user = await window.claude.use('user');
    const id = user && await user.id();
    if (id) store = db.collection('data/users/' + id);
  } catch (e) { }
  $('h-asked').closest('section').hidden = !shared;
  $('savenote').textContent = store ? 'Tes stuffs sont enregistrés sur ton compte et ne sont visibles que par toi.' : 'Enregistrement dans ce navigateur uniquement. Utilise « Copier le code » pour garder un stuff ailleurs. La première colonne est le stuff ouvert dans l\'onglet Stuff.';
  loadSaved(); renderReqs();
}
async function askLocal() {
  if (busy) return; busy = true;
  for (const b of ['opt', 'improve', 'ask']) $(b).disabled = true;
  const R = JSON.parse(JSON.stringify(S.req)), t0 = Date.now();
  const timer = setInterval(() => setProg(`Calcul exact en cours… ${Math.round((Date.now() - t0) / 1000)} s (souvent 20 à 60 s)`), 1000);
  try {
    const res = await (await fetch('api/solve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(R) })).json();
    if (res.error) throw new Error(res.error);
    if (!res.items) { setProg(res.message || 'Aucun stuff ne respecte ces contraintes.'); }
    else {
      push(); refsBySig[sig(R)] = res.refs; S.eq = toEq(res.items); S.name = reqLabel(R) + ' (exact)';
      setProg(`Calcul exact terminé en ${res.secs} s : ${res.status === 'optimal' ? 'optimum prouvé' : 'meilleure solution trouvée dans le temps imparti'}, score ${res.obj.toFixed(3)}.`);
    }
  } catch (e) { setProg('Le calcul exact a échoué : ' + e.message); }
  clearInterval(timer); busy = false;
  for (const b of ['opt', 'improve', 'ask']) $(b).disabled = false;
  renderReq(); render(); setTab('stuff');
}
async function ask() {
  if (local) return askLocal();
  const R = JSON.parse(JSON.stringify(S.req));
  const key = 'd' + Date.now();
  if (!shared) {
    const code = JSON.stringify({ demande: R });
    $('code').value = code; $('code').closest('details').open = true;
    setProg("L'envoi direct n'est pas disponible ici : copie le code de la zone « Importer » et colle-le dans la conversation avec Claude.");
    return;
  }
  try {
    await shared.collection('demandes').doc(key).set({ req: R, label: reqLabel(R), at: Date.now(), status: 'en attente' });
    setProg('Demande envoyée. Écris à Claude « optimise mes demandes » dans la conversation.');
  } catch (e) { setProg("L'envoi a échoué. Réessaie dans un instant."); }
}
function renderReqs() {
  if (!shared) { $('reqs').innerHTML = '<p style="color:var(--mute);margin:0">Envoi direct indisponible pour le moment.</p>'; return; }
  $('reqs').innerHTML = demandes.length ? demandes.map(d => {
    const s = solutions[d.key];
    const ok = s && s.items && s.items.length;
    return `<div class="rq"><img src="img/classes/${+d.req.cls}.png" alt=""><span class="what"><b>${esc(d.label)}</b><br><span style="font-size:13px;color:var(--mute)">${new Date(d.at).toLocaleString('fr-FR')}</span></span>
      <span class="st ${ok ? 'ok' : ''}">${ok ? `Calculé · score ${(+s.obj).toFixed(3)}` : s ? esc(s.message || s.status || 'Erreur') : 'En attente'}</span>
      ${ok ? `<button data-sol="${esc(d.key)}">Charger le résultat</button>` : ''}<button data-delreq="${esc(d.key)}">Supprimer</button></div>`;
  }).join('') : '<p style="color:var(--mute);margin:0">Aucune demande pour le moment.</p>';
}

// ---------- sauvegarde, comparaison ----------
async function loadSaved() {
  try {
    if (store) { const snap = await store.get(); saved = snap.docs.map(d => ({ key: d.id, ...d.data() })); }
    else saved = JSON.parse(localStorage.getItem('forge-stuffs') || '[]');
  } catch (e) { saved = saved || []; }
  render();
}
async function saveBuild() {
  const rec = { name: S.name || 'Stuff', req: JSON.parse(JSON.stringify(S.req)), eq: { ...S.eq }, at: Date.now() };
  const key = 's' + Date.now();
  try {
    if (store) await store.doc(key).set(rec);
    else { const l = JSON.parse(localStorage.getItem('forge-stuffs') || '[]'); l.push({ key, ...rec }); localStorage.setItem('forge-stuffs', JSON.stringify(l)); }
    setStatus(`« ${S.name} » enregistré.`);
  } catch (e) { setStatus("L'enregistrement a échoué. Copie le code du stuff pour ne pas le perdre."); }
  loadSaved();
}
async function delBuild(key) {
  try { if (store) await store.doc(key).delete(); else localStorage.setItem('forge-stuffs', JSON.stringify(saved.filter(s => s.key !== key))); } catch (e) { }
  loadSaved();
}
function renderCompare(cur) {
  const cols = [{ name: 'Stuff ouvert', sub: S.name, ev: cur, R: S.req }, ...saved.map(s => ({ name: s.name, ev: evaluate(s.eq, s.req || S.req), R: s.req || S.req, key: s.key }))];
  const rows = [['Classe', c => CLS[c.R.cls] || '', null], ['Niveau', c => c.ev.t._level, null], ['PA', c => c.ev.t.pa, 1], ['PM', c => c.ev.t.pm, 1], ['PO', c => c.ev.t.po, 1],
    ['PV', c => c.ev.t._hp, 1], ['Puissance', c => c.ev.t.pui, 1], ['Dommages', c => c.ev.t.do, 1], ['Do pou', c => c.ev.t.doPou, 1], ['% Critique', c => c.ev.t.cri, 1],
    ['Sagesse', c => c.ev.t.sag, 1], ['Rés. % moy.', c => +c.ev.sc.res.toFixed(1), 1], ['Dégâts / tour', c => Math.round(c.ev.sc.dmg), 1], ['PV effectifs', c => Math.round(c.ev.sc.ehp), 1], ['Erreurs', c => c.ev.errs.length, -1]];
  const head = `<thead><tr><th>Stat</th>${cols.map(c => `<th>${esc(c.name)}${c.sub ? `<br><small style="font-weight:400;color:var(--mute)">${esc(c.sub)}</small>` : ''}${c.key ? `<br><button data-load="${esc(c.key)}" style="min-height:34px;padding:2px 8px;font-size:13px">Charger</button> <button data-del="${esc(c.key)}" style="min-height:34px;padding:2px 8px;font-size:13px">Suppr.</button>` : ''}</th>`).join('')}</tr></thead>`;
  const body = rows.map(([n, f, dir]) => {
    const vals = cols.map(f), nums = vals.filter(v => typeof v === 'number');
    const best = dir == null || cols.length < 2 ? null : dir > 0 ? Math.max(...nums) : Math.min(...nums);
    return `<tr><td>${n}</td>${vals.map(v => `<td class="${v === best ? 'best' : ''}">${typeof v === 'number' ? v.toLocaleString('fr-FR') : esc(v)}</td>`).join('')}</tr>`;
  }).join('');
  $('cmp').innerHTML = head + '<tbody>' + body + '</tbody>';
}

// ---------- stuffs précalculés ----------
function toEq(ids) {
  const eq = {}, free = { ring: ['ring1', 'ring2'], dofus: ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'] };
  for (const id of ids) { const it = BY[id]; if (!it) continue; const k = free[it.slot] ? free[it.slot].shift() : it.slot; if (k) eq[k] = id; }
  return eq;
}
function renderPresets() {
  $('pelems').innerHTML = ELS.map(([e, ic]) => `<button class="chip" data-pel="${e}" aria-pressed="${e === S.pel}"><img src="img/stats/${ic}.png" alt="">${e}</button>`).join('');
  $('pprof').value = S.pprof; $('pmode').value = S.pmode;
  const L = PRESETS.filter(p => p.element === S.pel && p.profile === S.pprof && p.mode === S.pmode).sort((a, b) => b.bal - a.bal);
  $('presets').innerHTML = L.map(p => `<button class="pre" data-pre="${PRESETS.indexOf(p)}">
      <span class="tag ${p.recommended ? 'rec' : ''}">${p.recommended ? 'Recommandé' : `${p.a} PA / ${p.b} PM minimum`}</span>
      <h3>${esc(p.element)} ${p.profile === 'dopou' ? '· do pou' : '· hybride'} — ${p.pa}/${p.pm}/${p.po}</h3>
      <div class="icons">${p.items.map(id => icon(BY[id], 30)).join('')}</div>
      <div class="nums"><span>Score <b>${p.bal.toFixed(3)}</b></span><span>${fmt(p.dmg)} dmg</span><span>${fmt(p.ehp)} PV eff.</span><span>do pou ${p.doPou}</span></div></button>`).join('') || '<p style="color:var(--mute)">Pas de résultat pour ce filtre.</p>';
}

// ---------- événements ----------
function bind() {
  document.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || busy && !b.dataset.slot && !b.dataset.tab) return;
    const R = S.req, d = b.dataset;
    if (d.ovdel || d.ovadd || d.ovreset) {
      const id = S.eq[picking];
      if (id) {
        if (d.ovdel) setOv(id, d.ovdel, null);
        else if (d.ovreset) delete S.req.ov[id];
        else { const k = $('ovaddk').value, v = Math.trunc(+$('ovaddv').value || 0); if (k && v) setOv(id, k, v); }
        render(); setStatus('Exemplaire mis à jour : les totaux en tiennent compte.');
      }
      return;
    }
    if (d.fm) {
      R.roll = d.fm === 'std' ? 'max' : 'good'; R.exos = d.fm === 'off' ? 'none' : 'auto';
      renderReq(); render(); setStatus({ std: 'Forgemagie classique : jets parfaits et exos.', exo: 'Bons jets et exos PA, PM, PO.', off: 'Sans forgemagie : bons jets, aucun exo.' }[d.fm] + ' Relance une optimisation.');
      return;
    }
    if (d.tab) setTab(d.tab);
    else if (d.pkind) { petKind = d.pkind; render(); $('plist').scrollTop = 0; }
    else if (d.xo) { // passe en réglage manuel en partant des exos actuels, puis bascule celui-ci
      const cur = evaluate(S.eq).exo;
      if (R.exos !== 'main') for (const k of C.EXO) R[XO[k]] = cur[k] ? 1 : 0;
      R.exos = 'main'; R[XO[d.xo]] = R[XO[d.xo]] ? 0 : 1; renderReq(); render();
    }
    else if (d.exos) { R.exos = d.exos; renderReq(); render(); setStatus(d.exos === 'none' ? 'Exos retirés : relance une optimisation pour un stuff sans exo.' : d.exos === 'auto' ? 'Exos choisis par l\'optimiseur.' : 'Exos réglés à la main : touche +0/+1 à côté de PA, PM, Portée.'); }
    else if (d.pall != null) { R.parcho = Object.fromEntries(C.CARACS.map(k => [k, +d.pall])); render(); setStatus(`Parchemins à ${d.pall}.`); }
    else if (d.pmode) { if (d.pmode === 'man') R.base = C.pointsBase(repR(LAST_EV || evaluate(S.eq))); else { R.base = null; R.pts = d.pmode === 'best' ? 'best' : 'elem'; } render(); }
    else if (d.cls) { R.cls = +d.cls; renderReq(); render(); }
    else if (d.model) { R.model = d.model; render(); }
    else if (d.sex) { R.sex = d.sex; renderReq(); render(); }
    else if (d.mode) { R.mode = d.mode; renderReq(); render(); }
    else if (d.advel && ADV) { const r = ADV.rows.find(x => x.el === d.advel); push(); R.elements = [r.el]; S.eq = { ...(R.goal === 'dmg' ? r.dEq : r.bEq) }; S.name = reqLabel(R); renderReq(); render(); setTab('stuff'); setStatus(`Stuff ${r.el} chargé : touche « Améliorer ce stuff » pour l'affiner.`); }
    else if (d.advlv && ADV) { const l = ADV.lv.find(x => x.need === +d.advlv); push(); R.level = l.need; R.elements = [ADV.best.el]; S.eq = { ...l.eq }; S.name = reqLabel(R); renderReq(); render(); setTab('stuff'); setStatus(`Niveau ${l.need} : stuff chargé, touche « Améliorer ce stuff » pour l'affiner.`); }
    else if (d.mins) {
      if (d.mins === 'none') R.mins = {};
      else { // les stats PvP du stuff affiché deviennent des minimums (par ex. après avoir importé un stuff DofusBook)
        const ev = evaluate(S.eq); R.mins = {};
        for (const k of ['pv', 'ini', 'fui', 'esqPA', 'esqPM']) { const v = C.gameStat(ev.t, k); if (v > 0) R.mins[k] = v; }
      }
      renderReq(); render(); setStatus(d.mins === 'none' ? 'Minimums effacés.' : 'Vie, initiative, fuite et esquives de ce stuff fixées comme minimums : relance une optimisation pour trouver mieux avec au moins autant.');
    }
    else if (d.w) { R.w = +d.w; renderReq(); render(); setStatus('Priorité changée : relance une optimisation.'); }
    else if (d.oppel) { const O = R.opp; O.el = O.el || []; const i = O.el.indexOf(d.oppel); if (i >= 0) O.el.splice(i, 1); else O.el.push(d.oppel); renderReq(); render(); }
    else if (d.minres != null) { R.minres = +d.minres; renderReq(); render(); setStatus('Résistances minimales changées : relance une optimisation.'); }
    else if (d.el) { const i = R.elements.indexOf(d.el); if (i >= 0 && R.elements.length > 1) R.elements.splice(i, 1); else if (i < 0) R.elements.push(d.el); renderReq(); render(); }
    else if (d.push != null) {
      R.cells = +d.push;
      // hybride : par défaut environ 2 do pou par niveau (≈ 400 au niveau 200, comme les stuffs hybrides courants)
      if (R.cells === 4) R.minpou = autoPou(R.level);
      else if (R.cells === 8) R.minpou = R.minpou || 0;
      renderReq(); render();
    }
    else if (d.goal) { R.goal = d.goal; if (d.goal === 'pou' && !+R.cells) R.cells = 8; renderReq(); render(); } // do pou sans poussée : rien à optimiser
    else if (d.unex) { R.excluded = R.excluded.filter(x => x !== +d.unex); renderReq(); render(); }
    else if (d.slot) openSheet(d.slot);
    else if (d.stat) { openStat = openStat === d.stat ? null : d.stat; render(); }
    else if (d.unequip) { push(); delete S.eq[picking]; closeSheet(); setStatus('Objet retiré.'); }
    else if (d.id) { push(); S.eq[picking] = +d.id; closeSheet(); setStatus(`${BY[+d.id].n} équipé.`); }
    else if (d.ex) { const id = +d.ex; if (!R.excluded.includes(id)) R.excluded.push(id); for (const k in S.eq) if (S.eq[k] === id) delete S.eq[k]; renderReq(); render(); setStatus(`${BY[id].n} exclu de la demande.`); }
    else if (d.pel) { S.pel = d.pel; renderPresets(); snapState(); }
    else if (d.pre) {
      const p = PRESETS[+d.pre]; push();
      S.req = Object.assign(defReq(), { cls: 8, level: p.level, elements: [p.element], cells: p.profile === 'dopou' ? 8 : 4, minpa: p.a, minpm: p.b, excluded: S.req.excluded });
      S.eq = toEq(p.items); S.name = `Iop ${p.element} ${p.profile} ${p.pa}/${p.pm}`;
      renderReq(); render(); setStatus('Stuff précalculé chargé.'); setTab('stuff');
    }
    else if (d.sol) {
      const s = solutions[d.sol], q = demandes.find(x => x.key === d.sol); if (!s || !q) return;
      push(); S.req = Object.assign(defReq(), q.req); S.eq = toEq(s.items); S.name = q.label + ' (exact)';
      if (s.refs) refsBySig[sig(S.req)] = s.refs;
      renderReq(); render(); setStatus('Résultat exact chargé.'); setTab('stuff');
    }
    else if (d.delreq) { shared?.collection('demandes').doc(d.delreq).delete().catch(() => { }); }
    else if (d.load) { const s = saved.find(x => x.key === d.load); if (s) { push(); S.eq = { ...s.eq }; if (s.req) S.req = Object.assign(defReq(), s.req); S.name = s.name; renderReq(); render(); setTab('stuff'); } }
    else if (d.del) delBuild(d.del);
  });
  const setLevel = lv => { const R = S.req; if (+R.cells === 4 && R.minpou === autoPou(R.level)) R.minpou = autoPou(lv); R.level = lv; renderReq(); render(); };
  $('lvl').onchange = () => setLevel(Math.max(1, Math.min(200, +$('lvl').value || 150)));
  $('lvlr').oninput = () => { $('lvl').value = $('lvlr').value; };
  $('lvlr').onchange = () => setLevel(+$('lvlr').value);
  for (const k of ['minpa', 'minpm', 'minpo', 'minpou']) $(k).onchange = () => { S.req[k] = +$(k).value; render(); };
  $('w').onchange = () => { S.req.w = +$('w').value; render(); };
  $('oppcls').onchange = () => { S.req.opp = { ...S.req.opp, cls: +$('oppcls').value }; renderReq(); render(); setStatus('Adversaire changé : « Adapter les Dofus à l\'adversaire » ou relance une optimisation.'); };
  for (const [id, k] of [['oppret', 'ret'], ['opptac', 'tac']]) $(id).onchange = () => { S.req.opp = { ...S.req.opp, [k]: Math.max(0, +$(id).value || 0) }; render(); };
  $('adapt').onclick = adaptDofus;
  $('roll').onchange = () => { S.req.roll = $('roll').value; render(); };
  $('rare').onchange = () => { S.req.rare = $('rare').checked; render(); };
  $('mine').onchange = () => { S.req.mine = $('mine').checked; render(); setStatus(S.req.mine ? "L'optimiseur ne prendra que tes exemplaires, là où tu en as entré." : 'Tous les objets sont de nouveau possibles.'); };
  $('opt').onclick = () => runOpt(false);
  $('improve').onclick = () => runOpt(true);
  $('advise').onclick = runAdvice;
  $('ask').onclick = ask;
  $('sheetx').onclick = closeSheet; $('sheetdim').onclick = closeSheet;
  addEventListener('keydown', e => { if (e.key === 'Escape' && sheetOpen()) closeSheet(); });
  $('clear').onclick = () => { push(); S.eq = {}; render(); };
  $('undo').onclick = () => { if (!hist.length) return; S.eq = JSON.parse(hist.pop()); $('undo').disabled = !hist.length; render(); };
  $('save').onclick = saveBuild;
  $('copy').onclick = async () => { const c = JSON.stringify({ v: 2, n: S.name, req: S.req, eq: S.eq }); $('code').value = c; try { await navigator.clipboard.writeText(c); setStatus('Code copié.'); } catch (e) { setStatus('Copie refusée : le code est dans la zone « Importer ».'); $('code').closest('details').open = true; } };
  $('import').onclick = () => { try { const o = JSON.parse($('code').value); push(); if (o.req) S.req = Object.assign(defReq(), o.req); if (o.eq) S.eq = o.eq; if (o.n) S.name = o.n; renderReq(); render(); setStatus('Stuff importé.'); } catch (e) { setStatus("Ce code n'est pas valide."); } };
  document.addEventListener('change', e => { // colonnes Base et Parcho
    const el = e.target, R = S.req;
    if (el.dataset.parcho) { R.parcho = R.parcho || Object.fromEntries(C.CARACS.map(k => [k, C.parchoOf(R, k)])); R.parcho[el.dataset.parcho] = Math.max(0, Math.min(100, Math.floor(+el.value || 0))); render(); }
    else if (el.dataset.tgt) { R.tgt = { ...(R.tgt || { res: 0, fix: 0 }), [el.dataset.tgt]: Math.max(-500, Math.min(500, Math.round(+el.value || 0))) }; render(); }
    else if (el.dataset.min) { R.mins = { ...(R.mins || {}) }; const v = Math.max(0, Math.floor(+el.value || 0)); if (v) R.mins[el.dataset.min] = v; else delete R.mins[el.dataset.min]; renderReq(); render(); setStatus('Minimum changé : relance une optimisation.'); }
    else if (el.dataset.base) { R.base = R.base || C.pointsBase(LAST_EV ? repR(LAST_EV) : R); R.base[el.dataset.base] = Math.max(0, Math.floor(+el.value || 0)); render(); }
    else if (el.dataset.ovx && S.eq[picking]) { setOv(S.eq[picking], 'x', el.value || null); render(); setStatus(el.value ? `Exo ${el.value.toUpperCase()} noté sur ton exemplaire : il compte toujours, même en « Sans exo ».` : 'Exo retiré de ton exemplaire.'); }
    else if (el.dataset.ovk && S.eq[picking]) { setOv(S.eq[picking], el.dataset.ovk, Math.max(-9999, Math.min(9999, Math.trunc(+el.value || 0)))); render(); setStatus('Jet mis à jour : les totaux en tiennent compte.'); }
  });
  $('q').oninput = () => render();
  $('sort').onchange = () => render();
  $('bname').oninput = () => { S.name = $('bname').value; snapState(); };
  $('pprof').onchange = () => { S.pprof = $('pprof').value; renderPresets(); snapState(); };
  $('pmode').onchange = () => { S.pmode = $('pmode').value; renderPresets(); snapState(); };
}

async function fetchJSON(url, label) {
  const res = await fetch(url);
  const reader = res.body.getReader(); let got = 0; const parts = [];
  for (; ;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; setProg(`Chargement ${label}… ${(got / 1e6).toFixed(1)} Mo`); }
  return JSON.parse(new TextDecoder().decode(await new Blob(parts).arrayBuffer()));
}

// grand écran : la boîte des sorts va dans sa propre colonne ; sinon elle reste sous le score
const WIDE = matchMedia('(min-width:1280px)');
function placeSpells() {
  const box = $('spells'), col = $('spcol'), stats = document.querySelector('[data-panel=stats]');
  if (!box || !col) return;
  if (WIDE.matches) { if (box.parentNode !== col) col.prepend(box); }
  else if (box.parentNode !== stats) stats.children[0].after(box);
}
WIDE.addEventListener?.('change', placeSpells);
async function start(data) {
  if (!(data && data.S)) { try { const c = JSON.parse(localStorage.getItem('forge-current') || 'null'); if (c && c.S) data = c; } catch (e) { } }
  S = Object.assign(defaults(), data && data.S ? data.S : {});
  const oldReq = !(S.req && S.req.v);
  S.req = Object.assign(defReq(), S.req || {});
  if (!S.req.ov) S.req.ov = {}; // anciennes sauvegardes
  if (S.req.minpou == null) S.req.minpou = +S.req.cells === 4 ? autoPou(S.req.level) : 0;
  // demande ouverte avant le 27/12/2026 : anciens défauts (50/50, do pou 300) qui donnaient des stuffs très résistants mais peu offensifs
  if (oldReq) { if (S.req.w === 0.5) S.req.w = 0.6; if (+S.req.cells === 4 && S.req.minpou === 300) S.req.minpou = autoPou(S.req.level); S.req.v = 2; }
  if (!S.req.mins) S.req.mins = {};
  if (!S.req.exos) { S.req.exos = 'auto'; S.req.xpa = S.req.xpm = S.req.xpo = 0; } // anciennes sauvegardes
  if (!S.req.rollV) { S.req.roll = 'good'; S.req.rollV = 1; } // jets réalistes par défaut
  if (S.req.minres == null) S.req.minres = 20; // PvP : résistances minimales par défaut
  if (!S.req.rareV) { S.req.rare = true; S.req.rareV = 1; } // kamas illimités : tous les Dofus autorisés par défaut
  picking = (data && data.picking) || 'hat';
  try {
    DB = await fetchJSON('db.json', 'des objets');
    const P = await fetchJSON('presets.json', 'des stuffs calculés');
    PRESETS = P.presets;
    try {
      const sp = await fetchJSON('spells.json', 'des sorts');
      C.setSpells(sp);
      SPROWS = Math.floor(Math.max(0, ...Object.values(sp.classes).flat().map(x => x.ic ?? 0)) / 64) + 1;
    } catch (e) { C.setSpells(null); }
  } catch (e) { setProg("La base n'a pas pu être chargée. Recharge la page."); return; }
  BY = Object.fromEntries(DB.items.map(i => [i.id, i]));
  ROWS = Math.floor(Math.max(...DB.items.map(i => i.ic ?? 0)) / 64) + 1;
  IMGV = encodeURIComponent(`${DB.version || ''}-${DB.updated || ''}-${ROWS}`);
  for (const [slot, n] of Object.entries(GHOST_NAMES)) GHOST[slot] = DB.items.find(i => i.n === n && i.ic != null) || DB.items.find(i => i.slot === slot && i.ic != null);
  CLS = Object.fromEntries(DB.classes.map(c => [c.id, c.n]));
  if (!(data && data.S)) {
    const rec = PRESETS.find(p => p.recommended && p.element === 'Terre' && p.profile === 'hybride' && p.mode === 'bal');
    if (rec) { S.eq = toEq(rec.items); S.name = 'Iop Terre 155 (précalculé)'; S.req.level = rec.level; S.req.minpa = rec.a; S.req.minpm = rec.b; }
  }
  placeSpells(); renderReq(); bind(); renderPresets(); render(); setTab(S.tab || 'req', false);
  setProg('Prêt. Remplis ta demande puis lance « Optimiser maintenant ».');
  setStatus('Touche un emplacement pour voir les objets classés pour ta demande.');
  try { local = !!(await Promise.race([fetch('api/health').then(r => r.ok && r.json()), new Promise(r => setTimeout(() => r(null), 3000))]))?.exact; } catch (e) { local = false; }
  $('ask').textContent = local ? 'Calcul exact (sur ton PC)' : 'Demander le calcul exact à Claude';
  if (!local && !window.claude?.use) $('ask').hidden = true;
  initShared();
}
const hot = window.claude?.hot;
if (hot?.ready) hot.ready(start); else start(hot?.data ?? {});
}
