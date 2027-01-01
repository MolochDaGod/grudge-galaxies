import { describe, it, expect } from 'vitest';
import { chooseType, nextDelay, rewardFor, planEncounter, pickSpot, progressOf, encounterName, HOLD_SECS, type EncState } from '../encounters';

describe('world events', () => {
  it('realm events pick the theme', () => {
    for (const r of [0, 0.3, 0.9]) expect(chooseType('hunt', r)).toBe('hunt');
    expect(chooseType('forge', 0.1)).toBe('defend');
    expect(chooseType('forge', 0.9)).toBe('defend');
    expect(new Set([0, 0.5, 0.9].map((r) => chooseType(undefined, r)))).toEqual(new Set(['incursion', 'hunt', 'defend']));
  });
  it('come every 5-8 minutes, sooner during a realm event', () => {
    expect(nextDelay(0, false)).toBe(300);
    expect(nextDelay(1, false)).toBe(480);
    expect(nextDelay(1, true)).toBeLessThan(nextDelay(1, false));
  });
  it('pay more at higher tiers, for hunts and during realm events', () => {
    const a = rewardFor('defend', 1, false), b = rewardFor('defend', 6, false);
    expect(b.credits).toBeGreaterThan(a.credits);
    expect(rewardFor('hunt', 3, false).credits).toBeGreaterThan(rewardFor('defend', 3, false).credits);
    expect(Math.abs(rewardFor('incursion', 3, true).credits / rewardFor('incursion', 3, false).credits - 1.5)).toBeLessThan(0.01);
    expect(rewardFor('hunt', 3, false).credits % 5).toBe(0);
  });
  it('plans waves and limits', () => {
    const p = planEncounter('incursion', 3, 'orcs', false);
    expect(p.waves).toEqual([3, 4, 5]);
    expect(p.name).toBe('Orc Incursion');
    expect(encounterName('hunt', 'beasts', 'Kimogila')).toBe('Hunt: Dread Kimogila');
  });
  it('picks a spot 160-320 m away that passes the check', () => {
    let i = 0; const rnd = () => ((i = (i * 9301 + 49297) % 233280) / 233280);
    const s = pickSpot(0, 0, rnd, (x) => x > 0)!;
    expect(s.x).toBeGreaterThan(0);
    const d = Math.hypot(s.x, s.z); expect(d).toBeGreaterThanOrEqual(160); expect(d).toBeLessThanOrEqual(320);
    expect(pickSpot(0, 0, rnd, () => false)).toBeNull();
  });
  it('tracks progress', () => {
    const base = { x: 0, z: 0, t: 0, held: 0, nextWaveAt: 0, members: [], eliteAlive: true } as Omit<EncState, 'plan' | 'wave'>;
    const inc: EncState = { ...base, plan: planEncounter('incursion', 2, 'orcs', false), wave: 1 };
    expect(progressOf(inc, 4).p).toBeCloseTo(3 / 12);
    expect(progressOf(inc, 2).line).toBe('Wave 2/3 · 2 left');
    const def: EncState = { ...base, plan: planEncounter('defend', 2, 'orcs', false), wave: 0, held: HOLD_SECS / 2 };
    expect(progressOf(def, 0).p).toBeCloseTo(0.5);
    const hunt: EncState = { ...base, plan: planEncounter('hunt', 2, 'beasts', false), wave: 0, eliteAlive: false };
    expect(progressOf(hunt, 3).p).toBe(1);
  });
});
