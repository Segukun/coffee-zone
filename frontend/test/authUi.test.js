import { after, afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

// Use actual JSX components through Vite and a DOM; all API calls stay mocked.
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/' });
const { window } = dom;
const { document, sessionStorage } = window;
window.scrollTo = () => {}; // jsdom has no layout; scrolling is verified in a real browser.
for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'sessionStorage']) {
  Object.defineProperty(globalThis, name, { configurable: true, value: dom.window[name] });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { act, createElement, StrictMode } = await import('react');
const { createRoot } = await import('react-dom/client');
const server = await createServer({ configFile: false, envDir: false, logLevel: 'silent', optimizeDeps: { noDiscovery: true, include: [] }, plugins: [react()], server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom' });
const { default: App } = await server.ssrLoadModule('/src/App.jsx');
const { sessionStorageKey } = await server.ssrLoadModule('/src/services/sessionStore.js');
const user = { id: 'isolated-ui-user', name: 'Session Tester', username: 'session_tester', email: 'session@example.test', avatar: '', bio: '' };
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });
let root;
let container;

beforeEach(() => {
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  container = document.getElementById('root');
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
});
after(async () => { await server.close(); dom.window.close(); });

async function mount(path = '/login', strict = false) {
  window.history.replaceState(null, '', path);
  await act(async () => root.render(createElement(strict ? StrictMode : 'div', null, createElement(App))));
}
async function fill(name, value) {
  const input = container.querySelector(`input[name="${name}"]`);
  assert.ok(input, `input ${name} exists`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
async function submit(times = 1) {
  await act(async () => {
    for (let count = 0; count < times; count++) container.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  });
}
async function click(text) {
  const button = [...container.querySelectorAll('button')].find(element => element.textContent === text);
  assert.ok(button, `button ${text} exists`);
  await act(async () => button.click());
}
async function loginFields() {
  await fill('email', ' session@example.test ');
  await fill('password', 'preserved password');
}
async function registerFields() {
  for (const [field, value] of Object.entries({ name: ' Session Tester ', username: ' session_tester ', email: 'session@example.test', password: 'preserved password', confirmPassword: 'preserved password' })) await fill(field, value);
}
function mockApi(context, implementation = url => url.endsWith('/auth/login')
  ? json({ data: { token: 'ui-fixture-token', user } }) : json({ data: { user } })) {
  return context.mock.method(globalThis, 'fetch', implementation);
}
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test('Login preserves the form, validates required fields and makes no request for invalid input', async context => {
  const fetch = mockApi(context);
  await mount();
  await submit();
  assert.match(container.textContent, /Enter your email address/);
  assert.match(container.textContent, /Enter your password/);
  assert.equal(document.activeElement.name, 'email');
  assert.equal(fetch.mock.callCount(), 0);
});

test('Login posts credentials once, waits for /me, then displays the real account on Home', async context => {
  const profile = deferred();
  const fetch = mockApi(context, url => url.endsWith('/auth/login') ? json({ data: { token: 'ui-fixture-token', user } }) : profile.promise);
  await mount();
  await loginFields();
  await submit(2);
  assert.equal(window.location.pathname, '/login');
  assert.ok(container.querySelector('button[type="submit"]').disabled);
  assert.equal(container.querySelector('form').getAttribute('aria-busy'), 'true');
  assert.equal(fetch.mock.calls.filter(call => call.arguments[0].endsWith('/auth/login')).length, 1);
  assert.deepEqual(JSON.parse(fetch.mock.calls[0].arguments[1].body), { email: 'session@example.test', password: 'preserved password' });
  await act(async () => profile.resolve(json({ data: { user } })));
  assert.equal(window.location.pathname, '/');
  assert.match(container.querySelector('.user-placeholder').textContent, /Session Tester/);
  assert.equal(sessionStorage.getItem(sessionStorageKey), 'ui-fixture-token');
});

for (const [status, code, message, expected] of [
  [401, 'INVALID_CREDENTIALS', 'Invalid email or password.', /Invalid email or password/],
  [429, 'RATE_LIMIT_EXCEEDED', 'Too many requests.', /Try again in 45 seconds/],
  [500, 'INTERNAL_SERVER_ERROR', 'private stack internals', /unexpected server error/],
]) {
  test(`Login renders safe HTTP ${status} feedback and stays on Login`, async context => {
    mockApi(context, () => json({ error: { code, message } }, status, { 'Retry-After': '45' }));
    await mount();
    await loginFields();
    await submit();
    assert.equal(window.location.pathname, '/login');
    assert.match(container.querySelector('[role="alert"]').textContent, expected);
    assert.doesNotMatch(container.textContent, /private stack internals/);
    assert.equal(container.querySelector('button[type="submit"]').disabled, false);
  });
}

test('Login network failure shows connection feedback and permits another attempt', async context => {
  mockApi(context, () => { throw new TypeError('private network details'); });
  await mount();
  await loginFields();
  await submit();
  assert.match(container.querySelector('[role="alert"]').textContent, /Check your connection/);
  assert.equal(container.querySelector('button[type="submit"]').disabled, false);
});

test('Login associates server validation with the first invalid field', async context => {
  mockApi(context, () => json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid input.', details: [{ field: 'email', message: 'Use a valid email.' }] } }, 400));
  await mount();
  await loginFields();
  await submit();
  assert.equal(document.activeElement.name, 'email');
  assert.equal(container.querySelector('[name="email"]').getAttribute('aria-invalid'), 'true');
  assert.match(container.textContent, /Use a valid email/);
});

test('Sign Up keeps its request body, duplicate prevention and successful navigation to Login without a JWT', async context => {
  const response = deferred();
  const fetch = mockApi(context, () => response.promise);
  await mount('/register');
  await registerFields();
  await submit(2);
  assert.ok(container.querySelector('button[type="submit"]').disabled);
  assert.equal(fetch.mock.callCount(), 1);
  const [url, request] = fetch.mock.calls[0].arguments;
  assert.ok(url.endsWith('/auth/register'));
  assert.equal(request.headers.has('Authorization'), false);
  assert.deepEqual(JSON.parse(request.body), { name: 'Session Tester', username: 'session_tester', email: user.email, password: 'preserved password' });
  await act(async () => response.resolve(json({ data: { user } }, 201)));
  assert.equal(window.location.pathname, '/login');
  assert.equal(sessionStorage.getItem(sessionStorageKey), null);
  assert.equal(fetch.mock.callCount(), 1);
});

for (const field of ['email', 'username']) {
  test(`Sign Up displays duplicate ${field} feedback without clearing other fields`, async context => {
    mockApi(context, () => json({ error: { code: 'DUPLICATE_KEY', message: 'A record with these details already exists.', details: [{ field, message: 'Already in use.' }] } }, 409));
    await mount('/register');
    await registerFields();
    await submit();
    assert.equal(window.location.pathname, '/register');
    assert.equal(document.activeElement.name, field);
    assert.equal(container.querySelector(`[name="${field}"]`).getAttribute('aria-invalid'), 'true');
    assert.equal(container.querySelector('[name="name"]').value, ' Session Tester ');
  });
}

test('Sign Up handles duplicate responses with no details and malformed success envelopes', async context => {
  let malformed = false;
  mockApi(context, () => malformed ? json({ data: {} }, 201) : json({ error: { code: 'DUPLICATE_KEY', message: 'Email or username is already in use.' } }, 409));
  await mount('/register');
  await registerFields();
  await submit();
  assert.match(container.querySelector('[role="alert"]').textContent, /Email or username is already in use/);
  malformed = true;
  await submit();
  assert.match(container.querySelector('[role="alert"]').textContent, /unexpected registration response/);
  assert.equal(window.location.pathname, '/register');
});

test('Sign Up enforces Unicode length, UTF-8 byte limits and confirmation before sending', async context => {
  const fetch = mockApi(context);
  await mount('/register');
  await registerFields();
  await fill('password', '😀'.repeat(19));
  await fill('confirmPassword', '😀'.repeat(19));
  await submit();
  assert.match(container.textContent, /72 UTF-8 bytes/);
  await fill('password', 'short');
  await fill('confirmPassword', 'different');
  await submit();
  assert.match(container.textContent, /at least 8 characters/);
  assert.match(container.textContent, /Passwords do not match/);
  assert.equal(fetch.mock.callCount(), 0);
});

for (const path of ['/profile', '/settings']) {
  test(`anonymous ${path} redirects to Login`, async context => {
    const fetch = mockApi(context);
    await mount(path);
    assert.equal(window.location.pathname, '/login');
    assert.equal(fetch.mock.callCount(), 0);
  });
}

test('Home and post threads remain public', async context => {
  const fetch = mockApi(context);
  await mount('/');
  assert.equal(window.location.pathname, '/');
  assert.ok(container.querySelector('.create-post'));
  const thread = container.querySelector('a[href^="/posts/"]');
  assert.ok(thread);
  await act(async () => thread.click());
  assert.ok(window.location.pathname.startsWith('/posts/'));
  assert.equal(fetch.mock.callCount(), 0);
});

test('private restoration waits for validation, survives StrictMode once and redirects authenticated guest routes to Home', async context => {
  sessionStorage.setItem(sessionStorageKey, 'saved-ui-token');
  const response = deferred();
  const fetch = mockApi(context, () => response.promise);
  await mount('/settings', true);
  assert.equal(window.location.pathname, '/settings');
  assert.match(container.textContent, /Checking your session/);
  assert.equal(fetch.mock.callCount(), 1);
  await act(async () => response.resolve(json({ data: { user } })));
  assert.equal(window.location.pathname, '/settings');
  assert.match(container.textContent, /Appearance/);
  const home = container.querySelector('a[href="/"]');
  await act(async () => home.click());
  await act(async () => {
    window.history.pushState(null, '', '/login');
    window.dispatchEvent(new window.PopStateEvent('popstate'));
  });
  assert.equal(window.location.pathname, '/');
  assert.equal(fetch.mock.callCount(), 1);
});

test('an expired stored session clears storage and redirects a private route', async context => {
  sessionStorage.setItem(sessionStorageKey, 'expired-ui-token');
  mockApi(context, () => json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } }, 401));
  await mount('/profile');
  assert.equal(window.location.pathname, '/login');
  assert.equal(sessionStorage.getItem(sessionStorageKey), null);
  assert.match(container.querySelector('[role="alert"]').textContent, /session has expired/);
});

test('temporary restoration failure stays on the private route, keeps the token and offers retry', async context => {
  sessionStorage.setItem(sessionStorageKey, 'saved-ui-token');
  let online = false;
  mockApi(context, () => { if (!online) throw new TypeError('offline'); return json({ data: { user } }); });
  await mount('/settings');
  assert.equal(window.location.pathname, '/settings');
  assert.match(container.textContent, /Unable to verify/);
  assert.equal(sessionStorage.getItem(sessionStorageKey), 'saved-ui-token');
  online = true;
  await click('Try again');
  assert.match(container.textContent, /Appearance/);
});

test('Logout clears the token and local drafts/content, and prevents Back from revealing private screens', async context => {
  mockApi(context);
  sessionStorage.setItem(sessionStorageKey, 'saved-ui-token');
  await mount('/');
  const composer = container.querySelector('textarea');
  assert.ok(composer);
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(composer, 'content from the previous session');
    composer.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await submit();
  assert.match(container.querySelector('.post-list').textContent, /content from the previous session/);
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(composer, 'private draft');
    composer.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  await click('Logout');
  assert.equal(sessionStorage.getItem(sessionStorageKey), null);
  assert.equal(container.querySelector('textarea').value, '');
  assert.doesNotMatch(container.textContent, /content from the previous session/);
  assert.equal(container.querySelector('.user-placeholder'), null);
  await act(async () => {
    window.history.pushState(null, '', '/profile');
    window.dispatchEvent(new window.PopStateEvent('popstate'));
  });
  assert.equal(window.location.pathname, '/login');
});

test('navigating away cancels Sign Up and ignores a late success', async context => {
  const response = deferred();
  const fetch = mockApi(context, () => response.promise);
  await mount('/register');
  await registerFields();
  await submit();
  await act(async () => container.querySelector('.auth-switch a').click());
  assert.equal(fetch.mock.calls[0].arguments[1].signal.aborted, true);
  await act(async () => response.resolve(json({ data: { user } }, 201)));
  assert.equal(window.location.pathname, '/login');
  assert.equal(sessionStorage.getItem(sessionStorageKey), null);
});
