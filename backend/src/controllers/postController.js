import * as postService from '../services/postService.js';

export async function create(request, response) {
  const data = await postService.createPost(request.user.id, request.body);
  response.set('Cache-Control', 'no-store').status(201).json({ data });
}

export async function feed(request, response) {
  const data = await postService.getFeed(request.query, request.user?.id);
  response.set('Cache-Control', 'no-store').json({ data });
}

export async function detail(request, response) {
  const data = await postService.getPost(request.params.id, request.user?.id);
  response.set('Cache-Control', 'no-store').json({ data });
}

export async function byUser(request, response) {
  const data = await postService.getUserPosts(request.params.username, request.query, request.user?.id);
  response.set('Cache-Control', 'no-store').json({ data });
}

export async function remove(request, response) {
  await postService.deletePost(request.params.id, request.user.id);
  response.set('Cache-Control', 'no-store').status(204).end();
}
