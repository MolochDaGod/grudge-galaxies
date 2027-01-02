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
  background:var(--panel-solid,#0e131a);border:1px solid var(--line,#243041);border-radius:8px;box-shadow:0 10px 40px #000a;color:#dfe6ee;font:12.5px/1.45 var(--mono,"IBM Plex Mono",ui-monospace,monospace)}
#ggDesign[hidden]{display:none}
#ggDesign header{display:flex;align-items:center;gap:6px;padding:6px 10px;border-bottom:1px solid #ffffff14;font-family:"Cinzel",serif}
#ggDesign header b{color:var(--accent,#f2b04a);letter-spacing:.06em;margin-right:8px}
#ggDesign header button{font:12px "IBM Plex Sans",sans-serif;background:none;border:1px solid #ffffff22;color:#cfd8e3;border-radius:5px;padding:3px 10px;cursor:pointer}
#ggDesign header button[aria-selected=true]{background:var(--accent,#f2b04a);color:var(--accent-ink,#1a1206);border-color:var(--accent,#f2b04a)}
#ggDesign header .sp{flex:1}
#ggDesign header .who{font:12px "IBM Plex Sans",sans-serif;color:#9fb0c2}
#ggDesign .tab{flex:1;min-height:0;display:flex;flex-direction:column}
#ggDesign .tab[hidden]{display:none}
#ggDesign .out{flex:1;overflow:auto;padding:8px 12px;white-space:pre-wrap;word-break:break-word}
#ggDesign .out .in{color:#8fd0ff}#ggDesign .out .in::before{content:"› ";color:var(--accent,#f2b04a)}
#ggDesign .out .err{color:#ff8a80}#ggDesign .out .info{color:var(--muted,#8796a8)}
#ggDesign textarea{background:#0d1117;color:#e6edf3;border:0;border-top:1px solid #ffffff14;padding:8px 12px;font:inherit;resize:none;outline:none}
#ggDesign textarea:focus-visible,#ggDesign button:focus-visible,#ggDesign input:focus-visible{outline:2px solid var(--accent,#f2b04a);outline-offset:-2px}
#ggDesign .row{display:flex;gap:6px;align-items:center;padding:6px 10px;border-top:1px solid #ffffff14}
#ggDesign .row input{flex:1;background:#0d1117;color:#e6edf3;border:1px solid #ffffff22;border-radius:5px;padding:4px 8px;font:inherit}
#ggDesign .row button,#ggDesign .list button{font:12px "IBM Plex Sans",sans-serif;background:#1b2330;border:1px solid #ffffff22;color:#dfe6ee;border-radius:5px;padding:3px 10px;cursor:pointer}
#ggDesign .row button.go,#ggDesign .list button.go{background:var(--accent,#f2b04a);color:var(--accent-ink,#1a1206);border-color:var(--accent,#f2b04a)}
#ggDesign .split{flex:1;display:flex;min-height:0}
#ggDesign .list{width:240px;overflow:auto;border-right:1px solid #ffffff14;padding:6px}
#ggDesign .list div{display:flex;align-items:center;gap:4px;padding:3px 4px;border-radius:4px}
#ggDesign .list div.on{background:#ffffff10}
#ggDesign .list .nm{flex:1;min-width:0;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:none;border:0;color:inherit;padding:2px 4px}
@media (max-width:700px){#ggDesign{height:min(62vh,520px)}#ggDesign .split{flex-direction:column}#ggDesign .list{width:auto;max-height:34%;border-right:0;border-bottom:1px solid #ffffff14}#ggDesign .row{flex-wrap:wrap}}
#ggDesign .edit{flex:1;display:flex;flex-direction:column;min-width:0}
#ggDesign .edit textarea{flex:1;border-top:0}
#ggDesign .hint{color:var(--muted,#8796a8);font:11.5px "IBM Plex Sans",sans-serif;padding:0 12px 6px}
#ggDesign .comp{color:var(--muted,#8796a8);padding:2px 12px;min-height:18px;font-size:11.5px}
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
    const tl = el('div', { role: 'tablist', 'aria-label': 'Designer sections' });
    tl.style.display = 'flex'; tl.style.gap = '6px';
    names.forEach((n, i) => {
      const b = el('button', { type: 'button', role: 'tab', id: 'ggDesignTab' + n, 'aria-controls': 'ggDesignPanel' + n, 'aria-selected': String(n === 'Console'), tabindex: n === 'Console' ? '0' : '-1' }, n);
      b.onclick = () => select(n);
      b.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
        e.preventDefault();
        const j = e.key === 'Home' ? 0 : e.key === 'End' ? names.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : names.length - 1)) % names.length;
        select(names[j], false); (tl.children[j] as HTMLElement).focus();
      });
      tl.append(b);
    });
    head.append(tl);
    head.append(el('span', { class: 'sp' }));
    const who = el('span', { class: 'who' }); head.append(who);
    const sign = el('button', { type: 'button' }); head.append(sign);
    const close = el('button', { type: 'button', 'aria-label': 'Close' }, 'Close (F9)'); close.onclick = () => toggle(false); head.append(close);
    root.append(head);

    // console tab
    const tc = el('div', { class: 'tab', role: 'tabpanel', id: 'ggDesignPanelConsole', 'aria-labelledby': 'ggDesignTabConsole' });
    tc.append(el('div', { class: 'out', 'aria-live': 'polite' }));
    const comp = el('div', { class: 'comp' }); tc.append(comp);
    const ta = el('textarea', { rows: '2', spellcheck: 'false', 'aria-label': 'Code', placeholder: 'grudge.help()   ·   Enter runs · Shift+Enter new line · ↑↓ history · Tab completes' }) as HTMLTextAreaElement;
    tc.append(ta); tabs.Console = tc;
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); const c = ta.value; ta.value = ''; comp.textContent = ''; exec(c); return; }
      if (e.key === 'Tab' && !e.shiftKey) {
        const before = ta.value.slice(0, ta.selectionStart), after = ta.value.slice(ta.selectionEnd);
        const { prefix, options } = complete(before, { grudge: g() || {} });
        if (!options.length) return; // nothing to complete: Tab moves focus as usual
        e.preventDefault();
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
    const ts = el('div', { class: 'tab', role: 'tabpanel', id: 'ggDesignPanelScripts', 'aria-labelledby': 'ggDesignTabScripts', hidden: '' });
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
        const t = el('button', { type: 'button', class: 'nm', title: `Edit ${s.name} · ${s.lines} lines · ${s.updated}` }, s.name); t.onclick = () => { nameIn.value = s.name; ed.value = g().scripts.get(s.name) || ''; refresh(); };
        const run = el('button', { type: 'button', class: 'go', 'aria-label': 'Run ' + s.name }, '▶'); run.onclick = () => { select('Console'); exec(`await grudge.scripts.run(${JSON.stringify(s.name)})`); };
        const auto = el('button', { type: 'button', 'aria-pressed': String(s.autorun), title: 'Run when a game starts' }, s.autorun ? 'auto ✓' : 'auto'); auto.onclick = () => { g().scripts.autorun(s.name, !s.autorun); refresh(); };
        const del = el('button', { type: 'button', 'aria-label': 'Delete ' + s.name }, '✕'); del.onclick = () => { if (confirmDelete(s.name)) { g().scripts.remove(s.name); if (nameIn.value === s.name) { nameIn.value = ''; ed.value = ''; } refresh(); } };
        row.append(t, run, auto, del); list.append(row);
      }
    };
    bSave.onclick = () => { try { const n = g().scripts.save(nameIn.value, ed.value); nameIn.value = n; refresh(); g().ui.toast('Saved ' + n); } catch (e) { g()?.ui.toast(String((e as Error).message)); } };
    bRun.onclick = () => { select('Console'); exec(ed.value); };
    bNew.onclick = () => { nameIn.value = ''; ed.value = ''; refresh(); ed.focus(); };
    bExp.onclick = () => { const j = g().scripts.export(); const show = () => { select('Console'); print(j); }; if (navigator.clipboard?.writeText) navigator.clipboard.writeText(j).then(() => g().ui.toast('Scripts copied to the clipboard'), show); else show(); };
    bImp.onclick = () => { const j = prompt('Paste exported scripts (JSON)'); if (j) { try { g().ui.toast(`Imported ${g().scripts.import(j)} scripts (autorun off: review, then turn it on)`); refresh(); } catch (e) { g().ui.toast('Import failed: ' + (e as Error).message); } } };
    ed.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); bSave.click(); } if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); bRun.click(); } });

    // docs tab
    const td = el('div', { class: 'tab', role: 'tabpanel', id: 'ggDesignPanelDocs', 'aria-labelledby': 'ggDesignTabDocs', hidden: '' });
    const docs = el('div', { class: 'out' }); td.append(docs); tabs.Docs = td;

    root.append(tc, ts, td);
    // typing here never reaches the game's key handlers
    // (keyup is left alone, so a key held while the console opened is still released in the game)
    root.addEventListener('keydown', (e) => { if (e.key !== 'F9') e.stopPropagation(); });
    document.body.append(root);

    function select(n: string, focusPanel = true) {
      for (const k of names) { tabs[k].hidden = k !== n; }
      head.querySelectorAll('[role=tab]').forEach((b) => { const on = b.textContent === n; b.setAttribute('aria-selected', String(on)); b.setAttribute('tabindex', on ? '0' : '-1'); });
      if (n === 'Scripts') refresh();
      if (n === 'Docs') docs.textContent = g() ? g().help() : 'loading…';
      if (focusPanel) (n === 'Console' ? ta : n === 'Scripts' ? ed : null)?.focus();
    }
    const drawWho = () => {
      const A = W.GG_AUTH, u = A?.user();
      const nm = u ? (u.displayName || u.username || u.name || u.grudgeId || '') : '';
      who.textContent = A?.signedIn() ? 'Signed in' + (nm ? ' as ' + nm : '') : A?.available() ? 'Not signed in' : 'Sign-in unavailable here';
      sign.textContent = A?.signedIn() ? 'Sign out' : 'Sign in'; sign.hidden = !A?.signedIn() && !A?.available();
      sign.onclick = () => { if (!A) return; if (A.signedIn()) A.logout(); else A.login(); drawWho(); };
    };
    drawWho(); W.GG_AUTH?.onChange?.(drawWho);
    print('Designer console. grudge.help() lists every command. F9 or Esc closes.', 'info');
  }

  function confirmDelete(name: string) { return confirmFn(`Delete the script "${name}"? This can't be undone.`); }
  const confirmFn = (m: string) => { try { return window.confirm(m); } catch { return false; } };

  let before: HTMLElement | null = null;
  function toggle(open?: boolean) {
    if (!root) mount();
    if (!root) return false;
    const show = open ?? root.hidden;
    if (show && root.hidden) before = document.activeElement as HTMLElement | null;
    root.hidden = !show;
    // keys held when the console opens would stay down in the game (their keyup lands in the console): the game clears
    // its held keys on window blur
    if (show) window.dispatchEvent(new Event('blur'));
    if (show) (root.querySelector('.tab:not([hidden]) textarea') as HTMLTextAreaElement | null)?.focus();
    else {
      // back to where you were (usually the game canvas), so movement keys work again at once
      const back = before && before.isConnected && before !== document.body ? before : (document.querySelector('canvas') as HTMLElement | null);
      (document.activeElement as HTMLElement | null)?.blur();
      if (back) { if (back.tagName === 'CANVAS' && !back.hasAttribute('tabindex')) back.setAttribute('tabindex', '-1'); back.focus({ preventScroll: true }); }
    }
    return show;
  }
  function unmount() { root?.remove(); root = null; document.getElementById('ggDesignCss')?.remove(); }

  addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'F9' && designOn()) { e.preventDefault(); toggle(); }
    else if (e.key === 'Escape' && root && !root.hidden && root.contains(document.activeElement)) { toggle(false); }
  }, true);

  W.GG_DESIGN_CONSOLE = { mount, unmount, toggle, print, error: (m: string) => { print(m, 'err'); }, run: exec };
}
