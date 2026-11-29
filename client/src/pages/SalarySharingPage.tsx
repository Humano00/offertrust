import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowLeft, Copy, EyeOff, Lock, Share2, Trash2 } from 'lucide-react';
import type { OfferRecord, ShareableField } from '../../../shared/types';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { DemoBadge } from '../components/StatusBadge';
import {
  PageTransition,
  SPRING_BOUNCY,
  SPRING_SNAPPY,
  SkeletonBlock,
  SpringButton,
  SpringCard,
} from '../components/MotionPrimitives';

const FIELD_OPTIONS: { key: ShareableField; label: string; hint: string }[] = [
  { key: 'company', label: 'Company Name', hint: 'Unchecked also hides ID, domain & ref' },
  { key: 'role', label: 'Role / Title', hint: 'Job designation on the offer' },
  { key: 'baseSalary', label: 'Base Salary', hint: 'Fixed annual base component' },
  { key: 'bonus', label: 'Performance Bonus', hint: 'Variable / target bonus' },
  { key: 'ctc', label: 'Total CTC', hint: 'Total cost-to-company figure' },
  { key: 'joiningDate', label: 'Joining Date', hint: 'Target start date' },
];

export function SalarySharingPage() {
  const { offerId } = useParams<{ offerId: string }>();
  const { user, mode, loading: authLoading, openAuthModal } = useAuth();
  const [offer, setOffer] = useState<OfferRecord | null>(null);
  const [shares, setShares] = useState<
    {
      id: string;
      offerVersion: number;
      recipientEmail: string;
      allowedFields: ShareableField[];
      expiresAt: string;
      revoked: boolean;
      accessCount: number;
      demoRecipientOtp?: string;
      createdAt: string;
    }[]
  >([]);
  const [selectedFields, setSelectedFields] = useState<ShareableField[]>(['role', 'baseSalary']);
  const [recipientEmail, setRecipientEmail] = useState('');
  const [expiresInDays, setExpiresInDays] = useState(7);
  const [creating, setCreating] = useState(false);
  const [newShareResult, setNewShareResult] = useState<{
    url: string;
    token: string;
    demoOtp?: string;
    notice?: string;
  } | null>(null);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    if (!offerId || !user) return;
    try {
      const [offerRes, shareRes] = await Promise.all([
        api.getOfferDetail(offerId),
        api.listSharesForOffer(offerId),
      ]);
      setOffer(offerRes.offer);
      setShares(shareRes.shares);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load offer sharing data');
    }
  }, [offerId, user]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleField = (field: ShareableField) => {
    setSelectedFields((prev) =>
      prev.includes(field) ? prev.filter((f) => f !== field) : [...prev, field]
    );
  };

  const handleCreateShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offerId) return;
    if (selectedFields.length === 0) {
      setError('Select at least one field to share.');
      return;
    }
    setError('');
    setCreating(true);
    try {
      const res = await api.createShare({
        offerId,
        recipientEmail,
        allowedFields: selectedFields,
        expiresInDays,
      });
      const url = `${window.location.origin}/share/${res.shareToken}`;
      setNewShareResult({
        url,
        token: res.shareToken,
        demoOtp: res.demoRecipientOtp,
        notice: res.demoNotice,
      });
      setRecipientEmail('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create share');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (shareId: string) => {
    try {
      await api.revokeShare(shareId);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke share');
    }
  };

  if (authLoading) {
    return <SkeletonBlock className="h-64 max-w-3xl mx-auto" />;
  }

  if (!user) {
    return (
      <PageTransition>
        <SpringCard className="max-w-md mx-auto p-8 text-center space-y-4 text-sm text-slate-500 dark:text-slate-400">
          <p>Sign in as the candidate owner to manage private salary shares.</p>
          <SpringButton
            onClick={openAuthModal}
            className="rounded-full bg-blue-600 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
          >
            Sign In
          </SpringButton>
        </SpringCard>
      </PageTransition>
    );
  }

  return (
    <PageTransition className="max-w-3xl mx-auto space-y-5">
      <Link
        to="/candidate"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Vault
      </Link>

      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-950 dark:text-white">
          Private Salary Sharing
        </h1>
        {offer && (
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Bound to <strong className="text-slate-700 dark:text-slate-200">{offer.roleTitle}</strong> (v{offer.currentVersion}). Hidden fields are omitted by the server.
          </p>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-3.5 text-xs font-medium text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {newShareResult && (
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={SPRING_BOUNCY}
          className="ot-card border-emerald-300 dark:border-emerald-500/35 bg-emerald-500/8 p-6 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-emerald-900 dark:text-emerald-300">
              Share Link Ready
            </h2>
            {mode === 'local-demo' && <DemoBadge label="DEMO OTP" />}
          </div>
          <div className="ot-subcard flex flex-wrap items-center gap-2 p-3">
            <code className="text-xs font-mono text-slate-800 dark:text-slate-200 break-all flex-1">
              {newShareResult.url}
            </code>
            <SpringButton
              type="button"
              onClick={() => navigator.clipboard?.writeText(newShareResult.url)}
              className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              <Copy className="h-3 w-3" />
              Copy
            </SpringButton>
          </div>
          {newShareResult.demoOtp && (
            <div className="text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
              <div>
                <strong>DEMO OTP:</strong>{' '}
                <code className="rounded-full bg-white dark:bg-black/40 px-2.5 py-0.5 font-mono font-bold border border-emerald-300 dark:border-emerald-500/30">
                  {newShareResult.demoOtp}
                </code>
              </div>
              <p className="text-[11px] opacity-80">{newShareResult.notice}</p>
            </div>
          )}
          <Link
            to={`/share/${newShareResult.token}`}
            className="inline-block text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline"
          >
            Open Recipient View →
          </Link>
        </motion.div>
      )}

      <SpringCard className="p-6">
        <form onSubmit={handleCreateShare} className="space-y-5">
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            1. Select Fields to Disclose
          </h2>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {FIELD_OPTIONS.map((opt) => {
              const active = selectedFields.includes(opt.key);
              return (
                <motion.label
                  key={opt.key}
                  whileTap={{ scale: 0.985 }}
                  transition={SPRING_SNAPPY}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer transition-colors ${
                    active
                      ? 'border-blue-600 dark:border-blue-400 bg-blue-600/8 dark:bg-blue-500/15'
                      : 'border-slate-200/80 dark:border-white/[0.08] bg-slate-50/40 dark:bg-white/[0.02] hover:bg-slate-50 dark:hover:bg-white/[0.05]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() => toggleField(opt.key)}
                    className="mt-1 h-4 w-4 accent-blue-600"
                  />
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {opt.label}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">{opt.hint}</div>
                  </div>
                </motion.label>
              );
            })}
          </div>

          <div className="ot-subcard p-3.5 text-xs text-slate-600 dark:text-slate-300 flex items-start gap-2">
            <EyeOff className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
            <span>
              Unchecked fields are excluded from the API payload.{' '}
              {!selectedFields.includes('company') &&
                'Company ID, domain, offer ID, and reference are also hidden.'}
            </span>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Authorized Recipient Email
              </label>
              <input
                type="email"
                required
                placeholder="mentor@peer.example"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                className="ot-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Expiry (Days)
              </label>
              <input
                type="number"
                min={1}
                max={90}
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(Number(e.target.value))}
                className="ot-input"
              />
            </div>
          </div>

          <SpringButton
            type="submit"
            disabled={creating || offer?.status !== 'ACTIVE'}
            className="inline-flex items-center gap-2 rounded-full bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
          >
            <Share2 className="h-4 w-4" />
            {creating ? 'Generating Token...' : 'Create Private Share Link'}
          </SpringButton>
        </form>
      </SpringCard>

      <SpringCard className="p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-slate-700 dark:text-slate-300" />
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            Active &amp; Past Shares
          </h2>
        </div>

        {shares.length === 0 ? (
          <p className="text-xs text-slate-400">No shares created yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
            {shares.map((s) => (
              <div key={s.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <div className="font-bold text-slate-900 dark:text-white">
                    {s.recipientEmail} · v{s.offerVersion}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    Fields: {s.allowedFields.join(', ')} · Views: {s.accessCount} · Exp{' '}
                    {s.expiresAt.slice(0, 10)}
                  </div>
                  {s.demoRecipientOtp && !s.revoked && (
                    <div className="text-amber-700 dark:text-amber-300">
                      DEMO OTP: <code className="font-mono font-bold">{s.demoRecipientOtp}</code>
                    </div>
                  )}
                </div>

                {s.revoked ? (
                  <span className="rounded-full bg-rose-500/12 border border-rose-500/25 px-2.5 py-1 font-semibold text-rose-700 dark:text-rose-300">
                    REVOKED
                  </span>
                ) : (
                  <SpringButton
                    onClick={() => handleRevoke(s.id)}
                    className="inline-flex items-center gap-1 rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-1.5 font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    Revoke
                  </SpringButton>
                )}
              </div>
            ))}
          </div>
        )}
      </SpringCard>
    </PageTransition>
  );
}
