# Buildings, prefabs and colliders: the rules

Nothing that comes into the game is trusted as it arrives. Every model, kit and building is checked by a script that
fails loudly, and the game itself refuses to use a baked result that no longer matches its geometry.

Run before every commit that touches buildings, kits or physics:

```
npm run check            # typecheck + tests (20,800 generated buildings validated)
npm run build
npm run prefabs:verify   # every kit prototype still matches its bake (needs dist/ served on :8796)
```

## 1. Generated buildings (`src/buildings/`)

Town service buildings and houses are generated, not taken from a kit, so they can be walked into.

| File | Does |
| --- | --- |
| `generate.ts` | Seeded layout per building kind and planet style: walls with door gaps, back rooms, floor, ceiling, counters, beds, racks, pews, and slots for vendors, terminals, beds, altars, racks and tables. Pure data, no three.js. |
| `validate.ts` | Builds a walk grid from the solid boxes (grown by the player capsule radius, 0.38 m), floods it from the street in front of the main door, and fails if any door, room or slot cannot be reached. |
| `runtime.ts` | Picks which world placements become generated buildings, levels their floors, adds stairs on slopes, draws them merged per town and material, hands vendors to the NPC system and terminals to the mission system, and keeps the camera inside walls. |
| `__tests__/buildings.test.ts` | Every kind × every planet style × 25 seeds × 8 footprints, plus tests that sabotage a building to prove the validator catches it. |

Rules the validator enforces (change them only in `generate.ts`, where they are named constants):

- doors at least 1.2 m wide and 2.3 m tall, with nothing solid in the opening;
- every room and every interior door reachable on foot from the street;
- every vendor reachable within 3.6 m of a walkable spot (the interact radius is 4.5 m), every terminal within 1.8 m;
- every box finite and inside the footprint; at most 140 colliders per building.

At runtime, a building that fails validation is never placed: the kit model stays there, and the console lists why
(`[buildings] <planet>: N generated, M left to the kit`). Inside a footprint, `groundH` answers the building's floor, so
NPCs, the camera and the player all agree on where the floor is.

**Colliders are the drawn boxes.** `src/physics/world.ts` streams each building's solid boxes in within 520 m of the
player and out beyond 760 m. What you see is what you bump into, and doorways stay open.

To add a building kind or a planet style: add it to `PLANS` or `STYLES` in `generate.ts`, give it a branch in the
interior `switch`, and run `npm test`. The tests pick up new kinds and styles automatically.

## 2. Kit prefabs (`tools/prefab_bake.mjs`)

Kit buildings and props (castles, fortresses, the medieval town, the colony and space kits) used to get one bounding
box per part, so every kit building was a solid block. The bake replaces that with colliders made from the real
triangles:

1. It runs the built game in headless Chromium and reads every prototype from `kitProtoCache`, so it sees exactly the
   geometry, part transforms and units the game uses.
2. Each prototype gets a **UUID** (RFC 4122 v5 of `grudge-galaxies/prefab/<kit key>`, stable across rebakes), a
   **content hash** (`protoHash` in `game.js`, the same function the game checks against), measured bounds, its
   triangle count, and **collider boxes**: triangles sampled into a voxel shell, merged greedily into boxes (at most 96).
3. It reports whether each prototype is open (outside air reaches inside, so you could enter it) or a sealed shell.

Output: `public/prefabs/kit-colliders.json` (used by the game) and `docs/PREFAB_REPORT.md` (for people).

At runtime, physics uses a prototype's baked boxes only if the bake's hash equals the hash of the geometry the game
just loaded. A changed or unbaked prototype falls back to bounding boxes and is listed in `GG_PREFABS.stats` (`stale`
or `fallback`) with a console warning. Nothing silently uses a wrong bake.

`npm run prefabs:verify` fails if any prototype is new, changed, missing a bake, or baked but gone.

## 3. Asset intake

Run every downloaded model through the intake tool before it enters the game:

```
node tools/asset_intake.mjs in.glb --out out.glb [--height 1.7] [--max-tex 1024] [--store] [--pack name --global GRUDGE_ANIMAL]
```

It reads the licence from the file, measures the model (mesh bounds, and for rigs the skeleton in its idle pose), bakes it
to metres on a new root with its feet on y = 0, cleans it (dedup, weld, resample, prune), resizes textures and re-encodes
them as WebP, compresses geometry and animation with meshopt, and writes a report (`<out>.intake.json`). The game's
GLTFLoader decodes meshopt everywhere. Example: the store bear went from 2.5 MB at 255 units tall (centimetres) to 0.6 MB at
1.7 m.

Why: the purchased ANIMALS FULL PACK rigs are in centimetres with no scale node, and the old runtime measurement of their
skinned mesh returned near zero, so the bear spawned about 100x too big. The runtime now measures the skeleton in its idle
pose (unit-agnostic) as a safety net, but assets should arrive in metres.

The checks behind it:

1. **Licence from the file itself** (`asset.extras.license` in the glTF) and from its source page. The game's own
   packs often have this metadata stripped, so record the source in the pack's header comment.
2. **CC0 / CC BY**: ship with a credit in the game's Credits panel. **CC BY-ND**: ship unmodified only (no
   decimation, recolouring or splitting); baked colliders are separate data and are fine. **Sketchfab Standard**,
   Asset Store and other paid licences: never in the public repo; they go in `public/kits/store/` (git-ignored) and
   are shipped only in builds.
3. **Units are measured**, not assumed: Sketchfab exports from FBX are often in centimetres (100× too big). Measure the
   world-space bounds with every node transform applied and compare them with what the thing should be.
4. **Budget**: under 50k triangles for a prop or building, 20k for an NPC, textures at most 1024² (2048² for heroes);
   larger sources are decimated and compressed (meshopt + KTX2) before they are packed.
5. **Bake and verify**: add it to a kit, `npm run build`, `npm run prefabs:bake`, commit the JSON, and
   `npm run prefabs:verify` passes.

### Intake, 2026-11-27

| Model | Licence (from file) | Measured | Verdict | Use |
| --- | --- | --- | --- | --- |
| Free Pack – Sci Fi Weapon (PolyOne Studio) | CC BY 4.0 | 7.2k tris; centimetres (row of 6 weapons 2.39 m) | Ship, credit | Armoury rack and counter displays; loot chest |
| Noob Experiment Laser (average c-pen enjoyer) | CC BY 4.0 | 10.7k tris; centimetres (1.82 m long) | Ship, credit | Turret or heavy weapon on armoury displays |
| Theia Prime B (ADITYA 3D) | CC BY 4.0 | 9.3k tris; 4.26 × 2.0 m; 1 animation (arms) | Ship, credit | Animated terminal or machine console |
| Flesh Eating Alien Plant (XanderPriest281) | CC BY 4.0 | 9.8k tris, skinned; 4.9 m; Attack, Idle, Panic, Move | Ship, credit | Omen creature for Rhosmire and Vashtar |
| Hollow Bloom – Alien Plant (Varvara) | CC BY 4.0 | 10.5k tris; centimetres (2.1 m) | Ship, credit | Temple and hospital decor; alien flora |
| Flesh Blob (ChopperManiac) | CC BY 4.0 | 21.7k tris; 6.4 m; morph animation; 17 MB of textures | Ship after texture compression | Omen growths at struggle sites |
| Post-Apocalyptic Tricycle (Jungle Jim) | CC BY 4.0 | 53k tris; 2.2 × 3.3 m; 37 textures, 35 MB | Ship after decimation and texture atlas | Vehicle vendor stock |
| BCRUZ (yasosay) | CC BY 4.0 | 3.08M tris, 196 MB, 1.95 × 2.18 km industrial complex | Not at runtime as is; needs heavy decimation | Reference or source for the Eldi Foundry interior |
| bcruz_1.glb | — | byte-identical to bcruz.glb | Duplicate | — |
| Robot (harrikisan5577) | **Sketchfab Standard** | 32k tris, skinned, walk/run/idle | **Store only** (`public/kits/store/`), never committed | Machine-faction NPC |

### Kit licence audit, 2026-11-27

Read from the glTF metadata inside every pack in `public/kits/`:

- `town.js` (Medieval town by katydid) is **Sketchfab Standard** and is committed to the public repo. It should move
  to `public/kits/store/` and leave the repo; removing it from git history is a separate decision for the owner.
- `fortress.js`, `props.js` and `pond.js` are **CC BY-ND 4.0**: ship them unmodified.
- `castle.js`, `ancient.js` and `rocks.js` are CC BY 4.0: credit them.
- 94 model blobs in 12 packs carry no licence metadata: animals, colony, guns, guns2, mars, nature, nodes, qtrees, spacekit, trees, vehicles and whale.
  `vehicles.js` says Quaternius and Majadroid CC0 in its header; the rest need their source written into their header.

## 4. Replaced and retained, 2026-11-27

Assets that are not ours to publish left the public repo. What was worth keeping from them was extracted first by
`node tools/retain_assets.mjs`; owned (CC0) assets or generated content stand in where the public build needs them.

| Asset | Licence (from the file and the game's own text) | Moved to | Retained (public, `data/reference/`) | Owned replacement in a public build |
| --- | --- | --- | --- | --- |
| Six playable races (`toon.js`) | Toon RTS Units, Polygon Blacksmith (Unity Asset Store) | `public/kits/store/toon.js` | Bip001 skeletons (18–20 bones each, rest pose, bone lengths), heights, hand/shield/quiver attachment points, 42–50 variant names per race (weapons, shields, bodies), materials, atlas sizes | The game's existing stand-in model until owned characters on the same rig are made |
| Mounts: horse, wolf, war ram, bone steed | Toon RTS Units | `public/kits/store/units.js` | 39–40 bone rigs, seat heights, attachment points | Quaternius Ultimate Animated Animals (CC0), animated: horse, wolf (scaled to a dire wolf), bull (the war ram is now the Dwarven War Bull), white horse tinted pale (bone steed) |
| Catapults (human, orc), bolt thrower | Toon RTS Units | `public/kits/store/units.js` | 11–14 bone rigs, the bolt thrower's firing clip timing | None yet: siege placements show nothing in a public build |
| Medieval town (`town.js`) | Sketchfab Standard, katydid | `public/kits/store/town.js` | Overall footprint and material layout (the source is merged by material, so no per-building layout exists) | Not needed in play today: Haven Port's realm is not one of the built worlds, so the pack was loaded but never placed. If realm capitals are switched on, a build without the pack lays Haven Port out from generated buildings (8 services round the plaza, 34 houses in two rings) |
| "xwing" in `kit.js` | Actually the Khronos DamagedHelmet sample under a Star Wars name | Removed (it was not used) | — | — |
| Robot (upload) | Sketchfab Standard, harrikisan5577 | Not added to the game | 309-bone rig, 8 clips (walk 1.0 s, run 0.6 s, idle 1.17 s, all in place) | — |

### Toon RTS cavalry riding (store builds), 2026-11-28

The purchased originals in the Unity project (`F:\Documents\Toon_RTS`) carry the cavalry clips our packed copies lacked.
`node tools/pack_ride_clips.cjs <Toon_RTS folder>` converts them in headless Chromium with three's FBXLoader (no
converter binaries) into `public/kits/store/toon_ride.js` (git-ignored): idle, run and death for the horse (also the bone
steed), the orc wolf and the dwarf ram, plus the elf cavalry charge, combat stance, spear attack and mage cast for fighting
from the saddle. `src/mount/toonRide.ts` uses them when the store is present:

- the mount plays its own clip; the clip's centimetres and the GLB's inch-scaled Bip001 are measured from the rig, not assumed;
- the rig carries its own rider skeleton (Bip002 on Bone_Mount); the player's limbs are aimed along it bone by bone and the
  pelvis is put on its pelvis, so the rider sits exactly as Polygon Blacksmith animated it (verified: 0 cm, 0 degrees);
- the packed horse and wolf had been painted with the units atlas; their own textures (WK_Horse_A, ORC_Wolf_texture_A) now sit
  in `public/kits/store/tex/`.

Without the store, the CC0 animals and the IK rig in `src/mount/rig.ts` stand in as before. Not usable from the Unity
project: the six `Players/models/*.glb` race models are 660k-triangle generated meshes with 24 bones and only walk/run.

The mesh-free skeleton and animation files (`*.rig.glb`) are in `private/retained/`, which is git-ignored and not
shipped. Use them only to test retargeting onto owned models.

`public/kits/store/` stays in local builds (and the published playtest), so the game you play still has the Toon RTS
characters and the R2 town. The GitHub Pages build, made from the public repo, runs on the owned replacements above.
Removing these files from earlier commits in git history is a separate step that only the owner should decide.
