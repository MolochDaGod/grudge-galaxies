/**
 * Designer console (F9): run grudge.* code against the live game, keep scripts, read the API.
 *
 *  Console tab  type code, Enter runs it (Shift+Enter for a new line), ↑/↓ history, Tab completes grudge.* names.
 *               `await` works; the result is printed. Errors show in red and never stop the game.
 *  Scripts tab  saved scripts for this browser: edit, run, autorun when a game starts, delete, export/import.
 *  Docs tab     every grudge.* command.
 *
 * Only in designer mode: ?design in the address, or grudge.design.enable() (remembered). Players never see it.
 */
import { complete, runCode, show, designOn } from './api';

const CSS = `
#ggDesign{position:fixed;left:12px;right:12px;bottom:12px;height:min(46vh,420px);z-index:9000;display:flex;flex-direction:column;
  background:rgba(8,10,14,.94);border:1px solid #c9a24a66;border-radius:8px;box-shadow:0 10px 40px #000a;color:#dfe6ee;font:12.5px/1.45 "IBM Plex Mono",ui-monospace,monospace}
#ggDesign[hidden]{display:none}
#ggDesign header{display:flex;align-items:center;gap:6px;padding:6px 10px;border-bottom:1px solid #ffffff14;font-family:"Cinzel",serif}
#ggDesign header b{color:#e8c36a;letter-spacing:.06em;margin-right:8px}
#ggDesign header button{font:12px "IBM Plex Sans",sans-serif;background:none;border:1px solid #ffffff22;color:#cfd8e3;border-radius:5px;padding:3px 10px;cursor:pointer}
#ggDesign header button[aria-selected=true]{background:#e8c36a;color:#151005;border-color:#e8c36a}
#ggDesign header .sp{flex:1}
#ggDesign header .who{font:12px "IBM Plex Sans",sans-serif;color:#9fb0c2}
#ggDesign .tab{flex:1;min-height:0;display:flex;flex-direction:column}
#ggDesign .tab[hidden]{display:none}
#ggDesign .out{flex:1;overflow:auto;padding:8px 12px;white-space:pre-wrap;word-break:break-word}
#ggDesign .out .in{color:#8fd0ff}#ggDesign .out .in::before{content:"› ";color:#e8c36a}
#ggDesign .out .err{color:#ff8a80}#ggDesign .out .info{color:#9fb0c2}
#ggDesign textarea{background:#0d1117;color:#e6edf3;border:0;border-top:1px solid #ffffff14;padding:8px 12px;font:inherit;resize:none;outline:none}
#ggDesign .row{display:flex;gap:6px;align-items:center;padding:6px 10px;border-top:1px solid #ffffff14}
#ggDesign .row input{flex:1;background:#0d1117;color:#e6edf3;border:1px solid #ffffff22;border-radius:5px;padding:4px 8px;font:inherit}
#ggDesign .row button,#ggDesign .list button{font:12px "IBM Plex Sans",sans-serif;background:#1b2330;border:1px solid #ffffff22;color:#dfe6ee;border-radius:5px;padding:3px 10px;cursor:pointer}
#ggDesign .row button.go,#ggDesign .list button.go{background:#e8c36a;color:#151005;border-color:#e8c36a}
#ggDesign .split{flex:1;display:flex;min-height:0}
#ggDesign .list{width:240px;overflow:auto;border-right:1px solid #ffffff14;padding:6px}
#ggDesign .list div{display:flex;align-items:center;gap:4px;padding:3px 4px;border-radius:4px}
#ggDesign .list div.on{background:#ffffff10}
#ggDesign .list span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer}
#ggDesign .edit{flex:1;display:flex;flex-direction:column;min-width:0}
#ggDesign .edit textarea{flex:1;border-top:0}
#ggDesign .hint{color:#7f8fa3;font:11.5px "IBM Plex Sans",sans-serif;padding:0 12px 6px}
#ggDesign .comp{color:#7f8fa3;padding:2px 12px;min-height:18px;font-size:11.5px}
`;

export function installConsole() {
  const W = window as any;
  let root: HTMLElement | null = null;
  const hist: string[] = (() => { try { return JSON.parse(localStorage.getItem('gg_design_hist') || '[]'); } catch { return []; } })();
  let hi = hist.length, current = '';
  const g = () => W.grudge;

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string) => {
    const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); if (text != null) n.textContent = text; return n;
  };

  function print(text: string, cls = '') { const out = root?.querySelector('.out'); if (!out) return; const d = el('div', cls ? { class: cls } : {}, text); out.append(d); while (out.childNodes.length > 400) out.firstChild?.remove(); out.scrollTop = out.scrollHeight; }

  async function exec(code: string) {
    if (!code.trim()) return;
    print(code, 'in');
    hist.push(code); if (hist.length > 100) hist.shift(); hi = hist.length;
    try { localStorage.setItem('gg_design_hist', JSON.stringify(hist)); } catch { /* */ }
    if (!g()) { print('grudge API is still loading', 'err'); return; }
    try { const r = await runCode(code, g()); if (r !== undefined) print(show(r)); }
    catch (e) { print(String((e as Error)?.message || e), 'err'); }
  }

  function mount() {
    if (root || !designOn()) return;
    const st = el('style', { id: 'ggDesignCss' }); st.textContent = CSS; document.head.append(st);
    root = el('section', { id: 'ggDesign', role: 'dialog', 'aria-label': 'Designer console', hidden: '' });
    const head = el('header');
    head.append(el('b', {}, 'Designer'));
    const tabs: Record<string, HTMLElement> = {};
    const names = ['Console', 'Scripts', 'Docs'];
    for (const n of names) { const b = el('button', { type: 'button', role: 'tab', 'aria-selected': String(n === 'Console') }, n); b.onclick = () => select(n); head.append(b); }
    head.append(el('span', { class: 'sp' }));
    const who = el('span', { class: 'who' }); head.append(who);
    const sign = el('button', { type: 'button' }); head.append(sign);
    const close = el('button', { type: 'button', 'aria-label': 'Close' }, 'Close (F9)'); close.onclick = () => toggle(false); head.append(close);
    root.append(head);

    // console tab
    const tc = el('div', { class: 'tab', role: 'tabpanel' });
    tc.append(el('div', { class: 'out', 'aria-live': 'polite' }));
    const comp = el('div', { class: 'comp' }); tc.append(comp);
    const ta = el('textarea', { rows: '2', spellcheck: 'false', 'aria-label': 'Code', placeholder: 'grudge.help()   ·   Enter runs · Shift+Enter new line · ↑↓ history · Tab completes' }) as HTMLTextAreaElement;
    tc.append(ta); tabs.Console = tc;
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); const c = ta.value; ta.value = ''; comp.textContent = ''; exec(c); return; }
      if (e.key === 'Tab') {
        e.preventDefault();
        const before = ta.value.slice(0, ta.selectionStart), after = ta.value.slice(ta.selectionEnd);
        const { prefix, options } = complete(before, { grudge: g() || {} });
        if (options.length === 1) { const add = options[0].slice(prefix.length); ta.value = before + add + after; ta.selectionStart = ta.selectionEnd = before.length + add.length; comp.textContent = ''; }
        else if (options.length > 1) {
          let common = options[0]; for (const o of options) while (!o.startsWith(common)) common = common.slice(0, -1);
          const add = common.slice(prefix.length); ta.value = before + add + after; ta.selectionStart = ta.selectionEnd = before.length + add.length;
          comp.textContent = options.join('   ');
        }
        return;
      }
      const atTop = ta.selectionStart === 0 && ta.selectionEnd === 0, atEnd = ta.selectionStart === ta.value.length;
      if (e.key === 'ArrowUp' && (atTop || !ta.value.includes('\n')) && hist.length) { e.preventDefault(); if (hi === hist.length) current = ta.value; hi = Math.max(0, hi - 1); ta.value = hist[hi]; }
      else if (e.key === 'ArrowDown' && (atEnd || !ta.value.includes('\n')) && hi < hist.length) { e.preventDefault(); hi++; ta.value = hi === hist.length ? current : hist[hi]; }
    });

    // scripts tab
    const ts = el('div', { class: 'tab', role: 'tabpanel', hidden: '' });
    const split = el('div', { class: 'split' }), list = el('div', { class: 'list' }), edit = el('div', { class: 'edit' });
    const ed = el('textarea', { spellcheck: 'false', 'aria-label': 'Script', placeholder: "// a saved script runs with `grudge` in scope, e.g.\nconst off = grudge.on('kill', p => grudge.ui.toast('Killed ' + p.g.name));\ngrudge.spawn.enemy('orc', { count: 3 });" }) as HTMLTextAreaElement;
    const bar = el('div', { class: 'row' });
    const nameIn = el('input', { 'aria-label': 'Script name', placeholder: 'script-name' }) as HTMLInputElement;
    const bSave = el('button', { type: 'button', class: 'go' }, 'Save'), bRun = el('button', { type: 'button' }, 'Run'), bNew = el('button', { type: 'button' }, 'New');
    const bExp = el('button', { type: 'button' }, 'Export'), bImp = el('button', { type: 'button' }, 'Import');
    bar.append(nameIn, bSave, bRun, bNew, bExp, bImp);
    edit.append(ed, bar); split.append(list, edit); ts.append(split); tabs.Scripts = ts;
    const refresh = () => {
      list.textContent = '';
      const all = g()?.scripts.list() || [];
      if (!all.length) list.append(el('p', { class: 'hint' }, 'No saved scripts yet. Write one on the right and press Save.'));
      for (const s of all) {
        const row = el('div', s.name === nameIn.value ? { class: 'on' } : {});
        const t = el('span', { title: `${s.lines} lines · ${s.updated}` }, s.name); t.onclick = () => { nameIn.value = s.name; ed.value = g().scripts.get(s.name) || ''; refresh(); };
        const run = el('button', { type: 'button', class: 'go', 'aria-label': 'Run ' + s.name }, '▶'); run.onclick = () => { select('Console'); exec(`await grudge.scripts.run(${JSON.stringify(s.name)})`); };
        const auto = el('button', { type: 'button', 'aria-pressed': String(s.autorun), title: 'Run when a game starts' }, s.autorun ? 'auto ✓' : 'auto'); auto.onclick = () => { g().scripts.autorun(s.name, !s.autorun); refresh(); };
        const del = el('button', { type: 'button', 'aria-label': 'Delete ' + s.name }, '✕'); del.onclick = () => { if (confirmDelete(s.name)) { g().scripts.remove(s.name); if (nameIn.value === s.name) { nameIn.value = ''; ed.value = ''; } refresh(); } };
        row.append(t, run, auto, del); list.append(row);
      }
    };
    bSave.onclick = () => { try { const n = g().scripts.save(nameIn.value, ed.value); nameIn.value = n; refresh(); g().ui.toast('Saved ' + n); } catch (e) { g()?.ui.toast(String((e as Error).message)); } };
    bRun.onclick = () => { select('Console'); exec(ed.value); };
    bNew.onclick = () => { nameIn.value = ''; ed.value = ''; refresh(); ed.focus(); };
    bExp.onclick = () => { const j = g().scripts.export(); navigator.clipboard?.writeText(j).then(() => g().ui.toast('Scripts copied to the clipboard'), () => { select('Console'); print(j); }); };
    bImp.onclick = () => { const j = prompt('Paste exported scripts (JSON)'); if (j) { try { g().ui.toast(`Imported ${g().scripts.import(j)} scripts`); refresh(); } catch (e) { g().ui.toast('Import failed: ' + (e as Error).message); } } };
    ed.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); bSave.click(); } if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); bRun.click(); } });

    // docs tab
    const td = el('div', { class: 'tab', role: 'tabpanel', hidden: '' });
    const docs = el('div', { class: 'out' }); td.append(docs); tabs.Docs = td;

    root.append(tc, ts, td);
    // typing here never reaches the game's key handlers
    root.addEventListener('keydown', (e) => { if (e.key !== 'F9') e.stopPropagation(); });
    root.addEventListener('keyup', (e) => e.stopPropagation());
    document.body.append(root);

    function select(n: string) {
      for (const k of names) { tabs[k].hidden = k !== n; }
      head.querySelectorAll('[role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.textContent === n)));
      if (n === 'Scripts') refresh();
      if (n === 'Docs') docs.textContent = g() ? g().help() : 'loading…';
      (n === 'Console' ? ta : n === 'Scripts' ? ed : null)?.focus();
    }
    const drawWho = () => {
      const A = W.GG_AUTH, u = A?.user();
      who.textContent = A?.signedIn() ? 'Signed in' + (u ? ' as ' + (u.displayName || u.username || u.grudgeId || '') : '') : 'Not signed in';
      sign.textContent = A?.signedIn() ? 'Sign out' : 'Sign in';
      sign.onclick = () => { if (!A) return; if (A.signedIn()) A.logout(); else A.login(); drawWho(); };
    };
    drawWho(); W.GG_AUTH?.onChange?.(drawWho);
    print('Designer console. grudge.help() lists every command. F9 or Esc closes.', 'info');
  }

  function confirmDelete(name: string) { return confirmFn(`Delete the script "${name}"? This can't be undone.`); }
  const confirmFn = (m: string) => { try { return window.confirm(m); } catch { return false; } };

  function toggle(open?: boolean) {
    if (!root) mount();
    if (!root) return false;
    const show = open ?? root.hidden;
    root.hidden = !show;
    if (show) (root.querySelector('.tab:not([hidden]) textarea') as HTMLTextAreaElement | null)?.focus();
    else (document.activeElement as HTMLElement | null)?.blur();
    return show;
  }
  function unmount() { root?.remove(); root = null; document.getElementById('ggDesignCss')?.remove(); }

  addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'F9' && designOn()) { e.preventDefault(); toggle(); }
    else if (e.key === 'Escape' && root && !root.hidden && root.contains(document.activeElement)) { toggle(false); }
  }, true);

  W.GG_DESIGN_CONSOLE = { mount, unmount, toggle, print, error: (m: string) => { print(m, 'err'); }, run: exec };
}
