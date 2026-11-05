import { Link } from 'react-router-dom';

import { useTitle } from '../useTitle.js';

export default function NotFoundPage() {
  useTitle('Page Not Found');
  return (
    <>
      <h1>We couldn't find that page</h1>
      <p className="lead">The link may be old or mistyped.</p>
      <p><Link className="btn" to="/chat">Back to the chat</Link></p>
    </>
  );
}
