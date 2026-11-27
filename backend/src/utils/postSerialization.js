import { serializePublicProfile } from './userSerialization.js';

export function serializePost(post, viewerId) {
  const likes = Array.isArray(post.likes) ? post.likes : [];
  return {
    id: post._id.toString(),
    author: post.author ? serializePublicProfile(post.author) : null,
    content: post.content ?? '',
    codeSnippet: post.codeSnippet ?? '',
    language: post.language ?? '',
    likesCount: likes.length,
    likedByMe: Boolean(viewerId && likes.some(id => id?.toString() === viewerId)),
    commentsCount: post.commentsCount ?? 0,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
  };
}
