'use client';

import { useEffect, useState } from 'react';
import { Cookie } from 'lucide-react';

const STORAGE_KEY = 'tendi:cookie-consent';

/**
 * Aviso de cookies (LGPD): hoje só usamos cookies essenciais (sessão/segurança, ver
 * /privacidade), então é um aviso informativo com "Entendi", sem categorias pra aceitar/recusar.
 * Se um dia entrar cookie não essencial (analytics, publicidade), isto precisa virar um banner
 * com opt-in por categoria antes de carregar esse script.
 */
export function CookieConsent() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(STORAGE_KEY) !== 'ok') setVisible(true);
    } catch { /* localStorage bloqueado (modo privado etc.): não exibe o aviso */ }
  }, []);

  function accept() {
    setVisible(false);
    try { window.localStorage.setItem(STORAGE_KEY, 'ok'); } catch { /* ignora */ }
  }

  if (!visible) return null;
  return <div role="region" aria-label="Aviso de cookies" className="fixed inset-x-0 bottom-0 z-50 p-3 sm:p-4">
    <div className="mx-auto flex max-w-3xl flex-col items-start gap-3 rounded-2xl border border-tendi-line bg-white p-4 shadow-[0_18px_50px_-12px_rgba(20,22,58,.25)] sm:flex-row sm:items-center sm:gap-4 sm:p-5">
      <span className="td-icon td-icon-teal shrink-0"><Cookie size={18} /></span>
      <p className="flex-1 text-sm leading-6 text-slate-600">
        Usamos cookies essenciais para manter sua sessão e a segurança da plataforma. Não usamos cookies de publicidade. Saiba mais na nossa <a href="/privacidade" className="font-semibold text-tendi-teal underline underline-offset-2">Política de Privacidade</a>.
      </p>
      <button type="button" onClick={accept} className="td-btn td-btn-teal w-full shrink-0 justify-center sm:w-auto">Entendi</button>
    </div>
  </div>;
}
