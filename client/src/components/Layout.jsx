import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';

import { useAuth } from '../auth/AuthContext.jsx';
import ShieldMark from './ShieldMark.jsx';
import ThemeToggle from './ThemeToggle.jsx';

// NavLink adds aria-current="page" to the active link; the "active" class is for styling.
const navClass = ({ isActive }) => (isActive ? 'active' : undefined);

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    // Leave first: clearing the user while on a guarded page would redirect to the login page.
    navigate('/chat');
    await logout();
  }

  return (
    <>
      <a className="skip-link" href="#main">Skip to main content</a>

      <header className="site-header">
        <div className="container header-top">
          <Link className="brand" to="/chat"><ShieldMark />ScamShield</Link>
          <div className="account">
            {user ? (
              <>
                <span>
                  Signed in as <strong>{user.username}</strong> <span className="role-badge">{user.roleLabel}</span>
                </span>
                <button type="button" className="linklike" onClick={handleLogout}>Log out</button>
              </>
            ) : (
              <>
                <Link to="/login">Log in</Link>
                <Link to="/signup">Sign up</Link>
              </>
            )}
            <ThemeToggle />
          </div>
        </div>
        <nav className="container main-nav" aria-label="Main navigation">
          <ul className="nav-list">
            <li><NavLink to="/chat" className={navClass}>Ask a Question</NavLink></li>
            <li><NavLink to="/scan" className={navClass}>Check a Message</NavLink></li>
            <li><NavLink to="/quiz" className={navClass}>Scam Quiz</NavLink></li>
            {user?.role === 'developer' && (
              <li><NavLink to="/dev" className={navClass}>Developer Tools</NavLink></li>
            )}
            {user?.role === 'administrator' && (
              <li><NavLink to="/dashboard" className={navClass}>Dashboard</NavLink></li>
            )}
          </ul>
        </nav>
      </header>

      <main id="main" className="container">
        <Outlet />
      </main>

      <footer className="site-footer">
        <div className="container">
          <div className="footer-grid">
            <h2>Think you've been scammed?</h2>
            <ol className="help-steps">
              <li>
                <strong>Stop all contact.</strong>
                <span>Don't send more money, gift cards or codes, even if they threaten you.</span>
              </li>
              <li>
                <strong>Call your bank.</strong>
                <span>Use the number on the back of your card, not one the caller gave you.</span>
              </li>
              <li>
                <strong>Report it.</strong>
                <span>
                  Tell the FTC at{' '}
                  <a href="https://reportfraud.ftc.gov/" target="_blank" rel="noopener noreferrer">ReportFraud.ftc.gov</a>.
                  It helps stop the next scam.
                </span>
              </li>
            </ol>
          </div>
          <p className="footer-note">ScamShield gives general guidance, not legal or financial advice.</p>
        </div>
      </footer>
    </>
  );
}
