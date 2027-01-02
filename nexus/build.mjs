// Builds the Nexus codex: page.html + data.json + professions.cjs + skill-math.cjs -> dist/nexus-codex.html and dist/nexus-data.json
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), here = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const S = require('./skill-math.cjs'), N = require('./professions.cjs');
const read = f => fs.readFileSync(here + f, 'utf8');
export const TIERS = [['S', 140, 1, 6], ['A', 90, 0.85, 5], ['B', 55, 0.65, 4], ['C', 25, 0.45, 3], ['D', 0, 0.3, 2]];
const R = ['I', 'II', 'III', 'IV'];
const START_CR = [100, 1000, 2000, 3000, 4000, 5000];
const XP = { w: [1000, 5000, 15000, 70000], u: [1000, 5000, 10000, 15000] };
const round2 = v => Math.round(v * 100) / 100;
// the codex's own scoring: abilities 3, mitigation 4, certifications 1.5, fighting perks / 10, the rest / 15
const FIGHT = /accuracy|speed$|defense|damage|toughness|center-of-being|^dodge|^block|counterattack|aim$|moving|equilibrium|meditate|taunt|warcry|intimidate|berserk|feign|healing|concealment|^mind|state res|alert|^veil|silent|ambush|concentration|(omni|omen) power|strain|channeling|form mastery|construct power|weaving|spell duration/;
export const score = b => round2((b.ab || []).reduce((a, x) => a + (/Mitigation/.test(x) ? 4 : /^Place /.test(x) ? 6 : 3), 0) + (b.certs || 0) * 1.5
  + (b.pk || []).reduce((a, k) => { const { n, name } = S.parse(k); return a + (n ? n / (FIGHT.test(name) ? 10 : 15) : 3); }, 0));
const merge = pk => { const t = new Map(); for (const k of pk) { const { n, name } = S.parse(k); t.set(name, n ? (t.get(name) || 0) + n : k); } return [...t].map(([n, v]) => typeof v === 'number' ? `+${v} ${n}` : v); };
const boxes = p => [p.novice, ...p.branches.flatMap(b => b.boxes), p.master];
function price(p, fresh) {
  const val = boxes(p).reduce((a, b) => a + b.val, 0), [tier, , mult, pts] = TIERS.find(t => val >= t[1]), old = p.mult || 1;
  for (const b of boxes(p)) {
    b.cr = b.crNew = b === p.novice && p.start ? 100 : Math.round(b.crStd * mult);
    b.xp = b.xpNew = Math.round(b.xp / (fresh ? 1 : old) * mult / 50) * 50;
    b.ptsNew = pts + (b === p.novice ? -1 : b === p.master ? 1 : 0);
  }
  const sum = k => boxes(p).reduce((a, b) => a + b[k], 0);
  Object.assign(p, { tier, mult, tot: { val: Math.round(val * 10) / 10, cr: sum('cr'), xp: sum('xp'), abilities: boxes(p).reduce((a, b) => a + b.ab.length, 0), empty: 0, missing: 0, boxes: boxes(p).length, crNew: sum('cr'), xpNew: sum('xp'), ptsNew: sum('ptsNew'), valPerBox: round2(val / boxes(p).length) } });
}
function expand(src) {
  const box = (n, pre, xp, crStd, [ab, pk, certs = []]) => { const b = { n, cr: 0, xp, pre, ab, pk: pk.split('|'), certs: certs.length, certTypes: [...new Set(certs)], val: 0, empty: false, crStd, crNew: 0, xpNew: 0, ptsNew: 0 }; b.val = score(b); return b; };
  const nov = `${src.name} Novice`, top = src.branches.map(([l]) => `${src.name}: ${l} IV`);
  const p = { k: src.k, name: src.name, cat: src.cat, start: 1, uiReq: [], tableReq: [], novice: box(nov, [], 0, START_CR[0], src.novice), master: box(`Master ${src.name}`, top, 600, START_CR[5], src.master),
    branches: src.branches.map(([label, bs], i) => ({ label, boxes: bs.map((b, t) => box(`${src.name}: ${label} ${R[t]}`, [t ? `${src.name}: ${label} ${R[t - 1]}` : nov], XP[src.ladder[i]][t], START_CR[t + 1], b)) })) };
  price(p, true); return p;
}
export function compose() {
  const d = JSON.parse(read('data.json')), by = k => d.PD.find(p => p.k === k);
  d.CATCOL = { ...d.CATCOL, magic: '#22d3ee' };
  // new starters go after the last old one
  const at = d.PD.findLastIndex(p => p.start) + 1;
  d.PD.splice(at, 0, ...N.NEW.map(expand));
  d.P.splice(d.P.findLastIndex(r => r[3]) + 1, 0, ...N.NEW.map(p => [p.k, p.name, p.cat, 1, [], p.branches.map(([l], i) => [l, p.xp[i]]), p.summary]));
  // Smuggler
  const sm = by('smuggler'), smP = d.P.find(r => r[0] === 'smuggler');
  for (const b of boxes(sm)) { const a = N.smuggler.add[b.n]; if (!a) continue; const before = score(b); b.ab = [...b.ab, ...a[0]]; b.pk = merge([...b.pk, ...a[1].split('|').filter(Boolean)]); b.val = round2(b.val + score(b) - before); }
  price(sm, false); smP[5] = smP[5].map(([l], i) => [l, N.smuggler.xp[i]]); smP[6] = N.smuggler.summary;
  // Arcanist is the caster elite: it belongs with the new magic starters
  by('arcanist').cat = 'magic'; d.P.find(r => r[0] === 'arcanist')[2] = 'magic';
  // second routes
  const known = new Set(d.PD.flatMap(p => boxes(p).map(b => b.n)));
  for (const [k, alt] of Object.entries(N.ROUTES)) { for (const r of alt) if (!known.has(r)) throw Error(`${k}: no box called ${r}`); by(k).altReq = alt; d.P.find(r => r[0] === k)[7] = alt; }
  // classes
  for (const [k, ch] of Object.entries(N.CLASS_CHANGES)) { const c = d.CLASSES2.find(x => x.k === k); c.profs = [...ch.start, ...c.start.filter(x => !ch.start.includes(x)), ...(ch.also || []), ...c.profs.filter(x => !c.start.includes(x) && !ch.start.includes(x))]; c.start = ch.start;
    for (const [p, a] of Object.entries(ch.alt || {})) c.paths[+p[1]].ksAlt = a; for (const [i, a] of Object.entries(ch.capAlt || {})) c.caps[i][5] = a; }
  d.BUILDS = [...d.BUILDS, ...N.BUILDS];
  const g = '#9cc96b';
  d.FIND = [[g, 'Thief, Invoker and Formweaver added', 'Three full starting professions, scored and priced by the same rules as the rest.'],
    [g, 'Every + has a rate', 'All skill modifiers now say what a point is worth. See Skill math.'],
    [g, 'Thief hacks early', 'Quick Hack at Novice and Hotwire at Smuggling I: a small version of slicing. The points carry over into Smuggler.'],
    [g, 'Smuggler raised from tier B to tier ' + sm.tier, 'Every box gains contraband, slicing or contacts, and seven new abilities. It costs more to master as a result.'],
    [g, 'Second ways into twelve elite professions', 'The new starters open them; the old requirements still work.'],
    [g, 'New homes for the starters', 'Shadowblade begins with Thief and Entertainer, Leywright with Invoker and Artisan, Wildheart with Formweaver and Medic. The professions they began with before still count toward their trees, and their keystones accept the new ones.'],
    [g, 'Arcanist moved to Magic', 'It was listed under Combat.'], ...d.FIND];
  d.ABILITIES = N.ABILITIES; d.RECIPES = N.RECIPES;
  d.SKILLRULES = S.FAMILIES.map(f => ({ k: f.id, group: f.group, name: f.name, rule: f.rule, modifiers: [...new Set(d.PD.flatMap(p => Object.keys(S.total(boxes(p)))))].filter(m => S.family(m) === f).sort() }));
  return d;
}
export function page(d) {
  let h = read('page.html');
  const math = read('skill-math.cjs'), starters = read('starters.cjs').replace(/^const S = .*$/m, '');
  h = h.replace('/*@skill-math*/', () => math).replace('/*@lab*/', () => read('lab.js')).replace('/*@starters*/', () => starters);
  return h.replace(/\/\*@data ([A-Z0-9_]+)\*\//g, (_, k) => { if (!(k in d)) throw Error('no data ' + k); return JSON.stringify(d[k]).replace(/<\//g, '<\\/'); });
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url))) {
  const d = compose(); fs.mkdirSync(here + 'dist', { recursive: true });
  fs.writeFileSync(here + 'dist/nexus-data.json', JSON.stringify(d)); fs.writeFileSync(here + 'dist/nexus-codex.html', page(d));
  for (const k of ['thief', 'invoker', 'formweaver', 'smuggler']) { const p = d.PD.find(x => x.k === k); console.log(k, p.tier, JSON.stringify(p.tot)); }
}
