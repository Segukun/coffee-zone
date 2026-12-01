import { BrowserRouter } from 'react-router-dom';
import DataProvider from './context/DataProvider.jsx';
import AuthProvider from './context/AuthProvider.jsx';
import useAuth from './hooks/useAuth.js';
import AppRouter from './routes/AppRouter.jsx';

function SessionContent() {
  const { sessionRevision } = useAuth();
  return (
    <DataProvider key={sessionRevision}>
      <AppRouter />
    </DataProvider>
  );
}

export default function App() {
  return <AuthProvider><BrowserRouter><SessionContent /></BrowserRouter></AuthProvider>;
}
