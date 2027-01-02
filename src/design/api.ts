/**
 * grudge.* — the designer scripting API for Grudge Galaxies.
 *
 * One place to script the running game while designing: move around, spawn enemies, start world events, change the player,
 * show UI, and react to what happens (tick, kill, planet change). Everything here goes through the game's own functions
 * (GG_BRIDGE), so a script does what the game itself would do.
 *
 *   grudge.help()                          every command with a one-line description
 *   grudge.world.here()                    planet, position, nearest place, area tier, night, realm event
 *   grudge.world.teleport(x, z)            move the player (the physics follows)
 *   grudge.spawn.enemy('orc', {count: 3})  enemies next to you (or at {x, z}); returns handles you can kill/remove
 *   grudge.events.start('hunt')            a world event now (incursion | hunt | defend)
 *   grudge.player.credits(500)             add credits; also xp(), heal(), get()
 *   grudge.ui.banner('Title', 'sub')       also toast(), log(), waypoint(), clearWaypoint()
 *   grudge.on('kill', p => …)              hooks: 'tick' (dt), 'kill' (placement), 'planet' (world); returns an off() function
 *   grudge.scripts.save('name', code)      saved scripts (this browser); run(), list(), remove(), autorun()
 *
 * The in-game console (F9, src/design/console.ts) runs code with `grudge` in scope. Designer mode is on with ?design in the
 * address, or grudge.design.enable() (remembered in this browser).
 */
import { bridge, type Bridge } from '../bridge';

/* ------------------------------------------------------------------ pure helpers (tested) ------------------------------------------------------------------ */

export interface ScriptStore { get(k: string): string | null; set(k: string, v: string): void }
const KEY = 'gg_design_scripts';

export interface SavedScript { code: string; autorun?: boolean; updated: number }

export function readScripts(store: ScriptStore): Record<string, SavedScript> {
  try {
    const o = JSON.parse(store.get(KEY) || '{}');
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  } catch { return {}; }
}
export function writeScript(store: ScriptStore, name: string, code: string, autorun?: boolean): SavedScript {
  const n = cleanName(name), all = readScripts(store);
  const s = { code: String(code), autorun: autorun ?? all[n]?.autorun ?? false, updated: Date.now() };
  all[n] = s; store.set(KEY, JSON.stringify(all));
  return s;
}
export function deleteScript(store: ScriptStore, name: string): boolean {
  const all = readScripts(store), n = cleanName(name);
  if (!(n in all)) return false;
  delete all[n]; store.set(KEY, JSON.stringify(all)); return true;
}
export function cleanName(name: string): string {
  const n = String(name || '').trim().replace(/\s+/g, '-').replace(/[^\w.-]/g, '').slice(0, 60);
  if (!n) throw new Error('script name needed');
  return n;
}

/** Finds enemies by id or name: exact id first, then name/id contains the text (any case). */
export function matchEnemies<T extends { id?: string; name?: string }>(list: T[], q: string): T[] {
  const s = String(q || '').trim().toLowerCase();
  if (!s) return list.slice();
  const exact = list.filter((e) => (e.id || '').toLowerCase() === s || (e.name || '').toLowerCase() === s);
  if (exact.length) return exact;
  return list.filter((e) => (e.id || '').toLowerCase().includes(s) || (e.name || '').toLowerCase().includes(s));
}

/** Autocomplete for the console: completes the last `a.b.c` path in the text against an object tree. */
export function complete(text: string, root: Record<string, unknown>): { prefix: string; options: string[] } {
  const m = /([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\.?$/.exec(text);
  if (!m) return { prefix: '', options: [] };
  const path = m[1], endsDot = text.endsWith('.');
  const parts = path.split('.');
  const partial = endsDot ? '' : parts.pop() || '';
  let obj: unknown = root;
  for (const p of parts) { obj = obj && typeof obj === 'object' ? (obj as Record<string, unknown>)[p] : undefined; if (obj == null) return { prefix: partial, options: [] }; }
  if (!obj || (typeof obj !== 'object' && typeof obj !== 'function')) return { prefix: partial, options: [] };
  const keys = Object.keys(obj as object).filter((k) => !k.startsWith('_') && k.startsWith(partial)).sort();
  return { prefix: partial, options: keys };
}

/** Pretty one-line-ish printing of console results. */
export function show(v: unknown, depth = 0): string {
  if (v === undefined) return 'undefined';
  if (v === null) return 'null';
  if (typeof v === 'string') return depth ? JSON.stringify(v) : v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (typeof v === 'function') return `ƒ ${(v as { name?: string }).name || 'anonymous'}()`;
  if (Array.isArray(v)) {
    if (depth > 1) return `Array(${v.length})`;
    const items = v.slice(0, 20).map((x) => show(x, depth + 1));
    return `[${items.join(', ')}${v.length > 20 ? `, … ${v.length - 20} more` : ''}]`;
  }
  if (typeof v === 'object') {
    if (depth > 1) return '{…}';
    const e = Object.entries(v as object).filter(([k]) => !k.startsWith('_')).slice(0, 24);
    return `{ ${e.map(([k, x]) => `${k}: ${show(x, depth + 1)}`).join(', ')} }`;
  }
  return String(v);
}

/** Splits code at its last top-level statement break (outside brackets, strings and comments): [head, last]. */
export function splitLast(src: string): [string, string] {
  let depth = 0, q = '', cut = -1;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '\\') { i++; continue; } if (c === q) q = ''; continue; }
    if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); if (e < 0) break; i = e - 1; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); if (e < 0) break; i = e + 1; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (depth === 0 && c === ';') { if (src.slice(i + 1).trim()) cut = i; }
    else if (depth === 0 && c === '\n' && src.slice(i + 1).trim()) {
      // a line break only ends a statement if the line doesn't continue: not after `)` (if/for/while header), an
      // operator, a comma, an arrow or else/do
      const prev = src.slice(0, i).replace(/\s+$/, '');
      const next = src.slice(i + 1).replace(/^\s+/, '');
      if (prev && !/[)(,{[=+\-*/%&|^!?:<>.]$/.test(prev) && !/\b(else|do|return|throw)$/.test(prev)
        && !/^([-+*/%&|^?:.,)\]}=<>(\[`]|instanceof\b|in\b)/.test(next)) cut = i;
    }
  }
  return cut < 0 ? ['', src] : [src.slice(0, cut + 1), src.slice(cut + 1)];
}

/** Runs designer code with `grudge` in scope, like a REPL: the value of the last expression comes back, `await` works. */
export async function runCode(code: string, grudge: unknown): Promise<unknown> {
  const src = String(code);
  const make = (body: string) => new Function('grudge', `"use strict"; return (async () => {\n${body}\n})();`) as (g: unknown) => Promise<unknown>;
  const bare = src.trim().replace(/;\s*$/, '');
  const tries: string[] = [`return (${src}\n);`];
  if (bare !== src.trim()) tries.push(`return (${bare}\n);`); // "grudge.world.here();"
  const [head, last] = splitLast(src);
  const tail = last.trim().replace(/;\s*$/, '');
  if (head && tail && !/^(return|const|let|var|if|for|while|function|class|throw|try|switch|do)\b/.test(tail)) tries.push(`${head}\nreturn (${tail}\n);`);
  tries.push(src);
  for (const body of tries) { let fn; try { fn = make(body); } catch { continue; } return fn(grudge); }
  return make(src)(grudge); // throws the real syntax error
}

/* ------------------------------------------------------------------------ runtime ------------------------------------------------------------------------ */

type Hook = 'tick' | 'kill' | 'planet';
export interface SpawnHandle { name: string; x: number; z: number; tier: number; readonly alive: boolean; kill(): void; remove(): void }

const HELP: [string, string][] = [
  ['grudge.help()', 'this list'],
  ['grudge.world.here()', 'planet, position, nearest place, area tier, night, realm event'],
  ['grudge.world.teleport(x, z)', 'move the player there (physics follows)'],
  ['grudge.world.places(cat?)', "points of interest on this planet (cat: 'city', 'camp', …)"],
  ['grudge.world.planets()', 'every planet id and name'],
  ['grudge.spawn.enemies(q?)', 'enemy catalogue, filtered by id or name'],
  ['grudge.spawn.enemy(q, {count, x, z, tier, hpMul, elite, name})', 'spawn enemies (default: 12 m in front of you)'],
  ['grudge.spawn.clear()', 'remove everything spawned from scripts'],
  ['grudge.events.start(type?)', "world event now: 'incursion' | 'hunt' | 'defend'"],
  ['grudge.events.end()', 'cancel the running world event'],
  ['grudge.events.state()', 'the running world event, or null'],
  ['grudge.player.get()', 'name, class, health pools, credits, position'],
  ['grudge.player.heal()', 'fill health, action and mind'],
  ['grudge.player.credits(n)', 'add (or with a negative number, take) credits'],
  ['grudge.player.xp(n, type?)', "add XP (type default 'combat')"],
  ['grudge.ui.toast(text)', 'small message'],
  ['grudge.ui.banner(title, sub?)', 'big banner'],
  ['grudge.ui.log(text)', 'line in the chat log'],
  ['grudge.ui.waypoint(x, z, label?)', 'navigation waypoint (` walks there)'],
  ['grudge.ui.clearWaypoint(label)', 'remove a navigation waypoint'],
  ["grudge.on('tick' | 'kill' | 'planet', fn)", 'hook into the game; returns off()'],
  ['grudge.off()', 'remove every hook added from scripts'],
  ['grudge.scripts.save(name, code, autorun?)', 'save a script in this browser'],
  ['grudge.scripts.run(name) / list() / get(name) / remove(name)', 'saved scripts'],
  ['grudge.scripts.autorun(name, on)', 'run a saved script each time a game starts'],
  ['grudge.scripts.export() / import(json)', 'move scripts between browsers'],
  ['grudge.auth.user() / login() / logout()', 'Grudge ID sign-in (scripts can use the token)'],
  ['grudge.design.enable() / disable()', 'designer mode (the F9 console) in this browser'],
];

export async function installDesignApi(): Promise<any> {
  const B: Bridge = await bridge();
  const fn = B.fn;
  const W = window as any;
  const store: ScriptStore = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { localStorage.setItem(k, v); }, // a full or blocked store throws, so Save/Import report it
  };
  const hooks: Record<Hook, Set<(a: any) => void>> = { tick: new Set(), kill: new Set(), planet: new Set() };
  const spawned = new Set<any>();
  const fire = (h: Hook, a: unknown) => { for (const f of hooks[h]) { try { f(a); } catch (e) { console.warn(`grudge.on('${h}')`, e); W.GG_DESIGN_CONSOLE?.error?.(`on('${h}'): ${(e as Error).message}`); } } };

  let world: any = null;
  B.wrap('gameTick', (orig) => function (this: unknown, ...a: any[]) {
    const r = orig.apply(this, a);
    if (B.groundWorld !== world) { world = B.groundWorld; if (world) fire('planet', world); }
    if (hooks.tick.size && B.level === 'ground' && B.groundMode === 'play') fire('tick', typeof a[0] === 'number' ? a[0] : 1 / 60);
    // spawned fighters stay down once killed (the legacy respawn timer would revive them)
    for (const p of spawned) { if (p.dead) p._gdDown = true; else if (p._gdDown) p.dead = true; }
    return r;
  });
  B.wrap('killNpc', (orig) => function (this: unknown, p: any, ...a: any[]) { const r = orig.call(this, p, ...a); fire('kill', p); return r; });

  const need = () => { if (!B.groundWorld) throw new Error('land on a planet first'); return B.groundWorld; };
  // anything that changes the game is designer-only, so players can't hand themselves credits from the browser console
  const dz = () => { if (!designOn()) throw new Error('designer mode is off: add ?design to the address, or run grudge.design.enable()'); };
  // forward = where the camera looks, the same vector the game walks along (game.js: fwd = {-sin(camYaw), cos(camYaw)})
  const front = (d = 12) => { const c = (B.play as any).camYaw ?? 0; return { x: B.play.x - Math.sin(c) * d, z: B.play.z + Math.cos(c) * d }; };

  const handle = (p: any): SpawnHandle => ({
    name: p.g.name, x: p.x, z: p.z, tier: p.g.tier,
    get alive() { return !p.dead; },
    kill: () => {
      dz();
      // rewards and cleanup use the current world, so only kill what is on the planet you're playing
      if (B.level !== 'ground' || B.groundMode !== 'play' || !B.groundWorld?.placements?.includes(p)) throw new Error('that enemy is not on this planet');
      if (!p.dead) { if (fn.killNpc) fn.killNpc(p); else p.dead = true; }
    },
    remove: () => { dz(); retire(p); },
  });
  const retire = (p: any) => { p.dead = true; p.gone = true; p._gdDown = true; if (B.combat?.p === p) (B.combat as any).p = null; spawned.delete(p); };

  const grudge: any = {
    version: 1,
    help() { const w = Math.max(...HELP.map(([c]) => c.length)); return HELP.map(([c, d]) => `${c.padEnd(w)}  ${d}`).join('\n'); },
    world: {
      here() {
        const w = need(), x = B.play.x, z = B.play.z, poi = B.nearestPoi(w, x, z), ev = fn.realmEvent?.(w) || null;
        const dist = fn.nearestCityDist ? fn.nearestCityDist(w, x, z) : 0;
        return { planet: w.id, name: B.planetName(w), x: Math.round(x), z: Math.round(z), y: Math.round(B.groundH(w, x, z)),
          nearest: poi ? { name: poi.name, cat: poi.cat, dist: Math.round(Math.hypot(poi.x - x, poi.z - z)) } : null,
          tier: fn.realmTier ? fn.realmTier(w, 1 + Math.floor(dist / 1100)) : null, inTown: !!fn.inCity?.(), night: fn.isNight(),
          realmEvent: ev ? ev.name : null };
      },
      teleport(x: number, z: number) {
        dz(); const w = need();
        if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error('teleport(x, z) needs two numbers');
        const lim = B.HALF * 0.98, cx = Math.max(-lim, Math.min(lim, x)), cz = Math.max(-lim, Math.min(lim, z));
        // move the physics capsule too: the physics only re-syncs by itself on jumps over 30 m
        const P = W.GG_PHYSICS?.planet; if (P && P.worldRef === w && typeof P.teleport === 'function') P.teleport(cx, cz);
        B.play.x = cx; B.play.z = cz; (B.play as any).y = B.groundH(w, cx, cz) + 0.1;
        return { x: Math.round(cx), z: Math.round(cz) };
      },
      places(cat?: string) { const w = need(); return w.pois.filter((q: any) => !cat || q.cat === cat).map((q: any) => ({ name: q.name, cat: q.cat, x: Math.round(q.x), z: Math.round(q.z) })); },
      planets() { return (B.WORLDS as any[]).map((w) => ({ id: w.id, name: B.planetName(w) })); },
    },
    spawn: {
      enemies(q?: string) { return matchEnemies(B.GD.enemies as any[], q || '').map((e) => ({ id: e.id, name: e.name, cat: e.cat, tier: e.tier })); },
      enemy(q: string, o: { count?: number; x?: number; z?: number; tier?: number; hpMul?: number; elite?: boolean; name?: string } = {}) {
        dz(); const w = need(), list = matchEnemies(B.GD.enemies as any[], q);
        if (!list.length) throw new Error(`no enemy matches "${q}" (grudge.spawn.enemies() lists them)`);
        const e = list[0], n = Math.max(1, Math.min(30, Math.round(o.count ?? 1)));
        const c = o.x != null && o.z != null ? { x: o.x, z: o.z } : front();
        const out: SpawnHandle[] = [];
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2, r = n > 1 ? 4 + Math.random() * 4 : 0;
          const p: any = { t: 'design_' + String(e.name).toLowerCase().replace(/\s+/g, '_'), k: 'npc', x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r, design: true,
            g: { kind: 'hostile', enemy: e, cat: e.cat, name: o.name || (o.elite ? 'Elite ' + e.name : e.name), tier: o.tier ?? e.tier, ...(o.hpMul ? { hpMul: o.hpMul } : {}), ...(o.elite ? { elite: true } : {}) } };
          w.placements.push(p); spawned.add(p); out.push(handle(p));
        }
        return n === 1 ? out[0] : out;
      },
      list() { return [...spawned].filter((p) => !p.dead).map(handle); },
      clear() { dz(); let n = 0; for (const p of [...spawned]) { if (!p.dead) n++; retire(p); } return n; },
    },
    events: {
      start(type?: 'incursion' | 'hunt' | 'defend') { dz(); const E = W.GG_ENCOUNTERS; if (!E) throw new Error('world events are off (?noevents)'); return E.start(type); },
      end() { dz(); W.GG_ENCOUNTERS?.end(); return true; },
      state() { const s = W.GG_ENCOUNTERS?.state; return s ? { name: s.plan.name, type: s.plan.type, x: Math.round(s.x), z: Math.round(s.z), secondsLeft: Math.round(s.plan.limit - s.t), fighters: s.members.filter((p: any) => !p.dead).length } : null; },
    },
    player: {
      get() {
        const C = B.CH; if (!C) return null;
        const M = fn.hamMax();
        return { name: C.name, race: C.race, cls: C.cls, health: [Math.round(C.hp), M.h], action: [Math.round(C.act ?? M.a), M.a], mind: [Math.round(C.mind ?? M.m), M.m],
          credits: C.credits || 0, x: Math.round(B.play.x), z: Math.round(B.play.z) };
      },
      heal() { dz(); const C = B.CH; if (!C) throw new Error('no character'); const M = fn.hamMax(); C.hp = M.h; C.act = M.a; C.mind = M.m; B.renderHud(); return grudge.player.get(); },
      credits(n: number) { dz(); const C = B.CH; if (!C) throw new Error('no character'); if (!Number.isFinite(n)) throw new Error('credits(n) needs a number'); C.credits = Math.max(0, (C.credits || 0) + Math.round(n)); B.markDirty(); B.renderHud(); return C.credits; },
      xp(n: number, type = 'combat') { dz(); if (!B.CH) throw new Error('no character'); if (!Number.isFinite(n)) throw new Error('xp(n) needs a number'); B.gainXP(type, Math.round(n), 'designer script'); return true; },
    },
    ui: {
      toast: (t: string) => { B.toast(String(t)); },
      banner: (t: string, s = '') => { fn.zoneBanner?.(String(t), String(s), 'event'); },
      log: (t: string) => { fn.mmLog(String(t), 'sys'); },
      waypoint: (x: number, z: number, label = 'Waypoint') => { fn.setWaypoint(x, z, label); },
      clearWaypoint: (label: string) => { fn.clearNavWaypoint?.(label); },
    },
    on(h: Hook, f: (a: any) => void) { dz(); if (!hooks[h]) throw new Error(`unknown hook '${h}': tick | kill | planet`); if (typeof f !== 'function') throw new Error('on(hook, fn) needs a function'); hooks[h].add(f); return () => hooks[h].delete(f); },
    off() { let n = 0; for (const h of Object.values(hooks)) { n += h.size; h.clear(); } return n; },
    scripts: {
      list() { return Object.entries(readScripts(store)).map(([name, s]) => ({ name, autorun: !!s.autorun, lines: s.code.split('\n').length, updated: new Date(s.updated).toISOString() })); },
      get(name: string) { return readScripts(store)[cleanName(name)]?.code ?? null; },
      save(name: string, code: string, autorun?: boolean) { writeScript(store, name, code, autorun); return cleanName(name); },
      remove(name: string) { return deleteScript(store, name); },
      autorun(name: string, on = true) { const s = readScripts(store)[cleanName(name)]; if (!s) throw new Error(`no script "${name}"`); writeScript(store, name, s.code, on); return on; },
      async run(name: string) { dz(); const s = readScripts(store)[cleanName(name)]; if (!s) throw new Error(`no script "${name}"`); return runCode(s.code, grudge); },
      export() { return JSON.stringify(readScripts(store), null, 1); },
      import(json: string) { const o = JSON.parse(json); let n = 0; for (const [k, v] of Object.entries(o || {})) { const s = v as SavedScript; if (s && typeof s.code === 'string') { writeScript(store, k, s.code, false); n++; } } return n; },
    },
    auth: W.GG_AUTH || { user: () => null, login: () => { throw new Error('sign-in unavailable'); }, logout: () => {} },
    design: {
      get on() { return designOn(); },
      enable() { store.set('gg_design', '1'); W.GG_DESIGN_CONSOLE?.mount?.(); return true; },
      disable() {
        store.set('gg_design', '0');
        // drop ?design from the address too, or it would keep designer mode on
        if (/[?&]design\b/.test(location.search)) { const u = new URL(location.href); u.searchParams.delete('design'); history.replaceState(history.state, '', u.toString()); }
        W.GG_DESIGN_CONSOLE?.unmount?.(); return false;
      },
    },
  };
  W.grudge = grudge;

  // saved scripts marked autorun start with each game (after the character is in)
  B.wrap('playCharacter', (orig) => function (this: unknown, ...a: any[]) {
    const r = orig.apply(this, a);
    Promise.resolve(r).then(async () => {
      if (!designOn()) return; // runs on every game start (each playCharacter), as documented
      // playCharacter resolves before the landing finishes: wait until the player is on the ground and playing (max 2 min)
      for (let i = 0; i < 240 && !(B.groundWorld && B.level === 'ground' && B.groundMode === 'play' && B.CH); i++) await new Promise((res) => setTimeout(res, 500));
      if (!B.groundWorld) return;
      for (const [name, s] of Object.entries(readScripts(store))) if (s.autorun) runCode(s.code, grudge).catch((e) => W.GG_DESIGN_CONSOLE?.error?.(`autorun ${name}: ${e.message}`));
    });
    return r;
  });
  return grudge;
}

export function designOn(): boolean {
  if (/[?&]design\b/.test(location.search)) return true;
  try { return localStorage.getItem('gg_design') === '1'; } catch { return false; }
}
