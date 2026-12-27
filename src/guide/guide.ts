/**
 * Getting started: the obvious next step, always on screen, and townsfolk who tell you about it.
 *
 * After the tutorial (finished or skipped), a new character follows seven short steps that walk the real game loop:
 *   talk to a local -> gather a resource -> trade with a merchant -> pick up a mission -> defeat a creature
 *   -> open the crafting bench -> find the starport.
 * One card shows the current step: what to do, the key to press, how far the waypoint is, and a progress bar. Every step sets
 * a waypoint on the compass and map. Each step pays a little XP and credits; the last one says what the wider game offers.
 *
 * Townsfolk take part: a friendly local within a few metres of a new player calls out (speech bubble over their head) and
 * invites them to press F; every dialog has "What should I do next?", answered in the speaker's own voice with the current
 * step and a waypoint. ? or F1 shows the controls card at any time. CH.guide = { step, done } keeps progress with the save.
 */
import * as THREE from 'three';
import { bridge, type Bridge } from '../bridge';

type K = 'talk' | 'gather' | 'trade' | 'mission' | 'kill' | 'craft' | 'travel';
interface Step { k: K; title: string; text: string; keys: string[]; xp: number; cr: number }

/** when the guide shipped (tutorial records stamped earlier are veterans') */
const GUIDE_SINCE = Date.UTC(2026, 11, 27, 0, 0, 0);

const STEPS: Step[] = [
  { k: 'talk', title: 'Talk to a local', text: 'Walk up to anyone in town and press F (or press \` to auto-travel to the waypoint). Townsfolk give directions, rumours, lore, training and trade.', keys: ['W A S D', 'F', '\`'], xp: 20, cr: 50 },
  { k: 'gather', title: 'Gather a resource', text: 'Follow the waypoint to a resource node (a plant, vent or rock with a pile beside it) and press F. Rock deposits need a Survey Device from a market.', keys: ['F'], xp: 30, cr: 60 },
  { k: 'trade', title: 'Trade with a merchant', text: 'Find a Merchant in town, press F and browse the wares. Resources sell by quality.', keys: ['F', 'I'], xp: 20, cr: 60 },
  { k: 'mission', title: 'Pick up a mission', text: 'Use a mission terminal (F) and accept one of its jobs. Missions pay credits and send you across the planet.', keys: ['F', 'O'], xp: 30, cr: 80 },
  { k: 'kill', title: 'Defeat a creature', text: 'Head out of town. Tab targets the enemy in front of you (again to cycle), 1–9 use your abilities, right-click toggles mouselook.', keys: ['Tab', '1–9'], xp: 50, cr: 100 },
  { k: 'craft', title: 'Open the crafting bench', text: 'Press C. Schematics turn resources and creature parts into gear; quality follows your resources.', keys: ['C'], xp: 30, cr: 60 },
  { k: 'travel', title: 'Find the starport', text: 'Follow the waypoint and walk onto the starport. From there you can fly to the other worlds.', keys: ['G', 'T'], xp: 40, cr: 150 },
];

const VOICE: Record<string, (s: Step) => string> = {
  Trainer: (s) => `Good, you came to learn. Your next lesson: ${s.title.toLowerCase()}. ${s.text}`,
  Merchant: (s) => `Business first, friend: ${s.title.toLowerCase()}. ${s.text}`,
  Artisan: (s) => `Every crafter starts the same way. ${s.title}. ${s.text}`,
  Guard: (s) => `New here? Then listen. ${s.title}. ${s.text}`,
  Captain: (s) => `Orders for a fresh recruit: ${s.title.toLowerCase()}. ${s.text}`,
  Innkeeper: (s) => `Everyone who walks in asks me that. ${s.title}, that's what. ${s.text}`,
  Healer: (s) => `Take care out there. When you're ready: ${s.title.toLowerCase()}. ${s.text}`,
  Bard: (s) => `Every song starts small. Yours goes: ${s.title.toLowerCase()}. ${s.text}`,
};
const CALLOUTS = ['New arrival? Come here, press F, I can help.', 'You look lost, traveller. Press F and talk to me.', 'Hey! Over here. Press F if you need directions.', 'First day? Press F, I will point the way.'];

const css = `
#ggGuide{position:fixed;right:max(14px,env(safe-area-inset-right,0px));top:calc(344px + env(safe-area-inset-top,0px));z-index:28;width:250px;padding:9px 11px 9px;border-radius:5px;
  background:var(--gf-bg);border:1px solid var(--gf-rim);box-shadow:inset 0 0 0 1px var(--gf-gold2),0 8px 22px rgba(0,0,0,.5);color:#f2e6d0;font:12.5px/1.4 system-ui;
  max-height:calc(100vh - 344px - 150px - env(safe-area-inset-top,0px));overflow:auto}
#ggGuide header{display:flex;justify-content:space-between;align-items:center;font:700 10.5px system-ui;letter-spacing:.16em;text-transform:uppercase;color:#d9b77a}
#ggGuide header span:last-child{display:flex;gap:4px}#ggGuide header button{display:inline-grid;place-items:center;min-width:24px;min-height:24px;background:none;border:0;border-radius:4px;color:#bba98a;cursor:pointer;font:13px system-ui;padding:0}
#ggGuide header button:hover,#ggGuide header button:focus-visible{background:rgba(255,214,150,.12);color:#ffd99a;outline:none}
#ggGuide b{display:block;font:700 15px var(--cpx-title,Georgia,serif);color:#ffd99a;margin:4px 0 3px}
#ggGuide p{margin:0 0 6px;color:#e8dcc4}
#ggGuide .keys{display:flex;flex-wrap:wrap;gap:4px;align-items:center}#ggGuide kbd{display:inline-grid;place-items:center;min-width:22px;height:20px;padding:0 5px;border-radius:4px;background:linear-gradient(#ffd58a,#d39a3a);color:#21140a;font:800 11px system-ui}
#ggGuide .dist{margin-left:auto;font:600 11px ui-monospace,monospace;color:#9fd3a0}
#ggGuide .bar{height:4px;border-radius:2px;background:rgba(255,255,255,.1);margin-top:7px;overflow:hidden}#ggGuide .bar i{display:block;height:100%;background:linear-gradient(90deg,#c9a25a,#ffe0a0);transition:width .4s}
#ggGuide.pulse{animation:ggPulse 1.2s ease 2}@media (prefers-reduced-motion:reduce){#ggGuide.pulse{animation:none}#ggGuide .bar i{transition:none}}@keyframes ggPulse{50%{box-shadow:inset 0 0 0 1px #ffd99a,0 0 24px rgba(255,217,154,.55)}}
#ggGuide.min p,#ggGuide.min .keys{display:none}
body:has(#ggGuide:not([hidden])) .mm-track{top:var(--gg-guide-bottom,478px)!important;max-height:calc(100vh - var(--gg-guide-bottom,478px) - 150px);overflow:hidden}
.gg-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.gg-bubble{position:fixed;left:0;top:0;z-index:27;max-width:230px;padding:6px 10px;border-radius:9px;background:rgba(250,243,228,.96);color:#2a1d10;font:600 12.5px/1.35 system-ui;box-shadow:0 4px 14px rgba(0,0,0,.45);pointer-events:none;transform:translate(-50%,-100%)}
.gg-bubble::after{content:"";position:absolute;left:50%;bottom:-6px;margin-left:-6px;border:6px solid transparent;border-bottom:0;border-top-color:rgba(250,243,228,.96)}
.gg-bubble small{display:block;font:500 10.5px system-ui;color:#7a5a30}
#ggKeys{position:fixed;inset:0;z-index:61;display:grid;place-items:center;background:rgba(4,3,2,.6)}
#ggKeys .card{width:min(520px,calc(100vw - 32px));padding:18px 22px;border-radius:8px;background:linear-gradient(180deg,rgba(32,24,16,.97),rgba(16,12,8,.97));box-shadow:inset 0 0 0 1px rgba(201,162,90,.5),0 20px 60px rgba(0,0,0,.6);color:#f2e6d0;font:13px/1.45 system-ui}
#ggKeys h3{margin:0 0 10px;font:700 20px var(--cpx-title,Georgia,serif);color:#ffd99a}#ggKeys dl{display:grid;grid-template-columns:max-content 1fr;gap:6px 14px;margin:0}
#ggKeys dt{text-align:right}#ggKeys kbd{display:inline-grid;place-items:center;min-width:22px;height:20px;padding:0 6px;border-radius:4px;background:linear-gradient(#ffd58a,#d39a3a);color:#21140a;font:800 11px system-ui;margin-left:3px}
#ggKeys p{margin:12px 0 0;color:#bba98a;font-size:12px}`;

export async function installGuide(): Promise<void> {
  const B: Bridge = await bridge();
  const st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  const card = document.createElement('section');
  card.id = 'ggGuide';
  card.hidden = true;
  card.setAttribute('aria-label', 'Getting started');
  card.innerHTML = `<header><span>Getting started · <em id="ggGStep"></em></span><span><button data-a="min" title="Shrink" aria-label="Shrink the guide">–</button><button data-a="skip" title="Hide the guide" aria-label="Hide the guide">✕</button></span></header><b id="ggGTitle"></b><p id="ggGText"></p><div class="keys" id="ggGKeys"></div><div class="bar"><i id="ggGBar"></i></div>`;
  document.body.appendChild(card);
  // step changes are announced from here only (the card itself is not a live region: its distance changes every frame)
  const status = document.createElement('div');
  status.className = 'gg-sr';
  status.setAttribute('role', 'status');
  document.body.appendChild(status);
  const $ = (id: string) => document.getElementById(id)!;
  card.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest('button')?.dataset.a;
    if (a === 'min') card.classList.toggle('min');
    if (a === 'skip') { const G = state(); if (G) { G.done = true; G.hidden = true; B.markDirty(); } card.hidden = true; B.floatMsg('Guide hidden. Ask any townsperson "What should I do next?" or press ? for controls.'); }
  });

  const state = (): { step: number; done?: boolean; hidden?: boolean } | null => {
    const CH = B.CH;
    if (!CH) return null;
    // only characters who reach the end of the tutorial after the guide shipped: older finished or skipped tutorial records
    // belong to veterans, who get neither the guide nor its step rewards (checked even when a guide record already exists)
    if (!CH.tutorial || !(CH.tutorial.at >= GUIDE_SINCE)) return null;
    if (!CH.guide) {
      CH.guide = { step: 0 };
    }
    return CH.guide;
  };
  const cur = (): Step | null => { const G = state(); return G && !G.done ? STEPS[G.step] || null : null; };

  /* ---- where each step points ---- */
  function target(s: Step): { x: number; z: number; label: string } | null {
    const w = B.groundWorld, p = B.play;
    if (!w) return null;
    const near = <T extends { x: number; z: number }>(L: T[]) => { let b: T | null = null, bd = Infinity; for (const t of L) { const d = Math.hypot(t.x - p.x, t.z - p.z); if (d < bd) { bd = d; b = t; } } return b; };
    const folk = (re?: RegExp) => w.placements.filter((q: any) => q.g && q.g.kind === 'friendly' && !q.dead && (!re || re.test(q.g.role || (q.trainer ? 'Trainer' : ''))));
    switch (s.k) {
      case 'talk': { const q: any = near(folk()); return q ? { x: q.x, z: q.z, label: q.g.name || 'Local' } : null; }
      case 'trade': { const q: any = near(folk(/Merchant|Artisan/)); return q ? { x: q.x, z: q.z, label: `Merchant ${q.g.name || ''}`.trim() } : null; }
      case 'gather': {
        const L: any[] = (window as any).GG_NODES?.live?.() || [];
        const pick = near(L.filter((n) => n.kind !== 6 && n.kind !== 2)) || near(L);
        return pick ? { x: pick.x, z: pick.z, label: 'Resource node' } : null;
      }
      case 'mission': { const t: any = near(B.terminals || []); return t ? { x: t.x, z: t.z, label: 'Mission terminal' } : null; }
      case 'kill': { const q: any = near(w.pois.filter((q: any) => /camp|lair|nest|ruin|crash|military/.test(q.cat))); return q ? { x: q.x, z: q.z, label: q.name } : null; }
      case 'travel': { const t: any = near(B.fn.travelPoints(w).filter((t: any) => t.star)) || near(B.fn.travelPoints(w)); return t ? { x: t.x, z: t.z, label: t.name || 'Starport' } : null; }
      default: return null;
    }
  }
  // the waypoint belongs to one character, one world and one step: any change clears it
  let wpTry = 0, wpKey = '', wpPos: { x: number; z: number; label: string } | null = null;
  function waypoint(force = false) {
    const G = state(), s = cur();
    if (!G || !s) return;
    const key = `${B.CH?.name || ''}|${B.CH?.created || ''}|${B.groundWorld?.id || ''}|${G.step}`;
    if (key !== wpKey) { wpKey = ''; wpPos = null; }
    if (!force && wpKey === key && (wpPos || performance.now() - wpTry < 3000)) return;
    wpTry = performance.now();
    const t = target(s);
    wpKey = key; wpPos = t;
    if (t) B.fn.setWaypoint(t.x, t.z, t.label);
  }

  function render() {
    const G = state(), s = cur();
    const show = !!(s && G && !G.hidden && B.level === 'ground' && B.groundMode === 'play' && !document.getElementById('ggTut') && !document.getElementById('ggOpener'));
    card.hidden = !show;
    if (!show || !s || !G) return;
    $('ggGStep').textContent = `${G.step + 1} / ${STEPS.length}`;
    $('ggGTitle').textContent = s.title;
    $('ggGText').textContent = s.text + (!wpPos && s.k === 'gather' ? ' None in sight here: head out of town and look for piles of ore, logs or fibre.' : !wpPos && s.k === 'kill' ? ' Creatures roam outside every town.' : '');
    const d = wpPos ? Math.round(Math.hypot(wpPos.x - B.play.x, wpPos.z - B.play.z)) : null;
    $('ggGKeys').innerHTML = s.keys.map((k) => `<kbd>${k}</kbd>`).join('') + (d !== null && d > 6 ? `<span class="dist">◆ ${d.toLocaleString()} m</span>` : '');
    ($('ggGBar') as HTMLElement).style.width = `${(G.step / STEPS.length) * 100}%`;
    const r = card.getBoundingClientRect();
    document.body.style.setProperty('--gg-guide-bottom', `${Math.round(r.bottom + 10)}px`);
  }

  function complete(k: K) {
    const G = state(), s = cur();
    if (!G || !s || s.k !== k) return;
    B.gainXP('scouting', s.xp, 'guide'); // the runtime's Scouting XP key (skill boxes read 'scouting')
    B.CH.credits = (B.CH.credits || 0) + s.cr;
    G.step++;
    if (G.step >= STEPS.length) {
      G.done = true;
      B.toast('Getting started complete. The galaxy is yours: claim land, run harvesters, join a faction, fly to other worlds.');
    } else B.floatMsg(`✔ ${s.title} (+${s.cr} credits). Next: ${STEPS[G.step].title}`);
    B.markDirty();
    B.renderHud();
    status.textContent = G.done ? 'Getting started complete.' : `Step done: ${s.title}. Next: ${STEPS[G.step].title}.`;
    waypoint(true);
    card.classList.remove('pulse'); void card.offsetWidth; card.classList.add('pulse');
    render();
  }

  /* ---- what counts ---- */
  addEventListener('gg:act', (e: Event) => complete((e as CustomEvent).detail?.k));
  B.wrap('openWin', (orig) => function (this: unknown, kind: string, ...a: any[]) {
    const r = orig.call(this, kind, ...a);
    // trading and crafting count when their window opens; a mission counts when one is accepted, the starport when you reach it
    const k = ({ vendor: 'trade', craft: 'craft' } as Record<string, K>)[kind];
    if (k) complete(k);
    return r;
  });
  for (const n of ['killNpc', 'huntKill'] as const) B.wrap(n, (orig) => function (this: unknown, ...a: any[]) { const r = orig.apply(this, a); complete('kill'); return r; });

  /* ---- townsfolk call out to a new player ---- */
  const bubble = document.createElement('div');
  bubble.className = 'gg-bubble';
  bubble.hidden = true;
  document.body.appendChild(bubble);
  let bubbleFor: { x: number; z: number; until: number } | null = null;
  const callT = new Map<number, number>();
  const v = new THREE.Vector3();
  function callouts(now: number) {
    const G = state(), w = B.groundWorld;
    if (!G || G.done || !w || B.groundMode !== 'play') { bubble.hidden = true; return; }
    if (!bubbleFor || now > bubbleFor.until) {
      bubbleFor = null; bubble.hidden = true;
      // townsfolk with a model first, then any friendly placement (models stream in later than the people they stand for)
      const who: [number, any, { x: number; z: number }][] = [];
      for (const [i, obj] of B.npcToons as Map<number, any>) { const u = obj.userData; if (u.pos) who.push([i, obj, u.pos]); }
      for (let i = 0; i < w.placements.length; i++) { const q = w.placements[i]; if (q.g && q.g.kind === 'friendly' && Math.abs(q.x - B.play.x) < 12 && Math.abs(q.z - B.play.z) < 12) who.push([i, null, q]); }
      for (const [i, obj, pos] of who) {
        const pl = w.placements[i], u = { pos };
        if (!pl || !pl.g || pl.g.kind !== 'friendly' || pl.dead) continue;
        const d = Math.hypot(u.pos.x - B.play.x, u.pos.z - B.play.z);
        if (d > 11 || d < 2.5 || now - (callT.get(i) || -1e9) < 90000) continue;
        callT.set(i, now);
        const s = cur(), line = G.step === 0 ? CALLOUTS[i % CALLOUTS.length] : `Press F if you want advice on your next step: ${s ? s.title.toLowerCase() : 'exploring'}.`;
        bubble.innerHTML = `<small>${esc(pl.g.name || pl.g.role || 'Local')}</small>${esc(line)}`;
        bubbleFor = { x: u.pos.x, z: u.pos.z, until: now + 6000 };
        if (obj && B.toonOneShot) B.toonOneShot(obj, 'wave');
        break;
      }
    }
    if (bubbleFor) {
      v.set(bubbleFor.x, B.groundH(w, bubbleFor.x, bubbleFor.z) + 2.4, -bubbleFor.z).project(B.cam);
      if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) { bubble.hidden = true; return; }
      bubble.hidden = false;
      bubble.style.left = `${((v.x + 1) / 2) * innerWidth}px`;
      bubble.style.top = `${((1 - v.y) / 2) * innerHeight}px`;
    }
  }

  /* ---- controls card ---- */
  function keysCard() {
    if (document.getElementById('ggKeys')) { closeKeys(); return; }
    keysFocus = document.activeElement as HTMLElement | null;
    const k = document.createElement('div');
    k.id = 'ggKeys';
    k.setAttribute('role', 'dialog');
    k.setAttribute('aria-modal', 'true');
    k.setAttribute('aria-labelledby', 'ggKeysT');
    k.innerHTML = `<div class="card" tabindex="-1"><h3 id="ggKeysT">Controls</h3><dl>
      <dt><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></dt><dd>Move · <kbd>Shift</kbd> run · <kbd>Space</kbd> jump</dd>
      <dt><kbd>Right-click</kbd></dt><dd>Mouselook on / off (frees the cursor for windows)</dd>
      <dt><kbd>F</kbd></dt><dd>Talk, trade, gather, use terminals · <kbd>Shift</kbd><kbd>F</kbd> next thing nearby</dd>
      <dt><kbd>Tab</kbd></dt><dd>Target the enemy in front · again to cycle · <kbd>Shift</kbd><kbd>Tab</kbd> back · <kbd>1</kbd>–<kbd>9</kbd> abilities</dd>
      <dt><kbd>X</kbd></dt><dd>Swap Weapon 1 / Weapon 2 (in a fight the set picks ranged or melee by distance)</dd>
      <dt><kbd>I</kbd><kbd>K</kbd><kbd>C</kbd></dt><dd>Inventory · Skills · Crafting</dd>
      <dt><kbd>O</kbd><kbd>T</kbd><kbd>G</kbd></dt><dd>Missions · Travel · Navigate (waypoints)</dd>
      <dt><kbd>\`</kbd></dt><dd>Auto-travel to your selected or newest waypoint (again, or move, to stop)</dd>
      <dt><kbd>Shift</kbd><kbd>M</kbd></dt><dd>Planet map · <kbd>V</kbd> mounts · <kbd>Esc</kbd> menu</dd>
      <dt><kbd>Enter</kbd></dt><dd>Chat · <kbd>/help</kbd> for commands</dd></dl>
      <p>Stuck? Ask any townsperson "What should I do next?". Press <kbd>?</kbd> or <kbd>F1</kbd> to close.</p></div>`;
    k.addEventListener('click', (e) => { if (e.target === k) closeKeys(); });
    document.body.appendChild(k);
    (k.querySelector('.card') as HTMLElement).focus();
  }
  let keysFocus: HTMLElement | null = null;
  function closeKeys() {
    document.getElementById('ggKeys')?.remove();
    if (keysFocus && document.contains(keysFocus)) keysFocus.focus();
    keysFocus = null;
  }
  addEventListener('keydown', (e: KeyboardEvent) => {
    if (/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return;
    if (e.key === '?' || e.key === 'F1') { e.preventDefault(); keysCard(); }
    else if (e.key === 'Escape' && document.getElementById('ggKeys')) closeKeys();
  });

  /* ---- the NPC's answer to "What should I do next?" ---- */
  (window as any).GG_GUIDE = {
    get active() { return !!cur(); },
    steps: STEPS,
    state,
    complete,
    advise(role: string): string {
      const s = cur();
      if (!s) return 'You know your way around now. Claim some land, put down a harvester, take bigger missions, or fly to another world from the starport.';
      waypoint(true);
      const t = wpPos ? ` I've marked the way for you (${Math.round(Math.hypot(wpPos.x - B.play.x, wpPos.z - B.play.z))} m).` : '';
      return (VOICE[role] || ((x: Step) => `${x.title}. ${x.text}`))(s) + t;
    },
  };

  /* steps checked by state: a newly accepted mission, standing at the starport */
  let missionsAt = -1, missionsStep = -1;
  function checks() {
    const G = state(), s = cur();
    if (!G || !s || B.groundMode !== 'play') return;
    const n = (B.CH.missions || []).length;
    if (missionsStep !== G.step) { missionsStep = G.step; missionsAt = n; }
    if (s.k === 'mission' && n > missionsAt) complete('mission');
    else if (s.k === 'mission') missionsAt = Math.min(missionsAt, n);
    if (s.k === 'travel') {
      const w = B.groundWorld, p = B.play, pads = w ? B.fn.travelPoints(w).filter((t: any) => t.star) : [];
      if (pads.some((t: any) => Math.hypot(t.x - p.x, t.z - p.z) < 45)) complete('travel');
    }
  }

  let t = 0;
  (function loop(now: number) {
    requestAnimationFrame(loop);
    if (now - t > 250) { t = now; if (cur()) { waypoint(); checks(); } render(); }
    callouts(now);
  })(0);
}

function esc(s: string) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
