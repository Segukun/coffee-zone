import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiClient } from '../src/services/apiClient.js';
import { createPostsApi } from '../src/services/postsApi.js';
import { createCommentsApi } from '../src/services/commentsApi.js';
import { createPublicationsStore } from '../src/services/publicationsStore.js';
import { createPublicationFixture, fixtureUser, rawPost, rawComment, deferred, json, apiFailure } from '../test-support/publicationFixtures.js';

function setup(context, { posts = [rawPost()], comments = [], user = fixtureUser, intercept, limit = 2 } = {}) {
  const fixture = createPublicationFixture({ initialPosts: posts, initialComments: comments, user: user || fixtureUser });
  let currentUser = user;
  const calls = [];
  const fetchImpl = (url, request) => {
    calls.push([url, request]);
    return intercept ? intercept(url, request, fixture) : fixture.fetchImpl(url, request);
  };
  const client = createApiClient({ baseUrl: 'https://api.example.test/api', getToken: () => currentUser ? 'fixture-token' : null, fetchImpl });
  const store = createPublicationsStore({ postsApi: createPostsApi(client), commentsApi: createCommentsApi(client), getUser: () => currentUser, limit });
  context.after(() => store.dispose());
  return { store, fixture, calls, changeUser: value => { currentUser = value; } };
}
const listBody = (posts, page = 1, hasMore = false) => json({ data: { posts, pagination: { page, limit: 2, hasMore } } });
const tick = () => new Promise(resolve => setImmediate(resolve));
const postId = rawPost().id;

test('feed uses optional authentication and does not fetch comments per card', async context => {
  const { store, calls } = setup(context);
  await store.loadList('feed');
  assert.deepEqual(store.getSnapshot().lists.feed.ids, [postId]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].headers.get('Authorization'), 'Bearer fixture-token');
  assert.equal(Object.keys(store.getSnapshot().comments).length, 0);
  const guest = setup(context, { user: null });
  await guest.store.loadList('feed');
  assert.equal(guest.calls[0][1].headers.has('Authorization'), false);
});

test('pagination deduplicates overlapping pages, preserves server order and shares pending requests', async context => {
  const first = rawPost(), second = rawPost({ id: '200000000000000000000002' }), third = rawPost({ id: '200000000000000000000003' });
  const response = deferred();
  const { store, calls } = setup(context, { intercept: url => new URL(url).searchParams.get('page') === '1' ? listBody([third, second], 1, true) : response.promise });
  await store.loadList('feed');
  const a = store.loadList('feed', { more: true }), b = store.loadList('feed', { more: true });
  assert.equal(a, b);
  response.resolve(listBody([second, first], 2, false));
  await a;
  assert.deepEqual(store.getSnapshot().lists.feed.ids, [third.id, second.id, first.id]);
  await store.loadList('feed', { more: true });
  assert.equal(calls.length, 2);
});

test('failed next pages retain data and retry the same page', async context => {
  let fail = true;
  const { store, calls } = setup(context, { intercept: url => new URL(url).searchParams.get('page') === '1' ? listBody([rawPost()], 1, true)
    : fail ? Promise.reject(new TypeError('offline')) : listBody([], 2) });
  await store.loadList('feed');
  await store.loadList('feed', { more: true });
  assert.equal(store.getSnapshot().lists.feed.status, 'error');
  assert.deepEqual(store.getSnapshot().lists.feed.ids, [postId]);
  fail = false;
  await store.loadList('feed', { more: true });
  assert.equal(new URL(calls.at(-1)[0]).searchParams.get('page'), '2');
  assert.equal(store.getSnapshot().lists.feed.status, 'ready');
});

test('released collections cancel and ignore late responses; StrictMode reattachment shares initialization', async context => {
  const response = deferred();
  const { store, calls } = setup(context, { intercept: () => response.promise });
  const firstRelease = store.watchList('feed');
  firstRelease();
  const release = store.watchList('feed');
  await Promise.resolve();
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].signal.aborted, false);
  release();
  await Promise.resolve();
  assert.equal(calls[0][1].signal.aborted, true);
  response.resolve(listBody([rawPost()]));
  await tick();
  assert.equal(Object.keys(store.getSnapshot().posts).length, 0);
});

test('user publications have independent pagination but share normalized post entities', async context => {
  const { store } = setup(context);
  await store.loadList('feed');
  await store.loadList('user:' + fixtureUser.username);
  await store.toggleLike(postId);
  const state = store.getSnapshot();
  assert.equal(state.posts[state.lists.feed.ids[0]].isLiked, true);
  assert.equal(state.posts[state.lists['user:' + fixtureUser.username].ids[0]].likesCount, 1);
});

test('creation inserts the server-returned post once into feed and loaded own publications', async context => {
  const { store, calls } = setup(context);
  await store.loadList('feed');
  await store.loadList('user:' + fixtureUser.username);
  const body = { content: '', codeSnippet: '  first();\n\tsecond();', language: 'JavaScript' };
  const a = store.createPost(body), b = store.createPost(body);
  assert.equal(a, b);
  const created = await a;
  assert.deepEqual(store.getSnapshot().posts[created.id].codeSnippet, { code: body.codeSnippet, language: 'javascript' });
  assert.equal(store.getSnapshot().lists.feed.ids[0], created.id);
  assert.equal(store.getSnapshot().lists['user:' + fixtureUser.username].ids[0], created.id);
  assert.equal(calls.filter(([, request]) => request.method === 'POST').length, 1);
});

test('a feed response started before creation cannot remove the newly confirmed post', async context => {
  const response = deferred();
  const { store } = setup(context, { intercept: (url, request, fixture) => request.method === 'GET' ? response.promise : fixture.fetchImpl(url, request) });
  const loading = store.loadList('feed');
  const created = await store.createPost({ content: 'Fresh publication' });
  response.resolve(listBody([rawPost()]));
  await loading;
  assert.deepEqual(store.getSnapshot().lists.feed.ids, [created.id, postId]);
});

test('post deletion consumes HTTP 204 and removes all cached references and comments', async context => {
  const { store } = setup(context, { comments: [rawComment()] });
  await store.loadList('feed');
  await store.loadList('user:' + fixtureUser.username);
  await store.loadList('comments:' + postId);
  await store.removePost(postId);
  const state = store.getSnapshot();
  assert.equal(state.posts[postId], undefined);
  assert.equal(Object.keys(state.comments).length, 0);
  assert.deepEqual(state.lists.feed.ids, []);
  assert.deepEqual(state.lists['user:' + fixtureUser.username].ids, []);
  assert.equal(state.details[postId].status, 'deleted');
});

test('post ownership is enforced before requesting deletion', async context => {
  const { store, calls } = setup(context, { posts: [rawPost({ author: { ...rawPost().author, id: 'another-user' } })] });
  await store.loadList('feed');
  await assert.rejects(store.removePost(postId), { code: 'POST_FORBIDDEN' });
  await assert.rejects(store.removePost('missing-post'), { code: 'POST_NOT_FOUND' });
  assert.equal(calls.length, 1);
});

test('like/unlike use authoritative results and coalesce overlapping requests', async context => {
  const response = deferred();
  const { store, calls } = setup(context, { intercept: (url, request, fixture) => request.method === 'PUT' ? response.promise : fixture.fetchImpl(url, request) });
  await store.loadList('feed');
  const a = store.toggleLike(postId), b = store.toggleLike(postId);
  assert.equal(a, b);
  await tick();
  assert.equal(store.getSnapshot().posts[postId].isLiked, false);
  response.resolve(json({ data: { postId, likedByMe: true, likesCount: 42 } }));
  await a;
  assert.equal(store.getSnapshot().posts[postId].likesCount, 42);
  await store.toggleLike(postId);
  assert.equal(calls.at(-1)[1].method, 'DELETE');
  assert.equal(store.getSnapshot().posts[postId].isLiked, false);
});

test('failed likes retain both counters and state and release their lock', async context => {
  const { store } = setup(context, { intercept: (url, request, fixture) => request.method === 'PUT' ? apiFailure(503, 'INTERNAL_SERVER_ERROR') : fixture.fetchImpl(url, request) });
  await store.loadList('feed');
  await assert.rejects(store.toggleLike(postId), { status: 503 });
  assert.equal(store.getSnapshot().posts[postId].likesCount, 0);
  assert.equal(store.getSnapshot().posts[postId].isLiked, false);
  assert.equal(store.getSnapshot().pending['like:' + postId], false);
});

test('stale pages cannot overwrite a confirmed like', async context => {
  let delay = false;
  const response = deferred();
  const { store } = setup(context, { intercept: (url, request, fixture) => delay && request.method === 'GET' ? response.promise : fixture.fetchImpl(url, request) });
  await store.loadList('feed');
  delay = true;
  const loading = store.loadList('feed', { force: true });
  await store.toggleLike(postId);
  response.resolve(listBody([rawPost()]));
  await loading;
  assert.equal(store.getSnapshot().posts[postId].isLiked, true);
  assert.equal(store.getSnapshot().posts[postId].likesCount, 1);
});

test('comment creation sends content only, shows its response and fetches the real counter', async context => {
  const { store, calls } = setup(context);
  await store.loadList('feed');
  await store.loadList('comments:' + postId);
  const comment = await store.addComment(postId, 'Saved comment');
  assert.equal(store.getSnapshot().comments[comment.id].content, 'Saved comment');
  assert.deepEqual(store.getSnapshot().lists['comments:' + postId].ids, [comment.id]);
  assert.equal(store.getSnapshot().posts[postId].commentsCount, 1);
  assert.deepEqual(JSON.parse(calls.find(([, request]) => request.method === 'POST')[1].body), { content: 'Saved comment' });
  assert.equal(new URL(calls.at(-1)[0]).pathname, '/api/posts/' + postId);
});

test('a saved comment remains successful if only the subsequent counter refresh fails', async context => {
  let fail = false;
  const { store, fixture, calls } = setup(context, { intercept: (url, request, backend) => fail && new URL(url).pathname === '/api/posts/' + postId
    ? apiFailure(500, 'INTERNAL_SERVER_ERROR') : backend.fetchImpl(url, request) });
  await store.loadList('feed');
  fail = true;
  const saved = await store.addComment(postId, 'Committed once');
  assert.equal(fixture.comments.length, 1);
  assert.equal(store.getSnapshot().comments[saved.id].content, 'Committed once');
  assert.ok(store.getSnapshot().countErrors[postId]);
  fail = false;
  await store.refreshCount(postId);
  assert.equal(store.getSnapshot().posts[postId].commentsCount, 1);
  assert.equal(store.getSnapshot().countErrors[postId], null);
  assert.equal(calls.filter(([, request]) => request.method === 'POST').length, 1);
});

test('comment creation preserves chronological order across a partially loaded list', async context => {
  const initial = [1, 2, 3].map(number => rawComment({ id: String(number).padStart(24, '0'), createdAt: '2026-12-01T13:00:0' + number + '.000Z' }));
  const { store } = setup(context, { posts: [rawPost({ commentsCount: 3 })], comments: initial });
  await store.loadList('comments:' + postId);
  const created = await store.addComment(postId, 'Newest comment');
  await store.loadList('comments:' + postId, { more: true });
  assert.deepEqual(store.getSnapshot().lists['comments:' + postId].ids, [...initial.map(comment => comment.id), created.id]);
});

test('deleting a comment consumes 204 and reconciles the post count', async context => {
  const { store } = setup(context, { posts: [rawPost({ commentsCount: 1 })], comments: [rawComment()] });
  await store.loadList('feed');
  await store.loadList('comments:' + postId);
  await store.removeComment(postId, rawComment().id);
  assert.equal(store.getSnapshot().comments[rawComment().id], undefined);
  assert.equal(store.getSnapshot().posts[postId].commentsCount, 0);
});

test('the post author cannot delete another authors comment', async context => {
  const { store, calls } = setup(context, { comments: [rawComment({ author: { ...rawPost().author, id: 'another-user' } })] });
  await store.loadList('comments:' + postId);
  await assert.rejects(store.removeComment(postId, rawComment().id), { code: 'COMMENT_FORBIDDEN' });
  await assert.rejects(store.removeComment(postId, 'missing-comment'), { code: 'COMMENT_NOT_FOUND' });
  assert.equal(calls.filter(([, request]) => request.method === 'DELETE').length, 0);
});

test('different comment mutations cannot overlap under a single post lock', async context => {
  const response = deferred();
  const { store } = setup(context, { comments: [rawComment()], intercept: (url, request, fixture) => request.method === 'POST' ? response.promise : fixture.fetchImpl(url, request) });
  await store.loadList('comments:' + postId);
  const creating = store.addComment(postId, 'Pending comment');
  await assert.rejects(store.removeComment(postId, rawComment().id), { code: 'REQUEST_PENDING' });
  response.resolve(json({ data: { comment: rawComment({ id: '300000000000000000000002' }) } }));
  await creating;
});

test('like and comment counter refresh races preserve both authoritative fields', async context => {
  const countResponse = deferred();
  let countRead = false;
  const { store } = setup(context, { intercept: (url, request, fixture) => request.method === 'GET' && new URL(url).pathname === '/api/posts/' + postId
    ? (countRead = true, countResponse.promise) : fixture.fetchImpl(url, request) });
  await store.loadList('feed');
  const adding = store.addComment(postId, 'Counter race');
  await tick();
  assert.equal(countRead, true);
  await store.toggleLike(postId);
  countResponse.resolve(json({ data: { post: rawPost({ commentsCount: 1, likesCount: 0, likedByMe: false }) } }));
  await adding;
  assert.equal(store.getSnapshot().posts[postId].isLiked, true);
  assert.equal(store.getSnapshot().posts[postId].likesCount, 1);
  assert.equal(store.getSnapshot().posts[postId].commentsCount, 1);
});

test('disposed session stores ignore late reads and mutations', async context => {
  const response = deferred();
  const { store, changeUser } = setup(context, { intercept: () => response.promise });
  const loading = store.loadList('feed');
  store.dispose();
  changeUser(null);
  response.resolve(listBody([rawPost()]));
  await loading;
  assert.equal(Object.keys(store.getSnapshot().posts).length, 0);
  assert.throws(() => store.createPost({ content: 'Guest mutation' }), { code: 'AUTH_TOKEN_MISSING' });
});

test('a mutation response arriving after session disposal cannot populate the new account cache', async context => {
  const response = deferred();
  const { store, changeUser } = setup(context, { intercept: () => response.promise });
  const creating = store.createPost({ content: 'Previous session' });
  const outcome = creating.catch(error => error);
  await tick();
  store.dispose();
  changeUser({ ...fixtureUser, id: 'another-account' });
  response.resolve(json({ data: { post: rawPost({ content: 'Previous session' }) } }, 201));
  assert.equal((await outcome).name, 'AbortError');
  assert.equal(Object.keys(store.getSnapshot().posts).length, 0);
});

test('late detail and comment pages cannot resurrect a post deleted in the same session', async context => {
  const detail = deferred(), comments = deferred();
  let delayed = false;
  const { store } = setup(context, { intercept: (url, request, fixture) => delayed && request.method === 'GET'
    ? url.includes('/comments') ? comments.promise : detail.promise : fixture.fetchImpl(url, request) });
  await store.loadList('feed');
  delayed = true;
  const readingPost = store.loadPost(postId), readingComments = store.loadList('comments:' + postId);
  await store.removePost(postId);
  detail.resolve(json({ data: { post: rawPost() } }));
  comments.resolve(json({ data: { comments: [rawComment()], pagination: { page: 1, limit: 2, hasMore: false } } }));
  await Promise.all([readingPost, readingComments]);
  assert.equal(store.getSnapshot().posts[postId], undefined);
  assert.equal(store.getSnapshot().details[postId].status, 'deleted');
  assert.equal(Object.keys(store.getSnapshot().comments).length, 0);
});

test('Load More never dispatches beyond the backend maximum offset', async context => {
  const { store, calls } = setup(context, { limit: 50, intercept: url => {
    const page = Number(new URL(url).searchParams.get('page'));
    return json({ data: { posts: [], pagination: { page, limit: 50, hasMore: true } } });
  } });
  for (let page = 1; page <= 2001; page++) await store.loadList('feed', { more: true });
  await store.loadList('feed', { more: true });
  assert.equal(calls.length, 2001);
  assert.equal(store.getSnapshot().lists.feed.page, 2001);
  assert.equal(store.getSnapshot().lists.feed.limit, 50);
});

test('a real post-not-found read evicts cached feed/profile/comment data without invalidating another profile', async context => {
  const other = rawPost({ id: '200000000000000000000002', author: { ...rawPost().author, id: 'another-id', username: 'another_user' } });
  const { store, fixture } = setup(context, { posts: [rawPost(), other], comments: [rawComment()] });
  await store.loadList('feed');
  await store.loadList('user:' + fixtureUser.username);
  await store.loadList('user:another_user');
  await store.loadList('comments:' + postId);
  fixture.posts = [other];
  fixture.comments = [];
  await store.loadPost(postId, { force: true });
  const state = store.getSnapshot();
  assert.equal(state.posts[postId], undefined);
  assert.deepEqual(state.lists.feed.ids, [other.id]);
  assert.deepEqual(state.lists['user:' + fixtureUser.username].ids, []);
  assert.equal(state.lists['user:another_user'].dirty, false);
  assert.equal(state.details[postId].error.code, 'POST_NOT_FOUND');
  assert.equal(Object.keys(state.comments).length, 0);
});

test('comments returning POST_NOT_FOUND retire the cached post rather than leaving a stale thread', async context => {
  const { store, fixture } = setup(context);
  await store.loadList('feed');
  fixture.posts = [];
  await store.loadList('comments:' + postId);
  assert.equal(store.getSnapshot().posts[postId], undefined);
  assert.deepEqual(store.getSnapshot().lists.feed.ids, []);
  assert.equal(store.getSnapshot().details[postId].error.code, 'POST_NOT_FOUND');
});

test('a pending deletion blocks like/comment changes before sending conflicting requests', async context => {
  const deleted = deferred();
  const { store, calls } = setup(context, { comments: [rawComment()], intercept: async (url, request, fixture) => {
    const response = await fixture.fetchImpl(url, request);
    if (request.method === 'DELETE') await deleted.promise;
    return response;
  } });
  await store.loadList('feed');
  await store.loadList('comments:' + postId);
  const removing = store.removePost(postId);
  assert.throws(() => store.toggleLike(postId), { code: 'REQUEST_PENDING' });
  assert.throws(() => store.addComment(postId, 'Blocked'), { code: 'REQUEST_PENDING' });
  assert.throws(() => store.removeComment(postId, rawComment().id), { code: 'REQUEST_PENDING' });
  deleted.resolve();
  await removing;
  assert.equal(calls.filter(([, request]) => request.method !== 'GET').length, 1);
});

test('post deletion waits for the current like to finish', async context => {
  const liked = deferred();
  const { store, calls } = setup(context, { intercept: async (url, request, fixture) => {
    const response = await fixture.fetchImpl(url, request);
    if (request.method === 'PUT') await liked.promise;
    return response;
  } });
  await store.loadList('feed');
  const liking = store.toggleLike(postId);
  assert.throws(() => store.removePost(postId), { code: 'REQUEST_PENDING' });
  assert.equal(calls.filter(([, request]) => request.method === 'DELETE').length, 0);
  liked.resolve();
  await liking;
  await store.removePost(postId);
  assert.equal(store.getSnapshot().posts[postId], undefined);
});
