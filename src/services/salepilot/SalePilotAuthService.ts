import { CLIENT_ID, SALEPILOT_API, SALEPILOT_WEB, SCOPE } from './config';

/** The connection is over, or was never made. Only connecting again helps. */
export class NotConnectedError extends Error {
  constructor(message = 'Your SalePilot connection has ended. Connect again to carry on.') {
    super(message);
  }
}
/** No answer: whether the request was carried out is not known. */
export class UnreachableError extends Error {
  constructor() {
    super('SalePilot could not be reached. Check your internet connection.');
  }
}
/** SalePilot answered, and said no. */
export class SalePilotError extends Error {
  constructor(public status: number, message: string, public code?: string, public retryAfter?: number) {
    super(message);
  }
}

const PENDING_KEY = 'salepilot-connect';
const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

/**
 * OAuth 2.0 Authorization Code with PKCE.
 *
 * People sign in on SalePilot's own page, so this app never sees a password.
 * The access token lasts minutes and lives in this variable only: not in
 * localStorage, not in IndexedDB. The refresh token is an httpOnly cookie that
 * SalePilot sets and this code cannot read.
 */
let accessToken: { value: string; expiresAt: number } | null = null;
let refreshing: Promise<string> | null = null;

async function tokenRequest(body: Record<string, string>): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`${SALEPILOT_API}/oauth/token`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: CLIENT_ID, ...body }),
    });
  } catch {
    throw new UnreachableError();
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 400 || res.status === 401) throw new NotConnectedError(data.message);
  if (!res.ok || !data.access_token) throw new SalePilotError(res.status, data.message ?? 'SalePilot is not available right now. Try again shortly.');
  accessToken = { value: data.access_token, expiresAt: Date.now() + (data.expires_in - 30) * 1000 };
  return data.access_token;
}

export class SalePilotAuthService {
  /** Leaves for SalePilot's "allow this app?" page. `returnTo` comes back from finishConnect. */
  static async connect(returnTo: string): Promise<void> {
    const pending = { verifier: random(), state: random(), returnTo };
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pending.verifier));
    // One use, this tab only, worthless without the code that comes back.
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: CLIENT_ID,
      redirect_uri: `${window.location.origin}/`,
      scope: SCOPE,
      state: pending.state,
      code_challenge: base64url(new Uint8Array(digest)),
      code_challenge_method: 'S256',
    });
    window.location.assign(`${SALEPILOT_WEB}/connect?${query}`);
  }

  /** If SalePilot has just sent the user back, finish connecting. Null: an ordinary visit. */
  static async finishConnect(): Promise<{ returnTo: string; error?: string } | null> {
    const params = new URLSearchParams(window.location.search);
    const [code, state] = [params.get('code'), params.get('state')];
    if (!code || !state) return null;
    // Off the address bar and out of history before anything else.
    window.history.replaceState(null, '', window.location.pathname);
    const stored = sessionStorage.getItem(PENDING_KEY);
    sessionStorage.removeItem(PENDING_KEY);
    const pending = stored ? (JSON.parse(stored) as { verifier: string; state: string; returnTo: string }) : null;
    // An answer to a question this tab did not ask is not ours to accept.
    if (!pending || pending.state !== state) return { returnTo: '', error: 'That connection was not started here. Connect again.' };
    try {
      await tokenRequest({
        grant_type: 'authorization_code',
        code,
        code_verifier: pending.verifier,
        redirect_uri: `${window.location.origin}/`,
      });
      return { returnTo: pending.returnTo };
    } catch (e) {
      return { returnTo: pending.returnTo, error: (e as Error).message };
    }
  }

  private static async refresh(): Promise<string> {
    if (!refreshing) {
      const ask = () => tokenRequest({ grant_type: 'refresh_token' });
      // One tab at a time: the refresh token changes with every use.
      refreshing = (navigator.locks ? navigator.locks.request('salepilot-refresh', ask) : ask()).finally(() => {
        refreshing = null;
      }) as Promise<string>;
    }
    return refreshing;
  }

  static async disconnect(): Promise<void> {
    const token = accessToken?.value;
    try {
      await fetch(`${SALEPILOT_API}/oauth/revoke`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: '{}',
      });
    } catch {
      throw new UnreachableError();
    }
    accessToken = null;
  }

  /** A signed-in call. Renews the key when it runs out; never repeats anything else. */
  static async request<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    const send = async (token: string) => {
      try {
        return await fetch(`${SALEPILOT_API}${path}`, {
          method: init.method ?? 'GET',
          credentials: 'omit',
          headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
          body: init.body ? JSON.stringify(init.body) : undefined,
        });
      } catch {
        throw new UnreachableError();
      }
    };
    let res = await send(accessToken && accessToken.expiresAt > Date.now() ? accessToken.value : await this.refresh());
    // 401 means nothing was done, so this one is safe to send again.
    if (res.status === 401) res = await send(await this.refresh());
    if (res.status === 401) throw new NotConnectedError();
    let data: any;
    try {
      data = await res.json();
    } catch {
      // Cut off part-way: it may well have been carried out.
      if (res.ok) throw new UnreachableError();
      data = {};
    }
    if (!res.ok) {
      throw new SalePilotError(res.status, data.message ?? 'SalePilot is not available right now. Try again shortly.', data.code, Number(res.headers.get('Retry-After')) || undefined);
    }
    return data as T;
  }
}
