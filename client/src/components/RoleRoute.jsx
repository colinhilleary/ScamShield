import { Navigate, useLocation } from 'react-router-dom';

import { useAuth } from '../auth/AuthContext.jsx';
import ForbiddenPage from '../pages/ForbiddenPage.jsx';

/**
 * Show `children` only to users with the given role. Anonymous visitors are sent to log in;
 * signed-in users with the wrong role see a "no access" page. The server enforces this too.
 */
export default function RoleRoute({ role, children }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <p className="lead">Loading…</p>;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  if (user.role !== role) return <ForbiddenPage />;
  return children;
}
