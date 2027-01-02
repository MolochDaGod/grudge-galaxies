import { describe, it, expect } from 'vitest';
import { readScripts, writeScript, deleteScript, cleanName, matchEnemies, complete, show, runCode, splitLast, type ScriptStore } from '../api';
import { displayName } from '../auth';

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
    expect(await runCode('grudge.twice(4);', g)).toBe(8);
    const seen: number[] = [];
    await runCode('for (let i = 0; i < 3; i++)\n  grudge.push(i)', { push: (i: number) => seen.push(i) });
    expect(seen).toEqual([0, 1, 2]);
  });
});

describe('sign-in display name', () => {
  it('uses the best name available', () => {
    expect(displayName({ displayName: 'Racalvin', username: 'rac' })).toBe('Racalvin');
    expect(displayName({ grudgeId: 'GRUDGE_1' })).toBe('GRUDGE_1');
    expect(displayName(null, 'fallback')).toBe('fallback');
  });
});

describe('statement splitting', () => {
  it('splits at the last top-level break only', () => {
    expect(splitLast('a; b')).toEqual(['a;', ' b']);
    expect(splitLast('f({ x: 1; })')).toEqual(['', 'f({ x: 1; })']);
    expect(splitLast("s = 'a;b'")).toEqual(['', "s = 'a;b'"]);
    expect(splitLast('a;\n')).toEqual(['', 'a;\n']);
    // a line break after a loop header or an operator is not a statement end
    expect(splitLast("for (let i = 0; i < 3; i++)\n  f(i)")[0]).toBe('');
    expect(splitLast('x = 1 +\n 2')[0]).toBe('');
    expect(splitLast('const a = 1\na + 1')).toEqual(['const a = 1\n', 'a + 1']);
  });
});

describe('splitLast continuation lines', () => {
  it('keeps a line that starts with an operator in the same statement', () => {
    expect(splitLast('const n = 1\n+ 2')).toEqual(['', 'const n = 1\n+ 2']);
    expect(splitLast('const a = [1,2]\n.map(x => x * 2)')[0]).toBe('');
  });
  it('still splits plain statements on new lines', () => {
    expect(splitLast('const n = 1\nn + 1')).toEqual(['const n = 1\n', 'n + 1']);
  });
});
