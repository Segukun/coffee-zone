import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Comment from '../src/models/Comment.js';
import { validateCreateComment, validateCommentId } from '../src/utils/commentValidation.js';
import { serializeComment } from '../src/utils/commentSerialization.js';

const post = new mongoose.Types.ObjectId();
const author = new mongoose.Types.ObjectId();
test('comment validation trims content and accepts exactly 500 UTF-16 units', () => {
  assert.deepEqual(validateCreateComment({ content: ' Great explanation!\n ' }), { content: 'Great explanation!' });
  assert.equal(validateCreateComment({ content: 'x'.repeat(500) }).content.length, 500);
});
for (const [index, body] of [undefined, null, [], {}, 'text', { content: '' }, { content: ' \n\t ' },
  { content: 123 }, { content: [] }, { content: { $ne: null } }, { content: 'x'.repeat(501) }].entries()) {
  test(`comment validator rejects invalid input ${index + 1}`, () => {
    assert.throws(() => validateCreateComment(body), { statusCode: 400, code: 'VALIDATION_ERROR' });
  });
}
for (const field of ['post', 'postId', 'author', 'id', '_id', 'createdAt', 'updatedAt', '__v', '$set', 'parentId', 'likes', 'attachments']) {
  test(`comment validator rejects mass assignment of ${field}`, () => {
    assert.throws(() => validateCreateComment({ content: 'Valid', [field]: 'forbidden' }), { statusCode: 400 });
  });
}
test('comment identifiers require exactly 24 hexadecimal characters', () => {
  assert.equal(validateCommentId(post.toString()), post.toString());
  for (const id of ['invalid', {}, 'g'.repeat(24), 'a'.repeat(23), 123]) assert.throws(() => validateCommentId(id), { statusCode: 400 });
});
test('Comment uses comments, immutable Post/User refs, timestamps and one chronological compound index', async () => {
  const comment = new Comment({ post, author, content: ' Text ' });
  await comment.validate();
  assert.equal(comment.content, 'Text');
  assert.equal(Comment.collection.collectionName, 'comments');
  assert.equal(Comment.schema.path('post').options.ref, 'Post');
  assert.equal(Comment.schema.path('author').options.ref, 'User');
  assert.equal(Comment.schema.path('post').options.immutable, true);
  assert.equal(Comment.schema.path('author').options.immutable, true);
  assert.equal(Comment.schema.options.timestamps, true);
  assert.deepEqual(Comment.schema.indexes().map(([keys]) => keys), [{ post: 1, createdAt: 1, _id: 1 }]);
  assert.throws(() => new Comment({ post, author, content: 'Text', parentId: post }), { name: 'StrictModeError' });
});
for (const [index, fields] of [
  { content: '' }, { content: ' \n ' }, { content: 123 }, { content: {} }, { content: 'x'.repeat(501) },
  { post: undefined }, { author: undefined }, { post: 'invalid' }, { author: 'invalid' },
].entries()) {
  test(`Comment model rejects invalid internal write ${index + 1}`, async () => {
    await assert.rejects(new Comment({ post, author, content: 'Text', ...fields }).validate(), { name: 'ValidationError' });
  });
}
test('comment serialization excludes private fields and supports a missing author', () => {
  const value = { _id: new mongoose.Types.ObjectId(), post, content: 'Text', createdAt: new Date(), updatedAt: new Date(),
    author: { _id: author, name: 'Public', username: 'public', email: 'private@example.test', passwordHash: 'private-hash', createdAt: new Date() },
    __v: 1, internal: true };
  const result = serializeComment(value);
  assert.deepEqual(Object.keys(result).sort(), ['id', 'postId', 'author', 'content', 'createdAt', 'updatedAt'].sort());
  assert.equal(result.postId, post.toString());
  assert.deepEqual(Object.keys(result.author).sort(), ['id', 'name', 'username', 'bio', 'avatar', 'createdAt'].sort());
  assert.doesNotMatch(JSON.stringify(result), /private@example|private-hash|__v|internal/);
  assert.equal(serializeComment({ ...value, author: null }).author, null);
});
