/* The starter check: each Master starter with the same gear, attributes and enemy, for 60 seconds. Brawler and Marksman use
 * the abilities the game already has (Power Strike, Berserk, Aimed Shot, Headshot); the new three use their ability sheets. */
const S = typeof SKILLMATH !== 'undefined' ? SKILLMATH : require('./skill-math.cjs');
const starterCheck = (mods, sheets) => {
  const ab = (...n) => n.map(x => { const [source, , cost, cast, cd, mult] = sheets[x]; return { name: x, source, cost, cast, cd, mult, construct: x === 'Woven Blade' }; });
  const own = (name, cost, cd, mult) => ({ name, source: 'Body', cost, cast: 0, cd, mult });
  const fist = { skill: 'unarmed', base: 2 }, knife = { skill: 'one-hand', base: 1.8 }, pistol = { skill: 'pistol', base: 2 };
  const omni = { source: 'Omni', cast: 1.5, mult: 0.42, cost: 8 }, omen = { source: 'Omen', cast: 1.5, mult: 0.42, cost: 6 }, lash = { source: 'Omni', cast: 1.2, mult: 0.32, cost: 0 };
  const inForm = (bonus) => 1 + bonus * (1 + 0.005 * S.eff(mods.formweaver['form mastery']));
  const run = (who, how, k, o) => ({ who, how, ...S.fight({ mods: mods[k], ...o }) });
  return [
    run('Brawler', 'Fists, Power Strike, Berserk', 'brawler', { weapon: fist, abilities: [own('Power Strike', 60, 6, 2.2)], form: 1 + 0.5 * 10 / 45 }),
    run('Marksman', 'Pistol, Aimed Shot, Headshot', 'marksman', { weapon: pistol, abilities: [own('Aimed Shot', 60, 6, 2.4), own('Headshot', 90, 14, 3.2)] }),
    run('Thief', 'Knives, opening from hiding', 'thief', { weapon: knife, opener: true, abilities: ab('Quiet End', 'Kidney Cut', 'Cheap Shot') }),
    run('Thief', 'Pistol, opening from hiding', 'thief', { weapon: pistol, opener: true, abilities: ab('Last Word', 'Coat Shot') }),
    run('Invoker', 'All Omni', 'invoker', { weapon: omni, balance: 60, abilities: ab('Daybreak', 'Gravity Well', 'Sunlance') }),
    run('Invoker', 'All Omen, Ground when strained', 'invoker', { weapon: omen, balance: -60, ground: true, abilities: ab('Black Tide', 'Hollow Star', 'Void Tether') }),
    run('Invoker', 'Both, at the Still Point', 'invoker', { weapon: omni, balance: 0, follow: false, abilities: ab('Hollow Star', 'Sunlance', 'Void Tether') }),
    run('Formweaver', 'Beast Form: claws and Rend', 'formweaver', { weapon: fist, form: inForm(0.2), abilities: ab('Rend') }),
    run('Formweaver', 'Star Form: threads and Woven Blade', 'formweaver', { weapon: lash, balance: 40, form: inForm(0.25), abilities: ab('Woven Blade', 'Unravel') }),
  ];
};
if (typeof module !== 'undefined') module.exports = starterCheck;
