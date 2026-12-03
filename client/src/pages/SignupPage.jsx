import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';

import { errorMessage } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import FormField from '../components/FormField.jsx';
import { useTitle } from '../useTitle.js';

const PASSWORD_HELP = (
  <ul>
    <li>Your password must contain at least 8 characters.</li>
    <li>Your password can't be entirely numeric or too similar to your username.</li>
  </ul>
);

export default function SignupPage() {
  useTitle('Create an Account');
  const { user, signup } = useAuth();
  const [form, setForm] = useState({ username: '', email: '', password: '', password2: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  if (user) return <Navigate to="/chat" replace />;

  const bind = (name) => ({
    value: form[name],
    errors: fieldErrors[name],
    onChange: (e) => setForm((f) => ({ ...f, [name]: e.target.value })),
  });

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setFieldErrors({});
    setPending(true);
    try {
      await signup(form);
    } catch (e) {
      if (e.fieldErrors) setFieldErrors(e.fieldErrors);
      else setError(errorMessage(e));
      setPending(false);
    }
  }

  return (
    <div className="auth-layout">
      <div className="auth-aside">
        <h1>Create an Account</h1>
        <p className="lead">An account is optional. It's only needed to save things for you in the future.</p>
      </div>

      <div>
        <form className="card auth-card" onSubmit={handleSubmit}>
          {error && <div className="feedback feedback-wrong" role="alert">{error}</div>}
          <FormField id="username" label="Username" autoComplete="username" spellCheck={false} autoCapitalize="none" maxLength={150} required {...bind('username')} />
          <FormField id="email" label="Email address (optional)" type="email" autoComplete="email" spellCheck={false} {...bind('email')} />
          <FormField
            id="password"
            label="Password"
            type="password"
            autoComplete="new-password"
            required
            help={PASSWORD_HELP}
            {...bind('password')}
          />
          <FormField
            id="password2"
            label="Password confirmation"
            type="password"
            autoComplete="new-password"
            required
            help="Enter the same password as before, for verification."
            {...bind('password2')}
          />
          <button type="submit" className="btn" disabled={pending}>Create account</button>
        </form>
        <p className="auth-switch">Already have an account? <Link to="/login">Log in</Link></p>
      </div>
    </div>
  );
}
