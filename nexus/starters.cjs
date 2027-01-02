/* The starter check: each Master starter with the same gear, attributes and enemy, for 60 seconds. Brawler and Marksman use
 * the abilities the game already has (Power Strike, Berserk, Aimed Shot, Headshot); the new three use their ability sheets. */
const S = typeof SKILLMATH !== 'undefined' ? SKILLMATH : require('./skill-math.cjs');
const starterCheck = (mods, sheets) => {
  const ab = (...n) => n.map(x => { const [source, , cost, cast, cd, mult] = sheets[x]; return { name: x, source, cost, cast, cd, mult, construct: x === 'Woven Blade' }; });
  const own = (name, cost, cd, mult) => ({ name, source: 'Body', cost, cast: 0, cd, mult });
  const gun = s => ({ skill: s });
  const bolt = (name, free) => { const [source, , cost, cast, , mult] = sheets[name]; return { source, cast, mult, cost: free ? 0 : cost }; };
  const inForm = bonus => 1 + bonus * (1 + mods.formweaver['form mastery'] / 100);
  const run = (who, how, k, o) => ({ who, how, ...S.fight({ mods: mods[k], ...o }) });
  return [
    run('Brawler', 'Fists, Power Strike, Berserk', 'brawler', { weapon: gun('unarmed'), abilities: [own('Power Strike', 60, 6, 2.2)], form: 1 + 0.5 * 10 / 45 }),
    run('Marksman', 'Pistol, Aimed Shot, Headshot', 'marksman', { weapon: gun('pistol'), abilities: [own('Aimed Shot', 60, 6, 2.4), own('Headshot', 90, 14, 3.2)] }),
    run('Thief', 'Knives, opening from hiding', 'thief', { weapon: gun('one-hand'), opener: true, abilities: ab('Quiet End', 'Kidney Cut', 'Cheap Shot') }),
    run('Thief', 'Pistol, opening from hiding', 'thief', { weapon: gun('pistol'), opener: true, abilities: ab('Last Word', 'Coat Shot') }),
    run('Invoker', 'Omni spells', 'invoker', { weapon: bolt('Omni Spark'), abilities: ab('Daybreak', 'Gravity Well', 'Sunlance') }),
    run('Invoker', 'Omen spells, Ground when strained', 'invoker', { weapon: bolt('Omen Dart'), ground: true, abilities: ab('Black Tide', 'Hollow Star', 'Void Tether') }),
    run('Invoker', 'Both sources together', 'invoker', { weapon: bolt('Omni Spark'), abilities: ab('Hollow Star', 'Sunlance', 'Void Tether') }),
    run('Formweaver', 'Beast Form: claws and Rend', 'formweaver', { weapon: gun('unarmed'), form: inForm(0.2), abilities: ab('Rend') }),
    run('Formweaver', 'Star Form: threads and Woven Blade', 'formweaver', { weapon: bolt('Thread Lash', true), form: inForm(0.12), abilities: ab('Woven Blade', 'Unravel') }),
  ];
};
if (typeof module !== 'undefined') module.exports = starterCheck;
