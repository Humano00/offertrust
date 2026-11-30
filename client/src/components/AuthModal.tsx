import { useState } from 'react';
import { motion } from 'motion/react';
import { X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Alert } from './Alert';
import { SPRING_SNAPPY, SpringButton, SpringModal } from './MotionPrimitives';

const DEMO_PERSONAS = [
  {
    email: 'candidate@offertrust.demo',
    role: 'Candidate',
    badge: 'bg-blue-500/15 text-blue-600 dark:text-blue-300',
    desc: 'Aarav Mehta — verified & revoked demo offers',
  },
  {
    email: 'hr@northstar-demo.example',
    role: 'HR Issuer',
    badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    desc: 'Elena Rostova — Northstar Systems (DEMO)',
  },
  {
    email: 'admin@northstar-demo.example',
    role: 'Company Admin',
    badge: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
    desc: 'Priya Nair — HR controls & audit logs',
  },
  {
    email: 'moderator@offertrust.demo',
    role: 'Moderator',
    badge: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
    desc: 'Approve companies & moderate fraud reports',
  },
];

export function AuthModal() {
  const {
    mode,
    firebaseWebConfigured,
    authModalOpen,
    closeAuthModal,
    demoSignIn,
    firebaseEmailSignIn,
    firebaseEmailRegister,
    firebaseGoogleSignIn,
    firebaseSendPasswordReset,
  } = useAuth();

  const [customEmail, setCustomEmail] = useState('');
  const [customName, setCustomName] = useState('');
  const [fbEmail, setFbEmail] = useState('');
  const [fbPassword, setFbPassword] = useState('');
  const [fbMode, setFbMode] = useState<'signin' | 'register' | 'reset'>('signin');
  const [fbInfo, setFbInfo] = useState('');
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  const handleDemoLogin = async (email: string, name?: string) => {
    setAuthError('');
    setSigningIn(true);
    try {
      await demoSignIn(email, name);
      closeAuthModal();
      setCustomEmail('');
      setCustomName('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <SpringModal open={authModalOpen} onClose={closeAuthModal} labelledBy="auth-modal-title">
      <div className="flex items-start justify-between mb-4">
        <div>
          <h2 id="auth-modal-title" className="text-lg font-bold text-slate-950 dark:text-white">
            Sign In to OfferTrust
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {mode === 'local-demo'
              ? 'DEMO ONLY: Choose a seeded role or enter any email.'
              : 'Authenticate with your verified Firebase account.'}
          </p>
        </div>
        <button
          type="button"
          onClick={closeAuthModal}
          aria-label="Close sign-in dialog"
          className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.08] cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {authError && (
        <Alert variant="error" className="mb-4">
          {authError}
        </Alert>
      )}

      {mode === 'local-demo' ? (
        <div className="space-y-4">
          <div className="grid gap-2">
            {DEMO_PERSONAS.map((p) => (
              <motion.button
                key={p.email}
                disabled={signingIn}
                whileHover={{ x: 3 }}
                whileTap={{ scale: 0.985 }}
                transition={SPRING_SNAPPY}
                onClick={() => void handleDemoLogin(p.email)}
                className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-white/[0.02] p-3 text-left hover:border-blue-500/40 hover:bg-blue-50/40 dark:hover:bg-blue-500/10 transition-colors cursor-pointer"
              >
                <div>
                  <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${p.badge}`}>
                    {p.role}
                  </span>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{p.desc}</div>
                </div>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {p.email}
                </span>
              </motion.button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (customEmail.trim()) {
                void handleDemoLogin(customEmail.trim(), customName.trim() || undefined);
              }
            }}
            className="border-t border-slate-200 dark:border-white/[0.08] pt-4 space-y-3"
          >
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Custom Email (Candidate / Corporate Admin)
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              <div>
                <label htmlFor="auth-demo-email" className="sr-only">
                  Email address
                </label>
                <input
                  id="auth-demo-email"
                  type="email"
                  required
                  placeholder="name@company.com"
                  value={customEmail}
                  onChange={(e) => setCustomEmail(e.target.value)}
                  className="ot-input"
                />
              </div>
              <div>
                <label htmlFor="auth-demo-name" className="sr-only">
                  Display name (optional)
                </label>
                <input
                  id="auth-demo-name"
                  type="text"
                  placeholder="Display Name (optional)"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  className="ot-input"
                />
              </div>
            </div>
            <SpringButton
              type="submit"
              disabled={signingIn}
              className="w-full rounded-xl bg-blue-600 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 cursor-pointer"
            >
              {signingIn ? 'Signing in...' : 'Continue with Email (DEMO)'}
            </SpringButton>
          </form>
        </div>
      ) : !firebaseWebConfigured ? (
        <Alert variant="warning">
          <div className="font-bold mb-0.5">Firebase Web SDK Not Configured</div>
          <p>
            Configure <code>VITE_FIREBASE_*</code> variables in <code>.env</code> and rebuild to sign in.
          </p>
        </Alert>
      ) : (
        <div className="space-y-4">
          {fbInfo && <Alert variant="success">{fbInfo}</Alert>}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setAuthError('');
              setFbInfo('');
              setSigningIn(true);
              try {
                if (fbMode === 'register') {
                  await firebaseEmailRegister(fbEmail.trim(), fbPassword);
                  setFbInfo('Verification email sent. Verify your inbox, then sign in.');
                  setFbMode('signin');
                } else if (fbMode === 'reset') {
                  await firebaseSendPasswordReset(fbEmail.trim());
                  setFbInfo('Password reset link sent to your email.');
                  setFbMode('signin');
                } else {
                  await firebaseEmailSignIn(fbEmail.trim(), fbPassword);
                  closeAuthModal();
                }
              } catch (err) {
                setAuthError(err instanceof Error ? err.message : 'Firebase authentication failed');
              } finally {
                setSigningIn(false);
              }
            }}
            className="space-y-3"
          >
            <div>
              <label htmlFor="auth-firebase-email" className="sr-only">
                Verified Email Address
              </label>
              <input
                id="auth-firebase-email"
                type="email"
                required
                placeholder="Verified Email Address"
                value={fbEmail}
                onChange={(e) => setFbEmail(e.target.value)}
                className="ot-input"
              />
            </div>
            {fbMode !== 'reset' && (
              <div>
                <label htmlFor="auth-firebase-password" className="sr-only">
                  Password
                </label>
                <input
                  id="auth-firebase-password"
                  type="password"
                  required
                  minLength={6}
                  placeholder="Password (min 6 characters)"
                  value={fbPassword}
                  onChange={(e) => setFbPassword(e.target.value)}
                  className="ot-input"
                />
              </div>
            )}
            <SpringButton
              type="submit"
              disabled={signingIn}
              className="w-full rounded-xl bg-blue-600 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 cursor-pointer"
            >
              {signingIn
                ? 'Authenticating...'
                : fbMode === 'register'
                  ? 'Create Account & Verify Email'
                  : fbMode === 'reset'
                    ? 'Send Password Reset Link'
                    : 'Sign In with Email'}
            </SpringButton>
          </form>

          {fbMode !== 'reset' && (
            <SpringButton
              type="button"
              disabled={signingIn}
              onClick={async () => {
                setAuthError('');
                setSigningIn(true);
                try {
                  await firebaseGoogleSignIn();
                  closeAuthModal();
                } catch (err) {
                  setAuthError(err instanceof Error ? err.message : 'Google sign-in failed');
                } finally {
                  setSigningIn(false);
                }
              }}
              className="w-full rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.04] py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-white/[0.08] cursor-pointer"
            >
              Continue with Google
            </SpringButton>
          )}

          <div className="flex items-center justify-between text-xs pt-1">
            <button
              type="button"
              onClick={() => {
                setFbMode((v) => (v === 'register' ? 'signin' : 'register'));
                setAuthError('');
                setFbInfo('');
              }}
              className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              {fbMode === 'register' ? 'Already have an account? Sign in' : 'Create account'}
            </button>

            <button
              type="button"
              onClick={() => {
                setFbMode((v) => (v === 'reset' ? 'signin' : 'reset'));
                setAuthError('');
                setFbInfo('');
              }}
              className="font-semibold text-slate-500 dark:text-slate-400 hover:underline cursor-pointer"
            >
              {fbMode === 'reset' ? 'Back to sign in' : 'Forgot password?'}
            </button>
          </div>
        </div>
      )}
    </SpringModal>
  );
}
