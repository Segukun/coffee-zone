import { ApiError } from './ApiError.js';

export function readProfile(result, { privateProfile = false } = {}) {
  const user = result?.data?.user;
  if (!user || ['id', 'name', 'username'].some(key => typeof user[key] !== 'string' || !user[key].trim())
    || (privateProfile && typeof user.email !== 'string')
    || ['bio', 'avatar', 'createdAt', 'updatedAt'].some(key => user[key] !== undefined && typeof user[key] !== 'string')) {
    throw new ApiError('The API returned an unexpected profile response.', { code: 'INVALID_RESPONSE' });
  }
  const fields = ['id', 'name', 'username', 'bio', 'avatar', 'createdAt', ...(privateProfile ? ['email', 'updatedAt'] : [])];
  return { bio: '', avatar: '', ...Object.fromEntries(fields.filter(key => user[key] !== undefined).map(key => [key, user[key]])) };
}
