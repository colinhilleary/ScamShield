import DatasetManager from '../components/DatasetManager.jsx';
import StoryList from '../components/StoryList.jsx';
import { useTitle } from '../useTitle.js';

export default function DevToolsPage() {
  useTitle('Developer Tools');
  return (
    <>
      <h1>Developer Tools</h1>
      <p className="lead">For developers managing the chatbot's knowledge base and behavior.</p>
      {/* The story list is also how developers reach feature pages such as /dev/ingest. */}
      <StoryList endpoint="/api/dev" />
      <DatasetManager />
    </>
  );
}
