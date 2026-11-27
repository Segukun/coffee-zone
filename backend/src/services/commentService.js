import Comment from '../models/Comment.js';
import Post from '../models/Post.js';
import User from '../models/User.js';
import AppError from '../utils/AppError.js';
import { runTransaction } from '../config/databaseTransactions.js';
import { isObjectId } from '../utils/validationUtils.js';
import { validateCreateComment, validateCommentId } from '../utils/commentValidation.js';
import { validatePostId, validatePostPagination } from '../utils/postValidation.js';
import { serializeComment } from '../utils/commentSerialization.js';

const publicAuthorFields = 'name username bio avatar createdAt';
const postNotFound = () => new AppError('Post not found.', 404, 'POST_NOT_FOUND');
const counterConflict = () => new AppError('The post comment count requires reconciliation.', 409, 'COMMENT_COUNT_CONFLICT');

async function requireUser(userId, session) {
  if (!isObjectId(userId)) throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
  const user = await User.findById(userId).select(publicAuthorFields).session(session).exec();
  if (!user) throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
  return user;
}

function validCounter(post, delta) {
  if (!Number.isSafeInteger(post.commentsCount) || post.commentsCount < 0
    || !Number.isSafeInteger(post.commentsCount + delta) || post.commentsCount + delta < 0) throw counterConflict();
}

export async function createComment(postId, userId, input) {
  validatePostId(postId);
  const { content } = validateCreateComment(input);
  return runTransaction(async session => {
    const user = await requireUser(userId, session);
    const post = await Post.findById(postId).select('_id commentsCount').session(session).lean().exec();
    if (!post) throw postNotFound();
    validCounter(post, 1);
    // This write contends with post deletion before any comment can be inserted.
    const update = await Post.updateOne({ _id: postId, commentsCount: post.commentsCount },
      { $inc: { commentsCount: 1 } }, { session, runValidators: true }).exec();
    if (update.matchedCount !== 1) throw counterConflict();
    const [comment] = await Comment.create([{ post: postId, author: userId, content }], { session });
    return { comment: serializeComment({ ...comment.toObject(), author: user }) };
  });
}

export async function getComments(postId, query) {
  validatePostId(postId);
  const { page, limit, skip } = validatePostPagination(query, 'comments');
  if (!await Post.exists({ _id: postId })) throw postNotFound();
  const comments = await Comment.find({ post: postId }).select('_id post author content createdAt updatedAt')
    .sort({ createdAt: 1, _id: 1 }).skip(skip).limit(limit + 1)
    .populate({ path: 'author', select: publicAuthorFields }).lean().exec();
  return {
    comments: comments.slice(0, limit).map(serializeComment),
    pagination: { page, limit, hasMore: comments.length > limit },
  };
}

export async function deleteComment(postId, commentId, userId) {
  validatePostId(postId);
  validateCommentId(commentId);
  return runTransaction(async session => {
    await requireUser(userId, session);
    const deleted = await Comment.findOneAndDelete({ _id: commentId, post: postId, author: userId })
      .select('_id').session(session).lean().exec();
    const post = await Post.findById(postId).select('_id commentsCount').session(session).lean().exec();
    if (!post) throw postNotFound();
    if (!deleted) {
      if (!await Comment.exists({ _id: commentId, post: postId }).session(session)) {
        throw new AppError('Comment not found.', 404, 'COMMENT_NOT_FOUND');
      }
      throw new AppError('Only the author can delete this comment.', 403, 'COMMENT_FORBIDDEN');
    }
    validCounter(post, -1);
    const update = await Post.updateOne({ _id: postId, commentsCount: post.commentsCount },
      { $inc: { commentsCount: -1 } }, { session, runValidators: true }).exec();
    if (update.matchedCount !== 1) throw counterConflict();
  });
}
