import React, { useCallback, useEffect, useState } from 'react';
import { Building2, Lock, ShieldCheck, UserPlus } from 'lucide-react';
import type { AuditLogEntry, Company, HrMember } from '../../../shared/types';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { DemoBadge, GenericStatusBadge } from '../components/StatusBadge';
import { PageTransition, SkeletonBlock, SpringButton, SpringCard } from '../components/MotionPrimitives';

export function CompanyAdminDashboard() {
  const { user, mode, loading: authLoading, demoSignIn, openAuthModal, refreshAuth } = useAuth();
  const [company, setCompany] = useState<Company | null>(null);
  const [hrMembers, setHrMembers] = useState<HrMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [companyReports, setCompanyReports] = useState<
    {
      id: string;
      indicatorType: string;
      normalizedValue: string;
      status: string;
      description: string;
      companyAppealNote?: string;
    }[]
  >([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [regName, setRegName] = useState('');
  const [regDomain, setRegDomain] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regWebsite, setRegWebsite] = useState('');
  const [hrEmail, setHrEmail] = useState('');
  const [hrName, setHrName] = useState('');
  const [appealNote, setAppealNote] = useState<Record<string, string>>({});

  const loadData = useCallback(async () => {
    if (!user) return;
    try {
      const res = await api.getMyCompany();
      setCompany(res.company);
      setHrMembers(res.hrMembers);
      setAuditLogs(res.auditLogs);
      if (res.company && user.role === 'COMPANY_ADMIN') {
        const rep = await api.getCompanyFraudReports();
        setCompanyReports(rep.reports);
      }
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load company portal');
    }
  }, [user]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRegisterCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const res = await api.registerCompany({
        name: regName,
        domain: regDomain,
        registrationEmail: regEmail,
        website: regWebsite,
      });
      setSuccess(res.message);
      await refreshAuth();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    }
  };

  const handleInviteHr = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      await api.inviteHr({ email: hrEmail, displayName: hrName });
      setHrEmail('');
      setHrName('');
      setSuccess('HR account authorized.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to authorize HR');
    }
  };

  const handleToggleHr = async (uid: string, nextStatus: 'ACTIVE' | 'SUSPENDED') => {
    setError('');
    try {
      await api.updateHrStatus(uid, nextStatus);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update HR status');
    }
  };

  const handleAppeal = async (reportId: string) => {
    const note = appealNote[reportId] || '';
    setError('');
    try {
      await api.appealFraudReport(reportId, note);
      setSuccess('Appeal submitted for moderator review.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit appeal');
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

  if (!user) {
    return (
      <PageTransition>
        <SpringCard className="max-w-md mx-auto p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-500/12 text-violet-600 dark:text-violet-400">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-950 dark:text-white">
            Company Admin Portal
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Register your company domain for moderator approval, authorize HR issuers, and inspect audit logs.
          </p>
          {mode === 'local-demo' ? (
            <SpringButton
              onClick={() => demoSignIn('admin@northstar-demo.example')}
              className="rounded-full bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 cursor-pointer"
            >
              Sign In as Demo Admin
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

  return (
    <PageTransition className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-950 dark:text-white">
          Company Admin
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          {user.email} · {user.role}
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-4 text-xs font-medium text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 p-4 text-xs font-medium text-emerald-800 dark:text-emerald-300">
          {success}
        </div>
      )}

      {!company ? (
        <SpringCard className="max-w-2xl p-6 sm:p-7">
          <form onSubmit={handleRegisterCompany} className="space-y-4">
            <div className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                Request Company Verification
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Public email providers are rejected. A moderator must approve your company before HR can issue offers.
            </p>

            <div className="grid gap-3.5 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Legal Name
                </label>
                <input
                  required
                  placeholder="Acme Fintech Inc"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  className="ot-input"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Corporate Domain
                </label>
                <input
                  required
                  placeholder="acme-fintech.com"
                  value={regDomain}
                  onChange={(e) => setRegDomain(e.target.value)}
                  className="ot-input"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Corporate Email
                </label>
                <input
                  required
                  type="email"
                  placeholder={user.email}
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  className="ot-input"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Website URL
                </label>
                <input
                  required
                  type="url"
                  placeholder="https://acme-fintech.com"
                  value={regWebsite}
                  onChange={(e) => setRegWebsite(e.target.value)}
                  className="ot-input"
                />
              </div>
            </div>

            <SpringButton
              type="submit"
              className="rounded-full bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 cursor-pointer"
            >
              Submit Registration
            </SpringButton>
          </form>
        </SpringCard>
      ) : (
        <>
          <SpringCard className="p-6 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                  {company.name}
                </h2>
                {company.isDemo && <DemoBadge />}
              </div>
              <GenericStatusBadge status={company.status} />
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              <strong className="text-slate-700 dark:text-slate-200">{company.domain}</strong> ·{' '}
              {company.website} · Admin: {company.adminEmail}
            </div>
            {company.moderationReason && (
              <div className="text-xs text-slate-400 dark:text-slate-500">
                Moderator note: {company.moderationReason}
              </div>
            )}
          </SpringCard>

          {user.role === 'COMPANY_ADMIN' && (
            <div className="grid gap-6 lg:grid-cols-2">
              <SpringCard className="p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <UserPlus className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <h2 className="text-base font-bold text-slate-950 dark:text-white">
                    Authorized HR Issuers
                  </h2>
                </div>

                {company.status === 'APPROVED' ? (
                  <form onSubmit={handleInviteHr} className="flex flex-wrap gap-2">
                    <input
                      type="email"
                      required
                      placeholder={`hr-name@${company.domain}`}
                      value={hrEmail}
                      onChange={(e) => setHrEmail(e.target.value)}
                      className="ot-input flex-1 min-w-[160px] text-xs"
                    />
                    <input
                      type="text"
                      required
                      placeholder="HR Name"
                      value={hrName}
                      onChange={(e) => setHrName(e.target.value)}
                      className="ot-input flex-1 min-w-[120px] text-xs"
                    />
                    <SpringButton
                      type="submit"
                      className="rounded-full bg-blue-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                    >
                      Authorize
                    </SpringButton>
                  </form>
                ) : (
                  <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-xl p-3">
                    HR invitations remain locked until a moderator approves your company.
                  </p>
                )}

                <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {hrMembers.map((hr) => (
                    <div key={hr.uid} className="py-3 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {hr.displayName}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">{hr.email}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <GenericStatusBadge status={hr.status} />
                        {hr.status === 'ACTIVE' ? (
                          <SpringButton
                            onClick={() => handleToggleHr(hr.uid, 'SUSPENDED')}
                            className="rounded-full border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-2.5 py-1 font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-500/20 cursor-pointer"
                          >
                            Suspend
                          </SpringButton>
                        ) : (
                          <SpringButton
                            onClick={() => handleToggleHr(hr.uid, 'ACTIVE')}
                            className="rounded-full border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 cursor-pointer"
                          >
                            Reactivate
                          </SpringButton>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </SpringCard>

              <SpringCard className="p-6 space-y-4">
                <h2 className="text-base font-bold text-slate-950 dark:text-white">
                  Issuance &amp; HR Audit Logs
                </h2>
                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-white/[0.06] text-xs">
                  {auditLogs.map((log) => (
                    <div key={log.id} className="py-2.5 space-y-0.5">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                          {log.action}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                          {log.createdAt.slice(0, 19).replace('T', ' ')}
                        </span>
                      </div>
                      <div className="text-slate-500 dark:text-slate-400">
                        {log.actorEmail} ({log.actorRole})
                      </div>
                    </div>
                  ))}
                </div>
              </SpringCard>
            </div>
          )}

          {companyReports.length > 0 && (
            <SpringCard className="p-6 space-y-4">
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                Reports Involving Your Verified Domain
              </h2>
              <div className="space-y-3">
                {companyReports.map((r) => (
                  <div key={r.id} className="ot-subcard p-4 text-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <strong className="text-slate-900 dark:text-white">
                        {r.indicatorType}: {r.normalizedValue}
                      </strong>
                      <GenericStatusBadge status={r.status} />
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{r.description}</p>
                    {r.companyAppealNote ? (
                      <p className="text-blue-800 dark:text-blue-300 bg-blue-50 dark:bg-blue-500/10 p-2.5 rounded-lg">
                        Appeal submitted: {r.companyAppealNote}
                      </p>
                    ) : (
                      <div className="flex gap-2">
                        <input
                          placeholder="Submit company appeal note (min 10 chars)..."
                          value={appealNote[r.id] || ''}
                          onChange={(e) =>
                            setAppealNote((prev) => ({ ...prev, [r.id]: e.target.value }))
                          }
                          className="ot-input text-xs flex-1"
                        />
                        <SpringButton
                          onClick={() => handleAppeal(r.id)}
                          className="rounded-full bg-blue-600 px-4 py-1.5 font-semibold text-white cursor-pointer"
                        >
                          Appeal
                        </SpringButton>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </SpringCard>
          )}
        </>
      )}
    </PageTransition>
  );
}
