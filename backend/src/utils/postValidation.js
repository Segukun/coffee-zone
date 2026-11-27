import AppError from './AppError.js';
import { hasLength, isNonEmptyString, isObjectId, isType } from './validationUtils.js';

export const POST_LIMITS = Object.freeze({ content: 1000, codeSnippet: 5000, language: 50 });
export const MAX_POST_SKIP = 100000;
const editableFields = Object.keys(POST_LIMITS);

// Shared with the model so trusted/internal writes obey the same content rules.
export function getPostFieldErrors({ content, codeSnippet, language }) {
  const details = [];
  for (const [field, value] of Object.entries({ content, codeSnippet, language })) {
    if (!isType(value, 'string')) details.push({ field, message: 'This field must be a string.' });
    else if (!hasLength(value, { max: POST_LIMITS[field] })) {
      details.push({ field, message: `This field must not exceed ${POST_LIMITS[field]} characters.` });
    }
  }
  const hasCode = isNonEmptyString(codeSnippet);
  const hasLanguage = isNonEmptyString(language);
  if (!isNonEmptyString(content) && !hasCode) {
    details.push({ field: 'content', message: 'Provide text or a non-empty code snippet.' });
  }
  if (typeof codeSnippet === 'string' && codeSnippet.length > 0 && !hasCode) {
    details.push({ field: 'codeSnippet', message: 'Code snippet must not contain only whitespace.' });
  }
  if (hasCode !== hasLanguage) {
    details.push({ field: 'language', message: 'Provide a language with a code snippet, and omit it when there is no code.' });
  }
  return details;
}

export function validateCreatePost(input) {
  if (!isType(input, 'object') || Object.keys(input).some(field => !editableFields.includes(field))) {
    throw new AppError('Provide only content, codeSnippet and language.', 400, 'VALIDATION_ERROR');
  }
  const values = Object.fromEntries(editableFields.map(field => [field, Object.hasOwn(input, field) ? input[field] : '']));
  if (typeof values.content === 'string') values.content = values.content.trim();
  if (typeof values.language === 'string') values.language = values.language.trim().toLowerCase();
  const details = getPostFieldErrors(values);
  if (details.length) throw new AppError('Invalid post data.', 400, 'VALIDATION_ERROR', details);
  return values;
}

export function validatePostId(value) {
  if (!isObjectId(value)) {
    throw new AppError('Invalid post identifier.', 400, 'VALIDATION_ERROR', [
      { field: 'id', message: 'Enter a valid post identifier.' },
    ]);
  }
  return value;
}

export function validatePostPagination(query = {}, resource = 'posts') {
  if (!isType(query, 'object') || Object.keys(query).some(field => !['page', 'limit'].includes(field))) {
    throw new AppError('Provide only page and limit query parameters.', 400, 'VALIDATION_ERROR');
  }
  const values = { page: 1, limit: 20 };
  for (const field of ['page', 'limit']) {
    if (query[field] === undefined) continue;
    if (typeof query[field] !== 'string' || !/^[1-9]\d*$/.test(query[field])
      || !Number.isSafeInteger(Number(query[field])) || (field === 'limit' && Number(query[field]) > 50)) {
      throw new AppError('Invalid pagination.', 400, 'VALIDATION_ERROR', [
        { field, message: field === 'limit' ? 'Limit must be an integer from 1 to 50.' : 'Page must be a positive safe integer.' },
      ]);
    }
    values[field] = Number(query[field]);
  }
  const skip = (values.page - 1) * values.limit;
  if (!Number.isSafeInteger(skip) || skip > MAX_POST_SKIP) {
    throw new AppError('Pagination exceeds the supported range.', 400, 'VALIDATION_ERROR', [
      { field: 'page', message: `The requested offset must not exceed ${MAX_POST_SKIP} ${resource}.` },
    ]);
  }
  return { ...values, skip };
}
