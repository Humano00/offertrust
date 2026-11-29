import { Suspense, lazy } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'motion/react';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { SkeletonBlock } from './components/MotionPrimitives';

const LandingPage = lazy(() => import('./pages/LandingPage').then((m) => ({ default: m.LandingPage })));
const CandidateDashboard = lazy(() =>
  import('./pages/CandidateDashboard').then((m) => ({ default: m.CandidateDashboard }))
);
const VerifyOfferPage = lazy(() =>
  import('./pages/VerifyOfferPage').then((m) => ({ default: m.VerifyOfferPage }))
);
const VerificationResultPage = lazy(() =>
  import('./pages/VerificationResultPage').then((m) => ({ default: m.VerificationResultPage }))
);
const OfferDetailsPage = lazy(() =>
  import('./pages/OfferDetailsPage').then((m) => ({ default: m.OfferDetailsPage }))
);
const SalarySharingPage = lazy(() =>
  import('./pages/SalarySharingPage').then((m) => ({ default: m.SalarySharingPage }))
);
const RecipientSharedViewPage = lazy(() =>
  import('./pages/RecipientSharedViewPage').then((m) => ({ default: m.RecipientSharedViewPage }))
);
const HrDashboard = lazy(() => import('./pages/HrDashboard').then((m) => ({ default: m.HrDashboard })));
const OfferIssuancePage = lazy(() =>
  import('./pages/OfferIssuancePage').then((m) => ({ default: m.OfferIssuancePage }))
);
const CompanyAdminDashboard = lazy(() =>
  import('./pages/CompanyAdminDashboard').then((m) => ({ default: m.CompanyAdminDashboard }))
);
const ModeratorDashboard = lazy(() =>
  import('./pages/ModeratorDashboard').then((m) => ({ default: m.ModeratorDashboard }))
);
const FraudReportsPage = lazy(() =>
  import('./pages/FraudReportsPage').then((m) => ({ default: m.FraudReportsPage }))
);
const PricingPage = lazy(() => import('./pages/PricingPage').then((m) => ({ default: m.PricingPage })));
const SecurityPage = lazy(() => import('./pages/SecurityPage').then((m) => ({ default: m.SecurityPage })));
const PrivacyPage = lazy(() => import('./pages/PrivacyPage').then((m) => ({ default: m.PrivacyPage })));
const TermsPage = lazy(() => import('./pages/TermsPage').then((m) => ({ default: m.TermsPage })));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })));

function RouteFallback() {
  return (
    <div className="space-y-4">
      <SkeletonBlock className="h-24" />
      <SkeletonBlock className="h-64" />
    </div>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <MotionConfig reducedMotion="user">
          <AuthProvider>
            <BrowserRouter>
              <Layout>
                <Suspense fallback={<RouteFallback />}>
                  <Routes>
                    <Route path="/" element={<LandingPage />} />
                    <Route path="/pricing" element={<PricingPage />} />
                    <Route path="/security" element={<SecurityPage />} />
                    <Route path="/privacy" element={<PrivacyPage />} />
                    <Route path="/terms" element={<TermsPage />} />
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
                    <Route path="*" element={<NotFoundPage />} />
                  </Routes>
                </Suspense>
              </Layout>
            </BrowserRouter>
          </AuthProvider>
        </MotionConfig>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
