import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion, type HTMLMotionProps } from 'motion/react';

export const SPRING_SNAPPY = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 32,
  mass: 0.75,
};

export const SPRING_SMOOTH = {
  type: 'spring' as const,
  stiffness: 310,
  damping: 28,
  mass: 0.9,
};

export const SPRING_BOUNCY = {
  type: 'spring' as const,
  stiffness: 520,
  damping: 22,
  mass: 0.72,
};

export function PageTransition({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={SPRING_SMOOTH}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function SpringCard({
  children,
  interactive = false,
  className = '',
  delay = 0,
  ...rest
}: HTMLMotionProps<'div'> & { interactive?: boolean; delay?: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...SPRING_SMOOTH, delay }}
      whileHover={
        interactive
          ? {
              y: -3,
              transition: SPRING_SNAPPY,
            }
          : undefined
      }
      className={`ot-card ${className}`}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

export function SpringButton({ children, className = '', ...rest }: HTMLMotionProps<'button'>) {
  return (
    <motion.button
      whileHover={{ scale: 1.018 }}
      whileTap={{ scale: 0.965 }}
      transition={SPRING_SNAPPY}
      className={className}
      {...rest}
    >
      {children}
    </motion.button>
  );
}

export function StaggerList({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: 0.05,
          },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 12, scale: 0.985 },
        visible: {
          opacity: 1,
          y: 0,
          scale: 1,
          transition: SPRING_SMOOTH,
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function SegmentedTabs<T extends string>({
  tabs,
  value,
  onChange,
  layoutId = 'segmentedTabPill',
}: {
  tabs: { id: T; label: string; badge?: number }[];
  value: T;
  onChange: (id: T) => void;
  layoutId?: string;
}) {
  return (
    <div className="inline-flex flex-wrap items-center gap-1 rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-100/80 dark:bg-white/[0.04] p-1">
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(tab.id)}
            className={`relative inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              active
                ? 'text-slate-950 dark:text-white'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={SPRING_SNAPPY}
                className="absolute inset-0 rounded-xl bg-white dark:bg-[#182032] shadow-xs border border-slate-200/60 dark:border-white/[0.08]"
              />
            )}
            <span className="relative z-10">{tab.label}</span>
            {tab.badge !== undefined && (
              <span className="relative z-10 rounded-full bg-blue-600/12 dark:bg-blue-500/20 px-1.5 py-0.2 text-[10px] font-bold text-blue-600 dark:text-blue-300 tabular-nums">
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function SkeletonBlock({ className = 'h-24 w-full' }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded-2xl bg-slate-200/70 dark:bg-white/[0.06] ${className}`}
    />
  );
}

const MODAL_FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function SpringModal({
  open,
  onClose,
  children,
  labelledBy,
  maxWidthClass = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  labelledBy?: string;
  maxWidthClass?: string;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;

      const focusTimer = window.setTimeout(() => {
        const panel = panelRef.current;
        if (!panel) return;
        const firstFocusable = panel.querySelector<HTMLElement>(MODAL_FOCUSABLE_SELECTOR);
        (firstFocusable ?? panel).focus();
      }, 0);

      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
          return;
        }
        if (e.key === 'Tab') {
          const panel = panelRef.current;
          if (!panel) return;
          const focusables = Array.from(panel.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE_SELECTOR));
          if (focusables.length === 0) {
            e.preventDefault();
            panel.focus();
            return;
          }
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          if (e.shiftKey) {
            if (!active || active === first || !panel.contains(active)) {
              e.preventDefault();
              last.focus();
            }
          } else if (!active || active === last || !panel.contains(active)) {
            e.preventDefault();
            first.focus();
          }
        }
      };

      document.addEventListener('keydown', handleKeyDown);
      return () => {
        window.clearTimeout(focusTimer);
        document.removeEventListener('keydown', handleKeyDown);
      };
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    }
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 dark:bg-black/75 backdrop-blur-sm p-4"
        >
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={labelledBy}
            tabIndex={-1}
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={SPRING_SNAPPY}
            className={`w-full ${maxWidthClass} rounded-2xl border border-slate-200/90 dark:border-white/[0.1] bg-white dark:bg-[#0D111A] p-6 shadow-2xl shadow-slate-950/25 outline-none`}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
