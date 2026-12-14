'use client';

import { useEffect, useState } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { clearWorkspace } from '@/lib/workspace-cache';
import { withOrganization } from '@/lib/current-organization';
import { durationLabel, externalRoleLabel } from '@/lib/external-access';

type PendingInvite = {
  id: string; organization_name: string; inviter_name: string; role: string; duration_hours: number; reason: string | null;
  invite_expires_at: string; allow_campaigns: boolean; allow_ai_training: boolean;
};

/**
 * Aviso no painel: convites de acesso externo pendentes para o e-mail confirmado da conta, com Aceitar e Recusar.
 * O banco confere as mesmas regras do link do e-mail; aceitar ou recusar aqui invalida o link.
 */
export function ExternalInviteNotice() {
  const [invites, setInvites] = useState<PendingInvite[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void (createClient() as any).rpc('my_pending_external_invites').then(({ data }: { data: PendingInvite[] | null }) => {
      if (active) setInvites(data ?? []);
    });
    return () => { active = false; };
  }, []);

  async function accept(invite: PendingInvite) {
    setBusy(invite.id); setError('');
    const { data, error: rpcError } = await (createClient() as any).rpc('accept_external_access_from_panel', { p_grant_id: invite.id });
    if (rpcError) { setError(rpcError.message); setBusy(null); return; }
    const organizationId = ((data ?? []) as Array<{ organization_id: string }>)[0]?.organization_id;
    clearWorkspace();
    window.location.assign(withOrganization('/inbox', organizationId));
  }

  async function decline(invite: PendingInvite) {
    setBusy(invite.id); setError('');
    const { error: rpcError } = await (createClient() as any).rpc('decline_external_access_from_panel', { p_grant_id: invite.id });
    setBusy(null);
    if (rpcError) { setError(rpcError.message); return; }
    setInvites(list => list.filter(item => item.id !== invite.id));
  }

  if (!invites.length) return null;
  return <div className="border-b border-tendi-lilac/40 bg-tendi-mist/80 px-4 py-3 text-xs text-tendi-navy" data-testid="external-invite-notice">
    {invites.map(invite => <div key={invite.id} className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center gap-x-3 gap-y-2 py-1">
      <KeyRound size={15} className="shrink-0 text-tendi-magenta" />
      <span className="min-w-0 flex-1">
        <b>{invite.inviter_name}</b> convidou você para acessar a <b>{invite.organization_name}</b> como <b>{externalRoleLabel(invite.role)} externo</b> por <b>{durationLabel(invite.duration_hours)}</b>.
        {invite.reason ? ` Motivo: ${invite.reason}.` : ''}
        {' '}O acesso começa quando você aceitar.
      </span>
      <button disabled={busy !== null} onClick={() => void accept(invite)} className="td-btn td-btn-primary td-btn-sm disabled:opacity-50">{busy === invite.id && <Loader2 size={13} className="animate-spin" />}Aceitar</button>
      <button disabled={busy !== null} onClick={() => void decline(invite)} className="td-btn td-btn-secondary td-btn-sm disabled:opacity-50">Recusar</button>
    </div>)}
    {error && <p className="mx-auto mt-1 w-full max-w-[1600px] text-rose-700" role="alert">{error}</p>}
  </div>;
}
