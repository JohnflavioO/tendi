'use client';

import { useEffect, useMemo, useState } from 'react';
import { Bot, ChartNoAxesCombined, ClipboardCheck, MessageCircle, Users, Target, CheckCircle2, Clock3, Loader2, Download, Info, Star } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { currentOrganizationId } from '@/lib/current-organization';
import { WorkspaceShell } from '@/components/workspace-shell';
import { Card, Metric } from '@/components/ui';
import { REPORT_PERIODS, periodStart, reportCsv, summarizeReport, type ReportPeriod, type ReportRows } from '@/lib/reports';
import { useWorkspaceRole } from '@/lib/use-workspace-role';
import { CLOSURE_REASONS, CLOSURE_REASON_LABEL, isClosureReason, summarizeClosures } from '@/lib/closure';

type Closure = { id: string; reason: string; rating: number | null; customer_rating: number | null; comment: string | null; closed_by_type: string; closed_by_name: string; created_at: string };

const money = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function ReportsPage() {
  const [rows, setRows] = useState<ReportRows | null>(null);
  const [period, setPeriod] = useState<ReportPeriod>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // Encerramentos classificados (opção de Configurações). null = indisponível ou ainda sem nenhum.
  const [closures, setClosures] = useState<Closure[] | null>(null);
  const [organizationId, setOrganizationId] = useState<string | null>(null);
  // Acesso externo não exporta dados da empresa.
  const { externalUntil } = useWorkspaceRole(organizationId);

  useEffect(() => {
    async function load() {
      const supabase = createClient() as any;
      // Mesma empresa e mesma base (com as mesmas permissões) do Inbox, Contatos e CRM.
      const id = await currentOrganizationId(supabase);
      if (!id) { setLoading(false); return; }
      setOrganizationId(id);
      const [contacts, conversations, opportunities] = await Promise.all([
        supabase.from('contacts').select('id,created_at').eq('organization_id', id),
        supabase.from('conversations').select('id,status,channel,created_at').eq('organization_id', id),
        supabase.from('opportunities').select('id,amount,created_at,crm_stages(final_type)').eq('organization_id', id),
      ]);
      for (const result of [contacts, conversations, opportunities]) if (result.error) throw result.error;
      setRows({ contacts: contacts.data ?? [], conversations: conversations.data ?? [], opportunities: opportunities.data ?? [] });
      const closed = await supabase.from('conversation_closures').select('id,reason,rating,customer_rating,comment,closed_by_type,closed_by_name,created_at').eq('organization_id', id).order('created_at', { ascending: false }).limit(2000);
      setClosures(!closed.error && closed.data?.length ? closed.data as Closure[] : null);
      setLoading(false);
    }
    void load().catch(e => { setError(e instanceof Error ? e.message : 'Não foi possível carregar os relatórios.'); setLoading(false); });
  }, []);

  const stats = useMemo(() => (rows ? summarizeReport(rows, period) : null), [rows, period]);
  const closuresInPeriod = useMemo(() => {
    if (!closures) return null;
    const start = periodStart(period);
    return start ? closures.filter(item => Date.parse(item.created_at) >= start.getTime()) : closures;
  }, [closures, period]);
  const closureStats = useMemo(() => closuresInPeriod ? summarizeClosures(closuresInPeriod) : null, [closuresInPeriod]);
  const periodLabel = REPORT_PERIODS.find(item => item.value === period)?.label ?? '';

  function exportCsv() {
    if (!stats) return;
    const blob = new Blob(['﻿' + reportCsv(stats, periodLabel)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `relatorio-tendidesk-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const actions = <div className="flex flex-wrap items-center gap-2">
    <label className="sr-only" htmlFor="report-period">Período</label>
    <select id="report-period" value={period} onChange={e => setPeriod(e.target.value as ReportPeriod)} className="td-input h-9 w-auto py-0 text-[13px]">
      {REPORT_PERIODS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
    </select>
    {!externalUntil && <button type="button" onClick={exportCsv} disabled={!stats} className="td-btn td-btn-secondary td-btn-sm"><Download size={14} /> Exportar CSV</button>}
  </div>;

  const scope = period === 'all' ? '' : ' no período';
  return <WorkspaceShell title="Relatórios" description="Indicadores consolidados do seu workspace" actions={actions}>
    {error && <p role="alert" className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-xs text-rose-700 ring-1 ring-inset ring-rose-600/10">{error}</p>}
    {loading || !stats ? <div className="grid h-48 place-items-center">{loading ? <Loader2 className="animate-spin text-tendi-indigo" /> : <p className="text-sm text-slate-500">Nenhum workspace encontrado.</p>}</div> : <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 xl:grid-cols-5">
        <Metric label="Contatos" value={stats.contacts} icon={Users} hint={period === 'all' ? 'Mesmo total da tela Contatos' : 'Cadastrados no período'} />
        <Metric label="Conversas" value={stats.conversations} icon={MessageCircle} tone="teal" hint={period === 'all' ? 'Mesmo total do Inbox' : 'Iniciadas no período'} />
        <Metric label="Abertas agora" value={stats.open} icon={Clock3} tone="magenta" hint={`Aguardando a equipe${scope}`} />
        <Metric label="Oportunidades" value={stats.opportunities} icon={Target} hint={period === 'all' ? 'Mesmo total do CRM' : 'Criadas no período'} />
        <Metric label="Vendas ganhas" value={stats.won} icon={CheckCircle2} tone="teal" hint={`${stats.conversion}% de conversão`} className="col-span-2 md:col-span-1" />
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card title="Pipeline comercial" description={`Oportunidades${scope}, como no CRM`} icon={ChartNoAxesCombined} tone="teal">
          <div className="grid grid-cols-2 gap-3">
            <div><p className="td-eyebrow">Valor em aberto</p><p className="mt-2 text-[26px] font-semibold leading-none tracking-tight tabular-nums text-tendi-teal">{money(stats.openValue)}</p></div>
            <div><p className="td-eyebrow">Ganho</p><p className="mt-2 text-[26px] font-semibold leading-none tracking-tight tabular-nums text-tendi-navy">{money(stats.wonValue)}</p></div>
          </div>
          <div className="mt-6 flex items-center justify-between text-xs"><span className="font-semibold text-slate-600">Taxa de conversão</span><span className="font-semibold tabular-nums text-tendi-navy">{stats.conversion}%</span></div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-tendi-haze ring-1 ring-inset ring-tendi-line/70"><div className="h-full rounded-full bg-gradient-to-r from-tendi-teal to-[#0A7F8C] transition-all duration-700" style={{ width: stats.conversion + '%' }} /></div>
          <p className="mt-2 text-[11px] text-slate-400">{stats.won} de {stats.opportunities} oportunidades ganhas</p>
        </Card>
        <Card title="Atendimento" description={`Distribuição das conversas${scope}`} icon={MessageCircle} tone="magenta">
          <div className="grid grid-cols-2 gap-3">
            <div className="td-subtle p-4"><p className="td-eyebrow">Abertas</p><p className="mt-2 text-[28px] font-semibold leading-none tabular-nums text-tendi-magenta">{stats.open}</p></div>
            <div className="td-subtle p-4"><p className="td-eyebrow">Encerradas</p><p className="mt-2 text-[28px] font-semibold leading-none tabular-nums text-tendi-teal">{stats.closed}</p></div>
          </div>
          {stats.byChannel.length > 0 && <ul className="mt-4 space-y-1.5 text-[13px] text-slate-600">{stats.byChannel.map(item => <li key={item.channel} className="flex justify-between"><span>{item.label}</span><span className="font-semibold tabular-nums text-tendi-navy">{item.count}</span></li>)}</ul>}
        </Card>
      </div>
      {closureStats && closuresInPeriod && <Card className="mt-6" title="Encerramentos classificados" description={`Atendimentos encerrados com motivo${scope}, pela equipe e pelo agente de IA`} icon={ClipboardCheck} tone="teal">
        {closureStats.total === 0 ? <p className="text-sm text-slate-500">Nenhum encerramento classificado neste período.</p> : <div className="grid gap-5 lg:grid-cols-3">
          <div>
            <div className="grid grid-cols-2 gap-3">
              <div className="td-subtle p-4"><p className="td-eyebrow">Encerrados</p><p className="mt-2 text-[28px] font-semibold leading-none tabular-nums text-tendi-teal">{closureStats.total}</p></div>
              <div className="td-subtle p-4"><p className="td-eyebrow">Nota da equipe</p><p className="mt-2 flex items-center gap-1.5 text-[28px] font-semibold leading-none tabular-nums text-tendi-navy">{closureStats.averageRating ?? '—'}{closureStats.averageRating !== null && <Star size={18} className="fill-amber-400 text-amber-400" />}</p><p className="mt-1 text-[11px] text-slate-400">{closureStats.rated} com nota</p></div>
              <div className="td-subtle p-4"><p className="td-eyebrow">Nota dos clientes</p><p className="mt-2 flex items-center gap-1.5 text-[28px] font-semibold leading-none tabular-nums text-tendi-navy">{closureStats.averageCustomerRating ?? '—'}{closureStats.averageCustomerRating !== null && <Star size={18} className="fill-amber-400 text-amber-400" />}</p><p className="mt-1 text-[11px] text-slate-400">{closureStats.customerRated} responderam</p></div>
            </div>
            <ul className="mt-4 space-y-1.5 text-[13px] text-slate-600">{CLOSURE_REASONS.map(reason => <li key={reason} className="flex justify-between"><span>{CLOSURE_REASON_LABEL[reason]}</span><span className="font-semibold tabular-nums text-tendi-navy">{closureStats.byReason[reason]}</span></li>)}</ul>
          </div>
          <div>
            <p className="td-eyebrow mb-2">Quem encerrou</p>
            <ul className="space-y-1.5 text-[13px] text-slate-600">{closureStats.byPerson.map(person => <li key={(person.ai ? 'ai:' : 'user:') + person.name} className="flex items-center justify-between gap-2"><span className="flex min-w-0 items-center gap-1.5">{person.ai ? <Bot size={14} className="shrink-0 text-tendi-magenta" /> : <Users size={14} className="shrink-0 text-tendi-indigo" />}<span className="truncate">{person.name}</span>{person.ai && <span className="td-badge td-badge-magenta">IA</span>}</span><span className="font-semibold tabular-nums text-tendi-navy">{person.count}</span></li>)}</ul>
          </div>
          <div>
            <p className="td-eyebrow mb-2">Últimos encerramentos</p>
            <ul className="space-y-2 text-[13px]">{closuresInPeriod.slice(0, 6).map(item => <li key={item.id} className="rounded-xl bg-tendi-haze/60 px-3 py-2"><p className="font-semibold text-slate-700">{isClosureReason(item.reason) ? CLOSURE_REASON_LABEL[item.reason] : 'Outro'}{item.rating ? ` · equipe ${item.rating}/5` : ''}{item.customer_rating ? ` · cliente ${item.customer_rating}/5` : ''}</p><p className="text-[12px] text-slate-500">{item.closed_by_name}{item.closed_by_type === 'ai' ? ' (IA)' : ''} · {new Date(item.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</p>{item.comment && <p className="mt-0.5 line-clamp-2 text-[12px] text-slate-500">&ldquo;{item.comment}&rdquo;</p>}</li>)}</ul>
          </div>
        </div>}
      </Card>}
      <div className="mt-6 flex items-start gap-3 rounded-2xl border border-tendi-line/80 bg-white p-4 text-[12.5px] leading-5 text-slate-500">
        <Info size={16} className="mt-0.5 shrink-0 text-tendi-indigo" />
        <p><b className="text-slate-700">Como contamos.</b> Contatos são todas as pessoas cadastradas, inclusive quem ainda não conversou. Conversas são os atendimentos do Inbox, abertos e encerrados, de todos os canais (uma mesma pessoa pode ter mais de uma conversa). Oportunidades são os cards do funil do CRM. Por isso os três números não precisam ser iguais entre si, mas cada um bate com a tela de origem.</p>
      </div>
    </>}
  </WorkspaceShell>;
}
