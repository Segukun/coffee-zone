import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiClient } from '../src/services/apiClient.js';
import { createAuthApi } from '../src/services/authApi.js';
import { createUsersApi } from '../src/services/usersApi.js';
import { createSessionStore, sessionStorageKey } from '../src/services/sessionStore.js';
import { authRouteDecision } from '../src/routes/authRouteDecision.js';

const user = { id: 'test-account', name: 'Test Person', username: 'test_person', email: 'person@example.test', bio: '', avatar: '' };
const credentials = { email: ' person@example.test ', password: ' example password ' };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const unauthorized = () => json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } }, 401);
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
function setup(fetchImpl, savedToken) {
  const values = new Map(savedToken ? [[sessionStorageKey, savedToken]] : []);
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
  const calls = [];
  const client = createApiClient({ baseUrl: 'https://api.example.test/api', fetchImpl: async (...args) => { calls.push(args); return fetchImpl(...args); } });
  const store = createSessionStore({ client, authApi: createAuthApi(client), usersApi: createUsersApi(client), getStorage: () => storage });
  return { client, store, values, calls };
}
const loginResponse = () => json({ data: { token: 'fixture-token', user } });
const normalResponse = url => url.endsWith('/auth/login') ? loginResponse() : json({ data: { user } });

test('initialization without a stored token performs no HTTP request', async () => {
  const { store, calls } = setup(normalResponse);
  await store.initialize();
  assert.equal(store.getSnapshot().status, 'anonymous');
  assert.equal(calls.length, 0);
});

test('successful login uses the actual envelope, then verifies /me before authenticating or persisting', async () => {
  const profile = deferred();
  const { store, calls, values } = setup(url => url.endsWith('/auth/login') ? loginResponse() : profile.promise);
  await store.initialize();
  const request = store.login(credentials);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(store.getSnapshot().status, 'authenticating');
  assert.equal(store.getSnapshot().user, null);
  assert.equal(values.size, 0);
  assert.equal(calls[0][1].headers.has('Authorization'), false);
  assert.deepEqual(JSON.parse(calls[0][1].body), { email: credentials.email.trim(), password: credentials.password });
  assert.equal(calls[1][0], 'https://api.example.test/api/users/me');
  assert.equal(calls[1][1].headers.get('Authorization'), 'Bearer fixture-token');
  profile.resolve(json({ data: { user } }));
  assert.deepEqual(await request, user);
  assert.equal(store.getSnapshot().status, 'authenticated');
  assert.equal(values.get(sessionStorageKey), 'fixture-token');
  assert.equal(Object.hasOwn(store.getSnapshot(), 'token'), false);
});

for (const [status, code] of [[401, 'INVALID_CREDENTIALS'], [400, 'VALIDATION_ERROR'], [429, 'RATE_LIMIT_EXCEEDED'], [500, 'INTERNAL_SERVER_ERROR']]) {
  test(`login HTTP ${status} remains anonymous without persisting credentials`, async () => {
    const { store, values } = setup(() => json({ error: { code, message: 'Please try again.' } }, status));
    await assert.rejects(store.login(credentials), error => error.status === status && error.code === code);
    assert.equal(store.getSnapshot().status, 'anonymous');
    assert.equal(store.getSnapshot().user, null);
    assert.equal(values.size, 0);
  });
}

test('a network failure during login is not presented as invalid credentials', async () => {
  const { store } = setup(() => { throw new Error('private transport internals'); });
  await assert.rejects(store.login(credentials), { code: 'NETWORK_ERROR', status: null });
  assert.equal(store.getSnapshot().status, 'anonymous');
});

test('profile failure after successful login never establishes a partial session', async () => {
  const { store, values } = setup(url => url.endsWith('/auth/login') ? loginResponse() : unauthorized());
  await assert.rejects(store.login(credentials), { name: 'AbortError' });
  assert.equal(store.getSnapshot().status, 'anonymous');
  assert.equal(values.size, 0);
});

for (const result of [{ data: {} }, { data: { token: 'invalid token' } }, null]) {
  test(`malformed login response ${JSON.stringify(result)} cannot authenticate`, async () => {
    const { store, calls } = setup(() => json(result));
    await assert.rejects(store.login(credentials), { code: 'INVALID_RESPONSE' });
    assert.equal(store.getSnapshot().status, 'anonymous');
    assert.equal(calls.length, 1);
  });
}

test('malformed /me and extra sensitive fields never become account state', async () => {
  const broken = setup(() => json({ data: { user: { id: 'only-an-id' } } }), 'fixture-token');
  await broken.store.initialize();
  assert.equal(broken.store.getSnapshot().status, 'unavailable');
  const valid = setup(() => json({ data: { user: { ...user, passwordHash: 'must-not-be-stored', token: 'must-not-be-stored' } } }), 'fixture-token');
  await valid.store.initialize();
  assert.deepEqual(valid.store.getSnapshot().user, user);
});

test('simultaneous initialization and subsequent calls share one /me request', async () => {
  const response = deferred();
  const { store, calls } = setup(() => response.promise, 'saved-token');
  const first = store.initialize();
  assert.equal(store.initialize(), first);
  response.resolve(json({ data: { user } }));
  await first;
  await store.initialize();
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].headers.get('Authorization'), 'Bearer saved-token');
  assert.equal(store.getSnapshot().status, 'authenticated');
});

test('StrictMode mount-cleanup-mount does not duplicate restoration', async () => {
  const response = deferred();
  const { store, calls } = setup(() => response.promise, 'saved-token');
  const release = store.mount();
  release();
  const secondRelease = store.mount();
  await Promise.resolve();
  response.resolve(json({ data: { user } }));
  await store.initialize();
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].signal.aborted, false);
  secondRelease();
  await Promise.resolve();
});

for (const [reason, savedToken] of [
  ['invalid', 'malformed-fixture-token'],
  ['expired', 'fixture.' + btoa(JSON.stringify({ exp: 1 })) + '.signature'],
  ['deleted account', 'deleted-account-fixture-token'],
]) {
  test(`${reason} restored session is cleared after authenticated UNAUTHORIZED`, async () => {
    const { store, values } = setup(unauthorized, savedToken);
    await store.initialize();
    assert.equal(store.getSnapshot().status, 'anonymous');
    assert.equal(store.getSnapshot().user, null);
    assert.equal(values.size, 0);
  });
}

test('verified sessions expire locally and remove the persisted token at JWT exp', async context => {
  context.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000000 });
  const expiring = 'fixture.' + btoa(JSON.stringify({ exp: 1002 })) + '.signature';
  const { store, values } = setup(() => json({ data: { user } }), expiring);
  await store.initialize();
  assert.equal(store.getSnapshot().status, 'authenticated');
  context.mock.timers.tick(2000);
  assert.equal(store.getSnapshot().status, 'anonymous');
  assert.equal(values.size, 0);
  assert.equal(store.getSnapshot().error.code, 'SESSION_EXPIRED');
});

test('a stale private 401 from the previous session cannot log out a new session', async () => {
  const response = deferred();
  let pending = false;
  const { store, client } = setup(url => pending && url.endsWith('/private-fixture') ? response.promise : normalResponse(url));
  await store.login(credentials);
  pending = true;
  const stale = client.get('/private-fixture', { auth: true });
  const settled = stale.catch(error => error);
  await new Promise(resolve => setImmediate(resolve));
  store.logout();
  await store.login(credentials);
  response.resolve(unauthorized());
  assert.equal((await settled).name, 'AbortError');
  assert.equal(store.getSnapshot().status, 'authenticated');
});

test('temporary initialization failure retains the token and supports an explicit retry', async () => {
  let online = false;
  const { store, values, calls } = setup(() => {
    if (!online) throw new TypeError('fetch failed');
    return json({ data: { user } });
  }, 'saved-token');
  await store.initialize();
  assert.equal(store.getSnapshot().status, 'unavailable');
  assert.equal(values.get(sessionStorageKey), 'saved-token');
  await store.initialize();
  assert.equal(calls.length, 1);
  online = true;
  await store.initialize({ retry: true });
  assert.equal(store.getSnapshot().status, 'authenticated');
  assert.equal(calls.length, 2);
});

test('storage access denied still supports an in-memory login and logout', async () => {
  const client = createApiClient({ fetchImpl: normalResponse });
  const store = createSessionStore({ client, authApi: createAuthApi(client), usersApi: createUsersApi(client), getStorage() { throw new Error('blocked'); } });
  await store.initialize();
  await store.login(credentials);
  assert.equal(store.getSnapshot().status, 'authenticated');
  store.logout();
  assert.equal(store.getSnapshot().status, 'anonymous');
});

test('simultaneous login submissions share exactly one authentication request', async () => {
  const response = deferred();
  const { store, calls } = setup(url => url.endsWith('/auth/login') ? response.promise : json({ data: { user } }));
  const first = store.login(credentials);
  const second = store.login(credentials);
  assert.equal(first, second);
  response.resolve(loginResponse());
  await first;
  assert.equal(calls.filter(([url]) => url.endsWith('/auth/login')).length, 1);
});

for (const phase of ['login', 'restoration', 'profile after login']) {
  test(`logout defeats a stale ${phase} response even if fetch ignores AbortSignal`, async () => {
    const response = deferred();
    const { store, values } = setup(url => phase === 'profile after login' && url.endsWith('/auth/login') ? loginResponse() : response.promise,
      phase === 'restoration' ? 'saved-token' : undefined);
    const request = phase === 'restoration' ? store.initialize() : store.login(credentials);
    const settled = request.catch(error => error);
    await new Promise(resolve => setImmediate(resolve));
    store.logout();
    const revision = store.getSnapshot().sessionRevision;
    response.resolve(phase === 'login' ? loginResponse() : json({ data: { user } }));
    await settled;
    assert.equal(store.getSnapshot().status, 'anonymous');
    assert.equal(store.getSnapshot().user, null);
    assert.equal(store.getSnapshot().sessionRevision, revision);
    assert.equal(values.size, 0);
  });
}

test('caller cancellation prevents an in-flight login from establishing a session', async () => {
  const response = deferred();
  const { store, values } = setup(() => response.promise);
  const controller = new AbortController();
  const request = store.login(credentials, { signal: controller.signal });
  controller.abort();
  response.resolve(loginResponse());
  await assert.rejects(request, { name: 'AbortError' });
  assert.equal(store.getSnapshot().status, 'anonymous');
  assert.equal(values.size, 0);
});

test('logout cancels every private request, clears account/cache revision, and disconnects the token', async () => {
  const pending = deferred();
  let delayed = false;
  const { store, client, values, calls } = setup(url => delayed ? pending.promise : normalResponse(url));
  await store.login(credentials);
  const revision = store.getSnapshot().sessionRevision;
  delayed = true;
  const request = client.get('/private-fixture', { auth: true });
  await new Promise(resolve => setImmediate(resolve));
  store.logout();
  assert.equal(calls.at(-1)[1].signal.aborted, true);
  pending.resolve(json({ data: { secret: 'old-account-data' } }));
  await assert.rejects(request, { name: 'AbortError' });
  assert.equal(values.size, 0);
  assert.equal(store.getSnapshot().sessionRevision, revision + 1);
  await assert.rejects(client.get('/users/me', { auth: true }), { code: 'AUTH_TOKEN_MISSING' });
});

test('public login 401 and incorrect current password 401 preserve an established session', async () => {
  let code = null;
  const { store, client } = setup(url => code ? json({ error: { code, message: 'Try again.' } }, 401) : normalResponse(url));
  await store.login(credentials);
  code = 'INVALID_CREDENTIALS';
  await assert.rejects(client.post('/auth/login', credentials), { code });
  code = 'INVALID_CURRENT_PASSWORD';
  await assert.rejects(client.patch('/users/me/password', {}, { auth: true }), { code });
  assert.equal(store.getSnapshot().status, 'authenticated');
  code = 'UNAUTHORIZED';
  await assert.rejects(client.get('/users/me', { auth: true }), { code });
  assert.equal(store.getSnapshot().status, 'anonymous');
});

test('user refresh updates the account but cannot restore it after logout', async () => {
  let response;
  const { store } = setup(url => response ? response.promise : normalResponse(url));
  await store.login(credentials);
  response = deferred();
  const request = store.refreshUser();
  response.resolve(json({ data: { user: { ...user, name: 'Updated Name' } } }));
  await request;
  assert.equal(store.getSnapshot().user.name, 'Updated Name');
  response = deferred();
  const stale = store.refreshUser();
  store.logout();
  response.resolve(json({ data: { user } }));
  await assert.rejects(stale, { name: 'AbortError' });
  assert.equal(store.getSnapshot().user, null);
});

for (const status of ['initializing', 'unavailable', 'authenticating', 'anonymous', 'authenticated']) {
  test(`route decisions for ${status} avoid premature private navigation`, () => {
    assert.equal(authRouteDecision(status, 'private'), status === 'authenticated' ? 'allow' : status === 'anonymous' ? 'login' : 'wait');
    assert.equal(authRouteDecision(status, 'guest'), status === 'authenticated' ? 'home' : ['initializing', 'unavailable'].includes(status) ? 'wait' : 'allow');
  });
}

test('profile updates publish the real response to subscribers without another /me or JWT change', async () => {
  const patch = deferred();
  const { store, calls, values } = setup((url, request) => request.method === 'PATCH' ? patch.promise : json({ data: { user } }), 'saved-token');
  await store.initialize();
  let observed;
  const unsubscribe = store.subscribe(() => { observed = store.getSnapshot().user; });
  const first = store.updateUser({ name: 'Updated Account' });
  const second = store.updateUser({ name: 'Updated Account' });
  assert.equal(first, second);
  const refreshDuringUpdate = store.refreshUser();
  patch.resolve(json({ data: { user: { ...user, name: 'Updated Account' } } }));
  const updated = await first;
  assert.deepEqual(await refreshDuringUpdate, updated);
  assert.equal(observed.name, 'Updated Account');
  assert.equal(calls.length, 2);
  assert.equal(calls[1][1].method, 'PATCH');
  assert.equal(values.get(sessionStorageKey), 'saved-token');
  unsubscribe();
});

test('duplicate profile update errors retain the account and permit a corrected retry', async () => {
  let conflict = true;
  const { store } = setup((url, request) => request.method !== 'PATCH' ? json({ data: { user } })
    : conflict ? json({ error: { code: 'DUPLICATE_KEY', message: 'Username is already in use.' } }, 409)
      : json({ data: { user: { ...user, username: 'new_username' } } }), 'saved-token');
  await store.initialize();
  await assert.rejects(store.updateUser({ username: 'occupied' }), { code: 'DUPLICATE_KEY' });
  assert.deepEqual(store.getSnapshot().user, user);
  conflict = false;
  await store.updateUser({ username: 'new_username' });
  assert.equal(store.getSnapshot().user.username, 'new_username');
});

test('a refresh started before PATCH cannot overwrite the confirmed account update', async () => {
  const staleProfile = deferred();
  let delay = false;
  const { store } = setup((url, request) => request.method === 'PATCH'
    ? json({ data: { user: { ...user, bio: 'Confirmed biography' } } })
    : delay ? staleProfile.promise : json({ data: { user } }), 'saved-token');
  await store.initialize();
  delay = true;
  const refresh = store.refreshUser();
  await store.updateUser({ bio: 'Confirmed biography' });
  staleProfile.resolve(json({ data: { user } }));
  assert.equal((await refresh).bio, 'Confirmed biography');
  assert.equal(store.getSnapshot().user.bio, 'Confirmed biography');
});

test('logout cancels profile writes and their late results cannot change a subsequent session', async () => {
  const patch = deferred();
  const { store } = setup((url, request) => request.method === 'PATCH' ? patch.promise : normalResponse(url), 'saved-token');
  await store.initialize();
  const updating = store.updateUser({ name: 'Old Session Update' });
  const outcome = updating.catch(error => error);
  await new Promise(resolve => setImmediate(resolve));
  store.logout();
  await store.login(credentials);
  patch.resolve(json({ data: { user: { ...user, name: 'Old Session Update' } } }));
  assert.equal((await outcome).name, 'AbortError');
  assert.equal(store.getSnapshot().user.name, user.name);
});

test('malformed profile responses and a different account ID never replace the session account', async () => {
  let wrongAccount = false;
  const { store } = setup((url, request) => request.method !== 'PATCH' ? json({ data: { user } })
    : json({ data: { user: wrongAccount ? { ...user, id: 'different-account' } : { id: user.id } } }), 'saved-token');
  await store.initialize();
  await assert.rejects(store.updateUser({ name: 'Update' }), { code: 'INVALID_RESPONSE' });
  assert.deepEqual(store.getSnapshot().user, user);
  wrongAccount = true;
  await assert.rejects(store.updateUser({ name: 'Update' }), { code: 'INVALID_RESPONSE' });
  assert.deepEqual(store.getSnapshot().user, user);
});

test('anonymous profile updates are rejected locally', async () => {
  const { store, calls } = setup(normalResponse);
  await store.initialize();
  await assert.rejects(store.updateUser({ name: 'Update' }), { code: 'AUTH_TOKEN_MISSING' });
  assert.equal(calls.length, 0);
});
