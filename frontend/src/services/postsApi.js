import api from './apiClient.js';

const postPath = id => '/posts/' + encodeURIComponent(id);
export function createPostsApi(client = api) {
  return {
    create: (data, options) => client.post('/posts', data, { ...options, auth: true }),
    list: (query = {}, options) => client.get('/posts', { ...options, query }),
    get: (id, options) => client.get(postPath(id), options),
    byUser: (username, query = {}, options) => client.get('/users/' + encodeURIComponent(username) + '/posts', { ...options, query }),
    remove: (id, options) => client.delete(postPath(id), { ...options, auth: true }),
    like: (id, options) => client.put(postPath(id) + '/like', undefined, { ...options, auth: true }),
    unlike: (id, options) => client.delete(postPath(id) + '/like', { ...options, auth: true }),
  };
}
export default createPostsApi();
