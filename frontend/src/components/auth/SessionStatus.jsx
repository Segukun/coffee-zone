import useAuth from '../../hooks/useAuth.js';

export default function SessionStatus() {
  const { status, retrySession, logout } = useAuth();
  return (
    <section className="session-status" aria-label="Account session">
      {status === 'unavailable' ? <>
        <h1>Unable to verify your session</h1>
        <p role="alert">Check your connection and try again. Your saved session has been kept.</p>
        <button className="outline-link" type="button" onClick={retrySession}>Try again</button>
        <button className="auth-text-button" type="button" onClick={logout}>Clear session</button>
      </> : <p role="status">{status === 'authenticating' ? 'Signing in...' : 'Checking your session...'}</p>}
    </section>
  );
}
