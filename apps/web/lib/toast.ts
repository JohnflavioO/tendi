export type ToastKind = 'success' | 'error' | 'info';

export function notifyToast(message: string, kind: ToastKind = 'success') {
  if (typeof window === 'undefined' || !message.trim()) return;
  window.dispatchEvent(new CustomEvent('tendidesk:toast', {
    detail: { message: message.trim(), kind },
  }));
}
