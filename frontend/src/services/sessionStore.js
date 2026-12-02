import { ApiError } from './ApiError.js';
import { readProfile } from './profileResponse.js';

export const sessionStorageKey = 'coffee-zone-session-token';

function abortError() {
  return new DOMException('Request was cancelled.', 'AbortError');
}

function readUser(result) {
  return readProfile(result, { privateProfile: true });
}

export function createSessionStore({ client, authApi, usersApi, getStorage = () => globalThis.sessionStorage }) {
  let snapshot = { user: null, status: 'initializing', error: null, sessionRevision: 0 };
  const listeners = new Set();
  let token = null;
  let revision = 0;
  let operation = null;
  let sessionController = new AbortController();
  let initialization = null;
  let loginRequest = null;
  let initialized = false;
  let consumers = 0;
  let expiryTimer;
  let userVersion = 0;
  let profileUpdate = null;

  function publish(changes) {
    snapshot = { ...snapshot, ...changes };
    for (const listener of listeners) listener();
  }

  function storedToken() {
    try { return getStorage()?.getItem(sessionStorageKey) || null; } catch { return null; }
  }

  function persist(value) {
    try {
      if (value) getStorage()?.setItem(sessionStorageKey, value);
      else getStorage()?.removeItem(sessionStorageKey);
    } catch { /* Storage can be blocked; this visit still supports an in-memory session. */ }
  }

  function cancelWork() {
    revision++;
    clearTimeout(expiryTimer);
    operation?.abort();
    operation = null;
    sessionController.abort();
    sessionController = new AbortController();
    initialization = null;
    loginRequest = null;
    profileUpdate = null;
    userVersion++;
  }

  function logout(error = null) {
    cancelWork();
    token = null;
    persist(null);
    initialized = true;
    publish({ user: null, status: 'anonymous', error, sessionRevision: snapshot.sessionRevision + 1 });
  }

  function invalidate(error, requestToken) {
    if (token && token === requestToken && error.status === 401 && error.code === 'UNAUTHORIZED') {
      logout(new ApiError('Your session has expired. Please log in again.', { code: 'SESSION_EXPIRED' }));
    }
  }

  function connect() {
    client.setTokenProvider(() => token);
    client.setAuthSignalProvider(() => sessionController.signal);
    client.setAuthFailureHandler(invalidate);
  }

  function begin(signal) {
    cancelWork();
    operation = new AbortController();
    return { id: revision, signal: signal ? AbortSignal.any([signal, operation.signal]) : operation.signal };
  }

  function ensureCurrent(work) {
    if (work.id !== revision || work.signal.aborted) throw abortError();
  }

  function scheduleExpiry() {
    clearTimeout(expiryTimer);
    try {
      const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (!Number.isFinite(payload.exp)) return;
      const remaining = payload.exp * 1000 - Date.now();
      expiryTimer = setTimeout(() => {
        if (remaining > 2147483647) scheduleExpiry();
        else logout(new ApiError('Your session has expired. Please log in again.', { code: 'SESSION_EXPIRED' }));
      }, Math.max(0, Math.min(remaining, 2147483647)));
      expiryTimer.unref?.();
    } catch { /* The server validates JWTs. Decoding is used only for the expiry timer. */ }
  }

  function initialize({ retry = false } = {}) {
    connect();
    if (initialization) return initialization;
    if (initialized && !retry) return Promise.resolve(snapshot.user);
    const work = begin();
    token = token || storedToken();
    if (typeof token !== 'string' || !token.trim() || /\s/.test(token)) {
      token = null;
      persist(null);
      initialized = true;
      publish({ user: null, status: 'anonymous', error: null });
      return Promise.resolve(null);
    }
    publish({ user: null, status: 'initializing', error: null });
    initialization = (async () => {
      try {
        const user = readUser(await usersApi.getMe({ signal: work.signal }));
        ensureCurrent(work);
        initialized = true;
        publish({ user, status: 'authenticated', error: null });
        scheduleExpiry();
        return user;
      } catch (error) {
        if (work.id !== revision || work.signal.aborted || error.name === 'AbortError') return null;
        initialized = true;
        if (error.status === 401 && error.code === 'UNAUTHORIZED') logout();
        else publish({ user: null, status: 'unavailable', error: new ApiError(
          'We could not verify your session. Check your connection and try again.', { code: 'SESSION_UNAVAILABLE' },
        ) });
        return null;
      } finally {
        if (work.id === revision) initialization = null;
      }
    })();
    return initialization;
  }

  function login(credentials, { signal } = {}) {
    connect();
    if (loginRequest) return loginRequest;
    const work = begin(signal);
    token = null;
    persist(null);
    publish({ user: null, status: 'authenticating', error: null });
    loginRequest = (async () => {
      try {
        const result = await authApi.login({ email: credentials.email.trim(), password: credentials.password }, { signal: work.signal });
        ensureCurrent(work);
        const nextToken = result?.data?.token;
        if (typeof nextToken !== 'string' || !nextToken || /\s/.test(nextToken)) {
          throw new ApiError('The API returned an unexpected login response.', { code: 'INVALID_RESPONSE' });
        }
        token = nextToken;
        const user = readUser(await usersApi.getMe({ signal: work.signal }));
        ensureCurrent(work);
        persist(token);
        initialized = true;
        publish({ user, status: 'authenticated', error: null, sessionRevision: snapshot.sessionRevision + 1 });
        scheduleExpiry();
        return user;
      } catch (error) {
        if (work.id !== revision) throw abortError();
        token = null;
        persist(null);
        initialized = true;
        publish({ user: null, status: 'anonymous', error: null });
        if (work.signal.aborted || error.name === 'AbortError') throw abortError();
        throw error instanceof ApiError ? error : new ApiError('Unable to log in. Please try again.', { code: 'LOGIN_FAILED' });
      } finally {
        if (work.id === revision) loginRequest = null;
      }
    })();
    return loginRequest;
  }

  async function refreshUser({ signal } = {}) {
    if (profileUpdate) return profileUpdate;
    if (snapshot.status !== 'authenticated') throw new ApiError('Please log in to continue.', { code: 'AUTH_TOKEN_MISSING' });
    const id = revision;
    const version = userVersion;
    const combined = signal ? AbortSignal.any([signal, sessionController.signal]) : sessionController.signal;
    const user = readUser(await usersApi.getMe({ signal: combined }));
    if (id !== revision || combined.aborted) throw abortError();
    if (version === userVersion) publish({ user });
    return snapshot.user;
  }

  function updateUser(values, { signal } = {}) {
    if (profileUpdate) return profileUpdate;
    if (snapshot.status !== 'authenticated') return Promise.reject(new ApiError('Please log in to continue.', { code: 'AUTH_TOKEN_MISSING' }));
    const id = revision;
    userVersion++;
    const combined = signal ? AbortSignal.any([signal, sessionController.signal]) : sessionController.signal;
    profileUpdate = (async () => {
      try {
        const user = readUser(await usersApi.updateMe(values, { signal: combined }));
        if (id !== revision || combined.aborted) throw abortError();
        if (user.id !== snapshot.user.id) throw new ApiError('The API returned an unexpected account response.', { code: 'INVALID_RESPONSE' });
        userVersion++;
        publish({ user });
        return user;
      } finally {
        if (id === revision) profileUpdate = null;
      }
    })();
    return profileUpdate;
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    initialize,
    login,
    logout: () => logout(),
    refreshUser,
    updateUser,
    getCurrentUser: () => snapshot.user,
    mount() {
      consumers++;
      initialize();
      return () => {
        consumers--;
        // React StrictMode reconnects immediately; do not duplicate /me on that probe.
        queueMicrotask(() => {
          if (consumers) return;
          cancelWork();
          token = null;
          initialized = false;
          client.setTokenProvider(() => null);
          client.setAuthSignalProvider(() => undefined);
          client.setAuthFailureHandler(null);
        });
      };
    },
  };
}
