import { Link } from 'react-router-dom';
import { Shield } from 'lucide-react';
import { PageTransition, SpringCard } from '../components/MotionPrimitives';

export function PrivacyPage() {
  return (
    <PageTransition className="max-w-3xl mx-auto space-y-6">
      <div className="space-y-2">
        <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
          <Shield className="h-3.5 w-3.5" />
          Privacy Policy
        </div>
        <h1 className="text-3xl font-extrabold text-slate-950 dark:text-white">
          Privacy &amp; Data Handling
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Effective Date: November 29, 2026
        </p>
      </div>

      <SpringCard className="p-6 sm:p-8 space-y-5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
        <section className="space-y-1.5">
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            1. Zero Permanent PDF Retention
          </h2>
          <p>
            OfferTrust inspects uploaded PDF buffers in memory to verify binary structure, compute the SHA-256 fingerprint, and extract text for deterministic fraud checks. Extracted PDF text and parse metadata may remain briefly in a bounded in-memory server cache (up to 64 entries) to avoid repeating identical parses, and neither uploaded PDFs nor extracted text are written to disk or object storage.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            2. Private Salary Sharing &amp; Caching
          </h2>
          <p>
            When you create a private salary share, OfferTrust stores only a SHA-256 hash of the random 256-bit share token. Only explicitly allowlisted fields are returned by the server on verified recipient access, with <code>Cache-Control: no-store</code> headers. Watermarks deter casual redistribution, though screenshots cannot be prevented in web browsers.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            3. Optional AI Risk Assistance
          </h2>
          <p>
            When AI analysis is enabled during offer verification, email local-parts, phone numbers, national ID patterns, and labeled personal identifiers are redacted before text snippets are sent to the backend Gemini integration, and successful AI summaries may be cached briefly in memory (up to 100 entries, 5-minute TTL). You can disable AI assistance at any time via the toggle on the Verify Offer page.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            4. Data Export &amp; Account Deletion
          </h2>
          <p>
            Authenticated users can download a JSON archive of their profile, owned offer records, salary shares (without token hashes), and submitted fraud reports from the{' '}
            <Link to="/candidate" className="font-semibold text-blue-600 dark:text-blue-400 hover:underline">
              Candidate Vault
            </Link>
            . Deleting your account removes your user profile, immediately revokes your active salary shares, and removes your reporter email from submitted fraud reports, while employer-issued offer records and audit log entries are retained. Company Admin and Moderator accounts require administrative handover before deletion.
          </p>
        </section>
      </SpringCard>
    </PageTransition>
  );
}
