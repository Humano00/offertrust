import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { FileUp, Fingerprint, Info, ShieldCheck, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { computeClientPdfPreview } from '../lib/hashPreview';
import { Alert } from '../components/Alert';
import {
  PageTransition,
  SPRING_BOUNCY,
  SPRING_SNAPPY,
  SpringButton,
  SpringCard,
} from '../components/MotionPrimitives';

export function VerifyOfferPage() {
  const { mode, aiConfigured } = useAuth();
  const navigate = useNavigate();

  const [file, setFile] = useState<File | null>(null);
  const [clientPreview, setClientPreview] = useState<{
    sha256: string;
    hasPdfHeader: boolean;
    exceedsMaxSize: boolean;
  } | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [offerReference, setOfferReference] = useState('');
  const [companyDomain, setCompanyDomain] = useState('');
  const [senderEmail, setSenderEmail] = useState('');
  const [includeAi, setIncludeAi] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [loadingSample, setLoadingSample] = useState<string | null>(null);
  const [error, setError] = useState('');

  const handleSelectFile = async (selected: File | null) => {
    setFile(selected);
    setClientPreview(null);
    setError('');
    if (!selected) return;
    try {
      const preview = await computeClientPdfPreview(selected);
      setClientPreview(preview);
      if (preview.exceedsMaxSize) {
        setError('Selected file exceeds the 5 MB PDF limit.');
      } else if (!preview.hasPdfHeader) {
        setError('Warning: This file does not begin with a valid %PDF- binary signature.');
      }
    } catch {
      // ignore if Web Crypto unavailable
    }
  };

  const handleLoadSample = async (kind: 'original' | 'modified' | 'revoked' | 'scam') => {
    setError('');
    setLoadingSample(kind);
    try {
      const sampleFile = await api.fetchDemoSamplePdf(kind);
      await handleSelectFile(sampleFile);
      if (kind === 'original' || kind === 'modified') {
        setOfferReference('NS-2026-8841');
        setCompanyDomain('northstar-demo.example');
        setSenderEmail('hr@northstar-demo.example');
      } else if (kind === 'revoked') {
        setOfferReference('NS-2026-8802');
        setCompanyDomain('northstar-demo.example');
        setSenderEmail('hr@northstar-demo.example');
      } else {
        setOfferReference('');
        setCompanyDomain('');
        setSenderEmail('hr.fasttrack.desk@gmail.com');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load demo PDF');
    } finally {
      setLoadingSample(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError('Please select or drop a PDF offer letter.');
      return;
    }
    if (offerReference.trim() && !companyDomain.trim()) {
      setError('Enter the employer’s Corporate Domain when supplying an Offer Reference.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('pdf', file);
      if (offerReference.trim()) fd.append('offerReference', offerReference.trim());
      if (companyDomain.trim()) fd.append('companyDomain', companyDomain.trim());
      if (senderEmail.trim()) fd.append('senderEmail', senderEmail.trim());
      fd.append('includeAi', includeAi ? 'true' : 'false');

      const result = await api.verifyOfferPdf(fd);
      navigate('/verify/result', { state: { result, filename: file.name } });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageTransition className="max-w-2xl mx-auto space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-950 dark:text-white">
          Verify Offer PDF
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          OfferTrust matches your file&apos;s exact SHA-256 hash against the issuer&apos;s record. PDFs are never stored permanently.
        </p>
      </div>

      {mode === 'local-demo' && (
        <div className="rounded-2xl border border-amber-300/60 dark:border-amber-500/25 bg-amber-50/70 dark:bg-amber-500/10 p-4 space-y-2.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-900 dark:text-amber-300">
            DEMO ONLY — Load Sample Offer PDFs
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              {
                kind: 'original' as const,
                label: '1. Original (VERIFIED)',
                cls: 'border-emerald-300 dark:border-emerald-500/35 text-emerald-800 dark:text-emerald-300',
              },
              {
                kind: 'modified' as const,
                label: '2. Modified (NOT_ORIGINAL)',
                cls: 'border-amber-300 dark:border-amber-500/35 text-amber-800 dark:text-amber-300',
              },
              {
                kind: 'revoked' as const,
                label: '3. Revoked (REVOKED)',
                cls: 'border-rose-300 dark:border-rose-500/35 text-rose-800 dark:text-rose-300',
              },
              {
                kind: 'scam' as const,
                label: '4. Scam Sample (UNVERIFIED)',
                cls: 'border-slate-300 dark:border-white/15 text-slate-800 dark:text-slate-200',
              },
            ].map((item) => (
              <motion.button
                key={item.kind}
                type="button"
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.96 }}
                transition={SPRING_SNAPPY}
                disabled={Boolean(loadingSample)}
                onClick={() => handleLoadSample(item.kind)}
                className={`rounded-full border bg-white dark:bg-[#0D111A] px-3 py-1.5 text-xs font-semibold cursor-pointer ${item.cls}`}
              >
                {loadingSample === item.kind ? 'Loading...' : item.label}
              </motion.button>
            ))}
          </div>
        </div>
      )}

      <SpringCard className="p-6 sm:p-7">
        <form onSubmit={handleSubmit} className="space-y-5">
          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={SPRING_SNAPPY}
              >
                <Alert variant="error">{error}</Alert>
              </motion.div>
            )}
          </AnimatePresence>

          <div>
            <label
              htmlFor="offer-pdf-upload"
              className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-2"
            >
              Offer PDF (Max 5 MB · Max 10 Pages)
            </label>
            <motion.label
              htmlFor="offer-pdf-upload"
              animate={{
                scale: dragActive ? 1.015 : 1,
              }}
              transition={SPRING_BOUNCY}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const dropped = e.dataTransfer.files?.[0] || null;
                void handleSelectFile(dropped);
              }}
              className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition-colors cursor-pointer focus-within:ring-2 focus-within:ring-blue-600 focus-within:ring-offset-2 focus-within:border-blue-500 ${
                dragActive
                  ? 'border-blue-500 bg-blue-500/10'
                  : file
                    ? 'border-emerald-500/50 bg-emerald-500/5'
                    : 'border-slate-300 dark:border-white/[0.14] bg-slate-50/70 dark:bg-white/[0.02] hover:border-blue-500/50'
              }`}
            >
              <div
                className={`mb-3 flex h-11 w-11 items-center justify-center rounded-2xl ${
                  file
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-blue-600/12 text-blue-600 dark:text-blue-400'
                }`}
              >
                <FileUp className="h-5 w-5" aria-hidden="true" />
              </div>
              <span className="text-sm font-bold text-slate-900 dark:text-white">
                {file ? file.name : 'Drop offer PDF here or click to browse'}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {file
                  ? `${(file.size / 1024).toFixed(1)} KB — Local SHA-256 computed`
                  : 'Binary signature & page limits checked server-side'}
              </span>
              <input
                id="offer-pdf-upload"
                type="file"
                accept="application/pdf,.pdf"
                className="sr-only"
                onChange={(e) => void handleSelectFile(e.target.files?.[0] || null)}
              />
            </motion.label>

            <AnimatePresence>
              {clientPreview && (
                <motion.div
                  initial={{ opacity: 0, y: 6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={SPRING_BOUNCY}
                  className="mt-2.5 rounded-xl bg-slate-950 dark:bg-black/70 border border-white/10 px-3.5 py-2.5 text-[11px] flex items-center gap-2"
                >
                  <Fingerprint className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                  <span className="font-mono break-all text-sky-300">{clientPreview.sha256}</span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="verify-offer-reference"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1"
              >
                Offer Reference (Optional Lookup)
              </label>
              <input
                id="verify-offer-reference"
                type="text"
                placeholder="e.g., NS-2026-8841"
                value={offerReference}
                onChange={(e) => setOfferReference(e.target.value)}
                className="ot-input font-mono"
              />
            </div>
            <div>
              <label
                htmlFor="verify-company-domain"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1"
              >
                Company Domain (Optional Scope)
              </label>
              <input
                id="verify-company-domain"
                type="text"
                placeholder="e.g., northstar-demo.example"
                value={companyDomain}
                onChange={(e) => setCompanyDomain(e.target.value)}
                className="ot-input"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="verify-sender-email"
              className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1"
            >
              Sender Email (Optional Scam &amp; Blacklist Check)
            </label>
            <input
              id="verify-sender-email"
              type="email"
              placeholder="recruiter@company.com"
              value={senderEmail}
              onChange={(e) => setSenderEmail(e.target.value)}
              className="ot-input"
            />
          </div>

          <label
            htmlFor="verify-include-ai"
            className="ot-subcard flex items-start justify-between gap-4 p-3.5 cursor-pointer"
          >
            <div className="flex items-start gap-2.5">
              <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  Gemini Risk Assistant {!aiConfigured && '(Backend key unset)'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  PII redacted. Informational explanation only — never decides verification status.
                </div>
              </div>
            </div>
            <input
              id="verify-include-ai"
              type="checkbox"
              checked={includeAi}
              onChange={(e) => setIncludeAi(e.target.checked)}
              className="h-4 w-4 mt-0.5 accent-blue-600"
            />
          </label>

          <div className="flex items-start gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <Info className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
            <span>
              Reference numbers only locate existing records for comparison; exact SHA-256 match is the only route to VERIFIED.
            </span>
          </div>

          <SpringButton
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 text-sm font-semibold text-white shadow-md shadow-blue-600/25 hover:bg-blue-500 disabled:opacity-60 cursor-pointer"
          >
            <ShieldCheck className="h-4 w-4" />
            {submitting ? 'Verifying SHA-256 & Risk Signals...' : 'Verify Offer Authenticity'}
          </SpringButton>
        </form>
      </SpringCard>
    </PageTransition>
  );
}
