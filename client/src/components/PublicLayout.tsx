import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { LogIn, Menu, Moon, Shield, Sun, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { DemoBadge } from './StatusBadge';
import { SPRING_SNAPPY, SpringButton } from './MotionPrimitives';

export function ThemeTogglePill() {
  const { theme, toggleTheme } = useTheme();
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.94 }}
      transition={SPRING_SNAPPY}
      onClick={toggleTheme}
      aria-pressed={theme === 'dark'}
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
          <Sun className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
        ) : (
          <Moon className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
        )}
      </motion.span>
      <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
    </motion.button>
  );
}

export function PublicLayout({ children }: { children: React.ReactNode }) {
  const { user, mode, openAuthModal } = useAuth();
  const [publicMobileOpen, setPublicMobileOpen] = useState(false);

  useEffect(() => {
    if (!publicMobileOpen) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPublicMobileOpen(false);
      }
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [publicMobileOpen]);

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F8FC] dark:bg-[#07090F] bg-hairline-grid transition-colors duration-200">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-blue-600 focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>
      <header className="sticky top-0 z-30 pt-3 px-4 sm:px-6">
        <div className="mx-auto max-w-6xl rounded-full border border-slate-200/80 dark:border-white/[0.08] bg-white/85 dark:bg-[#0D111A]/85 backdrop-blur-xl px-4 sm:px-5 h-14 flex items-center justify-between shadow-sm shadow-slate-950/5">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-600 text-white shadow-sm shadow-blue-600/30">
              <Shield className="h-4 w-4" aria-hidden="true" />
            </div>
            <span className="text-sm font-extrabold tracking-tight text-slate-950 dark:text-white">
              Offer<span className="text-blue-600 dark:text-blue-400">Trust</span>
            </span>
            {mode === 'local-demo' && <DemoBadge label="DEMO" />}
          </Link>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300"
          >
            <Link to="/verify" className="rounded-full px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-white/[0.06]">
              Verify
            </Link>
            <Link to="/security" className="rounded-full px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-white/[0.06]">
              Security
            </Link>
            <Link to="/fraud-reports" className="rounded-full px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-white/[0.06]">
              Blacklist
            </Link>
            <Link to="/candidate" className="rounded-full px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-white/[0.06]">
              Workspace
            </Link>
          </nav>

          <div className="flex items-center gap-2">
            <ThemeTogglePill />
            {user ? (
              <SpringButton
                onClick={openAuthModal}
                className="inline-flex items-center gap-2 rounded-full border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.05] px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
              >
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                {user.role}
              </SpringButton>
            ) : (
              <SpringButton
                onClick={openAuthModal}
                className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm shadow-blue-600/30 hover:bg-blue-500 cursor-pointer"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                Sign In
              </SpringButton>
            )}
            <button
              type="button"
              onClick={() => setPublicMobileOpen((v) => !v)}
              className="md:hidden rounded-full border border-slate-200 dark:border-white/10 p-1.5 text-slate-700 dark:text-slate-200"
              aria-label="Toggle navigation menu"
              aria-expanded={publicMobileOpen}
            >
              {publicMobileOpen ? (
                <X className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Menu className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <AnimatePresence>
          {publicMobileOpen && (
            <motion.nav
              aria-label="Mobile navigation"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={SPRING_SNAPPY}
              className="md:hidden mx-auto max-w-6xl mt-2 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D111A] p-3 grid grid-cols-2 gap-1.5 text-xs font-semibold shadow-lg"
            >
              {[
                { to: '/verify', label: 'Verify Offer PDF' },
                { to: '/security', label: 'Security Architecture' },
                { to: '/fraud-reports', label: 'Fraud Blacklist' },
                { to: '/candidate', label: 'Candidate Vault' },
                { to: '/hr', label: 'HR Portal' },
              ].map((navItem) => (
                <Link
                  key={navItem.to}
                  to={navItem.to}
                  onClick={() => setPublicMobileOpen(false)}
                  className="rounded-xl px-3 py-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
                >
                  {navItem.label}
                </Link>
              ))}
            </motion.nav>
          )}
        </AnimatePresence>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 outline-none"
      >
        {children}
      </main>

      <footer className="border-t border-slate-200/70 dark:border-white/[0.06] bg-white/40 dark:bg-[#0A0E17]/60 py-10 text-xs text-slate-500 dark:text-slate-400">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-8">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-white">
                  <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                </div>
                <span className="text-sm font-extrabold text-slate-950 dark:text-white">
                  Offer<span className="text-blue-600 dark:text-blue-400">Trust</span>
                </span>
              </div>
              <p className="leading-relaxed">
                Don&apos;t trust the PDF. Trust the issuer&apos;s authenticated record.
              </p>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Platform
              </div>
              <ul className="space-y-1.5">
                <li>
                  <Link to="/verify" className="hover:text-blue-600 dark:hover:text-blue-400">
                    Verify Offer PDF
                  </Link>
                </li>
                <li>
                  <Link to="/security" className="hover:text-blue-600 dark:hover:text-blue-400">
                    Security &amp; Trust
                  </Link>
                </li>
                <li>
                  <Link to="/fraud-reports" className="hover:text-blue-600 dark:hover:text-blue-400">
                    Fraud Blacklist
                  </Link>
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Portals
              </div>
              <ul className="space-y-1.5">
                <li>
                  <Link to="/candidate" className="hover:text-blue-600 dark:hover:text-blue-400">
                    Candidate Vault
                  </Link>
                </li>
                <li>
                  <Link to="/hr" className="hover:text-blue-600 dark:hover:text-blue-400">
                    HR Issuance Portal
                  </Link>
                </li>
                <li>
                  <Link to="/company-admin" className="hover:text-blue-600 dark:hover:text-blue-400">
                    Company Admin
                  </Link>
                </li>
                <li>
                  <Link to="/moderator" className="hover:text-blue-600 dark:hover:text-blue-400">
                    Moderator Console
                  </Link>
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Legal
              </div>
              <ul className="space-y-1.5">
                <li>
                  <Link to="/privacy" className="hover:text-blue-600 dark:hover:text-blue-400">
                    Privacy Policy
                  </Link>
                </li>
                <li>
                  <Link to="/terms" className="hover:text-blue-600 dark:hover:text-blue-400">
                    Terms of Service
                  </Link>
                </li>
              </ul>
            </div>
          </div>

          <div className="border-t border-slate-200/70 dark:border-white/[0.06] pt-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px]">
            <span>© {new Date().getFullYear()} OfferTrust. Hackathon prototype, demo data only.</span>
            <span className="font-mono text-slate-400 dark:text-slate-500">
              SHA-256 · NO PERMANENT PDF STORAGE · SERVER RBAC
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
