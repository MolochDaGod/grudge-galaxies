/* Grudge Galaxies: what a "+" skill point does. One file, used by the codex page, its tests and (next) the game.
 * It sits on top of src/combat/math.ts: attributes and gear still give power, crit, dodge and armour there;
 * skill points from professions are added here. Every rate in the codex comes from this file. */
const SKILLMATH = (() => {
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const CAP = 300;
  /** effective points: 1-100 count in full, 101-200 count half, 201-300 count a quarter */
  const eff = s => s <= 100 ? s : s <= 200 ? 100 + (s - 100) / 2 : 150 + (Math.min(CAP, s) - 200) / 4;
  const Q = 0.0025, H = 0.005, T = 0.001; // quarter, half and tenth of a percent per effective point
  const LIM = { missMin: 0.02, missMax: 0.6, checkMin: 0.05, checkMax: 0.95, swing: 1, cast: 0.5, spareCrit: 0.08 };

  // ---- fights ----
  /** before the limits; spare accuracy below the 2% floor turns into critical chance */
  const rawMiss = o => 0.05 + 0.02 * (o.levelsBelow || 0) - (o.tactics || 0) + Q * (eff(o.def || 0) - eff(o.acc || 0));
  const miss = o => clamp(rawMiss(o), LIM.missMin, LIM.missMax);
  const spareCrit = o => clamp((LIM.missMin - rawMiss(o)) * 0.25, 0, LIM.spareCrit);
  const swing = (base, speed = 0, haste = 0) => Math.max(LIM.swing, base * (1 - Q * eff(speed)) / (1 + haste));
  const damageMul = pts => 1 + Q * eff(pts || 0);
  /** 6% a level, as in src/combat/math.ts */
  const levelMul = above => clamp(1 + 0.06 * above, 0.6, 1.4);
  const taken = toughness => 1 - Q * eff(toughness || 0);
  const avoid = pts => T * eff(pts || 0);
  /** the one contested roll for everything that isn't a hit: 50% when even, 2 points = 1% */
  const check = (mine, theirs) => clamp(0.5 + H * (mine - theirs), LIM.checkMin, LIM.checkMax);
  const state = (power, resist, base = 3, repeat = 0) => ({ chance: repeat > 2 ? 0 : check(eff(power), eff(resist)),
    seconds: repeat > 2 ? 0 : base * clamp(1 + H * (eff(power) - eff(resist)), 0.5, 1.5) * [1, 0.5, 0.25][repeat] });

  // ---- magica ----
  const castTime = (base, speed = 0, haste = 0) => base <= 0 ? 0 : Math.max(LIM.cast, base * (1 - Q * eff(speed)) / (1 + haste));
  const keepCast = (concentration, hitShare) => clamp(0.5 + H * eff(concentration) - hitShare, LIM.checkMin, LIM.checkMax);
  const STILL = 20;
  /** balance: +100 is all Omni, -100 is all Omen */
  const leanMul = (source, balance) => source === 'Omni' ? 1 + balance / 400 : source === 'Omen' ? 1.1 * (1 - balance / 400) : 1;
  const mindCost = (base, channeling = 0, balance = 100) => base * (1 - Q * eff(channeling)) * (Math.abs(balance) <= STILL ? 0.85 : 1);
  const backlash = (strain, control = 0, balance = -100) => balance >= -STILL ? 0 : clamp((strain - 20 - eff(control) / 2) / 100, 0, 0.5);

  // ---- hiding ----
  const MOVE = { still: 0.3, sneak: 1, run: 2 };
  const npcDetect = tier => 10 * tier;
  const spotted = o => clamp(check(o.detect, eff(o.veil || 0) + (o.invisible ? 40 : 0)) * MOVE[o.move || 'sneak'] * Math.max(0, 1 - (o.metres ?? 10) / 20), 0, 1);
  const castHeard = (silent, spellTier = 1) => clamp(0.6 - H * eff(silent) + 0.1 * spellTier, 0.05, 0.95);
  const opener = ambush => 1.5 + H * eff(ambush || 0);

  // ---- crafting ----
  const START = [['Botched', 15, 0.40], ['Fair', 60, 0.55], ['Good', 110, 0.65], ['Superb', Infinity, 0.72]];
  const assembly = (roll, skill) => START.find(([, top]) => roll + eff(skill) / 2 < top);
  const points = (experimentation, station = 0) => Math.floor(eff(experimentation) / 10) + station;
  const GRADES = [[900, 'Masterwork'], [750, 'Exceptional'], [550, 'Superior'], [400, 'Good'], [200, 'Common'], [0, 'Crude']];
  const grade = q => GRADES.find(([m]) => q >= m)[1];
  /** average result; resources 0-1000 is the schematic's weighted resource score and the ceiling */
  const craft = o => {
    let start = 0; for (let r = 1; r <= 100; r++) start += assembly(r, o.assembly || 0)[2] / 100;
    const ok = check(eff(o.experimentation || 0), o.complexity ?? 40), n = points(o.experimentation || 0, o.station || 0);
    const share = Math.min(1, start + n * (ok * 0.035 - (1 - ok) * 0.01)), q = Math.round(o.resources * share);
    return { start, points: n, success: ok, share, quality: q, grade: grade(q) };
  };
  const heal = (base, power, skill) => base * (1 + power / 300) * (1 + H * eff(skill || 0));

  // ---- ability budget ----
  /** damage a pure-damage ability may do, in weapon hits. Power Strike (6 s, 220%) and Headshot (14 s, 320%) set the line. */
  const budget = (cd, cast = 0) => 1 + 0.2 * Math.min(6, cd) + 0.125 * Math.max(0, Math.min(30, cd) - 6) + 0.5 * cast;

  // ---- what every modifier does ----
  const pc = v => (Math.round(v * 100) / 100) + '%';
  // [id, group, name, test, what a point does, short text for n points]
  const F = [
    ['text', 'Other', 'Unlocks', /^(Understand|Fresh Look)/, 'Not a number: you have it or you don\'t.', () => ''],
    ['aim', 'Combat', 'Aim and stance accuracy', /( aim|^aim|hit while moving|while standing|hit bonus|take cover|steadyaim)$/, '4 points = 1% fewer misses, but only while aiming, moving, standing, in cover or against creatures, as named.', n => pc(n / 4) + ' fewer misses'],
    ['acc', 'Combat', 'Accuracy', /^(?!casting).* accuracy$|^power boost$/, '4 points = 1% fewer misses with that weapon. Accuracy you no longer need becomes critical chance: every 4% to spare adds 1%, up to 8%.', n => pc(n / 4) + ' fewer misses'],
    ['speed', 'Combat', 'Attack speed', /^(unarmed|one-hand|two-hand|polearm|rifle|pistol|carbine|thrown|heavy .*|staff|orb|tome) speed$/, '4 points = 1% less time between attacks. Nothing attacks faster than once a second.', n => pc(n / 4) + ' faster'],
    ['dmg', 'Combat', 'Damage', /^(unarmed|staff|spell) damage$/, '4 points = 1% more damage.', n => pc(n / 4) + ' more damage'],
    ['tough', 'Combat', 'Toughness', /toughness$/, '4 points = 1% less damage taken while that weapon is in your hands.', n => pc(n / 4) + ' less damage taken'],
    ['def', 'Combat', 'Melee, ranged and magica defense', /^(melee defense|ranged defense|magica defense|group melee defense|group ranged defense|unarmed passive defense)$/, '4 points = attackers miss 1% more. Against magica the spell is resisted instead: half damage and no effect.', n => pc(n / 4) + ' more misses against you'],
    ['avoid', 'Combat', 'Dodge, block, counterattack', /^(dodge|block|counterattack)$/, '10 points = 1% chance to avoid a whole hit (or strike back). Dearer per point because it cancels everything. Dodge and block still stop at 30% and 40%.', n => pc(n / 10) + ' chance'],
    ['blockpc', 'Combat', 'Block chance', /^block chance$/, 'Already a percentage: 1 point = 1%.', n => pc(n) + ' chance'],
    ['sdef', 'Effects', 'Defense against states', /(blind|dizzy|stun|knockdown|intimidate|posture change (up|down)) defense$|^combat equilibrium$|^state resistance$/, '2 points = 1% less chance that the state lands, and 1% less time if it does.', n => pc(n / 2) + ' less likely'],
    ['spow', 'Effects', 'Strength of shouts and states', /^(taunt|warcry|intimidate|berserk|volley)$/, '2 points = 1% more chance to land, and 1% longer.', n => pc(n / 2) + ' more likely'],
    ['cobd', 'Combat', 'Center-of-Being duration', /^center-of-being duration/, '1 point = 1 second in the stance.', n => n + ' s longer'],
    ['cobe', 'Combat', 'Center-of-Being efficacy', /center-of-being efficacy$/, '4 points = attackers miss 1% more while the stance holds.', n => pc(n / 4) + ' more misses against you'],
    ['med', 'Combat', 'Meditate', /^meditate$/, '1 point = pools recover 1% faster while meditating.', n => pc(n) + ' faster recovery'],
    ['cacc', 'Magica', 'Casting accuracy', /^casting accuracy$/, '4 points = spells are resisted 1% less. Also the strength of any state the spell carries.', n => pc(n / 4) + ' fewer resists'],
    ['cspd', 'Magica', 'Casting speed', /^casting speed$/, '4 points = 1% shorter cast. No cast is shorter than half a second.', n => pc(n / 4) + ' shorter casts'],
    ['conc', 'Magica', 'Concentration', /^concentration$/, '2 points = 1% more chance to keep casting when hit. You lose the share of Health the hit took.', n => pc(n / 2) + ' steadier'],
    ['src', 'Magica', 'Omni and Omen power', /^(omni|omen) power$/, '4 points = 1% more damage, healing and shielding from that source.', n => pc(n / 4) + ' stronger'],
    ['strain', 'Magica', 'Strain control', /^strain control$/, '2 points = 1 more Strain you can carry before Omen spells can backlash.', n => n / 2 + ' more Strain held'],
    ['chan', 'Magica', 'Channeling', /^channeling$/, '4 points = spells cost 1% less Mind.', n => pc(n / 4) + ' cheaper spells'],
    ['mind', 'Magica', 'Mind', /^mind$/, 'Flat: 1 point = 1 Mind.', n => n + ' Mind'],
    ['mreg', 'Magica', 'Mind regeneration', /^mind regeneration$/, '1 point = Mind returns 1% faster.', n => pc(n) + ' faster Mind'],
    ['dur', 'Magica', 'Spell duration', /^spell duration$/, '2 points = effects last 1% longer.', n => pc(n / 2) + ' longer'],
    ['form', 'Magica', 'Form mastery', /^form mastery$/, '2 points = a form\'s bonuses are 1% bigger.', n => pc(n / 2) + ' stronger forms'],
    ['cons', 'Magica', 'Construct power', /^construct power$/, '2 points = woven constructs have 1% more Health and damage.', n => pc(n / 2) + ' stronger constructs'],
    ['weave', 'Magica', 'Weaving', /^weaving$/, '2 points = threads heal, shield and bind for 1% more.', n => pc(n / 2) + ' stronger threads'],
    ['veil', 'Stealth', 'Hiding', /^(veil|camouflage|mask scent|rifle concealment chance|feign death)$/, '2 points = 1% less chance a second to be noticed (or to have a faked death seen through).', n => pc(n / 2) + ' harder to notice'],
    ['silent', 'Stealth', 'Silent casting', /^silent casting$/, '2 points = 1% less chance that casting breaks your cover.', n => pc(n / 2) + ' quieter casts'],
    ['ambush', 'Stealth', 'Ambush', /^ambush$/, '2 points = 1% more damage on the first hit from hiding, on top of the basic 150%.', n => pc(n / 2) + ' bigger opener'],
    ['alert', 'Stealth', 'Alert and tracking', /^alert$|^seeker bot|^rescue$/, '2 points = 1% more chance to notice, find, track or reach someone. Seeker speed: 1% quicker.', n => pc(n / 2) + ' better'],
    ['locks', 'Underworld', 'Locks, slicing and pockets', /^(lockpicking|slicing|pickpocket)$/, '2 points = 1% more chance. Even against the lock or the mark is 50%.', n => pc(n / 2) + ' more success'],
    ['contra', 'Underworld', 'Contraband', /^contraband$/, '2 points = 1% less chance that a patrol finds your cargo.', n => pc(n / 2) + ' fewer finds'],
    ['contacts', 'Underworld', 'Underworld contacts', /^underworld contacts$/, '2 points = 1% better prices from fences and smuggling runs.', n => pc(n / 2) + ' better prices'],
    ['asm', 'Crafting', 'Assembly', /assembly$|^(weapon|power) systems$/, 'Half your points are added to the d100 assembly roll, which sets the starting quality (40%, 55%, 65% or 72% of your resources).', n => n / 2 + ' on the roll'],
    ['exp', 'Crafting', 'Experimentation', /experimentation$/, '10 points = 1 experimentation point to spend. Each success adds 3.5% quality, each failure loses 1%.', n => n / 10 + ' experiment point' + (n === 10 ? '' : 's')],
    ['cust', 'Crafting', 'Customization', /customization$/, '1 point = 1 more colour on the palette (255 is all of them).', n => n + ' colours'],
    ['reng', 'Crafting', 'Reverse engineering', /^reverse engineering$/, '1 point = take apart one tier higher.', n => n + ' tier' + (n === 1 ? '' : 's')],
    ['healr', 'Healing', 'Healing range', /^healing range$/, '10 points = 1 m more reach.', n => n / 10 + ' m more reach'],
    ['healspd', 'Healing', 'Healing speed', /^healing .*speed$/, '2 points = 1% shorter wait between heals.', n => pc(n / 2) + ' shorter wait'],
    ['healamt', 'Healing', 'Healing', /^healing |^combat healing|^combat medic/, '2 points = heal (or poison, for a Combat Medic) 1% more.', n => pc(n / 2) + ' stronger'],
    ['gather', 'Outdoors', 'Gathering', /^(surveying|foraging|medical foraging|creature harvesting|dna harvesting)$/, '2 points = 1% more units and a better chance at the top grade.', n => pc(n / 2) + ' more'],
    ['trap', 'Outdoors', 'Traps, camps and creatures', /^(trapping|camp|creature knowledge|tame .*)$/, '2 points = 1% more chance to trap, tame or read a creature; a camp heals 1% more. Tame level: the highest level you can keep.', n => pc(n / 2) + ' better'],
    ['move', 'Outdoors', 'Movement', /(slope move|burst run)$/, '2 points = 1% less slowdown on slopes, or a 1% longer burst.', n => pc(n / 2) + ' better'],
    ['count', 'Trade & social', 'Counts and limits', /^(manage vendor|vendor item limit|keep creature|hair|face|body|markings|city management|bounty mission level|shop sign|stored pets)$/, 'A plain count: 1 point = one more vendor, item slot, pet, style set, city rank or mission level.', n => n + ' more'],
    ['trade', 'Trade & social', 'Advertising and hiring', /^(advertising|hiring)$/, '2 points = 1% more walk-in buyers, or 1% lower wages.', n => pc(n / 2) + ' better'],
  ];
  const FAMILIES = F.map(([id, group, name, test, rule, show]) => ({ id, group, name, test, rule, show }));
  const parse = perk => { const m = /^\+?([\d.]+)%? (.+)$/.exec(perk); return m ? { n: +m[1], name: m[2] } : { n: 0, name: perk }; };
  const family = name => FAMILIES.find(f => f.test.test(name));
  const perkText = perk => { const p = parse(perk), f = family(p.name); return f ? f.show(p.n) : ''; };

  /** add up the perks of a list of boxes */
  const total = boxes => { const t = {}; for (const b of boxes) for (const k of b.pk || []) { const p = parse(k); if (p.n) t[p.name] = (t[p.name] || 0) + p.n; } return t; };

  /** average damage a second over a fight, one second of thinking at a time: abilities when ready, basic attacks between */
  const fight = o => {
    const E = { weapon: 98.7, power: 120, crit: 0.1, critDmg: 1.6, armour: 90, resist: 42, def: 36, dodge: 0.04, level: 15, seconds: 60, ...o.env };
    const t = o.mods, W = o.weapon, magica = !!W.cast; let time = 0, dmg = 0, strain = 0, bal = o.balance ?? 0, shield = 0, casts = 0, idle = 0;
    const MAX = (E.pool ?? 400) + (magica ? t.mind || 0 : 0), regen = MAX * 0.012 * (1 + eff(magica ? t['mind regeneration'] || 0 : 0) / 100); let pool = MAX;
    const price = (cost) => magica ? mindCost(cost, t.channeling, bal) : cost;
    const acc = magica ? t['casting accuracy'] || 0 : t[W.skill + ' accuracy'] || 0, m = { acc, def: E.def };
    const crit = E.crit + spareCrit(m), mit = (magica ? E.resist : E.armour); const red = 1 - mit / (mit + 280 + 22 * E.level);
    const land = magica ? 1 - miss(m) / 2 : (1 - miss(m)) * (1 - E.dodge);
    const unit = E.weapon * (1 + E.power / 100) * (1 + crit * (E.critDmg - 1)) * red * land;
    const ready = {}; const abil = [...o.abilities].sort((a, b) => b.cd - a.cd);
    let first = o.opener ? opener(t.ambush || 0) : 1;
    let vent = 0;
    while (time < E.seconds) {
      if (o.ground && strain > 45 && vent <= time) { strain = Math.max(0, strain - 60); vent = time + 20; const dt = castTime(2, t['casting speed']); pool = Math.min(MAX, pool + regen * dt); time += dt; continue; }
      const a = abil.find(x => (ready[x.name] || 0) <= time && pool >= price(x.cost)) || null;
      // out of Mind: wait a second for it to come back, as a player would have to
      if (!a && magica && pool < price(W.cost)) { pool = Math.min(MAX, pool + regen); strain = Math.max(0, strain - 2); time += 1; idle += 1; continue; }
      const src = a ? a.source : W.source, base = a ? a.cast || 0 : W.cast || 0;
      const dt = a ? Math.max(1, castTime(base, t['casting speed'])) : magica ? Math.max(1, castTime(W.cast, t['casting speed'])) : swing(W.base, t[W.skill + ' speed']);
      const size = a ? a.mult : magica ? W.mult : W.base / 2;
      const dm = magica || src === 'Omni' || src === 'Omen' ? damageMul(t['spell damage']) * damageMul(t[(src || '').toLowerCase() + ' power']) * leanMul(src, bal) : damageMul(t[W.skill + ' damage']);
      const real = price(a ? a.cost : W.cost || 0);
      const d = unit * size * dm * (a && a.construct ? 1 + H * eff(t['construct power'] || 0) : 1) * (o.form || 1) * first; first = 1; dmg += d; if (src === 'Omni') shield += d * 0.2;
      if (magica && o.follow !== false) { if (src === 'Omni') bal = clamp(bal + 6, -100, 100); if (src === 'Omen') { bal = clamp(bal - 6, -100, 100); casts += backlash(strain, t['strain control'], bal); strain = clamp(strain + 6, 0, 100); } }
      if (a) ready[a.name] = time + a.cd; pool = Math.min(MAX, pool - real + regen * dt);
      strain = Math.max(0, strain - 2 * dt); time += dt;
    }
    return { dps: dmg / time, shield: shield / time, backlashes: casts, idle, left: pool, miss: miss(m), crit };
  };
  return { CAP, LIM, eff, rawMiss, miss, spareCrit, swing, damageMul, levelMul, taken, avoid, check, state, castTime, keepCast, STILL, leanMul, mindCost, backlash, MOVE, npcDetect, spotted, castHeard, opener, START, assembly, points, grade, craft, heal, budget, FAMILIES, family, parse, perkText, total, fight };
})();
if (typeof module !== 'undefined') module.exports = SKILLMATH;
