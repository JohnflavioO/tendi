import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_TIME_ZONE, formatMinutes, localParts, shiftDay, zonedToUtc } from './agenda';
import {
  CANCELLED_REPLY, CONFIRMED_REPLY, RESCHEDULED_REPLY, RESCHEDULE_REPLY, RESCHEDULE_TAKEN_REPLY,
  normalizeReminderSettings, parseReminderReply, reminderDayLabel, reminderTiming, reminderVars, renderReminder,
} from './agenda-reminders';
import { listAvailableSlots } from './agenda-slots-server';
import { DAPI_PROVIDER, ensureContact, ensureConversation } from './dapi-webhook';
import { isOrganizationBlocked } from './trial';
import { buildMetaTemplateComponents, renderTemplatePreview, templateParts, type SyncedWhatsAppTemplate } from './whatsapp-templates';

/**
 * Lembretes da agenda no servidor: envio agendado e tratamento da resposta do cliente.
 * Sempre com a chave de serviço (não há usuário logado: quem chama é o agendador ou o webhook).
 *
 * Garantias:
 * - Um lembrete por agendamento: o agendamento é "reservado" (reminder_sent_at) antes do envio,
 *   então duas execuções simultâneas nunca mandam a mesma mensagem duas vezes.
 * - Falha no envio não é repetida automaticamente (fica marcada como "failed"): repetir poderia
 *   virar spam e aumentar o risco de bloqueio do número.
 */

type Db = SupabaseClient<any, any, any>;
type Json = Record<string, unknown>;

/** Faz o POST na D-API (ex.: "/messages/send/text"). */
export type SendFn = (path: string, body: Json) => Promise<unknown>;

export const SYSTEM_SENDER_NAME = 'Lembrete automático';
const MAX_PER_RUN = 25;
const MAX_PER_ORGANIZATION = 10;
/** Intervalo entre envios: ritmo humano reduz o risco de bloqueio do número. */
const SEND_SPACING_MS = 1_200;
const BLOCKED_ORG_STATUS = ['suspended', 'cancelled', 'canceled', 'inactive'];

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300);

type Connection = { provider_account_id: string | null; status: string };

export async function connectedSession(db: Db, organizationId: string): Promise<string | null> {
  const { data } = await db.from('channel_connections').select('provider_account_id,status')
    .eq('organization_id', organizationId).eq('channel', 'whatsapp').maybeSingle();
  const connection = data as Connection | null;
  return connection?.provider_account_id && connection.status === 'connected' ? connection.provider_account_id : null;
}

/**
 * Envia uma mensagem automática do sistema e a registra no Inbox (aparece como "Lembrete automático").
 * Não mexe no modo da IA nem em quem está com a conversa.
 */
export async function sendSystemMessage(db: Db, input: {
  organizationId: string; sessionId: string; conversationId: string; phone: string; text: string; kind: string; appointmentId?: string; senderName?: string;
  template?: { name:string; language:string; components:Array<Record<string,unknown>> };
}, send: SendFn): Promise<{ ok: true } | { ok: false; error: string }> {
  const payload = { source: 'agenda', kind: input.kind, appointment_id: input.appointmentId ?? null, sender: { type: 'system', name: input.senderName ?? SYSTEM_SENDER_NAME } };
  const messagePayload = input.template ? { ...payload, template_name:input.template.name, template_language:input.template.language, template_components:input.template.components } : payload;
  const inserted = await db.from('messages').insert({
    organization_id: input.organizationId,
    conversation_id: input.conversationId,
    direction: 'outbound',
    message_type: input.template ? 'template' : 'text',
    body: input.text,
    delivery_status: 'queued',
    provider: DAPI_PROVIDER,
    sent_at: new Date().toISOString(),
    payload: messagePayload,
  }).select('id').single();
  if (inserted.error || !inserted.data) return { ok: false, error: `Não foi possível registrar a mensagem: ${inserted.error?.message ?? 'sem retorno'}` };
  const messageId = (inserted.data as { id: string }).id;

  try {
    const response = input.template
      ? await send('/messages/send/template', { sessionId:input.sessionId, to:input.phone.replace(/\D/g,''), templateName:input.template.name, language:input.template.language, components:input.template.components })
      : await send('/messages/send/text', { sessionId: input.sessionId, to: input.phone.replace(/\D/g, ''), text: input.text });
    const root=response&&typeof response==='object'?response as Record<string,unknown>:{};
    const nested=root.data&&typeof root.data==='object'?root.data as Record<string,unknown>:{};
    const providerMessageId=typeof root.messageId==='string'?root.messageId:typeof nested.messageId==='string'?nested.messageId:null;
    await db.from('messages').update({ delivery_status: 'sent', provider_message_id:providerMessageId, sent_at: new Date().toISOString() }).eq('id', messageId);
    await db.from('conversations').update({ last_message_at: new Date().toISOString() }).eq('id', input.conversationId);
    return { ok: true };
  } catch (error) {
    const reason = errorText(error);
    await db.from('messages').update({ delivery_status: 'failed', payload: { ...messagePayload, error: reason } }).eq('id', messageId);
    return { ok: false, error: reason };
  }
}

type DueAppointment = {
  id: string; organization_id: string; professional_id: string; contact_id: string | null; conversation_id: string | null;
  customer_name: string; customer_phone: string; service_name: string | null; starts_at: string;
};

export type ReminderRunResult = { organizations: number; checked: number; sent: number; failed: number; skipped: number };

/** Uma execução do agendador: envia os lembretes que estão na hora, em todas as empresas com o recurso ligado. */
export async function runAgendaReminders(db: Db, deps: { send: SendFn; now?: () => Date; sleep?: (ms: number) => Promise<void> }): Promise<ReminderRunResult> {
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const result: ReminderRunResult = { organizations: 0, checked: 0, sent: 0, failed: 0, skipped: 0 };

  const orgRows = await db.from('organizations')
    .select('id,name,status,trial_ends_at,complimentary_since,complimentary_until,timezone,agenda_settings')
    .eq('agenda_settings->reminders->>enabled', 'true');
  if (orgRows.error) throw new Error(`organizations: ${orgRows.error.message}`);

  for (const org of (orgRows.data ?? []) as Array<{ id: string; name: string; status: string; trial_ends_at: string | null; complimentary_since?: string | null; complimentary_until?: string | null; timezone: string | null; agenda_settings: unknown }>) {
    if (result.sent + result.failed >= MAX_PER_RUN) break;
    const settings = normalizeReminderSettings(org.agenda_settings);
    if (!settings.enabled) continue;
    // Empresa sem acesso (teste vencido ou suspensa) não envia mensagens automáticas.
    if (BLOCKED_ORG_STATUS.includes(org.status) || isOrganizationBlocked(org, now())) continue;
    result.organizations += 1;

    const timeZone = org.timezone || DEFAULT_TIME_ZONE;
    const horizon = new Date(now().getTime() + settings.hoursBefore * 60 * 60 * 1000).toISOString();
    const due = await db.from('appointments')
      .select('id,organization_id,professional_id,contact_id,conversation_id,customer_name,customer_phone,service_name,starts_at')
      .eq('organization_id', org.id).eq('status', 'scheduled').is('reminder_sent_at', null).not('customer_phone', 'is', null)
      .gt('starts_at', now().toISOString()).lte('starts_at', horizon)
      .order('starts_at').limit(MAX_PER_ORGANIZATION);
    if (due.error) throw new Error(`appointments: ${due.error.message}`);
    const appointments = ((due.data ?? []) as DueAppointment[])
      .filter(item => reminderTiming({ startsAt: item.starts_at, now: now(), hoursBefore: settings.hoursBefore, timeZone }) === 'send');
    result.checked += (due.data ?? []).length;
    if (!appointments.length) continue;

    const {data:whatsappConnection}=await db.from('channel_connections').select('id,provider_account_id,status').eq('organization_id',org.id).eq('channel','whatsapp').maybeSingle();
    const sessionId=whatsappConnection?.status==='connected'?whatsappConnection.provider_account_id:null;
    if (!whatsappConnection || !sessionId) { result.skipped += appointments.length; continue; }

    const professionalIds = [...new Set(appointments.map(item => item.professional_id))];
    const professionals = await db.from('agenda_professionals').select('id,name').in('id', professionalIds);
    const professionalName = new Map(((professionals.data ?? []) as Array<{ id: string; name: string }>).map(row => [row.id, row.name]));

    for (const appointment of appointments) {
      if (result.sent + result.failed >= MAX_PER_RUN) break;
      // Reserva o agendamento: só quem conseguir gravar reminder_sent_at envia.
      const claim = await db.from('appointments').update({ reminder_sent_at: now().toISOString() })
        .eq('id', appointment.id).eq('status', 'scheduled').is('reminder_sent_at', null).select('id');
      if (claim.error || !Array.isArray(claim.data) || claim.data.length === 0) { result.skipped += 1; continue; }

      let outcome: { ok: true } | { ok: false; error: string };
      let contactId = appointment.contact_id;
      let conversationId = appointment.conversation_id;
      try {
        if (!contactId) contactId = (await ensureContact(db, org.id, appointment.customer_phone, appointment.customer_name)).id;
        conversationId = (await ensureConversation(db, org.id, contactId, now().toISOString())).id;
        const text = renderReminder(settings.template, reminderVars({
          customerName: appointment.customer_name,
          organizationName: org.name,
          serviceName: appointment.service_name,
          professionalName: professionalName.get(appointment.professional_id) ?? 'nossa equipe',
          startsAt: appointment.starts_at,
          now: now(),
          timeZone,
        }));
        const lastInbound=await db.from('messages').select('sent_at,created_at').eq('organization_id',org.id).eq('conversation_id',conversationId).eq('direction','inbound').order('sent_at',{ascending:false,nullsFirst:false}).limit(1).maybeSingle();
        if(lastInbound.error) throw new Error('Não foi possível verificar a janela de atendimento: '+lastInbound.error.message);
        const lastInboundAt=lastInbound.data?.sent_at??lastInbound.data?.created_at??null;
        const insideWindow=Boolean(lastInboundAt&&now().getTime()-Date.parse(lastInboundAt)<=24*60*60*1000);
        if(insideWindow){
          outcome = await sendSystemMessage(db, { organizationId: org.id, sessionId, conversationId, phone: appointment.customer_phone, text, kind: 'reminder', appointmentId: appointment.id }, deps.send);
        }else{
          const {data:templateRow,error:templateError}=await db.from('whatsapp_message_templates').select('*').eq('organization_id',org.id).eq('connection_id',whatsappConnection.id).eq('name','lembrete_agendamento').eq('language','pt_BR').eq('status','APPROVED').is('deleted_at',null).maybeSingle();
          if(templateError) throw new Error('Falha ao consultar lembrete_agendamento: '+templateError.message);
          if(!templateRow){
            const failure='meta_131047: fora da janela sem modelo lembrete_agendamento aprovado na conta Meta desta empresa.';
            await db.from('messages').insert({organization_id:org.id,conversation_id:conversationId,direction:'outbound',message_type:'template',body:text,delivery_status:'failed',provider:DAPI_PROVIDER,sent_at:now().toISOString(),payload:{source:'agenda',kind:'reminder',appointment_id:appointment.id,error:failure}});
            outcome={ok:false,error:failure};
          }else{
            const template:SyncedWhatsAppTemplate={id:templateRow.meta_template_id,name:templateRow.name,status:templateRow.status,category:templateRow.category,language:templateRow.language,components:Array.isArray(templateRow.components)?templateRow.components:[],parameter_format:templateRow.parameter_format};
            if(template.parameter_format!=='NAMED'||templateParts(template).positional) throw new Error('O modelo lembrete_agendamento não usa variáveis nomeadas. Recrie-o na Meta com parâmetros nomeados.');
            const vars=templateParts(template).variables; const customerFirst=appointment.customer_name.trim().split(/\s+/)[0]??appointment.customer_name;
            const local=localParts(appointment.starts_at,timeZone); const dateText=reminderDayLabel(appointment.starts_at,now(),timeZone); const timeText=formatMinutes(local.minutes);
            const values:Record<string,string>={nome_cliente:customerFirst,nome:customerFirst,nome_empresa:org.name,empresa:org.name,servico:appointment.service_name??'seu atendimento',nome_servico:appointment.service_name??'seu atendimento',profissional:professionalName.get(appointment.professional_id)??'nossa equipe',nome_profissional:professionalName.get(appointment.professional_id)??'nossa equipe',data:dateText,hora:timeText,data_hora:dateText+' às '+timeText};
            const mapped:Record<string,string>={}; for(const variable of vars){if(!values[variable]) throw new Error('Variável {{'+variable+'}} não possui mapeamento no lembrete automático.');mapped[variable]=values[variable]!;}
            const components=buildMetaTemplateComponents({template,values:mapped});
            const templateText=renderTemplatePreview(template,mapped);
            outcome=await sendSystemMessage(db,{organizationId:org.id,sessionId,conversationId,phone:appointment.customer_phone,text:templateText,kind:'reminder',appointmentId:appointment.id,template:{name:template.name,language:template.language,components}},deps.send);
          }
        }
      } catch (error) {
        outcome = { ok: false, error: errorText(error) };
      }

      await db.from('appointments').update({
        reminder_status: outcome.ok ? 'sent' : 'failed',
        reminder_error: outcome.ok ? null : outcome.error,
        contact_id: contactId,
        conversation_id: conversationId,
      }).eq('id', appointment.id);
      if (outcome.ok) result.sent += 1; else result.failed += 1;
      await sleep(SEND_SPACING_MS);
    }
  }
  return result;
}

export type ReplyOutcome = {
  handled: boolean;
  action?: 'confirmed' | 'cancelled' | 'reschedule' | 'reschedule_offered' | 'rescheduled';
  appointmentId?: string;
};

type RescheduleOption = { day: string; startMinutes: number };

/** Até onde a remarcação automática procura vaga, e quantas opções ela oferece de uma vez. */
const RESCHEDULE_WINDOW_DAYS = 14;
const RESCHEDULE_MIN_NOTICE_MINUTES = 60;
const RESCHEDULE_OFFER_COUNT = 2;

/** Primeiras vagas livres do mesmo profissional, varrendo os próximos dias a partir de hoje. */
async function findRescheduleOptions(db: Db, input: { organizationId: string; timeZone: string; professionalId: string; durationMinutes: number; now: Date }): Promise<RescheduleOption[]> {
  const options: RescheduleOption[] = [];
  const today = localParts(input.now, input.timeZone).day;
  for (let offset = 0; offset <= RESCHEDULE_WINDOW_DAYS && options.length < RESCHEDULE_OFFER_COUNT; offset += 1) {
    const day = shiftDay(today, offset);
    const minutes = await listAvailableSlots(db, {
      organizationId: input.organizationId, timeZone: input.timeZone, professionalId: input.professionalId,
      durationMinutes: input.durationMinutes, day, windowDays: RESCHEDULE_WINDOW_DAYS, minNoticeMinutes: RESCHEDULE_MIN_NOTICE_MINUTES, now: input.now,
    });
    for (const startMinutes of minutes) {
      options.push({ day, startMinutes });
      if (options.length >= RESCHEDULE_OFFER_COUNT) break;
    }
  }
  return options;
}

const formatSlotOption = (option: RescheduleOption, now: Date, timeZone: string): string =>
  `${reminderDayLabel(zonedToUtc(option.day, option.startMinutes, timeZone), now, timeZone)} às ${formatMinutes(option.startMinutes)}`;

type HandoffAppointment = { id: string; customer_phone: string | null; starts_at: string };

/** Remarcação que a automação não resolveu sozinha: avisa a equipe com uma nota interna e tira a IA da conversa. */
async function notifyHumanHandoff(
  db: Db, input: { organizationId: string; conversationId: string }, appointment: HandoffAppointment,
  timeZone: string, now: () => Date, send: SendFn, customerText: string,
): Promise<void> {
  const day = reminderDayLabel(appointment.starts_at, now(), timeZone);
  const hour = formatMinutes(localParts(appointment.starts_at, timeZone).minutes);
  await db.from('messages').insert({
    organization_id: input.organizationId,
    conversation_id: input.conversationId,
    direction: 'internal',
    message_type: 'system',
    body: `O cliente pediu para remarcar o horário de ${day} às ${hour}. O agendamento continua na agenda até alguém remarcar ou cancelar.`,
    delivery_status: 'sent',
    payload: { source: 'agenda', kind: 'reschedule_request', appointment_id: appointment.id },
  });
  await db.from('conversations').update({ status: 'open', ai_mode: 'handoff' }).eq('id', input.conversationId).eq('ai_mode', 'on');

  const sessionId = await connectedSession(db, input.organizationId);
  if (sessionId && appointment.customer_phone) {
    await sendSystemMessage(db, { organizationId: input.organizationId, sessionId, conversationId: input.conversationId, phone: appointment.customer_phone, text: customerText, kind: 'reminder_reschedule', appointmentId: appointment.id }, send);
  }
}

type PendingAppointment = { id: string; customer_phone: string | null; starts_at: string; ends_at: string; reschedule_options: RescheduleOption[] | null };

/**
 * Resposta a uma oferta de novo horário já enviada ("1" ou "2" escolhendo a opção). Tem prioridade
 * sobre a leitura genérica de "1"/"2" como confirmar/remarcar, porque nesse momento o número se
 * refere à opção da lista, não ao lembrete original.
 */
async function applyRescheduleChoice(db: Db, input: { organizationId: string; contactId: string; conversationId: string; text: string | null }, now: () => Date, send: SendFn): Promise<ReplyOutcome | null> {
  const pending = await db.from('appointments')
    .select('id,customer_phone,starts_at,ends_at,reschedule_options')
    .eq('organization_id', input.organizationId).eq('contact_id', input.contactId)
    .in('status', ['scheduled', 'confirmed']).eq('reminder_reply', 'reschedule_offered')
    .order('starts_at').limit(1);
  const appointment = ((pending.data ?? []) as PendingAppointment[])[0] ?? null;
  if (pending.error || !appointment) return null;

  const { data: org } = await db.from('organizations').select('timezone').eq('id', input.organizationId).maybeSingle();
  const timeZone = (org as { timezone?: string | null } | null)?.timezone || DEFAULT_TIME_ZONE;

  const options = Array.isArray(appointment.reschedule_options) ? appointment.reschedule_options : [];
  const raw = (input.text ?? '').trim();
  const index = raw === '1' ? 0 : raw === '2' ? 1 : -1;
  const chosen = index >= 0 ? options[index] : undefined;

  if (!chosen) {
    // Não escolheu uma das opções (mandou outra coisa): a equipe assume, como quando não há vaga livre.
    await db.from('appointments').update({ reminder_reply: 'reschedule', reschedule_options: null }).eq('id', appointment.id).eq('reminder_reply', 'reschedule_offered');
    await notifyHumanHandoff(db, input, appointment, timeZone, now, send, RESCHEDULE_REPLY);
    return { handled: true, action: 'reschedule', appointmentId: appointment.id };
  }

  const startsAt = zonedToUtc(chosen.day, chosen.startMinutes, timeZone);
  const durationMs = Date.parse(appointment.ends_at) - Date.parse(appointment.starts_at);
  const endsAt = new Date(startsAt.getTime() + durationMs);
  // Trava contra escolha duplicada e contra o horário ter sido ocupado entre a oferta e a resposta
  // (o índice exclusivo do banco barra dois agendamentos do mesmo profissional no mesmo instante).
  const updated = await db.from('appointments').update({
    starts_at: startsAt.toISOString(), ends_at: endsAt.toISOString(), status: 'scheduled',
    reminder_reply: null, reminder_sent_at: null, reminder_status: null, reminder_error: null,
    reschedule_options: null, reschedule_requested_at: null,
  }).eq('id', appointment.id).eq('reminder_reply', 'reschedule_offered').select('id');
  if (updated.error || !Array.isArray(updated.data) || updated.data.length === 0) {
    await db.from('appointments').update({ reminder_reply: 'reschedule', reschedule_options: null }).eq('id', appointment.id).eq('reminder_reply', 'reschedule_offered');
    await notifyHumanHandoff(db, input, appointment, timeZone, now, send, RESCHEDULE_TAKEN_REPLY);
    return { handled: true, action: 'reschedule', appointmentId: appointment.id };
  }

  const day = reminderDayLabel(startsAt, now(), timeZone);
  const hour = formatMinutes(chosen.startMinutes);
  const sessionId = await connectedSession(db, input.organizationId);
  if (sessionId && appointment.customer_phone) {
    const text = RESCHEDULED_REPLY.replace('{dia}', day).replace('{hora}', hour);
    await sendSystemMessage(db, { organizationId: input.organizationId, sessionId, conversationId: input.conversationId, phone: appointment.customer_phone, text, kind: 'reminder_rescheduled', appointmentId: appointment.id }, send);
  }
  return { handled: true, action: 'rescheduled', appointmentId: appointment.id };
}

/**
 * Mensagem nova do cliente: se for uma resposta curta ("1", "confirmo", "2", "preciso remarcar",
 * "cancelar"...), trata como resposta sobre o próximo agendamento ativo dele — seja ela uma
 * resposta ao lembrete automático, à confirmação do agendamento público ou ao aviso de
 * cancelamento/remarcação feito pela equipe. Qualquer uma dessas mensagens convida o cliente a
 * responder, então todas precisam cair aqui, nunca na IA. Retorna handled=false para o
 * atendimento seguir normal (IA ou equipe).
 */
export async function handleReminderReply(db: Db, input: { organizationId: string; contactId: string; conversationId: string; text: string | null }, deps: { send: SendFn; now?: () => Date }): Promise<ReplyOutcome> {
  const now = deps.now ?? (() => new Date());

  const choice = await applyRescheduleChoice(db, input, now, deps.send);
  if (choice) return choice;

  const reply = parseReminderReply(input.text);
  if (!reply) return { handled: false };

  // Se o cliente tiver mais de um agendamento pendente, a resposta deve valer pro que o lembrete
  // mais recente se referia — não necessariamente pro mais próximo no tempo.
  const found = await db.from('appointments')
    .select('id,customer_phone,professional_id,starts_at,ends_at,reminder_sent_at')
    .eq('organization_id', input.organizationId).eq('contact_id', input.contactId)
    .in('status', ['scheduled', 'confirmed']).is('reminder_reply', null)
    .gt('starts_at', now().toISOString())
    .order('starts_at').limit(5);
  const candidates = (found.data ?? []) as Array<{ id: string; customer_phone: string | null; professional_id: string; starts_at: string; ends_at: string; reminder_sent_at: string | null }>;
  const appointment = candidates
    .filter(item => item.reminder_sent_at)
    .sort((a, b) => (b.reminder_sent_at ?? '').localeCompare(a.reminder_sent_at ?? ''))[0] ?? candidates[0] ?? null;
  if (found.error || !appointment) {
    // Texto reconhecido ("remarcar", "1"...) mas nenhum agendamento bateu — sem isto, esse caminho
    // falha calado e a mensagem segue pra IA sem deixar pista nenhuma no log.
    console.info('[Agenda] resposta parecia lembrete mas não achou agendamento', {
      organizationId: input.organizationId, contactId: input.contactId, reply, error: found.error?.message,
    });
    return { handled: false };
  }

  const { data: org } = await db.from('organizations').select('timezone').eq('id', input.organizationId).maybeSingle();
  const timeZone = (org as { timezone?: string | null } | null)?.timezone || DEFAULT_TIME_ZONE;
  const day = reminderDayLabel(appointment.starts_at, now(), timeZone);
  const hour = formatMinutes(localParts(appointment.starts_at, timeZone).minutes);

  if (reply === 'confirm' || reply === 'cancel') {
    const patch = reply === 'confirm'
      ? { status: 'confirmed', confirmed_at: now().toISOString(), reminder_reply: 'confirmed' }
      : { status: 'cancelled', cancelled_at: now().toISOString(), reminder_reply: 'cancelled' };
    // Trava contra duas respostas simultâneas: só a primeira atualização vale.
    const updated = await db.from('appointments').update(patch).eq('id', appointment.id).in('status', ['scheduled', 'confirmed']).is('reminder_reply', null).select('id');
    if (updated.error || !Array.isArray(updated.data) || updated.data.length === 0) return { handled: false };

    const sessionId = await connectedSession(db, input.organizationId);
    if (sessionId && appointment.customer_phone) {
      const text = (reply === 'confirm' ? CONFIRMED_REPLY : CANCELLED_REPLY).replace('{dia}', day).replace('{hora}', hour);
      await sendSystemMessage(db, { organizationId: input.organizationId, sessionId, conversationId: input.conversationId, phone: appointment.customer_phone, text, kind: reply === 'confirm' ? 'reminder_confirmed' : 'reminder_cancelled', appointmentId: appointment.id }, deps.send);
    }
    return { handled: true, action: reply === 'confirm' ? 'confirmed' : 'cancelled', appointmentId: appointment.id };
  }

  // reply === 'reschedule': tenta oferecer horários livres do mesmo profissional antes de chamar a equipe.
  const durationMinutes = Math.max(5, Math.round((Date.parse(appointment.ends_at) - Date.parse(appointment.starts_at)) / 60_000));
  const options = await findRescheduleOptions(db, { organizationId: input.organizationId, timeZone, professionalId: appointment.professional_id, durationMinutes, now: now() });

  if (options.length > 0) {
    const claim = await db.from('appointments')
      .update({ reminder_reply: 'reschedule_offered', reschedule_requested_at: now().toISOString(), reschedule_options: options })
      .eq('id', appointment.id).in('status', ['scheduled', 'confirmed']).is('reminder_reply', null).select('id');
    if (claim.error || !Array.isArray(claim.data) || claim.data.length === 0) return { handled: false };

    const sessionId = await connectedSession(db, input.organizationId);
    if (sessionId && appointment.customer_phone) {
      const lines = options.map((option, index) => `${index + 1}) ${formatSlotOption(option, now(), timeZone)}`).join('\n');
      const text = `Temos estes horários pra remarcar:\n${lines}\n\nResponda com o número da opção que preferir.`;
      await sendSystemMessage(db, { organizationId: input.organizationId, sessionId, conversationId: input.conversationId, phone: appointment.customer_phone, text, kind: 'reminder_reschedule_offer', appointmentId: appointment.id }, deps.send);
    }
    return { handled: true, action: 'reschedule_offered', appointmentId: appointment.id };
  }

  // Sem vaga livre nos próximos dias: a equipe assume a remarcação, como antes.
  const claim = await db.from('appointments')
    .update({ reminder_reply: 'reschedule', reschedule_requested_at: now().toISOString() })
    .eq('id', appointment.id).in('status', ['scheduled', 'confirmed']).is('reminder_reply', null).select('id');
  if (claim.error || !Array.isArray(claim.data) || claim.data.length === 0) return { handled: false };
  await notifyHumanHandoff(db, input, appointment, timeZone, now, deps.send, RESCHEDULE_REPLY);
  return { handled: true, action: 'reschedule', appointmentId: appointment.id };
}
