const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';
const ACCESS_TOKEN_STORAGE_KEY = 'kbs_access_token';

let inMemoryAccessToken: string | null = null;
let refreshPromise: Promise<boolean> | null = null;

export function getAccessToken(): string | null {
  if (inMemoryAccessToken) return inMemoryAccessToken;
  if (typeof window === 'undefined') return null;
  try {
    const stored = window.sessionStorage.getItem(ACCESS_TOKEN_STORAGE_KEY)?.trim() ?? '';
    inMemoryAccessToken = stored || null;
    return inMemoryAccessToken;
  } catch {
    return null;
  }
}

export function setAccessToken(token: string | null | undefined) {
  const normalized = typeof token === 'string' && token.trim().length > 0 ? token.trim() : null;
  inMemoryAccessToken = normalized;
  if (typeof window === 'undefined') return;
  try {
    if (normalized) {
      window.sessionStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, normalized);
    } else {
      window.sessionStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors in restricted contexts
  }
}

export function clearAccessToken() {
  setAccessToken(null);
}

export async function refreshAccessToken(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = fetch(`${API}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    })
      .then(async (r) => {
        if (!r.ok) {
          clearAccessToken();
          return false;
        }
        const data = (await r.json().catch(() => null)) as { accessToken?: string } | null;
        if (data?.accessToken) {
          setAccessToken(data.accessToken);
        }
        return true;
      })
      .catch(() => {
        clearAccessToken();
        return false;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

export async function apiFetch(path: string, init?: RequestInit, loginRedirect?: string) {
  const exec = () => {
    const headers = new Headers(init?.headers);
    if (!(init?.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const token = getAccessToken();
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    return fetch(`${API}${path}`, {
      ...init,
      credentials: 'include',
      headers,
    });
  };

  let res = await exec();
  if (res.status === 401) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      res = await exec();
    }
  }
  if (res.status === 401) {
    clearAccessToken();
    if (loginRedirect) window.location.assign(loginRedirect);
    throw new Error('Phiên đăng nhập đã hết hạn.');
  }
  return res;
}

export function optionalAuthFetch(path: string, init?: RequestInit): Promise<Response> {
  if (getAccessToken()) return apiFetch(path, init);
  return fetch(`${API}${path}`, {
    ...init,
    credentials: 'include',
  });
}
