import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';

export type AlertVariant = 'error' | 'success' | 'info' | 'warning';

const VARIANT_STYLES: Record<AlertVariant, string> = {
  error:
    'border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300',
  success:
    'border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300',
  info:
    'border-blue-200 dark:border-blue-500/30 bg-blue-50 dark:bg-blue-500/10 text-blue-800 dark:text-blue-200',
  warning:
    'border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 text-amber-900 dark:text-amber-200',
};

export function Alert({
  variant = 'error',
  children,
  className = '',
  id,
}: {
  variant?: AlertVariant;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  const role = variant === 'error' || variant === 'warning' ? 'alert' : 'status';
  const Icon = variant === 'success' ? CheckCircle2 : variant === 'info' ? Info : AlertCircle;
  return (
    <div
      id={id}
      role={role}
      className={`rounded-xl border p-3.5 text-xs font-medium flex items-start gap-2.5 ${VARIANT_STYLES[variant]} ${className}`}
    >
      <Icon className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
