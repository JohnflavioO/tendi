'use client';

import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastKind } from '@/lib/toast';

type ToastItem = { id: number; message: string; kind: ToastKind };

export function ToastViewport() {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    let sequence = 0;
    const timers = new Map<number, ReturnType<typeof setTimeout>>();

    const onToast = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string; kind?: ToastKind }>).detail;
      if (!detail?.message) return;
      const id = ++sequence;
      const kind: ToastKind = detail.kind === 'error' || detail.kind === 'info' ? detail.kind : 'success';
      setItems(current => [...current.slice(-2), { id, message: detail.message!, kind }]);
      timers.set(id, setTimeout(() => {
        setItems(current => current.filter(item => item.id !== id));
        timers.delete(id);
      }, 5000));
    };

    window.addEventListener('tendidesk:toast', onToast);
    return () => {
      window.removeEventListener('tendidesk:toast', onToast);
      timers.forEach(timer => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  function dismiss(id: number) {
    setItems(current => current.filter(item => item.id !== id));
  }

  return (
    <div aria-live="polite" aria-relevant="additions removals" className="pointer-events-none fixed right-4 top-4 z-[200] flex w-[min(92vw,390px)] flex-col gap-2 sm:right-6 sm:top-6">
      {items.map(item => {
        const Icon = item.kind === 'error' ? AlertCircle : item.kind === 'info' ? Info : CheckCircle2;
        const tone = item.kind === 'error'
          ? 'border-rose-200 bg-white text-rose-800'
          : item.kind === 'info'
            ? 'border-sky-200 bg-white text-sky-800'
            : 'border-emerald-200 bg-white text-emerald-800';
        const iconTone = item.kind === 'error' ? 'text-rose-500' : item.kind === 'info' ? 'text-sky-500' : 'text-emerald-500';
        return (
          <div key={item.id} role={item.kind === 'error' ? 'alert' : 'status'} className={`pointer-events-auto flex items-start gap-3 rounded-2xl border px-4 py-3.5 shadow-[0_12px_36px_rgba(20,24,50,.16)] animate-pop ${tone}`}>
            <Icon size={19} className={`mt-0.5 shrink-0 ${iconTone}`} />
            <p className="min-w-0 flex-1 text-[13px] font-medium leading-5">{item.message}</p>
            <button type="button" onClick={() => dismiss(item.id)} aria-label="Fechar aviso" className="grid size-6 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700">
              <X size={15} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
