import { describe, expect, it } from 'vitest';
import { catchUp, directive, newColony, neededRole, population, shiftAt, stepColony, type Colony } from '../sim';

const town = (pop: Colony['pop'], id = 'town') => newColony({ id, name: 'Testburg', kind: 'city', x: 0, z: 0, r: 200, pop, hour: 0 });
const camp = (raiders: number, id = 'camp', kind: 'bandit' | 'dark' = 'bandit') =>
  newColony({ id, name: 'Bandit Camp', kind: 'camp', camp: kind, x: 500, z: 0, r: 40, pop: kind === 'dark' ? { Adept: raiders } : { Raider: raiders }, hour: 0 });

describe('colony sim', () => {
  it('has the five shifts of the day', () => {
    expect([0, 7, 12, 15, 19, 23].map(shiftAt)).toEqual(['night', 'morning', 'market', 'afternoon', 'evening', 'night']);
  });

  it('a balanced town feeds itself and grows over a week', () => {
    const c = town({ Laborer: 12, Artisan: 4, Merchant: 4, Guard: 4, Innkeeper: 2, Bard: 1, Priest: 1, Villager: 12 });
    const p0 = population(c);
    for (let h = 1; h <= 24 * 7; h++) stepColony(c, h);
    expect(c.stock.food).toBeGreaterThan(0);
    expect(population(c)).toBeGreaterThan(p0);
    expect(c.morale).toBeGreaterThan(40);
  });

  it('a town with no farmers goes hungry and loses people', () => {
    const c = town({ Merchant: 2, Guard: 2, Villager: 0, Artisan: 6, Traveler: 10 });
    c.stock = { food: 10, materials: 0, credits: 0 };
    const p0 = population(c);
    for (let h = 1; h <= 24 * 5; h++) stepColony(c, h);
    expect(population(c)).toBeLessThan(p0);
    expect(c.log.some((l) => /no food/.test(l.text))).toBe(true);
  });

  it('asks for the role it is short of', () => {
    expect(neededRole(town({ Guard: 4, Merchant: 4, Villager: 0 }))).toBe('Laborer');
  });

  it('a strong camp raids a poorly guarded town at 2 am and carries off food', () => {
    const c = town({ Laborer: 10, Villager: 10, Guard: 0 }), r = camp(20);
    const food0 = c.stock.food;
    const ev = stepColony(c, 2, { raiders: [r] });
    expect(ev.join(' ')).toMatch(/raided by Bandit Camp/);
    expect(c.stock.food).toBeLessThan(food0);
    expect(r.stock.food).toBeGreaterThan(0);
  });

  it('well guarded towns drive raids off and the camp loses fighters', () => {
    const c = town({ Laborer: 10, Villager: 4, Guard: 8, Captain: 2 }), r = camp(4);
    stepColony(c, 1, { raiders: [r] }); // security computed
    const ev = stepColony(c, 2, { raiders: [r] });
    expect(ev.join(' ')).toMatch(/drove off a raid/);
    expect(population(r)).toBeLessThan(4);
  });

  it('is deterministic: the same history replays identically', () => {
    const run = () => { const c = town({ Laborer: 8, Villager: 8, Guard: 2, Innkeeper: 1 }, 'det'), r = camp(6, 'detcamp'); catchUp([c, r], 24 * 4, () => [r]); return JSON.stringify([c, r]); };
    expect(run()).toBe(run());
  });

  it('catch-up is capped so a long absence is cheap', () => {
    const c = town({ Laborer: 8, Villager: 8 });
    catchUp([c], 10_000, () => [], 72);
    expect(c.hour).toBe(10_000);
  });

  it('gives NPCs a directive that follows the shift and the colony state', () => {
    const c = town({ Laborer: 10, Villager: 10, Guard: 2 });
    expect(directive(c, 'Laborer', 9).goal).toBe('work');
    expect(directive(c, 'Laborer', 13).goal).toBe('gather');
    expect(directive(c, 'Laborer', 23).goal).toBe('rest');
    c.threat = 80;
    expect(directive(c, 'Laborer', 23).goal).toBe('curfew');
    expect(directive(c, 'Guard', 23).goal).toBe('patrol');
  });
});
