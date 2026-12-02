import { useEffect, useState, useSyncExternalStore } from 'react';
import api from '../services/apiClient.js';
import authApi from '../services/authApi.js';
import usersApi from '../services/usersApi.js';
import { createSessionStore } from '../services/sessionStore.js';
import { AuthContext } from './AuthContext.js';

export default function AuthProvider({ children, store: suppliedStore }) {
  const [store] = useState(() => suppliedStore || createSessionStore({ client: api, authApi, usersApi }));
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  useEffect(() => store.mount(), [store]);

  return (
    <AuthContext.Provider value={{
      ...state,
      isAuthenticated: state.status === 'authenticated',
      isInitializing: state.status === 'initializing',
      login: store.login,
      logout: store.logout,
      refreshUser: store.refreshUser,
      updateUser: store.updateUser,
      getCurrentUser: store.getCurrentUser,
      retrySession: () => store.initialize({ retry: true }),
    }}>
      {children}
    </AuthContext.Provider>
  );
}
