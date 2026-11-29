import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Building2,
  FileCheck2,
  FilePlus2,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sun,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { DemoBadge } from './StatusBadge';
import { SPRING_SNAPPY, SPRING_SMOOTH, SpringButton, SpringModal } from './MotionPrimitives';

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

const SIDEBAR_GROUPS = [
  {
    group: 'Verification',
    items: [
      { to: '/verify', label: 'Verify Offer PDF', icon: FileCheck2 },
      { to: '/fraud-reports', label: 'Blacklist & Reports', icon: ShieldAlert },
    ],
  },
  {
    group: 'Candidate',
    items: [{ to: '/candidate', label: 'Candidate Vault', icon: UserCheck }],
  },
  {
    group: 'Issuer',
    items: [
      { to: '/hr', label: 'HR Portal', icon: Building2 },
      { to: '/hr/issue', label: 'Issue New Offer', icon: FilePlus2 },
      { to: '/company-admin', label: 'Company Admin', icon: ShieldCheck },
    ],
  },
  {
    group: 'Governance',
    items: [{ to: '/moderator', label: 'Moderator Console', icon: Shield }],
  },
];

function ThemeTogglePill() {
  const { theme, toggleTheme } = useTheme();
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.94 }}
      transition={SPRING_SNAPPY}
      onClick={toggleTheme}
      aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-white/[0.05] px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.09] transition-colors cursor-pointer"
    >
      <motion.span
        key={theme}
        initial={{ rotate: -35, scale: 0.7, opacity: 0 }}
        animate={{ rotate: 0, scale: 1, opacity: 1 }}
        transition={SPRING_SNAPPY}
      >
        {theme === 'dark' ? (
          <Sun className="h-3.5 w-3.5 text-amber-400" />
        ) : (
          <Moon className="h-3.5 w-3.5 text-blue-600" />
        )}
      </motion.span>
      <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
    </motion.button>
  );
}

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    user,
    mode,
    firebaseWebConfigured,
    demoSignIn,
    firebaseEmailSignIn,
    firebaseEmailRegister,
    firebaseGoogleSignIn,
    signOut,
  } = useAuth();
  const { theme, setTheme } = useTheme();
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [customEmail, setCustomEmail] = useState('');
  const [customName, setCustomName] = useState('');
  const [fbEmail, setFbEmail] = useState('');
  const [fbPassword, setFbPassword] = useState('');
  const [fbRegisterMode, setFbRegisterMode] = useState(false);
  const [fbInfo, setFbInfo] = useState('');
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const isLanding = location.pathname === '/';

  const handleDemoLogin = async (email: string, name?: string) => {
    setAuthError('');
    setSigningIn(true);
    try {
      await demoSignIn(email, name);
      setAuthModalOpen(false);
      setCustomEmail('');
      setCustomName('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setSigningIn(false);
    }
  };

  const renderAuthModal = () => (
    <SpringModal open={authModalOpen} onClose={() => setAuthModalOpen(false)}>
      <div className="flex items-start justify-between mb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-950 dark:text-white">Sign In to OfferTrust</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {mode === 'local-demo'
              ? 'DEMO ONLY: Choose a seeded role or enter any email.'
              : 'Authenticate with your verified Firebase account.'}
          </p>
        </div>
        <button
          onClick={() => setAuthModalOpen(false)}
          className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.08] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {authError && (
        <div className="mb-4 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          {authError}
        </div>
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
                onClick={() => handleDemoLogin(p.email)}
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
              if (customEmail.trim())
                handleDemoLogin(customEmail.trim(), customName.trim() || undefined);
            }}
            className="border-t border-slate-200 dark:border-white/[0.08] pt-4 space-y-3"
          >
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Custom Email (Candidate / Corporate Admin)
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              <input
                type="email"
                required
                placeholder="name@company.com"
                value={customEmail}
                onChange={(e) => setCustomEmail(e.target.value)}
                className="ot-input"
              />
              <input
                type="text"
                placeholder="Display Name (optional)"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                className="ot-input"
              />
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
        <div className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 p-4 text-xs text-amber-900 dark:text-amber-200 space-y-1">
          <div className="font-bold">Firebase Web SDK Not Configured</div>
          <p>
            Configure <code>VITE_FIREBASE_*</code> variables in <code>.env</code> and rebuild to sign in.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {fbInfo && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-300">
              {fbInfo}
            </div>
          )}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setAuthError('');
              setFbInfo('');
              setSigningIn(true);
              try {
                if (fbRegisterMode) {
                  await firebaseEmailRegister(fbEmail.trim(), fbPassword);
                  setFbInfo('Verification email sent. Verify your inbox, then sign in.');
                  setFbRegisterMode(false);
                } else {
                  await firebaseEmailSignIn(fbEmail.trim(), fbPassword);
                  setAuthModalOpen(false);
                }
              } catch (err) {
                setAuthError(err instanceof Error ? err.message : 'Firebase authentication failed');
              } finally {
                setSigningIn(false);
              }
            }}
            className="space-y-3"
          >
            <input
              type="email"
              required
              placeholder="Verified Email Address"
              value={fbEmail}
              onChange={(e) => setFbEmail(e.target.value)}
              className="ot-input"
            />
            <input
              type="password"
              required
              minLength={6}
              placeholder="Password (min 6 characters)"
              value={fbPassword}
              onChange={(e) => setFbPassword(e.target.value)}
              className="ot-input"
            />
            <SpringButton
              type="submit"
              disabled={signingIn}
              className="w-full rounded-xl bg-blue-600 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 cursor-pointer"
            >
              {signingIn
                ? 'Authenticating...'
                : fbRegisterMode
                  ? 'Create Account & Verify Email'
                  : 'Sign In with Email'}
            </SpringButton>
          </form>

          <SpringButton
            type="button"
            disabled={signingIn}
            onClick={async () => {
              setAuthError('');
              setSigningIn(true);
              try {
                await firebaseGoogleSignIn();
                setAuthModalOpen(false);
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

          <button
            type="button"
            onClick={() => {
              setFbRegisterMode((v) => !v);
              setAuthError('');
              setFbInfo('');
            }}
            className="w-full text-center text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
          >
            {fbRegisterMode ? 'Already have an account? Sign in' : 'Need an account? Register'}
          </button>
        </div>
      )}
    </SpringModal>
  );

  // 1) Editorial Landing Layout
  if (isLanding) {
    return (
      <div className="min-h-screen flex flex-col bg-[#F6F8FC] dark:bg-[#07090F] bg-hairline-grid transition-colors duration-200">
        <header className="sticky top-0 z-30 pt-3 px-4 sm:px-6">
          <div className="mx-auto max-w-6xl rounded-full border border-slate-200/80 dark:border-white/[0.08] bg-white/80 dark:bg-[#0D111A]/80 backdrop-blur-xl px-4 sm:px-5 h-14 flex items-center justify-between shadow-sm shadow-slate-950/5">
            <Link to="/" className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-600 text-white shadow-sm shadow-blue-600/30">
                <Shield className="h-4 w-4" />
              </div>
              <span className="text-sm font-extrabold tracking-tight text-slate-950 dark:text-white">
                Offer<span className="text-blue-600 dark:text-blue-400">Trust</span>
              </span>
              {mode === 'local-demo' && <DemoBadge label="DEMO" />}
            </Link>

            <nav className="hidden md:flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <Link to="/verify" className="rounded-full px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-white/[0.06]">
                Verify
              </Link>
              <Link to="/candidate" className="rounded-full px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-white/[0.06]">
                Candidate
              </Link>
              <Link to="/hr" className="rounded-full px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-white/[0.06]">
                HR Portal
              </Link>
              <Link to="/fraud-reports" className="rounded-full px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-white/[0.06]">
                Blacklist
              </Link>
            </nav>

            <div className="flex items-center gap-2">
              <ThemeTogglePill />
              {user ? (
                <SpringButton
                  onClick={() => setAuthModalOpen(true)}
                  className="inline-flex items-center gap-2 rounded-full border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.05] px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
                >
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  {user.role}
                </SpringButton>
              ) : (
                <SpringButton
                  onClick={() => setAuthModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm shadow-blue-600/30 hover:bg-blue-500 cursor-pointer"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Sign In
                </SpringButton>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">{children}</main>

        <footer className="border-t border-slate-200/70 dark:border-white/[0.06] py-6 text-xs text-slate-500 dark:text-slate-400">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2">
            <span>
              <strong className="text-slate-800 dark:text-slate-200">OfferTrust</strong> — Don&apos;t trust the PDF. Trust the issuer&apos;s record.
            </span>
            <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
              SHA-256 · ZERO PDF STORAGE · SERVER RBAC
            </span>
          </div>
        </footer>
        {renderAuthModal()}
      </div>
    );
  }

  // 2) Modern Workspace App Shell (Sidebar Rail + Canvas)
  const renderSidebarContent = (onNavClick?: () => void) => (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        <div className="flex items-center justify-between px-2">
          <Link to="/" onClick={onNavClick} className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm shadow-blue-600/30">
              <Shield className="h-4 w-4" />
            </div>
            <span className="text-base font-extrabold tracking-tight text-slate-950 dark:text-white">
              Offer<span className="text-blue-600 dark:text-blue-400">Trust</span>
            </span>
          </Link>
          {mode === 'local-demo' && <DemoBadge label="DEMO" />}
        </div>

        <nav className="space-y-5">
          {SIDEBAR_GROUPS.map((section) => (
            <div key={section.group} className="space-y-1">
              <div className="px-3 text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500">
                {section.group}
              </div>
              {section.items.map((item) => {
                const Icon = item.icon;
                const isActive =
                  location.pathname === item.to ||
                  (item.to === '/verify' && location.pathname === '/verify/result') ||
                  (item.to === '/candidate' &&
                    (location.pathname.startsWith('/candidate/') ||
                      location.pathname.startsWith('/share/')));
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={onNavClick}
                    className={`relative flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                      isActive
                        ? 'text-slate-950 dark:text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-100'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="sidebarActivePill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-xl bg-blue-600/10 dark:bg-blue-500/15 border border-blue-600/20 dark:border-blue-400/25"
                      />
                    )}
                    <Icon
                      className={`relative z-10 h-4 w-4 ${
                        isActive ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400 dark:text-slate-500'
                      }`}
                    />
                    <span className="relative z-10">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </div>

      <div className="space-y-3 pt-4 border-t border-slate-200/80 dark:border-white/[0.07]">
        {/* Theme Segmented Toggle */}
        <div className="grid grid-cols-2 rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-100/80 dark:bg-white/[0.03] p-1">
          {(['light', 'dark'] as const).map((modeOpt) => {
            const active = theme === modeOpt;
            return (
              <button
                key={modeOpt}
                type="button"
                onClick={() => setTheme(modeOpt)}
                className={`relative flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-semibold cursor-pointer ${
                  active
                    ? 'text-slate-950 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="sidebarThemePill"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 rounded-lg bg-white dark:bg-[#171E2E] shadow-xs border border-slate-200/70 dark:border-white/[0.08]"
                  />
                )}
                <span className="relative z-10 flex items-center gap-1">
                  {modeOpt === 'light' ? (
                    <Sun className="h-3 w-3 text-amber-500" />
                  ) : (
                    <Moon className="h-3 w-3 text-blue-400" />
                  )}
                  {modeOpt === 'light' ? 'Light' : 'Dark'}
                </span>
              </button>
            );
          })}
        </div>

        {/* User Card */}
        {user ? (
          <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] p-3 space-y-2.5">
            <div>
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span className="text-[11px] font-bold text-slate-900 dark:text-white">
                  {user.role}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {user.email}
              </div>
            </div>
            <div className="flex gap-1.5">
              <button
                onClick={() => setAuthModalOpen(true)}
                className="flex-1 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.04] py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.08] cursor-pointer"
              >
                Switch
              </button>
              <button
                onClick={() => {
                  signOut();
                  navigate('/');
                }}
                className="inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.08] cursor-pointer"
                title="Sign out"
              >
                <LogOut className="h-3 w-3" />
              </button>
            </div>
          </div>
        ) : (
          <SpringButton
            onClick={() => setAuthModalOpen(true)}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 py-2.5 text-xs font-semibold text-white shadow-sm shadow-blue-600/25 hover:bg-blue-500 cursor-pointer"
          >
            <LogIn className="h-3.5 w-3.5" />
            Sign In
          </SpringButton>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F6F8FC] dark:bg-[#07090F] transition-colors duration-200">
      {/* Desktop Sidebar Rail */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-200/80 dark:border-white/[0.07] bg-white/80 dark:bg-[#0A0E17]/90 backdrop-blur-xl sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Main Workspace Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile & Tablet Top Bar */}
        <header className="lg:hidden sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200/80 dark:border-white/[0.07] bg-white/85 dark:bg-[#0A0E17]/90 backdrop-blur-xl px-4">
          <Link to="/" className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-white">
              <Shield className="h-3.5 w-3.5" />
            </div>
            <span className="text-sm font-extrabold text-slate-950 dark:text-white">
              Offer<span className="text-blue-600 dark:text-blue-400">Trust</span>
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <ThemeTogglePill />
            <button
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="rounded-lg border border-slate-200 dark:border-white/10 p-1.5 text-slate-700 dark:text-slate-200"
              aria-label="Toggle menu"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Mobile Drawer */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={(e) => {
                if (e.target === e.currentTarget) setMobileMenuOpen(false);
              }}
              className="lg:hidden fixed inset-0 z-40 bg-black/60 backdrop-blur-xs"
            >
              <motion.div
                initial={{ x: -260 }}
                animate={{ x: 0 }}
                exit={{ x: -260 }}
                transition={SPRING_SMOOTH}
                className="h-full w-64 bg-white dark:bg-[#0A0E17] border-r border-slate-200 dark:border-white/10"
              >
                {renderSidebarContent(() => setMobileMenuOpen(false))}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Subtle Top Notice for Demo Mode on Desktop */}
        {mode === 'local-demo' && (
          <div className="hidden lg:flex items-center justify-between border-b border-slate-200/70 dark:border-white/[0.06] bg-white/50 dark:bg-white/[0.015] px-8 py-2 text-[11px] text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-2">
              <DemoBadge label="LOCAL DEMO SANDBOX" />
              <span>Synthetic issuers only — never real-world verified companies.</span>
            </div>
            <div className="flex items-center gap-3">
              <ThemeTogglePill />
              <button
                onClick={() => setAuthModalOpen(true)}
                className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Switch Demo Persona →
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 w-full max-w-5xl mx-auto px-4 py-8 sm:px-8">{children}</main>
      </div>

      {renderAuthModal()}
    </div>
  );
}
