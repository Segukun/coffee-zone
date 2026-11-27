import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Post from '../src/models/Post.js';
import User from '../src/models/User.js';
import Comment from '../src/models/Comment.js';
import { createPost, deletePost, getFeed, getPost, getUserPosts } from '../src/services/postService.js';

const userId = new mongoose.Types.ObjectId().toString();
const postId = new mongoose.Types.ObjectId().toString();
function mockQuery(context, model, method, result) {
  const query = new mongoose.Query();
  context.mock.method(query, 'exec', async () => result);
  const mock = context.mock.method(model, method, () => query);
  return { query, mock };
}

test('post service verifies author existence again before persistence', async context => {
  mockQuery(context, User, 'findById', null);
  const create = context.mock.method(Post, 'create', async () => { throw new Error('Unexpected write'); });
  await assert.rejects(createPost(userId, { content: 'Text' }), { statusCode: 401, code: 'UNAUTHORIZED' });
  assert.equal(create.mock.callCount(), 0);
});
test('post creation persists explicit validated fields and derives author from the service identity', async context => {
  mockQuery(context, User, 'findById', { _id: userId });
  const populate = context.mock.fn(async () => {});
  const create = context.mock.method(Post, 'create', async values => ({
    ...values, _id: postId, author: { _id: userId, name: 'Owner', username: 'owner' }, likes: [], commentsCount: 0, populate,
  }));
  const result = await createPost(userId, { content: ' Text ' });
  assert.deepEqual(create.mock.calls[0].arguments, [{ content: 'Text', codeSnippet: '', language: '', author: userId }]);
  assert.equal(result.post.author.id, userId);
  assert.equal(populate.mock.calls[0].arguments[0].select.includes('email'), false);
});
test('invalid post bodies fail before user queries or writes', async context => {
  const find = context.mock.method(User, 'findById', () => { throw new Error('Unexpected read'); });
  await assert.rejects(createPost(userId, { content: 'Text', author: userId }), { statusCode: 400 });
  assert.equal(find.mock.callCount(), 0);
});
test('feed applies stable sorting, a bounded lookahead and a single author population specification', async context => {
  const { query, mock } = mockQuery(context, Post, 'find', []);
  assert.deepEqual(await getFeed({ page: '3', limit: '5' }), { posts: [], pagination: { page: 3, limit: 5, hasMore: false } });
  assert.deepEqual(mock.mock.calls[0].arguments, [{}]);
  assert.deepEqual(query.getOptions().sort, { createdAt: -1, _id: -1 });
  assert.equal(query.getOptions().skip, 10);
  assert.equal(query.getOptions().limit, 6);
  assert.equal(query.mongooseOptions().lean, true);
  assert.equal(query.mongooseOptions().populate.author.select, 'name username bio avatar createdAt');
});
test('post details reject an absent document', async context => {
  mockQuery(context, Post, 'findById', null);
  await assert.rejects(getPost(postId), { statusCode: 404, code: 'POST_NOT_FOUND' });
});
test('posts by user normalize the username and distinguish a missing user', async context => {
  const { mock } = mockQuery(context, User, 'findOne', null);
  await assert.rejects(getUserPosts(' OWNER ', {}), { statusCode: 404, code: 'USER_NOT_FOUND' });
  assert.deepEqual(mock.mock.calls[0].arguments, [{ username: 'owner' }]);
});
test('successful deletion includes ownership and cascades comments in the same transaction without another Post lookup', async context => {
  const session = {};
  context.mock.method(mongoose.connection, 'transaction', async work => work(session));
  const { mock, query } = mockQuery(context, Post, 'findOneAndDelete', { _id: postId });
  const cleanup = mockQuery(context, Comment, 'deleteMany', { deletedCount: 2 });
  const exists = context.mock.method(Post, 'exists', async () => { throw new Error('Unexpected lookup'); });
  assert.equal(await deletePost(postId, userId), undefined);
  assert.deepEqual(mock.mock.calls[0].arguments, [{ _id: postId, author: userId }]);
  assert.deepEqual(cleanup.mock.mock.calls[0].arguments, [{ post: postId }]);
  assert.equal(query.getOptions().session, session);
  assert.equal(cleanup.query.getOptions().session, session);
  assert.equal(exists.mock.callCount(), 0);
});
for (const exists of [true, false]) {
  test(`unmatched delete returns ${exists ? '403 for another author' : '404 for absent post'}`, async context => {
    context.mock.method(mongoose.connection, 'transaction', async work => work({}));
    mockQuery(context, Post, 'findOneAndDelete', null);
    mockQuery(context, Post, 'exists', exists ? { _id: postId } : null);
    await assert.rejects(deletePost(postId, userId), { statusCode: exists ? 403 : 404, code: exists ? 'POST_FORBIDDEN' : 'POST_NOT_FOUND' });
  });
}
