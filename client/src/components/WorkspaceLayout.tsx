import React, { useEffect, useState } from 'react';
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
import { ThemeTogglePill } from './PublicLayout';
import { SPRING_SMOOTH, SPRING_SNAPPY, SpringButton } from './MotionPrimitives';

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

export function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const { user, mode, openAuthModal, signOut } = useAuth();
  const { theme, setTheme } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [mobileMenuOpen]);

  const renderSidebarContent = (onNavClick?: () => void) => (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        <div className="flex items-center justify-between px-2">
          <Link to="/" onClick={onNavClick} className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm shadow-blue-600/30">
              <Shield className="h-4 w-4" aria-hidden="true" />
            </div>
            <span className="text-base font-extrabold tracking-tight text-slate-950 dark:text-white">
              Offer<span className="text-blue-600 dark:text-blue-400">Trust</span>
            </span>
          </Link>
          {mode === 'local-demo' && <DemoBadge label="DEMO" />}
        </div>

        <nav aria-label="Workspace" className="space-y-5">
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
                      aria-hidden="true"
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
                aria-pressed={active}
                onClick={() => setTheme(modeOpt)}
                className={`relative flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-semibold cursor-pointer ${
                  active ? 'text-slate-950 dark:text-white' : 'text-slate-500 dark:text-slate-400'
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
                    <Sun className="h-3 w-3 text-amber-500" aria-hidden="true" />
                  ) : (
                    <Moon className="h-3 w-3 text-blue-400" aria-hidden="true" />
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
                type="button"
                onClick={openAuthModal}
                className="flex-1 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.04] py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.08] cursor-pointer"
              >
                Switch
              </button>
              <button
                type="button"
                onClick={() => {
                  signOut();
                  navigate('/');
                }}
                aria-label="Sign out"
                title="Sign out"
                className="inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.08] cursor-pointer"
              >
                <LogOut className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <SpringButton
            onClick={openAuthModal}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 py-2.5 text-xs font-semibold text-white shadow-sm shadow-blue-600/25 hover:bg-blue-500 cursor-pointer"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            Sign In
          </SpringButton>
        )}

        <div className="flex items-center justify-center gap-3 text-[10px] text-slate-400 dark:text-slate-500">
          <Link to="/security" onClick={onNavClick} className="hover:text-blue-600 dark:hover:text-blue-400">
            Security
          </Link>
          <span>·</span>
          <Link to="/privacy" onClick={onNavClick} className="hover:text-blue-600 dark:hover:text-blue-400">
            Privacy
          </Link>
          <span>·</span>
          <Link to="/terms" onClick={onNavClick} className="hover:text-blue-600 dark:hover:text-blue-400">
            Terms
          </Link>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F6F8FC] dark:bg-[#07090F] transition-colors duration-200">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-blue-600 focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>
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
              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <span className="text-sm font-extrabold text-slate-950 dark:text-white">
              Offer<span className="text-blue-600 dark:text-blue-400">Trust</span>
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <ThemeTogglePill />
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="rounded-lg border border-slate-200 dark:border-white/10 p-1.5 text-slate-700 dark:text-slate-200"
              aria-label="Toggle menu"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? (
                <X className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Menu className="h-4 w-4" aria-hidden="true" />
              )}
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
                type="button"
                onClick={openAuthModal}
                className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Switch Demo Persona →
              </button>
            </div>
          </div>
        )}

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 w-full max-w-5xl mx-auto px-4 py-8 sm:px-8 outline-none"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
