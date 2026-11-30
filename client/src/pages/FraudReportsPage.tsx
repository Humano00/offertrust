import React, { useCallback, useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import type {
  FraudIndicatorType,
  FraudReport,
  PublicBlacklistEntry,
} from '../../../shared/types';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { Alert } from '../components/Alert';
import { GenericStatusBadge } from '../components/StatusBadge';
import {
  PageTransition,
  SegmentedTabs,
  SpringButton,
  SpringCard,
} from '../components/MotionPrimitives';

export function FraudReportsPage() {
  const { user } = useAuth();
  const [blacklist, setBlacklist] = useState<PublicBlacklistEntry[]>([]);
  const [myReports, setMyReports] = useState<FraudReport[]>([]);
  const [filterType, setFilterType] = useState<'ALL' | FraudIndicatorType>('ALL');

  const [indicatorType, setIndicatorType] = useState<FraudIndicatorType>('EMAIL');
  const [rawValue, setRawValue] = useState('');
  const [companyNameClaimed, setCompanyNameClaimed] = useState('');
  const [description, setDescription] = useState('');
  const [evidenceSummary, setEvidenceSummary] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadData = useCallback(async () => {
    try {
      const bl = await api.getBlacklist(filterType === 'ALL' ? undefined : filterType);
      setBlacklist(bl.entries);
      if (user) {
        const my = await api.getMyFraudReports();
        setMyReports(my.reports);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load blacklist');
    }
  }, [filterType, user]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      const res = await api.submitFraudReport({
        indicatorType,
        rawValue,
        companyNameClaimed: companyNameClaimed || undefined,
        description,
        evidenceSummary,
      });
      setSuccess(res.message);
      setRawValue('');
      setCompanyNameClaimed('');
      setDescription('');
      setEvidenceSummary('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit fraud report');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageTransition className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-950 dark:text-white">
          Fraud Reports &amp; Blacklist
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Only moderator-approved email, domain, and phone indicators appear publicly. Evidence stays private.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <SpringCard className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-rose-600 dark:text-rose-400" />
              <h2 className="text-base font-bold text-slate-950 dark:text-white">
                Approved Blacklist
              </h2>
            </div>

            <SegmentedTabs
              layoutId="blacklistFilterTab"
              value={filterType}
              onChange={setFilterType}
              tabs={[
                { id: 'ALL', label: 'All' },
                { id: 'EMAIL', label: 'Email' },
                { id: 'DOMAIN', label: 'Domain' },
                { id: 'PHONE', label: 'Phone' },
              ]}
            />
          </div>

          {blacklist.length === 0 ? (
            <p className="text-xs text-slate-400">No active blacklist indicators match this filter.</p>
          ) : (
            <div className="space-y-2.5">
              {blacklist.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-2xl border border-rose-200/80 dark:border-rose-500/25 bg-rose-50/40 dark:bg-rose-500/8 p-4 text-xs space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-bold text-rose-800 dark:text-rose-300">
                      [{entry.indicatorType}] {entry.normalizedValue}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                      Review {entry.nextReviewAt.slice(0, 10)}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">{entry.reason}</p>
                </div>
              ))}
            </div>
          )}
        </SpringCard>

        <SpringCard className="p-6 space-y-4">
          <h2 className="text-base font-bold text-slate-950 dark:text-white">
            Report Suspicious Indicator
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Reports enter moderator review and are never blacklisted automatically.
          </p>

          {error && <Alert variant="error">{error}</Alert>}
          {success && <Alert variant="success">{success}</Alert>}

          {!user ? (
            <div className="ot-subcard p-4 text-xs text-slate-500 dark:text-slate-400">
              Sign in from the sidebar to submit a fraud indicator report.
            </div>
          ) : (
            <form onSubmit={handleSubmitReport} className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label htmlFor="fraud-indicator-type" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Type
                  </label>
                  <select
                    id="fraud-indicator-type"
                    value={indicatorType}
                    onChange={(e) => setIndicatorType(e.target.value as FraudIndicatorType)}
                    className="ot-input"
                  >
                    <option value="EMAIL">Email</option>
                    <option value="DOMAIN">Domain</option>
                    <option value="PHONE">Phone</option>
                  </select>
                </div>
                <div className="col-span-2">
                  <label htmlFor="fraud-raw-value" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Indicator Value
                  </label>
                  <input
                    id="fraud-raw-value"
                    required
                    placeholder={
                      indicatorType === 'EMAIL'
                        ? 'scam@domain.com'
                        : indicatorType === 'DOMAIN'
                          ? 'suspicious-site.com'
                          : '+1-555-0199'
                    }
                    value={rawValue}
                    onChange={(e) => setRawValue(e.target.value)}
                    className="ot-input"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="fraud-company-claimed" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Company Name Claimed (Optional)
                </label>
                <input
                  id="fraud-company-claimed"
                  placeholder="Company Name Claimed (optional)"
                  value={companyNameClaimed}
                  onChange={(e) => setCompanyNameClaimed(e.target.value)}
                  className="ot-input"
                />
              </div>

              <div>
                <label htmlFor="fraud-description" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Incident Description
                </label>
                <textarea
                  id="fraud-description"
                  required
                  minLength={10}
                  rows={3}
                  placeholder="Describe what happened (e.g., demanded registration fee)..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="ot-input"
                />
              </div>

              <div>
                <label htmlFor="fraud-evidence-summary" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Private Evidence Summary (Moderators Only)
                </label>
                <textarea
                  id="fraud-evidence-summary"
                  required
                  minLength={5}
                  rows={2}
                  placeholder="Private evidence summary (moderators only)..."
                  value={evidenceSummary}
                  onChange={(e) => setEvidenceSummary(e.target.value)}
                  className="ot-input"
                />
              </div>

              <SpringButton
                type="submit"
                disabled={submitting}
                className="rounded-full bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Submitting...' : 'Submit for Review'}
              </SpringButton>
            </form>
          )}

          {myReports.length > 0 && (
            <div className="border-t border-slate-200/80 dark:border-white/[0.08] pt-4 space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Your Reports
              </h3>
              {myReports.map((r) => (
                <div key={r.id} className="flex items-center justify-between text-xs py-1">
                  <span className="text-slate-700 dark:text-slate-200">
                    <strong className="font-mono">{r.indicatorType}</strong>: {r.normalizedValue}
                  </span>
                  <GenericStatusBadge status={r.status} />
                </div>
              ))}
            </div>
          )}
        </SpringCard>
      </div>
    </PageTransition>
  );
}
