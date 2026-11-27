import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { verifyTransactionSupport, runTransaction } from '../src/config/databaseTransactions.js';
import getStartupDiagnostics from '../src/utils/startupDiagnostics.js';
import User from '../src/models/User.js';
import Post from '../src/models/Post.js';
import Comment from '../src/models/Comment.js';
import { createComment, deleteComment } from '../src/services/commentService.js';
import { deletePost } from '../src/services/postService.js';

for (const hello of [
  { setName: 'private-replica-name', logicalSessionTimeoutMinutes: 30, maxWireVersion: 7 },
  { msg: 'isdbgrid', logicalSessionTimeoutMinutes: 30, maxWireVersion: 8 },
]) {
  test(`transaction capability accepts ${hello.setName ? 'replica set' : 'mongos'} without exposing topology`, async () => {
    await verifyTransactionSupport({ db: { admin: () => ({ command: async () => hello }) } });
  });
}
for (const [index, hello] of [
  { logicalSessionTimeoutMinutes: 30, maxWireVersion: 25 },
  { setName: 'private-name', maxWireVersion: 25 },
  { setName: 'private-name', logicalSessionTimeoutMinutes: 30, maxWireVersion: 6 },
  { msg: 'isdbgrid', logicalSessionTimeoutMinutes: 30, maxWireVersion: 7 },
  { setName: 'private-name', logicalSessionTimeoutMinutes: 30 },
].entries()) {
  test(`unsupported topology ${index + 1} produces a safe startup diagnostic`, async () => {
    await assert.rejects(verifyTransactionSupport({ db: { admin: () => ({ command: async () => hello }) } }), error => {
      const diagnostic = getStartupDiagnostics(error);
      assert.equal(diagnostic.code, 'MONGODB_TRANSACTIONS_UNSUPPORTED');
      assert.equal(diagnostic.category, 'TRANSACTION_SUPPORT_ERROR');
      assert.doesNotMatch(JSON.stringify(diagnostic), /private-name/);
      return true;
    });
  });
}
test('transaction wrapper delegates retries and lifecycle to Mongoose with snapshot/majority and no fallback', async context => {
  const session = {};
  const transaction = context.mock.method(mongoose.connection, 'transaction', async (work, options) => {
    assert.equal(options.readPreference, 'primary');
    assert.deepEqual(options.readConcern, { level: 'snapshot' });
    assert.deepEqual(options.writeConcern, { w: 'majority' });
    return work(session);
  });
  assert.equal(await runTransaction(async current => { assert.equal(current, session); return 'result'; }), 'result');
  assert.equal(transaction.mock.callCount(), 1);
});
test('driver-wrapped unsupported-deployment errors are normalized without changing retryWrites or the URI', async context => {
  context.mock.method(mongoose.connection, 'transaction', async () => {
    throw Object.assign(new Error('private-driver-details'), { originalError: { code: 20 } });
  });
  await assert.rejects(runTransaction(async () => {}), error => error.statusCode === 503
    && error.code === 'TRANSACTIONS_UNSUPPORTED' && !error.stack.includes('private-driver-details'));
});
test('real standalone MongoDB rejects transactional mutations without partial or fallback writes', { timeout: 60000 }, async () => {
  let mongo;
  try {
    mongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } });
    await mongoose.connect(mongo.getUri(), { dbName: 'coffee_zone_standalone_test_' + randomUUID().replaceAll('-', '') });
    await Promise.all([User.init(), Post.init(), Comment.init()]);
    await assert.rejects(verifyTransactionSupport(), { code: 'MONGODB_TRANSACTIONS_UNSUPPORTED' });
    const user = await User.create({ name: 'User', username: 'test_user', email: 'fixture@example.test', passwordHash: 'fixture-hash' });
    const post = await Post.create({ author: user.id, content: 'Text', commentsCount: 1 });
    const comment = await Comment.create({ post: post.id, author: user.id, content: 'Existing' });
    const before = [await Post.find().lean(), await Comment.find().lean()];
    for (const operation of [
      () => createComment(post.id, user.id, { content: 'Must not be saved' }),
      () => deleteComment(post.id, comment.id, user.id),
      () => deletePost(post.id, user.id),
    ]) await assert.rejects(operation(), { statusCode: 503, code: 'TRANSACTIONS_UNSUPPORTED' });
    assert.deepEqual([await Post.find().lean(), await Comment.find().lean()], before);
  } finally {
    try { await mongoose.disconnect(); } finally { await mongo?.stop(); }
  }
});
