// Test de parité : web/core.js et solver/reqsolve.py doivent donner les mêmes totaux et le même score.
// Usage : node tests/parity.js   (depuis la racine du dépôt ; Python 3 et OR-Tools installés)
// Vérifie aussi que chaque objet ajouté à un stuff vide change les totaux exactement de ses valeurs.
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const DB = JSON.parse(fs.readFileSync(path.join(ROOT, 'web', 'db.json'), 'utf8'));
const PRESETS = JSON.parse(fs.readFileSync(path.join(ROOT, 'web', 'presets.json'), 'utf8')).presets;
global.window = {};
require(path.join(ROOT, 'web', 'core.js'));
const C = global.window.Core;
const SPELLS = JSON.parse(fs.readFileSync(path.join(ROOT, 'web', 'spells.json'), 'utf8'));
C.setSpells(SPELLS);
const CLASSES = DB.classes.map(c => c.id);
const BY = Object.fromEntries(DB.items.map(i => [i.id, i]));
const GEL = DB.items.find(i => i.n === 'Gelano').id;

let seed = 12345;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = a => a[Math.floor(rnd() * a.length)];
const ELS = ['Terre', 'Feu', 'Eau', 'Air'];
const baseReq = () => ({ cls: 8, level: 150, elements: ['Terre'], cells: 4, mode: 'pvp', goal: 'bal', w: 0.5, minpa: 0, minpm: 0, minpo: -99, exo: true, roll: 'max', rare: false, excluded: [] });

function randomReq() {
  const R = baseReq();
  R.level = 1 + Math.floor(rnd() * 200);
  R.cls = pick(CLASSES); R.model = rnd() < 0.25 ? 'generique' : 'sorts';
  R.elements = ELS.filter(() => rnd() < 0.4); if (!R.elements.length) R.elements = [pick(ELS)];
  R.cells = pick([0, 4, 8]); R.mode = pick(['pvp', 'pvm']); R.goal = pick(['bal', 'dmg', 'ehp', 'sag', 'pp']);
  R.w = pick([0.3, 0.5, 0.7]); R.roll = pick(['max', 'avg']); R.exo = rnd() < 0.5;
  R.minpa = pick([0, 10, 11, 12]); R.minpm = pick([0, 5, 6]); R.minpo = pick([-99, 0, 2]);
  if (rnd() < 0.5) R.parcho = Object.fromEntries(C.CARACS.map(k => [k, pick([0, 37, 100])]));
  if (rnd() < 0.5) R.base = Object.fromEntries(C.CARACS.map(k => [k, Math.floor(rnd() * 300)]));
  if (rnd() < 0.4) { R.xpa = pick([0, 1, 2]); R.xpm = pick([0, 1]); R.xpo = pick([0, 1, 2]); }
  return R;
}
function randomStuff(R) {
  const ok = DB.items.filter(i => i.lvl <= R.level && !i.bl);
  const by = {}; for (const i of ok) (by[i.slot] = by[i.slot] || []).push(i.id);
  const ids = [];
  for (const [slot, n] of Object.entries(C.LIMIT)) for (let k = 0; k < n; k++) if (by[slot] && rnd() < 0.85) ids.push(pick(by[slot]));
  return [...new Set(ids)];
}

const cases = [];
for (const p of PRESETS) {
  const R = Object.assign(baseReq(), { level: p.level, elements: [p.element], cells: p.profile === 'dopou' ? 8 : 4, minpa: p.a, minpm: p.b, goal: p.mode });
  cases.push({ R, ids: p.items });
}
for (let i = 0; i < 600; i++) { const R = randomReq(); cases.push({ R, ids: randomStuff(R) }); }

const KEYS = ['pa', 'pm', 'po', 'vit', 'sag', 'for', 'int', 'cha', 'agi', 'pui', 'do', 'cri', 'doPou', 'rT', 'fT', 'rCri', 'rPou'];
const refs = { dmg: 3000, ehp: 7000 };
const js = cases.map(({ R, ids }) => {
  const its = ids.map(id => BY[id]);
  const t = C.totals(DB, its, R, GEL), sc = C.score(t, R), errs = C.errors(its, t, R);
  return { obj: C.objective(sc, t, errs, R, refs), dmg: sc.dmg, ehp: sc.ehp, t: Object.fromEntries(KEYS.map(k => [k, t[k] || 0])) };
});

const tmp = path.join(os.tmpdir(), 'parity_cases.json');
fs.writeFileSync(tmp, JSON.stringify({ cases, keys: KEYS, refs: [refs.dmg, refs.ehp] }));
const py = JSON.parse(execFileSync(process.platform === 'win32' ? 'python' : 'python3', [path.join(__dirname, 'parity_py.py'), tmp], { maxBuffer: 1 << 28, encoding: 'utf8' }));

let worst = 0, bad = 0;
js.forEach((a, i) => {
  const b = py[i];
  const gap = Math.abs(a.obj - b.obj);
  worst = Math.max(worst, gap);
  const tdiff = KEYS.filter(k => a.t[k] !== b.t[k]);
  if (gap > 0.05 || tdiff.length || Math.abs(a.dmg - b.dmg) > 1 || Math.abs(a.ehp - b.ehp) > 1) {
    if (bad++ < 5) console.log('Écart cas', i, { js: a.obj, py: b.obj, stats: tdiff.map(k => `${k} ${a.t[k]}/${b.t[k]}`) });
  }
});
const nSp = cases.filter(c => C.classSpells(c.R)).length;
console.log(`Parité JS/Python : ${cases.length} cas (${nSp} avec les sorts de la classe), écart max ${worst.toFixed(5)}, ${bad} incohérence(s).`);

// Chaque objet seul sur un stuff vide : les totaux bougent exactement de ses valeurs.
let itemBad = 0;
const R0 = Object.assign(baseReq(), { level: 200 });
for (const roll of ['max', 'avg']) {
  R0.roll = roll;
  const empty = C.totals(DB, [], R0, GEL);
  for (const it of DB.items) {
    const t = C.totals(DB, [it], R0, -1);
    const want = {};
    for (const e of it.fx) want[e[0]] = (want[e[0]] || 0) + (roll === 'avg' ? Math.round((e[1] + e[2]) / 2) : e[2]);
    for (const k of new Set([...Object.keys(want), ...Object.keys(empty).filter(k => !k.startsWith('_'))])) {
      if ((t[k] || 0) - (empty[k] || 0) !== (want[k] || 0)) { if (itemBad++ < 5) console.log('Objet', it.n, k, (t[k] || 0) - (empty[k] || 0), 'attendu', want[k] || 0); }
    }
    if (t._hp - empty._hp !== (want.vit || 0)) { if (itemBad++ < 5) console.log('Objet', it.n, 'PV'); }
  }
}
console.log(`Objets seuls : ${DB.items.length} objets × 2 jets, ${itemBad} écart(s).`);
process.exit(bad || itemBad ? 1 : 0);
