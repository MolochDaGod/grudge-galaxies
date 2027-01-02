import { describe, it, expect } from 'vitest';
import { readScripts, writeScript, deleteScript, cleanName, matchEnemies, complete, show, runCode, splitLast, type ScriptStore } from '../api';
import { tokenFromUrl, authFromMessage, ID } from '../auth';

const mem = (): ScriptStore & { m: Map<string, string> } => { const m = new Map<string, string>(); return { m, get: (k) => m.get(k) ?? null, set: (k, v) => { m.set(k, v); } }; };

describe('saved scripts', () => {
  it('save, read, keep autorun, delete', () => {
    const s = mem();
    writeScript(s, 'wave test', 'grudge.help()', true);
    expect(Object.keys(readScripts(s))).toEqual(['wave-test']);
    writeScript(s, 'wave-test', 'grudge.world.here()');
    expect(readScripts(s)['wave-test']).toMatchObject({ code: 'grudge.world.here()', autorun: true });
    expect(deleteScript(s, 'wave-test')).toBe(true);
    expect(deleteScript(s, 'wave-test')).toBe(false);
  });
  it('survives bad stored data and rejects empty names', () => {
    const s = mem(); s.set('gg_design_scripts', '{oops');
    expect(readScripts(s)).toEqual({});
    s.set('gg_design_scripts', '[1,2]');
    expect(readScripts(s)).toEqual({});
    expect(() => cleanName('  ')).toThrow();
    expect(cleanName('my <b>script</b>!')).toBe('my-bscriptb');
  });
});

describe('enemy search', () => {
  const list = [{ id: 'orc_warrior', name: 'Orc Warrior' }, { id: 'orc_shaman', name: 'Orc Shaman' }, { id: 'kimogila', name: 'Kimogila' }];
  it('exact id or name wins, else contains', () => {
    expect(matchEnemies(list, 'kimogila').map((e) => e.id)).toEqual(['kimogila']);
    expect(matchEnemies(list, 'Orc Shaman').map((e) => e.id)).toEqual(['orc_shaman']);
    expect(matchEnemies(list, 'orc').length).toBe(2);
    expect(matchEnemies(list, '').length).toBe(3);
    expect(matchEnemies(list, 'dragon')).toEqual([]);
  });
});

describe('console autocomplete', () => {
  const root = { grudge: { world: { here() {}, teleport() {} }, spawn: { enemy() {}, enemies() {} }, _hidden: 1 } };
  it('completes the last path', () => {
    expect(complete('grudge.wo', root)).toEqual({ prefix: 'wo', options: ['world'] });
    expect(complete('grudge.spawn.', root).options).toEqual(['enemies', 'enemy']);
    expect(complete('x = grudge.world.t', root).options).toEqual(['teleport']);
    expect(complete('grudge.', root).options).not.toContain('_hidden');
    expect(complete('grudge.nope.', root).options).toEqual([]);
  });
});

describe('result printing', () => {
  it('prints values readably', () => {
    expect(show('hi')).toBe('hi');
    expect(show({ a: 1, b: 'x', _p: 9 })).toBe('{ a: 1, b: "x" }');
    expect(show([1, 2, 3])).toBe('[1, 2, 3]');
    expect(show(function foo() {})).toBe('ƒ foo()');
    expect(show(Array.from({ length: 25 }, (_, i) => i))).toContain('… 5 more');
  });
});

describe('running designer code', () => {
  const g = { n: 2, twice: (x: number) => x * 2 };
  it('expressions return values, statements run, await works', async () => {
    expect(await runCode('grudge.twice(grudge.n)', g)).toBe(4);
    expect(await runCode('const a = 3; return grudge.twice(a)', g)).toBe(6);
    expect(await runCode('await Promise.resolve(grudge.n + 1)', g)).toBe(3);
    await expect(runCode('grudge.missing()', g)).rejects.toThrow();
    // REPL: statements then an expression give that expression's value
    expect(await runCode("const a = 5; grudge.twice(a)", g)).toBe(10);
    expect(await runCode("let t = 'x;y'; // a comment; here\nt + '!'", g)).toBe('x;y!');
    expect(await runCode("const o = { a: 1 };\no.a + grudge.n", g)).toBe(3);
    expect(await runCode('if (grudge.n) { grudge.n }', g)).toBeUndefined();
    await expect(runCode('const = 1', g)).rejects.toThrow(SyntaxError);
  });
});

describe('Grudge ID sign-in', () => {
  it('reads the token from a return URL', () => {
    expect(tokenFromUrl('https://solar.grudge-studio.com/?sso_token=abc&username=Rac')).toEqual({ token: 'abc', name: 'Rac' });
    expect(tokenFromUrl('https://solar.grudge-studio.com/#sso_token=xyz').token).toBe('xyz');
    expect(tokenFromUrl('https://solar.grudge-studio.com/').token).toBe('');
  });
  it('only trusts messages from the ID origin', () => {
    const d = { type: 'grudge-auth:success', token: 't1', user: { username: 'R' } };
    expect(authFromMessage(ID, d)).toEqual({ token: 't1', user: { username: 'R' } });
    expect(authFromMessage('https://evil.example', d)).toBeNull();
    expect(authFromMessage(ID, { type: 'grudge:auth:success', token: 't2', player: { id: 1 } })).toEqual({ token: 't2', user: { id: 1 } });
    expect(authFromMessage(ID, { type: 'grudge-auth:success' })).toBeNull();
    expect(authFromMessage(ID, 'nope')).toBeNull();
  });
});

describe('statement splitting', () => {
  it('splits at the last top-level break only', () => {
    expect(splitLast('a; b')).toEqual(['a;', ' b']);
    expect(splitLast('f({ x: 1; })')).toEqual(['', 'f({ x: 1; })']);
    expect(splitLast("s = 'a;b'")).toEqual(['', "s = 'a;b'"]);
    expect(splitLast('a;\n')).toEqual(['', 'a;\n']);
  });
});
