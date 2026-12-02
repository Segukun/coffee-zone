import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiClient } from '../src/services/apiClient.js';
import { createPostsApi } from '../src/services/postsApi.js';
import { createCommentsApi } from '../src/services/commentsApi.js';
import { mapPost, mapComment, readPage } from '../src/services/publicationMapping.js';
import { postBodyFromDraft, validatePost, validateComment } from '../src/utils/publicationValidation.js';
import { rawPost, rawComment, json } from '../test-support/publicationFixtures.js';
import { nextPublicationPage } from '../src/utils/publicationPagination.js';
import viteConfig from '../vite.config.js';

const contracts = [
  ['posts', 'create', [{ content: 'Text', codeSnippet: '  x();\n', language: 'JavaScript' }], 'POST', '/posts', { content: 'Text', codeSnippet: '  x();\n', language: 'JavaScript' }],
  ['posts', 'list', [{ page: 2, limit: 20 }], 'GET', '/posts?page=2&limit=20'],
  ['posts', 'get', ['id/encoded'], 'GET', '/posts/id%2Fencoded'],
  ['posts', 'byUser', ['user/encoded', { page: 1, limit: 5 }], 'GET', '/users/user%2Fencoded/posts?page=1&limit=5'],
  ['posts', 'remove', ['post-id'], 'DELETE', '/posts/post-id'],
  ['posts', 'like', ['post-id'], 'PUT', '/posts/post-id/like'],
  ['posts', 'unlike', ['post-id'], 'DELETE', '/posts/post-id/like'],
  ['comments', 'list', ['post-id', { page: 2, limit: 10 }], 'GET', '/posts/post-id/comments?page=2&limit=10'],
  ['comments', 'create', ['post-id', 'Comment'], 'POST', '/posts/post-id/comments', { content: 'Comment' }],
  ['comments', 'remove', ['post-id', 'comment/id'], 'DELETE', '/posts/post-id/comments/comment%2Fid'],
];
for (const [group, method, args, verb, path, body] of contracts) {
  test(`${group}.${method} uses the existing client contract, JWT policy and cancellation`, async context => {
    const response = verb === 'DELETE' && method === 'remove' ? () => new Response(null, { status: 204 }) : () => json({ data: { result: 'fixture' } });
    const fetchImpl = context.mock.fn(response);
    const client = createApiClient({ baseUrl: 'https://api.example.test/api', getToken: () => 'fixture-token', fetchImpl });
    const service = group === 'posts' ? createPostsApi(client) : createCommentsApi(client);
    const signal = new AbortController().signal;
    const result = await service[method](...args, { auth: true, signal });
    const [url, request] = fetchImpl.mock.calls[0].arguments;
    assert.equal(url, 'https://api.example.test/api' + path);
    assert.equal(request.method, verb);
    assert.equal(request.body, body === undefined ? undefined : JSON.stringify(body));
    assert.equal(request.headers.get('Authorization'), 'Bearer fixture-token');
    assert.equal(request.signal, signal);
    assert.equal(result === null, verb === 'DELETE' && method === 'remove');
  });
}

test('public reads omit JWT by default and protected mutations force it', async context => {
  const fetchImpl = context.mock.fn(() => json({ data: {} }));
  const client = createApiClient({ getToken: () => 'fixture-token', fetchImpl });
  await createPostsApi(client).list();
  await createCommentsApi(client).list('post-id');
  await createPostsApi(client).like('post-id', { auth: false });
  assert.equal(fetchImpl.mock.calls[0].arguments[1].headers.has('Authorization'), false);
  assert.equal(fetchImpl.mock.calls[1].arguments[1].headers.has('Authorization'), false);
  assert.equal(fetchImpl.mock.calls[2].arguments[1].headers.get('Authorization'), 'Bearer fixture-token');
});

test('mapping preserves IDs, snippets, counters and dates while excluding private author fields', () => {
  const raw = rawPost({ codeSnippet: '  <script>alert(1)</script>\n\tcode();', language: 'html', likedByMe: true, likesCount: 8, commentsCount: 21 });
  const mapped = mapPost({ ...raw, author: { ...raw.author, email: 'private@example.test', passwordHash: 'private' } });
  assert.deepEqual(mapped.codeSnippet, { code: raw.codeSnippet, language: 'html' });
  assert.equal(mapped.isLiked, true);
  assert.equal(mapped.likesCount, 8);
  assert.equal(mapped.commentsCount, 21);
  assert.equal(mapped.createdAt, raw.createdAt);
  assert.equal(mapped.author.avatarUrl, raw.author.avatar);
  assert.equal(mapped.author.email, undefined);
  assert.equal(mapped.author.passwordHash, undefined);
  assert.equal(mapped.comments, undefined);
});

test('deleted authors and flat comments do not invent identities or nested interactions', () => {
  assert.equal(mapPost(rawPost({ author: null })).author, null);
  const comment = mapComment(rawComment({ author: null }));
  assert.equal(comment.author, null);
  assert.equal(comment.likesCount, undefined);
  assert.equal(comment.comments, undefined);
  assert.throws(() => mapComment(rawComment(), 'another-post'), { code: 'INVALID_RESPONSE' });
});

test('unexpected entity and pagination shapes fail safely instead of showing an empty feed', () => {
  for (const raw of [null, rawPost({ likesCount: -1 }), rawPost({ commentsCount: 1.5 }), rawPost({ likedByMe: 'true' }), rawPost({ createdAt: 'invalid' }), rawPost({ createdAt: 0 })]) {
    assert.throws(() => mapPost(raw), { code: 'INVALID_RESPONSE' });
  }
  assert.throws(() => readPage({ data: { posts: [], pagination: { page: 1, limit: 20 } } }, 'posts', 1, 20), { code: 'INVALID_RESPONSE' });
});

test('post draft validation matches UTF-16 bounds and preserves all code whitespace', () => {
  const code = '  function example() {\n\treturn 1;\n}\n';
  const draft = { content: ' text ', code, language: 'JavaScript', attachments: ['ignored'], author: 'ignored' };
  assert.deepEqual(postBodyFromDraft(draft), { content: 'text', codeSnippet: code, language: 'JavaScript' });
  assert.deepEqual(validatePost({ content: '', code, language: 'JavaScript' }), {});
  assert.deepEqual(validatePost({ content: 'x'.repeat(1000), code: 'x'.repeat(5000), language: 'x'.repeat(50) }), {});
  assert.ok(validatePost({ content: 'x'.repeat(1001), code: '', language: '' }).content);
  assert.ok(validatePost({ content: 'text', code: 'x'.repeat(5001), language: 'js' }).codeSnippet);
  assert.ok(validatePost({ content: 'text', code: '  ', language: 'js' }).codeSnippet);
  assert.ok(validatePost({ content: '', code: 'x', language: '' }).language);
  assert.deepEqual(postBodyFromDraft({ content: 'text', code: '', language: 'JavaScript' }), { content: 'text', codeSnippet: '', language: '' });
});

test('comments require trimmed text of at most 500 UTF-16 units', () => {
  assert.equal(validateComment('x'.repeat(500)), '');
  assert.equal(validateComment('😀'.repeat(250)), '');
  assert.ok(validateComment('😀'.repeat(251)));
  assert.ok(validateComment(' '));
});

test('pagination stays inside the documented safe integer, limit and offset bounds', () => {
  assert.equal(nextPublicationPage(5000, 20, { more: true }), 5001);
  assert.equal(nextPublicationPage(5001, 20, { more: true }), null);
  assert.equal(nextPublicationPage(2000, 50, { more: true }), 2001);
  assert.equal(nextPublicationPage(2001, 50, { more: true }), null);
  assert.equal(nextPublicationPage(5001, 20, { more: true, dirty: true }), 1);
  for (const [page, limit] of [[-1, 20], [1.5, 20], [Number.MAX_SAFE_INTEGER, 20], [0, 0], [0, 51], [0, 1.5]]) {
    assert.equal(nextPublicationPage(page, limit, { more: true }), null);
  }
});

test('Vite cannot silently leave the documented development CORS origin', () => {
  assert.equal(viteConfig.server.port, 5173);
  assert.equal(viteConfig.server.strictPort, true);
  assert.equal(viteConfig.preview.port, 5173);
  assert.equal(viteConfig.preview.strictPort, true);
});
