# Nexus codex

Source of [info.grudge-studio.com/nexus](https://info.grudge-studio.com/nexus) and its data at `info.grudge-studio.com/api/v1/nexus`.

| File | What it is |
|---|---|
| `page.html` | The page. `/*@data X*/` and the other `/*@…*/` marks are filled in by the build |
| `data.json` | The codex data as it was before January 2027 |
| `professions.cjs` | Thief, Invoker, Formweaver, Starweaver, Shifter, Mystic, the Smuggler rework, what each elite needs, ability sheets, magica recipes |
| `skill-math.cjs` | What a skill point does, on the original game's rules (hit = 66 + (accuracy - defense) / 2; speed and toughness are straight percentages; 77 and 63 skill points). Every rate, formula and worked example on the page comes from here |
| `starters.cjs` | The 60-second comparison of the combat starters |
| `lab.js` | The Skill math section: calculator, formula cards, modifier table |
| `worker.js` | The Cloudflare Worker `grudge-nexus` |

```bash
npx vitest run nexus        # checks the data, the math and the page
node nexus/build.mjs        # writes nexus/dist/nexus-codex.html and nexus-data.json
npx wrangler r2 object put grudge-nexus/nexus-codex.html --file nexus/dist/nexus-codex.html --content-type text/html --remote
npx wrangler r2 object put grudge-nexus/nexus-data.json --file nexus/dist/nexus-data.json --content-type application/json --remote
```

Upload both files together: the page carries its own copy of the data. Visitors see a change within 5 minutes.

## In the game

The playable game still uses its own short profession table (`swgprof` in `index.html`) and the simple `skillMods()` in
`public/legacy/game.js`. The three new professions and these formulas are not wired into it yet. `skill-math.cjs` is written
to replace the thin `skillMods()` effects; weapon damage, armor and crit still come from `src/combat/math.ts`.
The game's own table (`swgskills`) already has the original skill-point costs and unlocks; `swgprof` has the easier ones.
