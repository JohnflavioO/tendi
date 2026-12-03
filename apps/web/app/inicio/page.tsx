'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CalendarDays, Hand, Inbox, Loader2, MessageCircleWarning, Target, UserPlus, Wallet } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { currentOrganizationId, withOrganization } from '@/lib/current-organization';
import { WorkspaceShell } from '@/components/workspace-shell';
import { Metric } from '@/components/ui';
import { formatBRL } from '@/lib/money';
import { useWorkspaceRole } from '@/lib/use-workspace-role';
import { canAccess } from '@/lib/team';

type Overview = {
  open: number; unread: number; waiting: number;
  appointmentsToday: number; nextAppointment: string | null;
  openDeals: number; openValue: number; newContacts: number;
};

const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

/** Visão geral do workspace: o que precisa de atenção hoje, com atalho para cada tela. */
export default function HomePage() {
  const [organizationId, setOrganizationId] = useState('');
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const { role } = useWorkspaceRole(organizationId);

  useEffect(() => {
    (async () => {
      const supabase = createClient() as any;
      const id = await currentOrganizationId(supabase);
      if (!id) return;
      setOrganizationId(id);
      const today = startOfToday();
      const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
      const weekAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
      const [conversations, appointments, deals, contacts] = await Promise.all([
        supabase.from('conversations').select('id,unread_count,ai_mode,assigned_to').eq('organization_id', id).neq('status', 'closed'),
        supabase.from('appointments').select('starts_at,status').eq('organization_id', id).gte('starts_at', today.toISOString()).lt('starts_at', tomorrow.toISOString()).neq('status', 'cancelled').order('starts_at'),
        supabase.from('opportunities').select('amount,crm_stages(final_type)').eq('organization_id', id),
        supabase.from('contacts').select('id', { count: 'exact', head: true }).eq('organization_id', id).gte('created_at', weekAgo.toISOString()),
      ]);
      for (const result of [conversations, appointments, deals, contacts]) if (result.error) throw result.error;
      const convs = (conversations.data ?? []) as Array<{ unread_count: number; ai_mode: string | null; assigned_to: string | null }>;
      const appts = (appointments.data ?? []) as Array<{ starts_at: string; status: string }>;
      const openDeals = ((deals.data ?? []) as Array<{ amount: number | null; crm_stages: { final_type: string | null } | Array<{ final_type: string | null }> | null }>)
        .filter(deal => { const stage = Array.isArray(deal.crm_stages) ? deal.crm_stages[0] : deal.crm_stages; return !stage?.final_type || stage.final_type === 'open'; });
      const next = appts.find(item => Date.parse(item.starts_at) >= Date.now() && item.status !== 'completed');
      setData({
        open: convs.length,
        unread: convs.filter(item => item.unread_count > 0).length,
        waiting: convs.filter(item => item.ai_mode === 'handoff' && !item.assigned_to).length,
        appointmentsToday: appts.length,
        nextAppointment: next ? new Date(next.starts_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : null,
        openDeals: openDeals.length,
        openValue: openDeals.reduce((total, deal) => total + Number(deal.amount || 0), 0),
        newContacts: contacts.count ?? 0,
      });
    })().catch(e => setError(e instanceof Error ? e.message : 'Não foi possível carregar o painel.'));
  }, []);

  const link = (href: string) => withOrganization(href, organizationId);
  const tile = (href: string, area: Parameters<typeof canAccess>[1], node: React.ReactNode) =>
    role === undefined || canAccess(role, area) ? <Link href={link(href)} className="block rounded-card transition hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-tendi-indigo">{node}</Link> : <div>{node}</div>;

  return <WorkspaceShell title="Início" description={`Resumo de hoje, ${new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })}`}>
    {error && <p role="alert" className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-xs text-rose-700 ring-1 ring-inset ring-rose-600/10">{error}</p>}
    {!data ? !error && <div className="grid h-48 place-items-center"><Loader2 className="animate-spin text-tendi-indigo" /></div> : <>
      <h2 className="mb-3 text-sm font-semibold text-slate-500">Atendimento</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
        {tile('/inbox', 'inbox', <Metric label="Conversas abertas" value={data.open} icon={Inbox} hint="No Inbox agora" />)}
        {tile('/inbox', 'inbox', <Metric label="Não lidas" value={data.unread} icon={MessageCircleWarning} tone="magenta" hint="Conversas com mensagem nova" />)}
        {tile('/inbox', 'inbox', <Metric label="Aguardando atendente" value={data.waiting} icon={Hand} tone="teal" hint="A IA passou para a equipe" className="col-span-2 md:col-span-1" />)}
      </div>
      <h2 className="mb-3 mt-7 text-sm font-semibold text-slate-500">Agenda e vendas</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        {tile('/agendar', 'agenda', <Metric label="Agendamentos hoje" value={data.appointmentsToday} icon={CalendarDays} hint={data.nextAppointment ? `Próximo às ${data.nextAppointment}` : 'Nenhum a seguir hoje'} />)}
        {tile('/crm', 'crm', <Metric label="Oportunidades abertas" value={data.openDeals} icon={Target} hint="No funil do CRM" />)}
        {tile('/crm', 'crm', <Metric label="Valor em aberto" value={formatBRL(data.openValue)} icon={Wallet} tone="teal" hint="Soma das etapas abertas" />)}
        {tile('/contatos', 'contatos', <Metric label="Contatos novos" value={data.newContacts} icon={UserPlus} tone="magenta" hint="Nos últimos 7 dias" />)}
      </div>
      {role && canAccess(role, 'relatorios') && <p className="mt-6 text-sm text-slate-500">Para ver por período e exportar, abra <Link href={link('/relatorios')} className="font-semibold text-tendi-indigo hover:underline">Relatórios</Link>.</p>}
    </>}
  </WorkspaceShell>;
}
