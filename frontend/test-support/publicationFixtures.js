export const fixtureUser = { id: '100000000000000000000001', name: 'Fixture Person', username: 'fixture_person', email: 'fixture@example.test', bio: '', avatar: '' };
export const fixtureAuthor = user => ({ id: user.id, name: user.name, username: user.username, bio: user.bio || '', avatar: user.avatar || '' });
export function rawPost(overrides = {}) {
  return { id: '200000000000000000000001', author: fixtureAuthor(fixtureUser), content: 'Real API fixture', codeSnippet: '', language: '',
    likesCount: 0, likedByMe: false, commentsCount: 0, createdAt: '2026-12-01T12:00:00.000Z', updatedAt: '2026-12-01T12:00:00.000Z', ...overrides };
}
export function rawComment(overrides = {}) {
  return { id: '300000000000000000000001', postId: rawPost().id, author: fixtureAuthor(fixtureUser), content: 'Comment fixture',
    createdAt: '2026-12-01T13:00:00.000Z', updatedAt: '2026-12-01T13:00:00.000Z', ...overrides };
}
export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
export const apiFailure = (status, code, message = 'Fixture request failed.') => json({ error: { code, message } }, status);
export const isPublicationUrl = url => /\/posts(?:\/|$)/.test(new URL(url).pathname);
export function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }

export function createPublicationFixture({ user = fixtureUser, initialPosts = [], initialComments = [] } = {}) {
  const fixture = { posts: structuredClone(initialPosts), comments: structuredClone(initialComments), calls: [] };
  const likes = new Set(initialPosts.filter(post => post.likedByMe).map(post => post.id));
  let counter = 100;
  const id = () => (++counter).toString(16).padStart(24, '0');
  const timestamp = () => new Date(Date.parse('2026-12-01T15:00:00Z') + counter * 1000).toISOString();
  function page(url, items, field) {
    const page = Number(url.searchParams.get('page') || 1), limit = Number(url.searchParams.get('limit') || 20);
    const start = (page - 1) * limit;
    return json({ data: { [field]: items.slice(start, start + limit), pagination: { page, limit, hasMore: start + limit < items.length } } });
  }
  fixture.fetchImpl = async (value, request) => {
    fixture.calls.push([value, request]);
    const url = new URL(value), path = url.pathname.replace(/^\/api/, ''), method = request.method;
    const authenticated = Boolean(request.headers.get('Authorization'));
    const dto = post => ({ ...post, likedByMe: authenticated && likes.has(post.id) });
    const body = request.body ? JSON.parse(request.body) : undefined;
    if (method !== 'GET' && !authenticated) return apiFailure(401, 'UNAUTHORIZED');
    if (path === '/posts' && method === 'GET') return page(url, fixture.posts.map(dto), 'posts');
    if (/^\/users\/[^/]+\/posts$/.test(path)) {
      const username = decodeURIComponent(path.split('/')[2]).toLowerCase();
      return page(url, fixture.posts.filter(post => post.author?.username.toLowerCase() === username).map(dto), 'posts');
    }
    if (path === '/posts' && method === 'POST') {
      const post = rawPost({ id: id(), author: fixtureAuthor(user), content: body.content || '', codeSnippet: body.codeSnippet || '', language: body.language?.toLowerCase() || '', createdAt: timestamp(), updatedAt: timestamp() });
      fixture.posts.unshift(post);
      return json({ data: { post } }, 201);
    }
    const [, , postId, resource, commentId] = path.split('/');
    const post = fixture.posts.find(item => item.id === postId);
    if (!post) return apiFailure(404, 'POST_NOT_FOUND');
    if (!resource && method === 'GET') return json({ data: { post: dto(post) } });
    if (!resource && method === 'DELETE') {
      if (post.author?.id !== user.id) return apiFailure(403, 'POST_FORBIDDEN');
      fixture.posts = fixture.posts.filter(item => item.id !== postId);
      fixture.comments = fixture.comments.filter(item => item.postId !== postId);
      return new Response(null, { status: 204 });
    }
    if (resource === 'like') {
      if (method === 'PUT' && !likes.has(postId)) { likes.add(postId); post.likesCount++; }
      if (method === 'DELETE' && likes.has(postId)) { likes.delete(postId); post.likesCount--; }
      return json({ data: { postId, likedByMe: likes.has(postId), likesCount: post.likesCount } });
    }
    if (resource === 'comments' && method === 'GET') return page(url, fixture.comments.filter(item => item.postId === postId), 'comments');
    if (resource === 'comments' && method === 'POST') {
      const comment = rawComment({ id: id(), postId, content: body.content.trim(), author: fixtureAuthor(user), createdAt: timestamp(), updatedAt: timestamp() });
      fixture.comments.push(comment);
      post.commentsCount++;
      post.updatedAt = timestamp();
      return json({ data: { comment } }, 201);
    }
    if (resource === 'comments' && method === 'DELETE') {
      const comment = fixture.comments.find(item => item.id === commentId && item.postId === postId);
      if (!comment) return apiFailure(404, 'COMMENT_NOT_FOUND');
      if (comment.author?.id !== user.id) return apiFailure(403, 'COMMENT_FORBIDDEN');
      fixture.comments = fixture.comments.filter(item => item.id !== commentId);
      post.commentsCount--;
      return new Response(null, { status: 204 });
    }
    return apiFailure(404, 'NOT_FOUND');
  };
  return fixture;
}
