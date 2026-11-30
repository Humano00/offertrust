import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { motion } from 'motion/react';
import { CheckCircle2, Lock, ShieldCheck } from 'lucide-react';
import type { SharedOfferPublicView } from '../../../shared/types';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { Alert } from '../components/Alert';
import { DemoBadge } from '../components/StatusBadge';
import {
  PageTransition,
  SPRING_BOUNCY,
  SkeletonBlock,
  SpringButton,
  SpringCard,
} from '../components/MotionPrimitives';

export function RecipientSharedViewPage() {
  const { token } = useParams<{ token: string }>();
  const { user, mode, openAuthModal } = useAuth();

  const [meta, setMeta] = useState<{
    mode: 'firebase' | 'local-demo';
    expiresAt: string;
    revoked: boolean;
  } | null>(null);
  const [recipientEmail, setRecipientEmail] = useState('');
  const [demoOtp, setDemoOtp] = useState('');
  const [sharedView, setSharedView] = useState<SharedOfferPublicView | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token) return;
    api
      .getShareMeta(token)
      .then((m) => {
        setMeta(m);
        setError('');
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Share link not found'))
      .finally(() => setLoading(false));
  }, [token]);

  useEffect(() => {
    if (!token || !user || sharedView) return;
    api
      .viewShare(token)
      .then((res) => {
        setSharedView(res);
        setError('');
      })
      .catch((err) => {
        if (mode === 'firebase') {
          setError(
            err instanceof Error
              ? err.message
              : `Signed in as ${user.email}, which is not authorized for this share.`
          );
        }
      });
  }, [token, user, mode, sharedView]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setError('');
    try {
      const res = await api.viewShare(token, { recipientEmail, demoOtp });
      setSharedView(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authorization failed');
    }
  };

  if (loading) return <SkeletonBlock className="h-56 max-w-xl mx-auto" />;

  return (
    <PageTransition className="max-w-xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-950 dark:text-white">
          Verified Offer Share
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Only fields explicitly disclosed by the candidate are transmitted by the server.
        </p>
      </div>

      {error && <Alert variant="error">{error}</Alert>}

      {!sharedView && meta && !meta.revoked && (
        <SpringCard className="p-6">
          <form onSubmit={handleUnlock} className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-slate-950 dark:text-white">
                <Lock className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                Recipient Verification
              </div>
              {mode === 'local-demo' && <DemoBadge label="DEMO VERIFICATION" />}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {mode === 'local-demo'
                ? 'DEMO ONLY: Enter the recipient email and 6-digit demo code provided by the candidate.'
                : 'Sign in with Firebase Auth using the authorized recipient email address.'}
            </p>

            {mode === 'local-demo' ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="share-view-recipient-email"
                      className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1"
                    >
                      Recipient Email
                    </label>
                    <input
                      id="share-view-recipient-email"
                      type="email"
                      required
                      placeholder="mentor@peer-review.example"
                      value={recipientEmail}
                      onChange={(e) => setRecipientEmail(e.target.value)}
                      className="ot-input"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="share-view-demo-otp"
                      className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1"
                    >
                      DEMO Code
                    </label>
                    <input
                      id="share-view-demo-otp"
                      type="text"
                      required
                      placeholder="6-digit code"
                      value={demoOtp}
                      onChange={(e) => setDemoOtp(e.target.value)}
                      className="ot-input font-mono"
                    />
                  </div>
                </div>

                <SpringButton
                  type="submit"
                  className="rounded-full bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 cursor-pointer"
                >
                  Verify &amp; Unlock View
                </SpringButton>
              </>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <SpringButton
                  type="button"
                  onClick={openAuthModal}
                  className="rounded-full bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 cursor-pointer"
                >
                  {user ? `Switch Account (${user.email})` : 'Sign In as Recipient'}
                </SpringButton>
                {user && (
                  <SpringButton
                    type="submit"
                    className="rounded-full border border-slate-200 dark:border-white/10 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Retry Unlock
                  </SpringButton>
                )}
              </div>
            )}
          </form>
        </SpringCard>
      )}

      {meta?.revoked && !sharedView && (
        <SpringCard className="p-6 border-rose-200 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10 text-sm font-medium text-rose-800 dark:text-rose-300">
          This salary share has been revoked or its underlying offer is no longer active.
        </SpringCard>
      )}

      {sharedView && (
        <motion.section
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={SPRING_BOUNCY}
          className="ot-card relative overflow-hidden p-6 sm:p-8 space-y-5 watermark-grid"
        >
          <div className="pointer-events-none select-none text-[10px] font-mono uppercase tracking-widest text-slate-400/70 dark:text-slate-500/70 text-right">
            {sharedView.watermarkText}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-3 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Active OfferTrust Record (v{sharedView.offerVersion})
            </div>
            {sharedView.isDemo && <DemoBadge />}
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2 tabular-nums">
            {sharedView.fields.company !== undefined && (
              <div className="ot-subcard p-4">
                <div className="text-xs text-slate-400">Company</div>
                <div className="text-base font-bold text-slate-950 dark:text-white mt-0.5">
                  {sharedView.fields.company}
                </div>
              </div>
            )}
            {sharedView.fields.role !== undefined && (
              <div className="ot-subcard p-4">
                <div className="text-xs text-slate-400">Role</div>
                <div className="text-base font-bold text-slate-950 dark:text-white mt-0.5">
                  {sharedView.fields.role}
                </div>
              </div>
            )}
            {sharedView.fields.baseSalary !== undefined && (
              <div className="ot-subcard p-4">
                <div className="text-xs text-slate-400">Base Salary</div>
                <div className="text-lg font-extrabold text-slate-950 dark:text-white mt-0.5">
                  {sharedView.fields.currency} {sharedView.fields.baseSalary.toLocaleString()}
                </div>
              </div>
            )}
            {sharedView.fields.bonus !== undefined && (
              <div className="ot-subcard p-4">
                <div className="text-xs text-slate-400">Bonus</div>
                <div className="text-lg font-extrabold text-slate-950 dark:text-white mt-0.5">
                  {sharedView.fields.currency} {sharedView.fields.bonus.toLocaleString()}
                </div>
              </div>
            )}
            {sharedView.fields.ctc !== undefined && (
              <div className="rounded-xl border border-blue-500/30 bg-blue-600/8 dark:bg-blue-500/12 p-4">
                <div className="text-xs text-blue-600 dark:text-blue-400 font-semibold">
                  Total CTC
                </div>
                <div className="text-lg font-extrabold text-blue-700 dark:text-blue-300 mt-0.5">
                  {sharedView.fields.currency} {sharedView.fields.ctc.toLocaleString()}
                </div>
              </div>
            )}
            {sharedView.fields.joiningDate !== undefined && (
              <div className="ot-subcard p-4">
                <div className="text-xs text-slate-400">Joining Date</div>
                <div className="text-base font-bold text-slate-950 dark:text-white mt-0.5">
                  {sharedView.fields.joiningDate}
                </div>
              </div>
            )}
          </div>

          <div className="ot-subcard p-3.5 text-[11px] text-slate-500 dark:text-slate-400 flex items-start gap-2">
            <ShieldCheck className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
            <span>
              Unshared fields were omitted server-side. Expires {sharedView.expiresAt.slice(0, 10)}. Note: Screenshots cannot be prevented in browsers.
            </span>
          </div>
        </motion.section>
      )}
    </PageTransition>
  );
}
