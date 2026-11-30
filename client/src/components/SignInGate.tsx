import { Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { PageTransition, SpringButton, SpringCard } from './MotionPrimitives';

type GateAccent = 'blue' | 'emerald' | 'violet' | 'amber' | 'slate';

const ACCENT_STYLES: Record<GateAccent, string> = {
  blue: 'bg-blue-600/12 text-blue-600 dark:text-blue-400',
  emerald: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400',
  violet: 'bg-violet-500/12 text-violet-600 dark:text-violet-400',
  amber: 'bg-amber-500/12 text-amber-600 dark:text-amber-400',
  slate: 'bg-slate-500/12 text-slate-500 dark:text-slate-400',
};

interface SignInGateProps {
  title: string;
  description: string;
  accent?: GateAccent;
  demoEmail?: string;
  demoLabel?: string;
  showAction?: boolean;
}

export function SignInGate({
  title,
  description,
  accent = 'blue',
  demoEmail,
  demoLabel,
  showAction = true,
}: SignInGateProps) {
  const { mode, demoSignIn, openAuthModal } = useAuth();

  return (
    <PageTransition>
      <SpringCard className="max-w-md mx-auto p-8 text-center space-y-4">
        <div
          className={`mx-auto flex h-12 w-12 items-center justify-center rounded-2xl ${ACCENT_STYLES[accent]}`}
        >
          <Lock className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="text-xl font-bold text-slate-950 dark:text-white">{title}</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">{description}</p>
        {showAction && (
          <div className="flex flex-wrap justify-center gap-2">
            {mode === 'local-demo' && demoEmail && demoLabel ? (
              <SpringButton
                onClick={() => void demoSignIn(demoEmail)}
                className="rounded-full bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 cursor-pointer"
              >
                {demoLabel}
              </SpringButton>
            ) : (
              <SpringButton
                onClick={openAuthModal}
                className="rounded-full bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 cursor-pointer"
              >
                Sign In
              </SpringButton>
            )}
          </div>
        )}
      </SpringCard>
    </PageTransition>
  );
}
