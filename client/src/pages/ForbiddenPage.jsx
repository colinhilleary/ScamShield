import { Link } from 'react-router-dom';

import { useTitle } from '../useTitle.js';

export default function ForbiddenPage() {
  useTitle('Not Allowed');
  return (
    <>
      <h1>You don't have access to this page</h1>
      <p className="lead">This page is for a different type of account.</p>
      <p><Link className="btn" to="/chat">Back to the chat</Link></p>
    </>
  );
}
