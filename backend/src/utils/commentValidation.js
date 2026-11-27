import AppError from './AppError.js';
import { hasLength, isNonEmptyString, isObjectId, isType } from './validationUtils.js';

export const COMMENT_MAX_LENGTH = 500;

export function validateCreateComment(input) {
  if (!isType(input, 'object') || Object.keys(input).length !== 1 || !Object.hasOwn(input, 'content')) {
    throw new AppError('Provide only comment content.', 400, 'VALIDATION_ERROR');
  }
  if (!isNonEmptyString(input.content) || !hasLength(input.content.trim(), { max: COMMENT_MAX_LENGTH })) {
    throw new AppError('Invalid comment data.', 400, 'VALIDATION_ERROR', [
      { field: 'content', message: 'Content must be a non-empty string of up to 500 characters.' },
    ]);
  }
  return { content: input.content.trim() };
}

export function validateCommentId(value) {
  if (!isObjectId(value)) {
    throw new AppError('Invalid comment identifier.', 400, 'VALIDATION_ERROR', [
      { field: 'commentId', message: 'Enter a valid comment identifier.' },
    ]);
  }
  return value;
}
