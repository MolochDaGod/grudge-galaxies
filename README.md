# Grudge Galaxies

A sandbox MMO in the browser: 22 planets with their own biomes, towns, NPC routines, missions, crafting, hunting, mounts and live multiplayer. From Grudge Studio.

```
src/       Vite + TypeScript modules (three r185 compat, Rapier physics, mount rig, terrain)
public/    runtime files copied as-is into dist/: legacy/game.js, kits/, anim.js, config.js
dist/      the built game (npm run build), a static site for any host
server/    Node backend for Railway: character saves, Grudge ID check and the multiplayer lobby
tools/     build and check scripts (asset intake, clip packing, prefab bake, verify_play, world DB CLI)
data/world World DB: towns, camps, structures and game-loop rules per planet (docs/WORLD_DB.md)
```

**World DB.** What each planet deploys (towns, camps and garrisons, extra buildings, colony and raid rules) is data in
`data/world/`, edited and checked with `npm run world -- <command>` and published live to the backend. See
[docs/WORLD_DB.md](docs/WORLD_DB.md).

**Navigation.** NPCs path on a Recast/Detour navmesh streamed in 32 m tiles around the player, built in a Web Worker from
the same solids the physics uses and cached in IndexedDB (`src/nav/`, `?navdebug` to see it). Engine review and roadmap:
[docs/ENGINE_AND_NAV.md](docs/ENGINE_AND_NAV.md).

Licensed store packs (Asset Store, CraftPix, Toon RTS, Quaternius Fantasy Races) live in `public/kits/store/`, which is
git-ignored. A build from a fresh clone runs without them: store mounts and animals fall back to the owned stand-ins.

The game runs without the backend too: leave `dist/config.js` empty and characters are saved in the
player's browser, with no multiplayer.

## Deploy at a glance (one path)

| What | Where | How it deploys |
| --- | --- | --- |
| **Game client (production)** | https://molochdagod.github.io/grudge-galaxies/ | `.github/workflows/pages.yml` on every push to `main`: `npm ci`, `npm run build` (World DB build, typecheck, Vite), publishes `dist/`. This is the only workflow that publishes to Pages. |
| Game client (optional mirror) | Cloudflare Pages | `.github/workflows/deploy-frontend.yml`, only when `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set (it skips otherwise); it also syntax-checks the server on every push |
| Backend (saves, lobby, World DB revisions) | Railway, root directory `server` | Railway's GitHub integration on push to `main` (section 1) |
| Playtest with built-in multiplayer | claude.ai artifact | published from `dist/` by hand |

**Releases.** Pushing a tag publishes a GitHub release through `.github/workflows/release.yml`, with notes from
`docs/releases/<tag>.md`. A `v*` tag (for example `v0.4.0`) makes a deployment release: it builds, runs the tests, and
attaches the web client zip, the server zip and checksums. A `gameplay-YYYY-MM-DD` tag makes a gameplay release with
the player patch notes. You can also re-run a release from the Actions tab (Release → Run workflow).

**CI and delivery.** `.github/workflows/ci.yml` runs on every pull request: world data check, unit tests, typecheck and build, plus a backend syntax check. GitHub Pages only deploys main after the same CI passes (`pages.yml` calls it first). Dependabot (`.github/dependabot.yml`) opens weekly update PRs for npm and Actions, grouped minor/patch.

**Installable app.** The game ships a web app manifest and a service worker (`public/sw.js`). Chrome, Edge and Android can install it as an app, fullscreen in landscape. Pages load network-first, so a new deploy shows up at once. Hashed code is cache-first, and models and textures are stale-while-revalidate, so a second visit starts fast and works offline. The worker only registers on a real deploy: not in dev, not inside the claude.ai playtest frame, and not with `?nosw`. To drop every cache, bump `VERSION` in `sw.js`.

**Canon Codex.** `public/codex.html` is the design codex: factions, races, classes, professions, skill progression, gear, worlds, lore, town services, controls and creatures. It deploys with the game: https://molochdagod.github.io/grudge-galaxies/codex.html (`codex.html` next to the game's `index.html`), and the in-game Codex window links to it.

`main` is the single source: work happens on branches and reaches players only through a merge to `main`. Repo
**Settings → Pages → Source** must be **GitHub Actions**; with *Deploy from a branch*, GitHub also publishes the raw
repository and players can get a blank page.

## 1. Backend on Railway

1. Railway → **New Project → Deploy from GitHub repo** → pick this repo.
2. In the service's **Settings**, set **Root Directory** to `server`. Railway reads `server/railway.json`
   (start command `node server.js`, health check `/health`).
3. **+ New → Database → PostgreSQL**. In the game service's **Variables**, add a reference to `DATABASE_URL`.
4. Add the variable `CORS_ORIGIN` = your site address(es), comma separated, e.g.
   `https://grudge-galaxies.pages.dev,https://galaxies.grudge-studio.com`.
5. **Settings → Networking → Generate Domain**. Open `https://<name>.up.railway.app/health`; you should see
   `{"ok":true,"players":0,"storage":"postgres"}`.

Without `DATABASE_URL` the server keeps saves in `saves.json`, which is wiped on every redeploy (fine for testing only).

## 2. Frontend on Cloudflare Pages

1. Put the Railway address in `public/config.js`:
   ```js
   window.GRUDGE_BACKEND = 'https://<name>.up.railway.app';
   ```
   and commit it.
2. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git** → pick this repo.
   - Framework preset: **Vite**
   - Build command: `npm ci && npm run build`
   - Build output directory: `dist`
3. Every push to `main` redeploys. Status 8 Dec: not connected yet (the Cloudflare workflow skips because the
   secrets are unset, and `solar.grudge-studio.com` does not resolve). Add a custom domain under the project's **Custom domains** tab and
   add it to `CORS_ORIGIN` on Railway.

**Alternative (GitHub Actions):** add repo secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, and
`.github/workflows/deploy-frontend.yml` runs `wrangler pages deploy dist` on each push. Without the secrets
that step is skipped, so use one method or the other. The workflow also syntax-checks the server.

**Alternative (CLI):** `npx wrangler pages deploy dist --project-name grudge-galaxies`.

## What the backend does

| Endpoint | Purpose |
|---|---|
| `GET /health` | status, players online, storage type |
| `GET /api/me` | who the caller is: `{uid, name, grudge}`. With a Grudge ID JWT it is checked against `GRUDGE_ID_URL/api/auth/me` (cached 10 min) and maps to a stable per-account folder; any other token is the anonymous browser id (SHA-256 of a random token) |
| `GET/PUT/DELETE /api/docs?path=data/users/<id>/chars&id=<char>` | character saves; a player can only touch their own folder |
| `WS /ws` | lobby: presence 4×/s (positions only for players on the same planet), chat and emotes |

World DB revisions: `GET /api/world/manifest`, `/api/world/bundle`, `/api/world/revisions` are public; `PUT /api/world/bundle`
and `POST /api/world/rollback` need `Authorization: Bearer <WORLD_ADMIN_KEY>` (see docs/WORLD_DB.md).

Every other `/api` call sends `Authorization: Bearer <token>` (32–4096 chars of `A-Za-z0-9_.-`); calls without one get 401.
CORS allows `GET, PUT, DELETE, OPTIONS` from `CORS_ORIGIN` (default `*`); the socket refuses other origins.

| Variable | Default | Use |
|---|---|---|
| `PORT` | 8787 | listen port (Railway sets it) |
| `DATABASE_URL` | none | Postgres for saves; without it, `saves.json` |
| `PGSSL` | on | `off` for a local Postgres without TLS |
| `CORS_ORIGIN` | `*` | allowed site addresses, comma separated |
| `GRUDGE_ID_URL` | `https://id.grudge-studio.com` | Grudge ID service that checks account tokens |
| `SAVE_FILE` | `./saves.json` | file store path when there is no database |
| `WORLD_ADMIN_KEY` | none | 24+ character secret that allows publishing World DB revisions; publishing is off without it |
| `WORLD_FILE` | `./world.json` | World DB revisions when there is no database |

Limits: 256 KB per save, 64 saves per folder, 20 writes per 10 s per player, 40 socket messages per second,
chat lines up to 240 characters. Dead sockets are dropped after 30 s without a pong.

## Updating the game

The client is a Vite + TypeScript project on **three.js r185** (see `docs/MIGRATION_R185.md`).

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # World DB build, tsc --noEmit, vite build -> dist/ (what Pages, Cloudflare and the claude.ai artifact serve)
npm run check      # World DB check + typecheck + vitest (155 tests)
node tools/verify_play.cjs              # scripted play-through of dist/ in headless Chromium (32 checks; 4 need the store packs)
npm run world -- check                  # World DB: validate; see docs/WORLD_DB.md for add/move/publish/rollback
node tools/asset_intake.mjs in.glb --out out.glb [--height m]   # make a downloaded GLB game-ready (metres, meshopt, WebP)
```

- `index.html`: markup, styles and the inline data blocks.
- `src/`: typed modules (three compat layer now; physics, animation and skills as they migrate).
- `public/legacy/game.js`: the game runtime that is being split into `src/` phase by phase.
- `public/`: runtime assets (`kits/`, `anim.js`, `ui/`, `config.js`).

Open the site with `?debug` in the address to expose `window.__gg(expr)` for automated checks; it does
nothing otherwise.

## Designing in the running game (grudge.* and the F9 console)

Open the game with `?design` in the address (or run `grudge.design.enable()` once; it's remembered), then press **F9**.

- **Console tab.** Type code and press Enter; the value of the last expression is printed and `await` works. Shift+Enter
  gives a new line, the up and down arrows bring back history, and Tab completes `grudge.` names. Errors show in red and
  never stop the game, and typing here never moves your character.
- **Scripts tab.** Save scripts in this browser, run them, mark them **auto** to run each time a game starts, and export or
  import them as JSON. Ctrl+S saves, Ctrl+Enter runs.
- **Docs tab.** Every command, the same list as `grudge.help()`.

```js
grudge.world.here()                                  // planet, position, nearest place, area tier, night, realm event
grudge.world.teleport(1200, -800)
grudge.spawn.enemy('orc', { count: 3 })              // also { x, z, tier, hpMul, elite, name }; returns handles
grudge.spawn.enemy('kimogila', { elite: true, hpMul: 5 }).kill()
grudge.events.start('hunt')                          // incursion | hunt | defend
grudge.player.credits(500); grudge.player.heal()
grudge.ui.banner('Ambush!', 'Hold the ridge'); grudge.ui.waypoint(300, 200, 'Ridge')
const off = grudge.on('kill', p => grudge.ui.toast('Killed ' + p.g.name))   // hooks: tick, kill, planet
grudge.scripts.save('ambush', "grudge.spawn.enemy('orc', { count: 5 })", true)
```

Anything that changes the game (spawning, teleporting, credits, XP, healing, events, hooks, running saved scripts) only
works in designer mode, so it doesn't happen by accident. Reading (`here()`, `places()`, `enemies()`, `help()`) works
everywhere. Designer mode is a local convenience toggle, not anti-cheat: anyone can turn it on in their own browser, so
anything that must be protected (shared progression, the economy) has to be checked by the server.

Imported scripts arrive with autorun off; read them, then turn autorun on yourself. Scripts run with the page's access,
including your sign-in, so only import scripts you trust.

**Sign-in.** The console's Sign in button (and `grudge.auth.login()`) uses the game's existing Grudge ID sign-in
(`window.grudgeAuth` from `public/shim.js`), the same one-account login as the Arcade; signing in or out reloads the page
so saves switch to the right account. It works where the game is served from a host on the ID service's allow-list
(`AUTH_ALLOWED_RETURN_HOSTS` on the `grudge-identity-api` Worker). `grudge.auth.token()` gives scripts the session token
for Grudge APIs.

Code: `src/design/api.ts` (API), `src/design/console.ts` (console), `src/design/auth.ts` (sign-in).

## Playtesting

Two ways to put the game in front of testers:

- **claude.ai artifact (multiplayer + cloud saves built in):** share the artifact link. Testers sign in to claude.ai and play;
  chat, emotes, presence and saves work with no server. Bug reports (F8) are stored in the artifact's database.
- **GitHub Pages (static, no account needed):** `.github/workflows/pages.yml` publishes `dist/` to
  `https://molochdagod.github.io/grudge-galaxies/` on every push to `main` (see "Deploy at a glance"). Check a deploy
  with the page source: the built site loads `./assets/index-*.js`, never `./src/main.ts`.
  Without a backend address in `dist/config.js` it runs single-player with saves in the browser; add the Railway URL
  (section 1) for multiplayer and accounts.

In the playtest build: **F8** files a report (screenshot, planet, position, animation state, frame rate, GPU stats, last
errors; saved to the feedback store or downloaded as JSON), **F3** toggles the performance overlay, and first-time players get
a "what to test" card (Menu → Playtest to reopen). A crash inside one system is logged and no longer freezes the frame loop.

## Class trainers, world terrain data, combat and cities (27 Dec)

- **Class trainers.** Every city now has one trainer per class (inner ring of the trainer plaza). Each teaches every
  profession that fits the class, through the existing skill boxes: the Ranger trainer teaches Marksman, Scout, Brawler,
  Rifleman, Carbineer, Pistoleer, Pikeman, Ranger, Bounty Hunter, Squad Leader and Commando; Warriors get the melee lines,
  Mages and Priests the medical and social ones, and so on (`CLASS_TRAINS` in `public/legacy/game.js`). Talking to one
  lists each discipline with the next box and what it still needs (XP, credits, points, or the boxes it requires), and
  puts the best pick first ("Learn Novice Scout"). Profession trainers still teach their one profession.
- **Training fixes.** "Show me what you can teach" now opens the skill book on the trainer's profession with the next
  learnable box selected (it used to open whatever page was last open). The dialog names the profession instead of its
  internal id. "Learn" and "Find trainer" accept any trainer that teaches the profession, and the skill book marks
  (✦) the disciplines taught by the trainer you are standing at.
- **World DB terrain layer.** Each planet file can hold `terrain`: a `seed`, hand-placed `roads`, `tunnels` and tree
  rules (`density`, `minGap`, clearings around towns and camps). New CLI commands: `set-seed`, `add-road`, `add-tunnel`,
  `set-trees`, `import-terrain` (from `copy(GG_WORLDDB.exportTerrain())` in the game) and `remove-terrain`; every one
  validates before writing. Tunnels now run on a straight grade between the portals, through the hill. Tatooine ships
  two road tunnels. Same seed, same world: a headless check builds a planet twice and compares a hash of roads, trees,
  placements, terrain heights and hazards (identical on Tatooine and Mustafar).
- **Combat.** Tab targeting (facing first), auto-target after a kill or an unanswered hit, Weapon 1 / Weapon 2 slots
  with automatic ranged/melee switching (X swaps), a target ring and chevron, dodgeable telegraphs with knockback,
  flying, tunnelling and rare giant monsters, and a boss slam.
- **World.** Lava pools on volcanic worlds, frozen caves with a Frost Warden on ice worlds, boss arenas, textured
  ground (Poly Haven CC0), walled cities with gates, watchtowers, lamps and market stalls, residents who live in houses,
  and foot IK on slopes. The backquote key auto-travels to the selected waypoint.
- **World events.** In the open country something happens near you (the first about 2 minutes after landing, then 5–8
  minutes after the last one ends): an incursion in three waves, a hunt for a
  dread elite, or a supply cache to hold for 90 s. Waypoint (the backquote key walks there), tracker under your frame, credits and combat XP by
  area tier; 50 % more, more often and on theme while the planet's realm event runs. `?noevents` turns them off.

## Terrain, harvesting, HUD and getting started (26 Dec, night)

- **Detail terrain** (`src/terrain/detail.ts`): a 640 m patch at 2.5 m spacing follows the player. Ground is a smooth
  bicubic through the planet grid (no 57 m facets), roads sit in graded beds with shoulders, building pads stay level, fine
  relief fades out on roads and in towns, and the last 40 m blend exactly into the far ground (seam < 0.31 m). The physics
  uses the patch as its heightfield, so feet, NPCs, nodes and props stand on what you see. Built a few milliseconds per frame;
  `?nodetail` turns it off, `GG_DETAIL.stats` reports it. Tunnels from the World DB cut a trench with a lined roof.
- **Rocks**: talus boulders are fewer (about 450 per world, at least 40 m apart) and bigger (3–15 m), drawn as Poly Haven
  scanned boulders, and every one is solid (physics collider and navmesh obstacle). Mesa pillars halved.
- **Harvesting**: every resource node shows what it yields (ore piles in the metal's colour, logs, fibre, salvage and fuel
  barrels at vents, a bucket at springs) and the pile shrinks as you work it. You hold the right tool while gathering
  (pickaxe, knife, wrench, bucket). Bigger mineral deposits get a mining camp (lamp post, ore cart, pickaxe). Assets: KayKit
  Resource Bits and RPG Tools Bits (CC0, Kay Lousberg) built by `tools/resbits_build.mjs`; loafbrr's Mines kit (CC0) built by
  `tools/mines_build.mjs`.
- **HUD v2**: one obsidian-and-gold frame style for the character, target, chat and action bar; the character frame, chat
  and bars are smaller and no longer overlap at 1000×600; the old R prompt for nodes is gone (F does everything).
- **Getting started** (`src/guide/guide.ts`): after the tutorial, a card on the right always shows the next step (talk to a
  local, gather, trade, take a mission, defeat a creature, craft, find the starport) with its keys, a waypoint and the
  distance. Townsfolk call out to new players, and every NPC answers "What should I do next?" in their own voice and marks
  the way. `?` or `F1` shows the controls.

## Combat, tick and HUD (26 Dec, evening)

- **NPC AI on the fixed tick**: every NPC's decisions, scripted brain, attacks and movement run in the deterministic 60 Hz
  simulation step (seeded randomness), not once per rendered frame; bodies are drawn between their last two simulated
  positions, so motion stays smooth on any refresh rate.
- **One gameplay clock**: ability cooldowns, buffs, debuffs and rally use simulation time (`simNow()`); visuals keep render
  time. Timers pause with the simulation and replay exactly.
- **Cooldown sweeps** start full and empty over the cooldown's real length (after cooldown recovery), with seconds left on the
  slot; sweeps and buff timers update every frame instead of only when something else refreshed the HUD.
- **HUD** redraws at most once per frame (combat used to redraw it up to 60 times a second).
- **Combat math is the single source**: every enemy and guard attack goes through `src/combat/math.ts` (dodge, block, crit,
  armour, level); heals use its formula; caps hold after item perks (crit 60%, dodge 30%, block 40%, attack speed +50%,
  cooldown recovery 30%), miss chance capped at 60%; the enemy crit flash shows again. Tests: `src/combat/__tests__`.

## Changes of 26 Dec

- **Living colonies**: every city and camp runs an hourly economy (work shifts, trade, food, morale, security, raids at
  2 am by the nearest camp, growth at dawn), saved per planet and caught up while you are away; townsfolk follow it
  (work, market, tavern, rest, curfew). A settlement card shows the town you are in.
- **NPC steering** (Yuka): arrive, separation and herd cohesion for creatures near the player.
- **World DB** (`data/world/`, `npm run world`): towns, camps with exact garrisons, landmarks, structures and game-loop
  rules per planet as validated data; server revisions with publish and rollback (`WORLD_ADMIN_KEY`).
  [docs/WORLD_DB.md](docs/WORLD_DB.md)
- **Navmesh** (Recast/Detour): 32 m tiles streamed round the player from the physics solids, built in a worker, cached
  in IndexedDB; townsfolk path through doors, creatures path round obstacles. [docs/ENGINE_AND_NAV.md](docs/ENGINE_AND_NAV.md)
- **Spawn safety**: nobody stays inside a mesh. The physics guard moves a player found inside solids to the nearest open
  ground (travel, login, respawn, carts); `/unstuck` in chat; oversized kits are held to their SWG footprint (a 2 m
  mineral crate was drawn as an 8 m mine at Dathomir's starport).
- **Deploy**: one Pages workflow (`static.yml`, which published the raw repo, is removed).

## Physics lag fix (8 Dec)

The biggest city on Sarrak built 103,006 physics colliders. Kit colliders now stream in around the player, one instance at
a time (about 4,400 at once); baked props are merged to 6 boxes or fewer; and NPC wall checks skip the terrain. The physics
step there went from 57 ms to about 1 ms.

## Changes of 28 Nov (merged to `main` 8 Dec)

- **Trees:** every tree is a real species chosen by biome, 4–30 m tall (`TREE_H`), with baked impostors for distant trees and
  trunk colliders sized from the height; SWG tree and orchard placements are planted too.
- **Deaths and enemy attacks:** killed enemies play their death clip (or topple), lie 14 s and sink; bosses and big overkills
  burst apart (Explode Body Animated, CC BY-SA 4.0). Enemy casters and archers fire bolts, melee enemies show strike flashes.
- **Camps:** every world has at least two bandit camps, a dark mage circle and a rogue research post (`deployCamps`, seeded),
  using each planet's own SWG enemy types; empty hostile camps are filled.
- **Zone circles** are hidden in play mode.
- **Toon RTS cavalry:** the purchased horse, wolf and ram mounts play their own clips and the rider is posed from the pack's
  rider bones (store pack, not in git).
- **Asset intake:** `tools/asset_intake.mjs`; the runtime GLTFLoader decodes meshopt. Store animals are measured by skeleton,
  which fixed the 100× bear.

## Earlier changes (27 Nov)

**Original names everywhere.** Every planet, city, point of interest, creature, species, faction and lore name the player sees is now
an original Grudge Galaxies name (for example Sarrak, Veylara, Coraxis, Ashport, Theran, Crownhaven, the Legion and the Insurgents).
Internal ids and template paths are unchanged, so saves and world data keep working; display names come from `PLANET_NAMES` and
`CREATURE_NAMES`. The rename table is in `tools/rename_names.py`.

**20 vehicles** in the stable window (V to summon):
- 12 airships that fly (Space climbs, X descends): Spitfire, Striker, Omen Interceptor, Insurgent Raider, Legion Lancer, Zenith Cruiser,
  Challenger Gunship, Executioner Heavy, Dispatcher Hauler, Disc Runner, Wren Courier, Vanguard Shuttle.
- 8 ground vehicles: Razor Skiff, Glide Skiff, Mantis Speeder, Hornet Speeder and Viper Speeder hover a metre up and bank into turns;
  Dune Rover, Ridge Crawler and Bubble Rover drive on the ground.
- Models: Quaternius Ultimate Spaceships and Space Kit (CC0), Majadroid LowPoly Spaceships (CC0), in `kits/vehicles.js` (2.7 MB, loaded on demand).
  Build with `tools/vehicles_build.mjs`, `tools/fbx_static_convert.html` and `tools/glb_shrink.mjs`.

**Combat effects.** A combat-effects database (`COMBAT_FX`, mirrored in `data/combat_fx.json`) drives every attack visual:
real projectiles with ribbon trails (straight, lobbed, homing), spline volleys (swerve and spiral lanes), beams, chain lightning,
sky pillars, melee slashes and ground slams. Charged attacks: hold the hotbar key, release to fire for up to 1.8x damage.
Blaster shots are now bolts with trails. One greyscale atlas (`kits/fx/combat_atlas.png`, Kenney Particle Pack, CC0) is
gradient-mapped in the shader for every colour. Best practices are in the project guide.

World layout data credit: SWGEmu Core3 and ProjectSWG Holocore (open-source emulator data).

## Earlier changes (previous update)

- **Playtest build:** F8 bug reports with screenshot and state, F3 performance overlay, welcome card with controls and test
  goals, crash-proof frame loop, GitHub Pages workflow.
- **PBR pass for the cartoon assets** (Medium and High quality; Low keeps the old flat look): KayKit / Quaternius kit pieces,
  colony and Mars buildings, toon characters and NPCs, mounts, wildlife, xeno creatures and guns now use physically based
  materials with a roughened world-space grunge layer (roughness breakup, grit and scratch micro-bump, large grime and
  colour drift) and a per-planet sky/ground environment map for reflections, dimmed at night. Sci-fi pieces are a bit
  metallic, guns more so; characters only get light wear so skin and cloth stay clean.
- **Local asset library pass** (see `docs/LOCAL_ASSET_LIBRARY.md`): the best CC0 packs from the studio archive are in.
- **38 Universal Animation Library 2 clips** (Quaternius, CC0), baked with a new UE-mannequin map in `tools/bake2.html`.
  Warriors chain sword swings and shield bashes, thieves hook, raiders combo; heavy hits can knock you back.
  Townsfolk fold their arms, take comlink calls, nod, shake heads and lean on rails; guards carry lanterns and torches at
  night; farmers harvest and water; undead NPCs slump and claw. New emotes `/yes /no /foldarms /comlink /lean /eat /getup /chop /harvest`.
- **Actions finally animated:** kneel and dig while sampling, tinker while crafting, pick up when skinning, eat or inject from
  the action bar, get up after cloning, swim in deep water, drive the horse cart.
- **Ultimate Space Kit + Sci-fi Turrets** (Quaternius, CC0): alien trees on Crimsona, Scoria, Pyraxis and the jungles and swamps;
  xeno brutes, wasps and mites and stray war droids as huntable wildlife; SWG turrets now vary between five turret models;
  starports get parked ships, a rover and two defence turrets.
- **Space backdrops:** Kenney space skyboxes (CC0) behind the galaxy, system and planet views.

## Earlier changes

- **100STYLE locomotion** (Mason, Starke & Komura 2022, CC BY 4.0, credited in the in-game menu): 71 clips.
  Neutral walk and run in 8 directions (diagonals blended from straight loops, phase-matched on foot contact) when
  the camera is locked; 27 walk + idle styles. Townsfolk pick styles by role (guards march, priests walk like monks,
  nobles keep hands behind their backs, merchants in pockets, undead shamble like zombies). Players: `/walk <style>`.
  Converter: `tools/bake_bvh.html` (finds straight stretches, cuts seamless loops, removes heading).
- **Mars environment kit** (SOLDMARS, CC BY 4.0): the Sketchfab diorama was merged by material, so it is split back
  into 48 pieces (rocket and launch pad, habitats, dish, hangar, turrets, shuttle pads, rovers, tanks, crystal trees,
  rock formations). Starports and shuttleports use them; SWG turrets, dishes, tank farms and speeders map to them.

- **Guns:** Blaster Pistol, Blaster Carbine, Assault Blaster and Long Rifle (sci-fi models from the Grudge ObjectStore)
  are main-hand weapons sold at markets and craftable at the engineering bench. They attach to the right hand
  socket and switch combat to ranged: aim stance in a fight, shoot / full-auto, magazines and reloads, rifle run,
  run-strafe, muzzle flash and tracers. Works on NPC targets and when hunting.
- **45 new animation clips** baked from KayKit Rig_Medium (ranged combat, advanced movement, general) and the
  Quaternius Universal Animation Library (pistol, roll, swim, drive, punches, interact, repair...).
  See `docs/ANIMATION_PIPELINE.md`, including which free mocap / text-to-motion tools are safe to ship.
- **Ability effects:** one GPU particle pool using the effect-definition presets (auras, impacts, lightning, fire
  sheet, ice, buffs, projectiles) plus flat rune and ring decals: casts, bolts, impacts, heals, buff auras, debuffs, kills.
- **Starports:** the sci-fi colony kit (runway strip, terminal, reactor, solar field, gateway, drone carrier, tower)
  and a berthed cruiser overhead replace the medieval stand-ins; SWG factories, generators, farms and harvesters
  use colony buildings too. The kit's textures were missing in R2, so it uses a procedural plated-hull material.
- **Grudge ID sign-in** (deployed site with a backend): menu → Account → Sign in with Grudge ID. The server checks
  the token at id.grudge-studio.com and keeps saves per account; guest characters move into the account once.
  Optional `GRUDGE_ID_URL` variable on Railway (defaults to https://id.grudge-studio.com).

- **Sectors, not realms:** the nine realm worlds are gone from the galaxy map. The 3x3 layout is now an invisible
  sector split of every planet (about 5.5 km a side) that the server uses for interest: players get full positions
  only from their own and bordering sectors on the same planet. Characters saved on a realm move to Sarrak.
- **Waypoints and planet map:** Shift+M (or the map button) opens the planet map with towns, roads, travel points,
  a coordinate grid and your position. Click to drop a waypoint, click a town or port to mark it, right-click to delete,
  wheel to zoom, drag to pan. Each character keeps up to 40 named, coloured waypoints across planets. Active ones show
  a light beam in the world, a framed marker with distance on screen (pinned to the screen edge with an arrow when
  off-screen), a compass tick and a minimap diamond. Routes and "find trainer" drop an orange navigation waypoint
  that clears when you arrive.
- **Performance:** building kits are split into 640 m map cells and only cells near and in front of the camera
  are drawn (Sarrak went from about 5.5 million to 1.3 million triangles per frame). Draw distance follows the
  Low / Medium / High quality setting.
- **Hunting:** wild animals (not farm stock or town dogs) can be hunted with auto-attack or any damage ability.
  Prey bolt when hit, predators and their pack fight back, and kills give meat, hide and bone from the planet's
  SWG creature resources plus combat and scouting XP.
- **Characters:** switching characters while playing now saves the old character in place; before, the new
  character inherited the old one's planet and position.
- **Saves:** a character saved in the browser while the server was unreachable is merged back (newest copy wins)
  and uploaded once the server is back.
- **Animation:** new emotes `/point /flex /strut /look /cheer /spin`, `/wave` uses a real clip, and heavy hits
  stagger the player.
- **Offline / reconnect:** an empty or placeholder backend address means offline play instead of a broken load;
  the multiplayer socket reconnects with backoff (2 s up to 60 s).
- **Server:** planet-scoped presence, write limits, heartbeat, graceful shutdown.
- **Site:** title, description, favicon, cache headers that let updates show up immediately.
