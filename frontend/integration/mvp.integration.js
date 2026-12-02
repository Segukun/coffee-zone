import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { createServer as createHttpServer } from 'node:http';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import viteConfig from '../vite.config.js';
import { createApiClient } from '../src/services/apiClient.js';
import { createAuthApi } from '../src/services/authApi.js';
import { createUsersApi } from '../src/services/usersApi.js';
import { createPostsApi } from '../src/services/postsApi.js';
import { createCommentsApi } from '../src/services/commentsApi.js';
import { createSessionStore, sessionStorageKey } from '../src/services/sessionStore.js';
import { createPublicationsStore } from '../src/services/publicationsStore.js';
import { authRouteDecision } from '../src/routes/authRouteDecision.js';

// Opt-in HTTP integration: requires npm ci in both modules, never loads either .env.
const backendRequire = createRequire(new URL('../../backend/package.json', import.meta.url));
const { MongoMemoryReplSet } = backendRequire('mongodb-memory-server');
const mongoose = backendRequire('mongoose');

test('complete frontend services against a real isolated backend and single-node replica set', { timeout: 180000 }, async context => {
  const database = 'cz_mvp_audit_' + randomUUID().replaceAll('-', '');
  const envKeys = ['NODE_ENV', 'JWT_SECRET', 'JWT_EXPIRES_IN', 'BCRYPT_ROUNDS', 'MONGODB_URI', 'MONGODB_TEST_URI', 'CORS_ORIGINS', 'PORT'];
  const originalEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  let mongo, http, vite, apiBase, frontendOrigin, owner, visitor, textPost, codePost, getSecurityConfig;
  let Comment;
  const actors = [];
  const originalPassword = 'IsolatedOriginal123!', changedPassword = 'IsolatedReplacement456!';
  const ownerEmail = 'owner-mvp@example.test', visitorEmail = 'visitor-mvp@example.test';
  const code = '  function example() {\n\treturn 42;\n}\n';
  const ownerStorage = new Map();

  context.after(async () => {
    for (const actor of actors) { actor.publications.dispose(); actor.session.logout(); }
    try {
      await vite?.close();
      if (http) await new Promise(resolve => http.close(resolve));
    } finally {
      try { await mongoose.disconnect(); await mongo?.stop(); }
      finally {
        for (const key of envKeys) {
          if (originalEnv[key] === undefined) delete process.env[key];
          else process.env[key] = originalEnv[key];
        }
      }
    }
  });

  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = randomBytes(48).toString('hex');
  process.env.JWT_EXPIRES_IN = '1h';
  process.env.BCRYPT_ROUNDS = '12';
  delete process.env.MONGODB_TEST_URI;
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1, ip: '127.0.0.1', storageEngine: 'wiredTiger' } });
  process.env.MONGODB_URI = mongo.getUri();
  await mongoose.connect(mongo.getUri(), { dbName: database });
  assert.equal(mongoose.connection.name, database);
  assert.ok(database.startsWith('cz_mvp_audit_') && database.length <= 63);

  http = createHttpServer();
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  process.env.PORT = String(http.address().port);
  apiBase = 'http://127.0.0.1:' + http.address().port + '/api';
  vite = await createViteServer({ ...viteConfig, root: fileURLToPath(new URL('../', import.meta.url)), configFile: false,
    envDir: false, logLevel: 'error', server: { ...viteConfig.server, host: '127.0.0.1', port: 0 },
    define: { 'import.meta.env.VITE_API_URL': JSON.stringify(apiBase) } });
  await vite.listen();
  frontendOrigin = 'http://127.0.0.1:' + vite.httpServer.address().port;
  // This narrowly scoped in-memory test origin never changes backend files or production configuration.
  process.env.CORS_ORIGINS = frontendOrigin;
  const { createApp } = await import('../../backend/src/app.js');
  const security = await import('../../backend/src/config/security.js');
  getSecurityConfig = security.getSecurityConfig;
  const config = security.validateStartupConfig(process.env);
  const { verifyTransactionSupport } = await import('../../backend/src/config/databaseTransactions.js');
  await verifyTransactionSupport();
  const { default: User } = await import('../../backend/src/models/User.js');
  const { default: Post } = await import('../../backend/src/models/Post.js');
  ({ default: Comment } = await import('../../backend/src/models/Comment.js'));
  await Promise.all([User.init(), Post.init(), Comment.init()]);
  http.on('request', createApp(config.security));

  function actor(values = new Map()) {
    const client = createApiClient({ baseUrl: apiBase });
    const auth = createAuthApi(client), users = createUsersApi(client), posts = createPostsApi(client), comments = createCommentsApi(client);
    const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
    const session = createSessionStore({ client, authApi: auth, usersApi: users, getStorage: () => storage });
    const publications = createPublicationsStore({ postsApi: posts, commentsApi: comments, getUser: session.getCurrentUser, limit: 1 });
    const result = { client, auth, users, posts, comments, session, publications };
    actors.push(result);
    return result;
  }
  async function stage(name, run) {
    let passed = false;
    await context.test(name, async () => { await run(); passed = true; });
    if (!passed) throw new Error('Stopped after failed isolated integration stage: ' + name);
  }

  await stage('backend health, Vite entry, transformed module and SPA fallback return HTTP 200', async () => {
    assert.equal((await fetch(apiBase + '/health')).status, 200);
    assert.equal((await (await fetch(apiBase + '/health')).json()).data.status, 'ok');
    for (const path of ['/', '/src/main.jsx', '/settings']) assert.equal((await fetch(frontendOrigin + path)).status, 200);
  });
  await stage('registration A/B issues no JWT; Login A establishes the real session', async () => {
    owner = actor(ownerStorage);
    visitor = actor();
    const registered = await owner.auth.register({ name: 'MVP Owner', username: 'mvp_owner', email: ownerEmail, password: originalPassword });
    await visitor.auth.register({ name: 'MVP Visitor', username: 'mvp_visitor', email: visitorEmail, password: originalPassword });
    assert.equal(registered.data.token, undefined);
    await owner.session.login({ email: ownerEmail, password: originalPassword });
    assert.equal(owner.session.getSnapshot().status, 'authenticated');
    assert.equal(Boolean(ownerStorage.get(sessionStorageKey)), true);
  });
  await stage('restoration validates /me; profile update and username synchronize with public lookup', async () => {
    owner.publications.dispose();
    owner = actor(ownerStorage);
    await owner.session.initialize();
    assert.equal(owner.session.getSnapshot().user.username, 'mvp_owner');
    await owner.session.updateUser({ name: 'MVP Updated Owner', username: 'mvp_updated', bio: 'Isolated integration', avatar: '' });
    assert.equal(owner.session.getSnapshot().user.name, 'MVP Updated Owner');
    assert.equal((await owner.users.getPublicProfile('mvp_updated')).data.user.email, undefined);
    await assert.rejects(owner.users.getPublicProfile('mvp_owner'), { status: 404 });
  });
  await stage('password change rejects the old password while preserving the existing JWT session', async () => {
    const result = await owner.users.changePassword({ currentPassword: originalPassword, newPassword: changedPassword });
    assert.equal(result.data.message, 'Password updated successfully');
    await assert.rejects(owner.auth.login({ email: ownerEmail, password: originalPassword }), { code: 'INVALID_CREDENTIALS' });
    assert.equal(owner.session.getSnapshot().status, 'authenticated');
    assert.equal((await owner.users.getMe()).data.user.username, 'mvp_updated');
  });
  await stage('text/code creation, feed and user pages preserve server IDs and code indentation', async () => {
    await owner.publications.loadList('feed');
    assert.deepEqual(owner.publications.getSnapshot().lists.feed.ids, []);
    textPost = await owner.publications.createPost({ content: 'MVP text publication' });
    codePost = await owner.publications.createPost({ codeSnippet: code, language: 'JavaScript' });
    await owner.publications.loadList('feed', { force: true });
    await owner.publications.loadList('feed', { more: true });
    const state = owner.publications.getSnapshot();
    assert.deepEqual(state.lists.feed.ids, [codePost.id, textPost.id]);
    assert.equal(state.posts[codePost.id].codeSnippet.code, code);
    await owner.publications.loadList('user:mvp_updated');
    await owner.publications.loadList('user:mvp_updated', { more: true });
    assert.deepEqual(owner.publications.getSnapshot().lists['user:mvp_updated'].ids, [codePost.id, textPost.id]);
  });
  await stage('Logout clears personalization and protected-route policy while public reads remain available', async () => {
    owner.session.logout();
    owner.publications.dispose();
    assert.equal(ownerStorage.has(sessionStorageKey), false);
    assert.equal(authRouteDecision(owner.session.getSnapshot().status, 'private'), 'login');
    const anonymous = actor();
    await anonymous.session.initialize();
    await anonymous.publications.loadList('feed');
    assert.equal(anonymous.publications.getSnapshot().lists.feed.ids.length, 1);
    assert.equal((await anonymous.posts.get(textPost.id)).data.post.likedByMe, false);
  });
  await stage('B reads the public profile and likes/unlikes A publication using confirmed state', async () => {
    await visitor.session.login({ email: visitorEmail, password: originalPassword });
    const profile = await visitor.users.getPublicProfile('mvp_updated');
    assert.equal(profile.data.user.name, 'MVP Updated Owner');
    assert.equal(profile.data.user.email, undefined);
    await visitor.publications.loadPost(textPost.id);
    await visitor.publications.toggleLike(textPost.id);
    assert.equal(visitor.publications.getSnapshot().posts[textPost.id].isLiked, true);
    assert.equal((await visitor.posts.get(textPost.id, { auth: true })).data.post.likedByMe, true);
    assert.equal((await visitor.posts.get(textPost.id)).data.post.likedByMe, false);
    await visitor.publications.toggleLike(textPost.id);
    assert.equal(visitor.publications.getSnapshot().posts[textPost.id].likesCount, 0);
  });
  await stage('B creates a comment once, reads its real counter and deletes it through HTTP 204', async () => {
    await visitor.publications.loadList('comments:' + textPost.id);
    const first = visitor.publications.addComment(textPost.id, 'MVP comment');
    assert.equal(visitor.publications.addComment(textPost.id, 'MVP comment'), first);
    const comment = await first;
    assert.equal(visitor.publications.getSnapshot().posts[textPost.id].commentsCount, 1);
    assert.equal(await Comment.countDocuments({ post: textPost.id }), 1);
    await visitor.publications.removeComment(textPost.id, comment.id);
    assert.equal(visitor.publications.getSnapshot().posts[textPost.id].commentsCount, 0);
    assert.equal(await Comment.countDocuments({ post: textPost.id }), 0);
  });
  await stage('B cannot delete A publication, at both client ownership and backend HTTP boundaries', async () => {
    await assert.rejects(visitor.publications.removePost(textPost.id), { code: 'POST_FORBIDDEN' });
    await assert.rejects(visitor.posts.remove(textPost.id), { status: 403, code: 'POST_FORBIDDEN' });
    assert.equal((await visitor.posts.get(textPost.id)).data.post.id, textPost.id);
  });
  await stage('A logs in with the new password, deletes its post and synchronizes profile/cascade state', async () => {
    await visitor.publications.addComment(textPost.id, 'Associated comment');
    visitor.session.logout();
    visitor.publications.dispose();
    owner = actor(ownerStorage);
    await owner.session.login({ email: ownerEmail, password: changedPassword });
    await owner.publications.loadList('feed');
    await owner.publications.loadList('feed', { more: true });
    await owner.publications.loadList('user:mvp_updated');
    await owner.publications.loadList('user:mvp_updated', { more: true });
    await owner.publications.removePost(textPost.id);
    const state = owner.publications.getSnapshot();
    assert.equal(state.posts[textPost.id], undefined);
    assert.deepEqual(state.lists.feed.ids, [codePost.id]);
    assert.deepEqual(state.lists['user:mvp_updated'].ids, [codePost.id]);
    assert.equal(await Comment.countDocuments({ post: textPost.id }), 0);
    await assert.rejects(owner.comments.list(textPost.id), { status: 404, code: 'POST_NOT_FOUND' });
    assert.equal(authRouteDecision(owner.session.getSnapshot().status, 'private'), 'allow');
  });
  await stage('exact CORS methods/headers and isolated origin policy are enforced', async () => {
    assert.deepEqual(getSecurityConfig({}).corsOrigins, ['http://localhost:5173', 'http://127.0.0.1:5173']);
    for (const method of ['PUT', 'DELETE', 'PATCH']) {
      const result = await fetch(apiBase + '/posts/' + codePost.id + '/like', { method: 'OPTIONS', headers: {
        Origin: frontendOrigin, 'Access-Control-Request-Method': method, 'Access-Control-Request-Headers': 'Authorization,Content-Type',
      } });
      assert.equal(result.status, 204);
      assert.equal(result.headers.get('Access-Control-Allow-Origin'), frontendOrigin);
      assert.ok(result.headers.get('Access-Control-Allow-Methods').includes(method));
      assert.equal(result.headers.get('Access-Control-Allow-Credentials'), null);
    }
    const denied = await fetch(apiBase + '/health', { headers: { Origin: 'https://unapproved.example.test' } });
    assert.equal(denied.status, 403);
    assert.equal((await denied.json()).error.code, 'CORS_ORIGIN_DENIED');
    assert.equal(mongoose.connection.name, database);
    assert.equal(await User.countDocuments(), 2);
  });
});
