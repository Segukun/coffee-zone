import { setPostLike } from '../services/likeService.js';

export async function like(request, response) {
  const data = await setPostLike(request.params.id, request.user.id, true, request.body);
  response.set('Cache-Control', 'no-store').json({ data });
}

export async function unlike(request, response) {
  const data = await setPostLike(request.params.id, request.user.id, false, request.body);
  response.set('Cache-Control', 'no-store').json({ data });
}
