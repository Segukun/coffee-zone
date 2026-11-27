import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { getSecurityConfig } from '../src/config/security.js';
import { verifyTransactionSupport } from '../src/config/databaseTransactions.js';
import User from '../src/models/User.js';
import Post from '../src/models/Post.js';
import Comment from '../src/models/Comment.js';
import { configureAuth, serve } from '../test-support/authTestUtils.js';

test('likes and comments against an isolated real MongoDB replica set', { timeout: 180000 }, async context => {
  configureAuth(context);
  const databaseName = 'coffee_zone_interactions_test_' + randomUUID().replaceAll('-', '');
  let mongo;
  let http;
  let owner;
  let other;
  let post;
  let otherPost;
  let token;
  let otherToken;
  try {
    mongo = await MongoMemoryReplSet.create({
      replSet: { count: 1, ip: '127.0.0.1', storageEngine: 'wiredTiger' },
      instanceOpts: [{ args: ['--setParameter', 'enableTestCommands=1'] }],
    });
    // Application/remote test URIs are deliberately ignored.
    await mongoose.connect(mongo.getUri(), { dbName: databaseName, monitorCommands: true });
    await verifyTransactionSupport();
    await Promise.all([User.init(), Post.init(), Comment.init()]);
    http = await serve(createApp(getSecurityConfig({})));
    context.beforeEach(async () => {
      assert.equal(mongoose.connection.name, databaseName);
      assert.ok(databaseName.startsWith('coffee_zone_interactions_test_'));
      await Promise.all([Comment.deleteMany({}), Post.deleteMany({}), User.deleteMany({})]);
      [owner, other] = await User.create([
        { name: 'Owner User', username: 'owner', email: 'private-owner@example.test', passwordHash: 'private-owner-hash' },
        { name: 'Other User', username: 'other', email: 'private-other@example.test', passwordHash: 'private-other-hash' },
      ]);
      [post, otherPost] = await Post.create([
        { author: owner.id, content: 'Original post', codeSnippet: '  console.log(1);\n', language: 'javascript' },
        { author: other.id, content: 'Other post' },
      ]);
      token = jwt.sign({}, process.env.JWT_SECRET, { subject: owner.id, expiresIn: '1d' });
      otherToken = jwt.sign({}, process.env.JWT_SECRET, { subject: other.id, expiresIn: '1d' });
    });
    async function snapshot() {
      return Promise.all([Post.find().sort('_id').lean(), Comment.find().sort('_id').lean(), User.find().select('+passwordHash').sort('_id').lean()]);
    }
    async function request(method, path, data, authorization) {
      const headers = {};
      if (data !== undefined) headers['Content-Type'] = 'application/json';
      if (authorization !== undefined) headers.Authorization = authorization;
      const response = await fetch(http.url + path, { method, headers, body: data === undefined ? undefined : JSON.stringify(data) });
      const text = await response.text();
      for (const secret of [owner.email, other.email, 'private-owner-hash', 'private-other-hash', token, otherToken, process.env.JWT_SECRET]) assert.ok(!text.includes(secret));
      return { response, body: text ? JSON.parse(text) : null, text };
    }
    const authorization = () => 'Bearer ' + token;
    const postPath = () => '/api/posts/' + post.id;
    async function add(content = 'Great explanation!', actor = authorization(), target = post.id) {
      return request('POST', '/api/posts/' + target + '/comments', { content }, actor);
    }
    async function rejected(method, path, data, auth, status, code) {
      const before = await snapshot();
      const result = await request(method, path, data, auth);
      assert.equal(result.response.status, status);
      assert.equal(result.body.error.code, code);
      assert.deepEqual(await snapshot(), before, 'Rejected requests must leave all three collections unchanged');
      return result;
    }
    async function consistent(target = post.id) {
      const stored = await Post.findById(target).lean();
      const count = await Comment.countDocuments({ post: target });
      if (stored) {
        assert.equal(stored.commentsCount, count);
        assert.ok(stored.commentsCount >= 0);
      } else assert.equal(count, 0, 'Deleted posts must not retain orphan comments');
    }
    async function failpoint(data, work) {
      const admin = mongoose.connection.db.admin();
      await admin.command({ configureFailPoint: 'failCommand', mode: { times: 1 }, data });
      try { return await work(); } finally { await admin.command({ configureFailPoint: 'failCommand', mode: 'off' }); }
    }
    function observeCommands() {
      const commands = [];
      const client = mongoose.connection.getClient();
      const listener = event => commands.push(event.command);
      client.on('commandStarted', listener);
      return { commands, close: () => client.off('commandStarted', listener) };
    }
    function waitForCommand(predicate) {
      const client = mongoose.connection.getClient();
      let listener;
      let timer;
      const close = () => { clearTimeout(timer); client.off('commandStarted', listener); };
      const promise = new Promise((resolve, reject) => {
        listener = event => { if (predicate(event.command)) { close(); resolve(); } };
        timer = setTimeout(() => { close(); reject(new Error('Timed out waiting for a transaction command')); }, 5000);
        client.on('commandStarted', listener);
      });
      return { promise, close };
    }

    await context.test('complete HTTP flow covers all 16 application endpoints and health with registered users', async flowContext => {
      const password = 'AuditPassword123!';
      const replacement = 'UpdatedAuditPassword456!';
      const accounts = [
        { name: 'Audit A', username: 'audit_a', email: 'audit-a@example.test', password },
        { name: 'Audit B', username: 'audit_b', email: 'audit-b@example.test', password },
      ];
      const health = await request('GET', '/api/health');
      assert.equal(health.response.status, 200);
      assert.equal(health.body.data.status, 'ok');
      const sessions = [];
      for (const account of accounts) {
        const registration = await request('POST', '/api/auth/register', account);
        assert.equal(registration.response.status, 201);
        assert.equal(registration.body.data.user.passwordHash, undefined);
        const login = await request('POST', '/api/auth/login', { email: account.email, password });
        assert.equal(login.response.status, 200);
        assert.equal(login.body.data.user.id, registration.body.data.user.id);
        assert.equal(typeof login.body.data.token, 'string');
        sessions.push({ id: login.body.data.user.id, authorization: 'Bearer ' + login.body.data.token });
      }
      const [a, b] = sessions;
      const bBefore = await User.findById(b.id).select('+passwordHash').lean();
      const own = await request('GET', '/api/users/me', undefined, a.authorization);
      assert.equal(own.response.status, 200);
      assert.equal(own.body.data.user.email, accounts[0].email);
      const edited = await request('PATCH', '/api/users/me', {
        name: 'Audit Owner', username: 'audit_owner', bio: 'Integrated profile', avatar: 'https://example.test/a.png',
      }, a.authorization);
      assert.equal(edited.response.status, 200);
      assert.equal(edited.body.data.user.username, 'audit_owner');
      const publicProfile = await request('GET', '/api/users/audit_owner');
      assert.equal(publicProfile.response.status, 200);
      assert.equal(publicProfile.body.data.user.email, undefined);
      assert.equal(publicProfile.body.data.user.avatar, 'https://example.test/a.png');
      const changed = await request('PATCH', '/api/users/me/password', {
        currentPassword: password, newPassword: replacement,
      }, a.authorization);
      assert.equal(changed.response.status, 200);
      const previousLogin = await request('POST', '/api/auth/login', { email: accounts[0].email, password });
      assert.equal(previousLogin.response.status, 401);
      assert.equal(previousLogin.body.error.code, 'INVALID_CREDENTIALS');
      assert.equal((await request('POST', '/api/auth/login', { email: accounts[0].email, password: replacement })).response.status, 200);
      assert.equal((await request('GET', '/api/users/me', undefined, a.authorization)).response.status, 200, 'Existing JWT stays valid');

      const snippet = '  console.log("audit");\n';
      const created = await request('POST', '/api/posts', { content: 'Audit post', codeSnippet: snippet, language: 'JavaScript' }, a.authorization);
      assert.equal(created.response.status, 201);
      const id = created.body.data.post.id;
      const path = '/api/posts/' + id;
      for (const route of ['/api/posts', path, '/api/users/audit_owner/posts']) {
        const result = await request('GET', route, undefined, b.authorization);
        assert.equal(result.response.status, 200);
        const value = result.body.data.post || result.body.data.posts.find(item => item.id === id);
        assert.equal(value.author.id, a.id);
        assert.equal(value.author.avatar, 'https://example.test/a.png');
        assert.equal(value.author.email, undefined);
        assert.equal(value.codeSnippet, snippet);
        assert.equal(value.language, 'javascript');
        assert.equal(value.likedByMe, false);
        assert.equal(value.commentsCount, 0);
      }
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const liked = await request('PUT', path + '/like', undefined, b.authorization);
        assert.equal(liked.response.status, 200);
        assert.deepEqual(liked.body.data, { postId: id, likedByMe: true, likesCount: 1 });
      }
      assert.deepEqual((await Post.findById(id)).likes.map(String), [b.id]);
      const unliked = await request('DELETE', path + '/like', undefined, b.authorization);
      assert.equal(unliked.response.status, 200);
      assert.deepEqual(unliked.body.data, { postId: id, likedByMe: false, likesCount: 0 });
      const comment = await request('POST', path + '/comments', { content: 'Comment from B' }, b.authorization);
      assert.equal(comment.response.status, 201);
      assert.equal(comment.body.data.comment.author.id, b.id);
      const commentPath = path + '/comments/' + comment.body.data.comment.id;
      const listing = await request('GET', path + '/comments');
      assert.equal(listing.response.status, 200);
      assert.equal(listing.body.data.comments[0].id, comment.body.data.comment.id);
      assert.deepEqual(listing.body.data.pagination, { page: 1, limit: 20, hasMore: false });
      assert.equal((await request('GET', path)).body.data.post.commentsCount, 1);
      await rejected('DELETE', path, undefined, b.authorization, 403, 'POST_FORBIDDEN');
      await rejected('DELETE', commentPath, undefined, a.authorization, 403, 'COMMENT_FORBIDDEN');
      const deletedComment = await request('DELETE', commentPath, undefined, b.authorization);
      assert.equal(deletedComment.response.status, 204);
      assert.equal(deletedComment.text, '');
      await consistent(id);
      assert.equal((await request('GET', path)).body.data.post.commentsCount, 0);
      assert.equal((await request('POST', path + '/comments', { content: 'Cascade target' }, b.authorization)).response.status, 201);
      const deletedPost = await request('DELETE', path, undefined, a.authorization);
      assert.equal(deletedPost.response.status, 204);
      assert.equal(deletedPost.text, '');
      assert.equal(await Post.findById(id), null);
      assert.equal(await Comment.countDocuments({ post: id }), 0);
      assert.equal((await request('GET', path)).response.status, 404);

      const target = await request('POST', '/api/posts', { content: 'Rollback and race target' }, a.authorization);
      assert.equal(target.response.status, 201);
      const raceId = target.body.data.post.id;
      const racePath = '/api/posts/' + raceId;
      const beforeFailure = await snapshot();
      flowContext.mock.method(console, 'error', () => {});
      await failpoint({ failCommands: ['insert'], errorCode: 121 }, async () => {
        const failed = await request('POST', racePath + '/comments', { content: 'Must roll back' }, b.authorization);
        assert.equal(failed.response.status, 500);
        assert.equal(failed.body.error.code, 'INTERNAL_SERVER_ERROR');
      });
      assert.deepEqual(await snapshot(), beforeFailure);
      const racing = await Promise.all([
        request('POST', racePath + '/comments', { content: 'Racing comment from B' }, b.authorization),
        request('DELETE', racePath, undefined, a.authorization),
      ]);
      assert.ok([201, 404].includes(racing[0].response.status));
      assert.equal(racing[1].response.status, 204);
      await consistent(raceId);
      assert.deepEqual(await User.findById(b.id).select('+passwordHash').lean(), bBefore);
    });

    await context.test('like and unlike are idempotent, affect only the caller and do not change post timestamps', async () => {
      const original = await Post.findById(post.id).lean();
      const liked = await request('PUT', postPath() + '/like', undefined, authorization());
      assert.equal(liked.response.status, 200);
      assert.deepEqual(liked.body, { data: { postId: post.id, likedByMe: true, likesCount: 1 } });
      const afterLike = await snapshot();
      assert.deepEqual((await request('PUT', postPath() + '/like', {}, authorization())).body, liked.body);
      assert.deepEqual(await snapshot(), afterLike);
      assert.equal((await Post.findById(post.id).lean()).updatedAt.getTime(), original.updatedAt.getTime());
      const removed = await request('DELETE', postPath() + '/like', undefined, authorization());
      assert.deepEqual(removed.body, { data: { postId: post.id, likedByMe: false, likesCount: 0 } });
      const afterUnlike = await snapshot();
      assert.deepEqual((await request('DELETE', postPath() + '/like', undefined, authorization())).body, removed.body);
      assert.deepEqual(await snapshot(), afterUnlike);
    });
    await context.test('concurrent duplicate likes produce one stored entry and accurate mutation responses', async () => {
      const results = await Promise.all(Array.from({ length: 8 }, () => request('PUT', postPath() + '/like', undefined, authorization())));
      for (const result of results) {
        assert.equal(result.response.status, 200);
        assert.deepEqual(result.body.data, { postId: post.id, likedByMe: true, likesCount: 1 });
      }
      assert.deepEqual((await Post.findById(post.id)).likes.map(String), [owner.id]);
    });
    await context.test('different users receive counts from their mutations and cannot remove each other likes', async () => {
      const results = await Promise.all([
        request('PUT', postPath() + '/like', undefined, authorization()),
        request('PUT', postPath() + '/like', undefined, 'Bearer ' + otherToken),
      ]);
      assert.deepEqual(results.map(result => result.body.data.likesCount).sort(), [1, 2]);
      const result = await request('DELETE', postPath() + '/like?userId=' + other.id, undefined, authorization());
      assert.deepEqual(result.body.data, { postId: post.id, likedByMe: false, likesCount: 1 });
      assert.deepEqual((await Post.findById(post.id)).likes.map(String), [other.id]);
    });
    for (const method of ['PUT', 'DELETE']) {
      for (const field of ['userId', 'author', 'likes', '_id']) {
        await context.test(`${method} like rejects body identity manipulation ${field}`, async () => {
          await rejected(method, postPath() + '/like', { [field]: other.id }, authorization(), 400, 'VALIDATION_ERROR');
        });
      }
      await context.test(`${method} like distinguishes malformed and absent post IDs`, async () => {
        await rejected(method, '/api/posts/invalid/like', undefined, authorization(), 400, 'VALIDATION_ERROR');
        await rejected(method, '/api/posts/' + new mongoose.Types.ObjectId() + '/like', undefined, authorization(), 404, 'POST_NOT_FOUND');
      });
    }
    await context.test('feed, details and user posts retain snippet/public author contracts and current interaction state', async () => {
      await request('PUT', postPath() + '/like', undefined, authorization());
      const created = await add();
      assert.equal(created.response.status, 201);
      for (const active of [true, false]) {
        for (const path of ['/api/posts', postPath(), '/api/users/owner/posts']) {
          for (const [auth, liked] of [[undefined, false], [authorization(), active], ['Bearer ' + otherToken, false]]) {
            const { response, body } = await request('GET', path, undefined, auth);
            assert.equal(response.status, 200);
            const value = body.data.post || body.data.posts.find(item => item.id === post.id);
            assert.equal(value.likesCount, active ? 1 : 0);
            assert.equal(value.likedByMe, liked);
            assert.equal(value.commentsCount, active ? 1 : 0);
            assert.equal(value.codeSnippet, '  console.log(1);\n');
            assert.equal(value.language, 'javascript');
            assert.equal(value.likes, undefined);
            assert.deepEqual(Object.keys(value.author).sort(), ['id', 'name', 'username', 'bio', 'avatar', 'createdAt'].sort());
          }
        }
        if (active) {
          assert.equal((await request('DELETE', postPath() + '/like', undefined, authorization())).response.status, 200);
          assert.equal((await request('DELETE', postPath() + '/comments/' + created.body.data.comment.id, undefined, authorization())).response.status, 204);
        }
      }
    });

    await context.test('comment creation returns 201, public author, exact shape and a committed matching count', async () => {
      const { response, body } = await add('  Great explanation!\n ');
      assert.equal(response.status, 201);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const comment = body.data.comment;
      assert.deepEqual(Object.keys(comment).sort(), ['id', 'postId', 'author', 'content', 'createdAt', 'updatedAt'].sort());
      assert.deepEqual(Object.keys(comment.author).sort(), ['id', 'name', 'username', 'bio', 'avatar', 'createdAt'].sort());
      assert.equal(comment.postId, post.id);
      assert.equal(comment.author.id, owner.id);
      assert.equal(comment.content, 'Great explanation!');
      const stored = await Comment.findById(comment.id).lean();
      assert.equal(stored.post.toString(), post.id);
      assert.equal(stored.author.toString(), owner.id);
      assert.ok(stored.createdAt instanceof Date && stored.updatedAt instanceof Date);
      await consistent();
    });
    await context.test('comment creation accepts 500 characters and treats HTML as inert text', async () => {
      assert.equal((await add('x'.repeat(500))).response.status, 201);
      const content = '<script>throw new Error("never execute")</script>';
      assert.equal((await add(content)).body.data.comment.content, content);
      await consistent();
    });
    for (const [index, input] of [
      {}, [], null, { content: '' }, { content: ' \n\t ' }, { content: 'x'.repeat(501) }, { content: 7 }, { content: { $ne: null } },
      ...['author', 'post', 'postId', '_id', 'id', 'createdAt', 'updatedAt', '__v', 'parentId', '$set', 'attachments', 'likes'].map(field => ({ content: 'Must not be saved', [field]: 'forbidden' })),
    ].entries()) {
      await context.test(`invalid comment body ${index + 1} leaves comments and counters unchanged`, async () => {
        await rejected('POST', postPath() + '/comments', input, authorization(), 400, input === null ? 'INVALID_JSON' : 'VALIDATION_ERROR');
      });
    }
    await context.test('comment creation uses the JWT author even when query identifiers suggest another user', async () => {
      const result = await request('POST', postPath() + '/comments?author=' + other.id, { content: 'Own comment' }, authorization());
      assert.equal(result.response.status, 201);
      assert.equal(result.body.data.comment.author.id, owner.id);
      await consistent();
    });
    await context.test('comment creation validates the post ID and existence', async () => {
      await rejected('POST', '/api/posts/invalid/comments', { content: 'Text' }, authorization(), 400, 'VALIDATION_ERROR');
      await rejected('POST', '/api/posts/' + new mongoose.Types.ObjectId() + '/comments', { content: 'Text' }, authorization(), 404, 'POST_NOT_FOUND');
    });

    const routes = [
      ['PUT', () => postPath() + '/like', undefined, true],
      ['DELETE', () => postPath() + '/like', undefined, true],
      ['POST', () => postPath() + '/comments', { content: 'Text' }, true],
      ['DELETE', () => postPath() + '/comments/' + new mongoose.Types.ObjectId(), undefined, true],
      ['GET', () => postPath() + '/comments', undefined, false],
    ];
    for (const [method, path, data, required] of routes) {
      for (const variant of [...(required ? ['missing'] : []), 'empty header', 'malformed header', 'invalid token', 'wrong signature', 'expired', 'deleted user']) {
        await context.test(`${method} ${required ? 'protected' : 'optional'} interaction route ${path.toString()} rejects ${variant}`, async () => {
          const values = {
            missing: undefined, 'empty header': '', 'malformed header': 'Basic ' + token, 'invalid token': 'Bearer invalid',
            'wrong signature': 'Bearer ' + jwt.sign({}, randomBytes(32).toString('hex'), { subject: owner.id, expiresIn: '1d' }),
            expired: 'Bearer ' + jwt.sign({}, process.env.JWT_SECRET, { subject: owner.id, expiresIn: -60 }),
            'deleted user': 'Bearer ' + jwt.sign({}, process.env.JWT_SECRET, { subject: new mongoose.Types.ObjectId().toString(), expiresIn: '1d' }),
          };
          await rejected(method, path(), data, values[variant], 401, 'UNAUTHORIZED');
        });
      }
    }
    await context.test('empty comments are a public 200 collection; supplied valid JWT remains optional', async () => {
      for (const auth of [undefined, authorization()]) {
        const result = await request('GET', postPath() + '/comments', undefined, auth);
        assert.equal(result.response.status, 200);
        assert.deepEqual(result.body, { data: { comments: [], pagination: { page: 1, limit: 20, hasMore: false } } });
      }
      await rejected('GET', '/api/posts/invalid/comments', undefined, undefined, 400, 'VALIDATION_ERROR');
      await rejected('GET', '/api/posts/' + new mongoose.Types.ObjectId() + '/comments', undefined, undefined, 404, 'POST_NOT_FOUND');
    });
    await context.test('comments sort oldest first with ObjectId tie-breaker and bounded pagination', async () => {
      const ids = Array.from({ length: 7 }, (_, index) => new mongoose.Types.ObjectId((index + 1).toString(16).padStart(24, '0')));
      await Comment.insertMany(ids.map((_id, index) => ({ _id, post: post.id, author: owner.id, content: 'Comment ' + index, createdAt: new Date(index === 0 ? '2026-01-02' : '2026-01-01') })));
      await Post.updateOne({ _id: post.id }, { $set: { commentsCount: 7 } });
      const values = [];
      for (const page of [1, 2, 3]) {
        const result = await request('GET', postPath() + '/comments?page=' + page + '&limit=3');
        values.push(...result.body.data.comments.map(comment => comment.id));
        assert.deepEqual(result.body.data.pagination, { page, limit: 3, hasMore: page < 3 });
      }
      assert.deepEqual(values, [...ids.slice(1), ids[0]].map(String));
      await consistent();
    });
    for (const query of ['page=0', 'page=1&page=2', 'page[$ne]=0', 'page=9007199254740992', 'page=100002&limit=1', 'limit=51', 'author=someone']) {
      await context.test(`comments reject unsafe pagination ${query}`, async () => {
        await rejected('GET', postPath() + '/comments?' + query, undefined, undefined, 400, 'VALIDATION_ERROR');
      });
    }
    await context.test('default/max comment limits are 20/50 without leaking other posts comments', async () => {
      await Comment.insertMany(Array.from({ length: 55 }, (_, index) => ({ post: post.id, author: owner.id, content: 'Comment ' + index })));
      await Post.updateOne({ _id: post.id }, { $set: { commentsCount: 55 } });
      await add('Other post comment', authorization(), otherPost.id);
      assert.equal((await request('GET', postPath() + '/comments')).body.data.comments.length, 20);
      const maximum = await request('GET', postPath() + '/comments?limit=50');
      assert.equal(maximum.body.data.comments.length, 50);
      assert.equal(maximum.body.data.pagination.hasMore, true);
      assert.ok(maximum.body.data.comments.every(comment => comment.postId === post.id));
      const beyond = await request('GET', postPath() + '/comments?page=99&limit=50');
      assert.deepEqual(beyond.body.data.comments, []);
      assert.equal(beyond.body.data.pagination.hasMore, false);
      await consistent();
    });
    await context.test('comment lookup batches authors and has a real chronological compound index', async () => {
      const authors = await User.create(Array.from({ length: 5 }, (_, index) => ({ name: 'Author ' + index, username: 'author_' + index, email: 'author' + index + '@example.test', passwordHash: 'fixture-hash' })));
      await Comment.insertMany(authors.map(author => ({ post: post.id, author: author.id, content: 'Text' })));
      await Post.updateOne({ _id: post.id }, { $set: { commentsCount: 5 } });
      const observed = observeCommands();
      try {
        const result = await request('GET', postPath() + '/comments');
        assert.equal(result.body.data.comments.length, 5);
      } finally { observed.close(); }
      assert.deepEqual(observed.commands.filter(command => command.find).map(command => command.find).sort(), ['comments', 'posts', 'users']);
      const indexes = await Comment.collection.listIndexes().toArray();
      assert.deepEqual(indexes.map(index => index.key), [{ _id: 1 }, { post: 1, createdAt: 1, _id: 1 }]);
    });
    await context.test('missing comment authors serialize as null', async () => {
      await add('Other user comment', 'Bearer ' + otherToken);
      await User.deleteOne({ _id: other.id });
      const result = await request('GET', postPath() + '/comments');
      assert.equal(result.response.status, 200);
      assert.equal(result.body.data.comments[0].author, null);
    });

    await context.test('only the comment author may delete, even when the caller owns the post', async () => {
      const created = await add('Other user comment', 'Bearer ' + otherToken);
      const path = postPath() + '/comments/' + created.body.data.comment.id;
      await rejected('DELETE', path, undefined, authorization(), 403, 'COMMENT_FORBIDDEN');
      const deleted = await request('DELETE', path, undefined, 'Bearer ' + otherToken);
      assert.equal(deleted.response.status, 204);
      assert.equal(deleted.text, '');
      await consistent();
      assert.equal((await Post.findById(post.id)).commentsCount, 0);
    });
    await context.test('deletion validates both IDs, parent membership and post/comment existence', async () => {
      const created = await add('Own comment');
      const id = created.body.data.comment.id;
      await rejected('DELETE', '/api/posts/invalid/comments/' + id, undefined, authorization(), 400, 'VALIDATION_ERROR');
      await rejected('DELETE', postPath() + '/comments/invalid', undefined, authorization(), 400, 'VALIDATION_ERROR');
      await rejected('DELETE', postPath() + '/comments/' + new mongoose.Types.ObjectId(), undefined, authorization(), 404, 'COMMENT_NOT_FOUND');
      await rejected('DELETE', '/api/posts/' + otherPost.id + '/comments/' + id, undefined, authorization(), 404, 'COMMENT_NOT_FOUND');
      await rejected('DELETE', '/api/posts/' + new mongoose.Types.ObjectId() + '/comments/' + id, undefined, authorization(), 404, 'POST_NOT_FOUND');
    });
    await context.test('concurrent duplicate comment deletion decrements once', async () => {
      const created = await add();
      const path = postPath() + '/comments/' + created.body.data.comment.id;
      const results = await Promise.all([1, 2].map(() => request('DELETE', path, undefined, authorization())));
      assert.deepEqual(results.map(result => result.response.status).sort(), [204, 404]);
      await consistent();
    });
    for (const value of [-1, 0.5, Number.MAX_SAFE_INTEGER]) {
      await context.test(`comment creation rejects an invalid/overflowing counter ${value} without automatic repair`, async () => {
        await Post.collection.updateOne({ _id: post._id }, { $set: { commentsCount: value } });
        await rejected('POST', postPath() + '/comments', { content: 'Text' }, authorization(), 409, 'COMMENT_COUNT_CONFLICT');
      });
    }
    await context.test('missing counter and underflowing deletion return 409 and roll back', async () => {
      await Post.collection.updateOne({ _id: post._id }, { $unset: { commentsCount: '' } });
      await rejected('POST', postPath() + '/comments', { content: 'Text' }, authorization(), 409, 'COMMENT_COUNT_CONFLICT');
      await Post.collection.updateOne({ _id: post._id }, { $set: { commentsCount: 0 } });
      const comment = await Comment.create({ post: post.id, author: owner.id, content: 'Legacy inconsistent comment' });
      await rejected('DELETE', postPath() + '/comments/' + comment.id, undefined, authorization(), 409, 'COMMENT_COUNT_CONFLICT');
      assert.ok(await Comment.findById(comment.id));
      assert.equal((await Post.findById(post.id)).commentsCount, 0);
    });
    await context.test('post deletion removes all associated authors comments atomically and preserves other posts', async () => {
      await add('Owner comment');
      await add('Other author', 'Bearer ' + otherToken);
      await add('Unrelated', authorization(), otherPost.id);
      const deleted = await request('DELETE', postPath(), undefined, authorization());
      assert.equal(deleted.response.status, 204);
      await consistent();
      await consistent(otherPost.id);
      assert.equal(await Comment.countDocuments({ post: otherPost.id }), 1);
    });
    await context.test('concurrent creations and likes preserve both the counter and the likes', async () => {
      const results = await Promise.all([
        ...Array.from({ length: 8 }, (_, index) => add('Concurrent ' + index)),
        request('PUT', postPath() + '/like', undefined, authorization()),
      ]);
      assert.ok(results.slice(0, 8).every(result => result.response.status === 201));
      assert.equal(results[8].response.status, 200);
      const stored = await Post.findById(post.id);
      assert.equal(stored.commentsCount, 8);
      assert.deepEqual(stored.likes.map(String), [owner.id]);
      await consistent();
    });

    await context.test('every participating command, including commit, uses the same real session/transaction', async () => {
      const observed = observeCommands();
      try { assert.equal((await add()).response.status, 201); } finally { observed.close(); }
      const commands = observed.commands.filter(command => command.autocommit === false);
      assert.ok(commands.some(command => command.update === 'posts'));
      assert.ok(commands.some(command => command.insert === 'comments'));
      assert.ok(commands.some(command => command.commitTransaction));
      assert.equal(new Set(commands.map(command => command.lsid.id.toString())).size, 1);
      assert.equal(new Set(commands.map(command => command.txnNumber.toString())).size, 1);
      await consistent();
    });
    for (const phase of ['insert comment', 'decrement counter', 'cascade comments']) {
      await context.test(`real database error during ${phase} rolls back every previous write`, async errorContext => {
        errorContext.mock.method(console, 'error', () => {});
        const created = phase === 'insert comment' ? null : await add();
        const before = await snapshot();
        const failCommands = phase === 'insert comment' ? ['insert'] : phase === 'decrement counter' ? ['update'] : ['delete'];
        await failpoint({ failCommands, errorCode: 121 }, async () => {
          const result = phase === 'insert comment' ? await add('Must be rolled back')
            : phase === 'decrement counter' ? await request('DELETE', postPath() + '/comments/' + created.body.data.comment.id, undefined, authorization())
              : await request('DELETE', postPath(), undefined, authorization());
          assert.equal(result.response.status, 500);
          assert.equal(result.body.error.code, 'INTERNAL_SERVER_ERROR');
        });
        assert.deepEqual(await snapshot(), before);
        await consistent();
      });
    }
    await context.test('a server TransientTransactionError retries the callback and commits one comment/increment', async () => {
      const observed = observeCommands();
      try {
        await failpoint({ failCommands: ['insert'], errorCode: 112, errorLabels: ['TransientTransactionError'] }, async () => {
          assert.equal((await add('Retry once')).response.status, 201);
        });
      } finally { observed.close(); }
      assert.ok(observed.commands.filter(command => command.find === 'users' && command.autocommit === false).length >= 2);
      assert.equal(await Comment.countDocuments({ post: post.id }), 1);
      await consistent();
    });
    await context.test('UnknownTransactionCommitResult retries commit without duplicating the callback writes', async () => {
      const observed = observeCommands();
      try {
        await failpoint({ failCommands: ['commitTransaction'], errorCode: 91, errorLabels: ['UnknownTransactionCommitResult'] }, async () => {
          assert.equal((await add('Commit retry')).response.status, 201);
        });
      } finally { observed.close(); }
      assert.ok(observed.commands.filter(command => command.commitTransaction).length >= 2);
      assert.equal(await Comment.countDocuments({ post: post.id }), 1);
      await consistent();
    });
    await context.test('post deletion and comment creation racing repeatedly never leave orphan comments', async () => {
      for (let index = 0; index < 8; index += 1) {
        const target = await Post.create({ author: owner.id, content: 'Race ' + index });
        const results = await Promise.all([
          add('Racing comment', authorization(), target.id),
          request('DELETE', '/api/posts/' + target.id, undefined, authorization()),
        ]);
        assert.ok([201, 404].includes(results[0].response.status));
        assert.equal(results[1].response.status, 204);
        await consistent(target.id);
      }
    });
    for (const first of ['creation', 'deletion']) {
      await context.test(`real Post write contention with ${first} holding the lock never leaves orphan comments`, async () => {
        if (first === 'deletion') assert.equal((await add('Existing comment')).response.status, 201);
        const command = first === 'creation' ? 'insert' : 'delete';
        await failpoint({ failCommands: [command], blockConnection: true, blockTimeMS: 150 }, async () => {
          // Insert runs after incrementing Post; cascade delete runs after deleting Post.
          const waiting = waitForCommand(value => value[command] === 'comments' && value.autocommit === false);
          const leading = first === 'creation' ? add('Contending comment')
            : request('DELETE', postPath(), undefined, authorization());
          try {
            await waiting.promise;
            const following = first === 'creation' ? request('DELETE', postPath(), undefined, authorization())
              : add('Must not become an orphan');
            const [initial, subsequent] = await Promise.all([leading, following]);
            assert.equal(initial.response.status, first === 'creation' ? 201 : 204);
            assert.equal(subsequent.response.status, first === 'creation' ? 204 : 404);
          } finally { waiting.close(); await leading; }
        });
        await consistent();
      });
    }
    await context.test('PUT and DELETE preflights are supported for the configured frontend origin', async () => {
      for (const method of ['PUT', 'DELETE']) {
        const response = await fetch(http.url + postPath() + '/like', { method: 'OPTIONS', headers: {
          Origin: 'http://localhost:5173', 'Access-Control-Request-Method': method, 'Access-Control-Request-Headers': 'Authorization',
        } });
        assert.equal(response.status, 204);
        assert.match(response.headers.get('access-control-allow-methods'), new RegExp(method));
        assert.equal(response.headers.get('access-control-allow-origin'), 'http://localhost:5173');
      }
    });
  } finally {
    try { await http?.close(); } finally {
      try { await mongoose.disconnect(); } finally { await mongo?.stop(); }
    }
  }
});
