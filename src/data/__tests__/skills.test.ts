// The skill table and profession trees embedded in index.html (#swgskills, #swgprof) must agree: every box a tree shows
// exists in the table, every prerequisite points at a real box, and every profession can be mastered.
import { describe, it, expect } from 'vitest';
import html from '../../../index.html?raw';

const blob = (id: string) => JSON.parse(html.match(new RegExp(`id="${id}"[^>]*>([\\s\\S]*?)</script>`))![1]);
const SK: Record<string, any[]> = blob('swgskills');
const PROF: Record<string, any> = blob('swgprof');
const has = (id: string) => Object.hasOwn(SK, id); // own keys only: 'toString' and friends are not skills
const reqs = (id: string) => String(has(id) ? SK[id][4] || '' : '').split(',').filter(Boolean);

describe('skill data', () => {
  it('every box in every profession tree is in the skill table', () => {
    const missing = Object.values(PROF).flatMap((p: any) => [p.novice, p.master, ...p.branches.flatMap((b: any) => b.boxes)]).filter((id) => !has(id));
    expect(missing).toEqual([]);
  });
  it('every prerequisite names a real box', () => {
    const bad = Object.keys(SK).flatMap((id) => reqs(id).filter((r) => !has(r)).map((r) => `${id} → ${r}`));
    expect(bad).toEqual([]);
  });
  it('every profession can be mastered (its master box is reachable through prerequisites)', () => {
    const reach = (id: string, seen = new Set<string>()): boolean => {
      if (seen.has(id)) return false; // a loop never resolves
      seen.add(id);
      return has(id) && reqs(id).every((r) => reach(r, new Set(seen)));
    };
    const stuck = Object.entries(PROF).filter(([, p]: any) => !reach(p.master)).map(([k]) => k);
    expect(stuck).toEqual([]);
  });
  it('perk lists parse cleanly (no two perks run together)', () => {
    const bad = Object.entries(SK).flatMap(([id, r]) => String(r[6] || '').split(',').filter((m) => m && (m.match(/=/g) || []).length !== 1).map((m) => `${id}: ${m}`));
    expect(bad).toEqual([]);
  });
  it('elite professions are priced as elites: every elite novice is exactly 5,000 credits', () => {
    const off = Object.entries(PROF).filter(([, p]: any) => !p.start).map(([k, p]: any) => [k, SK[p.novice]?.[0]]).filter(([, cr]) => !(Number.isFinite(cr) && cr === 5000));
    expect(off).toEqual([]);
  });
});
