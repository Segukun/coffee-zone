import * as commentService from '../services/commentService.js';

export async function create(request, response) {
  const data = await commentService.createComment(request.params.id, request.user.id, request.body);
  response.set('Cache-Control', 'no-store').status(201).json({ data });
}

export async function list(request, response) {
  const data = await commentService.getComments(request.params.id, request.query);
  response.set('Cache-Control', 'no-store').json({ data });
}

export async function remove(request, response) {
  await commentService.deleteComment(request.params.id, request.params.commentId, request.user.id);
  response.set('Cache-Control', 'no-store').status(204).end();
}
