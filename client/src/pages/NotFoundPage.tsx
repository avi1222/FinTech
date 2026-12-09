import React from 'react';
import { Link } from 'react-router-dom';
import { FileQuestion, ArrowLeft } from 'lucide-react';

export function NotFoundPage() {
  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0B131E] flex flex-col items-center justify-center p-6 text-center">
      <div className="max-w-md w-full bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-8 space-y-4 shadow-sm">
        <FileQuestion className="w-12 h-12 text-[#0D7A5F] mx-auto" />
        <h1 className="text-2xl font-extrabold text-[#0F2942] dark:text-white">404 — Page Not Found</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          The requested RecoverIQ route does not exist or has moved.
        </p>
        <Link
          to="/"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F2942] text-white text-xs font-bold"
        >
          <ArrowLeft className="w-4 h-4" /> Return Home
        </Link>
      </div>
      <footer className="mt-6 text-[11px] text-slate-500">
        Synthetic data / simulated gateway and messaging
      </footer>
    </div>
  );
}
