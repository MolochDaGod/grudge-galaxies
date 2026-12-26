# Engine and navigation review (26 Dec)

What the engine does today, how it compares with current practice for a large browser world, what changed in this pass,
and the order to modernise the rest.

## 1. What runs today

| Layer | Today | Verdict |
| --- | --- | --- |
| Runtime | `public/legacy/game.js` (5,500 lines, classic script) with typed modules in `src/` attached through `GG_BRIDGE` wraps | Works, but every system shares global state; new systems should keep landing in `src/` behind the bridge |
| Simulation | Deterministic 60 Hz fixed tick (`src/core/tick.ts`), Rapier physics (`src/physics/world.ts`) streamed around the player | Modern; keep |
| Terrain | One `PlaneGeometry` for the whole 16 km planet: 288² cells on Low (**57 m per cell**), 384² on High (43 m). Building pads pull the grid to flat bases; all height queries read the mesh | The weakest layer: hills are faceted, small features (ditches, kerbs, riverbanks) cannot exist, and detail cannot rise near the player |
| Streaming terrain | `src/terrain/` (super-terrain: sections, LOD, workers, frame-budget scheduler; 26k lines, MIT) is vendored and compiles, **but nothing uses it** | The right engine for this is already in the repo |
| NPC movement | Straight-line steps; Yuka arrive + separation near the player (`src/ai/steer.ts`); Core3 FSM brains for hostiles | Good behaviour layer; it was missing a navigation layer underneath |
| Town paths (before) | `cityNav`: renders the town top-down to a GPU target, reads pixels back (a synchronous GPU stall), 320² grid, A* on the main thread (up to 60k iterations per request) | Blocking, towns only, and generated building interiors counted as walls (roofs seen from above) |
| Wild paths (before) | none: creatures walked through walls, buildings and trees | |
| Player routes | Road graph + Dijkstra, auto-travel | Fine for long trips |

## 2. What changed in this pass: Recast/Detour navmesh (`src/nav/`)

Industry standard (Unity, Unreal and Godot all build on Recast/Detour), MIT, via `recast-navigation` 0.44 (WASM).

- **One tiled Detour navmesh per planet** on a fixed 32 m grid anchored at the planet corner (`tilegen.ts`). Tile ids
  never change, so tiles can be built, cached and re-added in any order.
- **Agent**: 1.8 m tall, 0.4 m radius, climbs 0.45 m (stairs are 0.25 m), slopes up to 46°. Cell 0.2 m, so a
  1.2 m door keeps a walkable lane.
- **Input is the physics' own solids** (`runtime.ts` collect): terrain sampled every 2 m from `groundH` (generated
  building floors included), kit instances through the same `instanceBoxes` the physics uses (baked boxes when the bake
  matches), generated building boxes (doorways open, so interiors are walkable), tree trunks. Deep water is left out.
  What blocks the player blocks NPCs.
- **Built off the main thread** in a Web Worker (`worker.ts`, about 36 ms per tile); main-thread cost is gathering the
  tile's geometry (about 8 ms).
- **Streamed** within 176 m of the player (NPC steering works within 140 m), dropped beyond 280 m, rebuilt from
  scratch when the kit set changes (kits finish loading a few seconds after landing).
- **Cached in IndexedDB** under a hash of each tile's input geometry: a reload restored 17 of 20 tiles from cache (first
  20 tiles in 9 s instead of 37 s under software rendering). A World DB edit or a new kit bake changes the hash and
  rebuilds only the tiles it touches.
- **Used by**
  - townsfolk routes: the legacy `navPath` answers from the navmesh whenever it covers both ends, falling back to the
    town grid otherwise;
  - steered creatures: when the straight line to their target is blocked (Detour raycast, checked every 250 ms),
    they follow a Detour path round it; every steered step is clamped to the surface (`moveAlongSurface`), so
    separation pushes and chases stop at walls.
- **Debug**: `?navdebug` draws the navmesh over the ground; `?nonav` switches it off; `GG_NAV.stats` in the console.
- **Tests**: `src/nav/__tests__/nav.test.ts` builds real generated buildings and checks every room is reachable from
  the street through the front door, never through a wall, and that paths bend round buildings. `verify_play` checks
  streaming, door paths, wall clamping and routing round in the real game.

## 3. Roadmap, in order

1. **Terrain on super-terrain sections** (biggest visual and gameplay gain). Replace the single 57 m plane with
   `src/terrain` sections: around 1 m detail near the player, LOD rings out to the horizon, compiled in workers, with
   building pads and town plateaus as terrain modifiers. The physics heightfield and the navmesh terrain samples then
   read the same sections, so feet, NPCs and paths agree at metre scale. This also fixes the "height map corrections"
   item.
2. **Retire the GPU town grid.** Once the navmesh covers towns reliably, `settleCity` can snap NPCs with
   `findClosestPoint` and `cityNav`'s render-and-readback goes away (no more frame stalls entering towns).
3. **DetourCrowd for dense scenes** (markets, raids): local avoidance on the navmesh, with Yuka kept for herds and
   flocking styles. Crowd agents also replace the per-step clamp.
4. **Off-mesh links** for ladders, jump-downs, mount and vehicle entry points and travel pads; area flags for roads
   (cheaper) and shallow water (dearer), so routes prefer streets.
5. **Server-side navigation for multiplayer authority**: the same tiles (same bytes, same hashes) loaded in the Node
   server, so the server can validate NPC paths and raids without trusting clients.
6. **Assets**: KTX2 textures and meshopt geometry for every kit through `tools/glb_shrink.mjs`, one metre-scale
   standard checked at intake (fixes the 100× creatures), LOD and impostors for props as already done for trees.
7. **Move systems out of `game.js`** as they are touched: combat, inventory and crafting next, each behind the bridge
   with tests, so the World DB catalogs (factions, weapons, recipes, resources) feed typed systems.

## 4. Spawn safety (26 Dec)

**What happened:** arriving at Dathomir's Trade Outpost starport put the player inside 21 overlapping solids. Two causes,
both game-wide:

1. **Blind offsets.** Every way into the world drops the player at a fixed offset from a point: starports and
   shuttleports (+10 m east, +6 m north), city starts (+8, +8), shuttles (+6, +6), house respawn (+9), a saved
   position. Nothing checked what stands there. On Tatooine, 7 of 13 arrival points were inside 1 to 7 solids.
2. **Oversized kits.** Kit models with a fixed size were drawn without regard to the SWG footprint they replace.
   `item_container_inorganic_minerals` matched the mine rule ("minerals" contains "mine") and drew a 2 m crate as a
   7.7 x 8.4 m mine; Tatooine alone had 72 props drawn far past their footprints (7 m dishes on 3 m antennas, 9 m
   rocks on 5 m wrecks).

**Fixes:**

- The mine rule only matches a real `mine`/`mining`/`drill`/`ore_` token.
- Footprint guard in `fitMatrix`: a fixed-size kit standing in for an SWG prop is held to 1.6x the prop's footprint
  + 2 m (2.5x for height-fitted kits). The count and examples are in `KIT_FIT`.
- **Physics spawn guard** (`src/physics/world.ts`): `overlaps(x, z)` tests a standing capsule against every solid;
  `enclosed(x, z)` rejects spots shut in by a roof and walls (sealed kit shells); `safeSpot(x, z)` searches outward in
  1.5 m rings for open ground (no overlap, not shut in, not deep water). A watchdog checks every 0.2 s in real time:
  overlapping for 0.6 s moves the player to the nearest safe spot, and an arrival is checked on the next frame. This
  covers login, travel, cloning, house respawn, carts, and kits that finish loading around the player.
- `/unstuck` in chat moves the player to open ground on demand. `GG_PHYSICS.unstuck` keeps the count and the last move.

**Checked:** your Dathomir spot (moved 1.5 m, 0 overlaps); all 13 Tatooine arrival points end with 0 overlaps;
`verify_play` spawn-safety check.
