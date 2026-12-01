import { Link, NavLink } from 'react-router-dom';
import { IoHomeOutline, IoSettingsOutline } from 'react-icons/io5';
import { CgProfile } from 'react-icons/cg';
import Avatar from '../common/Avatar.jsx';
import BrandLogo from '../common/BrandLogo.jsx';
import useAuth from '../../hooks/useAuth.js';

const navigationItems = [
  { to: '/', label: 'Home', icon: IoHomeOutline },
  { to: '/profile', label: 'Profile', icon: CgProfile },
  { to: '/settings', label: 'Settings', icon: IoSettingsOutline },
];

export default function Sidebar() {
  const { user, isAuthenticated, status, logout } = useAuth();
  const initials = user?.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();

  return (
    <aside className="sidebar" aria-label="Main sidebar">
      <Link className="sidebar-brand" to="/" aria-label="Coffee Zone · Home"><BrandLogo /></Link>
      {isAuthenticated
        ? <button className="outline-link session-mobile-control" type="button" onClick={logout}>Logout</button>
        : <Link className="outline-link session-mobile-control" to="/login">Login</Link>}
      <nav className="main-nav" aria-label="Main navigation">
        {navigationItems.map(({ to, label, icon: NavigationIcon }) => (
          <NavLink key={to} to={to} end className={({ isActive }) => `nav-link${isActive ? ' is-active' : ''}`}>
            <NavigationIcon className="icon" size={24} aria-hidden="true" focusable="false" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="sidebar-bottom">
        {isAuthenticated ? <>
          <Link className="user-placeholder" to="/profile" aria-label="Your account profile">
            <Avatar initials={initials} src={user.avatar} accent />
            <div><strong>{user.name}</strong><span>@{user.username}</span></div>
          </Link>
          <button className="outline-link session-logout" type="button" onClick={logout}>Logout</button>
        </> : <Link className="outline-link" to="/login">{status === 'initializing' ? 'Checking session...' : 'Login'}</Link>}
        <p className="sidebar-copyright">Coffee Zone © 2026</p>
      </div>
    </aside>
  );
}
