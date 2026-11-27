import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Post from '../src/models/Post.js';
import User from '../src/models/User.js';
import { setPostLike } from '../src/services/likeService.js';

const userId = new mongoose.Types.ObjectId().toString();
const other = new mongoose.Types.ObjectId();
const postId = new mongoose.Types.ObjectId().toString();
function query(context, model, method, value) {
  const result = new mongoose.Query();
  context.mock.method(result, 'exec', async () => value);
  const mock = context.mock.method(model, method, () => result);
  return { result, mock };
}
for (const liked of [true, false]) {
  test(`like service uses ${liked ? '$addToSet' : '$pull'} and the mutation post-image`, async context => {
    query(context, User, 'findById', { _id: userId });
    const likes = liked ? [new mongoose.Types.ObjectId(userId), other] : [other];
    const { mock, result } = query(context, Post, 'findByIdAndUpdate', { _id: postId, likes });
    const read = context.mock.method(Post, 'findById', () => { throw new Error('No preliminary post read'); });
    assert.deepEqual(await setPostLike(postId, userId, liked), { postId, likedByMe: liked, likesCount: likes.length });
    assert.deepEqual(mock.mock.calls[0].arguments, [postId, liked ? { $addToSet: { likes: userId } } : { $pull: { likes: userId } },
      { returnDocument: 'after', runValidators: true, timestamps: false }]);
    assert.equal(result.mongooseOptions().lean, true);
    assert.equal(read.mock.callCount(), 0);
  });
}
test('like service rejects invalid actors and a user deleted after authentication', async context => {
  query(context, User, 'findById', null);
  const write = context.mock.method(Post, 'findByIdAndUpdate', () => { throw new Error('Unexpected write'); });
  for (const id of ['invalid', userId]) await assert.rejects(setPostLike(postId, id, true), { statusCode: 401, code: 'UNAUTHORIZED' });
  assert.equal(write.mock.callCount(), 0);
});
test('like service uses a null mutation result to report a missing post', async context => {
  query(context, User, 'findById', { _id: userId });
  query(context, Post, 'findByIdAndUpdate', null);
  await assert.rejects(setPostLike(postId, userId, false), { statusCode: 404, code: 'POST_NOT_FOUND' });
});
test('like service rejects client-controlled identity fields before querying users', async context => {
  const read = context.mock.method(User, 'findById', () => { throw new Error('Unexpected query'); });
  for (const input of [{ author: other.toString() }, { userId: userId }, [], 'text']) {
    await assert.rejects(setPostLike(postId, userId, true, input), { statusCode: 400, code: 'VALIDATION_ERROR' });
  }
  assert.equal(read.mock.callCount(), 0);
});
