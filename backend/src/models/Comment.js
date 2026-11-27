import mongoose from 'mongoose';
import { COMMENT_MAX_LENGTH } from '../utils/commentValidation.js';

const commentSchema = new mongoose.Schema({
  post: { type: mongoose.Schema.Types.ObjectId, ref: 'Post', required: true, immutable: true },
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  content: { type: String, required: true, trim: true, maxlength: COMMENT_MAX_LENGTH, cast: false },
}, { timestamps: true, collection: 'comments', strict: 'throw' });

commentSchema.index({ post: 1, createdAt: 1, _id: 1 });

export default mongoose.model('Comment', commentSchema);
