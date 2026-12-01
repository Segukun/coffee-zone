import { Navigate, Outlet } from 'react-router-dom';
import useAuth from '../hooks/useAuth.js';
import SessionStatus from '../components/auth/SessionStatus.jsx';
import { authRouteDecision } from './authRouteDecision.js';

export default function AuthGuard({ access }) {
  const { status } = useAuth();
  const decision = authRouteDecision(status, access);
  if (decision === 'wait') return <SessionStatus />;
  if (decision === 'login') return <Navigate to="/login" replace />;
  if (decision === 'home') return <Navigate to="/" replace />;
  return <Outlet />;
}
