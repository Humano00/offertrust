import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  FileCheck2,
  Fingerprint,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { DemoBadge, VerdictBadge } from '../components/StatusBadge';
import {
  PageTransition,
  SPRING_BOUNCY,
  SPRING_SNAPPY,
  SegmentedTabs,
  SpringCard,
  StaggerItem,
  StaggerList,
} from '../components/MotionPrimitives';
import type { VerificationVerdict } from '../../../shared/types';

const PREVIEW_STATES: Record<
  'verified' | 'modified' | 'scam',
  {
    verdict: VerificationVerdict;
    file: string;
    hash: string;
    issuer: string;
    note: string;
    highlight: string;
  }
> = {
  verified: {
    verdict: 'VERIFIED',
    file: 'Northstar-Offer-NS-2026-8841.pdf',
    hash: '8f4c19a2d7e0b6c14a9f03e211b7a5d093c42a8e110c4d77b29e6f31c50a8b12',
    issuer: 'Northstar Systems (APPROVED)',
    note: 'Exact SHA-256 matches issuer’s authenticated ledger record (v1).',
    highlight: 'border-emerald-500/30 bg-emerald-500/5',
  },
  modified: {
    verdict: 'NOT_ORIGINAL',
    file: 'Northstar-Offer-EDITED.pdf',
    hash: '2b91e7740c83a511e4028d99c7f1230a8e6b44d15f21c39a00d1741be8f99102',
    issuer: 'Ref NS-2026-8841 exists — hash differs',
    note: 'One altered byte changes the SHA-256 digest. Re-saving or tampering is caught immediately.',
    highlight: 'border-amber-500/35 bg-amber-500/5',
  },
  scam: {
    verdict: 'UNVERIFIED',
    file: 'Apex-Global-FastTrack.pdf',
    hash: 'd419f02a871b66c309e4d12f8a77b34190e5c21f887d342b109c6e2f7712a405',
    issuer: 'Unregistered sender (@gmail.com)',
    note: 'Deterministic rules flagged upfront deposit demand + blacklisted recruiter contact.',
    highlight: 'border-rose-500/35 bg-rose-500/5',
  },
};

export function LandingPage() {
  const { mode, demoSignIn } = useAuth();
  const [previewTab, setPreviewTab] = useState<'verified' | 'modified' | 'scam'>('verified');
  const [demoInfo, setDemoInfo] = useState<{
    demoShareToken: string;
    demoShareOtp: string;
    demoShareRecipientEmail: string;
    demoOfferReference: string;
  } | null>(null);

  useEffect(() => {
    if (mode === 'local-demo') {
      api.getDemoInfo().then(setDemoInfo).catch(() => {});
    }
  }, [mode]);

  const activePreview = PREVIEW_STATES[previewTab];

  return (
    <PageTransition className="space-y-12">
      {/* Asymmetric Modern Editorial Hero */}
      <section className="grid gap-8 lg:grid-cols-12 lg:items-center pt-2">
        <div className="lg:col-span-7 space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-blue-500/25 bg-blue-500/10 px-3.5 py-1 text-xs font-semibold text-blue-700 dark:text-blue-300">
            <ShieldCheck className="h-3.5 w-3.5 text-blue-600 dark:text-cyan-400" />
            Zero-Trust Job Offer Verification
          </div>

          <h1 className="text-4xl sm:text-5xl lg:text-[3.35rem] font-extrabold tracking-tight leading-[1.08] text-slate-950 dark:text-white">
            Don&apos;t trust the PDF.
            <br />
            <span className="text-blue-600 dark:text-blue-400">
              Trust the issuer&apos;s record.
            </span>
          </h1>

          <p className="text-slate-600 dark:text-slate-400 text-base sm:text-lg leading-relaxed max-w-xl">
            Verify exact SHA-256 job offer fingerprints against moderator-approved employers, share selective compensation privately, and surface deterministic scam signals.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <motion.div whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.965 }} transition={SPRING_SNAPPY}>
              <Link
                to="/verify"
                className="inline-flex items-center gap-2 rounded-full bg-blue-600 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-600/25 hover:bg-blue-500 transition-colors"
              >
                <FileCheck2 className="h-4 w-4" />
                Verify Offer PDF
                <ArrowRight className="h-4 w-4" />
              </Link>
            </motion.div>

            <motion.div whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.965 }} transition={SPRING_SNAPPY}>
              <Link
                to="/fraud-reports"
                className="inline-flex items-center gap-2 rounded-full border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.04] px-5 py-3 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-white/[0.08] transition-colors"
              >
                <ShieldAlert className="h-4 w-4 text-amber-500" />
                Fraud Blacklist
              </Link>
            </motion.div>
          </div>
        </div>

        {/* Live Interactive Ledger Preview Card */}
        <div className="lg:col-span-5">
          <SpringCard className="p-5 sm:p-6 space-y-4 relative overflow-hidden">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Live Verification Engine
              </span>
              <SegmentedTabs
                layoutId="landingPreviewTab"
                value={previewTab}
                onChange={setPreviewTab}
                tabs={[
                  { id: 'verified', label: 'Exact' },
                  { id: 'modified', label: 'Edited' },
                  { id: 'scam', label: 'Scam' },
                ]}
              />
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={previewTab}
                initial={{ opacity: 0, y: 8, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.985 }}
                transition={SPRING_BOUNCY}
                className={`rounded-2xl border p-4 space-y-3 ${activePreview.highlight}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <VerdictBadge verdict={activePreview.verdict} />
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[160px]">
                    {activePreview.file}
                  </span>
                </div>

                <div className="rounded-xl bg-slate-950 dark:bg-black/60 border border-white/10 p-3 space-y-1">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    <Fingerprint className="h-3 w-3 text-cyan-400" />
                    SHA-256 Digest
                  </div>
                  <div className="font-mono text-[11px] break-all text-sky-300">
                    {activePreview.hash}
                  </div>
                </div>

                <div className="text-xs space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {activePreview.issuer}
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                    {activePreview.note}
                  </p>
                </div>
              </motion.div>
            </AnimatePresence>

            <div className="flex items-center justify-between text-[11px] text-slate-400 dark:text-slate-500 pt-1">
              <span>Zero PDF persistence</span>
              <Link to="/verify" className="font-semibold text-blue-600 dark:text-blue-400 hover:underline">
                Try with real PDFs →
              </Link>
            </div>
          </SpringCard>
        </div>
      </section>

      {/* Architectural Bento Grid */}
      <StaggerList className="grid gap-5 md:grid-cols-3">
        <StaggerItem>
          <SpringCard interactive className="p-6 h-full space-y-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <h2 className="text-base font-bold text-slate-950 dark:text-white">
              Exact SHA-256 Proof
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Only an exact cryptographic hash match against an active, moderator-approved employer yields{' '}
              <span className="font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400">
                VERIFIED
              </span>
              .
            </p>
          </SpringCard>
        </StaggerItem>

        <StaggerItem>
          <SpringCard interactive className="p-6 h-full space-y-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600/12 text-blue-600 dark:text-blue-400">
              <Lock className="h-5 w-5" />
            </div>
            <h2 className="text-base font-bold text-slate-950 dark:text-white">
              Private Salary Shares
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Share selected fields with 256-bit expiring tokens. Unshared fields and company identifiers are omitted by the server.
            </p>
          </SpringCard>
        </StaggerItem>

        <StaggerItem>
          <SpringCard interactive className="p-6 h-full space-y-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400">
              <Building2 className="h-5 w-5" />
            </div>
            <h2 className="text-base font-bold text-slate-950 dark:text-white">
              Cold-Start Scam Radar
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Unregistered offers still receive deterministic advance-fee checks, blacklist warnings, and guarded Gemini explanations.
            </p>
          </SpringCard>
        </StaggerItem>
      </StaggerList>

      {/* Commercial 3-Step Workflow + CTA */}
      <SpringCard className="p-7 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              How OfferTrust Works
            </div>
            <h2 className="text-2xl font-extrabold text-slate-950 dark:text-white">
              End-to-end offer integrity from HR issuance to salary sharing
            </h2>
          </div>
          <Link
            to="/security"
            className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
          >
            Explore security architecture →
          </Link>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {[
            {
              step: '01',
              title: 'Moderator-Approved Issuance',
              body: 'Employers register a corporate domain, pass human moderator review, authorize active HR seats, and record each offer PDF’s SHA-256 fingerprint.',
            },
            {
              step: '02',
              title: 'Zero-Storage Candidate Check',
              body: 'Candidates upload their received PDF. OfferTrust matches the exact binary hash without permanently storing PDFs and runs deterministic scam rules.',
            },
            {
              step: '03',
              title: 'Selective Compensation Proof',
              body: 'Verified candidates disclose individual fields (such as base salary or role) via 256-bit expiring links that stay bound to the active offer version.',
            },
          ].map((item) => (
            <div key={item.step} className="ot-subcard p-5 space-y-2">
              <span className="font-mono text-xs font-bold text-blue-600 dark:text-cyan-400">
                STEP {item.step}
              </span>
              <h3 className="text-sm font-bold text-slate-950 dark:text-white">{item.title}</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {item.body}
              </p>
            </div>
          ))}
        </div>

        <div className="rounded-2xl border border-blue-500/25 bg-blue-600/6 dark:bg-blue-500/10 p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="text-sm font-bold text-slate-950 dark:text-white">
              Ready to verify a job offer or register your hiring team?
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-400">
              Free forever for job seekers. Corporate verification takes minutes to request.
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/company-admin"
              className="rounded-full border border-slate-300 dark:border-white/15 bg-white dark:bg-white/[0.06] px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-white/[0.1]"
            >
              Register Employer
            </Link>
            <Link
              to="/pricing"
              className="rounded-full bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
            >
              View Plans →
            </Link>
          </div>
        </div>
      </SpringCard>

      {/* Demo Quick-Start Bar */}
      {mode === 'local-demo' && demoInfo && (
        <SpringCard className="p-6 space-y-5 border-amber-300/60 dark:border-amber-500/20">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <DemoBadge label="DEMO SANDBOX" />
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                One-Click Role Switcher &amp; Guided Flow
              </h2>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                { label: 'Candidate', email: 'candidate@offertrust.demo', cls: 'bg-blue-600 text-white' },
                { label: 'HR', email: 'hr@northstar-demo.example', cls: 'ot-subcard text-slate-800 dark:text-slate-200' },
                { label: 'Admin', email: 'admin@northstar-demo.example', cls: 'ot-subcard text-slate-800 dark:text-slate-200' },
                { label: 'Moderator', email: 'moderator@offertrust.demo', cls: 'ot-subcard text-slate-800 dark:text-slate-200' },
              ].map((btn) => (
                <motion.button
                  key={btn.email}
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_SNAPPY}
                  onClick={() => demoSignIn(btn.email)}
                  className={`rounded-full px-3.5 py-1 text-xs font-semibold cursor-pointer ${btn.cls}`}
                >
                  {btn.label}
                </motion.button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
            <Link
              to="/verify"
              className="ot-subcard p-4 space-y-1 hover:border-blue-500/40 transition-colors"
            >
              <div className="font-bold text-slate-950 dark:text-white">
                1. Original vs Modified →
              </div>
              <p className="text-slate-500 dark:text-slate-400">
                Ref <code className="font-mono text-slate-700 dark:text-slate-200">{demoInfo.demoOfferReference}</code>
              </p>
            </Link>

            <Link
              to="/candidate"
              className="ot-subcard p-4 space-y-1 hover:border-blue-500/40 transition-colors"
            >
              <div className="font-bold text-slate-950 dark:text-white">
                2. Owner Vault &amp; Share →
              </div>
              <p className="text-slate-500 dark:text-slate-400">
                Inspect private salary &amp; manage links.
              </p>
            </Link>

            <Link
              to={`/share/${demoInfo.demoShareToken}`}
              className="ot-subcard p-4 space-y-1 hover:border-blue-500/40 transition-colors"
            >
              <div className="font-bold text-slate-950 dark:text-white">
                3. Recipient View →
              </div>
              <p className="text-slate-500 dark:text-slate-400">
                OTP <code className="font-mono font-bold text-slate-700 dark:text-slate-200">{demoInfo.demoShareOtp}</code>
              </p>
            </Link>

            <Link
              to="/fraud-reports"
              className="ot-subcard p-4 space-y-1 hover:border-blue-500/40 transition-colors"
            >
              <div className="font-bold text-slate-950 dark:text-white">
                4. Fraud Blacklist →
              </div>
              <p className="text-slate-500 dark:text-slate-400">
                Test scam warnings &amp; moderation.
              </p>
            </Link>
          </div>
        </SpringCard>
      )}
    </PageTransition>
  );
}
