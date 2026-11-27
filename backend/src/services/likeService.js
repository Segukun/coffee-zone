import Post from '../models/Post.js';
import User from '../models/User.js';
import AppError from '../utils/AppError.js';
import { isObjectId, isType } from '../utils/validationUtils.js';
import { validatePostId } from '../utils/postValidation.js';

export async function setPostLike(postId, userId, liked, input) {
  validatePostId(postId);
  if (input !== undefined && (!isType(input, 'object') || Object.keys(input).length)) {
    throw new AppError('Like operations do not accept body fields.', 400, 'VALIDATION_ERROR');
  }
  if (!isObjectId(userId) || !await User.findById(userId).select('_id').exec()) {
    throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
  }
  const update = liked ? { $addToSet: { likes: userId } } : { $pull: { likes: userId } };
  const post = await Post.findByIdAndUpdate(postId, update, {
    returnDocument: 'after', runValidators: true, timestamps: false,
  }).select('_id likes').lean().exec();
  if (!post) throw new AppError('Post not found.', 404, 'POST_NOT_FOUND');
  const likes = post.likes ?? [];
  return {
    postId: post._id.toString(),
    likedByMe: likes.some(id => id.toString() === userId),
    likesCount: likes.length,
  };
}
