import KnowledgeBasePanel from '../components/KnowledgeBasePanel.jsx';
import StoryList from '../components/StoryList.jsx';
import SystemPerformancePanel from '../components/SystemPerformancePanel.jsx';
import UsageLogsPanel from '../components/UsageLogsPanel.jsx';
import { useTitle } from '../useTitle.js';

export default function DashboardPage() {
  useTitle('Admin Dashboard');
  return (
    <>
      <h1>Admin Dashboard</h1>
      <p className="lead">For administrators monitoring and maintaining the chatbot.</p>
      <SystemPerformancePanel />
      <UsageLogsPanel />
      <KnowledgeBasePanel />
      {/* The story list links to feature pages, e.g. story 11 jumps to the knowledge base card above. */}
      <StoryList endpoint="/api/dashboard" />
    </>
  );
}
