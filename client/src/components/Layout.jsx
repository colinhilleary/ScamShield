import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';

import { useAuth } from '../auth/AuthContext.jsx';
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
        <div className="container header-inner">
          <Link className="brand" to="/chat">🛡️ ScamShield</Link>
          <div className="header-right">
            <nav aria-label="Main navigation">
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
            <ThemeToggle />
          </div>
        </div>
        <div className="user-bar">
          <div className="container user-bar-inner">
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
          </div>
        </div>
      </header>

      <main id="main" className="container">
        <Outlet />
      </main>

      <footer className="site-footer">
        <div className="container">
          <p>
            If you think you've been scammed, contact your bank right away and report it at{' '}
            <strong>reportfraud.ftc.gov</strong>.
          </p>
        </div>
      </footer>
    </>
  );
}
