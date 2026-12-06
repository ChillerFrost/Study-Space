// Browser-side helper for calling the Study-Space server (server/index.js).
// Vite proxies /api to the server in development, so these are same-origin requests.
import { sessionToken } from '../lib/session.js';
import { settingsHeaders } from '../lib/settings.js';

export class NotConnectedError extends Error {
  constructor(message = 'Service is not connected.', status = null) {
    super(message);
    this.name = 'NotConnectedError';
    this.status = status;
  }
}

// 401 from the server: not signed in, or the session expired.
export class AuthError extends Error {
  constructor(message = 'Sign in again to continue.') {
    super(message);
    this.name = 'AuthError';
  }
}

// The request took longer than its `timeout` and was cancelled.
export class TimeoutError extends Error {
  constructor(message = 'The request timed out.') {
    super(message);
    this.name = 'TimeoutError';
  }
}

// Resolves to { ai, canvas, database } booleans, plus `providers`: which AI providers the
// server's .env sets up ({ spark, openai, anthropic, customKeyBaseUrl }), `keysEditable` (whether
// this browser may set keys from Settings), and `canvasBaseUrl`, the .env Canvas
// address ('' when unset). All false/empty if the server isn't running.
export async function fetchConnectionStatus() {
  try {
    const { ai, canvas, database, providers, canvasBaseUrl, keysEditable } = await apiRequest('/health');
    return {
      ai: Boolean(ai),
      canvas: Boolean(canvas),
      database: Boolean(database),
      providers: {
        spark: Boolean(providers?.spark),
        openai: Boolean(providers?.openai),
        anthropic: Boolean(providers?.anthropic),
        customKeyBaseUrl: typeof providers?.customKeyBaseUrl === 'string' ? providers.customKeyBaseUrl : '',
      },
      canvasBaseUrl: typeof canvasBaseUrl === 'string' ? canvasBaseUrl : '',
      keysEditable: Boolean(keysEditable),
    };
  } catch {
    return { ai: false, canvas: false, database: false, providers: {}, canvasBaseUrl: '', keysEditable: false };
  }
}

// Writes API keys into the server's .env (only allowed on the computer running the server).
// `updates` is { OPENAI_API_KEY?, ANTHROPIC_API_KEY?, CUSTOM_LLM_BASE_URL?, CUSTOM_LLM_API_KEY? };
// '' removes one. The keys are never sent back.
export function saveServerKeys(updates) {
  return apiRequest('/server-keys', { method: 'PUT', body: updates });
}

// `headers` adds to or replaces the saved-settings headers for this one request.
// `timeout` (ms) cancels the request and throws TimeoutError when the server is too slow.
// `signal` lets the caller cancel it too (an AbortError is thrown then).
export async function apiRequest(
  path,
  { method = 'GET', body, headers: extraHeaders, timeout, signal } = {},
) {
  const headers = { ...settingsHeaders(), ...extraHeaders };
  const token = sessionToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';

  const controller = new AbortController();
  let timedOut = false;
  const timer = timeout
    ? setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeout)
    : null;
  const onCallerAbort = () => controller.abort();
  signal?.addEventListener('abort', onCallerAbort);

  let res;
  let data;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    data = res.status === 204 ? null : await res.json().catch(() => null);
  } catch (error) {
    if (timedOut) throw new TimeoutError();
    if (error?.name === 'AbortError') throw error;
    // Network failure: the API server isn't running.
    throw new NotConnectedError('Study-Space server is not running.');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onCallerAbort);
  }
  // An abort while reading the body is swallowed by .catch above.
  if (timedOut) throw new TimeoutError();
  if (signal?.aborted) throw new DOMException('Request cancelled.', 'AbortError');

  if (res.status === 204) return null;
  // 503 = server is up but the provider isn't configured. Vite's proxy answers 500/502/504
  // with an empty body when the API server is down, which also means "not connected".
  if (res.status === 503 || (!res.ok && data === null)) {
    throw new NotConnectedError(data?.error, res.status);
  }
  if (res.status === 401) throw new AuthError(data?.error);
  if (!res.ok) {
    const error = new Error(data?.error || `Request failed (${res.status})`);
    error.status = res.status;
    throw error;
  }
  return data;
}
