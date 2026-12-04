import { resolveApiBaseUrl } from './baseUrl.js';

// Path B default: relative /api on the Firebase Hosting origin.
// Local Vite → Spring Boot: set VITE_API_URL=http://localhost:8080 in .env.local (gitignored).
const API_BASE = resolveApiBaseUrl(import.meta.env.VITE_API_URL);
const SESSION_KEY = 'nesthub_tenant_session';

export async function api(path, options = {}) {
  const session = getSession();
  // The initial workspace read fans out to several database queries and can
  // exceed three seconds on a cold API start. Give that read room to finish;
  // keep short deadlines for interactive writes and smaller endpoints.
  const timeout = path === '/api/operations' || path.startsWith('/api/operations?') ? 10000 : 3000;
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    signal: options.signal || AbortSignal.timeout(timeout),
    headers: {
      'Content-Type': 'application/json',
      ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}),
      ...(options.headers || {}),
    },
  }).catch(error => { throw new Error(error.name==='TimeoutError'?'The connection is taking too long. Please try again.':'Unable to connect. Check your internet connection and try again.'); });
  let body = null;
  try { body = await res.json(); } catch { /* no body */ }
  if (!res.ok) {
    throw new Error(body?.error || 'Unexpected server error. Please try again.');
  }
  return body;
}

// NOTE: Storing the session token in sessionStorage means any script running on
// this page (e.g. via an XSS bug) can read it. The real fix is an httpOnly
// cookie issued by the backend — that can't be done from the frontend alone.
// Until the backend supports that, keep this as the single choke point for
// reading/writing the session so swapping the storage strategy later only
// means editing this file.
export function saveSession(result) {
  if (!result || typeof result !== 'object') return;
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(result));
}

export function getSession() {
  const raw = sessionStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    sessionStorage.removeItem(SESSION_KEY);
    return null;
  }
}

export function clearSession() {
  sessionStorage.removeItem(SESSION_KEY);
}

export async function logout() {
  try { await api('/api/auth/logout', { method: 'POST', body: '{}' }); }
  finally { clearSession(); }
}

// Basic shared input guards used across the auth forms.
export function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((value || '').trim());
}

export function isValidKenyanPhone(value) {
  // Accepts 07XXXXXXXX, 01XXXXXXXX, or +2547XXXXXXXX / +2541XXXXXXXX
  return /^(?:\+254|0)(7|1)\d{8}$/.test((value || '').trim());
}

export { resolveApiBaseUrl };
