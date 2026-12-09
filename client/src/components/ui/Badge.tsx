import React from 'react';
import type { CaseStatus, ChannelType } from '../../types';

export function StatusBadge({ status }: { status: CaseStatus | string }) {
  const styles: Record<string, string> = {
    OVERDUE: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
    PROMISED: 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800',
    PAYMENT_PENDING: 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800',
    PAID: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
    DISPUTED: 'bg-purple-50 text-purple-800 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800',
    ESCALATED: 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800',
    RESTRUCTURE: 'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800',
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold border ${
        styles[status] || 'bg-slate-100 text-slate-700 border-slate-200'
      }`}
    >
      {status.replace('_', ' ')}
    </span>
  );
}

export function ChannelBadge({ channel }: { channel: ChannelType | string }) {
  const styles: Record<string, string> = {
    FIELD: 'bg-slate-900 text-white dark:bg-slate-200 dark:text-slate-900',
    DIGITAL: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200',
    ASSISTED_RESTRUCTURE: 'bg-teal-100 text-teal-900 dark:bg-teal-900/40 dark:text-teal-200',
  };
  const label =
    channel === 'ASSISTED_RESTRUCTURE'
      ? 'Assisted / Restructure'
      : channel === 'FIELD'
        ? 'Field Track'
        : 'Digital Self-Cure';

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium ${
        styles[channel] || 'bg-slate-100 text-slate-700'
      }`}
    >
      {label}
    </span>
  );
}

export function RiskScorePill({ score }: { score: number }) {
  const color =
    score >= 70
      ? 'bg-red-600 text-white'
      : score >= 50
        ? 'bg-amber-500 text-white'
        : 'bg-emerald-600 text-white';

  return (
    <span
      className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-xs font-bold tabular-nums ${color}`}
    >
      {score}
    </span>
  );
}
