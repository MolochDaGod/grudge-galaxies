#!/usr/bin/env node
// Grudge World DB tool: check, inspect, edit and publish the world database in data/world/.
//
//   npm run world -- check                         validate every planet and catalog (exit 1 on errors)
//   npm run world -- stats                         one line per planet
//   npm run world -- list <planet> [towns|camps|landmarks|structures]
//   npm run world -- show <planet> <id>
//   npm run world -- add-camp <planet> <archetype> [--at x,z] [--name "Name"] [--seed n]
//   npm run world -- add-structure <planet> (--kind cantina | --t <template>) --at x,z [--yaw deg] [--w m] [--d m] [--town id] [--note text]
//   npm run world -- add-town <planet> --name "Name" --at x,z [--r m] [--faction f] [--services cantina,market]
//   npm run world -- add-landmark <planet> --name "Name" --at x,z [--r m] [--cat site] [--lore text]
//   npm run world -- move <planet> <id> --at x,z     (a camp's props and garrison move with it)
//   npm run world -- set <planet> <id> key=value ...  (name, r, sub, faction, disabled, tier, note, yaw, w, d)
//   npm run world -- remove <planet> <id>            (SWG camps and towns are switched off, not deleted)
//   npm run world -- build                         validate + compile data/world/build/bundle.json (the client inlines it)
//   npm run world -- publish --server <url>        upload the built bundle as a live revision (needs WORLD_ADMIN_KEY in the env)
//   npm run world -- pull --server <url>           write the server's latest revision back into data/world/
//   npm run world -- revisions --server <url>      list published revisions (* = live)
//   npm run world -- rollback <seq> --server <url> make an older revision live again (needs WORLD_ADMIN_KEY)
//   npm run world -- relayout <planet> <camp id>   re-roll a camp's garrison and props from its archetype
//
// Terrain layer (seed, roads, tunnels, tree rules):
//   npm run world -- set-seed <planet> <n>                        everything on the planet scatters from this seed
//   npm run world -- add-road <planet> --pts x,z;x,z;... [--kind road|street] [--w m] [--id id]
//   npm run world -- add-tunnel <planet> --a x,z --b x,z [--w m] [--depth m] [--id id] [--note text]
//   npm run world -- set-trees <planet> [--density 1.2] [--minGap 6] [--clear-town 40] [--clear-camp 40]
//   npm run world -- import-terrain <planet> <file.json>         a snapshot from copy(GG_WORLDDB.exportTerrain()) in the game
//   npm run world -- remove-terrain <planet> <road or tunnel id>
//
// Every edit is validated before it is written: a change that breaks the planet is refused and nothing is saved.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCatalog, validatePlanet, makeBundle, slug, SCHEMA_VERSION, BUILDING_KINDS } from '../src/world/schema.ts';
import { newCamp, newStructure, uniqueId, layoutCamp, strHash } from '../src/world/layout.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'world');
const PL = path.join(ROOT, 'planets'), CAT = path.join(ROOT, 'catalog'), BUILD = path.join(ROOT, 'build');
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const write = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 1) + '\n'); };

function loadCatalog() {
  return { camps: read(path.join(CAT, 'camps.json')), buildings: read(path.join(CAT, 'buildings.json')), loops: read(path.join(CAT, 'loops.json')) };
}
function planetIds() { return fs.readdirSync(PL).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort(); }
function loadPlanet(id) {
  const f = path.join(PL, id + '.json');
  if (!fs.existsSync(f)) die(`no planet ${id} (have ${planetIds().join(', ')})`);
  return read(f);
}
function loadKnown() {
  const f = path.join(ROOT, 'known.json');
  if (!fs.existsSync(f)) return undefined;
  const k = read(f), c = loadCatalog();
  const templates = new Set(k.templates), mobiles = new Set(k.mobiles);
  // the catalog's own camp props and mobiles are what the game deploys, so they resolve too
  for (const a of Object.values(c.camps)) {
    for (const [t] of a.build) templates.add(t);
    for (const l of Object.values(a.mobs)) for (const m of l) mobiles.add(m.startsWith('object/') ? m : `object/mobile/shared_${m}.iff`);
  }
  return { templates, mobiles, nativeDark: new Set(k.nativeDark || []) };
}
function die(msg) { console.error('world: ' + msg); process.exit(1); }
function args(list) {
  const o = { _: [] };
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a.startsWith('--')) { const k = a.slice(2); const v = list[i + 1] && !list[i + 1].startsWith('--') ? list[++i] : true; o[k] = v; }
    else o._.push(a);
  }
  return o;
}
const xz = (s) => { if (!s || s === true) return null; const [x, z] = String(s).split(',').map(Number); if (!Number.isFinite(x) || !Number.isFinite(z)) die(`--at needs x,z (got ${s})`); return { x, z }; };
const num = (v, name) => { if (v === undefined) return undefined; const n = Number(v); if (!Number.isFinite(n)) die(`--${name} must be a number`); return n; };

function report(issues, quiet = false) {
  const err = issues.filter((i) => i.level === 'error'), warn = issues.filter((i) => i.level === 'warn');
  if (!quiet || err.length) for (const i of err) console.log(`  ERROR ${i.where}: ${i.msg}`);
  if (!quiet) {
    const shown = warn.slice(0, 40);
    for (const i of shown) console.log(`  warn  ${i.where}: ${i.msg}`);
    if (warn.length > shown.length) console.log(`  ... ${warn.length - shown.length} more warnings`);
  }
  return err.length;
}

/** validate then save; refuses to write a broken planet */
function save(p, cat, what) {
  const errs = validatePlanet(p, cat, loadKnown()).filter((i) => i.level === 'error');
  if (errs.length) { report(errs); die(`not saved: ${what} would leave ${p.id} with ${errs.length} error(s)`); }
  write(path.join(PL, p.id + '.json'), p);
  console.log(`saved ${p.id}: ${what}`);
}
function findAny(p, id) {
  for (const k of ['towns', 'camps', 'landmarks', 'structures']) { const i = p[k].findIndex((s) => s.id === id || s.name === id); if (i >= 0) return { k, i, s: p[k][i] }; }
  die(`no ${id} on ${p.id}`);
}

const [cmd, ...rest] = process.argv.slice(2);
const A = args(rest);
const cat = () => loadCatalog();

switch (cmd) {
  case 'check': {
    const c = cat(), known = loadKnown();
    let errors = report(validateCatalog(c));
    for (const id of planetIds()) {
      const p = loadPlanet(id), iss = validatePlanet(p, c, known);
      // game-loop quota: each planet should carry the camp mix the loops ask for
      for (const [k, want] of Object.entries(c.loops.camps.want)) {
        const have = p.camps.filter((x) => !x.disabled && x.archetype === k && (x.garrison.length || x.src === 'core3')).length;
        if (k === 'dark' && !have && want <= 1 && known?.nativeDark?.has(id)) continue; // the game counts native dark NPCs as this camp (registry.ts)
        if (have < want) iss.push({ level: 'warn', where: `${id}.camps`, msg: `${have} ${k} camp(s), loops ask for ${want}` });
      }
      const e = iss.filter((i) => i.level === 'error').length, w = iss.length - e;
      console.log(`${id.padEnd(10)} ${e ? 'FAIL' : 'ok  '} ${e} error(s), ${w} warning(s)`);
      errors += report(iss, !A.verbose && !e);
    }
    if (errors) die(`${errors} error(s)`);
    console.log('world DB ok');
    break;
  }
  case 'stats': {
    const c = cat();
    console.log('planet     towns camps(garrisoned) landmarks structures  mobiles props');
    for (const id of planetIds()) {
      const p = loadPlanet(id), live = p.camps.filter((x) => !x.disabled);
      console.log(`${id.padEnd(10)} ${String(p.towns.length).padStart(5)} ${String(live.length).padStart(5)}(${live.filter((x) => x.garrison.length).length})${' '.repeat(6)} ${String(p.landmarks.length).padStart(9)} ${String(p.structures.length).padStart(10)} ${String(live.reduce((a, x) => a + x.garrison.length, 0)).padStart(8)} ${String(live.reduce((a, x) => a + x.props.length, 0)).padStart(5)}`);
    }
    console.log('archetypes:', Object.keys(c.camps).join(', '), '| building kinds:', Object.keys(c.buildings).join(', '));
    break;
  }
  case 'list': {
    const p = loadPlanet(A._[0]), kinds = A._[1] ? [A._[1]] : ['towns', 'camps', 'landmarks', 'structures'];
    for (const k of kinds) {
      if (!p[k]) die(`no section ${k}`);
      console.log(`${k} (${p[k].length})`);
      for (const s of p[k]) console.log(`  ${s.id.padEnd(40)} ${(s.name || s.kind || s.t || '').slice(0, 34).padEnd(34)} ${(s.archetype || s.cat || s.town || '').toString().padEnd(14)} ${Math.round(s.x)},${Math.round(s.z)}${s.r ? ' r' + Math.round(s.r) : ''}${s.disabled ? ' (off)' : ''}${s.src ? ' ' + s.src : ''}`);
    }
    break;
  }
  case 'show': { const p = loadPlanet(A._[0]); console.log(JSON.stringify(findAny(p, A._[1]).s, null, 1)); break; }
  case 'set-seed': {
    const c = cat(), p = loadPlanet(A._[0]), n = num(A._[1], 'seed');
    if (n === undefined) die('set-seed <planet> <n>');
    p.terrain = { ...(p.terrain || {}), seed: n >>> 0 };
    save(p, c, `terrain seed ${p.terrain.seed}`);
    break;
  }
  case 'add-road': {
    const c = cat(), p = loadPlanet(A._[0]);
    if (typeof A.pts !== 'string') die('add-road <planet> --pts x,z;x,z;...');
    const pts = A.pts.split(';').map((q) => xz(q));
    p.terrain = p.terrain || {}; p.terrain.roads = p.terrain.roads || [];
    const id = typeof A.id === 'string' ? A.id : `road-${p.terrain.roads.length + 1}`;
    p.terrain.roads.push({ id, kind: A.kind === 'street' ? 'street' : 'road', w: num(A.w, 'w') ?? 5.5, pts });
    save(p, c, `added ${A.kind === 'street' ? 'street' : 'road'} ${id} (${pts.length} points)`);
    break;
  }
  case 'add-tunnel': {
    const c = cat(), p = loadPlanet(A._[0]), a = xz(A.a), b = xz(A.b);
    if (!a || !b) die('add-tunnel <planet> --a x,z --b x,z');
    p.terrain = p.terrain || {}; p.terrain.tunnels = p.terrain.tunnels || [];
    const id = typeof A.id === 'string' ? A.id : `tunnel-${p.terrain.tunnels.length + 1}`;
    p.terrain.tunnels.push({ id, a, b, ...(A.w ? { w: num(A.w, 'w') } : {}), ...(A.depth ? { depth: num(A.depth, 'depth') } : {}), ...(typeof A.note === 'string' ? { note: A.note } : {}) });
    save(p, c, `added tunnel ${id} (${Math.round(Math.hypot(b.x - a.x, b.z - a.z))} m)`);
    break;
  }
  case 'set-trees': {
    const c = cat(), p = loadPlanet(A._[0]);
    p.terrain = p.terrain || {};
    const t = { ...(p.terrain.trees || {}) };
    if (A.density !== undefined) t.density = num(A.density, 'density');
    if (A.minGap !== undefined) t.minGap = num(A.minGap, 'minGap');
    if (A['clear-town'] !== undefined || A['clear-camp'] !== undefined) t.clear = { ...(t.clear || {}), ...(A['clear-town'] !== undefined ? { town: num(A['clear-town'], 'clear-town') } : {}), ...(A['clear-camp'] !== undefined ? { camp: num(A['clear-camp'], 'clear-camp') } : {}) };
    p.terrain.trees = t;
    save(p, c, `tree rules ${JSON.stringify(t)}`);
    break;
  }
  case 'import-terrain': {
    const c = cat(), p = loadPlanet(A._[0]);
    if (!A._[1]) die('import-terrain <planet> <file.json>');
    const T = read(A._[1]);
    p.terrain = { ...(p.terrain || {}), ...(T.seed !== undefined ? { seed: T.seed >>> 0 } : {}), ...(T.roads ? { roads: T.roads } : {}), ...(T.tunnels ? { tunnels: T.tunnels } : {}), ...(T.trees ? { trees: T.trees } : {}) };
    save(p, c, `imported terrain: ${p.terrain.roads?.length || 0} roads, ${p.terrain.tunnels?.length || 0} tunnels`);
    break;
  }
  case 'remove-terrain': {
    const c = cat(), p = loadPlanet(A._[0]), id = A._[1], T = p.terrain || {};
    const before = (T.roads?.length || 0) + (T.tunnels?.length || 0);
    if (T.roads) T.roads = T.roads.filter((r) => r.id !== id);
    if (T.tunnels) T.tunnels = T.tunnels.filter((t) => t.id !== id);
    if ((T.roads?.length || 0) + (T.tunnels?.length || 0) === before) die(`no road or tunnel ${id} on ${p.id}`);
    save(p, c, `removed ${id}`);
    break;
  }
  case 'add-camp': {
    const [pid, arch] = A._, c = cat(), p = loadPlanet(pid);
    if (!arch) die('add-camp <planet> <archetype>');
    const camp = newCamp(p, c, arch, xz(A.at), typeof A.name === 'string' ? A.name : undefined, num(A.seed, 'seed'));
    p.camps.push(camp);
    save(p, c, `added ${camp.archetype} camp "${camp.name}" (${camp.id}) at ${camp.x},${camp.z} with ${camp.garrison.length} mobiles and ${camp.props.length} props`);
    break;
  }
  case 'add-structure': {
    const c = cat(), p = loadPlanet(A._[0]), at = xz(A.at);
    if (!at) die('--at x,z is required');
    if (!A.kind && !A.t) die(`--kind (${BUILDING_KINDS.join('|')}) or --t <template> is required`);
    const s = newStructure(p, c, { kind: A.kind, t: A.t, x: at.x, z: at.z, yaw: num(A.yaw, 'yaw'), w: num(A.w, 'w'), d: num(A.d, 'd'), town: A.town, note: A.note });
    p.structures.push(s);
    save(p, c, `added ${s.kind || s.t} ${s.id}${s.town ? ' in ' + s.town : ''}`);
    break;
  }
  case 'add-town': {
    const c = cat(), p = loadPlanet(A._[0]), at = xz(A.at);
    if (!at || typeof A.name !== 'string') die('add-town <planet> --name "Name" --at x,z');
    const t = { id: uniqueId(p, A.name), name: A.name, x: at.x, z: at.z, r: num(A.r, 'r') ?? 220, ...(A.faction ? { faction: A.faction } : {}), ...(A.services ? { services: String(A.services).split(',') } : {}), src: 'db' };
    p.towns.push(t);
    save(p, c, `added town ${t.name} (${t.id})`);
    break;
  }
  case 'add-landmark': {
    const c = cat(), p = loadPlanet(A._[0]), at = xz(A.at);
    if (!at || typeof A.name !== 'string') die('add-landmark <planet> --name "Name" --at x,z');
    const l = { id: uniqueId(p, A.name), name: A.name, cat: A.cat || 'site', x: at.x, z: at.z, r: num(A.r, 'r') ?? 60, ...(A.lore ? { lore: A.lore } : {}), src: 'db' };
    p.landmarks.push(l);
    save(p, c, `added landmark ${l.name} (${l.id})`);
    break;
  }
  case 'move': {
    const c = cat(), p = loadPlanet(A._[0]), at = xz(A.at), f = findAny(p, A._[1]);
    if (!at) die('--at x,z is required');
    const s = f.s, dx = at.x - s.x, dz = at.z - s.z;
    if (s.ref && (f.k === 'towns' || f.k === 'landmarks')) console.log('note: an SWG site moves on the map and in the colony sim; its SWG buildings stay where they are');
    s.x = at.x; s.z = at.z;
    if (f.k === 'camps') for (const q of [...s.props, ...s.garrison]) { q.x = Math.round((q.x + dx) * 100) / 100; q.z = Math.round((q.z + dz) * 100) / 100; }
    save(p, c, `moved ${s.id} to ${at.x},${at.z}`);
    break;
  }
  case 'set': {
    const c = cat(), p = loadPlanet(A._[0]), f = findAny(p, A._[1]), s = f.s;
    const allowed = { name: 's', r: 'n', sub: 's', faction: 's', disabled: 'b', tier: 'n', note: 's', yaw: 'n', w: 'n', d: 'n', cat: 's', lore: 's' };
    const kv = A._.slice(2);
    if (!kv.length) die('set <planet> <id> key=value ...');
    for (const pair of kv) {
      const [k, ...vs] = pair.split('='), v = vs.join('=');
      if (!allowed[k]) die(`cannot set ${k} (allowed: ${Object.keys(allowed).join(', ')})`);
      s[k] = allowed[k] === 'n' ? Number(v) : allowed[k] === 'b' ? v === 'true' || v === '1' : v;
      if (k === 'name' && f.k !== 'structures' && !s.ref && s.src !== 'db') s.ref = s.name;
    }
    save(p, c, `set ${kv.join(' ')} on ${s.id}`);
    break;
  }
  case 'remove': {
    const c = cat(), p = loadPlanet(A._[0]), f = findAny(p, A._[1]);
    if (f.s.src && f.s.src !== 'db' && f.s.src !== 'deployed' && f.k !== 'camps') die(`${f.s.id} is an SWG ${f.k.slice(0, -1)}: it cannot be removed (it is part of the raw layer); rename or resize it with set instead`);
    if (f.s.src && f.s.src !== 'db' && f.s.src !== 'deployed') { f.s.disabled = true; save(p, c, `switched off ${f.s.id} (an SWG camp keeps its raw props; its DB garrison is off)`); }
    else { p[f.k].splice(f.i, 1); save(p, c, `removed ${f.s.id}`); }
    break;
  }
  case 'relayout': {
    // re-roll a DB camp's garrison and props from its archetype (after editing the catalog)
    const c = cat(), p = loadPlanet(A._[0]), f = findAny(p, A._[1]), s = f.s;
    if (f.k !== 'camps') die('relayout works on camps');
    const a = c.camps[s.archetype];
    Object.assign(s, layoutCamp(a, s.archetype, p.id, s.x, s.z, s.r, num(A.seed, 'seed') ?? strHash(s.id)));
    save(p, c, `re-laid out ${s.id}: ${s.garrison.length} mobiles, ${s.props.length} props`);
    break;
  }
  case 'build': {
    const c = cat(), known = loadKnown(), planets = {};
    let errors = report(validateCatalog(c), true);
    for (const id of planetIds()) { const p = loadPlanet(id); errors += report(validatePlanet(p, c, known), true); planets[id] = p; }
    if (errors) die(`build refused: ${errors} error(s) (run \`npm run world -- check\`)`);
    const revF = path.join(ROOT, 'rev.json'), prev = fs.existsSync(revF) ? read(revF) : { seq: 0, rev: '' };
    let b = makeBundle(c, planets, prev.seq || 1, prev.built);
    if (b.rev !== prev.rev) { b = makeBundle(c, planets, (prev.seq || 0) + 1); write(revF, { seq: b.seq, rev: b.rev, built: b.built }); }
    write(path.join(BUILD, 'bundle.json'), b);
    const size = fs.statSync(path.join(BUILD, 'bundle.json')).size;
    console.log(`built world DB rev ${b.seq} (${b.rev}), ${Object.keys(planets).length} planets, ${(size / 1024).toFixed(0)} KB${b.rev !== prev.rev ? ' (new revision)' : ' (unchanged)'}`);
    break;
  }
  case 'publish': {
    const server = String(A.server || process.env.WORLD_SERVER || '').replace(/\/$/, ''), key = process.env.WORLD_ADMIN_KEY;
    if (!server) die('--server <url> (or WORLD_SERVER) is required');
    if (!key) die('set WORLD_ADMIN_KEY in your environment (the same value as on the server); it is never stored in the repo');
    const f = path.join(BUILD, 'bundle.json');
    if (!fs.existsSync(f)) die('run build first');
    const body = fs.readFileSync(f, 'utf8');
    const r = await fetch(server + '/api/world/bundle', { method: 'PUT', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key, 'x-world-note': String(A.note || '') }, body });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) die(`server refused (${r.status}): ${j.error || ''}${j.issues ? '\n' + j.issues.slice(0, 10).map((i) => '  ' + i.where + ': ' + i.msg).join('\n') : ''}`);
    console.log(`published rev ${j.seq} (${j.rev}) to ${server}`);
    break;
  }
  case 'revisions': {
    const server = String(A.server || process.env.WORLD_SERVER || '').replace(/\/$/, '');
    if (!server) die('--server <url> is required');
    const j = await (await fetch(server + '/api/world/revisions')).json();
    for (const r of j.revisions) console.log(`${r.live ? '*' : ' '} rev ${String(r.seq).padStart(4)}  ${r.rev}  ${String(r.created).slice(0, 19)}  ${r.note || ''}`);
    if (!j.publishing) console.log('(publishing is off on this server: WORLD_ADMIN_KEY is not set)');
    break;
  }
  case 'rollback': {
    const server = String(A.server || process.env.WORLD_SERVER || '').replace(/\/$/, ''), key = process.env.WORLD_ADMIN_KEY, seq = num(A._[0], 'seq');
    if (!server || !key || !seq) die('rollback <seq> --server <url> (with WORLD_ADMIN_KEY in the env)');
    const r = await fetch(server + '/api/world/rollback?seq=' + seq, { method: 'POST', headers: { authorization: 'Bearer ' + key } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) die(`server refused (${r.status}): ${j.error || ''}`);
    console.log(`live world is now rev ${j.seq} (${j.rev})`);
    break;
  }
  case 'pull': {
    const server = String(A.server || process.env.WORLD_SERVER || '').replace(/\/$/, '');
    if (!server) die('--server <url> is required');
    const b = await (await fetch(server + '/api/world/bundle')).json();
    if (b.schema !== SCHEMA_VERSION) die('server bundle has schema ' + b.schema);
    // nothing is written unless the whole revision is valid and every planet id is a plain key matching its entry
    for (const [k, p] of Object.entries(b.planets || {})) if (!/^[a-z0-9_]{2,32}$/.test(k) || !p || p.id !== k) die(`refused: bad planet id ${JSON.stringify(k)}`);
    const known = loadKnown(), bad = [...validateCatalog(b.catalog), ...Object.values(b.planets).flatMap((p) => validatePlanet(p, b.catalog, known))].filter((i) => i.level === 'error');
    if (bad.length) { report(bad); die(`refused: the server revision has ${bad.length} error(s); nothing was written`); }
    write(path.join(CAT, 'camps.json'), b.catalog.camps); write(path.join(CAT, 'buildings.json'), b.catalog.buildings); write(path.join(CAT, 'loops.json'), b.catalog.loops);
    for (const p of Object.values(b.planets)) write(path.join(PL, p.id + '.json'), p);
    console.log(`pulled rev ${b.seq} (${b.rev}): ${Object.keys(b.planets).length} planets`);
    break;
  }
  default:
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n'));
    if (cmd) process.exit(1);
}
void slug;
