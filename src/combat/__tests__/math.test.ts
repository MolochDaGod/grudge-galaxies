import { describe, it, expect } from 'vitest';
import { derive, resolveHit, npcCombatant, healAmount, CAPS, ATTRS, type Attrs, type Combatant } from '../math';

const zero = Object.fromEntries(ATTRS.map((k) => [k, 0])) as Attrs;
const seq = (vals: number[]) => { let i = 0; return () => vals[i++ % vals.length]; };
const hero = (over: Partial<Attrs> = {}, gear: any[] = [], level = 20): Combatant => {
  const s = derive({ level, classStart: { ...zero, Strength: 5, Vitality: 4, Endurance: 3, ...over }, raceBonus: {}, cls: 'warrior', gear });
  return { level, s };
};

describe('combat math', () => {
  it('caps hold after item perks', () => {
    // huge Agility/Endurance plus Masterwork gear (3 perks each) must stay at the caps
    const gear = Array.from({ length: 8 }, (_, i) => ({ id: 'g' + i, name: 'Masterwork ' + i, kind: i ? 'armor' : 'weapon', slot: 'chest', tier: 8, q: 1000 }));
    const s = hero({ Agility: 900, Endurance: 900, Tactics: 900, Dexterity: 900 }, gear).s;
    expect(s.dodge).toBeLessThanOrEqual(CAPS.dodge);
    expect(s.block).toBeLessThanOrEqual(CAPS.block);
    expect(s.crit).toBeLessThanOrEqual(CAPS.crit);
    expect(s.haste).toBeLessThanOrEqual(CAPS.haste);
    expect(s.cdr).toBeLessThanOrEqual(CAPS.cdr);
  });
  it('miss chance is capped for huge level gaps', () => {
    const low = hero({}, [], 1), boss = npcCombatant({ tier: 8, kind: 'boss', maxHp: 1e5 });
    boss.level = 90;
    let miss = 0;
    for (let i = 0; i < 2000; i++) if (resolveHit(low, boss, { rng: () => (i % 1000) / 1000 }).outcome === 'miss') miss++;
    expect(miss / 2000).toBeLessThanOrEqual(CAPS.miss + 0.01);
    expect(miss / 2000).toBeGreaterThan(0.5);
  });
  it('hits are deterministic for a given random stream', () => {
    const a = hero(), d = npcCombatant({ tier: 3, kind: 'hostile', cat: 'orcs', maxHp: 900 });
    const r1 = resolveHit(a, d, { rng: seq([0.5, 0.5, 0.5, 0.9, 0.9]) }), r2 = resolveHit(a, d, { rng: seq([0.5, 0.5, 0.5, 0.9, 0.9]) });
    expect(r1).toEqual(r2);
  });
  // each hit rolls, in order: miss, dodge (not spells), damage variance, crit, block
  it('outcomes follow the roll order: miss, dodge, crit, block', () => {
    const a = hero(), d = npcCombatant({ tier: 4, kind: 'hostile', cat: 'orcs', maxHp: 500 });
    d.level = a.level; a.s.accuracy = 0; a.s.crit = 0.2; d.s.dodge = 0.5; d.s.block = 0.5;
    expect(resolveHit(a, d, { rng: seq([0.01]) }).outcome).toBe('miss');
    expect(resolveHit(a, d, { rng: seq([0.99, 0.1]) }).outcome).toBe('dodge');
    expect(resolveHit(a, d, { rng: seq([0.99, 0.9, 0.5, 0.1]) }).outcome).toBe('crit');
    expect(resolveHit(a, d, { rng: seq([0.99, 0.9, 0.5, 0.9, 0.1]) }).outcome).toBe('block');
    expect(resolveHit(a, d, { rng: seq([0.99, 0.9, 0.5, 0.9, 0.9]) }).outcome).toBe('hit');
  });
  it('a block takes 60% off and a crit cannot be blocked', () => {
    const a = hero(), d = npcCombatant({ tier: 1, kind: 'hostile', cat: 'orcs', maxHp: 500 });
    a.s.crit = 0.2; d.s.dodge = 0; d.s.block = 1;
    const plain = resolveHit(a, { ...d, s: { ...d.s, block: 0 } }, { rng: seq([0.99, 0.9, 0.5, 0.9, 0.9]) });
    const blocked = resolveHit(a, d, { rng: seq([0.99, 0.9, 0.5, 0.9, 0.0]) });
    expect(blocked.outcome).toBe('block');
    expect(Math.abs(blocked.dmg - plain.dmg * 0.4)).toBeLessThanOrEqual(1);
    expect(resolveHit(a, d, { rng: seq([0.99, 0.9, 0.5, 0.0, 0.0]) }).outcome).toBe('crit');
  });
  it('armour mitigates, never below 1 damage', () => {
    const a = hero({}, [], 1), tank = npcCombatant({ tier: 8, kind: 'boss', maxHp: 1e5 });
    tank.s.armor = 1e7; tank.s.dodge = 0; tank.s.block = 0;
    expect(resolveHit(a, tank, { rng: () => 0.99 }).dmg).toBe(1);
  });
  it('heals scale with healing power at the in-game rate', () => {
    const s = hero({ Wisdom: 50 }).s;
    expect(healAmount(s, 100, () => 0.99)).toBe(Math.round(100 * (1 + s.healPower / 300)));
    expect(healAmount(s, 100, () => 0)).toBe(Math.round(100 * (1 + s.healPower / 300) * 1.5));
  });
});
