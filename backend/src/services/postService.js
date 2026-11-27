import Post from '../models/Post.js';
import User from '../models/User.js';
import Comment from '../models/Comment.js';
import { runTransaction } from '../config/databaseTransactions.js';
import AppError from '../utils/AppError.js';
import { isObjectId } from '../utils/validationUtils.js';
import { normalizeUsername } from '../utils/userValidation.js';
import { validateCreatePost, validatePostId, validatePostPagination } from '../utils/postValidation.js';
import { serializePost } from '../utils/postSerialization.js';

const postFields = '_id author content codeSnippet language likes commentsCount createdAt updatedAt';
const publicAuthor = { path: 'author', select: 'name username bio avatar createdAt' };
const notFound = () => new AppError('Post not found.', 404, 'POST_NOT_FOUND');

async function findPage(filter, { page, limit, skip }, viewerId) {
  const posts = await Post.find(filter).select(postFields).sort({ createdAt: -1, _id: -1 })
    .skip(skip).limit(limit + 1).populate(publicAuthor).lean().exec();
  return {
    posts: posts.slice(0, limit).map(post => serializePost(post, viewerId)),
    pagination: { page, limit, hasMore: posts.length > limit },
  };
}

export async function createPost(userId, input) {
  const values = validateCreatePost(input);
  if (!isObjectId(userId) || !await User.findById(userId).select('_id').exec()) {
    throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
  }
  const post = await Post.create({ ...values, author: userId });
  await post.populate(publicAuthor);
  return { post: serializePost(post, userId) };
}

export async function getFeed(query, viewerId) {
  return findPage({}, validatePostPagination(query), viewerId);
}

export async function getPost(id, viewerId) {
  validatePostId(id);
  const post = await Post.findById(id).select(postFields).populate(publicAuthor).lean().exec();
  if (!post) throw notFound();
  return { post: serializePost(post, viewerId) };
}

export async function getUserPosts(value, query, viewerId) {
  const username = normalizeUsername(value);
  const pagination = validatePostPagination(query);
  const user = await User.findOne({ username }).collation({ locale: 'en', strength: 2 }).select('_id').exec();
  if (!user) throw new AppError('Profile not found.', 404, 'USER_NOT_FOUND');
  return findPage({ author: user._id }, pagination, viewerId);
}

export async function deletePost(id, userId) {
  validatePostId(id);
  if (!isObjectId(userId)) throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
  return runTransaction(async session => {
    // Ownership remains part of the mutation. The Post write also serializes comment creation.
    const deleted = await Post.findOneAndDelete({ _id: id, author: userId }).select('_id').session(session).lean().exec();
    if (!deleted) {
      if (!await Post.exists({ _id: id }).session(session)) throw notFound();
      throw new AppError('Only the author can delete this post.', 403, 'POST_FORBIDDEN');
    }
    await Comment.deleteMany({ post: id }).session(session).exec();
  });
}
