import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthField from './AuthField.jsx';
import authApi from '../../services/authApi.js';
import { validateRegister } from '../../utils/authValidation.js';
import { authFeedback } from '../../utils/authFeedback.js';
import { ApiError } from '../../services/ApiError.js';

export default function RegisterForm() {
  const navigate = useNavigate();
  const requestRef = useRef(null);
  const [values, setValues] = useState({ name: '', username: '', email: '', password: '', confirmPassword: '' });
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => () => requestRef.current?.abort(), []);

  function handleChange(event) {
    const { name, value } = event.target;
    setValues(current => ({ ...current, [name]: value }));
    setErrors(current => ({ ...current, [name]: '', ...(name === 'password' ? { confirmPassword: '' } : {}) }));
    setNotice('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (requestRef.current) return;

    const form = event.currentTarget;
    const nextErrors = validateRegister(values);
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
      const result = await authApi.register({
        name: values.name.trim(),
        username: values.username.trim(),
        email: values.email.trim(),
        password: values.password,
      }, { signal: controller.signal });

      if (typeof result?.data?.user?.id !== 'string' || !result.data.user.id) {
        throw new ApiError('The API returned an unexpected registration response.', { code: 'INVALID_RESPONSE' });
      }

      if (!controller.signal.aborted) navigate('/login', { replace: true });
    } catch (error) {
      if (controller.signal.aborted || error.name === 'AbortError') return;
      const feedback = authFeedback(error, ['name', 'username', 'email', 'password']);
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
    <form className="auth-form" onSubmit={handleSubmit} noValidate aria-label="Sign Up" aria-busy={isSubmitting}>
      <AuthField
        id="register-name"
        name="name"
        label="Name"
        autoComplete="name"
        placeholder="Alex Morgan"
        value={values.name}
        onChange={handleChange}
        readOnly={isSubmitting}
        error={errors.name}
      />
      <AuthField
        id="register-username"
        name="username"
        label="Username"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        prefix="@"
        placeholder="alexcodes"
        value={values.username}
        onChange={handleChange}
        readOnly={isSubmitting}
        error={errors.username}
      />
      <AuthField
        id="register-email"
        name="email"
        label="Email"
        type="email"
        autoComplete="email"
        placeholder="alex.morgan@email.com"
        value={values.email}
        onChange={handleChange}
        readOnly={isSubmitting}
        error={errors.email}
      />
      <AuthField
        id="register-password"
        name="password"
        label="Password"
        type="password"
        autoComplete="new-password"
        placeholder="Create a password"
        hint="Use at least 8 characters and no more than 72 UTF-8 bytes."
        value={values.password}
        onChange={handleChange}
        readOnly={isSubmitting}
        error={errors.password}
      />
      <AuthField
        id="register-confirm-password"
        name="confirmPassword"
        label="Confirm Password"
        type="password"
        autoComplete="new-password"
        placeholder="Confirm your password"
        value={values.confirmPassword}
        onChange={handleChange}
        readOnly={isSubmitting}
        error={errors.confirmPassword}
      />
      <button className="auth-submit" type="submit" disabled={isSubmitting}>
        {isSubmitting ? 'Creating account...' : 'Sign Up'}
      </button>
      <p className="auth-form-notice" role="alert">{notice}</p>
      <p className="auth-legal-note">Terms of Service and Privacy Policy are not available yet.</p>
      <p className="auth-switch">Already have an account? <Link to="/login">Login</Link></p>
    </form>
  );
}
