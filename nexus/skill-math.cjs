/* Grudge Galaxies: what a "+" skill point does, on the rules the original skill-box MMO used. One file, used by the codex page,
 * its tests and (next) the game. Checked against the open-source Core3 combat code: hit = 66 + (accuracy - defense) / 2,
 * weapon speed and toughness are straight percentages, a second is the fastest attack, defense stops counting at 125. */
const SKILLMATH = (() => {
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), pct = v => v / 100;
  const LIM = { hitMin: 0.05, hitMax: 1, checkMin: 0.05, checkMax: 0.95, swing: 1, cast: 1, defense: 125, toughness: 75, cheaper: 50, skillPoints: 250 };
  const POINTS = { starter: [15, 2, 3, 4, 5, 6], elite: [6, 5, 4, 3, 2, 1] };

  // ---- fights ----
  const hit = (accuracy = 0, defense = 0) => clamp(pct(66 + (accuracy - Math.min(LIM.defense, defense)) / 2), LIM.hitMin, LIM.hitMax);
  const swing = (base, speed = 0) => Math.max(LIM.swing, base * (1 - pct(speed)));
  const taken = (toughness = 0) => 1 - pct(Math.min(LIM.toughness, toughness));
  /** dodge, block or counterattack, rolled after a hit: d500 + accuracy against d200 + the skill */
  const evade = (skill = 0, accuracy = 0) => skill ? clamp((100 + skill - accuracy) / 500, 0, 0.75) : 0;
  /** a state lands on strength - two thirds of the defense against it */
  const state = (strength, defense = 0) => clamp(pct(strength - defense / 1.5), 0, LIM.checkMax);
  /** everything that isn't a hit: even is 50%, 1 point is 1% */
  const check = (mine, theirs) => clamp(0.5 + pct(mine - theirs), LIM.checkMin, LIM.checkMax);

  // ---- magica ----
  const castTime = (base, speed = 0) => base <= 0 ? 0 : Math.max(LIM.cast, base * (1 - pct(speed)));
  const keepCast = (concentration, hitShare) => clamp(0.5 + pct(concentration) - hitShare, LIM.checkMin, LIM.checkMax);
  const power = (spellDamage = 0, sourcePower = 0) => 1 + pct(spellDamage + sourcePower);
  /** Omen hits harder and leaves Strain; Omni gives 20% of its damage back as a shield */
  const sourceMul = source => source === 'Omen' ? 1.1 : 1;
  const mindCost = (base, channeling = 0) => base * (1 - pct(Math.min(LIM.cheaper, channeling)));
  const backlash = (strain, control = 0) => clamp(pct(strain - 20 - control), 0, 0.5);

  // ---- hiding ----
  const MOVE = { still: 0.5, sneak: 1, run: 2 };
  const npcSenses = tier => 10 * tier;
  /** one look every 3 seconds */
  const spotted = o => clamp(check(o.senses, (o.hiding || 0) + (o.invisible ? 40 : 0)) * MOVE[o.move || 'sneak'] * Math.max(0, 1 - (o.metres ?? 10) / 20), 0, 1);
  const castHeard = silent => clamp(0.7 - pct(silent), LIM.checkMin, LIM.checkMax);
  const opener = (ambush = 0) => 1.5 + pct(ambush);

  // ---- crafting ----
  const START = [['Botched', 30, 0.40], ['Fair', 100, 0.55], ['Good', 150, 0.65], ['Superb', Infinity, 0.72]];
  const assembly = (roll, skill) => START.find(([, top]) => roll + skill < top);
  const points = (experimentation, station = 0) => Math.floor(experimentation / 10) + station;
  const GRADES = [[900, 'Masterwork'], [750, 'Exceptional'], [550, 'Superior'], [400, 'Good'], [200, 'Common'], [0, 'Crude']];
  const grade = q => GRADES.find(([m]) => q >= m)[1];
  /** average result; resources 0-1000 is the schematic's weighted resource score and the ceiling */
  const craft = o => {
    let start = 0; for (let r = 1; r <= 100; r++) start += assembly(r, o.assembly || 0)[2] / 100;
    const ok = check(o.experimentation || 0, o.complexity ?? 40), n = points(o.experimentation || 0, o.station || 0);
    const share = Math.min(1, start + n * (ok * 0.03 - (1 - ok) * 0.01)), q = Math.round(o.resources * share);
    return { start, points: n, success: ok, share, quality: q, grade: grade(q) };
  };
  const charge = quality => Math.floor(quality / 10);
  const sourceEffect = (quality, attunement = 0) => quality / 10000 * (1 + pct(attunement));
  const heal = (base, skill = 0) => base * (1 + pct(skill));

  // ---- folding ----
  const foldRange = (base, folding = 0) => base * (1 + pct(folding));
  const foldMiss = (metres, folding = 0) => metres * 0.05 * Math.max(0, 1 - pct(folding));

  // ---- ability budget ----
  /** damage a pure-damage ability may do, in weapon hits. Power Strike (6 s, 220%) and Headshot (14 s, 320%) set the line. */
  const budget = (cd, cast = 0) => 1 + 0.2 * Math.min(6, cd) + 0.125 * Math.max(0, Math.min(30, cd) - 6) + 0.5 * cast;

  // ---- what every modifier does ----
  // [id, group, name, test, what a point does]
  const F = [
    ['text', 'Other', 'Unlocks', /^(Understand|Fresh Look)/, 'Not a number: you have it or you don\'t.'],
    ['aim', 'Combat', 'Aim and stance accuracy', /( aim|^aim|hit while moving|while standing|hit bonus|take cover|steadyaim)$/, '2 points = 1% more hits, only while aiming, moving, standing, in cover or against creatures, as named.'],
    ['acc', 'Combat', 'Accuracy', /^(?!casting).* accuracy$|^power boost$/, '2 points = 1% more hits with that weapon.'],
    ['speed', 'Combat', 'Attack speed', /^(unarmed|one-hand|two-hand|polearm|rifle|pistol|carbine|thrown|heavy .*|staff|orb|tome) speed$/, '1 point = 1% faster with that weapon. Nothing attacks faster than once a second.'],
    ['udmg', 'Combat', 'Unarmed damage', /^unarmed damage$/, '4 points = 1 more damage on every unarmed hit.'],
    ['dmg', 'Combat', 'Spell and staff damage', /^(staff|spell) damage$/, '1 point = 1% more damage.'],
    ['tough', 'Combat', 'Toughness', /toughness$/, '1 point = 1% less damage taken while that weapon is in your hands. 75 at most.'],
    ['def', 'Combat', 'Melee, ranged and magica defense', /^(melee defense|ranged defense|magica defense|group melee defense|group ranged defense)$/, '2 points = 1% fewer hits on you. Nothing counts past 125. Magica that fails to hit is resisted: half damage, no effect.'],
    ['avoid', 'Combat', 'Dodge, block, counterattack', /^(dodge|block|counterattack|unarmed passive defense)$/, 'A second chance after you are hit. 5 points = 1% more, weighed against the attacker\'s accuracy.'],
    ['blockpc', 'Combat', 'Block chance', /^block chance$/, '1 point = 1% chance.'],
    ['sdef', 'Effects', 'Defense against states', /(blind|dizzy|stun|knockdown|intimidate|posture change (up|down)) defense$|^combat equilibrium$|^state resistance$/, '3 points = 2% less chance that the state lands.'],
    ['spow', 'Effects', 'Strength of shouts', /^(taunt|warcry|intimidate|berserk|volley)$/, '1 point = 1% more chance to land.'],
    ['cobd', 'Combat', 'Center-of-Being duration', /^center-of-being duration/, '1 point = 1 second in the stance.'],
    ['cobe', 'Combat', 'Center-of-Being efficacy', /center-of-being efficacy$/, 'Added to your dodge, block or counterattack while the stance holds.'],
    ['med', 'Combat', 'Meditate', /^meditate$/, '1 point = pools recover 1% faster while meditating.'],
    ['cacc', 'Magica', 'Casting accuracy', /^casting accuracy$/, '2 points = 1% fewer resisted spells.'],
    ['cspd', 'Magica', 'Casting speed', /^casting speed$/, '1 point = 1% shorter cast. No cast is shorter than a second.'],
    ['conc', 'Magica', 'Concentration', /^concentration$/, '1 point = 1% more chance to keep casting when hit.'],
    ['src', 'Magica', 'Omni and Omen power', /^(omni|omen) power$/, '1 point = 1% more damage, healing and shielding from that source.'],
    ['strain', 'Magica', 'Strain control', /^strain control$/, '1 point = 1 more Strain you can carry before Omen spells can backlash.'],
    ['chan', 'Magica', 'Channeling', /^channeling$/, '1 point = spells cost 1% less Mind. 50 at most.'],
    ['mind', 'Magica', 'Mind', /^mind$/, '1 point = 1 Mind.'],
    ['mreg', 'Magica', 'Mind regeneration', /^mind regeneration$/, '1 point = Mind returns 1% faster.'],
    ['dur', 'Magica', 'Spell duration', /^spell duration$/, '1 point = effects last 1% longer.'],
    ['form', 'Magica', 'Form mastery', /^form mastery$/, '1 point = a form\'s bonuses are 1% bigger.'],
    ['cons', 'Magica', 'Construct power', /^construct power$/, '1 point = woven constructs have 1% more Health and damage.'],
    ['weave', 'Magica', 'Weaving', /^weaving$/, '1 point = threads heal, shield and bind 1% more.'],
    ['fold', 'Magica', 'Folding', /^folding$/, '1 point = 1% more distance, and you land 1% closer to where you meant to.'],
    ['mass', 'Magica', 'Passengers', /^passengers$/, '1 point = 1 more person you can fold at once.'],
    ['veil', 'Stealth', 'Hiding', /^(veil|camouflage|mask scent|rifle concealment chance|feign death)$/, '1 point = 1% less chance to be noticed (or to have a faked death seen through).'],
    ['silent', 'Stealth', 'Silent casting', /^silent casting$/, '1 point = 1% less chance that casting breaks your cover.'],
    ['ambush', 'Stealth', 'Ambush', /^ambush$/, '1 point = 1% more damage on the first hit from hiding.'],
    ['mimic', 'Stealth', 'Mimicry', /^mimicry$/, '1 point = 1% less chance that someone sees through a borrowed face, scent or voice.'],
    ['alert', 'Stealth', 'Alert and tracking', /^alert$|^seeker bot|^rescue$/, '1 point = 1% better at noticing, finding, tracking or reaching someone.'],
    ['locks', 'Underworld', 'Locks, slicing and pockets', /^(lockpicking|slicing|pickpocket)$/, '1 point = 1% more chance.'],
    ['contra', 'Underworld', 'Contraband', /^contraband$/, '1 point = 1% less chance that a patrol finds your cargo.'],
    ['contacts', 'Underworld', 'Underworld contacts', /^underworld contacts$/, '1 point = 1% better prices from fences and smuggling runs.'],
    ['asm', 'Crafting', 'Assembly', /assembly$|^(weapon|power) systems$|^shields$/, '1 point = 1 more on the assembly roll, which sets the starting quality.'],
    ['exp', 'Crafting', 'Experimentation', /experimentation$/, '10 points = 1 experimentation point to spend on quality.'],
    ['attune', 'Crafting', 'Attunement', /^attunement$/, '1 point = the source in a magica item you make is 1% stronger.'],
    ['cust', 'Crafting', 'Customization', /customization$/, '1 point = 1 more color on the palette.'],
    ['reng', 'Crafting', 'Reverse engineering', /^reverse engineering$/, '1 point = take apart one tier higher.'],
    ['healr', 'Healing', 'Healing range', /^healing range$/, '10 points = 1 m more reach.'],
    ['healspd', 'Healing', 'Healing speed', /^healing .*speed$/, '1 point = 1% shorter wait between heals.'],
    ['healamt', 'Healing', 'Healing', /^healing |^combat healing|^combat medic/, '1 point = heal (or poison, for a Combat Medic) 1% more.'],
    ['gather', 'Outdoors', 'Gathering', /^(surveying|foraging|medical foraging|creature harvesting|dna harvesting)$/, '1 point = 1% more units and a better chance at the top grade.'],
    ['trap', 'Outdoors', 'Traps, camps and creatures', /^(trapping|camp|creature knowledge|tame .*)$/, '1 point = 1% more chance to trap, tame or read a creature; a camp heals 1% more. Tame level: the highest level you can keep.'],
    ['move', 'Outdoors', 'Movement', /(slope move|burst run)$/, '1 point = 1% less slowdown on slopes, or a 1% longer burst.'],
    ['count', 'Trade & social', 'Counts and limits', /^(manage vendor|vendor item limit|keep creature|hair|face|body|markings|city management|bounty mission level|shop sign|stored pets|anchor stars)$/, '1 point = one more: vendor, item slot, pet, style set, city rank, mission level, Anchor Star.'],
    ['trade', 'Trade & social', 'Advertising and hiring', /^(advertising|hiring)$/, '1 point = 1% more walk-in buyers, or 1% lower wages.'],
  ];
  const FAMILIES = F.map(([id, group, name, test, rule]) => ({ id, group, name, test, rule }));
  const parse = perk => { const m = /^\+?([\d.]+)%? (.+)$/.exec(perk); return m ? { n: +m[1], name: m[2] } : { n: 0, name: perk }; };
  const family = name => FAMILIES.find(f => f.test.test(name));
  const total = boxes => { const t = {}; for (const b of boxes) for (const k of b.pk || []) { const p = parse(k); if (p.n) t[p.name] = (t[p.name] || 0) + p.n; } return t; };

  /** average damage a second over a fight: abilities when ready and affordable, basic attacks between */
  const WEAPONS = { unarmed: 3, 'one-hand': 3, 'two-hand': 4.5, polearm: 4, pistol: 3, carbine: 3.5, rifle: 5 };
  /** slow weapons hit harder, but not in full proportion: they gain the most once speed brings every weapon to a second */
  const bulk = w => (WEAPONS[w] / 3) ** 0.7;
  const fight = o => {
    const E = { weapon: 98.7, might: 120, crit: 0.1, critDmg: 1.6, cut: 0.13, def: 36, seconds: 60, ...o.env };
    const t = o.mods, W = o.weapon, magica = !!W.cast; let time = 0, dmg = 0, strain = 0, shield = 0, backlashes = 0, idle = 0, vent = 0;
    const MAX = (E.pool ?? 400) + (magica ? t.mind || 0 : 0), regen = MAX * 0.012 * (1 + pct(magica ? t['mind regeneration'] || 0 : 0)); let pool = MAX;
    const price = cost => magica ? mindCost(cost, t.channeling) : cost;
    const lands = hit(magica ? t['casting accuracy'] : t[W.skill + ' accuracy'], E.def), land = magica ? (1 + lands) / 2 : lands;
    const base = E.weapon + (magica ? 0 : (t[W.skill + ' damage'] || 0) / 4);
    const unit = base * (1 + pct(E.might)) * (1 + E.crit * (E.critDmg - 1)) * (1 - E.cut) * land;
    const ready = {}, abil = [...o.abilities].sort((a, b) => b.cd - a.cd); let first = o.opener ? opener(t.ambush) : 1;
    while (time < E.seconds) {
      if (o.ground && strain > 45 && vent <= time) { strain = Math.max(0, strain - 60); vent = time + 20; const dt = castTime(2, t['casting speed']); pool = Math.min(MAX, pool + regen * dt); time += dt; continue; }
      const a = abil.find(x => (ready[x.name] || 0) <= time && pool >= price(x.cost)) || null;
      if (!a && magica && pool < price(W.cost)) { pool = Math.min(MAX, pool + regen); strain = Math.max(0, strain - 2); time += 1; idle += 1; continue; }
      const src = a ? a.source : W.source, star = src === 'Omni' || src === 'Omen';
      const dt = a ? Math.max(1, castTime(a.cast, t['casting speed'])) : magica ? castTime(W.cast, t['casting speed']) : swing(WEAPONS[W.skill], t[W.skill + ' speed']);
      const size = a ? a.mult : magica ? W.mult : bulk(W.skill);
      const dm = magica || star ? power(t['spell damage'], star ? t[src.toLowerCase() + ' power'] : 0) * sourceMul(src) : 1;
      const d = unit * size * dm * (a && a.construct ? 1 + pct(t['construct power'] || 0) : 1) * (o.form || 1) * first; first = 1; dmg += d; if (src === 'Omni') shield += d * 0.2;
      if (magica && src === 'Omen') { backlashes += backlash(strain, t['strain control']); strain = clamp(strain + 6, 0, 100); }
      if (a) ready[a.name] = time + a.cd; pool = Math.min(MAX, pool - price(a ? a.cost : W.cost || 0) + regen * dt);
      strain = Math.max(0, strain - 2 * dt); time += dt;
    }
    return { dps: dmg / time, shield: shield / time, backlashes, idle, left: pool, hit: lands };
  };
  return { LIM, POINTS, hit, swing, taken, evade, state, check, castTime, keepCast, power, sourceMul, mindCost, backlash, MOVE, npcSenses, spotted, castHeard, opener, START, assembly, points, grade, craft, charge, sourceEffect, heal, foldRange, foldMiss, budget, FAMILIES, family, parse, total, WEAPONS, bulk, fight };
})();
if (typeof module !== 'undefined') module.exports = SKILLMATH;
