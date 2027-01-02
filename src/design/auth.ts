/**
 * Sign-in for the designer tools: the game's own Grudge ID login.
 *
 * public/shim.js already provides window.grudgeAuth, the Grudge ID sign-in behind the menu's Grudge ID row: signIn()
 * goes to id.grudge-studio.com (passkey, Puter/Google, Discord, Grudge ID, Telegram, wallet…) and comes back with
 * ?sso_token=, which the shim stores as localStorage.grudge_auth_token before the game's cloud saves start. signOut()
 * clears it and reloads. Both reload the page, so the saves layer never runs with the wrong user; this module only
 * wraps that login for grudge.auth and the console, and adds me() to read the account.
 *
 * The ID service only returns to sites on its allow-list (AUTH_ALLOWED_RETURN_HOSTS on the grudge-identity-api Worker),
 * so sign-in completes where the game is served from a listed host.
 */
export const ID = 'https://id.grudge-studio.com';
const KEY = 'grudge_auth_token';

export interface AuthUser { id?: string; grudgeId?: string; username?: string; displayName?: string; name?: string; [k: string]: unknown }
interface ShimAuth { enabled(): boolean; signedIn(): boolean; name(): string; signIn(): void; signOut(): void }

const token = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };

/** Display name for the console header — exported for tests. */
export function displayName(u: AuthUser | null, fallback = ''): string {
  return String((u && (u.displayName || u.username || u.name || u.grudgeId)) || fallback || '');
}

export function installAuth() {
  const W = window as any;
  let user: AuthUser | null = null;
  const shim = (): ShimAuth | null => (W.grudgeAuth && typeof W.grudgeAuth.signIn === 'function' ? W.grudgeAuth : null);

  async function me(): Promise<AuthUser | null> {
    const t = token(); if (!t) return null;
    const r = await fetch(ID + '/api/auth/me', { headers: { Authorization: 'Bearer ' + t } });
    if (r.status === 401) return null;
    if (!r.ok) throw new Error('sign-in check failed (' + r.status + ')');
    const d = await r.json(); user = (d.user || d) as AuthUser; return user;
  }

  const api = {
    /** the signed-in account as far as it is known ({ name } until me() has run), or null */
    user: (): AuthUser | null => (token() ? user || { name: shim()?.name() || '' } : null),
    token: () => token() || null,
    signedIn: () => !!token(),
    available: () => !!shim()?.enabled(),
    me,
    /** goes to Grudge ID and comes back signed in (the page reloads) */
    login() { const s = shim(); if (!s) throw new Error('sign-in is not available here'); s.signIn(); return true; },
    /** signs out everywhere in this browser (the page reloads) */
    logout() { const s = shim(); if (s) s.signOut(); else { try { localStorage.removeItem(KEY); } catch { /* */ } location.reload(); } return true; },
    onChange(_f: (u: AuthUser | null) => void) { return () => {}; }, // sign-in and sign-out reload the page
  };
  W.GG_AUTH = api;
  return api;
}
