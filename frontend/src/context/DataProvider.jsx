import { useEffect, useState } from 'react';
import { createPublicationsStore } from '../services/publicationsStore.js';
import postsApi from '../services/postsApi.js';
import commentsApi from '../services/commentsApi.js';
import { DataContext } from './DataContext.js';
import useAuth from '../hooks/useAuth.js';

export default function DataProvider({ children }) {
  const { getCurrentUser } = useAuth();
  const [services] = useState(() => createPublicationsStore({ postsApi, commentsApi, getUser: getCurrentUser }));

  useEffect(() => services.mount(), [services]);

  return <DataContext.Provider value={services}>{children}</DataContext.Provider>;
}
