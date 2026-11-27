import mongoose from 'mongoose';
import { getPostFieldErrors, POST_LIMITS } from '../utils/postValidation.js';

const postSchema = new mongoose.Schema({
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  content: { type: String, default: '', trim: true, maxlength: POST_LIMITS.content },
  codeSnippet: { type: String, default: '', maxlength: POST_LIMITS.codeSnippet },
  language: { type: String, default: '', trim: true, lowercase: true, maxlength: POST_LIMITS.language },
  likes: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: [], required: true },
  commentsCount: { type: Number, default: 0, required: true, min: 0, validate: Number.isSafeInteger },
}, { timestamps: true, collection: 'posts', strict: 'throw' });

postSchema.pre('validate', async function () {
  for (const { field, message } of getPostFieldErrors(this)) this.invalidate(field, message);
});

postSchema.index({ createdAt: -1, _id: -1 });
postSchema.index({ author: 1, createdAt: -1, _id: -1 });

export default mongoose.model('Post', postSchema);
