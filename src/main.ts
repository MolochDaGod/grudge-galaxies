/**
 * Grudge Galaxies client entry.
 *
 * Phase 1 (this build): three.js r185 as ES modules. The game runtime still lives in public/legacy/game.js and runs as a
 * classic script on top of src/three-compat.ts; later phases move systems out of it into typed modules under src/
 * (physics, animation, skills, VFX) behind the same deterministic tick.
 */
import './three-compat';
import './combat/runtime';
import './lore/registry';
// World DB (data/world): towns, camps, structures and game-loop rules; the legacy boot deploys each planet from it
import './world/registry';

function loadClassic(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = false;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('failed to load ' + src));
    document.body.appendChild(s);
  });
}

// phase 2: deterministic 60 Hz simulation tick + Rapier physics. Loaded lazily (Rapier ships its WASM inline) and
// installed as soon as the runtime's bridge is up; ?nophysics in the address keeps the legacy movement for comparison.
if (!/[?&]nophysics\b/.test(location.search)) {
  import('./core/tick').then((m) => m.installFixedTick()).catch((e) => console.warn('fixed tick unavailable', e));
  // foot IK runs after physics has placed the body each frame, so it is installed once physics has wrapped updatePlay
  import('./physics/world').then((m) => m.installPhysics()).catch((e) => console.warn('physics unavailable', e))
    .then(() => import('./anim/footik')).then((m) => m.installFootIk()).catch((e) => console.warn('foot IK unavailable', e));
}
// scripted creature brains (templates + Core3 state graph + patrol queues)
import('./script/runtime').then((m) => m.installScripts()).catch((e) => console.warn('scripts unavailable', e));
// F interactions: townsfolk by role, travel pads, harvesters, corpses, nodes, terminals
import('./interact/interact').then((m) => m.installInteract()).catch((e) => console.warn('interactions unavailable', e));
import('./buildings/runtime').then((m) => m.installBuildings()).catch((e) => console.warn('generated buildings unavailable', e));
// Yuka steering for NPCs near the player (arrive + separation + herd cohesion) and living colonies (economy, shifts, raids)
// Recast/Detour navmesh: streaming 32 m tiles built in a worker from the physics solids; NPC paths and steering use it
// detail terrain: a 640 m, 2.5 m patch round the player with road beds, tunnels and fine relief (src/terrain/detail.ts)
import('./terrain/detail').then((m) => m.installDetailTerrain()).catch((e) => console.warn('detail terrain unavailable', e));
import('./nav/runtime').then((m) => m.installNav()).catch((e) => console.warn('navmesh unavailable', e));
import('./ai/steer').then((m) => m.installSteer()).catch((e) => console.warn('steering unavailable', e));
import('./colony/runtime').then((m) => m.installColonies()).catch((e) => console.warn('colonies unavailable', e));
import('./mount/rig').then((m) => m.installMountRig()).catch((e) => console.warn('mount rig unavailable', e));
// openers + tutorial for new characters (?notutorial skips it)
// Grudge ID sign-in, the grudge.* designer API and the F9 designer console (src/design/)
import('./design/auth').then((m) => m.installAuth()).catch((e) => console.warn('sign-in unavailable', e))
  .then(() => import('./design/api')).then((m) => m.installDesignApi())
  .then(() => import('./design/console')).then((m) => m.installConsole())
  .catch((e) => console.warn('designer tools unavailable', e));
// world events near the player: incursions, hunts, hold-the-cache (src/world/encounters.ts)
import('./world/encounters').then((m) => m.installEncounters()).catch((e) => console.warn('world events unavailable', e));
// lava fields, frozen caves and boss arenas (src/world/hazards.ts)
// flyers, tunnellers, rare giants, boss slams, dodgeable telegraphs, knockback (src/combat/monsters.ts)
import('./combat/monsters').then((m) => m.installMonsters()).catch((e) => console.warn('monsters unavailable', e));
import('./world/hazards').then((m) => m.installHazards()).catch((e) => console.warn('hazards unavailable', e));
// Installable app + offline cache (public/sw.js). Only on a real deploy: not in dev, not with ?nosw, and not when the
// game runs inside another page (the claude.ai playtest frame), where a service worker isn't allowed or wanted.
if ('serviceWorker' in navigator && import.meta.env.PROD && window.top === window && !/[?&]nosw\b/.test(location.search)) {
  addEventListener('load', () => { navigator.serviceWorker.register('sw.js', { scope: './' }).then(async (reg) => {
      // first visit: the page and its boot files loaded before the worker existed; hand their URLs over so the game can
      // be reopened offline straight away
      const sw = reg.active || reg.waiting || reg.installing || (await navigator.serviceWorker.ready).active;
      const urls = [location.href, ...performance.getEntriesByType('resource').map((r) => r.name)].filter((u) => u.startsWith(location.origin));
      sw?.postMessage({ type: 'gg-precache', urls });
    }).catch((e) => console.warn('service worker not registered', e)); });
}
import('./guide/guide').then((m) => m.installGuide()).catch((e) => console.warn('guide unavailable', e));
import('./tutorial/tutorial').then((m) => m.installTutorial()).catch((e) => console.warn('tutorial unavailable', e));

loadClassic('legacy/game.js').catch((e) => {
  console.error(e);
  const t = document.getElementById('toast');
  if (t) {
    t.textContent = 'The game failed to start. Reload the page to try again.';
    t.hidden = false;
  }
});
