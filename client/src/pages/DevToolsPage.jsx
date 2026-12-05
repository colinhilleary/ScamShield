import DatasetManager from '../components/DatasetManager.jsx';
import PromptTesterPanel from '../components/PromptTesterPanel.jsx';
import StoryList from '../components/StoryList.jsx';
import { useTitle } from '../useTitle.js';

export default function DevToolsPage() {
  useTitle('Developer Tools');
  return (
    <>
      <h1>Developer Tools</h1>
      <p className="lead">For developers managing the chatbot's knowledge base and behavior.</p>
      <StoryList endpoint="/api/dev" />
      <DatasetManager />
      <PromptTesterPanel />
    </>
  );
}
