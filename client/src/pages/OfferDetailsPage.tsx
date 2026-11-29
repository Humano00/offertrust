import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Fingerprint, History, Share2 } from 'lucide-react';
import type { OfferRecord } from '../../../shared/types';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { DemoBadge, GenericStatusBadge } from '../components/StatusBadge';
import { PageTransition, SkeletonBlock, SpringCard } from '../components/MotionPrimitives';

export function OfferDetailsPage() {
  const { offerId } = useParams<{ offerId: string }>();
  const { user, loading: authLoading } = useAuth();
  const [offer, setOffer] = useState<OfferRecord | null>(null);
  const [companyStatus, setCompanyStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (authLoading) return;
    if (!offerId || !user) {
      setLoading(false);
      return;
    }
    api
      .getOfferDetail(offerId)
      .then((res) => {
        setOffer(res.offer);
        setCompanyStatus(res.companyStatus);
        setError('');
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load offer'))
      .finally(() => setLoading(false));
  }, [offerId, user, authLoading]);

  if (authLoading || loading) return <SkeletonBlock className="h-64 max-w-3xl mx-auto" />;

  if (!user) {
    return (
      <PageTransition>
        <SpringCard className="max-w-md mx-auto p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          Please sign in with the verified candidate or issuer email to view private offer details.
        </SpringCard>
      </PageTransition>
    );
  }

  if (error || !offer) {
    return (
      <div className="rounded-2xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-6 text-sm text-rose-700 dark:text-rose-300">
        {error || 'Offer not found.'}
      </div>
    );
  }

  const isCandidateOwner = offer.candidateEmailNormalized === user.email.toLowerCase();
  const isIssuerViewer = (user.role === 'HR' || user.role === 'COMPANY_ADMIN') && !isCandidateOwner;

  return (
    <PageTransition className="max-w-3xl mx-auto space-y-5">
      <div className="flex items-center justify-between">
        <Link
          to={isIssuerViewer ? '/hr' : '/candidate'}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {isIssuerViewer ? 'Back to HR Portal' : 'Back to Vault'}
        </Link>
        {offer.status === 'ACTIVE' && isCandidateOwner && (
          <Link
            to={`/candidate/share/${offer.id}`}
            className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 hover:bg-blue-500"
          >
            <Share2 className="h-3.5 w-3.5" />
            Share Salary
          </Link>
        )}
      </div>

      <SpringCard className="p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold text-slate-950 dark:text-white">
                {offer.roleTitle}
              </h1>
              {offer.isDemo && <DemoBadge />}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {offer.companyName} ({offer.companyDomain}) · Issuer: {companyStatus}
            </p>
          </div>
          <GenericStatusBadge status={offer.status} />
        </div>

        <div className="grid gap-3 sm:grid-cols-3 text-xs">
          <div className="ot-subcard p-3.5">
            <div className="text-slate-400 dark:text-slate-500">Candidate</div>
            <div className="font-bold text-slate-900 dark:text-white mt-0.5">
              {offer.candidateName}
            </div>
            <div className="text-slate-500 dark:text-slate-400">{offer.candidateEmail}</div>
          </div>
          <div className="ot-subcard p-3.5">
            <div className="text-slate-400 dark:text-slate-500">Reference</div>
            <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
              {offer.offerReference}
            </div>
            <div className="text-slate-500 dark:text-slate-400">Version v{offer.currentVersion}</div>
          </div>
          <div className="ot-subcard p-3.5">
            <div className="text-slate-400 dark:text-slate-500">Issued By</div>
            <div className="font-bold text-slate-900 dark:text-white mt-0.5">
              {offer.issuedByEmail}
            </div>
            <div className="text-slate-500 dark:text-slate-400">Issued {offer.issuanceDate}</div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-4 text-sm tabular-nums">
          <div className="ot-subcard p-4">
            <div className="text-xs text-slate-400">Base Salary</div>
            <div className="text-lg font-bold text-slate-950 dark:text-white mt-0.5">
              {offer.currency} {offer.baseSalary.toLocaleString()}
            </div>
          </div>
          <div className="ot-subcard p-4">
            <div className="text-xs text-slate-400">Bonus</div>
            <div className="text-lg font-bold text-slate-950 dark:text-white mt-0.5">
              {offer.currency} {offer.bonus.toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-blue-500/30 bg-blue-600/8 dark:bg-blue-500/12 p-4">
            <div className="text-xs text-blue-600 dark:text-blue-400 font-semibold">Total CTC</div>
            <div className="text-lg font-extrabold text-blue-700 dark:text-blue-300 mt-0.5">
              {offer.currency} {offer.ctc.toLocaleString()}
            </div>
          </div>
          <div className="ot-subcard p-4">
            <div className="text-xs text-slate-400">Joining / Expiry</div>
            <div className="font-bold text-slate-950 dark:text-white mt-0.5">
              {offer.joiningDate}
            </div>
            <div className="text-xs text-slate-400">Exp {offer.expiryDate}</div>
          </div>
        </div>

        {offer.revocationReason && (
          <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-4 text-xs text-rose-800 dark:text-rose-300">
            <strong>Revocation Reason:</strong> {offer.revocationReason} ({offer.revokedAt})
          </div>
        )}

        <div className="rounded-2xl bg-slate-950 dark:bg-black/70 border border-white/10 p-4 text-slate-200 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            <Fingerprint className="h-3.5 w-3.5 text-cyan-400" />
            Active Version SHA-256
          </div>
          <div className="font-mono text-xs break-all text-sky-300">{offer.currentPdfSha256}</div>
        </div>
      </SpringCard>

      <SpringCard className="p-6 space-y-4">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-slate-700 dark:text-slate-300" />
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            Immutable Version History
          </h2>
        </div>
        <div className="space-y-2.5">
          {offer.versions.map((v) => (
            <div key={v.version} className="ot-subcard p-4 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-900 dark:text-white">
                  v{v.version} — {v.roleTitle}
                </span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {v.version === offer.currentVersion ? 'CURRENT' : 'SUPERSEDED'} ·{' '}
                  {v.createdAt.slice(0, 10)}
                </span>
              </div>
              <div className="text-slate-600 dark:text-slate-300 tabular-nums">
                CTC: {v.currency} {v.ctc.toLocaleString()} (Base {v.baseSalary.toLocaleString()} + Bonus{' '}
                {v.bonus.toLocaleString()}) · Joining {v.joiningDate}
              </div>
              {v.revisionReason && (
                <div className="text-slate-500 dark:text-slate-400 italic">{v.revisionReason}</div>
              )}
              <div className="font-mono text-[11px] text-slate-400 dark:text-slate-500 break-all">
                {v.pdfSha256}
              </div>
            </div>
          ))}
        </div>
      </SpringCard>
    </PageTransition>
  );
}
