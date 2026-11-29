import { motion } from 'motion/react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  FileWarning,
  HelpCircle,
  History,
  ShieldAlert,
} from 'lucide-react';
import type {
  CompanyStatus,
  FraudReportStatus,
  HrStatus,
  OfferLifecycleStatus,
  VerificationVerdict,
} from '../../../shared/types';
import { SPRING_BOUNCY } from './MotionPrimitives';

export function VerdictBadge({ verdict }: { verdict: VerificationVerdict }) {
  const styles: Record<
    VerificationVerdict,
    {
      bg: string;
      text: string;
      border: string;
      dot: string;
      label: string;
      icon: typeof CheckCircle2;
    }
  > = {
    VERIFIED: {
      bg: 'bg-emerald-500/12 dark:bg-emerald-500/15',
      text: 'text-emerald-700 dark:text-emerald-300',
      border: 'border-emerald-500/30 dark:border-emerald-500/35',
      dot: 'bg-emerald-500 dark:bg-emerald-400',
      label: 'VERIFIED',
      icon: CheckCircle2,
    },
    NOT_ORIGINAL: {
      bg: 'bg-amber-500/12 dark:bg-amber-500/15',
      text: 'text-amber-800 dark:text-amber-300',
      border: 'border-amber-500/35',
      dot: 'bg-amber-500 dark:bg-amber-400',
      label: 'NOT ORIGINAL',
      icon: FileWarning,
    },
    REVOKED: {
      bg: 'bg-rose-500/12 dark:bg-rose-500/15',
      text: 'text-rose-700 dark:text-rose-300',
      border: 'border-rose-500/30',
      dot: 'bg-rose-500 dark:bg-rose-400',
      label: 'REVOKED',
      icon: Ban,
    },
    REVISED: {
      bg: 'bg-cyan-500/12 dark:bg-cyan-500/15',
      text: 'text-cyan-800 dark:text-cyan-300',
      border: 'border-cyan-500/30',
      dot: 'bg-cyan-500 dark:bg-cyan-400',
      label: 'REVISED / SUPERSEDED',
      icon: History,
    },
    EXPIRED: {
      bg: 'bg-slate-200/70 dark:bg-white/[0.08]',
      text: 'text-slate-700 dark:text-slate-300',
      border: 'border-slate-300 dark:border-white/15',
      dot: 'bg-slate-500 dark:bg-slate-400',
      label: 'EXPIRED',
      icon: Clock,
    },
    ISSUER_SUSPENDED: {
      bg: 'bg-rose-500/12 dark:bg-rose-500/15',
      text: 'text-rose-700 dark:text-rose-300',
      border: 'border-rose-500/30',
      dot: 'bg-rose-500 dark:bg-rose-400',
      label: 'ISSUER SUSPENDED',
      icon: ShieldAlert,
    },
    UNVERIFIED: {
      bg: 'bg-slate-100 dark:bg-white/[0.06]',
      text: 'text-slate-700 dark:text-slate-300',
      border: 'border-slate-300/80 dark:border-white/15',
      dot: 'bg-slate-400',
      label: 'UNVERIFIED',
      icon: HelpCircle,
    },
  };

  const s = styles[verdict];
  const Icon = s.icon;
  return (
    <motion.span
      initial={{ scale: 0.88, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={SPRING_BOUNCY}
      className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-xs font-bold tracking-wide ${s.bg} ${s.text} ${s.border}`}
    >
      <span className={`h-2 w-2 rounded-full ${s.dot}`} />
      <Icon className="h-3.5 w-3.5" />
      {s.label}
    </motion.span>
  );
}

export function GenericStatusBadge({
  status,
}: {
  status: OfferLifecycleStatus | CompanyStatus | HrStatus | FraudReportStatus | string;
}) {
  const map: Record<string, string> = {
    ACTIVE:
      'bg-emerald-500/12 text-emerald-700 border-emerald-500/25 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
    APPROVED:
      'bg-emerald-500/12 text-emerald-700 border-emerald-500/25 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
    PENDING:
      'bg-amber-500/12 text-amber-800 border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
    APPEALED:
      'bg-amber-500/12 text-amber-800 border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
    INVITED:
      'bg-blue-500/12 text-blue-700 border-blue-500/25 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30',
    REVISED:
      'bg-cyan-500/12 text-cyan-800 border-cyan-500/25 dark:bg-cyan-500/15 dark:text-cyan-300 dark:border-cyan-500/30',
    EXPIRED:
      'bg-slate-100 text-slate-600 border-slate-200 dark:bg-white/[0.06] dark:text-slate-300 dark:border-white/15',
    REVOKED:
      'bg-rose-500/12 text-rose-700 border-rose-500/25 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
    REJECTED:
      'bg-rose-500/12 text-rose-700 border-rose-500/25 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
    SUSPENDED:
      'bg-rose-500/12 text-rose-700 border-rose-500/25 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
  };
  const cls =
    map[status] ||
    'bg-slate-100 text-slate-700 border-slate-200 dark:bg-white/[0.06] dark:text-slate-300 dark:border-white/15';
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ${cls}`}
    >
      {status}
    </span>
  );
}

export function DemoBadge({ label = 'DEMO' }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/50 bg-amber-400/15 dark:bg-amber-400/12 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
      <AlertTriangle className="h-2.5 w-2.5 text-amber-600 dark:text-amber-400" />
      {label}
    </span>
  );
}
