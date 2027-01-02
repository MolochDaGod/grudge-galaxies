// ---- skill math section: every number here is computed by SKILLMATH, none is typed in ----
{
  const S = SKILLMATH, p1 = v => (Math.round(v * 1000) / 10) + "%", n1 = v => (Math.round(v * 10) / 10).toLocaleString();
  const boxesOf = (p, br) => [p.novice, ...p.branches.flatMap((b, i) => br === "all" || br.includes(i) ? b.boxes : []), ...(br === "all" ? [p.master] : [])].filter(b => !b.missing);
  const MODS = {}; for (const p of PD) MODS[p.k] = S.total(boxesOf(p, "all"));

  // starters
  const NEWS = [
    ["thief", "Everything from the dark side of the street", "Fade in, hack the door, hotwire the loader, leave with the goods. If someone turns around, the first knife or pistol hit from hiding does up to double damage. Small Omni and Omen spells can be cast without showing yourself.", "Agility · Dexterity · Tactics", "Knives, fists, pistols", "Hide → open hard → finish or run → sell it in another town"],
    ["invoker", "Star magic from two sources", "Omni spells shield and mend you while they burn. Omen spells hit harder and build Strain, which can bite back. Mix them: shield up with one, break things with the other, and let the Strain out before it bites.", "Intellect · Wisdom", "Staves, orbs, tomes", "Shield up with Omni → break them with Omen → Ground the Strain → Syzygy"],
    ["formweaver", "Bodies and matter, rewoven", "Wear a form that suits the moment, tie threads to friends, and put a wall or a bridge where there wasn't one. Forms use fists and claws, so Brawler points count.", "Wisdom · Intellect · Vitality", "Fists, orbs, woven blades", "Pick a form → bind and mend → reshape the ground → swap form"]];
  for (const [k, sub, text, at, wp, loop] of NEWS) { const p = BYK[k]; const opens = PD.filter(e => [...(e.altReq || []), ...e.uiReq].some(r => BOX2PROF[r] === p)).map(e => e.name);
    $("#newStarters").append(el("div", { class: "card", style: `--c:${CATCOL[p.cat]}` }, `<h4>${p.name}</h4><div class="sub">${sub}</div><p>${text}</p><dl class="kv"><dt>Attributes</dt><dd>${at}</dd><dt>Fights with</dt><dd>${wp}</dd><dt>A fight goes</dt><dd>${loop}</dd><dt>Branches</dt><dd>${p.branches.map(b => b.label).join(" · ")}</dd><dt>Opens</dt><dd>${opens.join(", ")}</dd></dl>`)); }

  // rules
  $("#smRules").innerHTML = [["Add up", "every point with the same name, from every profession, plus food and gear."],
    ["1 point = 1%", "for almost everything: speed, toughness, spell power, hiding, locks, healing, gathering."],
    ["2 points = 1%", "for hitting and for defense. <b>10 points = 1 experiment</b> when crafting. <b>1 point = 1</b> for anything you can count."]].map(([a, b]) => `<li><div><b>${a}</b> ${b}</div></li>`).join("");

  const card = (c, t, f, text, eg) => `<div class="card" style="--c:${c}"><h4>${t}</h4><code>${f}</code><p>${text}</p>${eg ? `<p class="eg">${eg}</p>` : ""}</div>`;
  const red = "var(--combat)", cy = "var(--magic)", gold = "var(--crafting)", grey = "#a99be0", vi = "var(--social)";
  const M = k => MODS[k], sum = (m, ...ks) => ks.reduce((a, k) => a + (M(k)[m] || 0), 0), p0 = v => Math.round(v * 100) + "%";
  const D = t => 12 * t, acc1 = sum("unarmed accuracy", "brawler"), acc2 = sum("unarmed accuracy", "brawler", "unarmed"), spd1 = sum("unarmed speed", "brawler"), spd2 = sum("unarmed speed", "brawler", "unarmed"), dg = sum("dodge", "1hsword");
  $("#fxFight").innerHTML = [
    card(red, "Hitting", "hit = 66% + (your accuracy − their defense) ÷ 2", "Someone with no skill at all hits two times in three. Defense stops counting at 125. Never under 5%.", `Tier 3 enemy, defense ${D(3)}: a Master Brawler's fists (${acc1}) hit ${p0(S.hit(acc1, D(3)))}. Tier 8, defense ${D(8)}: ${p0(S.hit(acc1, D(8)))}, or ${p0(S.hit(acc2, D(8)))} once Omni Palm Artist is mastered too (${acc2}).`),
    card(red, "Attack speed", "time = weapon speed × (100% − speed)", "One second is the fastest anything swings or shoots. At 100 speed, every weapon does.", `Fists are 3.0 s. Master Brawler, ${spd1} speed: ${n1(S.swing(3, spd1))} s. With Omni Palm Artist, ${spd2} speed: ${n1(S.swing(3, spd2))} s.`),
    card(red, "Toughness", "damage taken = damage × (100% − toughness)", "Only while that weapon is in your hands, and after armor. 75 at most.", `A Master Brawler takes ${p0(1 - S.taken(sum("unarmed toughness", "brawler")))} less with fists; with Omni Palm Artist, ${p0(1 - S.taken(sum("unarmed toughness", "brawler", "unarmed")))} less.`),
    card(red, "Dodge, block, counterattack", "chance = (100 + your skill − their accuracy) ÷ 5, as a percentage", "A second chance, rolled only when an attack would have hit. You need at least 1 point to try.", `A Master Fencer has ${dg} dodge. Against 60 accuracy: ${p0(S.evade(dg, 60))}. Against 150: ${p0(S.evade(dg, 150))}.`),
    card(vi, "Stun, blind, dizzy, knockdown, fear", "chance = strength of the attack − their defense × 2 ÷ 3", "Every ability has a strength, 80 unless it says otherwise. The same state can't land on the same target again for 15 s.", `Strength 80 against no defense: ${p0(S.state(80))}. Against 60 stun defense: ${p0(S.state(80, 60))}. Against 120: ${p0(S.state(80, 120))}.`),
    card(red, "Unarmed damage", "fist damage = your knuckles' damage + unarmed damage ÷ 4", "Only fists get this. Other weapons get better by being better made.", `Brawler and Omni Palm Artist together have ${sum("unarmed damage", "brawler", "unarmed")}: +${Math.floor(sum("unarmed damage", "brawler", "unarmed") / 4)} damage on every hit, next to ${Math.round((28 + 3 * 22) * 1.05)} from tier 3 knuckles.`),
  ].join("");

  $("#smSources").innerHTML = [
    [`<b style="color:#22d3ee">Omni spells</b>`, "20% of the damage becomes a shield on you. Healing, shields, light, gravity, thread.", "Nothing extra."],
    [`<b style="color:#ff8a7e">Omen spells</b>`, "10% more damage. Draining, fear, hiding, false shapes.", "Each one adds 6 Strain. Carry too much and a spell can backlash."],
  ].map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("");
  const iv = M("invoker"), th = M("thief"), sm = M("smuggler"), fw = M("formweaver"), sw = M("starweaver"), sh = M("shifter"), my = M("mystic"), ws = M("weaponsmith");
  $("#fxCast").innerHTML = [
    card(cy, "Spell power", "damage = spell × (100% + spell damage + source power)", "At an ancient site, its own source is 10% stronger.", `A Master Invoker has ${iv["spell damage"]} spell damage and ${iv["omni power"]} Omni power: +${p0(S.power(iv["spell damage"], iv["omni power"]) - 1)}.`),
    card(cy, "Landing a spell", "land = 66% + (casting accuracy − magica defense) ÷ 2", "Spells can't be dodged or blocked. One that doesn't land does half damage and has no effect."),
    card(cy, "Casting under fire", "cast time = spell × (100% − casting speed)<br>keep casting when hit = 50% + concentration − share of Health lost", "No cast is shorter than a second.", `Hit for 12% of your Health: ${p0(S.keepCast(10, 0.12))} for a Novice Invoker, ${p0(S.keepCast(iv.concentration, 0.12))} for a Master.`),
    card("#ff8a7e", "Strain and backlash", "backlash = Strain − 20 − strain control, as a percentage", "50% at most. Strain fades by 2 a second, and Ground lets 60 out. On a backlash the spell still lands, and you pay 4% of your Health.", `At 60 Strain: ${p0(S.backlash(60))} untrained, ${p0(S.backlash(60, iv["strain control"]))} for a Master Invoker.`),
  ].join("");

  $("#fxFold").innerHTML = [
    card(cy, "Folding", "distance = ability distance × (100% + folding)<br>miss by = 5% of the distance × (100% − folding)", "Folding to an Anchor Star never misses. Passengers is the number of people you can take; a vehicle brings everyone aboard.", `Company Fold over 300 m: fresh from Passage III, with no Folding boxes, you land ${n1(S.foldMiss(300, 20))} m off with 10 people. A Master lands exactly, with ${sw.passengers}, and reaches ${n1(S.foldRange(300, sw.folding))} m.`),
    card(cy, "Forms", "form bonus = the form's own × (100% + form mastery)", "Formweaver and Shifter form mastery add up.", `Ridgeback Form takes 12% off damage. At ${fw["form mastery"]} form mastery that's ${p0(0.12 * (1 + fw["form mastery"] / 100))}, at ${fw["form mastery"] + sh["form mastery"]} it's ${p0(0.12 * (1 + (fw["form mastery"] + sh["form mastery"]) / 100))}.`),
    card(gold, "Magica weapons and armor", "Charge = quality ÷ 10<br>source effect = quality ÷ 100, as a percentage, × (100% + attunement)", "Each hit given or taken spends 1 Charge; it returns 1 every 10 s. Omni shields you. Omen is extra damage, or damage sent back. Machine has half the effect and never runs out.", `An 800 quality weapon from a Master Mystic: ${S.charge(800)} Charge and ${p0(S.sourceEffect(800, my.attunement))} on every hit.`),
  ].join("");

  const seen = (v, t, o = {}) => S.spotted({ senses: S.npcSenses(t), hiding: v, ...o });
  $("#fxHide").innerHTML = [
    card(grey, "Staying hidden", "noticed = (50% + their senses − your hiding) × movement × closeness", "They look once every 3 seconds. Movement: still ×0.5, sneaking ×1, running ×2. Closeness: full beside them, half at 10 m, nothing at 20 m. An enemy has 10 senses a tier. Fade and Blend add 40 hiding.", `Sneaking 10 m from a tier 3 guard: ${p0(seen(15, 3))} a look for a Novice Thief, ${p1(seen(th.veil, 3))} for a Master.`),
    card(grey, "Casting while hidden", "heard = 70% − silent casting", "Low-level magica only. Never under 5%.", `Novice Thief ${p0(S.castHeard(10))}, Master ${p0(S.castHeard(th["silent casting"]))}.`),
    card(grey, "The first hit", "first hit from hiding = 150% + ambush", "Before any critical hit.", `Master Thief: ${p0(S.opener(th.ambush))}.`),
    card(gold, "Locks, pockets, hacking, hotwiring", "success = 50% + your skill − difficulty", "Difficulty is 12 a tier. Between 5% and 95%. Thieves hack and hotwire up to tier 4; weapons and armor are for Smugglers.", `Tier 4 terminal: Novice Thief ${p0(S.check(10, 48))}, Master Thief ${p0(S.check(th.slicing, 48))}, Master Smuggler ${p0(S.check(sm.slicing, 48))}.`),
    card(gold, "Patrols", "passed = 50% + contraband − scanner", "A patrol's scanner is 10 a tier. Hotwired vehicles make it 20 harder.", `Tier 8 patrol: Master Thief ${p0(S.check(th.contraband, 80))}, Master Smuggler ${p0(S.check(sm.contraband, 80))}, both ${p0(S.check(th.contraband + sm.contraband, 80))}.`),
    card(gold, "Smuggling pay", "pay = cargo value × (100% + underworld contacts)", "Each patrol you pass adds 10%.", `Master Smuggler: +${sm["underworld contacts"]}%.`),
  ].join("");

  const cr = (a, e, r, c) => S.craft({ assembly: a, experimentation: e, resources: r, complexity: c });
  const novice = cr(20, 20, 850, 40), master = cr(ws["weapon assembly"], ws["weapon experimentation"], 850, 40), poor = cr(100, 100, 450, 40);
  $("#fxCraft").innerHTML = [
    card(gold, "1. Resources set the ceiling", "resource score = each stat × its weight, averaged over what you put in", "Nothing you make can beat what it's made of. That's why a good spawn of ore is worth a trip, and why surveyors get paid."),
    card(gold, "2. Assembly sets the start", "roll = d100 + assembly", S.START.map(([n, top, v], i) => `${n}, ${i === 0 ? "under " + top : top === Infinity ? S.START[i - 1][1] + " and up" : S.START[i - 1][1] + " to " + (top - 1)}: start at ${p0(v)} of the ceiling.`).join(" ")),
    card(gold, "3. Experiments climb from there", "experiments = experimentation ÷ 10<br>each works = 50% + experimentation − complexity", "A success adds 3%, a failure takes off 1%. Simple items have complexity 20, weapons 40, magica gear 70."),
    card(gold, "What that makes", "quality = resource score × (start + experiments)", "Common 200, Good 400, Superior 550, Exceptional 750, Masterwork 900. The grade sets damage or armor and the number of bonuses.", `With 850 resources, on average: 20 points makes ${novice.quality} (${novice.grade}), a Master Weaponsmith ${master.quality} (${master.grade}). The same master with 450 resources makes ${poor.quality} (${poor.grade}).`),
  ].join("");
  for (const [n, who, mats, stats, c, text] of RECIPES) $("#recipeRows").append(el("tr", {}, `<td><b>${n}</b><br><small style="color:var(--muted)">complexity ${c}</small></td><td>${who}</td><td>${mats}</td><td>${stats}</td><td>${text}</td>`));

  // starters side by side
  /*@starters*/
  const WHY = ["Takes hits best; Taunt and Intimidate", "Safe from 34 m away", "Has to get close and has little armor", "Short range; best when it opens from hiding", "Shields itself; spends Mind", "Has to stop and Ground", "Some shield, some Strain; most buttons to press", "Armor, drain or speed from swapping forms", "Heals, walls and roots between attacks"];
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
  const SKILLS = ["unarmed", "one-hand", "two-hand", "polearm", "pistol", "rifle", "carbine"];
  const people = [["new", "No skill at all", {}], ...PD.filter(p => p.start).map(p => [p.k, "Master " + p.name, MODS[p.k]]), ...BUILDS.map(([n, , parts]) => ["b" + n, n + " (build)", S.total(parts.flatMap(([k, b]) => boxesOf(BYK[k], b)))])];
  for (const [v, l] of people) $("#labWho").append(el("option", { value: v }, l)); $("#labWho").value = "thief";
  let L = {}; const fields = { f: [["acc", "Accuracy"], ["spd", "Speed"], ["def", "Melee defense"], ["tough", "Toughness"], ["dodge", "Dodge or block"], ["ud", "Unarmed damage"]], c: [["cacc", "Casting accuracy"], ["cspd", "Casting speed"], ["sd", "Spell damage"], ["omni", "Omni power"], ["omen", "Omen power"], ["conc", "Concentration"], ["ctl", "Strain control"], ["chan", "Channeling"]], h: [["veil", "Hiding"], ["sil", "Silent casting"], ["amb", "Ambush"], ["lock", "Lockpicking or slicing"], ["con", "Contraband"], ["cts", "Underworld contacts"]], k: [["asm", "Assembly"], ["exp", "Experimentation"]] };
  const load = () => { const m = people.find(x => x[0] === $("#labWho").value)[2], w = SKILLS.slice().sort((a, b) => (m[b + " accuracy"] || 0) - (m[a + " accuracy"] || 0))[0], craft = Object.keys(m).filter(k => / assembly$/.test(k)).sort((a, b) => m[b] - m[a])[0], best = re => Math.max(0, ...Object.entries(m).filter(([k]) => re.test(k)).map(x => x[1]));
    L = { w, acc: m[w + " accuracy"] || 0, spd: m[w + " speed"] || 0, def: m["melee defense"] || 0, tough: m[w + " toughness"] || 0, dodge: best(/^(dodge|block)$/), ud: m["unarmed damage"] || 0, cacc: m["casting accuracy"] || 0, cspd: m["casting speed"] || 0, sd: m["spell damage"] || 0, omni: m["omni power"] || 0, omen: m["omen power"] || 0, conc: m.concentration || 0, ctl: m["strain control"] || 0, chan: m.channeling || 0,
      veil: best(/^(veil|camouflage|rifle concealment chance)$/), sil: m["silent casting"] || 0, amb: m.ambush || 0, lock: best(/^(lockpicking|slicing)$/), con: m.contraband || 0, cts: m["underworld contacts"] || 0, asm: m[craft] || 0, exp: m[(craft || "").replace("assembly", "experimentation")] || 0 };
    const ins = g => `<div class="ins">${fields[g].map(([k, l]) => `<label>${l}<input type="number" min="0" max="400" step="5" data-k="${k}" value="${L[k]}"></label>`).join("")}</div><dl id="lab_${g}"></dl>`;
    $("#labOuts").innerHTML = [["f", red, `Fighting: ${w}`], ["c", cy, "Casting"], ["h", grey, "Hiding and smuggling"], ["k", gold, craft ? "Crafting: " + craft.replace(" assembly", "") : "Crafting"]].map(([g, c, t]) => `<div class="out" style="--c:${c}"><h4>${t}</h4>${ins(g)}</div>`).join("");
    $("#labOuts").querySelectorAll("input").forEach(i => i.oninput = () => { L[i.dataset.k] = Math.min(400, Math.max(0, +i.value || 0)); calc(); }); calc(); };
  const calc = () => { const t = +$("#labTier").value, r = +$("#labRes").value, def = 12 * t, src = $("#labSrc").value;
    $("#labTierT").textContent = "tier " + t; $("#labResT").textContent = r;
    const put = (g, rows) => $("#lab_" + g).innerHTML = rows.map(([a, c]) => `<dt>${a}</dt><dd>${c}</dd>`).join("");
    const h = S.hit(L.acc, def), sw = S.swing(S.WEAPONS[L.w], L.spd), one = (99 * S.bulk(L.w) + (L.w === "unarmed" ? L.ud / 4 : 0)) * 2.2, in1 = S.hit(def, L.def), ev = S.evade(L.dodge, def);
    put("f", [["You hit", p0(h)], ["Attacks every", n1(sw) + " s"], ["Each hit", Math.round(one)], ["Damage a second, basic attacks", Math.round(one * h / sw)], ["They hit you", p0(in1 * (1 - ev))], ["Of each hit, you take", p0(S.taken(L.tough))], ["Your stun lands (strength 80)", p0(S.state(80, 10 * t))]]);
    put("c", [["Spells land", p0(S.hit(L.cacc, 8 * t))], ["Spell damage", "+" + p0(S.power(L.sd, src === "Omen" ? L.omen : L.omni) * S.sourceMul(src) - 1)], ["A 2 s cast takes", n1(S.castTime(2, L.cspd)) + " s"], ["Keep casting after a 12% hit", p0(S.keepCast(L.conc, 0.12))], ["A 50 Mind spell costs", Math.round(S.mindCost(50, L.chan))], ["Backlash at 60 Strain", src === "Omen" ? p0(S.backlash(60, L.ctl)) : "none"]]);
    put("h", [["Noticed at 10 m, each look", p1(seen(L.veil, t))], ["Same, with Fade or Blend", p1(seen(L.veil, t, { invisible: true }))], ["A spell gives you away", p0(S.castHeard(L.sil))], ["First hit from hiding", p0(S.opener(L.amb))], ["Opens the lock", p0(S.check(L.lock, 12 * t))], ["Cargo passes the patrol", p0(S.check(L.con, 10 * t))], ["Smuggling pay", "+" + L.cts + "%"]]);
    const c = S.craft({ assembly: L.asm, experimentation: L.exp, resources: r, complexity: 40 });
    put("k", [["Average start", p0(c.start)], ["Experiments", c.points], ["Each one works", p0(c.success)], ["Average quality", c.quality], ["Grade", c.grade]]); };
  $("#labWho").onchange = load; for (const i of ["labTier", "labSrc", "labRes"]) $("#" + i).oninput = calc; load();
}
