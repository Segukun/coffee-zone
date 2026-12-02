import { ApiError } from './ApiError.js';
import { readProfile } from './profileResponse.js';

export function invalidPublicationResponse() {
  return new ApiError('The API returned an unexpected publication response.', { code: 'INVALID_RESPONSE' });
}
const isCount = value => Number.isSafeInteger(value) && value >= 0;

function baseItem(raw) {
  if (!raw || typeof raw.id !== 'string' || !raw.id || typeof raw.content !== 'string'
    || typeof raw.createdAt !== 'string' || typeof raw.updatedAt !== 'string'
    || !Number.isFinite(Date.parse(raw.createdAt)) || !Number.isFinite(Date.parse(raw.updatedAt))) throw invalidPublicationResponse();
  const author = raw.author === null ? null : readProfile({ data: { user: raw.author } });
  return { id: raw.id, content: raw.content, createdAt: raw.createdAt, updatedAt: raw.updatedAt,
    author: author ? { id: author.id, name: author.name, username: author.username, bio: author.bio, avatarUrl: author.avatar } : null };
}

export function mapPost(raw) {
  const item = baseItem(raw);
  if (typeof raw.codeSnippet !== 'string' || typeof raw.language !== 'string' || !isCount(raw.likesCount)
    || typeof raw.likedByMe !== 'boolean' || !isCount(raw.commentsCount)) throw invalidPublicationResponse();
  return { ...item, codeSnippet: raw.codeSnippet ? { code: raw.codeSnippet, language: raw.language } : null,
    likesCount: raw.likesCount, isLiked: raw.likedByMe, commentsCount: raw.commentsCount };
}

export function mapComment(raw, postId) {
  const item = baseItem(raw);
  if (typeof raw.postId !== 'string' || !raw.postId || (postId && raw.postId !== postId)) throw invalidPublicationResponse();
  return { ...item, postId: raw.postId };
}

export function readPage(result, field, page, limit, postId) {
  const items = result?.data?.[field], pagination = result?.data?.pagination;
  if (!Array.isArray(items) || pagination?.page !== page || pagination.limit !== limit
    || typeof pagination.hasMore !== 'boolean') throw invalidPublicationResponse();
  return { items: items.map(item => field === 'posts' ? mapPost(item) : mapComment(item, postId)), pagination };
}

export function readLike(result, postId) {
  const value = result?.data;
  if (value?.postId !== postId || !isCount(value.likesCount) || typeof value.likedByMe !== 'boolean') throw invalidPublicationResponse();
  return { isLiked: value.likedByMe, likesCount: value.likesCount };
}
