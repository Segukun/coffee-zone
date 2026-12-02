import { useContext, useMemo, useSyncExternalStore } from 'react';
import { DataContext } from '../context/DataContext.js';
import useAuth from './useAuth.js';
import { localIdentity } from '../utils/localIdentity.js';

export default function useData() {
  const services = useContext(DataContext);
  const data = useSyncExternalStore(services.subscribe, services.getSnapshot, services.getSnapshot);
  const { user } = useAuth();
  const profile = useMemo(() => localIdentity(user), [user]);
  const currentAuthor = item => item.author?.id === user?.id && user
    ? { ...item, author: { id: user.id, name: user.name, username: user.username, bio: user.bio || '', avatarUrl: user.avatar || '' } } : item;
  const posts = Object.fromEntries(Object.entries(data.posts).map(([id, post]) => [id, currentAuthor(post)]));
  const comments = Object.fromEntries(Object.entries(data.comments).map(([id, comment]) => [id, currentAuthor(comment)]));
  return { ...data, profile, posts, comments, services };
}
