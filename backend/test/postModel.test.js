import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Post from '../src/models/Post.js';
import { serializePost } from '../src/utils/postSerialization.js';

const author = new mongoose.Types.ObjectId();
for (const [label, values] of [
  ['text only', { content: ' Text ' }],
  ['code only', { codeSnippet: '\n  let value = 1;\n', language: ' JavaScript ' }],
  ['combined', { content: 'Explanation', codeSnippet: '\tprint(1)\n', language: 'python' }],
]) {
  test(`Post model accepts ${label} with defaults and exact code preservation`, async () => {
    const post = new Post({ author, ...values });
    await post.validate();
    assert.equal(post.content, values.content?.trim() ?? '');
    assert.equal(post.codeSnippet, values.codeSnippet ?? '');
    assert.equal(post.language, values.language?.trim().toLowerCase() ?? '');
    assert.deepEqual(post.likes, []);
    assert.equal(post.commentsCount, 0);
  });
}
for (const [index, values] of [
  {}, { content: ' \n ' }, { content: 'a'.repeat(1001) },
  { codeSnippet: 'code' }, { content: 'Text', language: 'javascript' },
  { codeSnippet: 'x'.repeat(5001), language: 'javascript' },
  { codeSnippet: 'code', language: 'l'.repeat(51) },
  { content: 'Text', commentsCount: -1 }, { content: 'Text', commentsCount: 1.5 },
  { content: 'Text', commentsCount: Number.MAX_SAFE_INTEGER + 1 },
  { content: 'Text', likes: ['not-an-objectid'] },
].entries()) {
  test(`Post model enforces invariants for internal writes ${index + 1}`, async () => {
    await assert.rejects(new Post({ author, ...values }).validate(), { name: 'ValidationError' });
  });
}
test('Post model requires an ObjectId author and rejects unknown schema paths', async () => {
  await assert.rejects(new Post({ content: 'Text' }).validate(), { name: 'ValidationError' });
  await assert.rejects(new Post({ author: 'invalid', content: 'Text' }).validate(), { name: 'ValidationError' });
  assert.throws(() => new Post({ author, content: 'Text', arbitrary: true }), { name: 'StrictModeError' });
});
test('Post model reuses posts, references User, uses timestamps and declares only the two necessary compound indexes', () => {
  assert.equal(Post.collection.collectionName, 'posts');
  assert.equal(Post.schema.path('author').options.ref, 'User');
  assert.equal(Post.schema.path('author').options.immutable, true);
  assert.equal(Post.schema.options.timestamps, true);
  assert.deepEqual(Post.schema.indexes().map(([keys]) => keys), [
    { createdAt: -1, _id: -1 }, { author: 1, createdAt: -1, _id: -1 },
  ]);
});
test('post serialization selects public fields and derives interaction state without exposing likes or secrets', () => {
  const date = new Date();
  const post = {
    _id: new mongoose.Types.ObjectId(), content: 'Text', codeSnippet: 'code', language: 'text',
    author: { _id: author, name: 'Public Name', username: 'public_name', email: 'private@example.test', passwordHash: 'private-hash', bio: '', avatar: '', createdAt: date, __v: 1 },
    likes: [author], commentsCount: 3, createdAt: date, updatedAt: date, __v: 8, secret: 'internal',
  };
  const result = serializePost(post, author.toString());
  assert.equal(result.likedByMe, true);
  assert.equal(result.likesCount, 1);
  assert.equal(result.commentsCount, 3);
  assert.deepEqual(Object.keys(result).sort(), ['id', 'author', 'content', 'codeSnippet', 'language', 'likesCount', 'likedByMe', 'commentsCount', 'createdAt', 'updatedAt'].sort());
  assert.deepEqual(Object.keys(result.author).sort(), ['id', 'name', 'username', 'bio', 'avatar', 'createdAt'].sort());
  assert.doesNotMatch(JSON.stringify(result), /private@example|private-hash|__v|internal/);
  assert.equal(serializePost(post).likedByMe, false);
  assert.equal(serializePost({ ...post, author: null }).author, null);
});
