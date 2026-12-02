import { after, afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { createPublicationFixture, isPublicationUrl, rawPost, rawComment, apiFailure } from '../test-support/publicationFixtures.js';

// Use actual JSX components through Vite and a DOM; all API calls stay mocked.
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost:5173/' });
const { window } = dom;
const { document, sessionStorage } = window;
window.scrollTo = () => {}; // jsdom has no layout; scrolling is verified in a real browser.
// jsdom omits the native modal API. Focus trapping and top-layer rendering require browser QA.
window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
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
  const input = container.querySelector(`input[name="${name}"], textarea[name="${name}"]`);
  assert.ok(input, `input ${name} exists`);
  await act(async () => {
    const prototype = input.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(input, value);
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
  // Session/profile assertions count account requests; content traffic has its own contract fixture.
  const accountFetch = context.mock.fn(implementation);
  const publications = createPublicationFixture({ user, initialPosts: [rawPost({ author: { id: 'other-author', name: 'Public Author', username: 'public_author', avatar: '' } })] });
  context.mock.method(globalThis, 'fetch', (url, request) => isPublicationUrl(url) ? publications.fetchImpl(url, request) : accountFetch(url, request));
  return accountFetch;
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
  assert.equal(container.querySelector('.create-post'), null);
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

test('Logout clears token, drafts and ownership controls while public publications remain readable', async context => {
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
  assert.equal(container.querySelector('textarea'), null);
  assert.equal(container.querySelector('.post-options'), null);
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

const otherUser = { id: 'another-account', name: 'Public Person', username: 'public_person', bio: 'Public biography', avatar: '', createdAt: '2026-11-27T00:00:00.000Z' };
async function navigate(path) {
  await act(async () => {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new window.PopStateEvent('popstate'));
  });
}
function restoreSession() { sessionStorage.setItem(sessionStorageKey, 'saved-ui-token'); }

test('own profile reuses /me session data, with no mock content, fake counts or duplicate request', async context => {
  const fetch = mockApi(context);
  restoreSession();
  await mount('/profile');
  assert.equal(container.querySelector('.profile-page-header h1').textContent, user.name);
  assert.equal(container.querySelector('.profile-username').textContent, '@' + user.username);
  assert.ok([...container.querySelectorAll('button')].some(button => button.textContent === 'Edit Profile'));
  assert.equal(container.querySelector('.profile-stats'), null);
  assert.equal(container.querySelector('.profile-posts .post-list'), null);
  assert.doesNotMatch(container.querySelector('.profile-overview').textContent, /Alex Morgan|Followers|Following/);
  assert.match(container.querySelector('.profile-preview-note').textContent, /no publications yet/);
  assert.equal(fetch.mock.callCount(), 1);
  assert.ok(fetch.mock.calls[0].arguments[0].endsWith('/users/me'));
  await navigate('/profile/' + user.username.toUpperCase());
  assert.equal(fetch.mock.callCount(), 1);
});

test('public profiles are readable without JWT and do not expose editing or private fields', async context => {
  const fetch = mockApi(context, () => json({ data: { user: { ...otherUser, email: 'should-not-display@example.test', updatedAt: 'private-date' } } }));
  await mount('/profile/public_person');
  assert.match(container.querySelector('.profile-overview').textContent, /Public Person/);
  assert.match(container.querySelector('.profile-bio').textContent, /Public biography/);
  assert.match(container.querySelector('.profile-metadata').textContent, /November 2026/);
  assert.equal(container.querySelector('.profile-edit'), null);
  assert.doesNotMatch(container.textContent, /should-not-display|private-date/);
  assert.equal(fetch.mock.callCount(), 1);
  assert.ok(fetch.mock.calls[0].arguments[0].endsWith('/users/public_person'));
  assert.equal(fetch.mock.calls[0].arguments[1].headers.has('Authorization'), false);
});

test('authenticated visitors cannot edit another public profile', async context => {
  mockApi(context, url => json({ data: { user: url.endsWith('/users/me') ? user : otherUser } }));
  restoreSession();
  await mount('/profile/public_person');
  assert.equal(container.querySelector('.profile-edit'), null);
  assert.match(container.querySelector('.user-placeholder').textContent, /Session Tester/);
  assert.match(container.querySelector('.profile-page-header').textContent, /Public Person/);
});

test('profile loading and navigation cancel stale requests without displaying the previous user', async context => {
  const first = deferred();
  const second = deferred();
  const fetch = mockApi(context, url => url.endsWith('/first_person') ? first.promise : second.promise);
  await mount('/profile/first_person');
  assert.match(container.textContent, /Loading profile/);
  await navigate('/profile/second_person');
  assert.equal(fetch.mock.calls[0].arguments[1].signal.aborted, true);
  await act(async () => second.resolve(json({ data: { user: { ...otherUser, name: 'Second Person', username: 'second_person' } } })));
  await act(async () => first.resolve(json({ data: { user: { ...otherUser, name: 'First Person', username: 'first_person' } } })));
  assert.equal(container.querySelector('.profile-page-header h1').textContent, 'Second Person');
  assert.doesNotMatch(container.querySelector('.profile-overview').textContent, /First Person/);
});

test('missing public profiles show a distinct not-found state', async context => {
  mockApi(context, () => json({ error: { code: 'USER_NOT_FOUND', message: 'Profile not found.' } }, 404));
  await mount('/profile/missing_person');
  assert.match(container.textContent, /Profile not found/);
  assert.equal(container.querySelector('.profile-overview'), null);
  assert.doesNotMatch(container.textContent, /No posts yet/);
});

test('profile network failures support an explicit retry without a fake empty profile', async context => {
  let online = false;
  mockApi(context, () => { if (!online) throw new TypeError('offline'); return json({ data: { user: otherUser } }); });
  await mount('/profile/public_person');
  assert.match(container.textContent, /Unable to load profile/);
  assert.equal(container.querySelector('.profile-overview'), null);
  online = true;
  await click('Try again');
  assert.equal(container.querySelector('.profile-page-header h1').textContent, otherUser.name);
});

test('empty bio/avatar and legacy absent or invalid dates display safe fallbacks', async context => {
  mockApi(context, () => json({ data: { user: { id: otherUser.id, name: otherUser.name, username: otherUser.username, createdAt: 'invalid-date' } } }));
  await mount('/profile/public_person');
  assert.equal(container.querySelector('.profile-bio'), null);
  assert.equal(container.querySelector('.profile-toolbar .avatar').textContent, 'PP');
  assert.equal(container.querySelector('.profile-metadata time'), null);
});

test('failed avatar images fall back to initials', async context => {
  mockApi(context, () => json({ data: { user: { ...otherUser, avatar: 'https://example.test/missing.png' } } }));
  await mount('/profile/public_person');
  await act(async () => container.querySelector('.profile-toolbar img').dispatchEvent(new window.Event('error')));
  assert.equal(container.querySelector('.profile-toolbar .avatar').textContent, 'PP');
});

test('own profile edit sends changed supported fields once and synchronizes Profile, Sidebar and composer', async context => {
  let account = { ...user };
  const response = deferred();
  const fetch = mockApi(context, (url, request) => request.method === 'PATCH' ? response.promise : json({ data: { user: account } }));
  restoreSession();
  await mount('/profile');
  await click('Edit Profile');
  assert.equal(container.querySelector('[name="location"]'), null);
  assert.equal(container.querySelector('input[type="file"]'), null);
  assert.ok(container.querySelector('[aria-label="Change profile banner"]').disabled);
  assert.ok(container.querySelector('[aria-label="Upload profile photo"]').disabled);
  await fill('name', ' Updated Person ');
  await fill('bio', ' New biography ');
  await fill('avatar', 'https://example.test/new-avatar.png');
  await submit(2);
  assert.ok(container.querySelector('.edit-profile-submit').disabled);
  const patches = fetch.mock.calls.filter(call => call.arguments[1].method === 'PATCH');
  assert.equal(patches.length, 1);
  assert.deepEqual(JSON.parse(patches[0].arguments[1].body), { name: 'Updated Person', bio: 'New biography', avatar: 'https://example.test/new-avatar.png' });
  assert.equal(patches[0].arguments[1].headers.get('Authorization'), 'Bearer saved-ui-token');
  account = { ...account, name: 'Updated Person', bio: 'New biography', avatar: 'https://example.test/new-avatar.png' };
  await act(async () => response.resolve(json({ data: { user: account } })));
  assert.equal(container.querySelector('dialog'), null);
  assert.equal(container.querySelector('.profile-page-header h1').textContent, account.name);
  assert.match(container.querySelector('.user-placeholder').textContent, /Updated Person/);
  assert.equal(fetch.mock.callCount(), 2);
  await navigate('/');
  assert.equal(container.querySelector('.create-post > .avatar img').getAttribute('src'), account.avatar);
  await fill('content', 'local identity synchronization');
  await submit();
  assert.match(container.querySelector('.post-list li').textContent, /Updated Person/);
});

test('username changes redirect an own public URL without fetching the obsolete username', async context => {
  const fetch = mockApi(context, (url, request) => json({ data: { user: request.method === 'PATCH' ? { ...user, username: 'renamed_person' } : user } }));
  restoreSession();
  await mount('/profile/' + user.username);
  await click('Edit Profile');
  await fill('username', 'renamed_person');
  await submit();
  assert.equal(window.location.pathname, '/profile/renamed_person');
  assert.equal(container.querySelector('.profile-username').textContent, '@renamed_person');
  assert.match(container.querySelector('.user-placeholder').textContent, /renamed_person/);
  assert.deepEqual(fetch.mock.calls.map(call => [new URL(call.arguments[0]).pathname, call.arguments[1].method]), [['/api/users/me', 'GET'], ['/api/users/me', 'PATCH']]);
});

test('unchanged profile forms do not send an empty PATCH', async context => {
  const fetch = mockApi(context);
  restoreSession();
  await mount('/profile');
  await click('Edit Profile');
  await submit();
  assert.match(container.querySelector('.edit-profile-notice').textContent, /No changes to save/);
  assert.equal(fetch.mock.callCount(), 1);
  await click('Cancel');
  assert.equal(container.querySelector('dialog'), null);
});

test('duplicate usernames without details keep the edit modal open with field feedback', async context => {
  mockApi(context, (url, request) => request.method === 'PATCH'
    ? json({ error: { code: 'DUPLICATE_KEY', message: 'Username is already in use.' } }, 409) : json({ data: { user } }));
  restoreSession();
  await mount('/profile');
  await click('Edit Profile');
  await fill('username', 'occupied_name');
  await submit();
  assert.ok(container.querySelector('dialog[open]'));
  assert.equal(container.querySelector('[name="username"]').getAttribute('aria-invalid'), 'true');
  assert.equal(document.activeElement.name, 'username');
  assert.equal(container.querySelector('[name="username"]').value, 'occupied_name');
  assert.match(container.querySelector('.user-placeholder').textContent, /session_tester/);
});

test('profile validation associates server details and keeps the draft for recovery', async context => {
  mockApi(context, (url, request) => request.method === 'PATCH'
    ? json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid profile.', details: [{ field: 'bio', message: 'Bio rejected.' }] } }, 400)
    : json({ data: { user } }));
  restoreSession();
  await mount('/profile');
  await click('Edit Profile');
  await fill('bio', 'draft biography');
  await submit();
  assert.equal(document.activeElement.name, 'bio');
  assert.match(container.querySelector('dialog').textContent, /Bio rejected/);
  assert.equal(container.querySelector('[name="bio"]').value, 'draft biography');
});

test('profile client validation rejects unsupported avatar URLs and invalid fields before PATCH', async context => {
  const fetch = mockApi(context);
  restoreSession();
  await mount('/profile');
  await click('Edit Profile');
  await fill('name', 'x');
  await fill('username', '@invalid');
  await fill('bio', 'x'.repeat(501));
  await fill('avatar', 'javascript:alert(1)');
  assert.equal(container.querySelector('.edit-profile-photo img'), null);
  await submit();
  for (const field of ['name', 'username', 'bio', 'avatar']) assert.equal(container.querySelector('[name="' + field + '"]').getAttribute('aria-invalid'), 'true');
  assert.equal(fetch.mock.callCount(), 1);
});

test('profile cancellation aborts PATCH and ignores a late response', async context => {
  const response = deferred();
  const fetch = mockApi(context, (url, request) => request.method === 'PATCH' ? response.promise : json({ data: { user } }));
  restoreSession();
  await mount('/profile');
  await click('Edit Profile');
  await fill('name', 'Late Update');
  await submit();
  await click('Cancel');
  assert.equal(fetch.mock.calls.at(-1).arguments[1].signal.aborted, true);
  await act(async () => response.resolve(json({ data: { user: { ...user, name: 'Late Update' } } })));
  assert.equal(container.querySelector('.profile-page-header h1').textContent, user.name);
  assert.doesNotMatch(container.querySelector('.user-placeholder').textContent, /Late Update/);
});

async function passwordFields(currentPassword = ' old ', newPassword = ' new password ') {
  await fill('currentPassword', currentPassword);
  await fill('newPassword', newPassword);
  await fill('confirmPassword', newPassword);
}

test('password changes send the exact body once, clear secrets and keep the JWT session', async context => {
  const response = deferred();
  const fetch = mockApi(context, (url, request) => request.method === 'PATCH' ? response.promise : json({ data: { user } }));
  restoreSession();
  await mount('/settings');
  await click('Password');
  await passwordFields();
  await submit(2);
  const patches = fetch.mock.calls.filter(call => call.arguments[1].method === 'PATCH');
  assert.equal(patches.length, 1);
  assert.ok(patches[0].arguments[0].endsWith('/users/me/password'));
  assert.deepEqual(JSON.parse(patches[0].arguments[1].body), { currentPassword: ' old ', newPassword: ' new password ' });
  assert.ok(container.querySelector('.settings-submit').disabled);
  await act(async () => response.resolve(json({ data: { message: 'Password updated successfully' } })));
  assert.equal(sessionStorage.getItem(sessionStorageKey), 'saved-ui-token');
  assert.equal(window.location.pathname, '/settings');
  for (const name of ['currentPassword', 'newPassword', 'confirmPassword']) assert.equal(container.querySelector('[name="' + name + '"]').value, '');
  assert.match(container.querySelector('form[aria-label="Change password"] .settings-notice').textContent, /Password updated successfully. Your session remains active/);
});

test('incorrect current password is a field error without logging out', async context => {
  mockApi(context, (url, request) => request.method === 'PATCH'
    ? json({ error: { code: 'INVALID_CURRENT_PASSWORD', message: 'Current password is incorrect' } }, 401) : json({ data: { user } }));
  restoreSession();
  await mount('/settings');
  await click('Password');
  await passwordFields();
  await submit();
  assert.equal(document.activeElement.name, 'currentPassword');
  assert.equal(container.querySelector('[name="currentPassword"]').getAttribute('aria-invalid'), 'true');
  assert.equal(sessionStorage.getItem(sessionStorageKey), 'saved-ui-token');
  assert.equal(window.location.pathname, '/settings');
});

test('password confirmation and actual Unicode/byte policy are checked without HTTP writes', async context => {
  const fetch = mockApi(context);
  restoreSession();
  await mount('/settings');
  await click('Password');
  await passwordFields('old', 'abcdefgh');
  await fill('confirmPassword', 'mismatch');
  await submit();
  assert.match(container.textContent, /Passwords do not match/);
  await passwordFields('old', '😀'.repeat(19));
  await submit();
  assert.match(container.textContent, /72 UTF-8 bytes/);
  await passwordFields('same password', 'same password');
  await submit();
  assert.match(container.textContent, /differ from the current password/);
  assert.equal(fetch.mock.callCount(), 1);
});

test('leaving the password tab cancels pending work and discards the draft', async context => {
  const response = deferred();
  const fetch = mockApi(context, (url, request) => request.method === 'PATCH' ? response.promise : json({ data: { user } }));
  restoreSession();
  await mount('/settings');
  await click('Password');
  await passwordFields();
  await submit();
  await click('Appearance');
  assert.equal(fetch.mock.calls.at(-1).arguments[1].signal.aborted, true);
  await act(async () => response.resolve(json({ data: { message: 'Password updated successfully' } })));
  await click('Password');
  assert.equal(container.querySelector('[name="newPassword"]').value, '');
  assert.equal(container.querySelector('form[aria-label="Change password"] .settings-notice').textContent, '');
});

test('theme/font preferences remain independent of profile editing and logout', async context => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: window.localStorage });
  mockApi(context);
  restoreSession();
  await mount('/settings');
  await act(async () => container.querySelector('[name="theme"][value="light"]').click());
  await act(async () => container.querySelector('[name="fontSize"][value="large"]').click());
  assert.equal(window.localStorage.getItem('coffee-zone-theme'), 'light');
  assert.equal(window.localStorage.getItem('coffee-zone-font-size'), 'large');
  await click('Logout');
  assert.equal(document.documentElement.dataset.theme, 'light');
  assert.equal(document.documentElement.dataset.fontSize, 'large');
  assert.equal(window.localStorage.getItem('coffee-zone-theme'), 'light');
  window.localStorage.clear();
});

function mockPublicationApp(context, { posts = [rawPost({ author: { ...user } })], comments = [], intercept } = {}) {
  const fixture = createPublicationFixture({ user, initialPosts: posts, initialComments: comments });
  const fetch = context.mock.method(globalThis, 'fetch', (url, request) => isPublicationUrl(url)
    ? intercept ? intercept(url, request, fixture) : fixture.fetchImpl(url, request)
    : json({ data: { user } }));
  return { fixture, fetch };
}
async function authenticatedHome() { restoreSession(); await mount('/'); }

test('real feed renders loading, then the server order, with no preview posts', async context => {
  const response = deferred();
  mockPublicationApp(context, { intercept: () => response.promise });
  await mount('/');
  assert.match(container.textContent, /Loading publications/);
  assert.doesNotMatch(container.textContent, /Alex Morgan|Local demo/);
  await act(async () => response.resolve(json({ data: { posts: [rawPost({ content: 'First from server' }), rawPost({ id: '200000000000000000000002', content: 'Second from server' })], pagination: { page: 1, limit: 20, hasMore: false } } })));
  assert.deepEqual([...container.querySelectorAll('.post-content')].map(element => element.textContent), ['First from server', 'Second from server']);
});

test('feed distinguishes empty results from network errors and recovers on retry', async context => {
  let online = false;
  mockPublicationApp(context, { posts: [], intercept: (url, request, fixture) => { if (!online) throw new TypeError('offline'); return fixture.fetchImpl(url, request); } });
  await mount('/');
  assert.match(container.querySelector('[role="alert"]').textContent, /Check your connection/);
  assert.doesNotMatch(container.textContent, /No posts yet/);
  online = true;
  await click('Try again');
  assert.match(container.textContent, /No posts yet/);
});

test('Load More deduplicates page overlap and blocks simultaneous requests', async context => {
  const response = deferred();
  const one = rawPost(), two = rawPost({ id: '200000000000000000000002' }), three = rawPost({ id: '200000000000000000000003' });
  const { fetch } = mockPublicationApp(context, { intercept: url => new URL(url).searchParams.get('page') === '1'
    ? json({ data: { posts: [three, two], pagination: { page: 1, limit: 20, hasMore: true } } }) : response.promise });
  await mount('/');
  await act(async () => { const button = [...container.querySelectorAll('button')].find(item => item.textContent === 'Load More'); button.click(); button.click(); });
  assert.equal(fetch.mock.calls.filter(call => new URL(call.arguments[0]).searchParams.get('page') === '2').length, 1);
  await act(async () => response.resolve(json({ data: { posts: [two, one], pagination: { page: 2, limit: 20, hasMore: false } } })));
  assert.equal(container.querySelectorAll('.post-card').length, 3);
  assert.equal([...container.querySelectorAll('button')].some(button => button.textContent === 'Load More'), false);
});

test('authenticated feed uses JWT, guests keep reads public and cannot mutate', async context => {
  const { fetch } = mockPublicationApp(context);
  await authenticatedHome();
  assert.equal(fetch.mock.calls.find(call => new URL(call.arguments[0]).pathname === '/api/posts').arguments[1].headers.get('Authorization'), 'Bearer saved-ui-token');
  await click('Logout');
  assert.equal(container.querySelector('form[aria-label="Create a post"]'), null);
  assert.ok(container.querySelector('button[aria-label="0 likes"]').disabled);
  assert.equal(fetch.mock.calls.at(-1).arguments[1].headers.has('Authorization'), false);
});


test('CreatePost preserves code and renders submitted HTML as inert text', async context => {
  const { fetch } = mockPublicationApp(context, { posts: [] });
  await authenticatedHome();
  await act(async () => container.querySelector('[aria-label="Show code snippet editor"]').click());
  const code = '  <script>window.fakeInjected = true;</script>\n\tcode();';
  await fill('content', '<img src=x onerror="window.fakeInjected=true">');
  await fill('code', code);
  await submit(2);
  const sent = fetch.mock.calls.filter(call => call.arguments[1].method === 'POST');
  assert.equal(sent.length, 1);
  assert.deepEqual(JSON.parse(sent[0].arguments[1].body), { content: '<img src=x onerror="window.fakeInjected=true">', codeSnippet: code, language: 'JavaScript' });
  assert.equal(container.querySelector('.post-snippet code').textContent, code);
  assert.equal(container.querySelector('.post-content img'), null);
  assert.equal(container.querySelector('.post-card script'), null);
  assert.equal(window.fakeInjected, undefined);
  assert.equal(container.querySelector('[name="content"]').value, '');
  assert.equal(container.querySelector('[name="code"]').value, '');
  assert.match(container.textContent, /Post published successfully/);
});

test('CreatePost rejects whitespace and lengths, preserves failed drafts and supports code-only posts', async context => {
  let failed = true;
  const { fetch } = mockPublicationApp(context, { posts: [], intercept: (url, request, fixture) => {
    if (request.method === 'POST' && failed) throw new TypeError('offline');
    return fixture.fetchImpl(url, request);
  } });
  await authenticatedHome();
  await submit();
  assert.match(container.textContent, /Add text or a code snippet/);
  await fill('content', 'x'.repeat(1001));
  await submit();
  assert.match(container.textContent, /1000 characters/);
  assert.equal(fetch.mock.calls.filter(call => call.arguments[1].method === 'POST').length, 0);
  await fill('content', 'Preserved draft');
  await submit();
  assert.equal(container.querySelector('[name="content"]').value, 'Preserved draft');
  assert.match(container.querySelector('.create-post-notice').textContent, /Check your connection/);
  failed = false;
  await fill('content', '');
  await act(async () => container.querySelector('[aria-label="Show code snippet editor"]').click());
  await fill('code', '   ');
  await act(async () => container.querySelector('[aria-label="Hide code snippet editor"]').click());
  await submit();
  assert.ok(container.querySelector('[aria-label="Hide code snippet editor"]'));
  assert.match(container.textContent, /Code must contain more than whitespace/);
  await fill('code', '  codeOnly();\n');
  await submit();
  assert.equal(container.querySelector('.post-snippet code').textContent, '  codeOnly();\n');
});

test('unsupported post editing and attachments are absent from active controls', async context => {
  mockPublicationApp(context);
  await authenticatedHome();
  assert.ok(container.querySelector('[aria-label="Attach files (not supported)"]').disabled);
  assert.equal(container.querySelector('input[type="file"]'), null);
  assert.equal([...container.querySelectorAll('button')].some(button => button.textContent === 'Edit post'), false);
});

test('post deletion asks for confirmation, handles 204 and synchronizes the profile list', async context => {
  let confirmed = false;
  context.mock.method(window, 'confirm', () => confirmed);
  const { fetch } = mockPublicationApp(context);
  await authenticatedHome();
  await click('Delete post');
  assert.equal(container.querySelectorAll('.post-card').length, 1);
  assert.equal(fetch.mock.calls.filter(call => call.arguments[1].method === 'DELETE').length, 0);
  confirmed = true;
  await click('Delete post');
  assert.equal(container.querySelectorAll('.post-card').length, 0);
  await navigate('/profile');
  assert.match(container.textContent, /no publications yet/);
  assert.equal(fetch.mock.calls.filter(call => call.arguments[1].method === 'DELETE').length, 1);
});

test('only the authenticated author sees post deletion controls', async context => {
  mockPublicationApp(context, { posts: [rawPost({ author: null }), rawPost({ id: '200000000000000000000002', author: { id: 'another-user', name: 'Another Author', username: 'another_author', avatar: '' } })] });
  await authenticatedHome();
  assert.equal(container.querySelector('.post-options'), null);
  assert.match(container.querySelector('.post-list').textContent, /Deleted user/);
});

test('like and unlike use server responses and keep repeated views synchronized', async context => {
  const { fetch } = mockPublicationApp(context);
  await authenticatedHome();
  await act(async () => container.querySelector('[aria-label="0 likes"]').click());
  assert.equal(container.querySelector('[aria-label="1 likes"]').getAttribute('aria-pressed'), 'true');
  await navigate('/profile');
  assert.equal(container.querySelector('[aria-label="1 likes"]').getAttribute('aria-pressed'), 'true');
  await act(async () => container.querySelector('[aria-label="1 likes"]').click());
  await navigate('/');
  assert.equal(container.querySelector('[aria-label="0 likes"]').getAttribute('aria-pressed'), 'false');
  assert.deepEqual(fetch.mock.calls.filter(call => call.arguments[0].endsWith('/like')).map(call => call.arguments[1].method), ['PUT', 'DELETE']);
});

test('failed and overlapping like attempts never corrupt the visible count', async context => {
  const response = deferred();
  const { fetch } = mockPublicationApp(context, { intercept: (url, request, fixture) => request.method === 'PUT' ? response.promise : fixture.fetchImpl(url, request) });
  await authenticatedHome();
  await act(async () => { const button = container.querySelector('[aria-label="0 likes"]'); button.click(); button.click(); });
  assert.ok(container.querySelector('[aria-label="0 likes"]').disabled);
  assert.equal(fetch.mock.calls.filter(call => call.arguments[1].method === 'PUT').length, 1);
  assert.equal(container.querySelector('[aria-label="0 likes"]').getAttribute('aria-busy'), 'true');
  assert.match(container.querySelector('.post-card').textContent, /Updating like/);
  await act(async () => response.resolve(apiFailure(500, 'INTERNAL_SERVER_ERROR')));
  assert.equal(container.querySelector('[aria-label="0 likes"]').getAttribute('aria-pressed'), 'false');
  assert.equal(container.querySelector('[aria-label="0 likes"]').disabled, false);
  assert.equal(container.querySelector('[aria-label="0 likes"]').getAttribute('aria-busy'), 'false');
  assert.match(container.querySelector('.post-card [role="alert"]').textContent, /unexpected server error/);
});

test('comments load only on opening a post, use flat ordering and display server counters', async context => {
  const post = rawPost({ commentsCount: 9 });
  const { fetch } = mockPublicationApp(context, { posts: [post], comments: [rawComment({ author: null })] });
  await mount('/');
  assert.equal(fetch.mock.calls.filter(call => call.arguments[0].includes('/comments')).length, 0);
  await act(async () => container.querySelector('a[aria-label^="View 9 comments"]').click());
  assert.equal(container.querySelector('.thread-comments-header span').textContent, '9');
  assert.match(container.querySelector('.comment-card').textContent, /Deleted user/);
  assert.equal(container.querySelector('.comment-card .post-actions'), null);
  assert.equal(container.querySelector('form[aria-label="Add a comment"]'), null);
  assert.equal(fetch.mock.calls.filter(call => call.arguments[0].includes('/comments')).length, 1);
});

test('comment creation sends only content, preserves failed input and refreshes authoritative counters', async context => {
  let fail = true;
  const { fetch } = mockPublicationApp(context, { intercept: (url, request, fixture) => {
    if (request.method === 'POST' && url.endsWith('/comments') && fail) return apiFailure(400, 'VALIDATION_ERROR', 'Comment was rejected.');
    return fixture.fetchImpl(url, request);
  } });
  restoreSession();
  await mount('/posts/' + rawPost().id);
  await fill('content', '  Preserved comment  ');
  await submit();
  assert.equal(container.querySelector('[name="content"]').value, '  Preserved comment  ');
  fail = false;
  await submit(2);
  assert.equal(container.querySelector('[name="content"]').value, '');
  assert.equal(container.querySelector('.thread-comments-header span').textContent, '1');
  assert.match(container.querySelector('.comment-card').textContent, /Preserved comment/);
  assert.deepEqual(JSON.parse(fetch.mock.calls.filter(call => call.arguments[1].method === 'POST').at(-1).arguments[1].body), { content: 'Preserved comment' });
  assert.equal(fetch.mock.calls.filter(call => call.arguments[1].method === 'POST').length, 2);
  await navigate('/');
  assert.ok(container.querySelector('a[aria-label^="View 1 comments"]'));
});

test('comment validation blocks blank and overlong content without sending attachments', async context => {
  const { fetch } = mockPublicationApp(context);
  restoreSession();
  await mount('/posts/' + rawPost().id);
  await submit();
  assert.match(container.textContent, /Write a comment before replying/);
  await fill('content', 'x'.repeat(501));
  await submit();
  assert.match(container.textContent, /500 characters/);
  assert.equal(fetch.mock.calls.filter(call => call.arguments[1].method === 'POST').length, 0);
  assert.equal(container.querySelector('input[type="file"]'), null);
});

test('comment deletion is author-only, confirmed and updates the post counter after 204', async context => {
  context.mock.method(window, 'confirm', () => true);
  const ownerComment = rawComment({ author: { ...user } });
  const otherComment = rawComment({ id: '300000000000000000000002', author: { ...user, id: 'someone-else', name: 'Someone Else' } });
  mockPublicationApp(context, { posts: [rawPost({ commentsCount: 2 })], comments: [ownerComment, otherComment] });
  restoreSession();
  await mount('/posts/' + rawPost().id);
  assert.equal([...container.querySelectorAll('button')].filter(button => button.textContent === 'Delete comment').length, 1);
  await click('Delete comment');
  assert.equal(container.querySelectorAll('.comment-card').length, 1);
  assert.equal(container.querySelector('.thread-comments-header span').textContent, '1');
  assert.match(container.querySelector('.comment-card').textContent, /Someone Else/);
});

test('a committed comment with failed count refresh is not retried as another POST', async context => {
  let saved = false, failCount = true;
  const { fetch } = mockPublicationApp(context, { intercept: async (url, request, fixture) => {
    if (saved && failCount && request.method === 'GET' && new URL(url).pathname === '/api/posts/' + rawPost().id) return apiFailure(500, 'INTERNAL_SERVER_ERROR');
    const result = await fixture.fetchImpl(url, request);
    if (request.method === 'POST') saved = true;
    return result;
  } });
  restoreSession();
  await mount('/posts/' + rawPost().id);
  await fill('content', 'Saved exactly once');
  await submit();
  assert.match(container.textContent, /change was saved, but the comment count/);
  assert.equal(container.querySelector('[name="content"]').value, '');
  assert.match(container.querySelector('.comment-card').textContent, /Saved exactly once/);
  failCount = false;
  await click('Refresh count');
  assert.equal(container.querySelector('.thread-comments-header span').textContent, '1');
  assert.equal(fetch.mock.calls.filter(call => call.arguments[1].method === 'POST').length, 1);
});

test('missing post detail shows a not-found state without loading comments', async context => {
  const { fetch } = mockPublicationApp(context, { posts: [] });
  await mount('/posts/' + rawPost().id);
  assert.match(container.textContent, /Post not found/);
  assert.equal(fetch.mock.calls.filter(call => call.arguments[0].includes('/comments')).length, 0);
});

test('an authenticated API 401 invalidates the session and reloads the public feed without JWT', async context => {
  mockPublicationApp(context, { intercept: (url, request, fixture) => request.method === 'PUT' ? apiFailure(401, 'UNAUTHORIZED') : fixture.fetchImpl(url, request) });
  await authenticatedHome();
  await act(async () => container.querySelector('[aria-label="0 likes"]').click());
  assert.equal(sessionStorage.getItem(sessionStorageKey), null);
  assert.equal(container.querySelector('form[aria-label="Create a post"]'), null);
  assert.ok(container.querySelector('[aria-label="0 likes"]').disabled);
});

test('pending post deletion stays visible, announces progress and blocks conflicting controls', async context => {
  const response = deferred();
  context.mock.method(window, 'confirm', () => true);
  mockPublicationApp(context, { intercept: async (url, request, fixture) => {
    const result = await fixture.fetchImpl(url, request);
    if (request.method === 'DELETE' && !url.includes('/comments/')) await response.promise;
    return result;
  } });
  restoreSession();
  await mount('/posts/' + rawPost().id);
  await click('Delete post');
  assert.equal(container.querySelector('.thread-selected').getAttribute('aria-busy'), 'true');
  assert.match(container.querySelector('.thread-selected [role="status"]').textContent, /Deleting post/);
  assert.ok(container.querySelector('[aria-label="0 likes"]').disabled);
  const commentForm = container.querySelector('form[aria-label="Add a comment"]');
  assert.ok(commentForm.querySelector('[type="submit"]').disabled);
  assert.equal(commentForm.querySelector('[type="submit"]').textContent, 'Reply');
  assert.equal(container.querySelector('h1').textContent, 'Post');
  await act(async () => response.resolve());
  assert.match(container.textContent, /Post not found/);
});

test('comment deletion announces only the affected row and does not mislabel creation as pending', async context => {
  const response = deferred();
  context.mock.method(window, 'confirm', () => true);
  const comments = [rawComment({ author: { ...user }, content: 'First comment' }),
    rawComment({ id: '300000000000000000000002', author: { ...user }, content: 'Second comment' })];
  mockPublicationApp(context, { posts: [rawPost({ commentsCount: 2 })], comments, intercept: async (url, request, fixture) => {
    const result = await fixture.fetchImpl(url, request);
    if (request.method === 'DELETE' && url.includes('/comments/')) await response.promise;
    return result;
  } });
  restoreSession();
  await mount('/posts/' + rawPost().id);
  await fill('content', 'Draft kept while deleting');
  await click('Delete comment');
  const rows = container.querySelectorAll('.comment-card');
  assert.equal(rows[0].getAttribute('aria-busy'), 'true');
  assert.match(rows[0].textContent, /Deleting comment/);
  assert.equal(rows[1].getAttribute('aria-busy'), 'false');
  assert.doesNotMatch(rows[1].textContent, /Deleting comment/);
  const form = container.querySelector('form[aria-label="Add a comment"]');
  assert.equal(form.getAttribute('aria-busy'), 'false');
  assert.equal(form.querySelector('[type="submit"]').textContent, 'Reply');
  assert.ok(form.querySelector('[type="submit"]').disabled);
  assert.equal(form.querySelector('[name="content"]').value, 'Draft kept while deleting');
  await act(async () => response.resolve());
  assert.equal(container.querySelectorAll('.comment-card').length, 1);
  assert.equal(container.querySelector('.thread-comments-header span').textContent, '1');
  assert.equal(form.querySelector('[type="submit"]').disabled, false);
});

test('unexpected profile responses show a safe error and retry without invented profile data', async context => {
  let valid = false;
  mockApi(context, () => json(valid ? { data: { user: otherUser } } : { data: {} }));
  await mount('/profile/public_person');
  assert.match(container.querySelector('h1').textContent, /Unable to load profile/);
  assert.match(container.querySelector('[role="alert"]').textContent, /unexpected profile response/);
  assert.equal(container.querySelector('.profile-overview'), null);
  valid = true;
  await click('Try again');
  assert.equal(container.querySelector('.profile-page-header h1').textContent, otherUser.name);
});

test('settings keyboard tabs, both themes and all font sizes keep labels and focus relationships', async context => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: window.localStorage });
  mockApi(context);
  restoreSession();
  await mount('/settings');
  const appearance = [...container.querySelectorAll('[role="tab"]')].find(tab => tab.textContent === 'Appearance');
  await act(async () => {
    appearance.focus();
    appearance.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  });
  assert.equal(document.activeElement.textContent, 'Password');
  const panel = document.getElementById(document.activeElement.getAttribute('aria-controls'));
  assert.equal(panel.hidden, false);
  for (const field of panel.querySelectorAll('input')) assert.ok(field.labels.length > 0);
  await act(async () => document.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Home', bubbles: true })));
  assert.equal(document.activeElement.textContent, 'Appearance');
  for (const theme of ['dark', 'light']) {
    await act(async () => container.querySelector('[name="theme"][value="' + theme + '"]').click());
    assert.equal(document.documentElement.dataset.theme, theme);
  }
  for (const fontSize of ['small', 'medium', 'large']) {
    await act(async () => container.querySelector('[name="fontSize"][value="' + fontSize + '"]').click());
    assert.equal(document.documentElement.dataset.fontSize, fontSize);
  }
  window.localStorage.clear();
});

test('direct post navigation focuses the heading after async loading without stealing focus on likes', async context => {
  const response = deferred();
  mockPublicationApp(context, { intercept: (url, request, fixture) => request.method === 'GET' && new URL(url).pathname === '/api/posts/' + rawPost().id
    ? response.promise : fixture.fetchImpl(url, request) });
  restoreSession();
  await mount('/posts/' + rawPost().id);
  assert.match(container.textContent, /Loading publication/);
  await act(async () => response.resolve(json({ data: { post: rawPost() } })));
  assert.equal(document.activeElement.tagName, 'H1');
  assert.equal(document.activeElement.textContent, 'Post');
  const field = container.querySelector('[name="content"]');
  await act(async () => field.focus());
  await act(async () => container.querySelector('[aria-label="0 likes"]').click());
  assert.equal(document.activeElement, field);
});
