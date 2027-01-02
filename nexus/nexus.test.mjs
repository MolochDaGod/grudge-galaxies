import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { compose, page, score } from './build.mjs';
const require = createRequire(import.meta.url), S = require('./skill-math.cjs'), N = require('./professions.cjs'), starters = require('./starters.cjs');
const d = compose(), boxes = (p) => [p.novice, ...p.branches.flatMap((b) => b.boxes), p.master];
const mods = Object.fromEntries(d.PD.map((p) => [p.k, S.total(boxes(p))]));

describe('professions', () => {
  it('has nine starters, each Novice + 4 branches of 4 + Master with no empty box', () => {
    expect(d.PD.filter((p) => p.start)).toHaveLength(9);
    for (const p of d.PD) { expect(boxes(p), p.name).toHaveLength(18); for (const b of boxes(p)) expect(b.ab.length + b.pk.length + b.certs, b.n).toBeGreaterThan(0); }
  });
  it('every requirement, old or second way in, names a real box', () => {
    const names = new Set(d.PD.flatMap((p) => boxes(p).map((b) => b.n)));
    for (const p of d.PD) for (const r of [...p.uiReq, ...(p.altReq || []), ...boxes(p).flatMap((b) => b.pre)]) expect(names.has(r), `${p.name}: ${r}`).toBe(true);
  });
  it('the card list and the box data agree', () => {
    for (const p of d.PD) { const r = d.P.find((x) => x[0] === p.k); expect([r[1], r[2], r[3], r[5].map((x) => x[0])]).toEqual([p.name, p.cat, p.start, p.branches.map((b) => b.label)]); }
  });
  it('the classes begin with the chosen starters, and a keystone never asks for a profession the planner lacks', () => {
    const start = (k) => d.CLASSES2.find((c) => c.k === k).start;
    expect(start('shadowblade')).toEqual(['thief', 'entertainer']); expect(start('wildheart')).toEqual(['formweaver', 'medic']); expect(start('leywright')).toEqual(['invoker', 'artisan']);
    for (const c of d.CLASSES2) { expect(new Set(c.profs).size, c.k).toBe(c.profs.length); for (const r of [...c.start.map((x) => [x]), ...c.paths.flatMap((p) => [p.ksReq, ...(p.ksAlt || [])]), ...c.caps.flatMap((x) => [x[3], ...(x[5] || [])])].filter(Boolean)) expect(c.profs, `${c.k}: ${r[0]}`).toContain(r[0]); }
  });
  it('a Thief hacks, but less than a Smuggler slices', () => { expect(mods.thief.slicing).toBe(50); expect(mods.smuggler.slicing).toBeGreaterThanOrEqual(100); });
  it('totals add up and no example build is over 250 points', () => {
    for (const p of d.PD) { expect(p.tot.xp, p.name).toBe(boxes(p).reduce((a, b) => a + b.xp, 0)); expect(p.tot.ptsNew).toBe(boxes(p).reduce((a, b) => a + b.ptsNew, 0)); }
    for (const [name, , parts] of d.BUILDS) { let n = 0; for (const [k, br] of parts) { const p = d.PD.find((x) => x.k === k); n += (br === 'all' ? boxes(p) : [p.novice, ...br.flatMap((i) => p.branches[i].boxes)]).reduce((a, b) => a + b.ptsNew, 0); } expect(n, name).toBeLessThanOrEqual(250); }
  });
  it('a starter\'s own skills reach about 100', () => {
    for (const [k, m] of [['thief', 'veil'], ['thief', 'silent casting'], ['thief', 'ambush'], ['invoker', 'magica assembly'], ['formweaver', 'form mastery'], ['formweaver', 'weaving'], ['formweaver', 'construct power'], ['smuggler', 'contraband'], ['smuggler', 'slicing']]) { expect(mods[k][m], `${k} ${m}`).toBeGreaterThanOrEqual(100); expect(mods[k][m]).toBeLessThanOrEqual(120); }
  });
  it('new boxes are scored by the rule the old ones were', () => {
    for (const k of ['brawler', 'marksman', 'medic', 'unarmed', 'pistol', 'polearm']) for (const b of boxes(d.PD.find((p) => p.k === k))) expect(score(b), b.n).toBeCloseTo(b.val, 1);
  });
});
describe('unlocks', () => {
  it('a starter costs 77 skill points and an elite 63, out of 250', () => { for (const p of d.PD) expect(p.tot.ptsNew, p.name).toBe(p.k === 'politician' ? 0 : p.uiReq.length ? 63 : 77); });
  it('every elite needs a finished branch or a Master, never half a branch', () => { for (const p of d.PD) for (const r of [...p.uiReq, ...(p.altReq || [])]) expect(r, p.name).toMatch(/ IV$|^Master /); });
  it('every example build meets the unlocks of what it contains', () => {
    for (const [name, , parts] of d.BUILDS) { const have = new Set(parts.flatMap(([k, br]) => { const p = d.PD.find((x) => x.k === k); return (br === 'all' ? boxes(p) : [p.novice, ...br.flatMap((i) => p.branches[i].boxes)]).map((b) => b.n); }));
      for (const [k] of parts) { const p = d.PD.find((x) => x.k === k); expect([p.uiReq, p.altReq].some((s) => s && s.every((r) => have.has(r))), `${name}: ${p.name}`).toBe(true); } }
  });
});
describe('skill math', () => {
  it('matches the original rules', () => {
    expect(S.hit(0, 0)).toBeCloseTo(0.66); expect(S.hit(100, 50)).toBeCloseTo(0.91); expect(S.hit(0, 400)).toBeCloseTo(S.hit(0, 125));
    expect(S.swing(3, 50)).toBeCloseTo(1.5); expect(S.swing(5, 120)).toBe(1); expect(S.taken(30)).toBeCloseTo(0.7); expect(S.evade(0, 0)).toBe(0); expect(S.evade(100, 50)).toBeCloseTo(0.3); expect(S.state(80, 60)).toBeCloseTo(0.4);
    expect(S.points(100)).toBe(10);
  });
  it('every modifier in the game data has a rule', () => { for (const m of new Set(d.PD.flatMap((p) => boxes(p).flatMap((b) => b.pk.map((k) => S.parse(k).name))))) expect(S.family(m), m).toBeTruthy(); });
  it('crafting never beats its resources', () => { for (const r of [200, 600, 1000]) expect(S.craft({ assembly: 300, experimentation: 300, resources: r, station: 9 }).quality).toBeLessThanOrEqual(r); });
  it('abilities stay inside the damage budget', () => { for (const [n, a] of Object.entries(N.ABILITIES)) if (a[5]) expect(a[5], n).toBeLessThanOrEqual(S.budget(a[4], a[3]) + 0.01); });
  it('every new ability has a sheet and every sheet is used', () => { const used = new Set(d.PD.flatMap((p) => boxes(p).flatMap((b) => b.ab))); for (const p of [...N.NEW, ...N.ELITES]) for (const b of boxes(d.PD.find((x) => x.k === p.k))) for (const a of b.ab) expect(N.ABILITIES[a], a).toBeTruthy(); for (const a of Object.keys(N.ABILITIES)) expect(used.has(a), a).toBe(true); });
  it('casters stop when their Mind runs out', () => {
    const run = (pool) => S.fight({ mods: {}, weapon: { source: 'Omni', cast: 1.5, mult: 0.3, cost: 40 }, abilities: [], env: { pool } });
    expect(run(100).idle).toBeGreaterThan(20); expect(run(100).left).toBeGreaterThanOrEqual(0); expect(run(100).dps).toBeLessThan(run(9999).dps / 2);
  });
  it('there are no sides to lean to: only Strain can backlash', () => { expect(S.backlash(20)).toBe(0); expect(S.backlash(60)).toBeCloseTo(0.4); expect(page(d)).not.toMatch(/Still Point|labBal|smBalance|\bLean\b(?!<\/b>|<\/th>|ing)/); });
  it('combat starters land within 35% of each other', () => { const v = starters(mods, N.ABILITIES).map((r) => r.dps); expect(Math.max(...v) / Math.min(...v)).toBeLessThan(1.35); });
});
it('the public build holds only public professions', () => { expect(d.PD.some((p) => p.hidden)).toBe(false); });
it('the page has no placeholder left and its script parses', () => { const h = page(d); expect(h).not.toMatch(/\/\*@/); expect(() => new Function(h.match(/<script>([\s\S]*?)<\/script>/)[1])).not.toThrow(); });
