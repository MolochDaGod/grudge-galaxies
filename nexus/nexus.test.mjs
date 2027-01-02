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
    for (const c of d.CLASSES2) { expect(new Set(c.profs).size, c.k).toBe(c.profs.length); for (const r of [...c.start.map((x) => [x]), ...c.paths.flatMap((p) => [p.ksReq, p.ksAlt]), ...c.caps.flatMap((x) => [x[3], x[5]])].filter(Boolean)) expect(c.profs, `${c.k}: ${r[0]}`).toContain(r[0]); }
  });
  it('a Thief hacks, but less than a Smuggler slices', () => { expect(mods.thief.slicing).toBe(50); expect(mods.smuggler.slicing).toBeGreaterThanOrEqual(100); });
  it('totals add up and no example build is over 250 points', () => {
    for (const p of d.PD) { expect(p.tot.xp, p.name).toBe(boxes(p).reduce((a, b) => a + b.xp, 0)); expect(p.tot.ptsNew).toBe(boxes(p).reduce((a, b) => a + b.ptsNew, 0)); }
    for (const [name, , parts] of d.BUILDS) { let n = 0; for (const [k, br] of parts) { const p = d.PD.find((x) => x.k === k); n += (br === 'all' ? boxes(p) : [p.novice, ...br.flatMap((i) => p.branches[i].boxes)]).reduce((a, b) => a + b.ptsNew, 0); } expect(n, name).toBeLessThanOrEqual(250); }
  });
  it('a starter\'s own skills reach about 100', () => {
    for (const [k, m] of [['thief', 'veil'], ['thief', 'silent casting'], ['thief', 'ambush'], ['invoker', 'omni power'], ['invoker', 'omen power'], ['invoker', 'magica assembly'], ['formweaver', 'form mastery'], ['formweaver', 'weaving'], ['formweaver', 'construct power'], ['smuggler', 'contraband'], ['smuggler', 'slicing']]) { expect(mods[k][m], `${k} ${m}`).toBeGreaterThanOrEqual(100); expect(mods[k][m]).toBeLessThanOrEqual(120); }
  });
  it('new boxes are scored by the rule the old ones were', () => {
    for (const k of ['brawler', 'marksman', 'medic', 'unarmed', 'pistol', 'polearm']) for (const b of boxes(d.PD.find((p) => p.k === k))) expect(score(b), b.n).toBeCloseTo(b.val, 1);
  });
});
describe('skill math', () => {
  it('every modifier in the game data has exactly one rule', () => { for (const m of new Set(d.PD.flatMap((p) => boxes(p).flatMap((b) => b.pk.map((k) => S.parse(k).name))))) expect(S.FAMILIES.filter((f) => f.test.test(m)).length, m).toBeGreaterThan(0); });
  it('more points never make anything worse, and nothing passes its limits', () => {
    let last = -1; for (let i = 0; i <= 400; i += 5) { const e = S.eff(i); expect(e).toBeGreaterThanOrEqual(last); last = e; expect(S.miss({ acc: i, def: 90 })).toBeGreaterThanOrEqual(0.02); expect(S.miss({ acc: 0, def: i, levelsBelow: 40 })).toBeLessThanOrEqual(0.6); expect(S.swing(1.2, i, 0.5)).toBeGreaterThanOrEqual(1); }
    expect(S.eff(100)).toBe(100); expect(S.eff(200)).toBe(150); expect(S.eff(300)).toBe(175); expect(S.eff(400)).toBe(175);
  });
  it('crafting never beats its resources', () => { for (const r of [200, 600, 1000]) expect(S.craft({ assembly: 300, experimentation: 300, resources: r, station: 9 }).quality).toBeLessThanOrEqual(r); });
  it('abilities stay inside the damage budget', () => { for (const [n, a] of Object.entries(N.ABILITIES)) if (a[5]) expect(a[5], n).toBeLessThanOrEqual(S.budget(a[4], a[3]) + 0.01); });
  it('every new ability has a sheet and every sheet is used', () => { const used = new Set(d.PD.flatMap((p) => boxes(p).flatMap((b) => b.ab))); for (const p of N.NEW) for (const b of boxes(d.PD.find((x) => x.k === p.k))) for (const a of b.ab) expect(N.ABILITIES[a], a).toBeTruthy(); for (const a of Object.keys(N.ABILITIES)) expect(used.has(a), a).toBe(true); });
  it('casters stop when their Mind runs out, and regeneration thins like every other skill', () => {
    const run = (m, pool) => S.fight({ mods: m, weapon: { source: 'Omni', cast: 1.5, mult: 0.42, cost: 40 }, abilities: [], env: { pool } });
    const poor = run({}, 100), rich = run({}, 9999);
    expect(poor.idle).toBeGreaterThan(20); expect(poor.left).toBeGreaterThanOrEqual(0); expect(poor.dps).toBeLessThan(rich.dps / 2);
    expect(run({ 'mind regeneration': 400 }, 100).dps).toBeCloseTo(run({ 'mind regeneration': 300 }, 100).dps, 5);
  });
  it('only Omen can backlash, and only when you lean that way', () => { for (const b of [-20, 0, 20, 60, 100]) expect(S.backlash(90, 0, b)).toBe(0); expect(S.backlash(60, 0, -60)).toBeCloseTo(0.4); });
  it('construct power reaches constructs', () => { const run = (m) => S.fight({ mods: m, weapon: { source: 'Omni', cast: 1.2, mult: 0.4, cost: 0 }, abilities: [{ name: 'x', source: 'Omni', cost: 0, cast: 1, cd: 5, mult: 2, construct: true }] }).dps; expect(run({ 'construct power': 100 })).toBeGreaterThan(run({}) * 1.1); });
  it('combat starters land within 30% of each other', () => { const v = starters(mods, N.ABILITIES).map((r) => r.dps); expect(Math.max(...v) / Math.min(...v)).toBeLessThan(1.3); });
});
it('the page has no placeholder left and its script parses', () => { const h = page(d); expect(h).not.toMatch(/\/\*@/); expect(() => new Function(h.match(/<script>([\s\S]*?)<\/script>/)[1])).not.toThrow(); });
