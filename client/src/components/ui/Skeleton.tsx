import React from 'react';

export function SkeletonCard({ lines = 3 }: { lines?: number }) {
  return (
    <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-xl p-4 animate-pulse space-y-3">
      <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-1/3" />
      {Array.from({ length: lines }).map((_, idx) => (
        <div
          key={idx}
          className={`h-3 bg-slate-200 dark:bg-slate-700 rounded ${
            idx === lines - 1 ? 'w-2/3' : 'w-full'
          }`}
        />
      ))}
    </div>
  );
}

export function SkeletonTable({ rows = 6 }: { rows?: number }) {
  return (
    <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-xl p-4 animate-pulse space-y-3">
      <div className="h-5 bg-slate-200 dark:bg-slate-700 rounded w-1/4 mb-4" />
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-10 bg-slate-100 dark:bg-slate-800 rounded" />
      ))}
    </div>
  );
}
