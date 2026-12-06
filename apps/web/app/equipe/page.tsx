'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2, MailPlus, ShieldCheck, Trash2, KeyRound, Ban, CheckCircle2, UserRound, UsersRound } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { notifyToast } from '@/lib/toast';
import { WorkspaceShell } from '@/components/workspace-shell';
import { currentOrganizationId } from '@/lib/current-organization';
import { ROLE_INFO, ROLES, type Role } from '@/lib/team';

type Member = { userId: string; name: string; email: string; avatarUrl: string | null; role: Role; status: string; invitedAt: string | null; teams: Array<{ id: string; name: string }>; canManage: boolean; isSelf: boolean };
type TeamData = { members: Member[]; seats: { used: number; limit: number | null }; actorRole: Role; assignableRoles: Role[] };
type Sector = { id: string; name: string };

const input = 'td-input';
const ROLE_TONE: Record<Role, string> = {
  owner: 'bg-tendi-indigo text-white',
  admin: 'bg-tendi-mist text-tendi-indigo',
  manager: 'bg-tendi-tealsoft text-tendi-teal',
  agent: 'bg-slate-100 text-slate-600',
};

export default function TeamPage() {
  const [organizationId, setOrganizationId] = useState('');
  const [data, setData] = useState<TeamData | null>(null);
  const [sectors, setSectors] = useState<Sector[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [form, setForm] = useState({ fullName: '', email: '', role: 'agent' as Role, teamId: '' });

  const load = useCallback(async (orgId: string) => {
    // Sem resposta em 15 s, mostra o erro e o botão de tentar de novo (antes a tela podia girar para sempre).
    const response = await fetch(`/api/team?organization=${orgId}`, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
    const json = await response?.json().catch(() => null);
    if (response?.ok) setData(json as TeamData);
    else setMessage({ ok: false, text: json?.error ?? 'Não foi possível carregar a equipe.' });
  }, []);

  useEffect(() => {
    (async () => {
      const supabase = createClient() as any;
      const orgId = await currentOrganizationId(supabase);
      if (!orgId) return;
      setOrganizationId(orgId);
      // Setores e membros em paralelo (antes era um depois do outro).
      const [{ data: teamRows }] = await Promise.all([
        supabase.from('teams').select('id,name').eq('organization_id', orgId).eq('is_active', true).order('name'),
        load(orgId),
      ]);
      setSectors((teamRows ?? []) as Sector[]);
    })().catch(() => setMessage({ ok: false, text: 'Não foi possível carregar a equipe.' })).finally(() => setLoading(false));
  }, [load]);

  useEffect(() => {
    if (data?.assignableRoles.length && !data.assignableRoles.includes(form.role)) setForm(current => ({ ...current, role: data.assignableRoles.at(-1)! }));
  }, [data, form.role]);

  async function invite(event: React.FormEvent) {
    event.preventDefault();
    setBusy('invite'); setMessage(null);
    const response = await fetch('/api/team', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ organizationId, ...form }) }).catch(() => null);
    const json = await response?.json().catch(() => null);
    setBusy('');
    if (!response?.ok) { const message = json?.error ?? 'Não foi possível convidar.'; setMessage({ ok: false, text: message }); notifyToast(message, 'error'); return; }
    setMessage({ ok: true, text: json.message });
    notifyToast(json.message ?? 'Convite enviado com sucesso.');
    setForm(current => ({ ...current, fullName: '', email: '' }));
    await load(organizationId);
  }

  async function changeRole(member: Member, role: Role) {
    setBusy(member.userId); setMessage(null);
    const response = await fetch(`/api/team/members/${member.userId}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ organizationId, role }) }).catch(() => null);
    const json = await response?.json().catch(() => null);
    setBusy('');
    if (!response?.ok) { const message = json?.error ?? 'Não foi possível alterar o papel.'; setMessage({ ok: false, text: message }); notifyToast(message, 'error'); return; }
    const success = `${member.name} agora é ${ROLE_INFO[role].label}.`;
    setMessage({ ok: true, text: success });
    notifyToast(success);
    await load(organizationId);
  }

  async function resend(member: Member) {
    setBusy(member.userId); setMessage(null);
    const response = await fetch(`/api/team/members/${member.userId}/resend`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ organizationId }) }).catch(() => null);
    const json = await response?.json().catch(() => null);
    setBusy('');
    const message = response?.ok ? (json?.message ?? 'Convite reenviado.') : (json?.error ?? 'Não foi possível reenviar o convite.');
    setMessage({ ok: Boolean(response?.ok), text: message });
    notifyToast(message, response?.ok ? 'success' : 'error');
    if (response?.ok) await load(organizationId);
  }

  async function resetPassword(member: Member) {
    if (!window.confirm(`Enviar um link de redefinição de senha para ${member.email}?`)) return;
    setBusy(member.userId); setMessage(null);
    const response = await fetch(`/api/team/members/${member.userId}/reset-password`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ organizationId }),
    }).catch(() => null);
    const json = await response?.json().catch(() => null);
    setBusy('');
    const message = response?.ok ? (json?.message ?? 'E-mail enviado.') : (json?.error ?? 'Não foi possível enviar o e-mail.');
    setMessage({ ok: Boolean(response?.ok), text: message });
    notifyToast(message, response?.ok ? 'success' : 'error');
  }

  async function toggleAccess(member: Member) {
    const suspend = member.status === 'active';
    if (!window.confirm(suspend
      ? `Bloquear ${member.name}? O acesso à empresa será interrompido, mas o histórico será preservado.`
      : `Reativar o acesso de ${member.name} à empresa?`)) return;
    setBusy(member.userId); setMessage(null);
    const response = await fetch(`/api/team/members/${member.userId}/status`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ organizationId, status: suspend ? 'suspended' : 'active' }),
    }).catch(() => null);
    const json = await response?.json().catch(() => null);
    setBusy('');
    const message = response?.ok
      ? (suspend ? `${member.name} foi bloqueado(a) nesta empresa.` : `${member.name} foi reativado(a).`)
      : (json?.error ?? 'Não foi possível alterar o acesso.');
    setMessage({ ok: Boolean(response?.ok), text: message });
    notifyToast(message, response?.ok ? 'success' : 'error');
    if (response?.ok) await load(organizationId);
  }

  async function remove(member: Member) {
    const pending = member.status === 'invited';
    if (!window.confirm(pending ? `Cancelar o convite de ${member.email}?` : `Remover ${member.name} da equipe? As conversas atribuídas a essa pessoa voltam para a fila.`)) return;
    setBusy(member.userId); setMessage(null);
    const response = await fetch(`/api/team/members/${member.userId}?organization=${organizationId}`, { method: 'DELETE' }).catch(() => null);
    const json = await response?.json().catch(() => null);
    setBusy('');
    if (!response?.ok) { const message = json?.error ?? 'Não foi possível remover.'; setMessage({ ok: false, text: message }); notifyToast(message, 'error'); return; }
    const success = pending ? 'Convite cancelado.' : `${member.name} foi removido(a) da equipe.`;
    setMessage({ ok: true, text: success });
    notifyToast(success);
    await load(organizationId);
  }

  const canInvite = Boolean(data?.assignableRoles.length);
  const full = Boolean(data?.seats.limit && data.seats.used >= data.seats.limit);

  return <WorkspaceShell title="Equipe" description="Convide pessoas e defina o que cada uma pode fazer">
    {loading ? <div role="status" className="td-card space-y-3 p-5"><p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={16} className="animate-spin text-tendi-indigo" />Carregando a equipe…</p>{[0, 1, 2].map(row => <div key={row} className="flex animate-pulse items-center gap-3"><span className="size-10 rounded-full bg-tendi-line/70" /><span className="h-4 w-48 rounded bg-tendi-line/70" /></div>)}</div> : <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
      <section className="td-card overflow-hidden">
        <div className="border-b border-tendi-line/70 px-5 py-3"><Link href={`/carteiras?organization=${encodeURIComponent(organizationId)}`} className="text-sm font-semibold text-tendi-indigo hover:underline">Gerenciar carteiras comerciais e transferências →</Link></div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-tendi-line/70 px-5 py-4">
          <div className="flex items-center gap-3"><span className="td-icon"><UsersRound size={18} /></span><div><h2 className="td-title">Pessoas</h2><p className="text-xs text-slate-400">{data ? `${data.seats.used}${data.seats.limit ? ` de ${data.seats.limit}` : ''} usuários do plano` : ''}</p></div></div>
          {data?.seats.limit ? <div className="h-2 w-40 overflow-hidden rounded-full bg-slate-100"><div className={full ? 'h-full bg-rose-500' : 'h-full bg-tendi-teal'} style={{ width: `${Math.min(100, (data.seats.used / data.seats.limit) * 100)}%` }} /></div> : null}
        </div>
        {message && <p role="status" className={message.ok ? 'mx-5 mt-4 rounded-xl bg-emerald-50 px-4 py-3 text-xs text-emerald-700 ring-1 ring-inset ring-emerald-600/10' : 'mx-5 mt-4 rounded-xl bg-rose-50 px-4 py-3 text-xs text-rose-700 ring-1 ring-inset ring-rose-600/10'}>{message.text}</p>}
        <ul className="divide-y divide-tendi-line/70">{(data?.members ?? []).map(member => <li key={member.userId} className="flex flex-wrap items-center gap-3 px-5 py-4">
          {member.avatarUrl ? <img src={member.avatarUrl} alt={member.name} className="size-10 shrink-0 rounded-2xl object-cover" /> : <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#E9EAF8] to-[#F9E8F5] text-xs font-bold text-tendi-indigo">{member.name.split(' ').map(part => part[0]).slice(0, 2).join('').toUpperCase()}</span>}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-800">{member.name}{member.isSelf && <span className="ml-2 text-[11px] font-normal text-slate-400">(você)</span>}</p>
            <p className="truncate text-xs text-slate-400">{member.email}{member.teams.length ? ` · ${member.teams.map(team => team.name).join(', ')}` : ''}</p>
          </div>
          {member.status === 'suspended' && <span className="rounded-full bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700">Bloqueado</span>}
          {member.status === 'invited' && <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700">Convite pendente</span>}{member.status === 'invited' && member.canManage && <button type="button" onClick={() => void resend(member)} disabled={busy !== ''} className="td-btn td-btn-secondary td-btn-sm !text-tendi-teal disabled:opacity-50">Reenviar convite</button>}
          {member.canManage && data
            ? <select aria-label={`Papel de ${member.name}`} value={member.role} disabled={busy !== ''} onChange={e => void changeRole(member, e.target.value as Role)} className="td-input h-8 w-auto rounded-lg text-xs font-semibold">{data.assignableRoles.map(role => <option key={role} value={role}>{ROLE_INFO[role].label}</option>)}</select>
            : <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${ROLE_TONE[member.role]}`}>{ROLE_INFO[member.role].label}</span>}
          {member.canManage && ['active', 'suspended'].includes(member.status) && <button type="button" onClick={() => void toggleAccess(member)} disabled={busy !== ''} title={member.status === 'active' ? 'Bloquear acesso' : 'Reativar acesso'} aria-label={member.status === 'active' ? `Bloquear ${member.name}` : `Reativar ${member.name}`} className="rounded-lg p-2 text-tendi-indigo hover:bg-tendi-haze disabled:opacity-50">{member.status === 'active' ? <Ban size={15} /> : <CheckCircle2 size={15} />}</button>}
          {member.canManage && member.status === 'active' && <button type="button" onClick={() => void resetPassword(member)} disabled={busy !== ''} title="Enviar redefinição de senha" className="rounded-lg p-2 text-tendi-indigo hover:bg-tendi-haze disabled:opacity-50"><KeyRound size={15} /></button>}
          {member.canManage && <button type="button" onClick={() => void remove(member)} disabled={busy !== ''} title={member.status === 'invited' ? 'Cancelar convite' : 'Remover da equipe'} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50">{busy === member.userId ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}</button>}
        </li>)}</ul>
      </section>

      <div className="space-y-5">
        {canInvite ? <form onSubmit={invite} className="td-card p-5">
          <div className="mb-4 flex items-center gap-3"><span className="td-icon td-icon-magenta"><MailPlus size={18} /></span><div><h2 className="td-title">Convidar pessoa</h2><p className="text-xs text-slate-400">Ela recebe um e-mail para criar a senha.</p></div></div>
          <label className="block text-xs font-semibold text-slate-600">Nome<input required minLength={2} maxLength={120} value={form.fullName} onChange={e => setForm(current => ({ ...current, fullName: e.target.value }))} className={`${input} mt-1`} placeholder="Ex.: Ana Souza" /></label>
          <label className="mt-3 block text-xs font-semibold text-slate-600">E-mail<input required type="email" value={form.email} onChange={e => setForm(current => ({ ...current, email: e.target.value }))} className={`${input} mt-1`} placeholder="ana@suaempresa.com.br" /></label>
          <fieldset className="mt-3"><legend className="text-xs font-semibold text-slate-600">Papel</legend><div className="mt-1 space-y-2">{data!.assignableRoles.map(role => <label key={role} className={form.role === role ? 'flex cursor-pointer gap-3 rounded-xl border border-tendi-teal/40 bg-tendi-tealsoft/50 ring-1 ring-inset ring-tendi-teal/10 p-3' : 'flex cursor-pointer gap-3 rounded-xl border border-tendi-line p-3 transition hover:border-tendi-lilac/40 hover:bg-tendi-haze'}><input type="radio" name="role" value={role} checked={form.role === role} onChange={() => setForm(current => ({ ...current, role }))} className="mt-0.5" /><span><span className="block text-xs font-semibold text-slate-700">{ROLE_INFO[role].label}</span><span className="block text-[11px] text-slate-500">{ROLE_INFO[role].description}</span></span></label>)}</div></fieldset>
          {sectors.length > 0 && <label className="mt-3 block text-xs font-semibold text-slate-600">Setor (opcional)<select value={form.teamId} onChange={e => setForm(current => ({ ...current, teamId: e.target.value }))} className={`${input} mt-1`}><option value="">Sem setor</option>{sectors.map(sector => <option key={sector.id} value={sector.id}>{sector.name}</option>)}</select></label>}
          <button disabled={busy !== '' || full} className="td-btn td-btn-teal mt-4 h-11 w-full">{busy === 'invite' && <Loader2 size={15} className="animate-spin" />}{full ? 'Limite de usuários do plano atingido' : 'Enviar convite'}</button>
        </form> : <div className="td-card p-5 text-xs text-slate-500"><ShieldCheck className="mb-2 text-tendi-teal" size={18} />Como Supervisor você acompanha a equipe. Convites e mudanças de papel ficam com o Admin principal e os Administradores.</div>}

        <section className="rounded-2xl border border-tendi-indigo/10 bg-[#F0F1FA] p-5">
          <h2 className="flex items-center gap-2 td-title"><UserRound size={16} />Quem faz o quê</h2>
          <ul className="mt-3 space-y-2.5">{ROLES.map(role => <li key={role} className="text-xs text-slate-600"><span className={`mr-2 rounded-full px-2 py-0.5 text-[10px] font-semibold ${ROLE_TONE[role]}`}>{ROLE_INFO[role].label}</span>{ROLE_INFO[role].description}</li>)}</ul>
        </section>
      </div>
    </div>}
  </WorkspaceShell>;
}
