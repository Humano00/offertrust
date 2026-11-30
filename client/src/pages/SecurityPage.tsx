import { Link } from 'react-router-dom';
import {
  Bot,
  Database,
  FileCheck2,
  Fingerprint,
  KeyRound,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import type { VerificationVerdict } from '../../../shared/types';
import { VerdictBadge } from '../components/StatusBadge';
import {
  PageTransition,
  SpringCard,
  StaggerItem,
  StaggerList,
} from '../components/MotionPrimitives';

const VERDICTS: { verdict: VerificationVerdict; meaning: string }[] = [
  {
    verdict: 'VERIFIED',
    meaning: 'Exact SHA-256 hash matches an active offer version issued by a moderator-approved employer and active HR account.',
  },
  {
    verdict: 'NOT_ORIGINAL',
    meaning: 'An offer record exists for the supplied reference and domain, but the uploaded PDF bytes do not match the issuer’s hash.',
  },
  {
    verdict: 'REVISED',
    meaning: 'PDF matches an earlier superseded version; ask HR for the latest revision PDF.',
  },
  {
    verdict: 'REVOKED',
    meaning: 'The employer revoked this offer record; all linked salary shares are invalidated immediately.',
  },
  {
    verdict: 'EXPIRED',
    meaning: 'The offer acceptance deadline has passed.',
  },
  {
    verdict: 'ISSUER_SUSPENDED',
    meaning: 'The issuing company, HR account, or record integrity check is suspended or not approved.',
  },
  {
    verdict: 'UNVERIFIED',
    meaning: 'No matching issuer record exists yet. Does not prove fraud automatically; deterministic scam checks still run.',
  },
];

const CONTROLS = [
  {
    icon: Fingerprint,
    title: 'Exact SHA-256 Only',
    desc: 'Text extraction, fuzzy similarity, or reference numbers can never mark an offer VERIFIED. Original PDF bytes are hashed after magic-byte, 5 MB, and 10-page checks and are never saved permanently to disk or the database.',
  },
  {
    icon: Database,
    title: 'Zero Direct Database Access',
    desc: 'In Firebase mode, Cloud Firestore security rules deny direct client reads and writes so all access flows through the Express backend via Firebase Admin SDK. In local-demo mode, the server manages a local SQLite database with no direct browser access.',
  },
  {
    icon: KeyRound,
    title: 'Server-Verified RBAC & HMAC',
    desc: 'Roles and company bindings are resolved strictly server-side. Moderator consoles enforce server email allowlists, and companies/offers carry canonical HMAC integrity tags.',
  },
  {
    icon: Lock,
    title: '256-Bit Private Salary Shares',
    desc: 'Share URLs use 256-bit random tokens stored as SHA-256 hashes. Unselected fields and company identifiers are omitted by the server, served with no-store headers, and bound to a single offer version.',
  },
  {
    icon: Bot,
    title: 'Guarded Gemini Assistant Boundaries',
    desc: 'PDF text is PII-redacted and sandboxed inside untrusted delimiters with strict JSON schemas and timeouts. Gemini cannot approve accounts, blacklist domains, or override official verdicts.',
  },
  {
    icon: ShieldCheck,
    title: 'Data Export and Deletion Controls',
    desc: 'Candidates can export their profile, offers, shares, and fraud reports as JSON or delete their account at any time, immediately revoking active salary shares.',
  },
];

export function SecurityPage() {
  return (
    <PageTransition className="space-y-10">
      <section className="max-w-3xl space-y-3">
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          <ShieldCheck className="h-3.5 w-3.5" />
          Trust &amp; Security Architecture
        </div>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950 dark:text-white">
          Built around one rule: never trust an unverified PDF.
        </h1>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
          Visual PDF signatures, lookalike formatting, and QR codes can all be copied. OfferTrust anchors authenticity to exact file hashes published by moderator-vetted employers.
        </p>
      </section>

      <StaggerList className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {CONTROLS.map((ctrl) => {
          const Icon = ctrl.icon;
          return (
            <StaggerItem key={ctrl.title}>
              <SpringCard className="p-6 h-full space-y-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600/12 text-blue-600 dark:text-blue-400">
                  <Icon className="h-5 w-5" />
                </div>
                <h2 className="text-base font-bold text-slate-950 dark:text-white">{ctrl.title}</h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {ctrl.desc}
                </p>
              </SpringCard>
            </StaggerItem>
          );
        })}
      </StaggerList>

      <SpringCard className="p-6 sm:p-7 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-slate-950 dark:text-white">
              Official Verification Verdicts
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              OfferTrust separates cryptographic proof, lifecycle state, and cold-start risk signals.
            </p>
          </div>
          <Link
            to="/verify"
            className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            Test Verifier
          </Link>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          {VERDICTS.map((v) => (
            <div key={v.verdict} className="ot-subcard p-4 flex flex-col gap-2">
              <div>
                <VerdictBadge verdict={v.verdict} />
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {v.meaning}
              </p>
            </div>
          ))}
        </div>
      </SpringCard>
    </PageTransition>
  );
}
