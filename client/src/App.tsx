import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'motion/react';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider } from './context/AuthContext';
import { Layout } from './components/Layout';
import { LandingPage } from './pages/LandingPage';
import { CandidateDashboard } from './pages/CandidateDashboard';
import { VerifyOfferPage } from './pages/VerifyOfferPage';
import { VerificationResultPage } from './pages/VerificationResultPage';
import { OfferDetailsPage } from './pages/OfferDetailsPage';
import { SalarySharingPage } from './pages/SalarySharingPage';
import { RecipientSharedViewPage } from './pages/RecipientSharedViewPage';
import { HrDashboard } from './pages/HrDashboard';
import { OfferIssuancePage } from './pages/OfferIssuancePage';
import { CompanyAdminDashboard } from './pages/CompanyAdminDashboard';
import { ModeratorDashboard } from './pages/ModeratorDashboard';
import { FraudReportsPage } from './pages/FraudReportsPage';

export function App() {
  return (
    <ThemeProvider>
      <MotionConfig reducedMotion="user">
        <AuthProvider>
          <BrowserRouter>
            <Layout>
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route path="/candidate" element={<CandidateDashboard />} />
                <Route path="/verify" element={<VerifyOfferPage />} />
                <Route path="/verify/result" element={<VerificationResultPage />} />
                <Route path="/candidate/offers/:offerId" element={<OfferDetailsPage />} />
                <Route path="/candidate/share/:offerId" element={<SalarySharingPage />} />
                <Route path="/share/:token" element={<RecipientSharedViewPage />} />
                <Route path="/hr" element={<HrDashboard />} />
                <Route path="/hr/issue" element={<OfferIssuancePage />} />
                <Route path="/company-admin" element={<CompanyAdminDashboard />} />
                <Route path="/moderator" element={<ModeratorDashboard />} />
                <Route path="/fraud-reports" element={<FraudReportsPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Layout>
          </BrowserRouter>
        </AuthProvider>
      </MotionConfig>
    </ThemeProvider>
  );
}

export default App;
