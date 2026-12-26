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
  catchUp, directive, newColony, population, RULES, SHIFT_LABEL, shiftAt, stepColony,
  type CampKind, type Colony, type Role,
} from './sim';

const HOUR_S = 100; // DAY_SECONDS (2400) / 24, as public/legacy/game.js gameHour()
const SAVE_KEY = (w: any) => 'gg_colonies_v1:' + w.id;
const absHour = () => Math.floor(Date.now() / 1000 / HOUR_S);
const ROLES: Role[] = ['Laborer', 'Artisan', 'Merchant', 'Guard', 'Captain', 'Innkeeper', 'Bard', 'Priest', 'Healer', 'Noble', 'Traveler', 'Villager', 'Trainer'];
const MARKET = /market|stall|fountain|plaza/;
const TAVERN = /cantina|tavern|inn|theater/;

interface PlanetColonies { w: any; list: Colony[]; byPoi: Map<number, Colony>; raiders: Map<string, Colony[]> }

export const colonyStats = { planets: 0, colonies: 0, steps: 0, directives: 0, events: 0 };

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
      out.push(newColony({ id: `${w.id}:${q.id}`, name: q.name || 'Settlement', kind: 'city', x: q.x, z: q.z, r: q.r, pop, hour }));
    } else if (q.cat === 'camp') {
      const members = (q.members || []).map((i: number) => P[i]).filter((p: any) => p && p.k === 'npc' && p.g && p.g.kind !== 'friendly');
      if (!members.length) continue;
      const ck = q.colony || q.deployed; // World DB archetype behaviour, else the legacy deployment kind
      const camp: CampKind = ck === 'dark' || ck === 'research' || ck === 'bandit' || ck === 'wild' ? ck
        : members.some((p: any) => p.g.cat === 'undead') ? 'dark' : members.some((p: any) => p.g.cat === 'orcs') ? 'bandit' : 'wild';
      const role: Role = camp === 'dark' ? 'Adept' : camp === 'research' ? 'Researcher' : 'Raider';
      out.push(newColony({ id: `${w.id}:${q.id}`, name: q.name || 'Camp', kind: 'camp', camp, x: q.x, z: q.z, r: q.r, pop: { [role]: members.length * 2 }, hour }));
    }
  }
  return out;
}

function raidersFor(c: Colony, list: Colony[]): Colony[] {
  if (c.kind !== 'city') return [];
  return list
    .filter((k) => k.kind === 'camp' && k.camp !== 'wild' && k.camp !== 'research' && population(k) > 0 && Math.hypot(k.x - c.x, k.z - c.z) < RULES.raidRadius)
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
    const now = absHour();
    const list = buildColonies(w, now);
    try {
      const saved = JSON.parse(localStorage.getItem(SAVE_KEY(w)) || '{}');
      for (const c of list) { const s = saved[c.id]; if (s && typeof s.hour === 'number') Object.assign(c, s); }
    } catch { /* corrupt save: start fresh */ }
    const byPoi = new Map<number, Colony>();
    for (const q of w.pois) { const c = list.find((k) => k.id === `${w.id}:${q.id}`); if (c) byPoi.set(q.id, c); }
    const raiders = new Map<string, Colony[]>();
    for (const c of list) raiders.set(c.id, raidersFor(c, list));
    const pc: PlanetColonies = { w, list, byPoi, raiders };
    const ev = catchUp(list, now, (c) => raiders.get(c.id) || []);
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

  // ---- residents follow the colony: wrap the legacy daily route ----
  B.wrap('dailyRoute', (orig) => function (this: unknown, u: any, ai: any, g: any, w: any) {
    const r = orig.call(this, u, ai, g, w);
    const c = cur && cur.w === w ? colonyAt(u.home.x, u.home.z) : null;
    if (!c || c.kind !== 'city') return r;
    const d = directive(c, g.role || 'Villager', B.fn.gameHour());
    ai.colonyWhy = d.why;
    colonyStats.directives++;
    const q = w.pois.find((p: any) => `${w.id}:${p.id}` === c.id);
    const seed = (g.name || 'x').length * 131 + Math.floor(B.fn.gameHour());
    if (d.goal === 'rest' || d.goal === 'curfew') { u.target = { x: u.home.x, z: u.home.z }; u.path = null; ai.goal = 'rest'; return true; }
    if (d.goal === 'gather' && q) {
      const spot = B.fn.citySpot(w, q, shiftAt(B.fn.gameHour()) === 'evening' ? TAVERN : MARKET, seed);
      if (spot) { u.target = spot; u.path = null; ai.goal = 'gather'; return true; }
    }
    return r;
  });

  // ---- the card ----
  const card = document.createElement('div');
  card.id = 'colonyCard';
  card.setAttribute('role', 'status');
  card.style.cssText = 'position:fixed;left:12px;top:132px;z-index:30;max-width:270px;padding:9px 11px;border-radius:8px;'
    + 'background:rgba(10,12,18,.82);border:1px solid rgba(214,178,92,.45);color:#e9dfc6;font:12px/1.35 system-ui,sans-serif;'
    + 'pointer-events:none;display:none;box-shadow:0 4px 18px rgba(0,0,0,.35)';
  document.body.appendChild(card);
  const fmt = (v: number) => (v >= 1000 ? (v / 1000).toFixed(1) + 'k' : Math.round(v).toString());
  const sign = (v: number) => (v > 0.05 ? `<span style="color:#9fd39a">+${v.toFixed(1)}</span>` : v < -0.05 ? `<span style="color:#e59a8a">${v.toFixed(1)}</span>` : '<span style="opacity:.6">±0</span>');
  const bar = (v: number, colr: string) => `<span style="display:inline-block;width:64px;height:6px;background:rgba(255,255,255,.12);border-radius:3px;vertical-align:middle"><span style="display:block;width:${Math.round(v * 0.64)}px;height:6px;background:${colr};border-radius:3px"></span></span>`;
  function renderCard() {
    const on = !!cur && B.level === 'ground' && B.groundMode === 'play' && B.groundWorld === cur.w;
    const c = on ? colonyAt(B.play.x, B.play.z, 1.15) : null;
    if (!c) { card.style.display = 'none'; return; }
    const p = population(c), h = B.fn.gameHour();
    const top = Object.entries(c.pop).filter(([, v]) => v).sort((a, b) => (b[1] || 0) - (a[1] || 0)).slice(0, 4).map(([k, v]) => `${k} ${v}`).join(' · ');
    const last = c.log.slice(-2).reverse().map((l) => `<div style="opacity:.75">• ${l.text}</div>`).join('');
    card.innerHTML = c.kind === 'city'
      ? `<div style="font-weight:600;color:#f1cf7a">${c.name}</div>`
        + `<div>${p} residents · ${SHIFT_LABEL[shiftAt(h)]}</div><div style="opacity:.7;font-size:11px">${top}</div>`
        + `<div style="margin-top:4px">Food ${fmt(c.stock.food)} ${sign(c.rate.food)}/h · Materials ${fmt(c.stock.materials)} · Credits ${fmt(c.stock.credits)}</div>`
        + `<div>Morale ${bar(c.morale, '#d6b25c')} Security ${bar(c.security, '#7fb2e5')}</div>`
        + (c.threat > 5 ? `<div style="color:${c.threat > c.security ? '#e59a8a' : '#e6c27a'}">Threat ${Math.round(c.threat)}: ${(cur!.raiders.get(c.id) || [])[0]?.name || 'raiders'} nearby</div>` : '')
        + last
      : `<div style="font-weight:600;color:#e59a8a">${c.name}</div><div>${p} ${c.camp === 'dark' ? 'adepts' : c.camp === 'research' ? 'researchers' : 'raiders'} · supplies ${fmt(c.stock.food)}</div>${last}`;
    card.style.display = 'block';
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
      if (now > lastHour) {
        for (let hr = Math.max(lastHour + 1, now - 3); hr <= now; hr++) {
          for (const c of cur.list) if (c.kind === 'camp' && c.hour < hr) stepColony(c, hr);
          for (const c of cur.list) if (c.kind === 'city' && c.hour < hr) {
            const ev = stepColony(c, hr, { raiders: cur.raiders.get(c.id) || [] });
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
    step: (hours = 1) => { if (!cur) return []; const out: string[] = []; const to = Math.max(...cur.list.map((c) => c.hour)) + hours; out.push(...catchUp(cur.list, to, (c) => cur!.raiders.get(c.id) || [], hours)); save(); renderCard(); return out; },
    directive: (c: Colony, role: string) => directive(c, role, B.fn.gameHour()),
  };
}
