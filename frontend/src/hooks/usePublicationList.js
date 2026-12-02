import { useEffect } from 'react';
import useData from './useData.js';
import useAuth from './useAuth.js';
import { emptyPublicationList } from '../services/publicationsStore.js';

export default function usePublicationList(key) {
  const { services, lists, posts, comments } = useData();
  const { status } = useAuth();
  const ready = !['initializing', 'authenticating'].includes(status);
  useEffect(() => {
    if (ready) return services.watchList(key);
  }, [key, services, ready]);
  const list = lists[key] || emptyPublicationList;
  const entities = key.startsWith('comments:') ? comments : posts;
  return { list, items: list.ids.map(id => entities[id]).filter(Boolean),
    loadMore: () => services.loadList(key, { more: true }),
    retry: () => services.loadList(key, { more: list.page > 0 }) };
}
