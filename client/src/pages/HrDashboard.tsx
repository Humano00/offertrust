import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ban, FilePlus2, History, Lock, RefreshCw } from 'lucide-react';
import type { OfferRecord } from '../../../shared/types';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { DemoBadge, GenericStatusBadge } from '../components/StatusBadge';
import {
  PageTransition,
  SkeletonBlock,
  SpringButton,
  SpringCard,
  SpringModal,
  StaggerItem,
  StaggerList,
} from '../components/MotionPrimitives';

export function HrDashboard() {
  const { user, company, mode, loading: authLoading, demoSignIn, openAuthModal } = useAuth();
  const [offers, setOffers] = useState<OfferRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [reviseTarget, setReviseTarget] = useState<OfferRecord | null>(null);
  const [reviseFile, setReviseFile] = useState<File | null>(null);
  const [reviseRole, setReviseRole] = useState('');
  const [reviseCurrency, setReviseCurrency] = useState('USD');
  const [reviseBase, setReviseBase] = useState('');
  const [reviseBonus, setReviseBonus] = useState('');
  const [reviseCtc, setReviseCtc] = useState('');
  const [reviseIssuanceDate, setReviseIssuanceDate] = useState('');
  const [reviseJoiningDate, setReviseJoiningDate] = useState('');
  const [reviseExpiryDate, setReviseExpiryDate] = useState('');
  const [reviseReason, setReviseReason] = useState('');

  const [revokeTarget, setRevokeTarget] = useState<OfferRecord | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadOffers = useCallback(async () => {
    if (!user || (user.role !== 'HR' && user.role !== 'COMPANY_ADMIN')) return;
    setLoading(true);
    try {
      const res = await api.getIssuedOffers();
      setOffers(res.offers);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load HR offers');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadOffers();
  }, [loadOffers]);

  const handleRevise = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviseTarget || !reviseFile) {
      setError('Revised PDF file is required.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('pdf', reviseFile);
      if (reviseRole) fd.append('roleTitle', reviseRole);
      if (reviseCurrency) fd.append('currency', reviseCurrency);
      if (reviseBase) fd.append('baseSalary', reviseBase);
      if (reviseBonus) fd.append('bonus', reviseBonus);
      if (reviseCtc) fd.append('ctc', reviseCtc);
      if (reviseIssuanceDate) fd.append('issuanceDate', reviseIssuanceDate);
      if (reviseJoiningDate) fd.append('joiningDate', reviseJoiningDate);
      if (reviseExpiryDate) fd.append('expiryDate', reviseExpiryDate);
      if (reviseReason) fd.append('revisionReason', reviseReason);
      await api.reviseOffer(reviseTarget.id, fd);
      setReviseTarget(null);
      setReviseFile(null);
      await loadOffers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revise offer');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokeTarget) return;
    setSubmitting(true);
    setError('');
    try {
      await api.revokeOffer(revokeTarget.id, revokeReason);
      setRevokeTarget(null);
      setRevokeReason('');
      await loadOffers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke offer');
    } finally {
      setSubmitting(false);
    }
  };

  if (authLoading) {
    return (
      <div className="space-y-4">
        <SkeletonBlock className="h-20" />
        <SkeletonBlock className="h-56" />
      </div>
    );
  }

  if (!user || (user.role !== 'HR' && user.role !== 'COMPANY_ADMIN')) {
    return (
      <PageTransition>
        <SpringCard className="max-w-md mx-auto p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-950 dark:text-white">HR Issuance Portal</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Active, authorized HR accounts belonging to a moderator-approved company can issue, revise, or revoke offers.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {mode === 'local-demo' ? (
              <SpringButton
                onClick={() => demoSignIn('hr@northstar-demo.example')}
                className="rounded-full bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 cursor-pointer"
              >
                Sign In as Demo HR
              </SpringButton>
            ) : (
              <SpringButton
                onClick={openAuthModal}
                className="rounded-full bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 cursor-pointer"
              >
                Sign In
              </SpringButton>
            )}
          </div>
        </SpringCard>
      </PageTransition>
    );
  }

  const canIssue = company?.status === 'APPROVED' && (user.role === 'COMPANY_ADMIN' || user.hrStatus === 'ACTIVE');

  return (
    <PageTransition className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-950 dark:text-white">
              HR Portal
            </h1>
            {company?.isDemo && <DemoBadge />}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1">
            <span>
              {company?.name} ({company?.domain})
            </span>
            <span>·</span>
            <GenericStatusBadge status={company?.status || 'UNKNOWN'} />
            <GenericStatusBadge status={user.hrStatus || 'ACTIVE'} />
          </div>
        </div>

        {canIssue ? (
          <Link
            to="/hr/issue"
            className="inline-flex items-center gap-2 rounded-full bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 hover:bg-blue-500"
          >
            <FilePlus2 className="h-4 w-4" />
            Issue Offer
          </Link>
        ) : (
          <span className="rounded-full border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
            Issuance paused ({company?.status !== 'APPROVED' ? `Company ${company?.status}` : 'HR Suspended'})
          </span>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-4 text-xs font-medium text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      <SpringCard className="p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            Issued Offer Records
          </h2>
          <span className="font-mono text-xs text-slate-400">{offers.length} total</span>
        </div>

        {loading ? (
          <div className="space-y-3">
            <SkeletonBlock className="h-28" />
            <SkeletonBlock className="h-28" />
          </div>
        ) : offers.length === 0 ? (
          <p className="text-xs text-slate-400">No offers issued yet.</p>
        ) : (
          <StaggerList className="space-y-3">
            {offers.map((offer) => (
              <StaggerItem key={offer.id}>
                <div className="ot-subcard p-4 space-y-3 hover:border-blue-400/40 transition-colors">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold bg-slate-900 dark:bg-white/10 text-white px-2.5 py-0.5 rounded-full">
                          {offer.offerReference}
                        </span>
                        <span className="font-bold text-slate-950 dark:text-white">
                          {offer.roleTitle}
                        </span>
                        <span className="font-mono text-xs text-slate-400">
                          v{offer.currentVersion}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                        <strong className="text-slate-700 dark:text-slate-200">
                          {offer.candidateName}
                        </strong>{' '}
                        ({offer.candidateEmail}) · {offer.currency} {offer.ctc.toLocaleString()}
                      </div>
                    </div>
                    <GenericStatusBadge status={offer.status} />
                  </div>

                  <div className="font-mono text-[11px] text-slate-400 dark:text-slate-500 break-all">
                    {offer.currentPdfSha256}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to={`/candidate/offers/${offer.id}`}
                      className="inline-flex items-center gap-1 rounded-full border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.05] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.09]"
                    >
                      <History className="h-3.5 w-3.5" />
                      History ({offer.versions.length})
                    </Link>
                    {offer.status !== 'REVOKED' && (
                      <>
                        <SpringButton
                          onClick={() => {
                            setReviseTarget(offer);
                            setReviseRole(offer.roleTitle);
                            setReviseCurrency(offer.currency);
                            setReviseBase(String(offer.baseSalary));
                            setReviseBonus(String(offer.bonus));
                            setReviseCtc(String(offer.ctc));
                            setReviseIssuanceDate(offer.issuanceDate);
                            setReviseJoiningDate(offer.joiningDate);
                            setReviseExpiryDate(offer.expiryDate);
                            setReviseReason('');
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-cyan-300/60 dark:border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-800 dark:text-cyan-300 hover:bg-cyan-500/20 cursor-pointer"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Revise
                        </SpringButton>
                        <SpringButton
                          onClick={() => setRevokeTarget(offer)}
                          className="inline-flex items-center gap-1 rounded-full border border-rose-300/60 dark:border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Revoke
                        </SpringButton>
                      </>
                    )}
                  </div>
                </div>
              </StaggerItem>
            ))}
          </StaggerList>
        )}
      </SpringCard>

      <SpringModal open={Boolean(reviseTarget)} onClose={() => setReviseTarget(null)}>
        {reviseTarget && (
          <form onSubmit={handleRevise} className="space-y-4">
            <h3 className="text-lg font-bold text-slate-950 dark:text-white">
              Revise {reviseTarget.offerReference} (v{reviseTarget.currentVersion + 1})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Previous PDF hashes will automatically report as REVISED / SUPERSEDED.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                New Final Offer PDF
              </label>
              <input
                type="file"
                required
                accept="application/pdf,.pdf"
                onChange={(e) => setReviseFile(e.target.files?.[0] || null)}
                className="ot-input text-xs"
              />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <input
                placeholder="Role Title"
                value={reviseRole}
                onChange={(e) => setReviseRole(e.target.value)}
                className="ot-input col-span-2 sm:col-span-2"
              />
              <input
                maxLength={6}
                placeholder="Currency"
                value={reviseCurrency}
                onChange={(e) => setReviseCurrency(e.target.value.toUpperCase())}
                className="ot-input font-mono"
              />
              <input
                type="number"
                min={0}
                placeholder="Base Salary"
                value={reviseBase}
                onChange={(e) => setReviseBase(e.target.value)}
                className="ot-input"
              />
              <input
                type="number"
                min={0}
                placeholder="Bonus"
                value={reviseBonus}
                onChange={(e) => setReviseBonus(e.target.value)}
                className="ot-input"
              />
              <input
                type="number"
                min={1}
                placeholder="Total CTC"
                value={reviseCtc}
                onChange={(e) => setReviseCtc(e.target.value)}
                className="ot-input"
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  Issuance
                </label>
                <input
                  type="date"
                  value={reviseIssuanceDate}
                  onChange={(e) => setReviseIssuanceDate(e.target.value)}
                  className="ot-input text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  Joining
                </label>
                <input
                  type="date"
                  value={reviseJoiningDate}
                  onChange={(e) => setReviseJoiningDate(e.target.value)}
                  className="ot-input text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  Expiry
                </label>
                <input
                  type="date"
                  value={reviseExpiryDate}
                  onChange={(e) => setReviseExpiryDate(e.target.value)}
                  className="ot-input text-xs"
                />
              </div>
            </div>
            <input
              placeholder="Revision Reason"
              value={reviseReason}
              onChange={(e) => setReviseReason(e.target.value)}
              className="ot-input"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setReviseTarget(null)}
                className="rounded-full border border-slate-200 dark:border-white/15 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <SpringButton
                type="submit"
                disabled={submitting}
                className="rounded-full bg-blue-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {submitting ? 'Publishing...' : 'Publish Version'}
              </SpringButton>
            </div>
          </form>
        )}
      </SpringModal>

      <SpringModal
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        maxWidthClass="max-w-md"
      >
        {revokeTarget && (
          <form onSubmit={handleRevoke} className="space-y-4">
            <h3 className="text-lg font-bold text-rose-600 dark:text-rose-400">
              Revoke {revokeTarget.offerReference}?
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Revocation immediately invalidates all active candidate salary shares and marks verification results as REVOKED.
            </p>
            <textarea
              required
              minLength={5}
              rows={3}
              placeholder="Official revocation reason..."
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              className="ot-input"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRevokeTarget(null)}
                className="rounded-full border border-slate-200 dark:border-white/15 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <SpringButton
                type="submit"
                disabled={submitting}
                className="rounded-full bg-rose-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                {submitting ? 'Revoking...' : 'Confirm Revocation'}
              </SpringButton>
            </div>
          </form>
        )}
      </SpringModal>
    </PageTransition>
  );
}
