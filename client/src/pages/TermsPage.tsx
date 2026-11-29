import { Link } from 'react-router-dom';
import { FileText } from 'lucide-react';
import { PageTransition, SpringCard } from '../components/MotionPrimitives';

export function TermsPage() {
  return (
    <PageTransition className="max-w-3xl mx-auto space-y-6">
      <div className="space-y-2">
        <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
          <FileText className="h-3.5 w-3.5" />
          Terms of Service
        </div>
        <h1 className="text-3xl font-extrabold text-slate-950 dark:text-white">
          Terms of Use
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Effective Date: November 29, 2026
        </p>
      </div>

      <SpringCard className="p-6 sm:p-8 space-y-5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
        <section className="space-y-1.5">
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            1. Scope of Verification Verdicts
          </h2>
          <p>
            An OfferTrust <code>VERIFIED</code> status confirms that the uploaded PDF bytes match the exact SHA-256 hash recorded by a moderator-approved issuer account on OfferTrust. <code>UNVERIFIED</code> means no matching issuer record exists and does not constitute a legal determination of fraud.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            2. Employer &amp; HR Responsibilities
          </h2>
          <p>
            Companies and Company Admins are responsible for maintaining accurate HR authorization lists and promptly suspending compromised or departed HR accounts, as well as revoking withdrawn job offers.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            3. Fraud Reports &amp; Blacklist Moderation
          </h2>
          <p>
            Fraud reports may only reference contact indicators (email addresses, domains, or phone numbers) and must not target private individuals with defamatory accusations. All blacklist additions require human moderator review, and verified companies may file appeals on{' '}
            <Link to="/company-admin" className="font-semibold text-blue-600 dark:text-blue-400 hover:underline">
              Company Admin
            </Link>
            .
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            4. Informational AI Output
          </h2>
          <p>
            Gemini-assisted risk explanations and extracted summaries are informational aids only and do not constitute legal, financial, or employment advice.
          </p>
        </section>
      </SpringCard>
    </PageTransition>
  );
}
