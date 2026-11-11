import { Navigate, Route, Routes } from 'react-router-dom';

import Layout from './components/Layout.jsx';
import RoleRoute from './components/RoleRoute.jsx';
import ChatPage from './pages/ChatPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import DevToolsPage from './pages/DevToolsPage.jsx';
import IngestPage from './pages/IngestPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import QuizPage from './pages/QuizPage.jsx';
import ScannerPage from './pages/ScannerPage.jsx';
import SignupPage from './pages/SignupPage.jsx';

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Navigate to="/chat" replace />} />
        <Route path="chat" element={<ChatPage />} />
        <Route path="scan" element={<ScannerPage />} />
        <Route path="quiz" element={<QuizPage />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="signup" element={<SignupPage />} />
        <Route path="dev" element={<RoleRoute role="developer"><DevToolsPage /></RoleRoute>} />
        <Route path="dev/ingest" element={<RoleRoute role="developer"><IngestPage /></RoleRoute>} />
        <Route path="dashboard" element={<RoleRoute role="administrator"><DashboardPage /></RoleRoute>} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
