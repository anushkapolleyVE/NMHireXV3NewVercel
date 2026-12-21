import { Routes, Route, Navigate } from 'react-router-dom';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';

import Candidates from './pages/Candidates';
import Outreach from './pages/Outreach';
import OutreachSend from './pages/OutreachSend';
import PendingOutreach from './pages/PendingOutreach';
import Register from './pages/Register';
import ScheduleInterview from './pages/ScheduleInterview';
import TopCandidates from './pages/TopCandidates';
import Reschedule from './pages/Reschedule';
import WhatsAppGateway from './pages/WhatsAppGateway';
import ContactHistoryManager from './pages/ContactHistoryManager';
import Updates from './pages/Updates';
import InterviewResults from './pages/InterviewResults';
import Users from './pages/Users';
import ClaimAlerts from './components/ClaimAlerts';
import ClaimTransferAlerts from './components/ClaimTransferAlerts';
import { isAdmin } from './utils/session';

// Only admins may open these pages; everyone else goes back to the dashboard.
// The backend also refuses these pages' data to non-admins.
function AdminRoute({ children }) {
  return isAdmin() ? children : <Navigate to="/dashboard" replace />;
}

function App() {
  return (
    <>
    <Routes>
      <Route path="/" element={<Login />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />

      <Route path="/dashboard" element={<Dashboard />} />

      <Route path="/candidates" element={<Candidates />} />
      <Route path="/updates" element={<Updates />} />
      <Route path="/interview-results" element={<InterviewResults />} />
      <Route path="/job-descriptions" element={<Navigate to="/dashboard" replace />} />
      <Route path="/outreach" element={<Outreach />} />
      <Route path="/outreach/send" element={<OutreachSend />} />
      <Route path="/outreach/pending" element={<PendingOutreach key="pending" />} />
      <Route path="/outreach/failed" element={<PendingOutreach key="failed" failed />} />
      <Route path="/schedule/:candidateId" element={<ScheduleInterview />} />
      <Route path="/reschedule/:token" element={<Reschedule />} />
      <Route path="/requisitions/:vereq/matches" element={<TopCandidates />} />
      <Route path="/users" element={<AdminRoute><Users /></AdminRoute>} />
      <Route path="/whatsapp-gateway" element={<AdminRoute><WhatsAppGateway /></AdminRoute>} />
      <Route path="/contact-history" element={<AdminRoute><ContactHistoryManager /></AdminRoute>} />
      <Route path="/contact-history-manager" element={<AdminRoute><ContactHistoryManager /></AdminRoute>} />
      <Route path="/reset-number" element={<AdminRoute><ContactHistoryManager /></AdminRoute>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    {/* Interested-candidate alerts with sound, shown on every recruiter page */}
    <ClaimAlerts />
    <ClaimTransferAlerts />
    </>
  );
}

export default App;
