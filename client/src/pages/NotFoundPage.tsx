import { Link } from 'react-router-dom';
import { ArrowLeft, FileSearch } from 'lucide-react';
import { PageTransition, SpringCard } from '../components/MotionPrimitives';

export function NotFoundPage() {
  return (
    <PageTransition>
      <SpringCard className="max-w-md mx-auto p-8 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-600/12 text-blue-600 dark:text-blue-400">
          <FileSearch className="h-6 w-6" />
        </div>
        <h1 className="text-2xl font-extrabold text-slate-950 dark:text-white">404 — Page Not Found</h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          The requested OfferTrust route does not exist or has moved.
        </p>
        <div className="flex items-center justify-center gap-2 pt-2">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-500"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Return Home
          </Link>
          <Link
            to="/verify"
            className="rounded-full border border-slate-200 dark:border-white/10 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.06]"
          >
            Verify PDF
          </Link>
        </div>
      </SpringCard>
    </PageTransition>
  );
}
