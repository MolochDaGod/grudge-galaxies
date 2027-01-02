/* The profession data added in January 2027: Thief, Invoker and Formweaver, the reworked Smuggler, second routes into
 * elite professions, and what low-level magica can be crafted. build.mjs merges this into data.json. */
// ability: name: [source, pool, cost, cast s, cooldown s, damage in weapon hits (0 = none), what it does]
// source: Omni, Omen, Body (muscle, blades and guns), Craft
const ABILITIES = {
  // ---- Thief ----
  'Cheap Shot': ['Body', 'Action', 40, 0, 8, 1.6, 'A dirty punch. Dazes for 2 s; from hiding it uses your Ambush bonus.'],
  'Pick Pocket': ['Body', 'Action', 20, 1, 20, 0, 'Lift credits or a small item from a creature or NPC that hasn\'t noticed you. Players can\'t be robbed.'],
  'Pick Lock': ['Body', 'Action', 20, 3, 0, 0, 'Open locked doors, chests and crates.'],
  'Quick Hack': ['Body', 'Action', 20, 4, 30, 0, 'Break into doors, cameras and terminals up to tier 4. Pays half what a Smuggler\'s slice does. A failed hack sets off the alarm.'],
  'Fade': ['Omen', 'Mind', 40, 0, 20, 0, 'Turn invisible: +40 to hiding, for 6 Mind a second. Striking ends it. Out of combat only.'],
  'Hush': ['Omen', 'Mind', 35, 0, 18, 0, 'Silence one target for 3 s. It can\'t cast, call for help or raise an alarm. Can be cast while hidden.'],
  'Borrowed Light': ['Omni', 'Mind', 50, 1, 30, 0, 'Bend light around an ally for 10 s: they get your hiding bonus. Can be cast while hidden.'],
  'Throw Shadow': ['Omen', 'Mind', 45, 0, 25, 0, 'A shadow of you walks up to 20 m away and every enemy watches it for 6 s. Can be cast while hidden.'],
  'Umbral Walk': ['Omen', 'Mind', 60, 0, 45, 0, 'For 8 s running counts as sneaking, and you slip between people without touching them.'],
  'Throat Jab': ['Body', 'Action', 35, 0, 12, 1.4, 'Unarmed strike that interrupts a cast and silences for 2 s.'],
  'Kidney Cut': ['Body', 'Action', 50, 0, 10, 2.6, 'Knife wound that bleeds the damage out over 8 s. From behind, +20%.'],
  'Wrist Lock': ['Body', 'Action', 45, 0, 20, 1.5, 'Unarmed hold that disarms for 4 s. Bosses drop 20% damage instead.'],
  'Quiet End': ['Body', 'Action', 80, 0, 15, 3.3, 'Knife finisher. Against a target under 35% Health that dies to it, you go straight back into hiding.'],
  'Coat Shot': ['Body', 'Action', 50, 0, 8, 2.3, 'Fire a pistol through your coat. The first one from hiding doesn\'t reveal you.'],
  'Leg It': ['Body', 'Action', 45, 0, 18, 1.5, 'Shoot and tumble back 8 m, clearing slows and roots.'],
  'Flash Round': ['Omni', 'Action', 50, 0, 20, 1.2, 'Pistol round loaded with starlight: blinds everyone within 4 m of the target for 3 s.'],
  'Last Word': ['Body', 'Action', 80, 0, 16, 3.4, 'Point-blank pistol shot. Resets if it kills.'],
  'Hidden Pocket': ['Body', 'None', 0, 0, 0, 0, 'Passive. Two bag slots never show up on a scan.'],
  'Hotwire': ['Body', 'Action', 30, 5, 120, 0, 'Start a locked vehicle, loader, turret or work bot up to tier 4 and use it for 10 minutes. It counts as stolen: patrols are 20 points harder to pass. Players\' own vehicles can\'t be taken.'],
  'Mix Smoke Vial': ['Craft', 'None', 0, 0, 0, 0, 'Learn the Smoke Vial and Lock Charm recipes.'],
  'Bluff Patrol': ['Body', 'Action', 30, 0, 60, 0, 'Talk your way out after a patrol finds your cargo: one more Contraband check.'],
  'Dead Drop': ['Body', 'None', 0, 3, 600, 0, 'Leave cargo in a hidden cache. It arrives at a fence in another town without you carrying it.'],
  'Clean Getaway': ['Omen', 'Mind', 90, 0, 120, 0, 'Leave combat at once, drop every harmful effect, and vanish for 6 s leaving a shadow that enemies chase.'],
  // ---- Smuggler (new) ----
  'Ditch Tail': ['Body', 'Action', 50, 0, 60, 0, 'Lose every pursuer and tracker on you, seeker bots included.'],
  'Call a Fence': ['Body', 'None', 0, 3, 900, 0, 'A fence meets you anywhere outside a city for 2 minutes and buys contraband at contact prices.'],
  'False Manifest': ['Craft', 'None', 0, 5, 1800, 0, 'Forge papers: the next 3 scans see ordinary cargo unless the patrol beats your Contraband by 20.'],
  'Ghost Run': ['Omen', 'Mind', 80, 2, 600, 0, 'Hide your ship or mount and everyone aboard for 60 s.'],
  'Cut Spice': ['Craft', 'None', 0, 0, 0, 0, 'Stretch a batch of spice into 50% more doses at 20% less strength.'],
  'Signature Blend': ['Craft', 'None', 0, 0, 0, 0, 'Name your own spice and choose which two bonuses it gives.'],
  'Called Favor': ['Body', 'None', 0, 2, 1800, 0, 'Your contacts bail you out: clears one bounty or customs fine, or brings two hired guns for 60 s.'],
  // ---- Invoker ----
  'Omni Spark': ['Omni', 'Mind', 8, 1.5, 0, 0.3, 'A bolt of starlight. 20% of Omni damage becomes a shield on you.'],
  'Omen Dart': ['Omen', 'Mind', 6, 1.5, 0, 0.3, 'A splinter of the dark between stars. Omen spells hit 10% harder and leave Strain.'],
  'Kindle': ['Omni', 'Mind', 20, 0, 30, 0, 'Hang a small star over your head for 5 minutes. It lights the dark and shows hidden things within 10 m.'],
  'Ground': ['Body', 'Action', 40, 2, 20, 0, 'Put a hand to the ground and let 60 Strain run out.'],
  'Sunlance': ['Omni', 'Mind', 45, 1.5, 8, 1.1, 'A spear of light that goes through everything in a 25 m line.'],
  'Halo': ['Omni', 'Mind', 50, 0, 18, 0, 'Shield an ally for 20% of their Health for 10 s. The Omni power bonus makes it bigger.'],
  'Gravity Well': ['Omni', 'Mind', 60, 1, 20, 0.8, 'Pull every enemy within 8 m to one point and slow them 40% for 4 s.'],
  'Daybreak': ['Omni', 'Mind', 80, 2, 30, 1.2, 'Dawn for a second: damage to enemies within 10 m, and allies heal for half of it.'],
  'Void Tether': ['Omen', 'Mind', 40, 1, 12, 1.0, 'A line of nothing between you: drains over 8 s and returns a third as Health.'],
  'Dread Whisper': ['Omen', 'Mind', 40, 0, 20, 0, 'Fear: the target flees for 3 s. Bosses deal 20% less damage for 6 s instead.'],
  'Hollow Star': ['Omen', 'Mind', 70, 1.5, 18, 1.1, 'A dead star hangs for 2 s, then falls in on itself. 6 m area.'],
  'Black Tide': ['Omen', 'Mind', 80, 2, 30, 1.2, 'A wave in front of you that strips 20% of armor and resist for 10 s.'],
  'Quicken': ['Body', 'Mind', 20, 0, 30, 0, 'Your next spell has no cast time.'],
  'Anchor': ['Omni', 'Mind', 30, 0, 45, 0, 'For 6 s nothing interrupts your casting and you can\'t be moved.'],
  'Fold Space': ['Omen', 'Mind', 45, 0, 20, 0, 'Step through a fold 15 m away. Allies can use it for 3 s.'],
  'Open Conduit': ['Omen', 'None', 0, 0, 60, 0, 'For 10 s spells cost Health in place of Mind, one for one.'],
  'Bind Vial': ['Craft', 'None', 0, 0, 0, 0, 'Learn the Spark Vial and Dread Vial recipes.'],
  'Read the Signs': ['Omen', 'Mind', 60, 5, 300, 0, 'Shows hidden things, ancient sites and the next world event within 300 m.'],
  'Charge Focus': ['Craft', 'Mind', 100, 3, 0, 0, 'Store one of your spells in a focus. Anyone can release it once.'],
  'Seal Relic': ['Craft', 'None', 0, 0, 0, 0, 'Learn the Relic Focus and Grounding Band recipes.'],
  'Syzygy': ['Omni', 'Mind', 120, 2, 90, 2.5, 'Omni and Omen line up: a strike on a 10 m area that counts as both sources: it shields you, hits 10% harder and clears all your Strain.'],
  // ---- Formweaver ----
  'Thread Lash': ['Omni', 'Mind', 7, 1.2, 0, 0.3, 'A whip of woven light, 12 m reach. In a form, your fists do this damage and cost nothing.'],
  'Knit': ['Omni', 'Mind', 45, 1.5, 6, 0, 'Close wounds: heal 12% of Health on you or an ally.'],
  'Stone Form': ['Body', 'Mind', 40, 0, 6, 0, 'Form. 10% less damage taken and no knockdowns; you move 15% slower.'],
  'Wind Form': ['Omni', 'Mind', 40, 0, 6, 0, 'Form. +10% movement, +10 dodge, no falling damage.'],
  'Beast Form': ['Body', 'Mind', 50, 0, 6, 0, 'Form. Claws: unarmed hits do 20% more and bleed.'],
  'Glass Form': ['Omni', 'Mind', 50, 0, 6, 0, 'Form. 8% of spell damage taken goes back to the caster.'],
  'Hollow Form': ['Omen', 'Mind', 60, 0, 6, 0, 'Form. Hits heal you for 5% of their damage; healing from others is halved.'],
  'Star Form': ['Omni', 'Mind', 70, 0, 6, 0, 'Form. Threads and constructs are 12% stronger and allies within 10 m see in the dark.'],
  'Rend': ['Body', 'Action', 50, 0, 8, 2.2, 'Tear at the target with whatever your form gives you: fists, claws, stone or glass.'],
  'Long Stitch': ['Omni', 'Mind', 45, 0, 8, 0, 'A thread that heals 14% of Health over 12 s. Jumps to the next hurt ally if its owner is full.'],
  'Snare Weave': ['Omni', 'Mind', 40, 1, 16, 0, 'Root everyone in a 5 m circle for 4 s.'],
  'Lifeline': ['Omni', 'Mind', 50, 0, 30, 0, 'Tie yourself to an ally for 15 s: the two of you share damage evenly.'],
  'Unravel': ['Omen', 'Mind', 50, 1, 16, 1.4, 'Pull the threads out of one enemy: damage, and two of its bonuses are gone.'],
  'Woven Blade': ['Omni', 'Mind', 60, 1, 24, 1.8, 'A blade that fights beside you for 16 s; the damage is spread over that time.'],
  'Hardlight Pane': ['Omni', 'Mind', 50, 0, 25, 0, 'A 6 m see-through wall. Stops shots from outside, not yours. Breaks at 40% of your Health.'],
  'Loomed Guardian': ['Omni', 'Mind', 90, 2, 60, 0, 'A guardian with half your Health that holds enemies for 30 s.'],
  'Skybridge': ['Omni', 'Mind', 60, 2, 60, 0, 'A bridge or stair up to 20 m long for 30 s. Anyone can walk on it.'],
  'Stitch Sigil': ['Craft', 'None', 0, 0, 0, 0, 'Learn the Ward Sigil and Thread Kit recipes.'],
  'Recut': ['Craft', 'None', 0, 10, 3600, 0, 'Move one bonus on a piece of clothing or armor to a different attribute.'],
  'Mold Mask': ['Craft', 'None', 0, 0, 0, 0, 'Learn the Form Mask recipe.'],
  'Weave Raiment': ['Craft', 'None', 0, 0, 0, 0, 'Learn the Woven Raiment recipe.'],
  // ---- Starweaver ----
  'Near Fold': ['Omni', 'Mind', 30, 0, 12, 0, 'Step to any spot you can see within 25 m. Breaks roots.'],
  'Anchor Star': ['Omni', 'Mind', 40, 3, 60, 0, 'Hang a star where you stand. You can fold back to it from anywhere on the planet.'],
  'Far Step': ['Omni', 'Mind', 45, 1, 25, 0, 'Step up to 60 m, through windows, gates and gaps.'],
  'Trade Places': ['Omni', 'Mind', 50, 0, 30, 0, 'Swap with an ally or an enemy within 40 m. An enemy may resist.'],
  'Recall': ['Omni', 'Mind', 60, 4, 180, 0, 'Fold back to one of your Anchor Stars.'],
  'Slip': ['Omen', 'Mind', 50, 0, 40, 0, 'Be nowhere for 2 s. You can\'t be hit, and you can keep casting.'],
  'Gather': ['Omni', 'Mind', 45, 1.5, 20, 0, 'Pull one willing ally within 120 m to your side, even one who is down.'],
  'Open Door': ['Omni', 'Mind', 70, 2, 60, 0, 'Two linked doors up to 100 m apart for 12 s. Anyone can use them, both ways.'],
  'Company Fold': ['Omni', 'Mind', 70, 4, 120, 0, 'Move everyone willing within 10 m of you, up to your passenger count, 300 m.'],
  'Starroad': ['Omni', 'Mind', 90, 10, 900, 0, 'Take your group to any Anchor Star on the planet, yours or a groupmate\'s.'],
  'Fold Rider': ['Omni', 'Mind', 50, 1.5, 45, 0, 'Move a mount or speeder and its riders up to 100 m without slowing down.'],
  'Fold Vehicle': ['Omni', 'Mind', 70, 4, 180, 0, 'Move a whole vehicle and everyone aboard, up to 300 m.'],
  'Fold Ship': ['Omni', 'Mind', 80, 8, 900, 0, 'Bring a ship down from orbit to a pad or clearing, or send it back up, with its crew.'],
  'Convoy': ['Omni', 'Mind', 90, 10, 1800, 0, 'Move up to three vehicles and everyone in them to an Anchor Star on the planet.'],
  'Read the Field': ['Omni', 'Mind', 40, 0, 45, 0, 'For 15 s your group sees every enemy within 60 m, and where their next big attack will land.'],
  'Misplace': ['Omen', 'Mind', 55, 0.5, 25, 0, 'Fold an enemy out of the fight for 4 s. It comes back where it stood. Bosses lose their place for 1 s.'],
  'Slow Star': ['Omni', 'Mind', 65, 1, 40, 1.0, 'A heavy star over an 8 m circle: enemies move and attack 35% slower for 8 s.'],
  'Interdict': ['Omen', 'Mind', 70, 1, 90, 0, 'For 12 s nobody within 40 m can teleport, vanish or drive away, unless you let them.'],
  'Constellation': ['Omni', 'Mind', 120, 3, 300, 0, 'Link all your Anchor Stars for 30 s. Your group can hop between them at will.'],
  // ---- Shifter ----
  'Quick Shift': ['Body', 'Mind', 15, 0, 2, 0, 'Change form in the middle of an attack. Each change clears slows and roots.'],
  'Blend': ['Omen', 'Mind', 40, 0, 15, 0, 'Camouflage: turn the color of what is behind you. +40 to hiding while you sneak or stand. Works in combat after 3 s without attacking.'],
  'Ridgeback Form': ['Body', 'Mind', 60, 0, 6, 0, 'Form. A plated charger: 12% less damage taken, and running into enemies knocks them down.'],
  'Skimmer Form': ['Omni', 'Mind', 60, 0, 6, 0, 'Form. Wings: glide from any height, and travel as fast as a speeder out of combat.'],
  'Deep Form': ['Omni', 'Mind', 60, 0, 6, 0, 'Form. Breathe and fight under water, and see in the dark.'],
  'Colossus Form': ['Omen', 'Mind', 100, 1, 120, 0, 'Form for 30 s. Three times your size: +20% damage, hits vehicles and walls, easy to see.'],
  'Gore': ['Body', 'Action', 60, 0, 12, 2.7, 'Your form\'s heaviest strike: horns, talons, tail or fists.'],
  'Shed Skin': ['Omen', 'Mind', 55, 0, 60, 0, 'Leave a husk that enemies keep fighting for 6 s while you walk away blended.'],
  'Moving Blend': ['Body', 'None', 0, 0, 0, 0, 'Passive. Running counts as sneaking while you are blended.'],
  'Pack Blend': ['Omen', 'Mind', 70, 1, 60, 0, 'Blend your whole group for 20 s while they stay within 10 m.'],
  'Unseen': ['Omen', 'Mind', 90, 0, 120, 0, 'For 12 s you are truly invisible, and your first two strikes don\'t reveal you.'],
  'Borrow Face': ['Omen', 'Mind', 50, 2, 60, 0, 'Look like a creature or townsperson you have seen, until you attack.'],
  'Borrow Scent': ['Body', 'None', 0, 2, 60, 0, 'Creatures of the kind you wear treat you as one of their own.'],
  'Borrow Voice': ['Omen', 'Mind', 40, 1, 60, 0, 'While wearing a face, its doors, gates and vendors open to you. Guards get a check every 30 s.'],
  'Borrow Strength': ['Omen', 'Mind', 70, 1, 90, 0, 'Copy one ability of your target and use it for 30 s.'],
  'Hackles': ['Body', 'None', 0, 0, 0, 0, 'Passive. You feel hidden enemies within 15 m.'],
  'Second Heart': ['Body', 'None', 0, 0, 180, 0, 'Passive. Falling under 30% Health shifts you for free and heals 25%.'],
  'Drag Down': ['Body', 'Action', 50, 0, 20, 1.6, 'Pounce up to 12 m and pin the target for 2.5 s.'],
  'Flow Between': ['Body', 'None', 0, 0, 0, 0, 'Passive. Every change of form readies Rend and Gore and heals 4%.'],
  'Every Shape': ['Omen', 'Mind', 110, 0, 180, 0, 'For 20 s changes are free, each one strikes everything within 6 m, and you keep the bonuses of your last three forms.'],
  // ---- Mystic ----
  'Attune': ['Craft', 'Mind', 40, 4, 0, 0, 'Put a source into a magica item: Omni, Omen or Machine, by the rare material you feed it.'],
  'Read Item': ['Craft', 'None', 0, 1, 0, 0, 'See the source, the Charge and the maker of any magica item.'],
  'Starsteel Blades': ['Craft', 'None', 0, 0, 0, 0, 'Learn the Starsteel Blade recipe: knives, swords, axes and polearms.'],
  'Runed Firearms': ['Craft', 'None', 0, 0, 0, 0, 'Learn the Runed Firearm recipe: pistols, carbines and rifles.'],
  'Twin-Source Weapons': ['Craft', 'None', 0, 0, 0, 0, 'A weapon can hold two sources. The wielder switches between them at will.'],
  'Named Weapon': ['Craft', 'None', 0, 0, 0, 0, 'Name a masterwork. It gains 1% effect for every boss it helps kill, up to 10%.'],
  'Wardcloth': ['Craft', 'None', 0, 0, 0, 0, 'Learn the Wardcloth Robe recipe: cloth and leather.'],
  'Wardplate': ['Craft', 'None', 0, 0, 0, 0, 'Learn the Wardplate recipe: mail and plate that don\'t slow casting.'],
  'Formskin Armor': ['Craft', 'None', 0, 0, 0, 0, 'Learn the Formskin recipe: armor that changes shape with a Formweaver or Shifter.'],
  'Mirror Ward': ['Craft', 'None', 0, 0, 0, 0, 'Armor you make can spend 10 Charge to send one spell back. Once a minute.'],
  'Star Staff': ['Craft', 'None', 0, 0, 0, 0, 'Learn the Star Staff recipe.'],
  'Deep Orb': ['Craft', 'None', 0, 0, 0, 0, 'Learn the Deep Orb recipe.'],
  'Written Tome': ['Craft', 'None', 0, 0, 0, 0, 'Learn the Written Tome recipe. A tome holds one more spell than a focus.'],
  'Folding Core': ['Craft', 'None', 0, 0, 0, 0, 'Learn the Folding Core recipe: fitted to a vehicle, it halves what a Starweaver pays to fold it.'],
  'Recharge': ['Craft', 'Mind', 50, 5, 30, 0, 'Fill an item\'s Charge by hand. Free at an ancient site of the same source.'],
  'Transfer': ['Craft', 'None', 0, 10, 0, 0, 'Move a source from one item to another. The first item is used up.'],
  'Steady Hand': ['Craft', 'None', 0, 0, 0, 0, 'Passive. A failed experiment on a magica item costs nothing.'],
  'Waken': ['Craft', 'Mind', 100, 10, 3600, 0, 'Wake a masterwork: its Charge never runs out for an hour.'],
  'Magnum Opus': ['Craft', 'None', 0, 0, 0, 0, 'Once a week, craft one item with all three sources. Your name stays on it.'],
  'Grand Design': ['Omni', 'Mind', 100, 0, 120, 0, 'For 20 s hold two forms at once.'],
};

const thief = { k: 'thief', name: 'Thief', cat: 'combat', start: 1, xp: ['shadow', 'onehanded', 'pistol', 'underworld'], ladder: ['w', 'w', 'w', 'u'],
  summary: 'Invisible casting, knives, fists and pistols; locks, pockets, early hacking, hotwiring, contraband and low-level magica.',
  novice: [['Cheap Shot', 'Pick Pocket', 'Pick Lock', 'Quick Hack', 'Fade'], '+10 one-hand accuracy|+5 one-hand speed|+10 unarmed accuracy|+5 unarmed speed|+10 pistol accuracy|+5 pistol speed|+15 veil|+10 silent casting|+15 lockpicking|+10 pickpocket|+10 slicing', ['knives', 'pistols']],
  branches: [
    ['Veil', [
      [['Hush'], '+15 veil|+10 silent casting|+10 casting accuracy'],
      [['Borrowed Light'], '+15 veil|+15 silent casting|+10 spell duration'],
      [['Throw Shadow'], '+15 veil|+15 silent casting|+10 casting accuracy|+15 channeling'],
      [['Umbral Walk'], '+20 veil|+20 silent casting|+10 spell duration|+10 alert']]],
    ['Close Work', [
      [['Throat Jab'], '+10 one-hand accuracy|+5 one-hand speed|+10 unarmed accuracy|+20 ambush', ['knives']],
      [['Kidney Cut'], '+10 one-hand accuracy|+5 one-hand speed|+5 unarmed speed|+20 ambush', ['knives']],
      [['Wrist Lock'], '+10 one-hand accuracy|+5 one-hand speed|+10 unarmed accuracy|+20 ambush', ['knuckles']],
      [['Quiet End'], '+10 one-hand accuracy|+5 one-hand speed|+5 unarmed speed|+20 ambush|+2 melee defense', ['knives']]]],
    ['Sidearms', [
      [['Coat Shot'], '+10 pistol accuracy|+5 pistol speed', ['pistols', 'pistols']],
      [['Leg It'], '+10 pistol accuracy|+5 pistol speed|+10 dodge', ['pistols']],
      [['Flash Round'], '+10 pistol accuracy|+5 pistol speed', ['pistols']],
      [['Last Word'], '+10 pistol accuracy|+5 pistol speed|+10 dodge|+2 ranged defense', ['pistols', 'pistols']]]],
    ['Smuggling', [
      [['Hidden Pocket', 'Hotwire'], '+10 contraband|+15 lockpicking|+10 slicing|+10 magica assembly'],
      [['Mix Smoke Vial'], '+10 contraband|+10 slicing|+15 pickpocket|+10 magica assembly|+10 magica experimentation'],
      [['Bluff Patrol'], '+10 contraband|+10 slicing|+20 lockpicking|+10 magica assembly|+10 magica experimentation'],
      [['Dead Drop'], '+20 contraband|+10 slicing|+20 pickpocket|+10 magica assembly|+10 magica experimentation|+10 underworld contacts']]]],
  master: [['Clean Getaway'], '+20 veil|+30 silent casting|+20 ambush|+5 one-hand accuracy|+5 one-hand speed|+5 unarmed accuracy|+5 unarmed speed|+5 pistol accuracy|+5 pistol speed|+10 dodge|+5 melee defense|+30 lockpicking|+15 pickpocket|+10 magica experimentation'] };

const invoker = { k: 'invoker', name: 'Invoker', cat: 'magic', start: 1, xp: ['arcane', 'arcane', 'arcane', 'crafting'], ladder: ['w', 'w', 'w', 'u'],
  summary: 'Star magic from both sources: Omni spells shield and mend, Omen spells hit harder and bite back.',
  novice: [['Omni Spark', 'Omen Dart', 'Kindle', 'Ground'], '+10 casting accuracy|+5 casting speed|+10 concentration|+5 spell damage|+5 omni power|+5 omen power|+50 mind|+10 magica assembly', ['staves', 'orbs']],
  branches: [
    ['Omni', [
      [['Sunlance'], '+5 omni power|+10 casting accuracy', ['staves']],
      [['Halo'], '+10 omni power|+5 concentration'],
      [['Gravity Well'], '+10 omni power|+10 casting accuracy'],
      [['Daybreak'], '+10 omni power|+5 spell damage|+2 magica defense', ['staves']]]],
    ['Omen', [
      [['Void Tether'], '+5 omen power|+10 casting accuracy', ['orbs']],
      [['Dread Whisper'], '+10 omen power|+10 strain control'],
      [['Hollow Star'], '+10 omen power|+10 casting accuracy'],
      [['Black Tide'], '+10 omen power|+5 spell damage|+10 strain control', ['orbs']]]],
    ['Channeling', [
      [['Quicken'], '+10 casting speed|+10 channeling'],
      [['Anchor'], '+10 concentration|+10 channeling|+25 mind'],
      [['Fold Space'], '+10 casting speed|+10 concentration|+10 mind regeneration'],
      [['Open Conduit'], '+5 casting speed|+10 channeling|+25 mind|+10 mind regeneration']]],
    ['Reliquary', [
      [['Bind Vial'], '+15 magica assembly|+15 magica experimentation'],
      [['Read the Signs'], '+15 magica assembly|+20 magica experimentation|+10 spell duration'],
      [['Charge Focus'], '+15 magica assembly|+20 magica experimentation', ['tomes']],
      [['Seal Relic'], '+20 magica assembly|+20 magica experimentation|+10 spell duration', ['tomes']]]]],
  master: [['Syzygy'], '+10 omni power|+10 omen power|+10 casting accuracy|+5 casting speed|+15 concentration|+10 strain control|+5 spell damage|+50 mind|+25 magica assembly|+25 magica experimentation|+5 magica defense'] };

const formweaver = { k: 'formweaver', name: 'Formweaver', cat: 'magic', start: 1, xp: ['unarmed', 'arcane', 'arcane', 'crafting'], ladder: ['w', 'w', 'w', 'u'],
  summary: 'Reweaves bodies and matter: forms to wear, threads that heal and bind, and constructs of hard light.',
  novice: [['Thread Lash', 'Knit', 'Stone Form', 'Wind Form'], '+10 casting accuracy|+5 casting speed|+10 concentration|+10 unarmed accuracy|+5 unarmed speed|+10 form mastery|+10 weaving|+10 construct power|+25 mind|+10 magica assembly', ['orbs']],
  branches: [
    ['Forms', [
      [['Beast Form', 'Rend'], '+15 form mastery|+10 unarmed accuracy|+5 unarmed speed|+10 unarmed damage'],
      [['Glass Form'], '+15 form mastery|+10 unarmed accuracy|+10 unarmed toughness|+4 magica defense'],
      [['Hollow Form'], '+20 form mastery|+10 unarmed accuracy|+5 unarmed speed|+10 unarmed damage'],
      [['Star Form'], '+20 form mastery|+10 unarmed accuracy|+10 unarmed toughness|+15 unarmed damage', ['knuckles']]]],
    ['Threads', [
      [['Long Stitch'], '+15 weaving|+10 casting accuracy'],
      [['Snare Weave'], '+15 weaving|+10 concentration'],
      [['Lifeline'], '+20 weaving|+10 spell duration'],
      [['Unravel'], '+20 weaving|+10 casting accuracy|+5 spell damage', ['orbs']]]],
    ['Constructs', [
      [['Woven Blade'], '+15 construct power|+5 casting speed', ['staves']],
      [['Hardlight Pane'], '+15 construct power|+10 spell duration|+10 channeling'],
      [['Loomed Guardian'], '+20 construct power|+5 casting speed|+10 omni power'],
      [['Skybridge'], '+20 construct power|+10 channeling|+10 omni power|+25 mind']]],
    ['Shaping', [
      [['Stitch Sigil'], '+15 magica assembly|+15 magica experimentation'],
      [['Recut'], '+15 magica assembly|+20 magica experimentation|+20 clothing customization'],
      [['Mold Mask'], '+15 magica assembly|+20 magica experimentation'],
      [['Weave Raiment'], '+20 magica assembly|+20 magica experimentation|+30 clothing customization']]]],
  master: [['Grand Design'], '+20 form mastery|+20 weaving|+20 construct power|+10 casting accuracy|+5 casting speed|+10 unarmed accuracy|+5 unarmed speed|+10 unarmed toughness|+5 melee defense|+25 mind|+25 magica assembly|+25 magica experimentation'] };

// ---- elite professions ----
const starweaver = { k: 'starweaver', name: 'Starweaver', cat: 'magic', start: 0, req: ['Master Invoker'], xp: ['arcane', 'arcane', 'arcane', 'arcane'], ladder: ['W', 'W', 'W', 'S'],
  summary: 'The higher wizard: teleports players, teams and whole vehicles, and decides who stands where in a fight.',
  novice: [['Near Fold', 'Anchor Star'], '+20 folding|+2 passengers|+1 anchor stars|+5 casting speed|+10 concentration|+50 mind', ['staves']],
  branches: [
    ['Folding', [
      [['Far Step'], '+15 folding|+5 casting speed'],
      [['Trade Places'], '+15 folding|+10 casting accuracy|+1 anchor stars'],
      [['Recall'], '+15 folding|+10 channeling'],
      [['Slip'], '+20 folding|+5 casting speed|+10 concentration']]],
    ['Passage', [
      [['Gather'], '+2 passengers|+15 concentration'],
      [['Open Door'], '+2 passengers|+15 spell duration|+1 anchor stars'],
      [['Company Fold'], '+4 passengers|+10 channeling'],
      [['Starroad'], '+5 passengers|+25 mind|+1 anchor stars']]],
    ['Transit', [
      [['Fold Rider'], '+15 alert|+5 channeling'],
      [['Fold Vehicle'], '+10 concentration|+25 mind'],
      [['Fold Ship'], '+5 channeling|+25 mind', ['tomes']],
      [['Convoy'], '+25 mind|+10 mind regeneration']]],
    ['Tactics', [
      [['Read the Field'], '+20 alert|+10 casting accuracy'],
      [['Misplace'], '+15 casting accuracy|+10 omen power'],
      [['Slow Star'], '+10 omni power|+15 spell duration'],
      [['Interdict'], '+15 casting accuracy|+20 alert|+5 magica defense']]]],
  master: [['Constellation'], '+15 folding|+5 passengers|+1 anchor stars|+5 casting speed|+15 concentration|+10 omni power|+10 omen power|+75 mind|+5 magica defense'] };

const shifter = { k: 'shifter', name: 'Shifter', cat: 'magic', start: 0, req: ['Formweaver: Forms IV', 'Thief: Veil IV'], xp: ['unarmed', 'shadow', 'shadow', 'unarmed'], ladder: ['W', 'W', 'S', 'W'],
  summary: 'Advanced forms and living camouflage: hunt as a beast, travel as a bird, pass as anyone, or not be seen at all.',
  novice: [['Quick Shift', 'Blend'], '+15 form mastery|+15 camouflage|+10 unarmed accuracy|+5 unarmed speed|+10 unarmed damage|+10 mimicry|+25 mind', ['knuckles']],
  branches: [
    ['Apex Forms', [
      [['Ridgeback Form'], '+15 form mastery|+10 unarmed toughness|+10 knockdown defense'],
      [['Skimmer Form'], '+15 form mastery|+10 dodge|+20 burst run'],
      [['Deep Form'], '+15 form mastery|+10 unarmed toughness'],
      [['Colossus Form'], '+20 form mastery|+20 unarmed damage|+10 unarmed toughness']]],
    ['Camouflage', [
      [['Shed Skin'], '+15 camouflage|+15 mask scent'],
      [['Moving Blend'], '+15 camouflage|+10 silent casting'],
      [['Pack Blend'], '+15 camouflage|+15 mask scent'],
      [['Unseen'], '+20 camouflage|+25 ambush']]],
    ['Mimicry', [
      [['Borrow Face'], '+20 mimicry'],
      [['Borrow Scent'], '+20 mimicry|+20 creature knowledge'],
      [['Borrow Voice'], '+20 mimicry|+10 underworld contacts'],
      [['Borrow Strength'], '+20 mimicry|+15 casting accuracy']]],
    ['Instinct', [
      [['Hackles'], '+20 alert|+15 unarmed accuracy|+5 unarmed speed'],
      [['Second Heart'], '+15 unarmed accuracy|+5 unarmed speed|+5 melee defense'],
      [['Drag Down'], '+15 unarmed accuracy|+5 unarmed speed|+15 unarmed damage'],
      [['Flow Between', 'Gore'], '+15 unarmed accuracy|+5 unarmed speed|+15 unarmed damage|+10 dodge']]]],
  master: [['Every Shape'], '+20 form mastery|+20 camouflage|+10 mimicry|+15 unarmed accuracy|+10 unarmed speed|+20 unarmed damage|+20 dodge|+5 melee defense|+5 magica defense|+25 mind'] };

const mystic = { k: 'mystic', name: 'Mystic', cat: 'crafting', start: 0, req: ['Artisan: Engineering IV', 'Invoker: Reliquary IV'], xp: ['crafting', 'crafting', 'crafting', 'crafting'], ladder: ['C', 'C', 'C', 'C'],
  summary: 'Crafter of magica weapons and armor: puts the Omni, the Omen or the Machine into steel, cloth and crystal.',
  novice: [['Attune', 'Read Item'], '+10 magica weapon assembly|+10 magica weapon experimentation|+10 magica armor assembly|+10 magica armor experimentation|+20 attunement', []],
  branches: [
    ['Weapons', [
      [['Starsteel Blades'], '+15 magica weapon assembly|+15 magica weapon experimentation'],
      [['Runed Firearms'], '+20 magica weapon assembly|+20 magica weapon experimentation'],
      [['Twin-Source Weapons'], '+20 magica weapon assembly|+20 magica weapon experimentation'],
      [['Named Weapon'], '+20 magica weapon assembly|+20 magica weapon experimentation']]],
    ['Armor', [
      [['Wardcloth'], '+15 magica armor assembly|+15 magica armor experimentation'],
      [['Wardplate'], '+20 magica armor assembly|+20 magica armor experimentation'],
      [['Formskin Armor'], '+20 magica armor assembly|+20 magica armor experimentation'],
      [['Mirror Ward'], '+20 magica armor assembly|+20 magica armor experimentation']]],
    ['Foci', [
      [['Star Staff'], '+10 magica assembly|+10 magica experimentation'],
      [['Deep Orb'], '+10 magica assembly|+10 magica experimentation'],
      [['Written Tome'], '+15 magica assembly|+15 magica experimentation'],
      [['Folding Core'], '+15 magica assembly|+15 magica experimentation']]],
    ['Attunement', [
      [['Recharge'], '+15 attunement'],
      [['Transfer'], '+15 attunement'],
      [['Steady Hand'], '+15 attunement'],
      [['Waken'], '+15 attunement|+10 channeling']]]],
  master: [['Magnum Opus'], '+15 magica weapon assembly|+15 magica weapon experimentation|+15 magica armor assembly|+15 magica armor experimentation|+20 attunement'] };

/** Smuggler keeps its four branches, abilities and requirements; every box gains something and the numbers reach 100 */
const smuggler = {
  add: {
    'Smuggler Novice': [['Ditch Tail'], '+20 contraband|+15 slicing'],
    'Smuggler: Underworld I': [[], '+20 contraband|+10 underworld contacts'],
    'Smuggler: Underworld II': [['Call a Fence'], '+20 contraband|+10 underworld contacts'],
    'Smuggler: Underworld III': [['False Manifest'], '+20 contraband|+10 underworld contacts'],
    'Smuggler: Underworld IV': [['Ghost Run'], '+20 contraband|+10 underworld contacts'],
    'Smuggler: Slicing I': [[], '+15 slicing'], 'Smuggler: Slicing II': [[], '+20 slicing'],
    'Smuggler: Slicing III': [[], '+20 slicing|+10 lockpicking'], 'Smuggler: Slicing IV': [[], '+20 slicing|+15 lockpicking'],
    'Smuggler: Combat I': [[], '+5 pistol accuracy|+5 one-hand accuracy'], 'Smuggler: Combat II': [[], '+5 pistol speed|+5 one-hand speed'],
    'Smuggler: Combat III': [[], '+5 pistol accuracy|+5 one-hand accuracy'], 'Smuggler: Combat IV': [[], '+5 pistol speed|+5 one-hand speed|+10 dodge'],
    'Smuggler: Spice II': [['Cut Spice'], ''], 'Smuggler: Spice IV': [['Signature Blend'], ''],
    'Master Smuggler': [['Called Favor'], '+10 slicing|+15 underworld contacts|+20 veil'],
  },
  xp: ['underworld', 'underworld', 'combat', 'underworld'],
  summary: 'Contraband runs, slicing, spice and dirty fighting: false papers, fences, hidden ships and favors owed.' };

/** What each elite needs, as the original game's skill table has it (index.html, swgskills): a finished branch for a pure
 * elite, two or a whole Master for a hybrid. Arcanist is ours. */
const REQUIRES = {
  smuggler: ['Marksman: Pistols IV', 'Brawler: Unarmed IV'],
  bountyhunter: ['Master Marksman', 'Scout: Exploration IV'],
  commando: ['Master Marksman', 'Brawler: Unarmed IV'],
  squadleader: ['Scout: Exploration IV', 'Scout: Survival IV', 'Marksman: Support IV'],
  combatmedic: ['Master Medic', 'Marksman: Support IV'],
  doctor: ['Master Medic'],
  bioengineer: ['Scout: Hunting IV', 'Medic: Medical Crafting IV'],
  creaturehandler: ['Scout: Exploration IV', 'Scout: Hunting IV'],
  ranger: ['Master Scout'],
  dancer: ['Entertainer: Dance IV', 'Entertainer: Healing IV'],
  musician: ['Entertainer: Music IV', 'Entertainer: Healing IV'],
  architect: ['Artisan: Engineering IV'],
  arcanist: ['Invoker: Omni IV', 'Invoker: Omen IV'],
};
/** second ways in for the new starters; either set works */
const ROUTES = {
  smuggler: ['Thief: Sidearms IV', 'Thief: Smuggling IV'],
  '1hsword': ['Thief: Close Work IV'],
  pistol: ['Thief: Sidearms IV'],
  bountyhunter: ['Master Thief', 'Scout: Exploration IV'],
  arcanist: ['Artisan: Engineering IV', 'Medic: Medical Crafting IV'],
  unarmed: ['Formweaver: Forms IV'],
  creaturehandler: ['Formweaver: Forms IV', 'Scout: Hunting IV'],
  combatmedic: ['Formweaver: Threads IV', 'Master Medic'],
  imagedesigner: ['Formweaver: Shaping IV'],
  mystic: ['Artisan: Engineering IV', 'Formweaver: Shaping IV'],
};
/** old data wrote Arcanist's requirement in words; give it the same spelling as the boxes */
const CLASS_CHANGES = {
  shadowblade: { start: ['thief', 'entertainer'], also: ['shifter'], alt: { p0: [['shifter', 'novice']], p1: [['thief', 8]] }, capAlt: { 0: [['thief', 'master'], ['shifter', 'master']] } },
  leywright: { start: ['invoker', 'artisan'], also: ['formweaver', 'starweaver', 'mystic'], alt: { p0: [['invoker', 8]], p1: [['mystic', 'novice']], p2: [['formweaver', 8], ['starweaver', 'novice']] }, capAlt: { 0: [['invoker', 'master'], ['starweaver', 'master']], 1: [['mystic', 'master']] } },
  wildheart: { start: ['formweaver', 'medic'], also: ['shifter'], alt: { p1: [['formweaver', 8], ['shifter', 'novice']] } },
};
const BUILDS = [
  ['Night Courier', 'Shadowblade who moves contraband unseen', [['thief', 'all'], ['smuggler', 'all']]],
  ['Two-Star Caster', 'Leywright who throws light and dark in the same breath', [['invoker', 'all'], ['arcanist', 'all']]],
  ['Shapewright', 'Wildheart who wears forms and fights with claws', [['formweaver', 'all'], ['unarmed', 'all'], ['brawler', [0]]]],
  ['Dropship Mage', 'Leywright who puts a whole team on the roof', [['invoker', 'all'], ['starweaver', 'all'], ['formweaver', [1]]]],
  ['Skinwalker', 'Wildheart nobody sees coming', [['formweaver', [0]], ['thief', [0]], ['shifter', 'all'], ['brawler', [0]]]],
  ['Relic Smith', 'Makes the magica gear everyone else wants', [['artisan', 'all'], ['invoker', [3]], ['mystic', 'all'], ['merchant', [0, 1]]]],
  ['Veiled Mender', 'Healer no one sees: threads, a Veil and vials', [['formweaver', 'all'], ['thief', [0, 3]]]],
];
// name, taught by, ingredients, which resource stats count, complexity, what it does at quality q
const RECIPES = [
  ['Smoke Vial', 'Thief Smuggling II', '10 Gas, 5 Chemical', 'Quality 50%, Potential energy 50%', 20, 'Cloud for 4 s + 1 s per 200 quality. Anyone inside hides as if standing still.'],
  ['Lock Charm', 'Thief Smuggling II', '8 Mineral, 1 rare material', 'Conductivity 60%, Quality 40%', 30, '+1 lockpicking or slicing per 40 quality for the next lock.'],
  ['Veil Vial', 'Thief Smuggling IV', '12 Gas, 6 Flora, 1 rare material', 'Potential energy 60%, Quality 40%', 50, 'Fade for someone who never learned it: 5 s + 1 s per 100 quality.'],
  ['Spark Vial', 'Invoker Reliquary I', '8 Mineral, 6 Solar', 'Conductivity 50%, Potential energy 50%', 20, 'Thrown Omni blast: 100% + 10% per 100 quality of a weapon hit, 4 m.'],
  ['Dread Vial', 'Invoker Reliquary I', '8 Creature bone, 6 Chemical', 'Decay resistance 50%, Potential energy 50%', 30, 'Fear in a 4 m circle. State strength is quality ÷ 10.'],
  ['Mind Draught', 'Invoker Reliquary II', '10 Water, 8 Flora', 'Flavor 30%, Quality 70%', 25, 'Restores 40 Mind + 10 per 100 quality.'],
  ['Relic Focus', 'Invoker Reliquary IV', '40 Mineral, 20 Solar, 2 rare materials', 'Conductivity 60%, Quality 40%', 70, 'Staff, orb or tome core. Holds one charged spell per 300 quality.'],
  ['Grounding Band', 'Invoker Reliquary IV', '20 Mineral, 2 rare materials', 'Conductivity 50%, Toughness 50%', 70, 'Strain fades 5% faster per 100 quality.'],
  ['Ward Sigil', 'Formweaver Shaping I', '8 Flora, 4 Creature hide', 'Malleability 50%, Quality 50%', 20, 'Sewn into armor: +1 magica defense per 50 quality.'],
  ['Thread Kit', 'Formweaver Shaping I', '12 Flora, 4 Water', 'Malleability 60%, Quality 40%', 20, 'Anyone can heal 10% of Health + 1% per 100 quality. Uses: 2 + 1 per 250 quality.'],
  ['Form Mask', 'Formweaver Shaping III', '10 Creature hide, 6 Mineral, 1 rare material', 'Malleability 70%, Quality 30%', 50, 'Wear the face of a creature or townsfolk for 10 minutes + 1 per 50 quality.'],
  ['Starsteel Blade', 'Mystic Weapons I', '60 Mineral, 20 Solar, 2 rare materials', 'Toughness 40%, Conductivity 40%, Quality 20%', 70, 'Melee weapon with a source and Charge.'],
  ['Runed Firearm', 'Mystic Weapons II', '70 Mineral, 20 Chemical, 2 rare materials', 'Conductivity 50%, Heat resistance 30%, Quality 20%', 75, 'Pistol, carbine or rifle with a source and Charge.'],
  ['Wardcloth Robe', 'Mystic Armor I', '60 Flora, 20 Creature hide, 2 rare materials', 'Malleability 50%, Quality 50%', 70, 'Cloth or leather. +1 magica defense per 40 quality, and a source.'],
  ['Wardplate', 'Mystic Armor II', '90 Mineral, 20 Creature hide, 2 rare materials', 'Toughness 60%, Quality 40%', 75, 'Mail or plate with a source. Doesn\'t slow casting.'],
  ['Formskin', 'Mystic Armor III', '60 Creature hide, 30 Flora, 2 rare materials', 'Malleability 70%, Toughness 30%', 80, 'Armor that keeps its full value in any form.'],
  ['Star Staff', 'Mystic Foci I', '40 Flora, 30 Solar, 2 rare materials', 'Conductivity 60%, Quality 40%', 70, 'Staff with a source. Holds 2 charged spells.'],
  ['Deep Orb', 'Mystic Foci II', '40 Mineral, 30 Geothermal, 2 rare materials', 'Conductivity 60%, Potential energy 40%', 75, 'Orb with a source. Strain fades 20% faster.'],
  ['Folding Core', 'Mystic Foci IV', '120 Mineral, 40 Solar, 4 rare materials', 'Conductivity 50%, Potential energy 50%', 90, 'Fitted to a vehicle: folding it costs half the Mind.'],
  ['Woven Raiment', 'Formweaver Shaping IV', '60 Flora, 20 Creature hide, 2 rare materials', 'Malleability 50%, Quality 30%, Toughness 20%', 70, 'Cloth armor whose bonus follows the form you wear.'],
];
module.exports = { ABILITIES, NEW: [thief, invoker, formweaver], ELITES: [starweaver, shifter, mystic], smuggler, REQUIRES, ROUTES, CLASS_CHANGES, BUILDS, RECIPES };
