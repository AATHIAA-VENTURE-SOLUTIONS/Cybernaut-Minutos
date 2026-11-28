import { AlertTriangle, CheckCircle2, Clock, Info, XCircle } from 'lucide-react';

const TONE_MAP: Record<string, { bg: string; text: string; border: string; icon: 'ok' | 'warn' | 'bad' | 'clock' | 'info' }> = {
  ACTIVE: { bg: 'bg-emerald-50', text: 'text-emerald-800', border: 'border-emerald-200', icon: 'ok' },
  APPROVED: { bg: 'bg-emerald-50', text: 'text-emerald-800', border: 'border-emerald-200', icon: 'ok' },
  COMPLETED: { bg: 'bg-emerald-50', text: 'text-emerald-800', border: 'border-emerald-200', icon: 'ok' },
  RESOLVED: { bg: 'bg-emerald-50', text: 'text-emerald-800', border: 'border-emerald-200', icon: 'ok' },
  PAID: { bg: 'bg-emerald-50', text: 'text-emerald-800', border: 'border-emerald-200', icon: 'ok' },
  PRESENT: { bg: 'bg-emerald-50', text: 'text-emerald-800', border: 'border-emerald-200', icon: 'ok' },

  IN_PROGRESS: { bg: 'bg-indigo-50', text: 'text-indigo-800', border: 'border-indigo-200', icon: 'clock' },
  SUBMITTED_FOR_REVIEW: { bg: 'bg-amber-50', text: 'text-amber-900', border: 'border-amber-200', icon: 'clock' },
  PENDING: { bg: 'bg-amber-50', text: 'text-amber-900', border: 'border-amber-200', icon: 'clock' },
  OPEN: { bg: 'bg-sky-50', text: 'text-sky-800', border: 'border-sky-200', icon: 'info' },
  ISSUED: { bg: 'bg-sky-50', text: 'text-sky-800', border: 'border-sky-200', icon: 'info' },
  PLANNED: { bg: 'bg-slate-100', text: 'text-slate-700', border: 'border-slate-300', icon: 'info' },
  TODO: { bg: 'bg-slate-100', text: 'text-slate-700', border: 'border-slate-300', icon: 'info' },
  CORRECTED: { bg: 'bg-indigo-50', text: 'text-indigo-800', border: 'border-indigo-200', icon: 'info' },

  CHANGES_REQUESTED: { bg: 'bg-orange-50', text: 'text-orange-900', border: 'border-orange-200', icon: 'warn' },
  ON_HOLD: { bg: 'bg-amber-50', text: 'text-amber-900', border: 'border-amber-200', icon: 'warn' },
  HALF_DAY: { bg: 'bg-amber-50', text: 'text-amber-900', border: 'border-amber-200', icon: 'warn' },
  ESCALATED: { bg: 'bg-red-50', text: 'text-red-800', border: 'border-red-200', icon: 'warn' },
  CRITICAL: { bg: 'bg-red-50', text: 'text-red-800', border: 'border-red-200', icon: 'warn' },
  HIGH: { bg: 'bg-orange-50', text: 'text-orange-900', border: 'border-orange-200', icon: 'warn' },
  URGENT: { bg: 'bg-red-50', text: 'text-red-800', border: 'border-red-200', icon: 'warn' },

  REJECTED: { bg: 'bg-red-50', text: 'text-red-800', border: 'border-red-200', icon: 'bad' },
  SUSPENDED: { bg: 'bg-red-50', text: 'text-red-800', border: 'border-red-200', icon: 'bad' },
  INACTIVE: { bg: 'bg-slate-100', text: 'text-slate-600', border: 'border-slate-300', icon: 'bad' },
  CANCELLED: { bg: 'bg-slate-100', text: 'text-slate-600', border: 'border-slate-300', icon: 'bad' },
  ARCHIVED: { bg: 'bg-slate-100', text: 'text-slate-600', border: 'border-slate-300', icon: 'bad' },
};

export function StatusBadge({ value }: { value: string }) {
  const style = TONE_MAP[value] || {
    bg: 'bg-slate-100',
    text: 'text-slate-700',
    border: 'border-slate-300',
    icon: 'info',
  };

  const Icon =
    style.icon === 'ok'
      ? CheckCircle2
      : style.icon === 'warn'
        ? AlertTriangle
        : style.icon === 'bad'
          ? XCircle
          : style.icon === 'clock'
            ? Clock
            : Info;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${style.bg} ${style.text} ${style.border}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{value.replace(/_/g, ' ')}</span>
    </span>
  );
}
