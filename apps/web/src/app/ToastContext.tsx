import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastItem, 'id'>) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

function ToastPopover({
  toast,
  onDismiss,
}: {
  toast: ToastItem;
  onDismiss: (id: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    try {
      if (typeof el.showPopover === 'function') {
        el.showPopover();
      } else {
        el.classList.add(':popover-open');
      }
    } catch {
      el.classList.add(':popover-open');
    }

    const timer = window.setInterval(() => {
      if (!pausedRef.current && !el.contains(document.activeElement)) {
        window.clearInterval(timer);
        onDismiss(toast.id);
      }
    }, 5500);

    return () => {
      window.clearInterval(timer);
      try {
        if (typeof el.hidePopover === 'function' && el.matches(':popover-open')) {
          el.hidePopover();
        }
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [onDismiss, toast.id]);

  const icon =
    toast.tone === 'success' ? (
      <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
    ) : toast.tone === 'error' ? (
      <AlertCircle className="h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
    ) : (
      <Info className="h-5 w-5 shrink-0 text-indigo-700" aria-hidden="true" />
    );

  return (
    <div
      ref={ref}
      popover="manual"
      className="cm-toast items-start gap-3"
      onMouseEnter={() => {
        pausedRef.current = true;
      }}
      onMouseLeave={() => {
        pausedRef.current = false;
      }}
    >
      {icon}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-slate-900">{toast.title}</p>
        {toast.description ? (
          <p className="mt-0.5 text-xs text-slate-600">{toast.description}</p>
        ) : null}
      </div>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label={`Close notification: ${toast.title}`}
        className="inline-flex min-h-6 min-w-6 items-center justify-center rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [liveMessage, setLiveMessage] = useState('');
  const queueRef = useRef<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Suppress surfacing new toasts while a modal dialog is open; flush once closed
  useEffect(() => {
    const interval = window.setInterval(() => {
      const hasOpenModal = Boolean(document.querySelector('dialog[open]'));
      if (!hasOpenModal && queueRef.current.length > 0) {
        const queued = queueRef.current.splice(0, queueRef.current.length);
        setToasts((prev) => [...prev, ...queued].slice(-4));
        const latest = queued[queued.length - 1];
        if (latest) {
          setLiveMessage(latest.description ? `${latest.title}. ${latest.description}` : latest.title);
        }
      }
    }, 300);
    return () => window.clearInterval(interval);
  }, []);

  const pushToast = useCallback((toast: Omit<ToastItem, 'id'>) => {
    const item: ToastItem = { ...toast, id: crypto.randomUUID() };
    const hasOpenModal = Boolean(document.querySelector('dialog[open]'));
    if (hasOpenModal) {
      queueRef.current.push(item);
      return;
    }
    setToasts((prev) => [...prev, item].slice(-4));
    setLiveMessage(item.description ? `${item.title}. ${item.description}` : item.title);
  }, []);

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {liveMessage}
      </div>
      <div role="region" aria-label="Notifications" className="cm-toast-stack">
        {toasts.map((toast) => (
          <ToastPopover key={toast.id} toast={toast} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
