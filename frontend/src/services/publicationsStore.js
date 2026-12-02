import { ApiError } from './ApiError.js';
import { mapPost, mapComment, readPage, readLike, invalidPublicationResponse } from './publicationMapping.js';
import { nextPublicationPage } from '../utils/publicationPagination.js';

export const emptyPublicationList = Object.freeze({ ids: [], page: 0, limit: 20, hasMore: false, status: 'idle', error: null, dirty: false });
const cancelled = () => new DOMException('Request was cancelled.', 'AbortError');
const unique = values => [...new Set(values)];

export function createPublicationsStore({ postsApi, commentsApi, getUser, limit = 20 }) {
  let state = { posts: {}, comments: {}, lists: {}, details: {}, pending: {}, countErrors: {} };
  const listeners = new Set(), requests = new Map(), actions = new Map(), watchers = new Map();
  const postVersions = new Map(), commentVersions = new Map(), deletedPosts = new Set(), deletedComments = new Set();
  const likeVersions = new Map(), countVersions = new Map(), actionKinds = new Map();
  let scope = new AbortController(), clock = 0, mounts = 0;
  const patch = changes => { state = { ...state, ...changes }; for (const listener of listeners) listener(); };
  const list = key => state.lists[key] || emptyPublicationList;
  const setList = (key, value) => patch({ lists: { ...state.lists, [key]: { ...list(key), ...value } } });
  const auth = () => ({ auth: Boolean(getUser()) });
  const requireUser = () => { if (!getUser()) throw new ApiError('Please log in to continue.', { code: 'AUTH_TOKEN_MISSING' }); };
  function work(signal) {
    const controller = new AbortController();
    return { controller, userId: getUser()?.id, stamp: clock,
      signal: AbortSignal.any([scope.signal, controller.signal, ...(signal ? [signal] : [])]) };
  }
  function guard(job) { if (job.signal.aborted || job.userId !== getUser()?.id) throw cancelled(); }
  function mergeItems(items, field, stamp) {
    const next = { ...state[field] }, versions = field === 'posts' ? postVersions : commentVersions;
    const deleted = field === 'posts' ? deletedPosts : deletedComments;
    for (const item of items) if (!deleted.has(item.id)) {
      if (field === 'posts') {
        const previous = next[item.id];
        next[item.id] = { ...item,
          ...(previous && (likeVersions.get(item.id) || 0) > stamp ? { isLiked: previous.isLiked, likesCount: previous.likesCount } : {}),
          ...(previous && (countVersions.get(item.id) || 0) > stamp ? { commentsCount: previous.commentsCount, updatedAt: previous.updatedAt } : {}) };
      } else if ((versions.get(item.id) || 0) <= stamp) next[item.id] = item;
    }
    return next;
  }
  function sortComments(ids, entities = state.comments) {
    return unique(ids).filter(id => entities[id] && !deletedComments.has(id))
      .sort((a, b) => Date.parse(entities[a].createdAt) - Date.parse(entities[b].createdAt) || a.localeCompare(b));
  }

  function rejectDeletingPost(id) {
    if (state.pending['delete-post:' + id]) throw new ApiError('Please wait for this publication to finish deleting.', { code: 'REQUEST_PENDING' });
  }

  function forgetPost(id, detail) {
    const previous = state.posts[id], posts = { ...state.posts }, comments = { ...state.comments }, lists = { ...state.lists };
    const username = previous?.author?.id === getUser()?.id ? getUser()?.username : previous?.author?.username;
    const ownerKey = username ? 'user:' + username.toLowerCase() : null;
    deletedPosts.add(id);
    delete posts[id];
    requests.get('comments:' + id)?.job.controller.abort();
    for (const [commentId, comment] of Object.entries(comments)) if (comment.postId === id) { deletedComments.add(commentId); delete comments[commentId]; }
    const affected = [];
    for (const [key, value] of Object.entries(lists)) {
      if (key === 'feed' || key === ownerKey || (!key.startsWith('comments:') && value.ids.includes(id))) {
        lists[key] = { ...value, ids: value.ids.filter(postId => postId !== id), dirty: true };
        affected.push(key);
      }
    }
    delete lists['comments:' + id];
    patch({ posts, comments, lists, details: { ...state.details, [id]: detail } });
    for (const key of affected) if (watchers.get(key)) loadList(key, { force: true });
  }

  function loadList(key, { more = false, force = false } = {}) {
    if (requests.has(key) && !requests.get(key).job.signal.aborted && !force) return requests.get(key).promise;
    const previous = list(key);
    if (!force && !more && previous.status === 'ready' && !previous.dirty) return Promise.resolve();
    if (more && !previous.hasMore && previous.page && !previous.dirty) return Promise.resolve();
    const page = nextPublicationPage(previous.page, limit, { more, dirty: previous.dirty });
    if (page === null) return Promise.resolve();
    requests.get(key)?.job.controller.abort();
    const job = work(), isComments = key.startsWith('comments:'), field = isComments ? 'comments' : 'posts';
    const postId = isComments ? key.slice(9) : undefined;
    setList(key, { status: 'loading', error: null });
    const record = { job };
    record.promise = (async () => {
      try {
        const options = { ...auth(), signal: job.signal }, query = { page, limit };
        const result = isComments ? await commentsApi.list(postId, query, options)
          : key === 'feed' ? await postsApi.list(query, options) : await postsApi.byUser(key.slice(5), query, options);
        guard(job);
        if (isComments && deletedPosts.has(postId)) return;
        const resultPage = readPage(result, field, page, limit, postId);
        const entities = mergeItems(resultPage.items, field, job.stamp);
        const versions = isComments ? commentVersions : postVersions, deleted = isComments ? deletedComments : deletedPosts;
        const newer = list(key).ids.filter(id => (versions.get(id) || 0) > job.stamp);
        let ids = unique([...(page > 1 ? list(key).ids : newer), ...resultPage.items.map(item => item.id)])
          .filter(id => entities[id] && !deleted.has(id));
        if (isComments) ids = sortComments(ids, entities);
        patch({ [field]: entities, lists: { ...state.lists, [key]: { ids, page, limit, hasMore: resultPage.pagination.hasMore, status: 'ready', error: null, dirty: false } } });
      } catch (error) {
        if (requests.get(key) !== record) return;
        if (isComments && error.status === 404 && error.code === 'POST_NOT_FOUND') {
          forgetPost(postId, { status: 'error', error });
          return;
        }
        if (isComments && deletedPosts.has(postId)) return;
        if (job.signal.aborted || error.name === 'AbortError') setList(key, { status: list(key).page ? 'ready' : 'idle' });
        else setList(key, { status: 'error', error });
      } finally { if (requests.get(key) === record) requests.delete(key); }
    })();
    requests.set(key, record);
    return record.promise;
  }

  function loadPost(id, { force = false } = {}) {
    if (deletedPosts.has(id)) return Promise.resolve();
    const key = 'post:' + id;
    if (requests.has(key) && !requests.get(key).job.signal.aborted && !force) return requests.get(key).promise;
    if (!force && state.details[id]?.status === 'ready') return Promise.resolve(state.posts[id]);
    requests.get(key)?.job.controller.abort();
    const job = work(), record = { job };
    patch({ details: { ...state.details, [id]: { status: 'loading', error: null } } });
    record.promise = (async () => {
      try {
        const result = await postsApi.get(id, { ...auth(), signal: job.signal });
        guard(job);
        if (deletedPosts.has(id)) throw cancelled();
        const post = mapPost(result?.data?.post);
        if (post.id !== id) throw invalidPublicationResponse();
        patch({ posts: mergeItems([post], 'posts', job.stamp), details: { ...state.details, [id]: { status: 'ready', error: null } } });
        return state.posts[id];
      } catch (error) {
        if (requests.get(key) !== record || job.signal.aborted || error.name === 'AbortError') return;
        if (error.status === 404 && error.code === 'POST_NOT_FOUND') {
          forgetPost(id, { status: 'error', error });
          return undefined;
        }
        patch({ details: { ...state.details, [id]: { status: 'error', error } } });
        return undefined;
      } finally { if (requests.get(key) === record) requests.delete(key); }
    })();
    requests.set(key, record);
    return record.promise;
  }

  async function refreshCount(id) {
    const post = await loadPost(id, { force: true });
    if (scope.signal.aborted) return;
    patch({ countErrors: { ...state.countErrors, [id]: post ? null : state.details[id]?.error } });
  }

  function mutate(key, operation, signal, kind = key) {
    if (actions.has(key)) return actionKinds.get(key) === kind ? actions.get(key)
      : Promise.reject(new ApiError('Please wait for the current comment change to finish.', { code: 'REQUEST_PENDING' }));
    requireUser();
    const job = work(signal);
    patch({ pending: { ...state.pending, [key]: true, [kind]: true } });
    const promise = Promise.resolve().then(async () => {
      guard(job);
      return operation(job);
    }).finally(() => {
      if (actions.get(key) === promise) {
        actions.delete(key);
        actionKinds.delete(key);
        patch({ pending: { ...state.pending, [key]: false, [kind]: false } });
      }
    });
    actions.set(key, promise);
    actionKinds.set(key, kind);
    return promise;
  }

  function watch(key, loader) {
    watchers.set(key, (watchers.get(key) || 0) + 1);
    loader();
    return () => {
      watchers.set(key, (watchers.get(key) || 1) - 1);
      queueMicrotask(() => { if (!watchers.get(key)) requests.get(key)?.job.controller.abort(); });
    };
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    loadList, loadPost, refreshCount,
    watchList: key => watch(key, () => loadList(key)),
    watchPost: id => watch('post:' + id, () => loadPost(id)),
    createPost(body, { signal } = {}) {
      return mutate('create-post', async job => {
        const result = await postsApi.create(body, { signal: job.signal });
        guard(job);
        const post = mapPost(result?.data?.post);
        postVersions.set(post.id, ++clock);
        const lists = { ...state.lists };
        for (const [key, value] of Object.entries(lists)) if (key === 'feed' || key === 'user:' + getUser().username.toLowerCase()) {
          lists[key] = { ...value, ids: unique([post.id, ...value.ids]) };
        }
        patch({ posts: { ...state.posts, [post.id]: post }, lists });
        return post;
      }, signal);
    },
    toggleLike(id) {
      rejectDeletingPost(id);
      return mutate('like:' + id, async job => {
        const post = state.posts[id];
        if (!post) throw new ApiError('Post not found.', { status: 404, code: 'POST_NOT_FOUND' });
        postVersions.set(id, ++clock);
        likeVersions.set(id, clock);
        const result = await (post.isLiked ? postsApi.unlike : postsApi.like)(id, { signal: job.signal });
        guard(job);
        if (deletedPosts.has(id)) throw cancelled();
        const confirmed = readLike(result, id);
        postVersions.set(id, ++clock);
        likeVersions.set(id, clock);
        patch({ posts: { ...state.posts, [id]: { ...state.posts[id], ...confirmed } } });
        return confirmed;
      });
    },
    removePost(id) {
      if (state.pending['like:' + id] || state.pending['comments-write:' + id]) {
        throw new ApiError('Please wait for the current publication change to finish.', { code: 'REQUEST_PENDING' });
      }
      return mutate('delete-post:' + id, async job => {
        if (!state.posts[id]) throw new ApiError('Post not found.', { status: 404, code: 'POST_NOT_FOUND' });
        if (state.posts[id]?.author?.id !== getUser().id) throw new ApiError('Only the author can delete this post.', { status: 403, code: 'POST_FORBIDDEN' });
        const result = await postsApi.remove(id, { signal: job.signal });
        guard(job);
        if (result !== null) throw invalidPublicationResponse();
        forgetPost(id, { status: 'deleted', error: null });
      });
    },
    addComment(postId, content, { signal } = {}) {
      rejectDeletingPost(postId);
      return mutate('comments-write:' + postId, async job => {
        const result = await commentsApi.create(postId, content, { signal: job.signal });
        guard(job);
        if (deletedPosts.has(postId)) throw cancelled();
        const comment = mapComment(result?.data?.comment, postId);
        commentVersions.set(comment.id, ++clock);
        postVersions.set(postId, clock);
        countVersions.set(postId, clock);
        const comments = { ...state.comments, [comment.id]: comment }, key = 'comments:' + postId;
        patch({ comments, lists: { ...state.lists, [key]: { ...list(key), ids: sortComments([...list(key).ids, comment.id], comments) } } });
        await refreshCount(postId);
        guard(job);
        return comment;
      }, signal, 'create-comment:' + postId);
    },
    removeComment(postId, id) {
      rejectDeletingPost(postId);
      return mutate('comments-write:' + postId, async job => {
        if (!state.comments[id]) throw new ApiError('Comment not found.', { status: 404, code: 'COMMENT_NOT_FOUND' });
        if (state.comments[id]?.author?.id !== getUser().id) throw new ApiError('Only the author can delete this comment.', { status: 403, code: 'COMMENT_FORBIDDEN' });
        const result = await commentsApi.remove(postId, id, { signal: job.signal });
        guard(job);
        if (result !== null) throw invalidPublicationResponse();
        deletedComments.add(id);
        postVersions.set(postId, ++clock);
        countVersions.set(postId, clock);
        const comments = { ...state.comments }, key = 'comments:' + postId;
        delete comments[id];
        patch({ comments, lists: { ...state.lists, [key]: { ...list(key), ids: list(key).ids.filter(commentId => commentId !== id), dirty: true } } });
        await refreshCount(postId);
        if (watchers.get(key)) await loadList(key, { force: true });
        guard(job);
      }, undefined, 'delete-comment:' + id);
    },
    mount() {
      mounts++;
      return () => {
        mounts--;
        queueMicrotask(() => { if (!mounts) { scope.abort(); actions.clear(); } });
      };
    },
    dispose() { scope.abort(); actions.clear(); },
  };
}
