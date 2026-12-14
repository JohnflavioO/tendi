'use client';

import { useEffect, useState } from 'react';
import { KeyRound } from 'lucide-react';
import type { Role } from '@/lib/team';
import { externalRoleLabel, isEndingSoon, timeLeft } from '@/lib/external-access';

/**
 * Faixa fixa para quem está na empresa com acesso externo. Não fecha. Fica âmbar nas últimas 24 horas.
 * Quando a validade acaba com a tela aberta, sai da empresa (o banco já bloqueia os dados).
 */
export function ExternalAccessBanner({ organizationName, role, externalUntil, onExpired }: {
  organizationName: string;
  role: Role | null | undefined;
  externalUntil: string | null;
  onExpired: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!externalUntil) return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [externalUntil]);

  const expired = externalUntil ? Date.parse(externalUntil) <= now : false;
  useEffect(() => { if (expired) onExpired(); }, [expired, onExpired]);

  if (!externalUntil) return null;
  const soon = isEndingSoon(externalUntil, now);
  const until = new Date(externalUntil).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  return (
    <div role="status" data-testid="external-access-banner" className={`flex flex-wrap items-center gap-2 px-4 py-2 text-xs font-medium ${soon ? 'bg-amber-500 text-amber-950' : 'bg-tendi-magenta text-white'}`}>
      <KeyRound size={15} className="shrink-0" />
      <span className="min-w-0">
        Você está na <strong>{organizationName}</strong> com <strong>acesso externo</strong>{role ? ` · ${externalRoleLabel(role)}` : ''} · até {until}
        {soon ? ` (faltam ${timeLeft(externalUntil, now)})` : ''}.
      </span>
    </div>
  );
}
