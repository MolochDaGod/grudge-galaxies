/**
 * Seeded layouts for deployments made by tools (CLI `world add-camp`, in-game deploy): the same arrangement the
 * legacy camp deployment uses (public/legacy/game.js deployCamps), so a camp added from the DB looks and plays like one
 * the game made itself. Pure functions, no DOM.
 */
import type { CampArchetype, Camp, Placement, Planet, Structure, BuildingKind, Catalog } from './schema.ts';
import { slug, WORLD_HALF } from './schema.ts';

const TAU = Math.PI * 2;
export function mulberry(a: number): () => number {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function strHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const MOB = (n: string) => (n.startsWith('object/') ? n : 'object/mobile/shared_' + n + '.iff');
const r2 = (v: number) => Math.round(v * 100) / 100;

export function mobsFor(a: CampArchetype, planet: string): string[] {
  return a.mobs[planet] || a.mobs.default || Object.values(a.mobs)[0] || [];
}

/** props and garrison for a camp of archetype `a` centred at (x, z) */
export function layoutCamp(a: CampArchetype, archetype: string, planet: string, x: number, z: number, r: number, seed: number): { props: Placement[]; garrison: Placement[] } {
  const R = mulberry(seed), props: Placement[] = [], garrison: Placement[] = [];
  for (const [t, pr, c] of a.build)
    for (let i = 0; i < c; i++) {
      const ring = archetype === 'dark' && /column/.test(t);
      const ang = ring ? (i / c) * TAU : R() * TAU, d = ring ? r * 0.55 : 4 + R() * r * 0.6;
      props.push({ t, x: r2(x + Math.cos(ang) * d), z: r2(z + Math.sin(ang) * d), y: 0, r: pr });
    }
  const mobs = mobsFor(a, planet), n = a.garrison;
  for (let i = 0; i < n && mobs.length; i++) {
    const ang = (i / n) * TAU + R() * 0.4, d = 6 + R() * 12;
    garrison.push({ t: MOB(mobs[i === 0 ? mobs.length - 1 : i % Math.max(1, mobs.length - 1)]), k: 'npc', x: r2(x + Math.cos(ang) * d), z: r2(z + Math.sin(ang) * d), r: 1 });
  }
  return { props, garrison };
}

export function uniqueId(p: Planet, base: string): string {
  const all = new Set([...p.towns, ...p.camps, ...p.landmarks, ...p.structures].map((s) => s.id));
  let id = `${p.id}.${slug(base)}`;
  for (let i = 2; all.has(id); i++) id = `${p.id}.${slug(base)}-${i}`;
  return id;
}

/** a free name from the archetype's list (or "<name> N") */
export function campName(p: Planet, a: CampArchetype, R: () => number): string {
  const used = new Set([...p.towns, ...p.camps, ...p.landmarks].map((s) => s.name.toLowerCase()));
  for (let i = 0; i < a.names.length * 2; i++) { const n = a.names[(R() * a.names.length) | 0]; if (!used.has(n.toLowerCase())) return n; }
  for (let i = 2; ; i++) { const n = `${a.names[0]} ${i}`; if (!used.has(n.toLowerCase())) return n; }
}

/** a spot at least `gap` metres clear of every town, camp and landmark */
export function freeSpot(p: Planet, gap: number, R: () => number): { x: number; z: number } | null {
  const sites = [...p.towns, ...p.camps, ...p.landmarks];
  for (let i = 0; i < 600; i++) {
    const x = (R() * 2 - 1) * WORLD_HALF * 0.82, z = (R() * 2 - 1) * WORLD_HALF * 0.82;
    if (sites.every((s) => Math.hypot(s.x - x, s.z - z) > s.r + gap)) return { x: Math.round(x), z: Math.round(z) };
  }
  return null;
}

export function newCamp(p: Planet, c: Catalog, archetype: string, at?: { x: number; z: number }, name?: string, seed?: number): Camp {
  const a = c.camps[archetype];
  if (!a) throw new Error(`unknown camp archetype ${archetype} (catalog has ${Object.keys(c.camps).join(', ')})`);
  const s = seed ?? strHash(p.id + ':' + archetype + ':' + p.camps.length);
  const R = mulberry(s);
  const spot = at || freeSpot(p, c.loops.camps.minDistFromSites, R);
  if (!spot) throw new Error('no free spot on ' + p.id);
  const nm = name || campName(p, a, R);
  const { props, garrison } = layoutCamp(a, archetype, p.id, spot.x, spot.z, a.radius, s ^ 0x9e3779b9);
  return { id: uniqueId(p, nm), name: nm, archetype, x: spot.x, z: spot.z, r: a.radius, sub: a.label, tier: a.tier, props, garrison, src: 'db' };
}

export function newStructure(p: Planet, c: Catalog, spec: { kind?: BuildingKind; t?: string; x: number; z: number; yaw?: number; w?: number; d?: number; town?: string; note?: string }): Structure {
  const A = spec.kind ? c.buildings[spec.kind] : null;
  const w = spec.w ?? (A ? (A.min[0] + A.max[0]) / 2 : 10), d = spec.d ?? (A ? (A.min[1] + A.max[1]) / 2 : 10);
  let town = spec.town;
  if (!town) {
    const t = p.towns.filter((t) => Math.hypot(t.x - spec.x, t.z - spec.z) < t.r + 50).sort((a, b) => Math.hypot(a.x - spec.x, a.z - spec.z) - Math.hypot(b.x - spec.x, b.z - spec.z))[0];
    town = t?.id;
  }
  return { id: uniqueId(p, (spec.kind || slug(spec.t || 'structure').split('-').slice(-2).join('-')) + '-' + Math.round(spec.x) + '-' + Math.round(spec.z)), kind: spec.kind, t: spec.t, town, x: r2(spec.x), z: r2(spec.z), yaw: spec.yaw ?? 0, w: r2(w), d: r2(d), note: spec.note };
}
