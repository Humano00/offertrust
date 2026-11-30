import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, FileCheck2, Fingerprint } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { computeClientPdfPreview } from '../lib/hashPreview';
import { Alert } from '../components/Alert';
import { SignInGate } from '../components/SignInGate';
import { PageTransition, SkeletonBlock, SpringButton, SpringCard } from '../components/MotionPrimitives';

export function OfferIssuancePage() {
  const { user, company, loading: authLoading } = useAuth();
  const navigate = useNavigate();

  const [offerReference, setOfferReference] = useState('');
  const [candidateName, setCandidateName] = useState('');
  const [candidateEmail, setCandidateEmail] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [baseSalary, setBaseSalary] = useState('');
  const [bonus, setBonus] = useState('0');
  const [ctc, setCtc] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [joiningDate, setJoiningDate] = useState('2027-01-15');
  const [issuanceDate, setIssuanceDate] = useState(new Date().toISOString().slice(0, 10));
  const [expiryDate, setExpiryDate] = useState('2027-02-28');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfShaPreview, setPdfShaPreview] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (authLoading) {
    return <SkeletonBlock className="h-72 max-w-2xl mx-auto" />;
  }

  if (!user || (user.role !== 'HR' && user.role !== 'COMPANY_ADMIN')) {
    return (
      <SignInGate
        title="HR Authorization Required"
        description="Only active HR accounts from a moderator-approved company can issue offers."
        accent="emerald"
        demoEmail="hr@northstar-demo.example"
        demoLabel="Sign In as Demo HR"
        showAction={!user}
      />
    );
  }

  const handleFileChange = async (file: File | null) => {
    setPdfFile(file);
    setPdfShaPreview('');
    setError('');
    if (!file) return;
    try {
      const preview = await computeClientPdfPreview(file);
      setPdfShaPreview(preview.sha256);
      if (preview.exceedsMaxSize) {
        setError('PDF exceeds the 5 MB limit.');
      } else if (!preview.hasPdfHeader) {
        setError('Selected file does not have a valid %PDF- header.');
      }
    } catch {
      // ignore if Web Crypto unavailable
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pdfFile) {
      setError('Final offer letter PDF is required.');
      return;
    }
    if (expiryDate < issuanceDate) {
      setError('Expiry date cannot be earlier than issuance date.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('offerReference', offerReference);
      fd.append('candidateName', candidateName);
      fd.append('candidateEmail', candidateEmail);
      fd.append('roleTitle', roleTitle);
      fd.append('baseSalary', baseSalary);
      fd.append('bonus', bonus);
      fd.append('ctc', ctc);
      fd.append('currency', currency);
      fd.append('joiningDate', joiningDate);
      fd.append('issuanceDate', issuanceDate);
      fd.append('expiryDate', expiryDate);
      fd.append('pdf', pdfFile);

      await api.issueOffer(fd);
      navigate('/hr');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Offer issuance failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageTransition className="max-w-2xl mx-auto space-y-5">
      <Link
        to="/hr"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to HR Portal
      </Link>

      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-950 dark:text-white">
          Issue Offer Record
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Issuing for <strong className="text-slate-700 dark:text-slate-200">{company?.name}</strong>. OfferTrust stores the SHA-256 hash and discards the PDF file.
        </p>
      </div>

      <SpringCard className="p-6 sm:p-7">
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && <Alert variant="error">{error}</Alert>}

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label htmlFor="issue-offer-reference" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Offer Reference
              </label>
              <input
                id="issue-offer-reference"
                required
                placeholder="NS-2026-9001"
                value={offerReference}
                onChange={(e) => setOfferReference(e.target.value)}
                className="ot-input font-mono"
              />
            </div>
            <div>
              <label htmlFor="issue-role-title" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Role / Designation
              </label>
              <input
                id="issue-role-title"
                required
                placeholder="Staff Product Engineer"
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                className="ot-input"
              />
            </div>
            <div>
              <label htmlFor="issue-candidate-name" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Candidate Name
              </label>
              <input
                id="issue-candidate-name"
                required
                placeholder="Aarav Mehta"
                value={candidateName}
                onChange={(e) => setCandidateName(e.target.value)}
                className="ot-input"
              />
            </div>
            <div>
              <label htmlFor="issue-candidate-email" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Candidate Email
              </label>
              <input
                id="issue-candidate-email"
                required
                type="email"
                placeholder="candidate@offertrust.demo"
                value={candidateEmail}
                onChange={(e) => setCandidateEmail(e.target.value)}
                className="ot-input"
              />
            </div>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-4">
            <div>
              <label htmlFor="issue-currency" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Currency
              </label>
              <input
                id="issue-currency"
                required
                maxLength={6}
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                className="ot-input font-mono"
              />
            </div>
            <div>
              <label htmlFor="issue-base-salary" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Base Salary
              </label>
              <input
                id="issue-base-salary"
                required
                type="number"
                min={0}
                value={baseSalary}
                onChange={(e) => setBaseSalary(e.target.value)}
                className="ot-input tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="issue-bonus" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Bonus
              </label>
              <input
                id="issue-bonus"
                required
                type="number"
                min={0}
                value={bonus}
                onChange={(e) => setBonus(e.target.value)}
                className="ot-input tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="issue-total-ctc" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Total CTC
              </label>
              <input
                id="issue-total-ctc"
                required
                type="number"
                min={1}
                value={ctc}
                onChange={(e) => setCtc(e.target.value)}
                className="ot-input tabular-nums"
              />
            </div>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-3">
            <div>
              <label htmlFor="issue-issuance-date" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Issuance Date
              </label>
              <input
                id="issue-issuance-date"
                required
                type="date"
                value={issuanceDate}
                onChange={(e) => setIssuanceDate(e.target.value)}
                className="ot-input"
              />
            </div>
            <div>
              <label htmlFor="issue-joining-date" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Joining Date
              </label>
              <input
                id="issue-joining-date"
                required
                type="date"
                value={joiningDate}
                onChange={(e) => setJoiningDate(e.target.value)}
                className="ot-input"
              />
            </div>
            <div>
              <label htmlFor="issue-expiry-date" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Expiry Date
              </label>
              <input
                id="issue-expiry-date"
                required
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="ot-input"
              />
            </div>
          </div>

          <div>
            <label htmlFor="issue-offer-pdf" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Final Offer PDF (Max 5 MB · Max 10 Pages)
            </label>
            <input
              id="issue-offer-pdf"
              type="file"
              required
              accept="application/pdf,.pdf"
              onChange={(e) => void handleFileChange(e.target.files?.[0] || null)}
              className="ot-input text-xs"
            />
            {pdfShaPreview && (
              <div className="mt-2 rounded-xl bg-slate-950 dark:bg-black/70 border border-white/10 px-3.5 py-2 text-[11px] font-mono text-sky-300 flex items-center gap-2 break-all">
                <Fingerprint className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                {pdfShaPreview}
              </div>
            )}
          </div>

          <SpringButton
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-full bg-blue-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
          >
            <FileCheck2 className="h-4 w-4" />
            {submitting ? 'Registering Hash...' : 'Register Offer Hash'}
          </SpringButton>
        </form>
      </SpringCard>
    </PageTransition>
  );
}
