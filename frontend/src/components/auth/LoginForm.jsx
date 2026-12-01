import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthField from './AuthField.jsx';
import { validateLogin } from '../../utils/authValidation.js';
import { authFeedback } from '../../utils/authFeedback.js';
import useAuth from '../../hooks/useAuth.js';

export default function LoginForm() {
  const { login, error: sessionError } = useAuth();
  const navigate = useNavigate();
  const requestRef = useRef(null);
  const [values, setValues] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => () => requestRef.current?.abort(), []);

  function handleChange(event) {
    const { name, value } = event.target;
    setValues({ ...values, [name]: value });
    setErrors({ ...errors, [name]: '' });
    setNotice('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (requestRef.current) return;
    const form = event.currentTarget;
    const nextErrors = validateLogin(values);
    setErrors(nextErrors);
    setNotice('');

    if (Object.keys(nextErrors).length) {
      form.elements.namedItem(Object.keys(nextErrors)[0]).focus();
      return;
    }

    const controller = new AbortController();
    requestRef.current = controller;
    setIsSubmitting(true);
    try {
      await login(values, { signal: controller.signal });
      if (!controller.signal.aborted) navigate('/', { replace: true });
    } catch (error) {
      if (controller.signal.aborted || error.name === 'AbortError') return;
      const feedback = authFeedback(error, ['email', 'password']);
      setErrors(feedback.fields);
      setNotice(feedback.message);
      const firstField = Object.keys(feedback.fields)[0];
      if (firstField) form.elements.namedItem(firstField).focus();
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
      if (!controller.signal.aborted) setIsSubmitting(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit} noValidate aria-label="Login" aria-busy={isSubmitting}>
      <AuthField
        id="login-email"
        name="email"
        label="Email"
        type="email"
        autoComplete="email"
        placeholder="you@example.com"
        value={values.email}
        onChange={handleChange}
        readOnly={isSubmitting}
        error={errors.email}
      />
      <AuthField
        id="login-password"
        name="password"
        label="Password"
        type="password"
        autoComplete="current-password"
        placeholder="Enter your password"
        value={values.password}
        onChange={handleChange}
        readOnly={isSubmitting}
        error={errors.password}
      />
      <div className="auth-options">
        <label className="remember-option" title="Persistent sessions are not available yet.">
          <input type="checkbox" disabled />
          Remember me
        </label>
        <button className="auth-text-button" type="button" disabled title="Password recovery is not available yet.">
          Forgot password?
        </button>
      </div>
      <button className="auth-submit" type="submit" disabled={isSubmitting}>{isSubmitting ? 'Signing in...' : 'Login'}</button>
      <p className="auth-form-notice" role="alert">{notice || sessionError?.message}</p>
      <p className="auth-switch">Don't have an account? <Link to="/register">Sign Up</Link></p>
      <p className="auth-pending-note">Your session lasts for this browser tab. Password recovery is not available yet.</p>
    </form>
  );
}
