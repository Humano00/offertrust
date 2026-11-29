import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Download, FileCheck2, Lock, PlusCircle, Share2, ShieldAlert, Trash2 } from 'lucide-react';
import type { FraudReport, OfferRecord } from '../../../shared/types';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { DemoBadge, GenericStatusBadge } from '../components/StatusBadge';
import {
  PageTransition,
  SkeletonBlock,
  SpringButton,
  SpringCard,
  StaggerItem,
  StaggerList,
} from '../components/MotionPrimitives';

export function CandidateDashboard() {
  const { user, mode, loading: authLoading, demoSignIn, openAuthModal, signOut } = useAuth();
  const navigate = useNavigate();
  const [offers, setOffers] = useState<OfferRecord[]>([]);
  const [reports, setReports] = useState<FraudReport[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [privacyNotice, setPrivacyNotice] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    Promise.all([api.getMyOffers(), api.getMyFraudReports()])
      .then(([offerRes, reportRes]) => {
        setOffers(offerRes.offers);
        setReports(reportRes.reports);
        setError('');
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load dashboard'))
      .finally(() => setLoading(false));
  }, [user]);

  if (authLoading) {
    return (
      <div className="space-y-4">
        <SkeletonBlock className="h-20" />
        <SkeletonBlock className="h-56" />
      </div>
    );
  }

  if (!user) {
    return (
      <PageTransition>
        <SpringCard className="max-w-md mx-auto p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-600/12 text-blue-600 dark:text-blue-400">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-950 dark:text-white">Candidate Vault</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Sign in with your verified email to view offers, manage private salary shares, and track reports.
          </p>
          {mode === 'local-demo' ? (
            <SpringButton
              onClick={() => demoSignIn('candidate@offertrust.demo')}
              className="rounded-full bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 cursor-pointer"
            >
              Sign In as Demo Candidate
            </SpringButton>
          ) : (
            <SpringButton
              onClick={openAuthModal}
              className="rounded-full bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 cursor-pointer"
            >
              Sign In
            </SpringButton>
          )}
        </SpringCard>
      </PageTransition>
    );
  }

  const activeCount = offers.filter((o) => o.status === 'ACTIVE').length;

  return (
    <PageTransition className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-950 dark:text-white">
            Candidate Vault
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Scoped strictly to verified email{' '}
            <strong className="text-slate-700 dark:text-slate-200">{user.email}</strong>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/verify"
            className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 hover:bg-blue-500"
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            Verify PDF
          </Link>
          <Link
            to="/fraud-reports"
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.04] px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.08]"
          >
            <PlusCircle className="h-3.5 w-3.5" />
            Report Fraud
          </Link>
        </div>
      </div>

      {/* Compact Metric Strip */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="ot-card p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Total Offers
          </div>
          <div className="text-2xl font-extrabold text-slate-950 dark:text-white mt-1 tabular-nums">
            {offers.length}
          </div>
        </div>
        <div className="ot-card p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Active Verified
          </div>
          <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
            {activeCount}
          </div>
        </div>
        <div className="ot-card p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Fraud Reports
          </div>
          <div className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
            {reports.length}
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-4 text-xs font-medium text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Offers */}
      <SpringCard className="p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-950 dark:text-white">Registered Offers</h2>
          <span className="font-mono text-xs text-slate-400">{offers.length} total</span>
        </div>

        {loading ? (
          <div className="grid gap-4 md:grid-cols-2">
            <SkeletonBlock className="h-44" />
            <SkeletonBlock className="h-44" />
          </div>
        ) : offers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-white/10 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No registered offers found for {user.email}.
          </div>
        ) : (
          <StaggerList className="grid gap-4 md:grid-cols-2">
            {offers.map((offer) => (
              <StaggerItem key={offer.id}>
                <div className="ot-subcard p-5 space-y-3.5 hover:border-blue-400/50 dark:hover:border-blue-500/40 transition-colors">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-bold text-slate-950 dark:text-white">
                          {offer.roleTitle}
                        </h3>
                        {offer.isDemo && <DemoBadge />}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {offer.companyName} · <span className="font-mono">{offer.offerReference}</span> · v{offer.currentVersion}
                      </p>
                    </div>
                    <GenericStatusBadge status={offer.status} />
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-xl bg-white dark:bg-black/30 border border-slate-200/60 dark:border-white/[0.06] p-3 text-xs tabular-nums">
                    <div>
                      <div className="text-slate-400 dark:text-slate-500">Base</div>
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {offer.currency} {offer.baseSalary.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400 dark:text-slate-500">Bonus</div>
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {offer.currency} {offer.bonus.toLocaleString()}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400 dark:text-slate-500">CTC</div>
                      <div className="font-bold text-blue-600 dark:text-blue-400">
                        {offer.currency} {offer.ctc.toLocaleString()}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <span className="text-[11px] text-slate-400 dark:text-slate-500">
                      Joining {offer.joiningDate}
                    </span>
                    <div className="flex items-center gap-2">
                      <Link
                        to={`/candidate/offers/${offer.id}`}
                        className="rounded-full border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.05] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.09]"
                      >
                        Details
                      </Link>
                      {offer.status === 'ACTIVE' && (
                        <Link
                          to={`/candidate/share/${offer.id}`}
                          className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
                        >
                          <Share2 className="h-3 w-3" />
                          Share
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              </StaggerItem>
            ))}
          </StaggerList>
        )}
      </SpringCard>

      {/* Fraud Reports */}
      <SpringCard className="p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-500" />
            <h2 className="text-base font-bold text-slate-950 dark:text-white">
              My Fraud Reports
            </h2>
          </div>
          <Link
            to="/fraud-reports"
            className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
          >
            New Report →
          </Link>
        </div>

        {reports.length === 0 ? (
          <p className="text-xs text-slate-400">No fraud reports submitted.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
            {reports.map((r) => (
              <div key={r.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-mono bg-slate-100 dark:bg-white/[0.08] text-slate-800 dark:text-slate-200 px-2 py-0.5 rounded-full font-semibold mr-2">
                    {r.indicatorType}
                  </span>
                  <strong className="text-slate-900 dark:text-white">{r.normalizedValue}</strong>
                  {r.moderationReason && (
                    <p className="text-slate-500 dark:text-slate-400 mt-0.5">{r.moderationReason}</p>
                  )}
                </div>
                <GenericStatusBadge status={r.status} />
              </div>
            ))}
          </div>
        )}
      </SpringCard>

      {/* Privacy & Retention */}
      <SpringCard className="p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-950 dark:text-white">
              Privacy &amp; Data Retention
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Export your OfferTrust records or permanently delete your account.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SpringButton
              type="button"
              onClick={async () => {
                setError('');
                setPrivacyNotice('');
                try {
                  const data = await api.exportMyData();
                  const blob = new Blob([JSON.stringify(data, null, 2)], {
                    type: 'application/json',
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'offertrust-my-data.json';
                  a.click();
                  URL.revokeObjectURL(url);
                  setPrivacyNotice('Personal data export downloaded.');
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Export failed');
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.05] px-3.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.09] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Export JSON
            </SpringButton>

            {user.role === 'CANDIDATE' && !confirmDelete && (
              <SpringButton
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Account
              </SpringButton>
            )}
          </div>
        </div>

        {privacyNotice && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 p-3 text-xs text-emerald-800 dark:text-emerald-300">
            {privacyNotice}
          </div>
        )}

        {confirmDelete && (
          <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-rose-900 dark:text-rose-200 font-medium">
              Deleting your account removes your profile, anonymizes fraud reports, and revokes all active shares.
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-full border border-slate-300 dark:border-white/15 bg-white dark:bg-white/[0.06] px-3 py-1.5 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <SpringButton
                type="button"
                onClick={async () => {
                  try {
                    await api.deleteMyAccount();
                    signOut();
                    navigate('/');
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Account deletion failed');
                    setConfirmDelete(false);
                  }
                }}
                className="rounded-full bg-rose-600 px-3.5 py-1.5 font-semibold text-white hover:bg-rose-700 cursor-pointer"
              >
                Confirm Delete
              </SpringButton>
            </div>
          </div>
        )}
      </SpringCard>
    </PageTransition>
  );
}
