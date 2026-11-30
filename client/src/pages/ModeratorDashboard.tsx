import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Building2, Clock, ShieldAlert, Trash2 } from 'lucide-react';
import type { AuditLogEntry, BlacklistEntry, Company, FraudReport } from '../../../shared/types';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { Alert } from '../components/Alert';
import { SignInGate } from '../components/SignInGate';
import { DemoBadge, GenericStatusBadge } from '../components/StatusBadge';
import {
  PageTransition,
  SegmentedTabs,
  SkeletonBlock,
  SpringButton,
  SpringCard,
} from '../components/MotionPrimitives';

type ModTab = 'companies' | 'reports' | 'blacklist' | 'logs';

export function ModeratorDashboard() {
  const { user, loading: authLoading } = useAuth();
  const [activeTab, setActiveTab] = useState<ModTab>('companies');
  const [companies, setCompanies] = useState<Company[]>([]);
  const [reports, setReports] = useState<FraudReport[]>([]);
  const [blacklistEntries, setBlacklistEntries] = useState<BlacklistEntry[]>([]);
  const [coldStartRequests, setColdStartRequests] = useState<AuditLogEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [reasonErrors, setReasonErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = useCallback(async () => {
    if (!user || user.role !== 'MODERATOR') return;
    try {
      const [cRes, rRes, blRes, csRes, lRes] = await Promise.all([
        api.modListCompanies(),
        api.modListFraudReports(),
        api.modListAllBlacklist(),
        api.modListColdStartRequests(),
        api.modAuditLogs(),
      ]);
      setCompanies(cRes.companies);
      setReports(rRes.reports);
      setBlacklistEntries(blRes.entries);
      setColdStartRequests(csRes.requests);
      setAuditLogs(lRes.auditLogs);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load moderator queue');
    }
  }, [user]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const validateTypedReason = (itemId: string): string | null => {
    const trimmed = (reasons[itemId] || '').trim();
    if (trimmed.length < 5) {
      const msg = 'Please enter a moderation reason of at least 5 characters.';
      setReasonErrors((prev) => ({ ...prev, [itemId]: msg }));
      setError(msg);
      return null;
    }
    setReasonErrors((prev) => {
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
    return trimmed;
  };

  const handleCompanyDecision = async (
    companyId: string,
    status: 'APPROVED' | 'REJECTED' | 'SUSPENDED'
  ) => {
    const reason = validateTypedReason(companyId);
    if (!reason) return;
    setError('');
    try {
      await api.modModerateCompany(companyId, status, reason);
      setReasons((prev) => ({ ...prev, [companyId]: '' }));
      setNotice(`Company updated to ${status}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Company moderation failed');
    }
  };

  const handleReportDecision = async (
    reportId: string,
    decision: 'APPROVE' | 'REJECT',
    overturn = false
  ) => {
    const reason = validateTypedReason(reportId);
    if (!reason) return;
    setError('');
    try {
      await api.modModerateFraudReport(reportId, decision, reason);
      setReasons((prev) => ({ ...prev, [reportId]: '' }));
      setNotice(
        decision === 'APPROVE'
          ? 'Fraud report approved & added to blacklist.'
          : overturn
            ? 'Report overturned and removed from active blacklist.'
            : 'Fraud report rejected.'
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fraud moderation failed');
    }
  };

  const handleBlacklistReview = async (
    entryId: string,
    normalizedValue: string,
    active: boolean
  ) => {
    const reason = validateTypedReason(entryId);
    if (!reason) return;
    setError('');
    try {
      await api.modReviewBlacklistEntry(entryId, active, reason);
      setReasons((prev) => ({ ...prev, [entryId]: '' }));
      setNotice(
        active
          ? `Renewed ${normalizedValue} for 90 days.`
          : `Deactivated ${normalizedValue}.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Blacklist review update failed');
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

  if (!user || user.role !== 'MODERATOR') {
    return (
      <SignInGate
        title="Moderator Console"
        description="Access is restricted by the server-side moderator allowlist."
        accent="amber"
        demoEmail="moderator@offertrust.demo"
        demoLabel="Sign In as Demo Moderator"
      />
    );
  }

  return (
    <PageTransition className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-950 dark:text-white">
            Moderator Console
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Approve companies, review private fraud evidence, and conduct periodic blacklist reviews.
          </p>
        </div>

        <SegmentedTabs
          layoutId="modConsoleTabs"
          value={activeTab}
          onChange={setActiveTab}
          tabs={[
            { id: 'companies', label: 'Companies', badge: companies.length },
            { id: 'reports', label: 'Fraud Queue', badge: reports.length },
            { id: 'blacklist', label: 'Blacklist', badge: blacklistEntries.length },
            { id: 'logs', label: 'Audit Logs' },
          ]}
        />
      </div>

      {error && <Alert variant="error">{error}</Alert>}
      {notice && <Alert variant="success">{notice}</Alert>}

      {activeTab === 'companies' && (
        <div className="space-y-5">
          <SpringCard className="p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                Company Registrations
              </h2>
            </div>

            <div className="space-y-3">
              {companies.map((c) => (
                <div key={c.id} className="ot-subcard p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-sm text-slate-950 dark:text-white">{c.name}</strong>
                      <span className="font-mono bg-white dark:bg-white/[0.06] border border-slate-200 dark:border-white/10 px-2.5 py-0.5 rounded-full text-slate-700 dark:text-slate-200">
                        {c.domain}
                      </span>
                      {c.isDemo && <DemoBadge />}
                    </div>
                    <GenericStatusBadge status={c.status} />
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    Admin: {c.adminEmail} · {c.website}
                  </div>
                  {c.status === 'REJECTED' ? (
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Rejected registrations are final — domain lock released for clean re-submission.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <label htmlFor={`mod-company-reason-${c.id}`} className="sr-only">
                          Moderation reason for {c.name}
                        </label>
                        <input
                          id={`mod-company-reason-${c.id}`}
                          placeholder="Required moderation reason (min 5 chars)..."
                          value={reasons[c.id] || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setReasons((prev) => ({ ...prev, [c.id]: val }));
                            if (val.trim().length >= 5) {
                              setReasonErrors((prev) => {
                                const next = { ...prev };
                                delete next[c.id];
                                return next;
                              });
                            }
                          }}
                          className="ot-input text-xs flex-1 min-w-[200px]"
                        />
                        <SpringButton
                          onClick={() => handleCompanyDecision(c.id, 'APPROVED')}
                          className="rounded-full bg-emerald-600 px-3.5 py-1.5 font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                        >
                          Approve
                        </SpringButton>
                        <SpringButton
                          onClick={() => handleCompanyDecision(c.id, 'REJECTED')}
                          className="rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-1.5 font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20 cursor-pointer"
                        >
                          Reject
                        </SpringButton>
                        <SpringButton
                          onClick={() => handleCompanyDecision(c.id, 'SUSPENDED')}
                          className="rounded-full border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3.5 py-1.5 font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-500/20 cursor-pointer"
                        >
                          Suspend
                        </SpringButton>
                      </div>
                      {reasonErrors[c.id] && (
                        <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                          {reasonErrors[c.id]}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </SpringCard>

          {coldStartRequests.length > 0 && (
            <SpringCard className="p-6 space-y-3">
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                Cold-Start Employer Requests
              </h2>
              <div className="divide-y divide-slate-100 dark:divide-white/[0.06] text-xs">
                {coldStartRequests.map((req) => (
                  <div key={req.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-slate-700 dark:text-slate-300">
                      <strong className="font-mono text-slate-900 dark:text-white">
                        {req.targetId}
                      </strong>{' '}
                      {req.metadata?.companyName ? `(${String(req.metadata.companyName)})` : ''}
                      {req.metadata?.hrContactEmail && (
                        <span className="ml-2 font-mono text-slate-500 dark:text-slate-400">
                          · HR: {String(req.metadata.hrContactEmail)}
                        </span>
                      )}
                      {req.metadata?.note && (
                        <span className="ml-2 text-slate-500 dark:text-slate-400">
                          — {String(req.metadata.note)}
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-slate-400">{req.createdAt.slice(0, 10)}</span>
                  </div>
                ))}
              </div>
            </SpringCard>
          )}
        </div>
      )}

      {activeTab === 'reports' && (
        <SpringCard className="p-6 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-500" />
            <h2 className="text-base font-bold text-slate-950 dark:text-white">
              Fraud Reports &amp; Private Evidence
            </h2>
          </div>

          {reports.length === 0 ? (
            <p className="text-xs text-slate-400">No fraud reports submitted.</p>
          ) : (
            <div className="space-y-3">
              {reports.map((r) => (
                <div key={r.id} className="ot-subcard p-4 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono bg-white dark:bg-white/[0.06] border border-slate-200 dark:border-white/10 px-2.5 py-0.5 rounded-full font-semibold text-slate-700 dark:text-slate-200">
                        {r.indicatorType}
                      </span>
                      <strong className="text-sm text-slate-950 dark:text-white">
                        {r.normalizedValue}
                      </strong>
                      {r.involvesVerifiedCompany && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 font-semibold text-amber-800 dark:text-amber-300">
                          <AlertTriangle className="h-3 w-3" />
                          Verified Domain
                        </span>
                      )}
                    </div>
                    <GenericStatusBadge status={r.status} />
                  </div>

                  <div className="text-slate-700 dark:text-slate-300">
                    <strong>Reporter ({r.reporterEmail}):</strong> {r.description}
                  </div>
                  <div className="rounded-xl bg-white dark:bg-black/30 p-3 border border-slate-200/80 dark:border-white/[0.06] text-slate-600 dark:text-slate-300">
                    <strong>Private Evidence:</strong> {r.evidenceSummary}
                  </div>
                  {r.companyAppealNote && (
                    <div className="rounded-xl bg-blue-50 dark:bg-blue-500/10 p-3 border border-blue-200 dark:border-blue-500/30 text-blue-900 dark:text-blue-200">
                      <strong>Company Appeal:</strong> {r.companyAppealNote}
                    </div>
                  )}

                  {(r.status === 'PENDING' || r.status === 'APPEALED') && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <label htmlFor={`mod-report-reason-${r.id}`} className="sr-only">
                          Moderation reason for {r.normalizedValue}
                        </label>
                        <input
                          id={`mod-report-reason-${r.id}`}
                          placeholder="Required moderation reason (min 5 chars)..."
                          value={reasons[r.id] || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setReasons((prev) => ({ ...prev, [r.id]: val }));
                            if (val.trim().length >= 5) {
                              setReasonErrors((prev) => {
                                const next = { ...prev };
                                delete next[r.id];
                                return next;
                              });
                            }
                          }}
                          className="ot-input text-xs flex-1 min-w-[200px]"
                        />
                        <SpringButton
                          onClick={() => handleReportDecision(r.id, 'APPROVE')}
                          className="rounded-full bg-rose-600 px-3.5 py-1.5 font-semibold text-white hover:bg-rose-500 cursor-pointer"
                        >
                          Approve &amp; Blacklist
                        </SpringButton>
                        <SpringButton
                          onClick={() => handleReportDecision(r.id, 'REJECT')}
                          className="rounded-full border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.05] px-3.5 py-1.5 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.09] cursor-pointer"
                        >
                          Reject
                        </SpringButton>
                      </div>
                      {reasonErrors[r.id] && (
                        <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                          {reasonErrors[r.id]}
                        </p>
                      )}
                    </div>
                  )}

                  {r.status === 'APPROVED' && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <label htmlFor={`mod-overturn-reason-${r.id}`} className="sr-only">
                          Overturn reason for {r.normalizedValue}
                        </label>
                        <input
                          id={`mod-overturn-reason-${r.id}`}
                          placeholder="Required overturn reason (min 5 chars)..."
                          value={reasons[r.id] || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setReasons((prev) => ({ ...prev, [r.id]: val }));
                            if (val.trim().length >= 5) {
                              setReasonErrors((prev) => {
                                const next = { ...prev };
                                delete next[r.id];
                                return next;
                              });
                            }
                          }}
                          className="ot-input text-xs flex-1 min-w-[200px]"
                        />
                        <SpringButton
                          onClick={() => handleReportDecision(r.id, 'REJECT', true)}
                          className="rounded-full border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3.5 py-1.5 font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-500/20 cursor-pointer"
                        >
                          Overturn and remove from blacklist
                        </SpringButton>
                      </div>
                      {reasonErrors[r.id] && (
                        <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                          {reasonErrors[r.id]}
                        </p>
                      )}
                    </div>
                  )}

                  {r.status === 'REJECTED' && r.moderationReason && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                      <strong>Moderation Decision:</strong> {r.moderationReason}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </SpringCard>
      )}

      {activeTab === 'blacklist' && (
        <SpringCard className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-slate-700 dark:text-slate-300" />
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                Blacklist Periodic Review (90-Day Cycle)
              </h2>
            </div>
            <SpringButton
              type="button"
              onClick={async () => {
                setError('');
                try {
                  const res = await api.modPurgeExpiredShares();
                  setNotice(`Retention sweep complete: purged ${res.purgedCount} expired share(s).`);
                  await loadData();
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Retention purge failed');
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.05] px-3.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.09] cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Purge Expired Shares
            </SpringButton>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Review dates never automatically delete or approve indicators; moderators renew or deactivate each entry.
          </p>

          {blacklistEntries.length === 0 ? (
            <p className="text-xs text-slate-400">No blacklist entries yet.</p>
          ) : (
            <div className="space-y-3">
              {blacklistEntries.map((entry) => (
                <div key={entry.id} className="ot-subcard p-4 text-xs space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono bg-white dark:bg-white/[0.06] border border-slate-200 dark:border-white/10 px-2.5 py-0.5 rounded-full font-semibold mr-2 text-slate-700 dark:text-slate-200">
                        {entry.indicatorType}
                      </span>
                      <strong className="text-slate-950 dark:text-white">
                        {entry.normalizedValue}
                      </strong>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-semibold border ${
                        entry.active
                          ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25'
                          : 'bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-400 border-slate-200 dark:border-white/10'
                      }`}
                    >
                      {entry.active ? 'ACTIVE' : 'INACTIVE'} · Review {entry.nextReviewAt.slice(0, 10)}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">{entry.reason}</p>
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap gap-2">
                      <label htmlFor={`mod-blacklist-reason-${entry.id}`} className="sr-only">
                        Review reason for {entry.normalizedValue}
                      </label>
                      <input
                        id={`mod-blacklist-reason-${entry.id}`}
                        placeholder="Required review reason (min 5 chars)..."
                        value={reasons[entry.id] || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setReasons((prev) => ({ ...prev, [entry.id]: val }));
                          if (val.trim().length >= 5) {
                            setReasonErrors((prev) => {
                              const next = { ...prev };
                              delete next[entry.id];
                              return next;
                            });
                          }
                        }}
                        className="ot-input text-xs flex-1 min-w-[200px]"
                      />
                      <SpringButton
                        type="button"
                        onClick={() => handleBlacklistReview(entry.id, entry.normalizedValue, true)}
                        className="rounded-full bg-blue-600 px-3.5 py-1.5 font-semibold text-white hover:bg-blue-500 cursor-pointer"
                      >
                        Keep (+90d)
                      </SpringButton>
                      <SpringButton
                        type="button"
                        onClick={() => handleBlacklistReview(entry.id, entry.normalizedValue, false)}
                        className="rounded-full border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.05] px-3.5 py-1.5 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.09] cursor-pointer"
                      >
                        Deactivate
                      </SpringButton>
                    </div>
                    {reasonErrors[entry.id] && (
                      <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                        {reasonErrors[entry.id]}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </SpringCard>
      )}

      {activeTab === 'logs' && (
        <SpringCard className="p-6 space-y-3">
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            Platform Audit Logs
          </h2>
          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-white/[0.06] text-xs">
            {auditLogs.map((l) => (
              <div key={l.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {l.action}
                  </span>{' '}
                  <span className="text-slate-500 dark:text-slate-400">
                    by {l.actorEmail} ({l.actorRole}) → {l.targetType}:{l.targetId}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                  {l.createdAt.slice(0, 19).replace('T', ' ')}
                </span>
              </div>
            ))}
          </div>
        </SpringCard>
      )}
    </PageTransition>
  );
}
