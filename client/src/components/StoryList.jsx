import { useEffect, useState } from 'react';

import { api, errorMessage } from '../api.js';

/** "Planned features" card for the developer and admin stubs, loaded from a role-guarded endpoint. */
export default function StoryList({ endpoint }) {
  const [stories, setStories] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get(endpoint)
      .then((data) => !cancelled && setStories(data.stories))
      .catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [endpoint]);

  return (
    <div className="card">
      <h2>Planned features</h2>
      {error && <p className="feedback feedback-wrong">{error}</p>}
      {!stories && !error && <p>Loading…</p>}
      {stories && (
        <ul>
          {stories.map((story) => (
            <li key={story.number}>
              Story {story.number}: {story.title}
              {story.path ? <> (<a href={story.path}>open</a>)</> : <em> (not built yet)</em>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
