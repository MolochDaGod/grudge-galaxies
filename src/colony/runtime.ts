/**
 * Living colonies in the running game (sim: ./sim.ts).
 *
 * - Built per planet the first time you land, from that planet's city POIs and the townsfolk inside them, and its camps.
 * - Stepped once per game hour (100 s real time) while you are on the planet; when you come back after a while the
 *   missed hours are caught up (at most 3 game days), so towns have moved on: grown, gone hungry, been raided.
 * - Saved in the browser (localStorage, per planet), so the history survives reloads.
 * - Townsfolk follow it: src/colony wraps the legacy dailyRoute so a resident's next destination comes from the colony's
 *   shift and state (work, market queue when food is short, tavern, home at night, curfew when raiders are near; guards
 *   patrol harder when the threat beats security).
 * - A colony card shows the settlement you are standing in; raids and departures on this planet go to the log.
 */
import { bridge, type Bridge } from '../bridge';
import {
  catchUp, directive, newColony, population, RULES, setRules, SHIFT_LABEL, shiftAt, stepColony,
  type CampKind, type Colony, type Role,
} from './sim';

const HOUR_S = 100; // DAY_SECONDS (2400) / 24, as public/legacy/game.js gameHour()
// v2: colonies keyed by their World DB id (stable across DB edits), not by POI index
const SAVE_KEY = (w: any) => 'gg_colonies_v2:' + w.id;
const colonyId = (w: any, q: any) => `${w.id}:${q.dbId || 'poi' + q.id}`;
const absHour = () => Math.floor(Date.now() / 1000 / HOUR_S);
const ROLES: Role[] = ['Laborer', 'Artisan', 'Merchant', 'Guard', 'Captain', 'Innkeeper', 'Bard', 'Priest', 'Healer', 'Noble', 'Traveler', 'Villager', 'Trainer'];
const MARKET = /market|stall|fountain|plaza/;
const TAVERN = /cantina|tavern|inn|theater/;

interface PlanetColonies { w: any; list: Colony[]; byPoi: Map<number, Colony>; raiders: (c: Colony) => Colony[] }

export const colonyStats = { planets: 0, colonies: 0, steps: 0, directives: 0, events: 0, indoors: 0 };

export function buildColonies(w: any, hour: number): Colony[] {
  const out: Colony[] = [];
  const P = w.placements || [];
  for (const q of w.pois || []) {
    if (q.cat === 'city') {
      const pop: Partial<Record<Role, number>> = {};
      for (const p of P) {
        if (p.k !== 'npc' || !p.g || p.g.kind !== 'friendly') continue;
        if (Math.hypot(p.x - q.x, p.z - q.z) > q.r * 1.05) continue;
        const role = (ROLES.includes(p.g.role) ? p.g.role : 'Villager') as Role;
        pop[role] = (pop[role] || 0) + RULES.residentsPerNpc;
      }
      // a town seeded in the World DB (data/world/planets/*.json towns[].colony.pop) starts from that population
      if (q.colonySeed) for (const [k, v] of Object.entries(q.colonySeed)) pop[k as Role] = v as number;
      if (!Object.keys(pop).length) continue;
      // every town needs someone growing food: buildout townsfolk are mostly merchants and guards
      if (!pop.Laborer) pop.Laborer = Math.max(4, Math.round(Object.values(pop).reduce((a, b) => a + (b || 0), 0) * 0.25));
      out.push(newColony({ id: colonyId(w, q), name: q.name || 'Settlement', kind: 'city', x: q.x, z: q.z, r: q.r, pop, hour }));
    } else if (q.cat === 'camp') {
      const members = (q.members || []).map((i: number) => P[i]).filter((p: any) => p && p.k === 'npc' && p.g && p.g.kind !== 'friendly');
      if (!members.length) continue;
      const ck = q.colony || q.deployed; // World DB archetype behaviour, else the legacy deployment kind
      const camp: CampKind = ck === 'dark' || ck === 'research' || ck === 'bandit' || ck === 'wild' ? ck
        : members.some((p: any) => p.g.cat === 'undead') ? 'dark' : members.some((p: any) => p.g.cat === 'orcs') ? 'bandit' : 'wild';
      const role: Role = camp === 'dark' ? 'Adept' : camp === 'research' ? 'Researcher' : 'Raider';
      out.push(newColony({ id: colonyId(w, q), name: q.name || 'Camp', kind: 'camp', camp, x: q.x, z: q.z, r: q.r, pop: { [role]: members.length * 2 }, hour }));
    }
  }
  return out;
}

/**
 * The camps that would raid city `c` this hour: each raiding camp (bandit or dark, not empty) belongs to its nearest city
 * within the raid radius, so it raids one town, not every town in reach. Worked out from current populations every time,
 * so an emptied camp drops out and the strongest surviving one leads.
 */
function raidersFor(c: Colony, list: Colony[]): Colony[] {
  if (c.kind !== 'city') return [];
  const cities = list.filter((k) => k.kind === 'city');
  return list
    .filter((k) => {
      if (k.kind !== 'camp' || k.camp === 'wild' || k.camp === 'research' || population(k) <= 0) return false;
      let best: Colony | null = null, bd = RULES.raidRadius;
      for (const t of cities) { const d = Math.hypot(k.x - t.x, k.z - t.z); if (d < bd) { bd = d; best = t; } }
      return best === c;
    })
    .sort((a, b) => population(b) - population(a));
}

export async function installColonies() {
  const B: Bridge = await bridge();
  let cur: PlanetColonies | null = null;
  let lastHour = absHour();

  const save = () => {
    if (!cur) return;
    try {
      const data: Record<string, unknown> = {};
      for (const c of cur.list) data[c.id] = { pop: c.pop, stock: c.stock, morale: c.morale, hour: c.hour, log: c.log, threat: c.threat, security: c.security };
      localStorage.setItem(SAVE_KEY(cur.w), JSON.stringify(data));
    } catch { /* private mode or full storage: the sim still runs for this visit */ }
  };

  function load(w: any): PlanetColonies | null {
    const P = w.placements || [];
    if (!P.length || !P.some((p: any) => p.g)) return null; // townsfolk are not mapped yet
    // game-loop rules for this planet: the global catalog plus the planet's own loops overrides (World DB)
    const WDB = (window as any).GG_WORLDDB;
    setRules(WDB && WDB.loopsFor ? WDB.loopsFor(w.id).colony : undefined);
    const now = absHour();
    const list = buildColonies(w, now);
    try {
      const saved = JSON.parse(localStorage.getItem(SAVE_KEY(w)) || '{}');
      for (const c of list) { const s = saved[c.id]; if (s && typeof s.hour === 'number') Object.assign(c, s); }
    } catch { /* corrupt save: start fresh */ }
    const byPoi = new Map<number, Colony>();
    for (const q of w.pois) { const c = list.find((k) => k.id === colonyId(w, q)); if (c) byPoi.set(q.id, c); }
    const raiders = (c: Colony) => raidersFor(c, list);
    const pc: PlanetColonies = { w, list, byPoi, raiders };
    const ev = catchUp(list, now, raiders);
    colonyStats.planets++;
    colonyStats.colonies = list.length;
    if (ev.length) B.fn.mmLog(`While you were away: ${ev.slice(-3).join(' · ')}${ev.length > 3 ? ` (+${ev.length - 3} more)` : ''}`, 'sys');
    return pc;
  }

  const colonyAt = (x: number, z: number, pad = 1.05): Colony | null => {
    if (!cur) return null;
    let best: Colony | null = null, bd = Infinity;
    for (const c of cur.list) { const d = Math.hypot(c.x - x, c.z - z); if (d < c.r * pad && d < bd) { bd = d; best = c; } }
    return best;
  };

  // ---- houses: generated houses of a city, inside points (just past the door) ----
  // rebuilt whenever the planet's generated buildings are (a new visit makes a new list)
  let housesSrc: any = null;
  const housesOf = new Map<string, { x: number; z: number }[]>();
  function houseFor(u: any, g: any, w: any, c: Colony): { x: number; z: number } | null {
    if (housesSrc !== w.genBuildings) { housesSrc = w.genBuildings; housesOf.clear(); }
    let L = housesOf.get(c.id);
    if (!L) {
      L = ((w.genBuildings || []) as any[]).filter((P) => P.b && P.b.kind === 'house' && Math.hypot(P.x - c.x, P.z - c.z) < c.r * 1.1)
        .map((P) => { const lz = P.b.d / 2 - 1.4; return { x: P.x + lz * P.sin, z: P.z - lz * P.cos }; }); // a step inside the front door
      housesOf.set(c.id, L);
    }
    if (!L.length) return null;
    let h = 2166136261; const s0 = String(g.name || u.home.x);
    for (let i = 0; i < s0.length; i++) h = Math.imul(h ^ s0.charCodeAt(i), 16777619);
    return L[(h >>> 0) % L.length];
  }
  // at home: out of sight until the next shift (shown again the moment the colony sends them out)
  B.wrap('gameTick', (orig) => function (this: unknown, ...a: any[]) {
    const r = orig.apply(this, a);
    for (const obj of (B.npcToons as Map<number, any>).values()) {
      const u = obj.userData, h = u && u.houseAt;
      const inside = !!(h && u.pos && Math.hypot(u.pos.x - h.x, u.pos.z - h.z) < 1.6);
      if (inside && obj.visible) { obj.visible = false; u.inHouse = true; colonyStats.indoors++; }
      else if (!inside && u && u.inHouse) { obj.visible = true; u.inHouse = false; }
    }
    return r;
  });

  // ---- residents follow the colony: wrap the legacy daily route ----
  B.wrap('dailyRoute', (orig) => function (this: unknown, u: any, ai: any, g: any, w: any) {
    const r = orig.call(this, u, ai, g, w);
    const c = cur && cur.w === w ? colonyAt(u.home.x, u.home.z) : null;
    if (!c || c.kind !== 'city') return r;
    const d = directive(c, g.role || 'Villager', B.fn.gameHour());
    ai.colonyWhy = d.why;
    colonyStats.directives++;
    const q = w.pois.find((p: any) => colonyId(w, p) === c.id);
    const seed = (g.name || 'x').length * 131 + Math.floor(B.fn.gameHour());
    if (d.goal === 'rest' || d.goal === 'curfew') {
      // residents live in the town's houses: each has one (picked by name), walks in through the door and stays in
      const h = houseFor(u, g, w, c);
      u.target = h ? { x: h.x, z: h.z } : { x: u.home.x, z: u.home.z }; u.path = null; ai.goal = 'rest'; u.houseAt = h; return true;
    }
    u.houseAt = null;
    if (d.goal === 'gather' && q) {
      const spot = B.fn.citySpot(w, q, shiftAt(B.fn.gameHour()) === 'evening' ? TAVERN : MARKET, seed);
      if (spot) { u.target = spot; u.path = null; ai.goal = 'gather'; return true; }
    }
    return r;
  });

  // ---- the card ----
  // Right side, directly under the minimap and as wide as it (so it never covers the view ahead of the player); themed
  // with the HUD's own tokens. Not a live region: it refreshes often, so screen readers are not interrupted (it is labelled instead).
  const card = document.createElement('div');
  card.id = 'colonyCard';
  card.setAttribute('aria-label', 'Settlement status');
  card.style.cssText = 'position:fixed;right:calc(12px + env(safe-area-inset-right,0px));top:calc(96px + env(safe-area-inset-top,0px));z-index:30;'
    + 'box-sizing:border-box;width:220px;max-width:calc(100vw - 24px);overflow:hidden;'
    + 'padding:7px 9px;border-radius:8px;background:var(--panel,rgba(12,16,22,.88));border:1px solid var(--cpx-line,#5a4630);'
    + 'color:var(--cpx-ink,#f4e6c8);font:11px/1.35 var(--body,system-ui,sans-serif);pointer-events:none;display:none;box-shadow:0 4px 18px rgba(0,0,0,.35)';
  document.body.appendChild(card);
  // names and log lines can come from a published World DB revision: never interpolate them as HTML
  const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));
  const fmt = (v: number) => (v >= 1000 ? (v / 1000).toFixed(1) + 'k' : Math.round(v).toString());
  const sign = (v: number) => (v > 0.05 ? `<span style="color:#9fd39a">+${v.toFixed(1)}</span>` : v < -0.05 ? `<span style="color:#e59a8a">${v.toFixed(1)}</span>` : '<span style="opacity:.6">±0</span>');
  const bar = (label: string, v: number, colr: string) => {
    const n = Math.max(0, Math.min(100, Math.round(v)));
    return `${label} <span role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${n}" style="display:inline-block;width:44px;height:6px;background:rgba(255,255,255,.12);border-radius:3px;vertical-align:middle"><span style="display:block;width:${Math.round(n * 0.44)}px;height:6px;background:${colr};border-radius:3px"></span></span> ${n}`;
  };
  let lastHtml = '';
  function renderCard() {
    const on = !!cur && B.level === 'ground' && B.groundMode === 'play' && B.groundWorld === cur.w;
    const c = on ? colonyAt(B.play.x, B.play.z, 1.15) : null;
    if (!c) { card.style.display = 'none'; lastHtml = ''; return; }
    const p = population(c), h = B.fn.gameHour();
    const top = Object.entries(c.pop).filter(([, v]) => v).sort((a, b) => (b[1] || 0) - (a[1] || 0)).slice(0, 4).map(([k, v]) => `${esc(k)} ${v}`).join(' · ');
    const last = c.log.slice(-2).reverse().map((l) => `<div style="opacity:.75">• ${esc(l.text)}</div>`).join('');
    const html = c.kind === 'city'
      ? `<div style="font-weight:600;color:var(--cpx-gold,#e8c46a)">${esc(c.name)}</div>`
        + `<div>${p} residents · ${SHIFT_LABEL[shiftAt(h)]}</div><div style="color:var(--cpx-dim,#b9a688);font-size:11px">${top}</div>`
        + `<div style="margin-top:4px">Food ${fmt(c.stock.food)} ${sign(c.rate.food)}/h · Materials ${fmt(c.stock.materials)} · Credits ${fmt(c.stock.credits)}</div>`
        + `<div style="display:flex;flex-wrap:wrap;gap:2px 10px"><span>${bar('Morale', c.morale, 'var(--accent,#f2b04a)')}</span><span>${bar('Security', c.security, '#7fb2e5')}</span></div>`
        + (c.threat > 5 ? `<div style="color:${c.threat > c.security ? '#e59a8a' : '#e6c27a'}">Threat ${Math.round(c.threat)}: ${esc(cur!.raiders(c)[0]?.name || 'raiders')} nearby</div>` : '')
        + last
      : `<div style="font-weight:600;color:#e59a8a">${esc(c.name)}</div><div>${p} ${c.camp === 'dark' ? 'adepts' : c.camp === 'research' ? 'researchers' : 'raiders'} · supplies ${fmt(c.stock.food)}</div>${last}`;
    if (html !== lastHtml) { card.innerHTML = html; lastHtml = html; } // only touch the DOM when something changed
    card.style.display = 'block';
    place();
  }
  /** under the compass when there is room; below the player frame / minimap when they reach the middle (narrow screens) */
  function place() {
    // Under the minimap, right edges aligned, the same width (at least 200 px so the lines stay readable). If something
    // already lives there (the menu buttons in narrow windows, the mission tracker) or there is no room below, sit to the
    // minimap's left, level with its top. Always kept inside the window.
    const vis = (sel: string) => {
      const e = document.querySelector(sel) as HTMLElement | null;
      if (!e || e.hidden || getComputedStyle(e).display === 'none' || getComputedStyle(e).visibility === 'hidden') return null;
      const r = e.getBoundingClientRect();
      return r.width && r.height ? r : null;
    };
    const r = vis('#mini');
    const W = innerWidth, H = innerHeight, h = card.offsetHeight || 110;
    let w = 220, right = 12, top = 96;
    if (r) {
      w = Math.min(Math.max(200, Math.round(r.width)), W - 16);
      right = Math.max(8, Math.round(W - r.right));
      top = r.bottom + 8;
      const L = W - right - w, below = { l: L, r: L + w, t: top, b: top + h };
      const hits = ['#ghActions', '#mmTrack'].map(vis).some((o) => o && o.left < below.r && o.right > below.l && o.top < below.b && o.bottom > below.t);
      if (hits || top + 60 > H - 8) {
        right = Math.round(W - r.left + 8); // beside the minimap
        top = r.top;
        if (W - right - w < 8) right = Math.max(8, W - w - 8); // no room on the left either: keep it on screen
      }
    }
    card.style.width = `${w}px`;
    card.style.right = `${right}px`;
    top = Math.max(8, Math.min(top, H - 68));
    // never run into the menu buttons / action bar at the bottom right: trim the height instead
    card.style.maxHeight = `${Math.max(60, H - top - 190)}px`;
    card.style.top = `${Math.round(top)}px`;
  }

  // ---- clock ----
  let t = 0;
  B.wrap('gameTick', (orig) => function (this: unknown, ...a: any[]) {
    const r = orig.apply(this, a);
    if (++t % 30 !== 0) return r;
    const w = B.groundWorld;
    if (B.level === 'ground' && w && (!cur || cur.w !== w)) { if (cur) save(); cur = load(w); }
    if (cur) {
      const now = absHour();
      if (now - lastHour > 3) {
        // a suspended tab or a long frame stall: run the capped catch-up (as on landing) instead of skipping hours
        const ev = catchUp(cur.list, now, cur.raiders);
        colonyStats.events += ev.length;
        if (ev.length) B.fn.mmLog(`While you were away: ${ev.slice(-3).join(' · ')}${ev.length > 3 ? ` (+${ev.length - 3} more)` : ''}`, 'sys');
        lastHour = now;
        save();
      } else if (now > lastHour) {
        for (let hr = lastHour + 1; hr <= now; hr++) {
          for (const c of cur.list) if (c.kind === 'camp' && c.hour < hr) stepColony(c, hr);
          for (const c of cur.list) if (c.kind === 'city' && c.hour < hr) {
            const ev = stepColony(c, hr, { raiders: cur.raiders(c) });
            colonyStats.events += ev.length;
            for (const e of ev) B.fn.mmLog(e, 'sys');
          }
          colonyStats.steps++;
        }
        lastHour = now;
        save();
      }
      renderCard();
    }
    return r;
  });

  (window as any).GG_COLONY = {
    get list() { return cur ? cur.list : []; },
    at: colonyAt,
    stats: colonyStats,
    step: (hours = 1) => { if (!cur) return []; const out: string[] = []; const to = Math.max(...cur.list.map((c) => c.hour)) + hours; out.push(...catchUp(cur.list, to, cur.raiders, hours)); save(); renderCard(); return out; },
    directive: (c: Colony, role: string) => directive(c, role, B.fn.gameHour()),
  };
}
