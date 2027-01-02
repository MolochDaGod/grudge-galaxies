/**
 * Grudge ID sign-in for Grudge Galaxies — the same one-account login as the Arcade and the other Grudge games.
 *
 * login() opens id.grudge-studio.com/login in a popup. When the player signs in there (passkey, Puter/Google, Discord,
 * Grudge ID, Telegram, wallet…), the ID page posts the session token back to this window; a full-page redirect that
 * returns with ?sso_token= works too. On *.grudge-studio.com an existing ID session is picked up silently (session claim).
 * The token is kept as localStorage.grudge_auth_token, the key every Grudge game uses.
 *
 * The ID service only hands tokens to sites on its allow-list (AUTH_ALLOWED_RETURN_HOSTS on the grudge-identity-api
 * Worker), so sign-in works where this game is served from a listed host (e.g. solar.grudge-studio.com once listed).
 */
export const ID = 'https://id.grudge-studio.com';
const KEY = 'grudge_auth_token', USER = 'gg_auth_user';

export interface AuthUser { id?: string; grudgeId?: string; username?: string; displayName?: string; [k: string]: unknown }

const ls = {
  get: (k: string) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set: (k: string, v: string) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* private mode */ } },
};

/** The token from a return URL (?sso_token= or #sso_token=), or '' — exported for tests. */
export function tokenFromUrl(href: string): { token: string; name: string } {
  try {
    const u = new URL(href), h = new URLSearchParams(u.hash.slice(1));
    const token = u.searchParams.get('sso_token') || h.get('sso_token') || '';
    return { token, name: u.searchParams.get('username') || u.searchParams.get('grudge_username') || h.get('username') || '' };
  } catch { return { token: '', name: '' }; }
}

/** Only messages from the ID origin with a token count — exported for tests. */
export function authFromMessage(origin: string, data: any): { token: string; user: AuthUser | null } | null {
  if (origin !== ID || !data || typeof data !== 'object') return null;
  if ((data.type === 'grudge-auth:success' || data.type === 'grudge:auth:success') && typeof data.token === 'string' && data.token) {
    return { token: data.token, user: (data.user || data.player || null) as AuthUser | null };
  }
  return null;
}

export function installAuth() {
  const listeners = new Set<(u: AuthUser | null) => void>();
  let user: AuthUser | null = null;
  try { user = JSON.parse(ls.get(USER) || 'null'); } catch { user = null; }
  const emit = () => { for (const f of listeners) { try { f(user); } catch { /* listener error */ } } };
  const keep = (token: string, u: AuthUser | null) => { ls.set(KEY, token); user = u; ls.set(USER, u ? JSON.stringify(u) : ''); emit(); if (!u) me().catch(() => {}); };

  async function me(): Promise<AuthUser | null> {
    const t = ls.get(KEY); if (!t) return null;
    const r = await fetch(ID + '/api/auth/me', { headers: { Authorization: 'Bearer ' + t } });
    if (r.status === 401) { keep('', null); return null; }
    if (!r.ok) throw new Error('sign-in check failed (' + r.status + ')');
    const d = await r.json(); user = (d.user || d) as AuthUser; ls.set(USER, JSON.stringify(user)); emit(); return user;
  }

  // a return from a full-page sign-in
  const back = tokenFromUrl(location.href);
  if (back.token) {
    keep(back.token, back.name ? { username: back.name } : null);
    const u = new URL(location.href); ['sso_token', 'token', 'grudge_token', 'username', 'grudge_username', 'grudge_id'].forEach((k) => u.searchParams.delete(k));
    history.replaceState(null, '', u.pathname + (u.search.length > 1 ? u.search : '') + (u.hash.includes('sso_token') ? '' : u.hash));
  }
  // popup sign-in posts the token back
  addEventListener('message', (e) => { const a = authFromMessage(e.origin, e.data); if (a) keep(a.token, a.user); });
  // an existing ID session on *.grudge-studio.com
  if (!ls.get(KEY) && /(^|\.)grudge-studio\.com$/.test(location.hostname)) {
    fetch(ID + '/api/auth/session/claim', { credentials: 'include' }).then((r) => r.json()).then((d) => { if (d && d.success && d.token && !ls.get(KEY)) keep(d.token, d.user || null); }).catch(() => {});
  }

  const api = {
    user: () => user,
    token: () => ls.get(KEY) || null,
    signedIn: () => !!ls.get(KEY),
    me,
    onChange(f: (u: AuthUser | null) => void) { listeners.add(f); return () => listeners.delete(f); },
    login() {
      const o = location.origin, ret = location.origin + location.pathname;
      const url = `${ID}/login?app=galaxies&origin=${encodeURIComponent(o)}&redirect_uri=${encodeURIComponent(ret)}`;
      const w = window.open(url, 'grudge-login', 'popup,width=480,height=720');
      if (!w) location.href = url; // pop-ups blocked: sign in full page and come back
      return true;
    },
    logout() { keep('', null); return true; },
  };
  (window as any).GG_AUTH = api;
  return api;
}
