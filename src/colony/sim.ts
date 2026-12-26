/**
 * Living colonies: every settlement on a planet is a small economy that keeps running whether or not the player is there.
 *
 * A colony is built from the real map data: a city POI and the townsfolk the SWGEmu buildouts placed inside it (their
 * roles come from the Core3 spawn names: Laborer, Artisan, Merchant, Guard, Innkeeper, Bard, Priest, Healer, Noble...).
 * Each visible resident stands for RESIDENTS_PER_NPC people. Hostile camps (bandit, dark mage, rogue research, and the
 * SWG camps) are colonies too, of raiders.
 *
 * One step is one game hour (DAY_SECONDS / 24 of real time). The day has shifts that the NPC brains follow:
 *   night 22-6 rest · morning 6-12 work · midday 12-14 market · afternoon 14-18 work · evening 18-22 tavern
 * Work hours produce food (laborers, villagers), materials (artisans) and credits (merchants, nobles); every resident eats;
 * the market converts surplus; the tavern, temple and healers lift morale; guards hold security against the threat from
 * hostile camps nearby. Camps raid the nearest city at night: if the raiders beat its security they carry off food and
 * materials, otherwise they lose fighters. Each dawn a fed, content colony grows by the role it needs most; a starving
 * one loses people. Everything is seeded by colony id and hour, so the same history replays identically.
 */

export type Role = 'Laborer' | 'Artisan' | 'Merchant' | 'Guard' | 'Captain' | 'Innkeeper' | 'Bard' | 'Priest' | 'Healer' | 'Noble' | 'Traveler' | 'Villager' | 'Trainer'
  | 'Raider' | 'Adept' | 'Researcher';
export type ColonyKind = 'city' | 'camp';
export type CampKind = 'bandit' | 'dark' | 'research' | 'wild';
export type Shift = 'night' | 'morning' | 'market' | 'afternoon' | 'evening';

export interface Stock { food: number; materials: number; credits: number }
export interface Colony {
  id: string;
  name: string;
  kind: ColonyKind;
  camp?: CampKind;
  x: number; z: number; r: number;
  pop: Partial<Record<Role, number>>;
  stock: Stock;
  morale: number; // 0..100
  security: number; // 0..100, cities only
  threat: number; // 0..100, cities only: raiders' strength nearby
  hour: number; // absolute game hour of the last step
  log: { hour: number; text: string }[];
  rate: Stock; // last hour's net change, for the panel
}

/** game-loop rules (data/world/catalog/loops.json `colony`); defaults are the values the sim shipped with */
export const RULES = {
  residentsPerNpc: 4, raidRadius: 2600, catchUpHours: 72,
  shifts: { morning: 6, market: 12, afternoon: 14, evening: 18, night: 22 },
  produce: { laborerFood: 1.4, villagerFood: 0.5, artisanMaterials: 1.1, merchantCredits: 2.2, nobleCredits: 1.5 },
  eat: { city: 0.25, camp: 0.2 },
  raidHour: 2, raidSuccess: 0.9, raidLootFood: 6, raidLootMaterials: 3, darkPower: 1.6,
  growthHour: 6, growthChance: 0.35, securityPerGuard: 420,
};
export type ColonyRules = typeof RULES;
const DEFAULT_RULES: ColonyRules = JSON.parse(JSON.stringify(RULES));
/** replace the rules (deep merge over the shipped defaults); `setRules()` restores the defaults */
export function setRules(over?: any): void {
  const merge = (a: any, b: any): any => { if (!b) return a; const o: any = { ...a }; for (const k of Object.keys(b)) o[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] ? merge(a[k], b[k]) : b[k]; return o; };
  const next = merge(JSON.parse(JSON.stringify(DEFAULT_RULES)), over);
  for (const k of Object.keys(RULES)) delete (RULES as any)[k];
  Object.assign(RULES, next);
}
export const RESIDENTS_PER_NPC = 4;
const LOG_MAX = 24;

export function shiftAt(hourOfDay: number): Shift {
  const h = ((hourOfDay % 24) + 24) % 24;
  const S = RULES.shifts;
  if (h >= S.night || h < S.morning) return 'night';
  if (h < S.market) return 'morning';
  if (h < S.afternoon) return 'market';
  if (h < S.evening) return 'afternoon';
  return 'evening';
}
export const SHIFT_LABEL: Record<Shift, string> = { night: 'Night: resting', morning: 'Morning shift', market: 'Market hour', afternoon: 'Afternoon shift', evening: 'Evening at the tavern' };

export function population(c: Colony): number {
  let n = 0;
  for (const v of Object.values(c.pop)) n += v || 0;
  return n;
}
const n = (c: Colony, r: Role) => c.pop[r] || 0;

/** small deterministic RNG: same colony + hour gives the same roll */
export function roll(id: string, hour: number, salt = 0): number {
  let h = 2166136261 ^ salt;
  const s = id + ':' + hour;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return ((h >>> 0) % 100000) / 100000;
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
function say(c: Colony, hour: number, text: string, out?: string[]) {
  c.log.push({ hour, text });
  if (c.log.length > LOG_MAX) c.log.splice(0, c.log.length - LOG_MAX);
  if (out) out.push(`${c.name}: ${text}`);
}

/** what the colony most needs one more of */
export function neededRole(c: Colony): Role {
  const p = Math.max(1, population(c));
  if (c.kind === 'camp') return c.camp === 'dark' ? 'Adept' : c.camp === 'research' ? 'Researcher' : 'Raider';
  const foodPerHour = n(c, 'Laborer') * RULES.produce.laborerFood + n(c, 'Villager') * RULES.produce.villagerFood;
  if (foodPerHour < p * 0.3) return 'Laborer';
  if (c.security < c.threat + 10 || n(c, 'Guard') < p * 0.08) return 'Guard';
  if (c.morale < 45) return n(c, 'Innkeeper') <= n(c, 'Bard') ? 'Innkeeper' : 'Bard';
  if (n(c, 'Artisan') < p * 0.1) return 'Artisan';
  if (n(c, 'Merchant') < p * 0.08) return 'Merchant';
  return 'Villager';
}

/** security from guards against the population they protect */
function computeSecurity(c: Colony): number {
  const p = Math.max(1, population(c));
  return clamp(((n(c, 'Guard') + n(c, 'Captain') * 3) / p) * RULES.securityPerGuard, 0, 100);
}

export interface StepEnv {
  /** hostile camps within raiding distance of this city, strongest first */
  raiders?: Colony[];
}

/**
 * Advance one game hour. `absHour` is the absolute game hour being simulated (floor(epochSeconds / (DAY_SECONDS/24))).
 * Returns notable events (raids, births, hunger) as text.
 */
export function stepColony(c: Colony, absHour: number, env: StepEnv = {}): string[] {
  const out: string[] = [];
  const h = ((absHour % 24) + 24) % 24, shift = shiftAt(h), p = population(c);
  const before = { ...c.stock };
  if (c.kind === 'city') {
    // work
    if (shift === 'morning' || shift === 'afternoon') {
      const P = RULES.produce;
      c.stock.food += n(c, 'Laborer') * P.laborerFood + n(c, 'Villager') * P.villagerFood;
      c.stock.materials += n(c, 'Artisan') * P.artisanMaterials;
      c.stock.credits += n(c, 'Merchant') * P.merchantCredits + n(c, 'Noble') * P.nobleCredits;
    }
    // market: surplus materials sell; a hungry town buys food with credits
    if (shift === 'market') {
      const keep = p * 2;
      if (c.stock.materials > keep) { const sold = (c.stock.materials - keep) * 0.5; c.stock.materials -= sold; c.stock.credits += sold * 3 * (1 + n(c, 'Merchant') / Math.max(1, p)); }
      const want = p * 10 - c.stock.food;
      if (want > 0 && c.stock.credits > 0) { const buy = Math.min(want, c.stock.credits / 2); c.stock.food += buy; c.stock.credits -= buy * 2; }
    }
    // everyone eats
    c.stock.food -= p * RULES.eat.city;
    // morale: tavern, temple and healers lift it; hunger and fear sink it; it drifts back toward 55
    let dm = (55 - c.morale) * 0.02;
    if (shift === 'evening') dm += (n(c, 'Innkeeper') * 1.5 + n(c, 'Bard') * 2) / Math.max(1, p) * 40;
    dm += (n(c, 'Priest') + n(c, 'Healer')) / Math.max(1, p) * 8;
    if (c.stock.food <= 0) dm -= 4;
    dm -= Math.max(0, c.threat - c.security) * 0.03;
    c.morale = clamp(c.morale + dm, 0, 100);
    c.security = computeSecurity(c);
    // threat: the strongest camps nearby
    const raiders = env.raiders || [];
    c.threat = clamp(raiders.reduce((t, r) => t + population(r) * (r.camp === 'dark' ? RULES.darkPower : 1), 0) * 1.2, 0, 100);
    // raids happen at night: the strongest camp tries its luck once a night
    if (h === RULES.raidHour && raiders.length) {
      const R = raiders[0], power = population(R) * (R.camp === 'dark' ? RULES.darkPower : 1) * (0.6 + roll(R.id, absHour, 7) * 0.8);
      if (power > c.security * RULES.raidSuccess) {
        const food = Math.min(Math.max(0, c.stock.food), power * RULES.raidLootFood), mat = Math.min(Math.max(0, c.stock.materials), power * RULES.raidLootMaterials); // this hour's meals may already have emptied the stores
        c.stock.food -= food; c.stock.materials -= mat; R.stock.food += food; R.stock.materials += mat;
        c.morale = clamp(c.morale - 8, 0, 100);
        if (n(c, 'Guard') > 0 && roll(c.id, absHour, 3) < 0.5) c.pop.Guard = n(c, 'Guard') - 1;
        say(c, absHour, `raided by ${R.name}; lost ${Math.round(food)} food and ${Math.round(mat)} materials`, out);
        say(R, absHour, `raided ${c.name}`);
      } else {
        const lost = Math.max(1, Math.round(population(R) * 0.15));
        R.pop.Raider = Math.max(0, n(R, 'Raider') - lost);
        if (R.camp === 'dark') R.pop.Adept = Math.max(0, n(R, 'Adept') - (n(R, 'Raider') ? 0 : lost));
        c.morale = clamp(c.morale + 3, 0, 100);
        say(c, absHour, `guards drove off a raid from ${R.name}`, out);
        say(R, absHour, `raid on ${c.name} failed`);
      }
    }
    // dawn: growth or hunger
    if (h === RULES.growthHour) {
      if (c.stock.food <= 0) {
        const r = (['Villager', 'Traveler', 'Laborer', 'Artisan'] as Role[]).find((k) => n(c, k) > 0);
        if (r && p > 4) { c.pop[r] = n(c, r) - 1; say(c, absHour, `a ${r.toLowerCase()} family left: no food`, out); }
        c.stock.food = 0;
      } else if (c.stock.food > p * 6 && c.morale > 50 && roll(c.id, absHour, 1) < RULES.growthChance + c.morale / 400) {
        const r = neededRole(c);
        c.pop[r] = n(c, r) + 1;
        say(c, absHour, `a new ${r.toLowerCase()} settled here (population ${p + 1})`, out);
      }
    }
  } else {
    // camps: raiders forage, adepts hold rites, researchers gather data (credits); they eat too
    if (shift !== 'night') c.stock.food += n(c, 'Raider') * 0.35;
    if (c.camp === 'research' && (shift === 'morning' || shift === 'afternoon')) c.stock.credits += n(c, 'Researcher') * 1.5;
    c.stock.food -= p * RULES.eat.camp;
    if (h === RULES.growthHour) {
      if (c.stock.food > p * 4 && roll(c.id, absHour, 1) < 0.3) { const r = neededRole(c); c.pop[r] = n(c, r) + 1; say(c, absHour, `recruited another ${r.toLowerCase()}`); }
      else if (c.stock.food <= 0 && p > 2) { const r = (['Raider', 'Adept', 'Researcher'] as Role[]).find((k) => n(c, k) > 0)!; c.pop[r] = n(c, r) - 1; say(c, absHour, 'a hungry member deserted'); }
    }
    c.stock.food = Math.max(0, c.stock.food);
    c.morale = clamp(c.morale + (c.stock.food > p * 2 ? 0.5 : -1), 0, 100);
  }
  c.stock.food = Math.max(0, c.stock.food);
  c.stock.materials = Math.max(0, c.stock.materials);
  c.stock.credits = Math.max(0, c.stock.credits);
  c.rate = { food: c.stock.food - before.food, materials: c.stock.materials - before.materials, credits: c.stock.credits - before.credits };
  c.hour = absHour;
  return out;
}

/** Bring a set of colonies up to `toHour`, at most `cap` hours of catch-up (older history is skipped, not simulated). */
export function catchUp(cols: Colony[], toHour: number, raidersOf: (c: Colony) => Colony[], cap = RULES.catchUpHours): string[] {
  const out: string[] = [];
  if (!cols.length) return out;
  let from = Math.min(...cols.map((c) => c.hour));
  if (toHour - from > cap) { from = toHour - cap; for (const c of cols) if (c.hour < from) c.hour = from; }
  for (let hr = from + 1; hr <= toHour; hr++) {
    for (const c of cols) if (c.kind === 'camp' && c.hour < hr) out.push(...stepColony(c, hr));
    for (const c of cols) if (c.kind === 'city' && c.hour < hr) out.push(...stepColony(c, hr, { raiders: raidersOf(c) }));
  }
  return out;
}

/** What a resident of this role should be doing right now, for the NPC brains */
export type Directive = { goal: 'work' | 'gather' | 'rest' | 'stroll' | 'patrol' | 'curfew'; why: string };
export function directive(c: Colony, role: string, hourOfDay: number): Directive {
  const shift = shiftAt(hourOfDay);
  const guard = role === 'Guard' || role === 'Captain';
  if (guard) return c.threat > c.security ? { goal: 'patrol', why: 'raiders nearby: doubled patrols' } : { goal: 'patrol', why: 'on watch' };
  if (shift === 'night') return c.threat > 40 ? { goal: 'curfew', why: 'curfew: raiders about' } : { goal: 'rest', why: 'asleep' };
  if (c.stock.food < population(c) * 1.5 && (shift === 'morning' || shift === 'afternoon' || shift === 'market')) return { goal: 'gather', why: 'queueing for food at the market' };
  if (shift === 'market') return { goal: 'gather', why: 'at the market' };
  if (shift === 'evening') return { goal: c.morale < 35 ? 'rest' : 'gather', why: c.morale < 35 ? 'staying in: spirits are low' : 'at the tavern' };
  return { goal: 'work', why: 'at work' };
}

export function newColony(init: Pick<Colony, 'id' | 'name' | 'kind' | 'x' | 'z' | 'r' | 'pop'> & { camp?: CampKind; hour: number }): Colony {
  const c: Colony = {
    ...init,
    stock: { food: 0, materials: 0, credits: 0 },
    morale: 55, security: 0, threat: 0, log: [], rate: { food: 0, materials: 0, credits: 0 },
  };
  const p = population(c);
  c.stock = c.kind === 'city' ? { food: p * 8, materials: p * 2, credits: p * 15 } : { food: p * 3, materials: 0, credits: 0 };
  c.security = c.kind === 'city' ? computeSecurity(c) : 0;
  return c;
}
