'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bot, CalendarCheck, CalendarClock, CalendarDays, CalendarPlus, Check, Clock, Hand, Loader2, MessageCircle, MessageCircleReply,
  MessageSquareText, RefreshCw, Target, TrendingUp, type LucideIcon,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { requestedOrganizationId, resolveCurrentOrganization, withOrganization } from '@/lib/current-organization';
import { WorkspaceShell } from '@/components/workspace-shell';
import { ChannelBadge } from '@/components/inbox/channel-badge';
import { AppointmentDialog, type AppointmentDraft } from '@/components/agenda/appointment-dialog';
import { APPOINTMENT_COLUMNS, type AgendaOrganization, type Appointment, type HoursRow, type Professional, type Service } from '@/components/agenda/types';
import { DEFAULT_TIME_ZONE, STATUS_INFO, dayRange, isSegment, localParts, resolveSegmentLabels } from '@/lib/agenda';
import { channelLabel } from '@/lib/channels';
import { formatBRL } from '@/lib/money';
import { useWorkspaceRole } from '@/lib/use-workspace-role';
import { canAccess } from '@/lib/team';
import { FOLLOW_UP_DAYS, aiDaySummary, daysSince, formatWaiting, isOpenStage, isStalled, waitingSince, type ThreadMessage } from '@/lib/meu-dia';

type Waiting = { id: string; channel: string; name: string; since: string };
type Deal = { id: string; title: string; amount: number; contactId: string; contactName: string; contactPhone: string | null; stage: string; updatedAt: string };
type Day = {
  waiting: Waiting[];
  appointments: Appointment[];
  stalled: Deal[];
  openDeals: number;
  ai: { name: string; replied: number; handoff: number; booked: number } | null;
};
type Setup = { professionals: Professional[]; services: Service[]; hours: HoursRow[] };

const one = <T,>(value: T | T[] | null | undefined): T | null => Array.isArray(value) ? value[0] ?? null : value ?? null;
const errorText = (err: unknown, fallback: string) => err instanceof Error ? err.message : fallback;
/** Quantos itens cada lista mostra; o resto fica a um clique, na tela da área. */
const SHOW = 8;

/** Início: "Meu dia". O que pede ação hoje, com um botão que leva direto para a tela certa. */
export default function HomePage() {
  const supabase = useMemo(() => createClient() as any, []);
  const [organization, setOrganization] = useState<AgendaOrganization | null>(null);
  const [userId, setUserId] = useState('');
  const [data, setData] = useState<Day | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [draft, setDraft] = useState<AppointmentDraft | null>(null);
  const [savingId, setSavingId] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const { role } = useWorkspaceRole(organization?.id);
  // ai_usage_events: o banco só libera a leitura para supervisor ou acima.
  const canSeeAi = canAccess(role, 'relatorios');
  const timeZone = organization?.timezone || DEFAULT_TIME_ZONE;

  const load = useCallback(async (org: AgendaOrganization, withAi: boolean) => {
    const zone = org.timezone || DEFAULT_TIME_ZONE;
    const today = dayRange(localParts(new Date(), zone).day, zone);
    const [conversations, appointments, deals, agent, events, aiBooked] = await Promise.all([
      // Conversas abertas com as últimas mensagens: a última do cliente sem resposta = esperando.
      supabase.from('conversations')
        .select('id,channel,contacts(full_name,phone_e164),last:messages(direction,created_at)')
        .eq('organization_id', org.id).neq('status', 'closed')
        .order('created_at', { referencedTable: 'messages', ascending: false }).limit(15, { referencedTable: 'messages' }),
      supabase.from('appointments').select(APPOINTMENT_COLUMNS).eq('organization_id', org.id)
        .gte('starts_at', today.from.toISOString()).lt('starts_at', today.to.toISOString()).neq('status', 'cancelled').order('starts_at'),
      supabase.from('opportunities').select('id,title,amount,contact_id,updated_at,contacts(full_name,phone_e164),crm_stages(name,final_type)').eq('organization_id', org.id),
      supabase.from('ai_agents').select('name').eq('organization_id', org.id).maybeSingle(),
      withAi
        ? supabase.from('ai_usage_events').select('conversation_id,outcome').eq('organization_id', org.id).in('outcome', ['replied', 'handoff'])
          .gte('created_at', today.from.toISOString()).lt('created_at', today.to.toISOString())
        : Promise.resolve({ data: [], error: null }),
      // Agendamentos que o agente de IA marcou hoje.
      supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('organization_id', org.id).eq('source', 'ai')
        .gte('created_at', today.from.toISOString()).lt('created_at', today.to.toISOString()),
    ]);
    for (const result of [conversations, appointments, deals, events, aiBooked]) if (result.error) throw new Error(result.error.message);

    const waiting = ((conversations.data ?? []) as Array<{ id: string; channel: string; contacts: unknown; last: ThreadMessage[] | null }>)
      .map(row => {
        const contact = one(row.contacts as { full_name: string | null; phone_e164: string | null } | null);
        const since = waitingSince(row.last);
        return since ? { id: row.id, channel: row.channel, name: contact?.full_name?.trim() || contact?.phone_e164 || `${channelLabel(row.channel)} · contato sem número cadastrado`, since } : null;
      })
      .filter((row): row is Waiting => Boolean(row))
      .sort((a, b) => Date.parse(a.since) - Date.parse(b.since));

    const now = new Date();
    const open = ((deals.data ?? []) as Array<{ id: string; title: string; amount: number | null; contact_id: string; updated_at: string; contacts: unknown; crm_stages: unknown }>)
      .map(row => ({ row, stage: one(row.crm_stages as { name: string; final_type: string | null } | null) }))
      .filter(({ stage }) => isOpenStage(stage?.final_type));
    const stalled = open
      .filter(({ row }) => isStalled(row.updated_at, now))
      .map(({ row, stage }) => ({
        id: row.id, title: row.title, amount: Number(row.amount || 0), contactId: row.contact_id,
        contactName: one(row.contacts as { full_name: string | null } | null)?.full_name?.trim() || one(row.contacts as { phone_e164: string | null } | null)?.phone_e164 || 'Contato sem nome',
        contactPhone: one(row.contacts as { phone_e164: string | null } | null)?.phone_e164 ?? null,
        stage: stage?.name ?? 'Sem etapa', updatedAt: row.updated_at,
      }))
      .sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt));

    const agentName = (agent.data as { name?: string } | null)?.name;
    setData({
      waiting,
      appointments: (appointments.data ?? []) as Appointment[],
      stalled,
      openDeals: open.length,
      ai: withAi ? { name: agentName || 'Agente de IA', ...aiDaySummary((events.data ?? []) as Array<{ conversation_id: string | null; outcome: string }>, aiBooked.count ?? 0) } : null,
    });
  }, [supabase]);

  // Empresa da pessoa (a do endereço ou a primeira), com fuso e nomes da agenda.
  useEffect(() => {
    let active = true;
    (async () => {
      const { data: session } = await supabase.auth.getSession();
      const id = session.session?.user?.id as string | undefined;
      if (!id) return;
      const current = await resolveCurrentOrganization<AgendaOrganization>(supabase, id, 'id,name,slug,timezone,business_segment,agenda_settings,address', requestedOrganizationId());
      if (!active) return;
      setUserId(id);
      setOrganization(current.organization);
    })().catch(err => { if (active) setError(errorText(err, 'Não foi possível carregar o seu dia.')); });
    return () => { active = false; };
  }, [supabase]);

  useEffect(() => {
    if (!organization || role === undefined) return;
    let active = true;
    load(organization, canSeeAi).catch(err => { if (active) setError(errorText(err, 'Não foi possível carregar o seu dia.')); });
    return () => { active = false; };
  }, [organization, role, canSeeAi, load]);

  async function refresh() {
    if (!organization) return;
    setRefreshing(true);
    setError('');
    try { await load(organization, canSeeAi); } catch (err) { setError(errorText(err, 'Não foi possível atualizar.')); } finally { setRefreshing(false); }
  }

  /** Mesma ação "Confirmar" da agenda: status confirmado e hora da confirmação. */
  async function confirm(appointment: Appointment) {
    if (!organization) return;
    setSavingId(appointment.id);
    const { error: updateError } = await supabase.from('appointments').update({ status: 'confirmed', confirmed_at: new Date().toISOString() })
      .eq('id', appointment.id).eq('organization_id', organization.id);
    setSavingId('');
    if (updateError) { setError(`Não foi possível confirmar: ${updateError.message}`); return; }
    setData(current => current && ({ ...current, appointments: current.appointments.map(item => item.id === appointment.id ? { ...item, status: 'confirmed' } : item) }));
  }

  /** Remarcar: abre o mesmo diálogo da agenda (troca dia e horário e avisa o cliente). */
  async function reschedule(appointment: Appointment) {
    if (!organization) return;
    if (!setup) {
      const [professionals, services, hours] = await Promise.all([
        supabase.from('agenda_professionals').select('id,name,color,is_active,position').eq('organization_id', organization.id).order('position').order('created_at'),
        supabase.from('agenda_services').select('id,name,duration_minutes,price_cents,is_active').eq('organization_id', organization.id).order('name'),
        supabase.from('agenda_hours').select('id,professional_id,weekday,starts,ends').eq('organization_id', organization.id),
      ]);
      const failure = professionals.error ?? services.error ?? hours.error;
      if (failure) { setError(failure.message); return; }
      setSetup({ professionals: professionals.data ?? [], services: services.data ?? [], hours: hours.data ?? [] });
    }
    setDraft({ day: localParts(appointment.starts_at, timeZone).day, appointment });
  }

  const link = (href: string) => withOrganization(href, organization?.id);
  const segment = isSegment(organization?.business_segment) ? organization!.business_segment as Parameters<typeof resolveSegmentLabels>[0] : 'other';
  const labels = resolveSegmentLabels(segment, organization?.agenda_settings);
  const time = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone });
  const pending = data?.appointments.filter(item => item.status === 'scheduled' || item.status === 'confirmed').length ?? 0;
  const bigButton = 'td-btn h-11 px-5 text-[15px]';

  return <WorkspaceShell
    title="Meu dia"
    description={`O que precisa de você hoje, ${new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })}`}
    actions={<button type="button" onClick={() => void refresh()} disabled={refreshing || !data} aria-label="Atualizar" title="Atualizar" className="td-icon-btn"><RefreshCw size={18} className={refreshing ? 'animate-spin' : ''} /></button>}
  >
    <div className="text-[15px] leading-[1.55] text-slate-800 md:text-base">
      {error && <p role="alert" className="mb-5 rounded-xl bg-rose-50 px-4 py-3 text-rose-800 ring-1 ring-inset ring-rose-600/15">{error}</p>}
      {!data ? !error && <div className="grid h-48 place-items-center"><Loader2 className="animate-spin text-tendi-indigo" /></div> : <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
          <DayNumber label="Mensagens sem resposta" value={data.waiting.length} icon={MessageCircleReply} tone="magenta" />
          <DayNumber label="Agendamentos de hoje" value={data.appointments.length} icon={CalendarDays} tone="teal" hint={pending ? `${pending} ainda por atender` : undefined} />
          <DayNumber label="Follow-ups atrasados" value={data.stalled.length} icon={Clock} tone="amber" hint={`Parados há mais de ${FOLLOW_UP_DAYS} dias`} />
          <DayNumber label="Oportunidades abertas" value={data.openDeals} icon={Target} tone="indigo" />
        </div>

        <div className="mt-8 space-y-8">
          <Section id="responder" title="Responder agora" icon={MessageCircleReply} count={data.waiting.length} more={data.waiting.length > SHOW ? { href: link('/inbox'), label: `Ver todas as ${data.waiting.length} no Inbox` } : undefined}>
            {data.waiting.slice(0, SHOW).map(item => <Row key={item.id}
              lead={<ChannelBadge channel={item.channel} className="size-10" />}
              typeIcon={MessageSquareText}
              title={item.name}
              detail={<>{channelLabel(item.channel)} · esperando há <strong className="font-semibold text-rose-700">{formatWaiting(item.since)}</strong></>}
              action={<Link href={link(`/inbox?conversation=${item.id}`)} className={`${bigButton} td-btn-accent`}><MessageCircle size={17} />Responder</Link>}
            />)}
          </Section>

          <Section id="agendamentos" title="Agendamentos de hoje" icon={CalendarDays} count={data.appointments.length} more={{ href: link('/agendar'), label: 'Abrir a agenda' }}>
            {data.appointments.map(item => {
              const status = STATUS_INFO[item.status];
              const wantsNewTime = item.reminder_reply === 'reschedule' && item.status === 'scheduled';
              const statusColor = item.status === 'no_show' ? 'text-rose-700' : item.status === 'confirmed' ? 'text-emerald-700' : 'text-slate-700';
              return <Row key={item.id}
                lead={<span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-tendi-tealsoft text-[13px] font-bold tabular-nums text-tendi-teal">{time(item.starts_at)}</span>}
                typeIcon={CalendarClock}
                title={item.customer_name}
                detail={<>{item.service_name || 'Sem serviço'} · <span className={`inline-flex items-center gap-1.5 font-semibold ${statusColor}`}><span className={`size-2 rounded-full ${status.dot}`} />{status.label}</span>{wantsNewTime && <span className="font-semibold text-amber-700"> · pediu para remarcar</span>}</>}
                action={<div className="flex flex-wrap gap-2">
                  {item.status === 'scheduled' && <button type="button" disabled={savingId === item.id} onClick={() => void confirm(item)} className={`${bigButton} td-btn-teal`}>{savingId === item.id ? <Loader2 size={17} className="animate-spin" /> : <Check size={17} />}Confirmar</button>}
                  {(item.status === 'scheduled' || item.status === 'confirmed') && <button type="button" onClick={() => void reschedule(item)} className={`${bigButton} td-btn-secondary`}><CalendarClock size={17} />Remarcar</button>}
                </div>}
              />;
            })}
          </Section>

          <Section id="follow-up" title="Follow-up" icon={TrendingUp} count={data.stalled.length} more={data.stalled.length > SHOW ? { href: link('/crm'), label: `Ver as ${data.stalled.length} no CRM` } : undefined}>
            {data.stalled.slice(0, SHOW).map(item => <Row key={item.id}
              lead={<span className="td-icon td-icon-magenta size-10"><Target size={18} /></span>}
              typeIcon={TrendingUp}
              title={item.title.trim().toLocaleLowerCase('pt-BR') === item.contactName.trim().toLocaleLowerCase('pt-BR') ? item.contactName : <>{item.contactName}<span className="font-normal text-slate-600"> · {item.title}</span></>}
              detail={<>{item.contactPhone && item.contactName === item.contactPhone && <>{item.contactPhone} · </>}<strong className="font-semibold text-tendi-navy">{formatBRL(item.amount)}</strong> · {item.stage} · parada há <strong className="font-semibold text-amber-700">{daysSince(item.updatedAt)} dias</strong></>}
              action={<Link href={link(`/inbox?contact=${item.contactId}`)} className={`${bigButton} td-btn-primary`}><MessageCircle size={17} />Abrir conversa</Link>}
            />)}
          </Section>

          {data.ai && <Section id="ia" title={`${data.ai.name} já resolveu hoje`} icon={Bot} count={data.ai.replied + data.ai.handoff + data.ai.booked}>
            {[
              { key: 'replied', icon: MessageCircleReply, value: data.ai.replied, label: data.ai.replied === 1 ? 'conversa respondida' : 'conversas respondidas', href: link('/inbox'), action: 'Ver no Inbox', ButtonIcon: MessageCircle },
              { key: 'handoff', icon: Hand, value: data.ai.handoff, label: data.ai.handoff === 1 ? 'conversa passada para a equipe' : 'conversas passadas para a equipe', href: link('/inbox'), action: 'Atender', ButtonIcon: MessageCircle },
              { key: 'booked', icon: CalendarPlus, value: data.ai.booked, label: data.ai.booked === 1 ? 'conversa virou agendamento' : 'conversas viraram agendamento', href: link('/agendar'), action: 'Ver agenda', ButtonIcon: CalendarCheck },
            ].map(({ key, icon, value, label, href, action, ButtonIcon }) => <Row key={key}
              lead={<span className="td-icon size-10"><Bot size={18} /></span>}
              typeIcon={icon}
              title={<><span className="text-xl font-bold tabular-nums">{value}</span> {label}</>}
              action={<Link href={href} className={`${bigButton} td-btn-secondary`}><ButtonIcon size={17} />{action}</Link>}
            />)}
          </Section>}
        </div>
      </>}
    </div>

    {draft && organization && setup && <AppointmentDialog
      draft={draft}
      organizationId={organization.id}
      timeZone={timeZone}
      professionals={setup.professionals}
      services={setup.services}
      hours={setup.hours}
      customerLabel={labels.customer}
      professionalLabel={labels.professional}
      userId={userId}
      onClose={() => setDraft(null)}
      onSaved={() => { setDraft(null); void refresh(); }}
    />}
  </WorkspaceShell>;
}

const TONES = {
  magenta: 'bg-tendi-blush text-tendi-magenta',
  teal: 'bg-tendi-tealsoft text-tendi-teal',
  amber: 'bg-amber-50 text-amber-700',
  indigo: 'bg-tendi-mist text-tendi-indigo',
} as const;

function DayNumber({ label, value, icon: Icon, tone, hint }: { label: string; value: number; icon: LucideIcon; tone: keyof typeof TONES; hint?: string }) {
  return <div className="td-card p-4 sm:p-5">
    <div className="flex items-center gap-2.5">
      <span className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${TONES[tone]}`}><Icon size={18} /></span>
      <p className="text-[15px] font-semibold leading-snug text-slate-700">{label}</p>
    </div>
    <p className="mt-3 text-[34px] font-bold leading-none tracking-tight tabular-nums text-tendi-navy">{value}</p>
    {hint && <p className="mt-2 text-sm text-slate-600">{hint}</p>}
  </div>;
}

/** Uma lista do dia. Sem itens (count 0), mostra "Nada por aqui". */
function Section({ id, title, icon: Icon, count, more, children }: { id: string; title: string; icon: LucideIcon; count: number; more?: { href: string; label: string }; children: React.ReactNode }) {
  return <section aria-labelledby={`meu-dia-${id}`} data-section={id}>
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <h2 id={`meu-dia-${id}`} className="flex items-center gap-2.5 text-[22px] font-bold tracking-tight text-tendi-navy md:text-2xl"><Icon size={22} className="text-tendi-indigo" />{title}</h2>
      {more && <Link href={more.href} className="text-[15px] font-semibold text-tendi-indigo underline-offset-4 hover:underline">{more.label}</Link>}
    </div>
    {count > 0
      ? <ul className="td-card divide-y divide-tendi-line/80 overflow-hidden">{children}</ul>
      : <p className="td-card px-5 py-6 text-center text-base font-medium text-slate-600">Nada por aqui</p>}
  </section>;
}

/** Item com ícone (canal ou horário), selo do tipo, texto e o botão de ação bem à vista. */
function Row({ lead, typeIcon: TypeIcon, title, detail, action }: { lead: React.ReactNode; typeIcon: LucideIcon; title: React.ReactNode; detail?: React.ReactNode; action: React.ReactNode }) {
  return <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:px-5">
    <div className="flex min-w-0 flex-1 items-center gap-3.5">
      <span className="relative shrink-0">
        {lead}
        <span className="absolute -bottom-1 -right-1 flex size-5 items-center justify-center rounded-full bg-white text-tendi-indigo ring-1 ring-tendi-line"><TypeIcon size={12} strokeWidth={2.4} /></span>
      </span>
      <div className="min-w-0">
        <p className="truncate text-base font-semibold text-tendi-navy">{title}</p>
        {detail && <p className="text-[15px] text-slate-700">{detail}</p>}
      </div>
    </div>
    <div className="shrink-0 sm:ml-auto">{action}</div>
  </li>;
}
