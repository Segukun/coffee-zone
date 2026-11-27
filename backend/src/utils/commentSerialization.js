import { serializePublicProfile } from './userSerialization.js';

export function serializeComment(comment) {
  return {
    id: comment._id.toString(),
    postId: comment.post.toString(),
    author: comment.author ? serializePublicProfile(comment.author) : null,
    content: comment.content,
    createdAt: comment.createdAt,
    updatedAt: comment.updatedAt,
  };
}
