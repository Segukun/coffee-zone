import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import AppLayout from '../layouts/AppLayout.jsx';
import AuthLayout from '../layouts/AuthLayout.jsx';
import HomePage from '../pages/HomePage.jsx';
import ProfilePage from '../pages/ProfilePage.jsx';
import SettingsPage from '../pages/SettingsPage.jsx';
import ThreadPage from '../pages/ThreadPage.jsx';
import LoginPage from '../pages/LoginPage.jsx';
import RegisterPage from '../pages/RegisterPage.jsx';
import NotFoundPage from '../pages/NotFoundPage.jsx';
import AuthGuard from './AuthGuard.jsx';

function LegacyCommentRoute() {
  const { postId } = useParams();
  return <Navigate to={'/posts/' + encodeURIComponent(postId)} replace />;
}

export default function AppRouter() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<HomePage />} />
        <Route path="profile/:username" element={<ProfilePage />} />
        <Route element={<AuthGuard access="private" />}>
          <Route path="profile" element={<ProfilePage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
        <Route path="posts/:postId" element={<ThreadPage />} />
        <Route path="posts/:postId/comments/:commentId" element={<LegacyCommentRoute />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
      <Route element={<AuthLayout />}>
        <Route element={<AuthGuard access="guest" />}>
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
