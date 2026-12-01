import { ApiError } from '../services/ApiError.js';

export function authFeedback(error, allowedFields) {
  if (!(error instanceof ApiError)) return { fields: {}, message: 'Something went wrong. Please try again.' };
  const fields = {};
  for (const { field, message } of error.details ?? []) {
    if (allowedFields.includes(field) && !fields[field]) fields[field] = message;
  }
  const message = error.status === 429
    ? `Too many attempts. ${error.retryAfter === null ? 'Please try again later.' : `Try again in ${error.retryAfter} seconds.`}`
    : error.message;
  return { fields, message };
}
