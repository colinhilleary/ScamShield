import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';

import { errorMessage } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import FormField from '../components/FormField.jsx';
import { useTitle } from '../useTitle.js';

// Only follow same-site paths from ?next=, so a crafted link can't redirect off-site.
const safePath = (next) => (next && next.startsWith('/') && !next.startsWith('//') ? next : '/chat');

export default function LoginPage() {
  useTitle('Log In');
  const { user, login } = useAuth();
  const [params] = useSearchParams();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  if (user) return <Navigate to={safePath(params.get('next'))} replace />;

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setPending(true);
    try {
      await login(username, password);
    } catch (e) {
      setError(errorMessage(e));
      setPending(false);
    }
  }

  return (
    <div className="auth-layout">
      <div className="auth-aside">
        <h1>Log In</h1>
        <p className="lead">
          You don't need an account to use the chat, message checker, or quiz. Log in only if you already have an account.
        </p>
      </div>

      <div>
        <form className="card auth-card" onSubmit={handleSubmit}>
          {error && <div className="feedback feedback-wrong" role="alert">{error}</div>}
          <FormField
            id="username"
            label="Username"
            autoComplete="username"
          spellCheck={false}
          autoCapitalize="none"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <FormField
            id="password"
            label="Password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button type="submit" className="btn" disabled={pending}>Log in</button>
        </form>
        <p className="auth-switch">New here? <Link to="/signup">Create an account</Link></p>
      </div>
    </div>
  );
}
