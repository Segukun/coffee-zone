import authMiddleware from './authMiddleware.js';

export default async function optionalAuthMiddleware(request, response, next) {
  if (request.get('Authorization') === undefined) return next();
  return authMiddleware(request, response, next);
}
