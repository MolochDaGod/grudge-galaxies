import { describe, it, expect } from 'vitest';
import { validateCatalog, validatePlanet, makeBundle, validateBundle, type Catalog, type Planet } from '../schema.ts';
import { newCamp, newStructure, layoutCamp } from '../layout.ts';

// the data files, through Vite's glob import (no Node types needed in the typecheck)
const files = import.meta.glob('../../../data/world/{catalog,planets}/*.json', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
const read = (f: string) => JSON.parse(files['../../../data/world/' + f]);
const cat: Catalog = { camps: read('catalog/camps.json'), buildings: read('catalog/buildings.json'), loops: read('catalog/loops.json') };
const ids = Object.keys(files).filter((k) => k.includes('/planets/')).map((k) => k.split('/').pop()!.replace('.json', ''));
const planet = (id: string): Planet => read(`planets/${id}.json`);
const errors = (p: Planet) => validatePlanet(p, cat).filter((i) => i.level === 'error');

describe('world DB data', () => {
  it('catalog is valid', () => expect(validateCatalog(cat)).toEqual([]));
  it.each(ids)('%s is valid', (id) => expect(errors(planet(id))).toEqual([]));
  it('every planet in the game has a file', () => expect(ids.sort()).toEqual(['corellia', 'dantooine', 'dathomir', 'endor', 'hoth', 'kashyyyk', 'lok', 'mustafar', 'naboo', 'rori', 'talus', 'tatooine', 'yavin4']));
  it('the bundle hash ignores key order and changes with content', () => {
    const P = Object.fromEntries(ids.map((id) => [id, planet(id)]));
    const a = makeBundle(cat, P, 1), b = makeBundle(JSON.parse(JSON.stringify(cat)), P, 1);
    expect(a.rev).toBe(b.rev);
    P.tatooine.towns[0].r += 1;
    expect(makeBundle(cat, P, 1).rev).not.toBe(a.rev);
    expect(validateBundle(a).filter((i) => i.level === 'error')).toEqual([]);
  });
});

describe('deployment tools', () => {
  it('a new camp lands clear of every site with a full garrison', () => {
    const p = planet('corellia'), c = newCamp(p, cat, 'dark');
    expect(c.garrison).toHaveLength(cat.camps.dark.garrison);
    for (const s of [...p.towns, ...p.camps, ...p.landmarks]) expect(Math.hypot(s.x - c.x, s.z - c.z)).toBeGreaterThan(s.r + cat.loops.camps.minDistFromSites - 1);
    p.camps.push(c);
    expect(errors(p)).toEqual([]);
  });
  it('layouts are deterministic', () => {
    const a = layoutCamp(cat.camps.bandit, 'bandit', 'naboo', 100, 200, 45, 7), b = layoutCamp(cat.camps.bandit, 'bandit', 'naboo', 100, 200, 45, 7);
    expect(a).toEqual(b);
  });
  it('a structure picks the town it stands in', () => {
    const p = planet('tatooine'), t = p.towns[0];
    const s = newStructure(p, cat, { kind: 'cantina', x: t.x + 50, z: t.z + 50 });
    expect(s.town).toBe(t.id);
    p.structures.push(s);
    expect(errors(p)).toEqual([]);
  });
  it('the validator catches sabotage', () => {
    const bad = (f: (p: Planet) => void, re: RegExp) => { const p = planet('tatooine'); f(p); expect(errors(p).map((e) => e.msg).join('\n')).toMatch(re); };
    bad((p) => { p.camps.push({ ...p.camps[0], id: p.camps[0].id }); }, /duplicate id/);
    bad((p) => { p.towns[0].r = -1; }, /radius/);
    bad((p) => { p.towns[0].name = 'Ash<img src=x onerror=alert(1)>port'; }, /must not contain/);
    bad((p) => { p.towns[0].x = 99999; }, /outside the world/);
    bad((p) => { p.camps.push({ ...newCamp(p, cat, 'bandit'), x: p.towns[0].x, z: p.towns[0].z, props: [], garrison: [] }); }, /inside town/);
    bad((p) => { p.camps[0].archetype = 'nope'; }, /archetype nope/);
    bad((p) => { p.structures.push({ id: 'tatooine.x', kind: 'bank', x: 0, z: 0, yaw: 0, w: 12, d: 12 }); }, /needs a town/);
    bad((p) => { const t = p.towns[0]; p.structures.push({ id: 'a', kind: 'house', town: t.id, x: t.x, z: t.z, yaw: 0, w: 10, d: 10 }, { id: 'b', kind: 'house', town: t.id, x: t.x + 1, z: t.z, yaw: 0, w: 10, d: 10 }); }, /overlaps/);
    bad((p) => { const c = p.camps.find((c) => c.garrison.length)!; c.garrison[0].x += 500; }, /from the camp centre/);
  });
  it('the loop rules are range-checked', () => {
    const c: Catalog = JSON.parse(JSON.stringify(cat));
    c.loops.colony.shifts.market = 3;
    c.loops.colony.raidHour = 30;
    const msgs = validateCatalog(c).map((i) => i.where + ' ' + i.msg).join('\n');
    expect(msgs).toMatch(/shift starts must run/);
    expect(msgs).toMatch(/raidHour/);
  });
});

describe('terrain layer', () => {
  const withT = (t: any): Planet => ({ ...planet('tatooine'), terrain: t });
  it('accepts a seed, roads, tunnels and tree rules', () => {
    expect(errors(withT({ seed: 12345, roads: [{ id: 'r1', kind: 'road', w: 6, pts: [{ x: 0, z: 0 }, { x: 100, z: 0 }] }], tunnels: [{ id: 't1', a: { x: 0, z: 0 }, b: { x: 200, z: 0 } }], trees: { density: 1.2, minGap: 5, clear: { town: 40 } } }))).toEqual([]);
  });
  it('rejects a bad seed, duplicate ids, a one-point road, a short tunnel and out-of-range tree rules', () => {
    const e = errors(withT({ seed: -1, roads: [{ id: 'r', kind: 'road', w: 6, pts: [{ x: 0, z: 0 }] }, { id: 'r', kind: 'lane', w: 40, pts: [{ x: 0, z: 0 }, { x: 1, z: 1 }] }], tunnels: [{ id: 't', a: { x: 0, z: 0 }, b: { x: 10, z: 0 } }], trees: { density: 9, minGap: -1 } }));
    expect(e.length).toBeGreaterThanOrEqual(6);
  });
  it('the shipped tunnels on Tatooine are valid', () => expect(planet('tatooine').terrain?.tunnels?.length).toBeGreaterThanOrEqual(2));
});
