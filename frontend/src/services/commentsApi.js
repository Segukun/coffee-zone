import api from './apiClient.js';

const commentsPath = postId => '/posts/' + encodeURIComponent(postId) + '/comments';
export function createCommentsApi(client = api) {
  return {
    list: (postId, query = {}, options) => client.get(commentsPath(postId), { ...options, query }),
    create: (postId, content, options) => client.post(commentsPath(postId), { content }, { ...options, auth: true }),
    remove: (postId, commentId, options) => client.delete(commentsPath(postId) + '/' + encodeURIComponent(commentId), { ...options, auth: true }),
  };
}
export default createCommentsApi();
