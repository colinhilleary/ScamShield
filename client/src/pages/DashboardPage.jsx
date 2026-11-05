import StoryList from '../components/StoryList.jsx';
import { useTitle } from '../useTitle.js';

export default function DashboardPage() {
  useTitle('Admin Dashboard');
  return (
    <>
      <h1>Admin Dashboard</h1>
      <p className="lead">For administrators monitoring and maintaining the chatbot.</p>
      <StoryList endpoint="/api/dashboard" />
    </>
  );
}
