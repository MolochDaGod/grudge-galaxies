/**
 * World events you can take part in: out in the open country something happens near you, the first about 2 minutes after you
 * land and then 5–8 minutes after the previous one ends (sooner during a realm event).
 *
 *  - Incursion: a war band comes in three waves (3, 4 and 5 fighters). Beat every wave.
 *  - Hunt: a dread elite (five times the health, two tiers higher) and its escort. Kill the elite.
 *  - Hold the cache: a supply cache lies in the open. Stay within 40 m of it for 90 s while raiders keep coming.
 *
 * Each event is marked with a waypoint (` walks you there), announced with a banner, and tracked under the minimap with its
 * progress and time left. Finish it in time for credits and combat XP, scaled by the tier of the area. When the planet's own
 * realm event is running (a Worge Hunt, a Forge Surge, a Howling Blizzard…), events come more often, pay 50 % more and follow
 * its theme (a Hunt during a Worge Hunt, Hold the Cache during a Forge Surge). If an event replaces your navigation waypoint,
 * that waypoint comes back when the event ends. Walk more than 900 m away or run out of time and the event fails; its fighters leave.
 *
 * Only in play mode, outside towns, while you are on your feet. ?noevents turns it off. window.GG_ENCOUNTERS has the state
 * and stats; window.GG_ENCOUNTERS.start('hunt') starts one at once (for testing).
 */
import { bridge, type Bridge } from '../bridge';

export type EncType = 'incursion' | 'hunt' | 'defend';

export interface EncPlan {
  type: EncType;
  name: string;
  tier: number;
  limit: number; // seconds to finish
  waves: number[]; // fighters per wave (hunt: [escort + elite]; defend: raiders per wave, one wave every 15 s)
  reward: { credits: number; xp: number };
  boosted: boolean;
}

export const HOLD_SECS = 90, HOLD_R = 40, LEAVE_R = 900, DEFEND_EVERY = 15;
export const FIRST_DELAY = 120;

/** Seconds from the end of one event to the start of the next: 5–8 minutes, 40 % sooner while a realm event runs. */
export function nextDelay(r: number, boosted: boolean): number {
  const d = 300 + r * 180;
  return Math.round(boosted ? d * 0.6 : d);
}

/** Which kind of event: realm events pick their theme, otherwise incursions are the most common. */
export function chooseType(fx: string | undefined, r: number): EncType {
  if (fx === 'hunt') return 'hunt';
  if (fx === 'forge') return 'defend';
  if (fx === 'storm') return r < 0.6 ? 'defend' : 'incursion';
  if (fx === 'blizzard') return r < 0.6 ? 'incursion' : 'hunt';
  return r < 0.45 ? 'incursion' : r < 0.75 ? 'hunt' : 'defend';
}

const CAT_NAME: Record<string, string> = {
  beasts: 'Beast', reptiles: 'Saurian', orcs: 'Orc', undead: 'Dead', spiders: 'Brood', trolls: 'Troll', golems: 'Golem',
  elementals: 'Elemental', dragons: 'Drake',
};
export const catLabel = (cat: string) => CAT_NAME[cat] || (cat ? cat[0].toUpperCase() + cat.slice(1).replace(/s$/, '') : 'Raider');

export function encounterName(type: EncType, cat: string, elite?: string): string {
  const c = catLabel(cat);
  if (type === 'incursion') return `${c} Incursion`;
  if (type === 'hunt') return `Hunt: Dread ${elite || c}`;
  return 'Hold the Cache';
}

export function rewardFor(type: EncType, tier: number, boosted: boolean): { credits: number; xp: number } {
  const t = Math.max(1, Math.min(10, Math.round(tier)));
  const k = type === 'hunt' ? 1.4 : type === 'incursion' ? 1.2 : 1;
  const m = boosted ? 1.5 : 1;
  return { credits: Math.round((250 + t * 180) * k * m / 5) * 5, xp: Math.round((120 + t * 90) * k * m) };
}

export function planEncounter(type: EncType, tier: number, cat: string, boosted: boolean, elite?: string): EncPlan {
  const waves = type === 'incursion' ? [3, 4, 5] : type === 'hunt' ? [3] : [2, 2, 3, 3, 3, 4];
  const limit = type === 'incursion' ? 300 : type === 'hunt' ? 360 : 240;
  return { type, name: encounterName(type, cat, elite), tier, limit, waves, reward: rewardFor(type, tier, boosted), boosted };
}

/** A spot 160–320 m from the player that `ok` accepts (land, outside towns, inside the map); null if none in 24 tries. */
export function pickSpot(px: number, pz: number, rnd: () => number, ok: (x: number, z: number) => boolean): { x: number; z: number } | null {
  for (let i = 0; i < 24; i++) {
    const a = rnd() * Math.PI * 2, d = 160 + rnd() * 160, x = px + Math.cos(a) * d, z = pz + Math.sin(a) * d;
    if (ok(x, z)) return { x, z };
  }
  return null;
}

export interface EncState {
  plan: EncPlan;
  x: number;
  z: number;
  t: number; // seconds since it started
  wave: number; // index of the wave currently out
  held: number; // defend: seconds spent inside the circle
  nextWaveAt: number; // defend: time of the next raider wave
  members: any[]; // placements of the current event
  eliteAlive: boolean;
}

/** 0..1 progress and a short line for the tracker. */
export function progressOf(s: EncState, alive: number): { p: number; line: string } {
  const { plan } = s;
  if (plan.type === 'defend') return { p: Math.min(1, s.held / HOLD_SECS), line: `Hold ${Math.floor(s.held)}/${HOLD_SECS} s` };
  if (plan.type === 'hunt') return { p: s.eliteAlive ? 0 : 1, line: s.eliteAlive ? 'Dread elite alive' : 'Elite slain' };
  const total = plan.waves.reduce((a, b) => a + b, 0), before = plan.waves.slice(0, s.wave).reduce((a, b) => a + b, 0);
  const done = before + (plan.waves[s.wave] - alive);
  return { p: done / total, line: `Wave ${s.wave + 1}/${plan.waves.length} · ${alive} left` };
}

export const encStats = { started: 0, won: 0, failed: 0, credits: 0, active: null as null | { name: string; type: EncType; x: number; z: number; left: number; progress: number } };

/* ---------------------------------------------------------------- runtime ---------------------------------------------------------------- */

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, '0')}`;

export async function installEncounters(): Promise<void> {
  if (/[?&]noevents\b/.test(location.search)) return;
  const B: Bridge = await bridge();
  const fn = B.fn;
  let cur: EncState | null = null;
  let owner: any = null; // the character the current event belongs to
  let prevNav: any = null; // the nav waypoint entry (from the owner's datapad) that the event replaced
  const navOf = (ch: any) => (ch?.waypoints || []).find((q: any) => q.nav) || null;
  // remove this event's nav waypoint from the character who started it (even after a character switch), then give back the
  // navigation waypoint it replaced
  const dropWaypoint = (name: string, ch: any) => {
    if (ch && ch === B.CH) fn.clearNavWaypoint?.(name);
    else if (ch?.waypoints) ch.waypoints = ch.waypoints.filter((q: any) => !(q.nav && q.name === String(name).slice(0, 40)));
    if (prevNav && ch && !navOf(ch)) {
      // same character on the same planet: recreate it so its marker shows; otherwise (character switch, planet change) put
      // the saved entry back in that character's datapad, where it shows when they are on that planet again
      if (ch === B.CH && B.groundWorld?.id === prevNav.planet) fn.setWaypoint?.(prevNav.x, prevNav.z, prevNav.name);
      else if (Array.isArray(ch.waypoints)) ch.waypoints.push(prevNav);
    }
    prevNav = null;
  };
  let wait = FIRST_DELAY, world: any = null, el: HTMLElement | null = null, uiT = 0;
  const retired = new Set<any>();

  const realm = () => { try { return fn.realmEvent?.(B.groundWorld) || null; } catch { return null; } };
  const tracker = () => {
    if (el && el.isConnected) return el;
    const t = document.getElementById('mmTrack');
    if (!t || !t.parentElement) return null;
    // own class: narrow screens hide .mm-track (missions), but the event timer must stay
    el = document.createElement('div'); el.id = 'mmEvent'; el.className = 'mm-event'; el.hidden = true;
    t.parentElement.insertBefore(el, t);
    return el;
  };
  const render = () => {
    const e = tracker(); if (!e) return;
    if (!cur) { e.hidden = true; encStats.active = null; return; }
    const alive = cur.members.filter((p) => !p.dead).length, pr = progressOf(cur, alive), left = cur.plan.limit - cur.t;
    const d = Math.round(Math.hypot(cur.x - B.play.x, cur.z - B.play.z));
    e.hidden = false;
    // under the player frame on the left: the space under the minimap is shared by the kill feed and missions
    const pf = document.querySelector('.mm-player') as HTMLElement | null, rc = pf?.getBoundingClientRect();
    // #ghud has CSS zoom (UI scale): the rect is in screen px, the style is applied inside the zoom, so divide it out
    const zoomed = e.closest('#ghud') as HTMLElement | null, z = (zoomed && parseFloat(getComputedStyle(zoomed).zoom)) || 1;
    if (rc && rc.height) Object.assign(e.style, { left: rc.left / z + 'px', right: 'auto', top: (rc.bottom + 8) / z + 'px', width: Math.max(230, rc.width / z) + 'px' });
    // built with DOM nodes and textContent (no innerHTML): names come from game data, but nothing here is parsed as HTML
    const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, css?: string) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (css) n.style.cssText = css; return n; };
    const row = mk('div'); row.append(mk('span', pr.line), mk('small', fmt(left) + (d > 30 ? ' · ' + d + ' m' : '')));
    // a span, not a div: .mm-event div gives every div a panel background and padding
    const bar = mk('span', undefined, 'display:block;height:4px;background:rgba(255,255,255,.12);margin-top:2px;border-radius:2px');
    const pct = Math.round(pr.p * 100);
    Object.entries({ role: 'progressbar', 'aria-label': cur.plan.name + ' progress', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct) }).forEach(([k, v]) => bar.setAttribute(k, v));
    bar.append(mk('span', undefined, `display:block;height:4px;border-radius:2px;width:${pct}%;background:${cur.plan.boosted ? '#ffc861' : '#6ff0ff'}`));
    const parts: Node[] = [mk('b', '⚔ ' + cur.plan.name), row, bar];
    if (cur.plan.boosted) parts.push(mk('small', 'Realm event bonus: +50 % reward', 'color:#ffc861'));
    e.replaceChildren(...parts);
    encStats.active = { name: cur.plan.name, type: cur.plan.type, x: cur.x, z: cur.z, left: Math.round(left), progress: pr.p };
  };

  const enemiesFor = (w: any, x: number, z: number, tier: number) => {
    const tbl: [string, number][] = fn.wildTable?.(w, x, z) || [['beasts', 1]];
    const land = tbl.filter(([c]) => c !== 'dragons');
    const pool = land.length ? land : tbl, tot = pool.reduce((a, b) => a + b[1], 0);
    let r = Math.random() * tot, cat = pool[0][0];
    for (const [c, wt] of pool) if ((r -= wt) <= 0) { cat = c; break; }
    const list = (B.GD.enemies as any[]).filter((e) => e.cat === cat);
    if (!list.length) return null;
    const near = (want: number) => list.reduce((a, b) => (Math.abs(b.tier - want) < Math.abs(a.tier - want) ? b : a), list[0]);
    return { cat, trash: near(tier), elite: near(tier + 2) };
  };

  const spawn = (e: any, cat: string, n: number, extra: (k: number) => Record<string, unknown> = () => ({})) => {
    const w = B.groundWorld, out: any[] = [];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + Math.random() * 0.6, r = 10 + Math.random() * 14;
      const p: any = { t: e.name.toLowerCase().replace(/\s+/g, '_') + '_event', k: 'npc', x: cur!.x + Math.cos(a) * r, z: cur!.z + Math.sin(a) * r, evt: true,
        g: { kind: 'hostile', enemy: e, cat, name: e.name, tier: e.tier, ...extra(k) } };
      w.placements.push(p); out.push(p);
    }
    cur!.members.push(...out);
    return out;
  };
  let pack: { cat: string; trash: any; elite: any } | null = null;
  const sendWave = () => {
    if (!cur || !pack) return;
    const n = cur.plan.waves[Math.min(cur.wave, cur.plan.waves.length - 1)];
    if (cur.plan.type === 'hunt') {
      // two tiers above the area (the elite itself was already picked nearest tier + 2; don't add 2 again)
      spawn(pack.elite, pack.cat, 1, () => ({ name: 'Dread ' + pack!.elite.name, tier: Math.max(pack!.elite.tier, cur!.plan.tier + 2), hpMul: 5, elite: true, encElite: true }));
      spawn(pack.trash, pack.cat, n);
      cur.eliteAlive = true;
    } else spawn(pack.trash, pack.cat, n);
  };

  const end = (won: boolean, why: string) => {
    if (!cur) return;
    const s = cur; cur = null;
    dropWaypoint(s.plan.name, owner); owner = null;
    for (const p of s.members) { retired.add(p); if (!won || !p.dead) { p.dead = true; p.gone = true; } }
    // a fighter that just left can't stay the combat target (the legacy combat tick doesn't check p.dead)
    if (B.combat && s.members.includes(B.combat.p)) (B.combat as any).p = null;
    if (won) {
      const { credits, xp } = s.plan.reward;
      if (B.CH) { B.CH.credits = (B.CH.credits || 0) + credits; B.CH.events = B.CH.events || { won: 0 }; B.CH.events.won = (B.CH.events.won || 0) + 1; }
      B.gainXP('combat', xp, s.plan.name);
      encStats.won++; encStats.credits += credits;
      fn.mmLog?.(`Event complete · ${s.plan.name}: +${credits} credits${s.plan.boosted ? ' (realm event bonus)' : ''}.`, 'sys');
      fn.zoneBanner?.(s.plan.name, `Complete · +${credits} credits · +${xp} combat XP`, 'event');
      B.toast(`${s.plan.name} complete: +${credits} credits`);
      B.markDirty(); B.renderHud();
    } else {
      encStats.failed++;
      fn.mmLog?.(`Event failed · ${s.plan.name}: ${why}.`, 'sys');
    }
    wait = nextDelay(Math.random(), !!realm());
    render();
  };

  const start = (force?: EncType) => {
    const w = B.groundWorld; if (!w || cur) return false;
    const spot = pickSpot(B.play.x, B.play.z, Math.random, (x, z) =>
      Math.abs(x) < B.HALF * 0.95 && Math.abs(z) < B.HALF * 0.95 && B.waterDepth(w, x, z) <= 0.5 &&
      !w.pois.some((q: any) => (q.cat === 'city' || q.cat === 'camp') && Math.hypot(q.x - x, q.z - z) < (q.r || 60) * 1.3));
    if (!spot) { wait = 20; return false; }
    const ev = realm(), boosted = !!ev;
    const dist = fn.nearestCityDist ? fn.nearestCityDist(w, spot.x, spot.z) : 1100;
    const tier = Math.min(10, fn.realmTier ? fn.realmTier(w, 1 + Math.floor(dist / 1100)) : 2);
    pack = enemiesFor(w, spot.x, spot.z, tier);
    if (!pack) { wait = 30; return false; }
    const type = force || chooseType(ev?.fx, Math.random());
    const plan = planEncounter(type, tier, pack.cat, boosted, pack.elite.name);
    cur = { plan, x: spot.x, z: spot.z, t: 0, wave: 0, held: 0, nextWaveAt: 0, members: [], eliteAlive: false };
    encStats.started++;
    if (type !== 'defend') sendWave();
    owner = B.CH; const pn = navOf(B.CH); prevNav = pn ? { ...pn } : null;
    fn.setWaypoint?.(spot.x, spot.z, plan.name);
    fn.zoneBanner?.(plan.name, (boosted ? `${ev.name} · ` : '') + (type === 'defend' ? `Reach the cache and hold it against ${catLabel(pack.cat).toLowerCase()} raiders` : type === 'hunt' ? 'Track down the elite' : 'Break the war band') + ' · ` to go there', 'event');
    fn.mmLog?.(`Event · ${plan.name} ${Math.round(Math.hypot(spot.x - B.play.x, spot.z - B.play.z))} m away. Press \` to head there.`, 'sys');
    fn.vfx?.('auras', spot.x, B.groundH(w, spot.x, spot.z) + 2, spot.z, 30, { color: boosted ? '#ffc861' : '#6ff0ff', scale: 2 });
    render();
    return true;
  };

  B.wrap('gameTick', (orig) => function (this: unknown, ...a: any[]) {
    const r = orig.apply(this, a);
    const dt = typeof a[0] === 'number' ? a[0] : 1 / 60;
    try {
      const w = B.groundWorld;
      if (w !== world || (cur && B.CH !== owner)) {
        // leaving the planet ends the event quietly: its fighters are despawned (cached planets keep their placements) and
        // stay in `retired`, so killNpc's respawn timer can't bring them back if you return
        world = w;
        if (cur) { for (const p of cur.members) { p.dead = true; p.gone = true; retired.add(p); } if (B.combat && cur.members.includes(B.combat.p)) (B.combat as any).p = null; dropWaypoint(cur.plan.name, owner); owner = null; cur = null; }
        wait = FIRST_DELAY; render();
      }
      // fighters of finished events never come back (killNpc revives the dead after a while)
      if (retired.size) for (const p of retired) if (!p.dead) { p.dead = true; p.gone = true; }
      if (B.level !== 'ground' || !w || B.groundMode !== 'play' || !B.CH) return r;
      if (!cur) {
        if (B.CH.hp <= 0 || fn.inCity?.()) return r;
        wait -= dt; if (wait <= 0) start();
        return r;
      }
      const s = cur; s.t += dt;
      const d = Math.hypot(s.x - B.play.x, s.z - B.play.z);
      if (d > LEAVE_R) { end(false, 'you left the area'); return r; }
      if (s.t > s.plan.limit) { end(false, 'time ran out'); return r; }
      // a fighter killed during the event stays down (the legacy respawn timer would bring it back mid-event)
      for (const p of s.members) { if (p.dead) p._encDown = true; else if (p._encDown) p.dead = true; }
      const alive = s.members.filter((p) => !p.dead);
      if (s.plan.type === 'hunt') {
        s.eliteAlive = alive.some((p) => p.g?.encElite);
        if (!s.eliteAlive) { end(true, ''); return r; }
      } else if (s.plan.type === 'incursion') {
        if (!alive.length) { if (s.wave + 1 >= s.plan.waves.length) { end(true, ''); return r; } s.wave++; sendWave(); fn.mmLog?.(`${s.plan.name}: wave ${s.wave + 1} incoming.`, 'combat'); }
      } else {
        // defend: the clock only runs while you stand at the cache; raiders arrive every 15 s once you are there
        if (d < HOLD_R) {
          if (s.held === 0) fn.mmLog?.(`${s.plan.name}: hold here for ${HOLD_SECS} s.`, 'combat');
          s.held += dt;
          if (s.held >= HOLD_SECS) { end(true, ''); return r; } // before the wave check: no extra wave at the 90 s mark
          if (s.held >= s.nextWaveAt && s.wave < s.plan.waves.length) { sendWave(); s.wave++; s.nextWaveAt += DEFEND_EVERY; }
        }
      }
      uiT -= dt;
      if (uiT <= 0) {
        uiT = 0.5; render();
        // arriving deletes an ordinary nav waypoint; keep the event's beacon while it runs (unless you set another one)
        if (d > HOLD_R && !navOf(B.CH)) fn.setWaypoint?.(s.x, s.z, s.plan.name);
      }
    } catch (e) { console.warn('encounters', e); }
    return r;
  });

  (window as any).GG_ENCOUNTERS = { stats: encStats, start: (t?: EncType) => (B.level === 'ground' && B.groundMode === 'play' && B.CH && B.CH.hp > 0 && !fn.inCity?.() ? start(t) : false), end: () => end(false, 'cancelled'), get state() { return cur; }, get wait() { return wait; } };
}

