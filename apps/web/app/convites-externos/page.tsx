'use client';

import { useEffect, useState } from 'react';
import { KeyRound, Loader2, LogOut } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { clearWorkspace } from '@/lib/workspace-cache';
import { withOrganization } from '@/lib/current-organization';
import type { Role } from '@/lib/team';
import { durationLabel, externalRoleLabel } from '@/lib/external-access';

type Invite = {
  id: string; organization_name: string; inviter_name: string; role: Role; duration_hours: number; reason: string | null;
  invite_expires_at: string; allow_campaigns: boolean; allow_ai_training: boolean; email_matches: boolean; email_hint: string;
};

const fmt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/**
 * Aceite do convite de acesso externo, pelo link do e-mail (/convites-externos?token=...).
 * O token é de uso único (reenviar gera outro) e o banco confere se o e-mail confirmado da sessão é o do convite.
 */
export default function ExternalInvitePage() {
  const supabase = createClient() as any;
  const [token, setToken] = useState('');
  const [email, setEmail] = useState('');
  const [invite, setInvite] = useState<Invite | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void (async () => {
      const value = new URLSearchParams(window.location.search).get('token') ?? '';
      setToken(value);
      const { data: auth } = await supabase.auth.getUser();
      if (!auth?.user) { window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`); return; }
      setEmail(auth.user.email ?? '');
      // Dados do convite gravados na conta só para o texto do e-mail: limpa para não aparecerem em outro login.
      if (auth.user.user_metadata?.external_invite_org) void supabase.auth.updateUser({ data: { external_invite_org: null, external_invite_by: null, external_invite_role: null, external_invite_duration: null } });
      if (!value) { setInvite(null); return; }
      const { data, error: rpcError } = await supabase.rpc('external_invite_by_token', { p_token: value });
      if (rpcError) setError(rpcError.message);
      setInvite(((data ?? []) as Invite[])[0] ?? null);
    })();
  }, [supabase]);

  async function accept() {
    setBusy(true); setError('');
    const { data, error: rpcError } = await supabase.rpc('accept_external_access', { p_token: token });
    if (rpcError) { setError(rpcError.message); setBusy(false); return; }
    const organizationId = ((data ?? []) as Array<{ organization_id: string }>)[0]?.organization_id;
    clearWorkspace();
    window.location.assign(withOrganization('/inbox', organizationId));
  }

  async function decline() {
    setBusy(true); setError('');
    const { error: rpcError } = await supabase.rpc('decline_external_access', { p_token: token });
    setBusy(false);
    if (rpcError) { setError(rpcError.message); return; }
    setInvite(null);
  }

  async function switchAccount() {
    clearWorkspace();
    await supabase.auth.signOut();
    // Depois de entrar com a conta certa, volta para este mesmo convite (mesmo token).
    window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  }

  return <main className="grid min-h-screen place-items-center bg-tendi-haze p-4">
    <div className="w-full max-w-lg">
      <img src="/brand/tendidesk-logo.png" alt="TendiDesk" className="mx-auto mb-6 h-12 w-auto" />
      <section className="td-card p-6">
        <div className="mb-4 flex items-center gap-3"><span className="td-icon"><KeyRound size={20} /></span><div>
          <h1 className="td-title">Convite de acesso externo</h1>
          <p className="text-xs text-slate-500">Conectado como <b>{email || '…'}</b></p>
        </div></div>

        {invite === undefined && <div className="grid h-24 place-items-center"><Loader2 className="animate-spin text-tendi-indigo" /></div>}
        {invite === null && <div className="rounded-xl bg-tendi-haze/70 p-4 text-sm text-slate-600">
          {token ? 'Este link de convite não vale mais: já foi usado, foi substituído por um reenvio, venceu ou foi cancelado. Peça para a empresa reenviar o convite.' : 'Abra o link que chegou no seu e-mail para ver o convite.'}
        </div>}

        {invite && <article className="rounded-2xl border border-tendi-line p-4" data-testid="external-invite">
          <h2 className="text-[15px] font-semibold text-tendi-navy">{invite.organization_name} quer te dar acesso</h2>
          <p className="mt-1 text-sm text-slate-600">{invite.inviter_name} convidou você como <b>{externalRoleLabel(invite.role)} externo</b> por <b>{durationLabel(invite.duration_hours)}</b>.</p>
          {invite.reason && <p className="mt-1 text-sm text-slate-500">Motivo: {invite.reason}</p>}
          {(invite.allow_campaigns || invite.allow_ai_training) && <p className="mt-1 text-sm text-slate-500">Liberado pelo dono: {[invite.allow_campaigns && 'disparar campanhas', invite.allow_ai_training && 'editar o Agente de IA'].filter(Boolean).join(' e ')}.</p>}
          <p className="mt-3 rounded-xl bg-tendi-mist/70 p-3 text-xs leading-5 text-tendi-indigo">
            Você entra com a sua conta. O acesso começa quando você aceitar e termina em {durationLabel(invite.duration_hours)}. A empresa pode revogar a qualquer momento, e suas entradas ficam registradas. Acesso externo não convida pessoas, não mexe em plano ou cobrança, não conecta canais, não exporta nem exclui contatos ou conversas.
          </p>
          {!invite.email_matches
            ? <p className="mt-4 rounded-xl bg-amber-50 p-3 text-xs text-amber-800">Este convite foi enviado para <b>{invite.email_hint}</b>. Entre com essa conta para aceitar.</p>
            : <div className="mt-4 flex flex-wrap items-center gap-2">
                <button disabled={busy} onClick={() => void accept()} className="td-btn td-btn-primary disabled:opacity-50">{busy && <Loader2 size={14} className="animate-spin" />}Aceitar acesso</button>
                <button disabled={busy} onClick={() => void decline()} className="td-btn td-btn-secondary disabled:opacity-50">Recusar</button>
                <span className="text-[11px] text-slate-400">Convite válido até {fmt(invite.invite_expires_at)}</span>
              </div>}
        </article>}

        {error && <p className="mt-4 rounded-xl bg-rose-50 p-3 text-xs text-rose-700" role="alert">{error}</p>}
        <div className="mt-5 flex flex-wrap justify-between gap-2 border-t border-tendi-line pt-4 text-xs">
          <a href="/inbox" className="font-semibold text-tendi-indigo hover:underline">Ir para o TendiDesk</a>
          <button onClick={() => void switchAccount()} className="flex items-center gap-1 font-semibold text-slate-500 hover:text-tendi-navy"><LogOut size={13} />Entrar com outra conta</button>
        </div>
      </section>
    </div>
  </main>;
}
