import { useApiGet } from '../hooks.js';

/** "Planned features" card for the developer and admin stubs, loaded from a role-guarded endpoint. */
export default function StoryList({ endpoint }) {
  const { data, error } = useApiGet(endpoint);
  const stories = data?.stories;

  return (
    <div className="card">
      <h2>Planned features</h2>
      {error && <p className="feedback feedback-wrong">{error}</p>}
      {!stories && !error && <p>Loading…</p>}
      {stories && (
        <ul className="story-list">
          {stories.map((story) => (
            <li key={story.number}>
              <span className="story-number">Story {story.number}</span>
              {story.path ? <a href={story.path}>{story.title}</a> : <span>{story.title}</span>}
              <span className={`story-status${story.path ? ' story-built' : ''}`}>{story.path ? 'Built' : 'Not built yet'}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
