import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Download,
  Fingerprint,
  Lock,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { VerificationResultResponse } from '../../../shared/types';
import { api } from '../lib/api';
import { Alert } from '../components/Alert';
import { DemoBadge, GenericStatusBadge, VerdictBadge } from '../components/StatusBadge';
import {
  PageTransition,
  SPRING_SMOOTH,
  SpringButton,
  SpringCard,
} from '../components/MotionPrimitives';

export function VerificationResultPage() {
  const location = useLocation();
  const state = location.state as { result?: VerificationResultResponse; filename?: string } | null;
  const result = state?.result;

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteCompany, setInviteCompany] = useState('');
  const [inviteDomain, setInviteDomain] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteDone, setInviteDone] = useState('');
  const [inviteError, setInviteError] = useState('');

  if (!result) {
    return (
      <PageTransition>
        <SpringCard className="max-w-md mx-auto p-8 text-center space-y-4">
          <h1 className="text-xl font-bold text-slate-950 dark:text-white">No Result Selected</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Upload an offer letter PDF on the Verify page to inspect its SHA-256 record.
          </p>
          <Link
            to="/verify"
            className="inline-flex items-center gap-2 rounded-full bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500"
          >
            Go to Verify Offer
          </Link>
        </SpringCard>
      </PageTransition>
    );
  }

  const handleColdStartInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError('');
    try {
      const res = await api.requestColdStartInvite({
        companyName: inviteCompany,
        companyDomain: inviteDomain,
        hrContactEmail: inviteEmail || undefined,
      });
      setInviteDone(res.message);
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Failed to log invitation');
    }
  };

  return (
    <PageTransition className="max-w-3xl mx-auto space-y-5">
      <div className="flex items-center justify-between">
        <Link
          to="/verify"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Verify Another PDF
        </Link>
        {state?.filename && (
          <span className="font-mono text-xs text-slate-400 dark:text-slate-500">
            {state.filename}
          </span>
        )}
      </div>

      {/* Primary Verdict */}
      <SpringCard className="p-6 sm:p-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <VerdictBadge verdict={result.verdict} />
            {result.publicRecordSummary?.isDemo && <DemoBadge label="DEMO ISSUER" />}
          </div>
          <span className="font-mono text-xs text-slate-400 dark:text-slate-500 tabular-nums">
            {result.pageCount} pg · {(result.fileSizeBytes / 1024).toFixed(1)} KB
          </span>
        </div>

        <p className="text-sm sm:text-base text-slate-800 dark:text-slate-200 leading-relaxed">
          {result.explanation}
        </p>

        {result.coldStartGuidance && (
          <div className="ot-subcard p-4 text-xs text-slate-600 dark:text-slate-300 space-y-2.5">
            <p>{result.coldStartGuidance}</p>
            <div className="flex flex-wrap gap-4">
              <button
                onClick={() => setInviteOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                <Building2 className="h-3.5 w-3.5" />
                Invite Employer
              </button>
              <Link
                to="/fraud-reports"
                className="inline-flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-400 hover:underline"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                Report Fraud Indicator
              </Link>
            </div>
          </div>
        )}

        <div className="rounded-2xl bg-slate-950 dark:bg-black/70 border border-white/10 text-slate-200 p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              <Fingerprint className="h-3.5 w-3.5 text-cyan-400" />
              SHA-256 Digest
            </div>
            <SpringButton
              type="button"
              onClick={() => {
                const proof = {
                  checkedAt: new Date().toISOString(),
                  filename: state?.filename || 'offer.pdf',
                  verdict: result.verdict,
                  explanation: result.explanation,
                  uploadedPdfSha256: result.uploadedPdfSha256,
                  pageCount: result.pageCount,
                  fileSizeBytes: result.fileSizeBytes,
                  publicRecordSummary: result.publicRecordSummary || null,
                  deterministicSignalsCount: result.deterministicSignals.length,
                  blacklistMatchesCount: result.blacklistMatches.length,
                };
                const blob = new Blob([JSON.stringify(proof, null, 2)], {
                  type: 'application/json',
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `offertrust-verification-${result.uploadedPdfSha256.slice(0, 12)}.json`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[11px] font-semibold text-cyan-300 hover:bg-white/10 cursor-pointer"
            >
              <Download className="h-3 w-3" />
              Save Proof
            </SpringButton>
          </div>
          <div className="font-mono text-xs break-all text-sky-300">
            {result.uploadedPdfSha256}
          </div>
        </div>

        {result.publicRecordSummary && (
          <div className="ot-subcard grid gap-3 sm:grid-cols-4 p-4 text-xs">
            <div>
              <div className="text-slate-400 dark:text-slate-500">Issuer Record</div>
              <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                {result.publicRecordSummary.companyName || 'Protected'}
              </div>
            </div>
            <div>
              <div className="text-slate-400 dark:text-slate-500">Offer Status</div>
              <div className="mt-1">
                <GenericStatusBadge status={result.publicRecordSummary.status} />
              </div>
            </div>
            <div>
              <div className="text-slate-400 dark:text-slate-500">Issuer Approval</div>
              <div className="mt-1">
                <GenericStatusBadge status={result.publicRecordSummary.companyStatus} />
              </div>
            </div>
            <div>
              <div className="text-slate-400 dark:text-slate-500">Version</div>
              <div className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                {result.publicRecordSummary.currentVersion
                  ? `v${result.publicRecordSummary.currentVersion}`
                  : 'Protected'}
              </div>
            </div>
          </div>
        )}
      </SpringCard>

      <AnimatePresence>
        {inviteOpen && (
          <motion.form
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={SPRING_SMOOTH}
            onSubmit={handleColdStartInvite}
            className="ot-card p-6 space-y-4 overflow-hidden"
          >
            <h2 className="text-base font-bold text-slate-950 dark:text-white">
              Invite Employer to OfferTrust
            </h2>
            {inviteDone ? (
              <Alert variant="success">{inviteDone}</Alert>
            ) : (
              <>
                {inviteError && <Alert variant="error">{inviteError}</Alert>}
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="invite-company-name"
                      className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Company Name
                    </label>
                    <input
                      id="invite-company-name"
                      required
                      placeholder="Company Name"
                      value={inviteCompany}
                      onChange={(e) => setInviteCompany(e.target.value)}
                      className="ot-input"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="invite-company-domain"
                      className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Company Domain
                    </label>
                    <input
                      id="invite-company-domain"
                      required
                      placeholder="company.com"
                      value={inviteDomain}
                      onChange={(e) => setInviteDomain(e.target.value)}
                      className="ot-input"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="invite-hr-email"
                      className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1"
                    >
                      HR Email (Optional)
                    </label>
                    <input
                      id="invite-hr-email"
                      type="email"
                      placeholder="HR Email (optional)"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      className="ot-input"
                    />
                  </div>
                </div>
                <SpringButton
                  type="submit"
                  className="rounded-full bg-blue-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  Send Invitation Request
                </SpringButton>
              </>
            )}
          </motion.form>
        )}
      </AnimatePresence>

      {/* Owner Details */}
      {result.privateOfferDetails ? (
        <SpringCard className="p-6 border-emerald-300/70 dark:border-emerald-500/30 bg-emerald-500/5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-950 dark:text-white">
              Private Offer Details
            </h2>
            <Link
              to={`/candidate/share/${result.privateOfferDetails.id}`}
              className="rounded-full bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
            >
              Share Selected Fields →
            </Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-3 text-sm tabular-nums">
            <div className="ot-subcard p-3.5">
              <div className="text-xs text-slate-400">Role</div>
              <div className="font-bold text-slate-900 dark:text-white mt-0.5">
                {result.privateOfferDetails.roleTitle}
              </div>
            </div>
            <div className="ot-subcard p-3.5">
              <div className="text-xs text-slate-400">Total CTC</div>
              <div className="font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                {result.privateOfferDetails.currency}{' '}
                {result.privateOfferDetails.ctc.toLocaleString()}
              </div>
            </div>
            <div className="ot-subcard p-3.5">
              <div className="text-xs text-slate-400">Joining Date</div>
              <div className="font-bold text-slate-900 dark:text-white mt-0.5">
                {result.privateOfferDetails.joiningDate}
              </div>
            </div>
          </div>
        </SpringCard>
      ) : (
        result.publicRecordSummary && (
          <div className="ot-card p-4 flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <Lock className="h-4 w-4 text-slate-400 shrink-0" />
            <span>
              Candidate PII and compensation are hidden. Sign in with the offer&apos;s candidate email to unlock private details.
            </span>
          </div>
        )
      )}

      {/* Blacklist Warnings */}
      {result.blacklistMatches.length > 0 && (
        <SpringCard className="p-6 border-rose-300 dark:border-rose-500/35 bg-rose-500/5 space-y-3">
          <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300 font-bold text-base">
            <ShieldAlert className="h-5 w-5" />
            Fraud Blacklist Match Warning
          </div>
          <p className="text-xs text-rose-700/90 dark:text-rose-300/80">
            One or more indicators match the moderator-approved fraud blacklist. This warning never overrides official cryptographic verification status.
          </p>
          <div className="space-y-2">
            {result.blacklistMatches.map((m, idx) => (
              <div
                key={idx}
                className="ot-subcard border-rose-200 dark:border-rose-500/25 p-3 text-xs text-slate-800 dark:text-slate-200"
              >
                <span className="font-mono bg-rose-500/15 text-rose-700 dark:text-rose-300 px-2 py-0.5 rounded-full font-semibold mr-2">
                  {m.indicatorType}
                </span>
                <strong>{m.normalizedValue}</strong> — {m.reason}
              </div>
            ))}
          </div>
        </SpringCard>
      )}

      {/* Deterministic Rules */}
      <SpringCard className="p-6 space-y-3">
        <h2 className="text-base font-bold text-slate-950 dark:text-white">
          Deterministic Risk Checks
        </h2>
        {result.deterministicSignals.length === 0 ? (
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
            No upfront fee demands, suspicious payment rails, urgency traps, or public HR email indicators detected.
          </p>
        ) : (
          <div className="space-y-2.5">
            {result.deterministicSignals.map((sig, i) => (
              <div
                key={i}
                className={`rounded-xl border p-4 text-xs space-y-1 ${
                  sig.severity === 'HIGH'
                    ? 'border-rose-200 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10 text-rose-900 dark:text-rose-200'
                    : 'border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 text-amber-900 dark:text-amber-200'
                }`}
              >
                <div className="flex items-center gap-2 font-bold">
                  <AlertTriangle className="h-4 w-4" />
                  [{sig.severity}] {sig.title}
                </div>
                <p>{sig.description}</p>
                {sig.matchedText && (
                  <p className="font-mono text-[11px] opacity-80">
                    Matched: &ldquo;{sig.matchedText}&rdquo;
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </SpringCard>

      {/* Gemini Summary */}
      {result.aiAnalysis && (
        <SpringCard className="p-6 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                Gemini Assistant
              </h2>
            </div>
            <span className="rounded-full bg-slate-100 dark:bg-white/[0.08] px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              {result.aiAnalysis.providerStatus}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 dark:text-slate-500">
            {result.aiAnalysis.disclaimer}
          </p>

          {!result.aiAnalysis.available ? (
            <div className="ot-subcard p-3 text-xs text-slate-500 dark:text-slate-400">
              {result.aiAnalysis.errorMessage}
            </div>
          ) : (
            <div className="space-y-3 text-xs text-slate-700 dark:text-slate-300">
              {result.aiAnalysis.extractedSummary && (
                <div className="ot-subcard grid sm:grid-cols-2 gap-2.5 p-3.5">
                  <div>
                    <strong>Company:</strong>{' '}
                    {result.aiAnalysis.extractedSummary.claimedCompany || '—'}
                  </div>
                  <div>
                    <strong>Role:</strong> {result.aiAnalysis.extractedSummary.claimedRole || '—'}
                  </div>
                  <div>
                    <strong>Compensation:</strong>{' '}
                    {result.aiAnalysis.extractedSummary.compensationMentioned || '—'}
                  </div>
                  <div>
                    <strong>Contact:</strong>{' '}
                    {result.aiAnalysis.extractedSummary.senderOrContact || '—'}
                  </div>
                </div>
              )}
              {result.aiAnalysis.suspiciousSignalsExplanation &&
                result.aiAnalysis.suspiciousSignalsExplanation.length > 0 && (
                  <div className="space-y-1">
                    <div className="font-bold text-slate-900 dark:text-white">
                      Risk Signal Explanations
                    </div>
                    <ul className="list-disc pl-5 space-y-1">
                      {result.aiAnalysis.suspiciousSignalsExplanation.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}
              {result.aiAnalysis.discrepancyNotes &&
                result.aiAnalysis.discrepancyNotes.length > 0 && (
                  <div className="space-y-1">
                    <div className="font-bold text-amber-800 dark:text-amber-300">
                      Discrepancy Notes
                    </div>
                    <ul className="list-disc pl-5 space-y-1 text-amber-900 dark:text-amber-200">
                      {result.aiAnalysis.discrepancyNotes.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}
              {result.aiAnalysis.recommendedNextSteps &&
                result.aiAnalysis.recommendedNextSteps.length > 0 && (
                  <div className="space-y-1">
                    <div className="font-bold text-slate-900 dark:text-white">
                      Recommended Next Steps
                    </div>
                    <ul className="list-disc pl-5 space-y-1">
                      {result.aiAnalysis.recommendedNextSteps.map((s, idx) => (
                        <li key={idx}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}
            </div>
          )}
        </SpringCard>
      )}
    </PageTransition>
  );
}
