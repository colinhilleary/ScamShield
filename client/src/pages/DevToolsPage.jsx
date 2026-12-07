import AccuracyCheck from '../components/AccuracyCheck.jsx';
import DatasetManager from '../components/DatasetManager.jsx';
import PreviewCleaning from '../components/PreviewCleaning.jsx';
import PromptTesterPanel from '../components/PromptTesterPanel.jsx';
import StoryList from '../components/StoryList.jsx';
import { useTitle } from '../useTitle.js';

export default function DevToolsPage() {
  useTitle('Developer Tools');
  return (
    <>
      <h1>Developer Tools</h1>
      <p className="lead">For developers managing the chatbot's knowledge base and behavior.</p>
      {/* The story list links to the parts of this page, and to feature pages as they are built. */}
      <StoryList endpoint="/api/dev" />
      <DatasetManager />
      <PreviewCleaning />
      <PromptTesterPanel />
      <AccuracyCheck />
    </>
  );
}
