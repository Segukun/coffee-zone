import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { getSecurityConfig } from '../src/config/security.js';
import Post from '../src/models/Post.js';
import User from '../src/models/User.js';
import Comment from '../src/models/Comment.js';
import { configureAuth, serve } from '../test-support/authTestUtils.js';

test('Posts API with an exclusively owned local MongoDB database', { timeout: 180000 }, async context => {
  configureAuth(context);
  const databaseName = 'coffee_zone_posts_test_' + randomUUID().replaceAll('-', '');
  let mongo;
  let http;
  let owner;
  let other;
  let emptyUser;
  let example;
  let token;
  try {
    // Never use MONGODB_URI, MONGODB_TEST_URI, coffeezone or the existing database named test.
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1, ip: '127.0.0.1', storageEngine: 'wiredTiger' } });
    await mongoose.connect(mongo.getUri(), { dbName: databaseName, monitorCommands: true });
    await Promise.all([User.init(), Post.init(), Comment.init()]);
    http = await serve(createApp(getSecurityConfig({})));
    context.beforeEach(async () => {
      assert.equal(mongoose.connection.name, databaseName);
      assert.ok(databaseName.startsWith('coffee_zone_posts_test_'));
      await Promise.all([Post.deleteMany({}), Comment.deleteMany({}), User.deleteMany({})]);
      [owner, other, emptyUser] = await User.create([
        { name: 'Owner User', username: 'owner', email: 'private-owner@example.test', passwordHash: 'private-owner-hash' },
        { name: 'Other User', username: 'other', email: 'private-other@example.test', passwordHash: 'private-other-hash' },
        { name: 'Empty User', username: 'empty_user', email: 'private-empty@example.test', passwordHash: 'private-empty-hash' },
      ]);
      example = await Post.create({ author: owner._id, content: 'Initial post' });
      token = jwt.sign({}, process.env.JWT_SECRET, { algorithm: 'HS256', subject: owner.id, expiresIn: '1d' });
    });

    async function snapshot() {
      return Promise.all([Post.find().sort('_id').lean(), User.find().select('+passwordHash').sort('_id').lean()]);
    }
    async function request(method, path, data, { authorization, headers: extraHeaders } = {}) {
      const headers = { ...extraHeaders };
      if (data !== undefined) headers['Content-Type'] = 'application/json';
      if (authorization !== undefined) headers.Authorization = authorization;
      const response = await fetch(http.url + path, { method, headers, body: data === undefined ? undefined : JSON.stringify(data) });
      const text = await response.text();
      for (const secret of ['private-owner@example.test', 'private-other@example.test', 'private-owner-hash', 'private-other-hash', process.env.JWT_SECRET, token]) {
        assert.ok(!text.includes(secret));
      }
      return { response, body: text ? JSON.parse(text) : null, text };
    }
    async function rejected(method, path, data, options, status, code) {
      const before = await snapshot();
      const result = await request(method, path, data, options);
      assert.equal(result.response.status, status);
      assert.equal(result.body.error.code, code);
      assert.deepEqual(await snapshot(), before, 'Rejected requests must not change any post or user');
      return result;
    }
    function publicPost(post) {
      assert.deepEqual(Object.keys(post).sort(), ['id', 'author', 'content', 'codeSnippet', 'language', 'likesCount', 'likedByMe', 'commentsCount', 'createdAt', 'updatedAt'].sort());
      if (post.author) assert.deepEqual(Object.keys(post.author).sort(), ['id', 'name', 'username', 'bio', 'avatar', 'createdAt'].sort());
    }

    for (const [label, data] of [
      ['text only', { content: ' Text only ' }],
      ['code only', { codeSnippet: '\n  function example() {\n\treturn 1;\n  }\n', language: ' JavaScript ' }],
      ['combined', { content: ' Code sample ', codeSnippet: '\tprint(1)\n', language: ' Python ' }],
    ]) {
      await context.test(`POST persists ${label}, returns 201 and exposes only public fields`, async () => {
        const { response, body } = await request('POST', '/api/posts', data, { authorization: 'Bearer ' + token });
        assert.equal(response.status, 201);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        publicPost(body.data.post);
        const stored = await Post.findById(body.data.post.id).lean();
        assert.equal(stored.author.toString(), owner.id);
        assert.equal(stored.content, data.content?.trim() ?? '');
        assert.equal(stored.codeSnippet, data.codeSnippet ?? '');
        assert.equal(stored.language, data.language?.trim().toLowerCase() ?? '');
        assert.deepEqual(stored.likes, []);
        assert.equal(stored.commentsCount, 0);
        assert.equal(body.data.post.author.id, owner.id);
        assert.equal(body.data.post.likesCount, 0);
        assert.equal(body.data.post.likedByMe, false);
        assert.ok(stored.createdAt instanceof Date && stored.updatedAt instanceof Date);
        assert.equal(await Post.countDocuments(), 2);
      });
    }

    for (const [index, data] of [
      {}, [], null, { content: '\t \n' }, { content: 3 }, { content: { $ne: null } },
      { content: 'a'.repeat(1001) }, { codeSnippet: 'x'.repeat(5001), language: 'javascript' },
      { codeSnippet: 'x', language: 'x'.repeat(51) }, { codeSnippet: 'x' },
      { content: 'Text', language: 'javascript' }, { content: 'Text', codeSnippet: ' \n ' },
      ...['author', 'likes', 'commentsCount', 'id', '_id', 'createdAt', 'updatedAt', '__v', '$set', 'attachments'].map(field => ({ content: 'Must not be saved', [field]: 'forbidden' })),
    ].entries()) {
      await context.test(`invalid/mass-assigned POST ${index + 1} makes no database changes`, async () => {
        await rejected('POST', '/api/posts', data, { authorization: 'Bearer ' + token }, 400, data === null ? 'INVALID_JSON' : 'VALIDATION_ERROR');
      });
    }
    await context.test('all maximum field lengths fit under the JSON limit for ASCII posts', async () => {
      const data = { content: 'a'.repeat(1000), codeSnippet: 'x'.repeat(5000), language: 'l'.repeat(50) };
      const { response } = await request('POST', '/api/posts', data, { authorization: 'Bearer ' + token });
      assert.equal(response.status, 201);
    });
    await context.test('16 KiB body limit can reject multibyte posts that satisfy character limits', async () => {
      const data = { content: '字'.repeat(1000), codeSnippet: '字'.repeat(5000), language: 'text' };
      assert.ok(Buffer.byteLength(JSON.stringify(data)) > 16384);
      await rejected('POST', '/api/posts', data, { authorization: 'Bearer ' + token }, 413, 'HTTP_ERROR');
    });
    await context.test('submitted code and HTML remain inert strings in storage and responses', async () => {
      const data = { content: '<script>globalThis.mustNotRun = true</script>', codeSnippet: 'throw new Error("This must never run");', language: 'javascript' };
      const { response, body } = await request('POST', '/api/posts', data, { authorization: 'Bearer ' + token });
      assert.equal(response.status, 201);
      assert.equal(body.data.post.content, data.content);
      assert.equal(body.data.post.codeSnippet, data.codeSnippet);
      assert.equal(globalThis.mustNotRun, undefined);
    });

    const routes = [
      ['POST', () => '/api/posts', { content: 'New post' }, true],
      ['DELETE', () => '/api/posts/' + example.id, undefined, true],
      ['GET', () => '/api/posts', undefined, false],
      ['GET', () => '/api/posts/' + example.id, undefined, false],
      ['GET', () => '/api/users/owner/posts', undefined, false],
    ];
    for (const [method, path, data, required] of routes) {
      for (const variant of [
        ...(required ? ['missing'] : []), 'empty header', 'malformed header', 'invalid JWT', 'wrong signature', 'expired', 'deleted user',
      ]) {
        await context.test(`${method} ${required ? 'protected' : 'optional-auth'} route ${path.toString()}: rejects ${variant}`, async () => {
          const values = {
            missing: undefined, 'empty header': '', 'malformed header': 'Basic ' + token, 'invalid JWT': 'Bearer invalid',
            'wrong signature': 'Bearer ' + jwt.sign({}, randomBytes(32).toString('hex'), { subject: owner.id, expiresIn: '1d' }),
            expired: 'Bearer ' + jwt.sign({}, process.env.JWT_SECRET, { subject: owner.id, expiresIn: -60 }),
            'deleted user': 'Bearer ' + jwt.sign({}, process.env.JWT_SECRET, { subject: new mongoose.Types.ObjectId().toString(), expiresIn: '1d' }),
          };
          await rejected(method, path(), data, { authorization: values[variant] }, 401, 'UNAUTHORIZED');
        });
      }
    }
    await context.test('guest/authenticated feed, details and user feed share the same safe representation', async () => {
      await Post.updateOne({ _id: example.id }, { $set: { likes: [owner._id, other._id], commentsCount: 2 } });
      const emptyToken = jwt.sign({}, process.env.JWT_SECRET, { subject: emptyUser.id, expiresIn: '1d' });
      for (const path of ['/api/posts', '/api/posts/' + example.id, '/api/users/owner/posts']) {
        for (const [authorization, likedByMe] of [[undefined, false], ['Bearer ' + token, true], ['Bearer ' + emptyToken, false]]) {
          const { response, body } = await request('GET', path, undefined, { authorization });
          assert.equal(response.status, 200);
          assert.equal(response.headers.get('cache-control'), 'no-store');
          const post = body.data.post || body.data.posts[0];
          publicPost(post);
          assert.equal(post.likedByMe, likedByMe);
          assert.equal(post.likesCount, 2);
          assert.equal(post.commentsCount, 2);
        }
      }
    });
    await context.test('empty global feed returns an empty page', async () => {
      await Post.deleteMany({});
      const { response, body } = await request('GET', '/api/posts');
      assert.equal(response.status, 200);
      assert.deepEqual(body, { data: { posts: [], pagination: { page: 1, limit: 20, hasMore: false } } });
    });
    await context.test('feed orders by descending date then descending ObjectId and paginates without duplicate rows', async () => {
      await Post.deleteMany({});
      const ids = Array.from({ length: 7 }, (_, index) => new mongoose.Types.ObjectId((index + 1).toString(16).padStart(24, '0')));
      await Post.insertMany(ids.map((_id, index) => ({ _id, author: owner._id, content: 'Post ' + index, createdAt: new Date(index === 0 ? '2026-01-02' : '2026-01-01') })));
      const expected = [ids[0], ...ids.slice(1).reverse()].map(id => id.toString());
      const actual = [];
      for (const page of [1, 2, 3]) {
        const { body } = await request('GET', '/api/posts?page=' + page + '&limit=3');
        actual.push(...body.data.posts.map(post => post.id));
        assert.deepEqual(body.data.pagination, { page, limit: 3, hasMore: page < 3 });
      }
      assert.deepEqual(actual, expected);
      const { body } = await request('GET', '/api/posts?page=99&limit=3');
      assert.deepEqual(body.data.posts, []);
      assert.equal(body.data.pagination.hasMore, false);
    });
    await context.test('default page size is 20 and the maximum page size is 50', async () => {
      await Post.deleteMany({});
      await Post.insertMany(Array.from({ length: 55 }, (_, index) => ({ author: owner._id, content: 'Post ' + index })));
      const defaults = (await request('GET', '/api/posts')).body.data;
      assert.equal(defaults.posts.length, 20);
      assert.deepEqual(defaults.pagination, { page: 1, limit: 20, hasMore: true });
      const maximum = (await request('GET', '/api/posts?limit=50')).body.data;
      assert.equal(maximum.posts.length, 50);
      assert.equal(maximum.pagination.hasMore, true);
    });
    for (const path of ['/api/posts', '/api/users/owner/posts']) {
      for (const query of ['page=0', 'page=1.5', 'page=9007199254740992', 'page=100002&limit=1', 'limit=51', 'limit=0', 'page=1&page=2', 'page[$gt]=1', 'author=someone']) {
        await context.test(`${path} rejects unsafe pagination ${query}`, async () => {
          await rejected('GET', path + '?' + query, undefined, {}, 400, 'VALIDATION_ERROR');
        });
      }
    }
    await context.test('user feed normalizes username, filters by author and reuses pagination', async () => {
      await Post.create({ author: other._id, content: 'Must not appear in owner feed' });
      await Post.create({ author: owner._id, content: 'Second owner post' });
      const { response, body } = await request('GET', '/api/users/%20OwNeR%20/posts?limit=1');
      assert.equal(response.status, 200);
      assert.equal(body.data.posts.length, 1);
      assert.equal(body.data.posts[0].author.id, owner.id);
      assert.deepEqual(body.data.pagination, { page: 1, limit: 1, hasMore: true });
    });
    await context.test('existing user without posts returns 200 while an absent user returns 404', async () => {
      const { response, body } = await request('GET', '/api/users/empty_user/posts');
      assert.equal(response.status, 200);
      assert.deepEqual(body.data.posts, []);
      assert.equal(body.data.pagination.hasMore, false);
      await rejected('GET', '/api/users/missing_user/posts', undefined, {}, 404, 'USER_NOT_FOUND');
      await rejected('GET', '/api/users/bad-name/posts', undefined, {}, 400, 'VALIDATION_ERROR');
    });
    for (const method of ['GET', 'DELETE']) {
      await context.test(`${method} details rejects malformed and nonexistent identifiers`, async () => {
        const options = method === 'DELETE' ? { authorization: 'Bearer ' + token } : {};
        await rejected(method, '/api/posts/invalid-id', undefined, options, 400, 'VALIDATION_ERROR');
        await rejected(method, '/api/posts/' + new mongoose.Types.ObjectId(), undefined, options, 404, 'POST_NOT_FOUND');
      });
    }
    await context.test('only the JWT author can delete; body/query identifiers cannot redirect authorization', async () => {
      const otherPost = await Post.create({ author: other._id, content: 'Other account post' });
      await rejected('DELETE', '/api/posts/' + otherPost.id + '?author=' + owner.id,
        { author: owner.id, id: example.id }, { authorization: 'Bearer ' + token }, 403, 'POST_FORBIDDEN');
    });
    await context.test('author deletion returns empty 204 and preserves the other account and its posts', async () => {
      const otherPost = await Post.create({ author: other._id, content: 'Other account post' });
      const usersBefore = await User.find().select('+passwordHash').sort('_id').lean();
      const otherBefore = await Post.findById(otherPost.id).lean();
      const { response, body, text } = await request('DELETE', '/api/posts/' + example.id, undefined, { authorization: 'Bearer ' + token });
      assert.equal(response.status, 204);
      assert.equal(body, null);
      assert.equal(text, '');
      assert.equal(await Post.findById(example.id), null);
      assert.deepEqual(await Post.findById(otherPost.id).lean(), otherBefore);
      assert.deepEqual(await User.find().select('+passwordHash').sort('_id').lean(), usersBefore);
    });
    await context.test('concurrent owner deletions yield one 204 and one 404', async () => {
      const results = await Promise.all([1, 2].map(() => request('DELETE', '/api/posts/' + example.id, undefined, { authorization: 'Bearer ' + token })));
      assert.deepEqual(results.map(result => result.response.status).sort(), [204, 404]);
      assert.equal(await Post.countDocuments({ _id: example.id }), 0);
    });
    await context.test('missing authors serialize as null without leaking raw identifiers or crashing reads', async () => {
      await User.deleteOne({ _id: owner.id });
      const { response, body } = await request('GET', '/api/posts/' + example.id);
      assert.equal(response.status, 200);
      assert.equal(body.data.post.author, null);
      publicPost(body.data.post);
    });
    await context.test('actual compound indexes exist without redundant single-field indexes', async () => {
      const indexes = await Post.collection.listIndexes().toArray();
      assert.deepEqual(indexes.map(index => index.key), [{ _id: 1 }, { createdAt: -1, _id: -1 }, { author: 1, createdAt: -1, _id: -1 }]);
    });
    await context.test('populating multiple authors uses one batched author query rather than N+1 reads', async () => {
      await Post.deleteMany({});
      const authors = await User.create(Array.from({ length: 5 }, (_, index) => ({ name: 'Author ' + index, username: 'author_' + index, email: 'author' + index + '@example.test', passwordHash: 'fixture-hash' })));
      await Post.insertMany(authors.map(author => ({ author: author._id, content: 'Batched author' })));
      const finds = [];
      const listener = event => { if (event.commandName === 'find') finds.push(event.command.find); };
      const client = mongoose.connection.getClient();
      client.on('commandStarted', listener);
      try {
        const { body } = await request('GET', '/api/posts');
        assert.equal(body.data.posts.length, 5);
      } finally { client.off('commandStarted', listener); }
      assert.deepEqual(finds.sort(), ['posts', 'users']);
    });
    await context.test('DELETE preflight is allowed for the configured frontend origin', async () => {
      const { response } = await request('OPTIONS', '/api/posts/' + example.id, undefined, { headers: {
        Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'DELETE', 'Access-Control-Request-Headers': 'Authorization',
      } });
      assert.equal(response.status, 204);
      assert.match(response.headers.get('access-control-allow-methods'), /DELETE/);
      assert.equal(response.headers.get('access-control-allow-origin'), 'http://localhost:5173');
    });
    await context.test('unexpected post storage errors preserve the safe global 500 envelope', async errorContext => {
      errorContext.mock.method(console, 'error', () => {});
      errorContext.mock.method(Post, 'find', () => { throw new Error('private-storage-credentials'); });
      const { response, body } = await request('GET', '/api/posts');
      assert.equal(response.status, 500);
      assert.deepEqual(body, { error: { code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected server error occurred.' } });
    });
    await context.test('existing public and own user routes retain their previous contracts', async () => {
      const publicProfile = await request('GET', '/api/users/owner');
      assert.equal(publicProfile.response.status, 200);
      assert.equal(publicProfile.body.data.user.id, owner.id);
      assert.equal(publicProfile.body.data.user.email, undefined);
      const response = await fetch(http.url + '/api/users/me', { headers: { Authorization: 'Bearer ' + token } });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).data.user.email, owner.email);
    });
  } finally {
    try { await http?.close(); } finally {
      try { await mongoose.disconnect(); } finally { await mongo?.stop(); }
    }
  }
});
