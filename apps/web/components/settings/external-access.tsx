'use client';

import { useEffect, useState } from 'react';
import { KeyRound, Loader2, Plus, History, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { notifyToast } from '@/lib/toast';
import Link from 'next/link';
import type { Role } from '@/lib/team';
import { withOrganization } from '@/lib/current-organization';
import {
  EVENT_LABEL, EXTERNAL_DURATIONS, STATUS_INFO, durationLabel, externalRoleLabel, grantableExternalRoles, tabForStatus, timeLeft,
  type ExternalDuration, type ExternalRole, type ExternalStatus, type ExternalTab,
} from '@/lib/external-access';

type Grant = {
  id: string; grantee_email: string; grantee_name: string | null; role: ExternalRole; duration_hours: number; reason: string | null;
  status: ExternalStatus; allow_campaigns: boolean; allow_ai_training: boolean; granted_by_name: string | null; created_at: string; invite_expires_at: string; accepted_at: string | null;
  access_expires_at: string | null; ended_at: string | null; ended_by_name: string | null; renewed_from: string | null;
};
type HistoryRow = { event: string; actor_name: string | null; role: string | null; details: Record<string, unknown> | null; ip: string | null; created_at: string };

const TABS: Array<{ key: ExternalTab; label: string }> = [
  { key: 'active', label: 'Ativos' }, { key: 'pending', label: 'Pendentes' }, { key: 'expired', label: 'Vencidos' }, { key: 'revoked', label: 'Revogados' },
];
const TONE = { ok: 'bg-emerald-50 text-emerald-700', wait: 'bg-amber-50 text-amber-700', off: 'bg-slate-100 text-slate-500', bad: 'bg-rose-50 text-rose-700' };
const fmt = (iso: string | null) => iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';

/** Configurações → Acessos externos. Só dono e administrador com vínculo veem este cartão. */
export function ExternalAccessCard({ organizationId, actorRole }: { organizationId: string; actorRole: Role }) {
  const supabase = createClient() as any;
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [limit, setLimit] = useState<{ active: number; max: number } | null>(null);
  const [tab, setTab] = useState<ExternalTab>('active');
  const [form, setForm] = useState<{ email: string; role: ExternalRole; hours: ExternalDuration; reason: string; renewedFrom: string | null; campaigns: boolean; aiTraining: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [history, setHistory] = useState<{ grant: Grant; rows: HistoryRow[] } | null>(null);
  const roles = grantableExternalRoles(actorRole);

  async function load() {
    const [list, quota] = await Promise.all([
      supabase.rpc('list_external_access', { p_organization_id: organizationId }),
      supabase.rpc('external_access_quota', { p_organization_id: organizationId }),
    ]);
    if (list.error) { notifyToast(list.error.message, 'error'); setGrants([]); return; }
    setGrants((list.data ?? []) as Grant[]);
    const q = ((quota.data ?? []) as Array<{ active_count: number; access_limit: number }>)[0];
    setLimit(q ? { active: q.active_count, max: q.access_limit } : null);
  }
  useEffect(() => { void load(); }, [organizationId]);

  // Plano sem o recurso (Start): tela bloqueada com chamada para upgrade. Acessos ativos de antes de um
  // downgrade seguem até o fim do prazo, sem renovação.
  const locked = limit?.max === 0;
  const full = Boolean(limit && limit.active >= limit.max);
  const counts = TABS.reduce((acc, t) => ({ ...acc, [t.key]: (grants ?? []).filter(g => tabForStatus(g.status) === t.key).length }), {} as Record<ExternalTab, number>);
  const visible = (grants ?? []).filter(g => tabForStatus(g.status) === tab);

  function openForm(from?: Grant) {
    setForm({
      email: from?.grantee_email ?? '',
      role: from && roles.includes(from.role) ? from.role : roles[roles.length - 1] ?? 'agent',
      hours: (from?.duration_hours as ExternalDuration) ?? 168,
      reason: from?.reason ?? '',
      renewedFrom: from?.id ?? null,
      campaigns: actorRole === 'owner' && Boolean(from?.allow_campaigns),
      aiTraining: actorRole === 'owner' && Boolean(from?.allow_ai_training),
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!form) return;
    setSaving(true);
    const response = await fetch('/api/external-access', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ organizationId, email: form.email, role: form.role, durationHours: form.hours, reason: form.reason || null, renewedFrom: form.renewedFrom, allowCampaigns: form.campaigns, allowAiTraining: form.aiTraining }),
    });
    const body = await response.json().catch(() => ({}));
    setSaving(false);
    if (!response.ok) { notifyToast(body.error ?? 'Não foi possível conceder o acesso.', 'error'); return; }
    notifyToast(body.warning ?? 'Convite enviado. O acesso começa quando a pessoa aceitar.', body.warning ? 'error' : undefined);
    setForm(null); setTab('pending');
    await load();
  }

  async function revoke(grant: Grant) {
    const pending = grant.status === 'pending';
    if (!window.confirm(pending ? `Cancelar o convite para ${grant.grantee_email}?` : `Revogar agora o acesso de ${grant.grantee_name ?? grant.grantee_email}? A pessoa perde o acesso na hora.`)) return;
    setBusy(grant.id);
    const { error } = await supabase.rpc('revoke_external_access', { p_grant_id: grant.id });
    setBusy(null);
    if (error) { notifyToast(error.message, 'error'); return; }
    notifyToast(pending ? 'Convite cancelado.' : 'Acesso revogado.');
    await load();
  }

  async function resend(grant: Grant) {
    setBusy(grant.id);
    const response = await fetch(`/api/external-access/${grant.id}/resend`, { method: 'POST' });
    const body = await response.json().catch(() => ({}));
    setBusy(null);
    notifyToast(response.ok ? 'Convite reenviado.' : body.error ?? 'Não foi possível reenviar.', response.ok ? undefined : 'error');
  }

  async function openHistory(grant: Grant) {
    const { data, error } = await supabase.rpc('external_access_history', { p_grant_id: grant.id });
    if (error) { notifyToast(error.message, 'error'); return; }
    setHistory({ grant, rows: (data ?? []) as HistoryRow[] });
  }

  function detail(g: Grant): string {
    const extras = [g.allow_campaigns && 'campanhas', g.allow_ai_training && 'Agente de IA'].filter(Boolean);
    const role = `${externalRoleLabel(g.role)} · ${durationLabel(g.duration_hours)}${extras.length ? ` · liberado: ${extras.join(' e ')}` : ''}`;
    if (g.status === 'active') return `${role} · vence em ${timeLeft(g.access_expires_at!)} (${fmt(g.access_expires_at)}) · por ${g.granted_by_name ?? '—'}`;
    if (g.status === 'pending') return `${role} · convite vence em ${timeLeft(g.invite_expires_at)} · aguardando aceite`;
    if (g.status === 'expired') return `${role} · venceu em ${fmt(g.access_expires_at)} · autorizado por ${g.granted_by_name ?? '—'}`;
    if (g.status === 'invite_expired') return `${role} · convite venceu em ${fmt(g.invite_expires_at)} sem aceite`;
    if (g.status === 'declined') return `${role} · recusado em ${fmt(g.ended_at)}`;
    return `${role} · ${g.status === 'canceled' ? 'cancelado' : 'revogado'} em ${fmt(g.ended_at)} por ${g.ended_by_name ?? '—'}`;
  }

  return <section className="td-card p-5 xl:col-span-2" data-testid="external-access-card">
    <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-center gap-3"><span className="td-icon"><KeyRound size={20} /></span><div>
        <h2 className="td-title">Acessos externos</h2>
        <p className="text-xs text-slate-400">Pessoas de fora da empresa com acesso por tempo limitado. Não ocupam assento do plano.</p>
      </div></div>
      <div className="flex items-center gap-3">
        {limit && !locked && <span className="text-xs text-slate-500">{limit.active} de {limit.max} ativos</span>}
        <button disabled={locked || full || !roles.length} onClick={() => openForm()} className="td-btn td-btn-primary disabled:opacity-50"><Plus size={14} />Conceder acesso</button>
      </div>
    </div>
    {locked && <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-tendi-mist p-4 text-xs text-tendi-indigo" data-testid="external-access-locked"><p><b>Acesso externo é um recurso do plano Pro ou Business.</b> Dê acesso por tempo limitado a agências, consultores ou a quem cobre férias, sem ocupar assento: até 5 acessos ativos no Pro e 10 no Business.{(grants ?? []).some(g => g.status === 'active') && ' Os acessos ativos de antes da troca de plano seguem até o fim do prazo, sem renovação.'}</p>{actorRole === 'owner' && <Link href={withOrganization('/assinatura', organizationId)} className="td-btn td-btn-primary">Ver planos</Link>}</div>}
    {!locked && full && <p className="mb-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-800" data-testid="external-access-full">Seu plano permite {limit!.max} acessos externos ativos ao mesmo tempo e todos estão em uso. Revogue um acesso ou espere um vencer para conceder outro. Convites pendentes, vencidos e revogados não contam.</p>}

    <div className="mb-2 flex flex-wrap gap-1">{TABS.map(t => <button key={t.key} onClick={() => setTab(t.key)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${tab === t.key ? 'bg-tendi-mist text-tendi-indigo' : 'text-slate-500 hover:bg-tendi-haze'}`}>{t.label} · {counts[t.key] ?? 0}</button>)}</div>

    {grants === null ? <div className="grid h-24 place-items-center"><Loader2 className="animate-spin text-tendi-indigo" /></div>
      : !visible.length ? <p className="py-6 text-center text-xs text-slate-400">Nada por aqui.</p>
      : <div className="divide-y divide-tendi-line/70">{visible.map(g => <div key={g.id} className="flex flex-wrap items-center gap-3 py-3" data-testid="external-access-row">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-slate-800">{g.grantee_name ? `${g.grantee_name} · ${g.grantee_email}` : g.grantee_email}</p>
          <p className="text-xs text-slate-500">{detail(g)}</p>
          {g.reason && <p className="text-[11px] text-slate-400">Motivo: {g.reason}</p>}
        </div>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONE[STATUS_INFO[g.status].tone]}`}>{STATUS_INFO[g.status].label}</span>
        <div className="flex flex-wrap gap-1.5">
          <button onClick={() => void openHistory(g)} className="td-btn td-btn-secondary !px-2.5 !py-1.5 text-xs"><History size={13} />Histórico</button>
          {g.status === 'pending' && <button disabled={busy === g.id} onClick={() => void resend(g)} className="td-btn td-btn-secondary !px-2.5 !py-1.5 text-xs">Reenviar</button>}
          {(g.status === 'active' || g.status === 'expired' || g.status === 'invite_expired') && roles.includes(g.role) && <button disabled={locked || full} onClick={() => openForm(g)} className="td-btn td-btn-secondary !px-2.5 !py-1.5 text-xs disabled:opacity-50">Renovar</button>}
          {(g.status === 'active' || g.status === 'pending') && <button disabled={busy === g.id} onClick={() => void revoke(g)} className="td-btn !px-2.5 !py-1.5 text-xs text-rose-600 ring-1 ring-rose-200 hover:bg-rose-50">{g.status === 'pending' ? 'Cancelar' : 'Revogar'}</button>}
        </div>
      </div>)}</div>}

    {form && <div className="fixed inset-0 z-50 grid place-items-center bg-tendi-night/50 p-4" role="dialog" aria-modal="true" aria-label="Conceder acesso externo">
      <form onSubmit={submit} className="w-full max-w-md animate-pop rounded-2xl bg-white p-5 shadow-pop">
        <div className="mb-4 flex items-center justify-between"><h3 className="td-title">{form.renewedFrom ? 'Renovar acesso externo' : 'Conceder acesso externo'}</h3><button type="button" onClick={() => setForm(null)} aria-label="Fechar" className="td-icon-btn"><X size={16} /></button></div>
        <label className="mb-3 block"><span className="td-label">E-mail da conta TendiDesk</span>
          <input type="email" required value={form.email} readOnly={Boolean(form.renewedFrom)} onChange={e => setForm({ ...form, email: e.target.value })} className="td-input" placeholder="pessoa@agencia.com" />
          <span className="mt-1 block text-[11px] text-slate-400">Sem conta ainda? Ela cria uma conta grátis ao aceitar, sem empresa própria.</span>
        </label>
        <fieldset className="mb-3"><legend className="td-label">Papel</legend><div className="flex flex-wrap gap-2">
          {(['admin', 'manager', 'agent'] as ExternalRole[]).map(r => <label key={r} className={`cursor-pointer rounded-xl px-3 py-2 text-xs font-semibold ring-1 ${!roles.includes(r) ? 'cursor-not-allowed opacity-40 ring-tendi-line' : form.role === r ? 'bg-tendi-mist text-tendi-indigo ring-tendi-indigo' : 'ring-tendi-line'}`}>
            <input type="radio" name="role" className="sr-only" disabled={!roles.includes(r)} checked={form.role === r} onChange={() => setForm({ ...form, role: r })} />{externalRoleLabel(r)}</label>)}
        </div>{actorRole !== 'owner' && <span className="mt-1 block text-[11px] text-slate-400">Administrador externo só o dono concede. Dono nunca.</span>}</fieldset>
        <fieldset className="mb-3"><legend className="td-label">Validade do acesso</legend><div className="flex flex-wrap gap-2">
          {EXTERNAL_DURATIONS.map(d => <label key={d.hours} className={`cursor-pointer rounded-xl px-3 py-2 text-xs font-semibold ring-1 ${form.hours === d.hours ? 'bg-tendi-mist text-tendi-indigo ring-tendi-indigo' : 'ring-tendi-line'}`}>
            <input type="radio" name="hours" className="sr-only" checked={form.hours === d.hours} onChange={() => setForm({ ...form, hours: d.hours })} />{d.label}</label>)}
        </div><span className="mt-1 block text-[11px] text-slate-400">Conta a partir do aceite. O convite vale 7 dias.</span></fieldset>
        {actorRole === 'owner' && <fieldset className="mb-3"><legend className="td-label">Liberações só neste acesso (opcional)</legend>
          <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={form.campaigns} onChange={e => setForm({ ...form, campaigns: e.target.checked })} />Pode disparar campanhas</label>
          <label className="mt-1 flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={form.aiTraining} onChange={e => setForm({ ...form, aiTraining: e.target.checked })} />Pode editar o prompt e a base de conhecimento do Agente de IA</label>
          <span className="mt-1 block text-[11px] text-slate-400">Sem marcar, ficam só com os membros. A liberação fica registrada no histórico.</span>
        </fieldset>}
        <label className="mb-3 block"><span className="td-label">Motivo (opcional)</span>
          <input value={form.reason} maxLength={300} onChange={e => setForm({ ...form, reason: e.target.value })} className="td-input" placeholder="Ex.: configurar os chatbots da campanha" />
        </label>
        <p className="mb-4 rounded-xl bg-tendi-haze/80 p-3 text-[11px] leading-5 text-slate-600">Acesso externo <b>não pode</b>: convidar pessoas, conceder outro acesso externo, ver ou alterar plano e cobrança, conectar ou desconectar canais, mexer em integrações, gerar código de suporte, exportar ou excluir contatos e conversas, ou excluir a empresa.</p>
        <div className="flex justify-end gap-2"><button type="button" onClick={() => setForm(null)} className="td-btn td-btn-secondary">Cancelar</button><button disabled={saving} className="td-btn td-btn-primary disabled:opacity-50">{saving && <Loader2 size={14} className="animate-spin" />}Enviar convite</button></div>
      </form>
    </div>}

    {history && <div className="fixed inset-0 z-50 grid place-items-center bg-tendi-night/50 p-4" role="dialog" aria-modal="true" aria-label="Histórico do acesso">
      <div className="w-full max-w-md animate-pop rounded-2xl bg-white p-5 shadow-pop">
        <div className="mb-3 flex items-center justify-between"><h3 className="td-title">Histórico · {history.grant.grantee_email}</h3><button onClick={() => setHistory(null)} aria-label="Fechar" className="td-icon-btn"><X size={16} /></button></div>
        <ol className="max-h-[60vh] space-y-2 overflow-y-auto">{history.rows.map((row, i) => <li key={i} className="rounded-xl bg-tendi-haze/60 px-3 py-2 text-xs">
          <b className="text-slate-700">{EVENT_LABEL[row.event] ?? row.event}</b> · {fmt(row.created_at)}
          <span className="block text-slate-500">{row.actor_name ? `por ${row.actor_name}` : 'automático'}{row.role ? ` · ${externalRoleLabel(row.role)}` : ''}{row.event === 'granted' && (row.details?.campaigns || row.details?.ai_training) ? ` · liberou ${[row.details?.campaigns && 'campanhas', row.details?.ai_training && 'Agente de IA'].filter(Boolean).join(' e ')}` : ''}{row.ip ? ` · IP ${row.ip}` : ''}</span>
        </li>)}</ol>
      </div>
    </div>}
  </section>;
}
