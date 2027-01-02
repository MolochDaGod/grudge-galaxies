// ---- skill math section: every number here is computed by SKILLMATH, none is typed in ----
{
  const S = SKILLMATH, p1 = v => (Math.round(v * 1000) / 10) + "%", n1 = v => (Math.round(v * 10) / 10).toLocaleString();
  const boxesOf = (p, br) => [p.novice, ...p.branches.flatMap((b, i) => br === "all" || br.includes(i) ? b.boxes : []), ...(br === "all" ? [p.master] : [])].filter(b => !b.missing);
  const MODS = {}; for (const p of PD) MODS[p.k] = S.total(boxesOf(p, "all"));

  // starters
  const NEWS = [
    ["thief", "Everything from the dark side of the street", "Fade in, hack the door, hotwire the loader, leave with the goods. If someone turns around, the first knife or pistol hit from hiding does up to double damage. Small Omni and Omen spells can be cast without showing yourself.", "Agility · Dexterity · Tactics", "Knives, fists, pistols", "Hide → open hard → finish or run → sell it in another town"],
    ["invoker", "Star magic from two sources", "Omni spells shield and mend you while they burn. Omen spells hit harder and build Strain, which can bite back. Stay in the middle and spells get cheap. Where you stand is the whole class.", "Intellect · Wisdom", "Staves, orbs, tomes", "Lean → spend → Ground the Strain or hold the Still Point → Syzygy"],
    ["formweaver", "Bodies and matter, rewoven", "Wear a form that suits the moment, tie threads to friends, and put a wall or a bridge where there wasn't one. Forms use fists and claws, so Brawler points count.", "Wisdom · Intellect · Vitality", "Fists, orbs, woven blades", "Pick a form → bind and mend → reshape the ground → swap form"]];
  for (const [k, sub, text, at, wp, loop] of NEWS) { const p = BYK[k]; const opens = PD.filter(e => (e.altReq || []).some(r => BOX2PROF[r] === p)).map(e => e.name);
    $("#newStarters").append(el("div", { class: "card", style: `--c:${CATCOL[p.cat]}` }, `<h4>${p.name}</h4><div class="sub">${sub}</div><p>${text}</p><dl class="kv"><dt>Attributes</dt><dd>${at}</dd><dt>Fights with</dt><dd>${wp}</dd><dt>A fight goes</dt><dd>${loop}</dd><dt>Branches</dt><dd>${p.branches.map(b => b.label).join(" · ")}</dd><dt>Opens</dt><dd>${opens.join(", ")}</dd></dl>`)); }

  // rules
  $("#smRules").innerHTML = [["Add up", "every point with the same name, from every profession, plus food and gear."],
    ["Thin out", `the total. The first 100 count in full, the next 100 count half, the next 100 a quarter. Nothing counts past ${S.CAP}.`],
    ["Read the rate", "<b>4 points = 1%</b> in a straight fight (hitting, speed, damage, defense). <b>2 points = 1%</b> for a contest (effects, hiding, locks, healing). <b>10 points = 1%</b> for dodge, block and counterattack, and 10 points = 1 experiment when crafting."]].map(([a, b]) => `<li><div><b>${a}</b> ${b}</div></li>`).join("");
  const tot = [25, 50, 100, 150, 200, 300], row = (t, f) => `<tr><td>${t}</td>${tot.map(x => `<td class="num">${f(S.eff(x))}</td>`).join("")}</tr>`;
  $("#smEff").innerHTML = row("Points that count", e => n1(e)) + row("In a straight fight (4 = 1%)", e => p1(e / 400)) + row("In a contest (2 = 1%)", e => p1(e / 200)) + row("Dodge, block, counterattack (10 = 1%)", e => p1(e / 1000));

  const card = (c, t, f, text, eg) => `<div class="card" style="--c:${c}"><h4>${t}</h4><code>${f}</code><p>${text}</p>${eg ? `<p class="eg">${eg}</p>` : ""}</div>`;
  const red = "var(--combat)", cy = "var(--magic)", gold = "var(--crafting)", grey = "#a99be0", vi = "var(--social)";
  const br = MODS.brawler, th = MODS.thief, iv = MODS.invoker, ws = MODS.weaponsmith, D3 = 36;
  const m0 = { acc: 20, def: D3 }, m1 = { acc: br["unarmed accuracy"], def: D3 }, st1 = S.state(100, 30), st2 = S.state(20, 80);
  $("#fxFight").innerHTML = [
    card(red, "Hit or miss", "miss = 5% + (their defense − your accuracy) ÷ 4 + 2% per level they are above you", "Never under 2% or over 60%. Accuracy past the floor isn't wasted: every 4% to spare is 1% critical chance, up to 8%.", `Against a tier 3 enemy (defense ${D3}): 20 accuracy misses ${p1(S.miss(m0))}; a Master Brawler's fists (${m1.acc}) miss ${p1(S.miss(m1))} and gain ${p1(S.spareCrit(m1))} critical chance.`),
    card(red, "Attack speed", "time = weapon time × (1 − speed ÷ 400)", "One second is the fastest anything swings or shoots.", `Fists at 2.0 s: a Master Brawler (${br["unarmed speed"]} speed) hits every ${n1(S.swing(2, br["unarmed speed"]))} s, with Iron Palm Artist on top (${br["unarmed speed"] + MODS.unarmed["unarmed speed"]}) every ${n1(S.swing(2, br["unarmed speed"] + MODS.unarmed["unarmed speed"]))} s.`),
    card(red, "Damage and toughness", "damage = weapon × power × (1 + damage points ÷ 400)<br>taken = damage × (1 − armor) × (1 − toughness ÷ 400)", "Weapon, power, crit and armor come from gear and attributes. Each level above or below the enemy is worth 6%, up to 40%. Skill points multiply all of it.", `Brawler and Iron Palm Artist together have ${br["unarmed damage"] + MODS.unarmed["unarmed damage"]} unarmed damage: ${S.eff(br["unarmed damage"] + MODS.unarmed["unarmed damage"])} count, so +${p1(S.damageMul(br["unarmed damage"] + MODS.unarmed["unarmed damage"]) - 1)}.`),
    card(vi, "Effects: stun, blind, fear, silence", "chance = 50% + (your points − their defense) ÷ 2<br>time = base × (1 + (your points − their defense) ÷ 200)", "Weapon effects use weapon accuracy, spells use casting accuracy. Chance stays between 5% and 95%, time between half and one and a half. The same effect on the same target lasts 100%, 50%, 25%, then nothing for 15 s, so nobody is locked down.", `A 3 s stun at 100 points into 30 defense: ${p1(st1.chance)} for ${n1(st1.seconds)} s. At 20 into 80: ${p1(st2.chance)} for ${n1(st2.seconds)} s.`),
  ].join("");

  $("#smBalance").innerHTML = [
    [`<b style="color:#22d3ee">Toward the Omni</b>`, `Omni spells up to ${p1(S.leanMul("Omni", 100) - 1)} stronger. 20% of Omni damage becomes a shield on you.`, `Omen spells up to ${p1(1 - S.leanMul("Omen", 100) / 1.1)} weaker.`],
    [`<b style="color:var(--gold)">The Still Point</b> (${-S.STILL} to ${S.STILL})`, "All spells cost 15% less Mind, and Strain can't bite.", "No bonus to either source. You have to alternate to stay here."],
    [`<b style="color:#ff8a7e">Toward the Omen</b>`, `Omen spells hit 10% harder anyway, and up to ${p1(S.leanMul("Omen", -100) / 1.1 - 1)} more here.`, "Every Omen spell adds 6 Strain. Strain fades by 2 a second; too much and spells can backlash for 4% of your Health."],
  ].map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("");
  $("#fxCast").innerHTML = [
    card(cy, "Spell strength", "spell = focus × power × (1 + spell damage ÷ 400) × (1 + source power ÷ 400) × (1 ± Balance ÷ 400)", "At an ancient site, its own source is 10% stronger.", `A Master Invoker (${iv["spell damage"]} spell damage, ${iv["omni power"]} Omni power) at Balance +60: ×${(S.damageMul(iv["spell damage"]) * S.damageMul(iv["omni power"]) * S.leanMul("Omni", 60)).toFixed(2)} on Omni spells, ×${(S.damageMul(iv["spell damage"]) * S.damageMul(iv["omen power"]) * S.leanMul("Omen", 60)).toFixed(2)} on Omen.`),
    card(cy, "Resisting a spell", "resist = 5% + (their magica defense − your casting accuracy) ÷ 4", "Spells can't be dodged or blocked. A resisted spell does half damage and its effect doesn't land."),
    card(cy, "Casting under fire", "cast = base × (1 − casting speed ÷ 400)<br>keep casting when hit = 50% + concentration ÷ 2 − share of Health lost", "No cast is shorter than half a second.", `Hit for 12% of your Health: ${p1(S.keepCast(10, 0.12))} for a Novice, ${p1(S.keepCast(iv.concentration, 0.12))} for a Master Invoker. A 2 s cast takes ${S.castTime(2, iv["casting speed"]).toFixed(2)} s.`),
    card("#ff8a7e", "Strain and backlash", "backlash = Strain − 20 − strain control ÷ 2, as a percentage (50% at most)", "Only when you lean Omen. The spell still lands, and you pay 4% of your Health. Ground lets 60 Strain out.", `At 60 Strain: ${p1(S.backlash(60, 0))} untrained, ${p1(S.backlash(60, iv["strain control"]))} for a Master Invoker.`),
  ].join("");

  const sp = (v, o = {}) => S.spotted({ detect: S.npcDetect(3), veil: v, ...o });
  $("#fxHide").innerHTML = [
    card(grey, "Staying hidden", "noticed each second = (50% + (their senses − your hiding) ÷ 2) × movement × closeness", `Movement: still ×${S.MOVE.still}, sneaking ×${S.MOVE.sneak}, running ×${S.MOVE.run}. Closeness: full at arm's length, nothing at 20 m. Fade adds 40. An enemy has 10 senses a tier; Alert adds to a player's.`, `Sneaking 10 m from a tier 3 guard: a Novice Thief is seen after about ${n1(1 / sp(15))} s, a Master after ${n1(1 / sp(th.veil))} s, a Master standing still after ${n1(1 / sp(th.veil, { move: "still" }))} s.`),
    card(grey, "Casting while hidden", "heard = 70% − silent casting ÷ 2", "For low-level magica. Each tier of spell above the first adds 10%. 5% at least.", `Novice ${p1(S.castHeard(10))}, Master Thief ${p1(S.castHeard(th["silent casting"]))}.`),
    card(grey, "The first hit", "opener = 150% + ambush ÷ 2", "On your first hit from hiding, before any critical hit.", `Master Thief: ${p1(S.opener(th.ambush))}.`),
    card(gold, "Locks, pockets and patrols", "success = 50% + (your points − difficulty) ÷ 2", "A lock, terminal or pocket has difficulty 12 a tier, a patrol's scanner 10 a tier. Always between 5% and 95%.", `Tier 5 lock: a Novice Thief opens it ${p1(S.check(15, 60))} of the time, a Master ${p1(S.check(th.lockpicking, 60))}, a Thief who is also a Smuggler ${p1(S.check(S.eff(th.lockpicking + MODS.smuggler.lockpicking), 60))}.`),
    card(gold, "Hacking and hotwiring", "success = 50% + (slicing − 12 × tier) ÷ 2", "Thieves hack up to tier 4, for half a Smuggler's payout, and can't touch weapons or armor. Hotwiring rolls the same way. The points are the same slicing points, so a Thief who becomes a Smuggler starts ahead.", `Tier 2 terminal: a Novice Thief gets in ${p1(S.check(10, 24))} of the time, a Master ${p1(S.check(S.eff(th.slicing), 24))}. Tier 4: a Master Thief ${p1(S.check(S.eff(th.slicing), 48))}, a Master Smuggler ${p1(S.check(S.eff(MODS.smuggler.slicing), 48))}, both ${p1(S.check(S.eff(th.slicing + MODS.smuggler.slicing), 48))}.`),
    card(gold, "Smuggling pay", "pay = cargo value × (1 + underworld contacts ÷ 200) × patrol tier bonus", "Each patrol you pass adds 10%. Thief and Smuggler contraband points add up.", `Past a tier 5 patrol unseen: Master Thief ${p1(S.check(S.eff(th.contraband), 50))}, Master Smuggler ${p1(S.check(S.eff(MODS.smuggler.contraband), 50))}, both ${p1(S.check(S.eff(MODS.smuggler.contraband + th.contraband), 50))}.`),
  ].join("");

  const cr = (a, e, r, c) => S.craft({ assembly: a, experimentation: e, resources: r, complexity: c });
  const novice = cr(20, 20, 850, 40), master = cr(ws["weapon assembly"], ws["weapon experimentation"], 850, 40), poor = cr(100, 100, 450, 40);
  $("#fxCraft").innerHTML = [
    card(gold, "1. Resources set the ceiling", "resource score = each stat × its weight, averaged over what you put in", "Nothing you make can beat what it's made of. That's why a good spawn of ore is worth a trip, and why surveyors get paid."),
    card(gold, "2. Assembly sets the start", "roll = d100 + assembly ÷ 2", `${S.START.map(([n, top, v], i) => `${n} ${i ? S.START[i - 1][1] : "under " + top}${i ? (top === Infinity ? "+" : "–" + (top - 1)) : ""}: start at ${p1(v)}`).join(". ")} of the ceiling.`),
    card(gold, "3. Experiments climb from there", "experiments = experimentation ÷ 10<br>each works: 50% + (experimentation − complexity) ÷ 2", "A success adds 3.5% of the ceiling, a failure takes 1% off. Simple items have complexity 20, weapons 40, relics 70."),
    card(gold, "What that makes", "quality = resource score × (start + experiments)", "Quality sets the grade: Common 200, Good 400, Superior 550, Exceptional 750, Masterwork 900. The grade sets damage or armor and the number of bonuses.", `With 850 resources, on average: 20 points makes ${novice.quality} (${novice.grade}), a Master Weaponsmith ${master.quality} (${master.grade}). The same master with 450 resources makes ${poor.quality} (${poor.grade}).`),
  ].join("");
  for (const [n, who, mats, stats, c, text] of RECIPES) $("#recipeRows").append(el("tr", {}, `<td><b>${n}</b><br><small style="color:var(--muted)">complexity ${c}</small></td><td>${who}</td><td>${mats}</td><td>${stats}</td><td>${text}</td>`));

  // starters side by side
  /*@starters*/
  const WHY = ["Takes hits best; Taunt and Intimidate", "Safe from 34 m away", "Has to get close and has little armor", "Short range; best when it opens from hiding", "Spends Mind; weaker with Omen", "Stops to Ground; backlash if it doesn't", "Cheapest spells; weaker than leaning fully", "Armor, drain or speed from swapping forms", "Heals, walls and roots between attacks"];
  starterCheck(MODS, ABILITIES).forEach((r, i) => $("#smStart").append(el("tr", {}, `<td><b>${r.who}</b></td><td>${r.how}</td><td class="num">${Math.round(r.dps)}</td><td class="num">${r.shield ? Math.round(r.shield) : "—"}</td><td>${WHY[i]}</td>`)));

  // every modifier
  const who = {}; for (const p of PD) { for (const [m, v] of Object.entries(MODS[p.k])) (who[m] ??= []).push([p.name, v]); }
  const byFam = S.FAMILIES.map(f => [f, Object.keys(who).filter(m => S.family(m) === f).sort()]).filter(([, ms]) => ms.length);
  const drawMods = () => { const q = $("#modSearch").value.trim().toLowerCase(); let h = "", g = "";
    for (const [f, ms] of byFam) { const hit = ms.filter(m => !q || [m, f.name, f.group, ...who[m].map(x => x[0])].join(" ").toLowerCase().includes(q)); if (!hit.length) continue;
      if (f.group !== g) { g = f.group; h += `<tr><td colspan="3" style="background:var(--panel2);font:600 12px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--gold)">${g}</td></tr>`; }
      const long = hit.length > 6 && !q; h += `<tr><td><b>${f.name}</b></td><td>${f.rule}</td><td>${long ? `<details><summary style="cursor:pointer;color:var(--muted)">${hit.length} modifiers</summary>` : ""}${hit.map(m => `<div><span class="pk">${m}</span> <small style="color:var(--muted)">${who[m].map(([n, v]) => n + " " + v).join(", ")}${who[m].length > 1 ? " = " + who[m].reduce((a, x) => a + x[1], 0) : ""}</small></div>`).join("")}${long ? "</details>" : ""}</td></tr>`; }
    $("#modRows").innerHTML = h || '<tr><td colspan="3">No modifier matches.</td></tr>'; };
  $("#modSearch").addEventListener("input", drawMods); drawMods();

  // calculator
  const SKILLS = ["unarmed", "one-hand", "two-hand", "polearm", "pistol", "rifle", "carbine"], BASE = { unarmed: 2, "one-hand": 1.8, "two-hand": 2.6, polearm: 2.4, pistol: 2, rifle: 3, carbine: 2.2 };
  const people = [["new", "Novice with nothing yet", {}], ...PD.filter(p => p.start).map(p => [p.k, "Master " + p.name, MODS[p.k]]), ...BUILDS.map(([n, , parts]) => ["b" + n, n + " (build)", S.total(parts.flatMap(([k, b]) => boxesOf(BYK[k], b)))]), ["arc", "Master Weaponsmith + Artisan", S.total([...boxesOf(BYK.artisan, "all"), ...boxesOf(BYK.weaponsmith, "all")])]];
  for (const [v, l] of people) $("#labWho").append(el("option", { value: v }, l)); $("#labWho").value = "thief";
  let L = {}; const fields = { f: [["acc", "Accuracy"], ["spd", "Speed"], ["dmg", "Damage points"], ["def", "Melee defense"]], c: [["cacc", "Casting accuracy"], ["cspd", "Casting speed"], ["omni", "Omni power"], ["omen", "Omen power"], ["conc", "Concentration"], ["sd", "Spell damage"], ["ctl", "Strain control"]], h: [["veil", "Hiding"], ["sil", "Silent casting"], ["amb", "Ambush"], ["lock", "Lockpicking or slicing"], ["con", "Contraband"], ["cts", "Underworld contacts"]], k: [["asm", "Assembly"], ["exp", "Experimentation"]] };
  const load = () => { const m = people.find(x => x[0] === $("#labWho").value)[2], w = SKILLS.slice().sort((a, b) => (m[b + " accuracy"] || 0) - (m[a + " accuracy"] || 0))[0], craft = Object.keys(m).filter(k => / assembly$/.test(k)).sort((a, b) => m[b] - m[a])[0], best = re => Math.max(0, ...Object.entries(m).filter(([k]) => re.test(k)).map(x => x[1]));
    L = { w, acc: m[w + " accuracy"] || 0, spd: m[w + " speed"] || 0, dmg: m[w + " damage"] || 0, def: m["melee defense"] || 0, cacc: m["casting accuracy"] || 0, cspd: m["casting speed"] || 0, omni: m["omni power"] || 0, omen: m["omen power"] || 0, conc: m.concentration || 0, sd: m["spell damage"] || 0, ctl: m["strain control"] || 0, chan: m.channeling || 0,
      veil: best(/^(veil|camouflage|rifle concealment chance)$/), sil: m["silent casting"] || 0, amb: m.ambush || 0, lock: best(/^(lockpicking|slicing)$/), con: m.contraband || 0, cts: m["underworld contacts"] || 0, asm: m[craft] || 0, exp: m[(craft || "").replace("assembly", "experimentation")] || 0 };
    const ins = g => `<div class="ins">${fields[g].map(([k, l]) => `<label>${l}<input type="number" min="0" max="400" step="5" data-k="${k}" value="${L[k]}"></label>`).join("")}</div><dl id="lab_${g}"></dl>`;
    $("#labOuts").innerHTML = [["f", red, `Fighting: ${w}`], ["c", cy, "Casting"], ["h", grey, "Hiding and smuggling"], ["k", gold, craft ? "Crafting: " + craft.replace(" assembly", "") : "Crafting"]].map(([g, c, t]) => `<div class="out" style="--c:${c}"><h4>${t}</h4>${ins(g)}</div>`).join("");
    $("#labOuts").querySelectorAll("input").forEach(i => i.oninput = () => { L[i.dataset.k] = Math.min(400, Math.max(0, +i.value || 0)); calc(); }); calc(); };
  const calc = () => { const t = +$("#labTier").value, b = +$("#labBal").value, r = +$("#labRes").value, def = 12 * t, lv = t * 5, me = +$("#labLv").value, over = lv - me;
    $("#labTierT").textContent = `tier ${t}, level ${lv}`; $("#labLvT").textContent = me; $("#labResT").textContent = r; $("#labBalT").textContent = Math.abs(b) <= S.STILL ? `${b} (Still Point)` : b > 0 ? `+${b} Omni` : `${b} Omen`;
    const put = (g, rows) => $("#lab_" + g).innerHTML = rows.map(([a, c]) => `<dt>${a}</dt><dd>${c}</dd>`).join("");
    const m = { acc: L.acc, def, levelsBelow: over }, sw = S.swing(BASE[L.w], L.spd), crit = 0.1 + S.spareCrit(m), armor = 30 * t, cut = 1 - armor / (armor + 280 + 22 * me), hit = 98.7 * 2.2 * BASE[L.w] / 2 * S.damageMul(L.dmg) * S.levelMul(-over) * cut;
    put("f", [["Misses", p1(S.miss(m))], ["Critical chance", p1(crit)], ["Attacks every", sw.toFixed(2) + " s"], ["Average hit", Math.round(hit)], ["Damage a second, basic attacks", Math.round(hit * (1 - S.miss(m)) * 0.96 * (1 + crit * 0.6) / sw)], ["Enemy misses you", p1(S.miss({ acc: def, def: L.def, levelsBelow: -over }))], ["A stun of yours lands", p1(S.state(L.acc, 10 * t).chance)]]);
    const src = b < 0 ? "Omen" : "Omni", sm = { acc: L.cacc, def: 8 * t, levelsBelow: over };
    put("c", [["Casting from", src], ["Resisted", p1(S.miss(sm))], ["Spell strength", "×" + (S.damageMul(L.sd) * S.damageMul(src === "Omen" ? L.omen : L.omni) * S.leanMul(src, b)).toFixed(2)], ["A 2 s cast takes", S.castTime(2, L.cspd).toFixed(2) + " s"], ["Keep casting after a 12% hit", p1(S.keepCast(L.conc, 0.12))], ["A 50 Mind spell costs", Math.round(S.mindCost(50, L.chan, b))], ["Backlash at 60 Strain", src === "Omen" ? p1(S.backlash(60, L.ctl, b)) : "none"]]);
    const see = o => 1 / Math.max(1e-3, S.spotted({ detect: S.npcDetect(t), veil: L.veil, ...o }));
    put("h", [["Sneaking at 10 m, seen after", n1(see({})) + " s"], ["Same, with Fade", n1(see({ invisible: true })) + " s"], ["A spell gives you away", p1(S.castHeard(L.sil))], ["First hit from hiding", p1(S.opener(L.amb))], ["Opens the lock", p1(S.check(S.eff(L.lock), 12 * t))], ["Cargo passes the scan", p1(S.check(S.eff(L.con), 10 * t))], ["Smuggling pay", "+" + p1(S.eff(L.cts) / 200)]]);
    const c = S.craft({ assembly: L.asm, experimentation: L.exp, resources: r, complexity: 40 });
    put("k", [["Average start", p1(c.start)], ["Experiments", c.points], ["Each one works", p1(c.success)], ["Average quality", c.quality], ["Grade", c.grade]]); };
  $("#labWho").onchange = load; for (const i of ["labLv", "labTier", "labBal", "labRes"]) $("#" + i).oninput = calc; load();
}
