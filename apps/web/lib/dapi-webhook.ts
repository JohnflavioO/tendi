import { agentChannelEnabled } from './ai-agent';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ensureLeadForContact } from './crm-lead';
import { parseReminderReply } from './agenda-reminders';
import { parseSurveyRating } from './closure';
import { findPendingSurvey, recordCustomerRating, type PendingSurvey } from './closure-survey-server';

/**
 * Processamento dos webhooks da D-API (Fase 3).
 *
 * Eventos tratados:
 * - messages.received: grava contato, conversa e mensagem no Inbox. Número novo que escreve
 *   primeiro vira um lead na primeira etapa do funil do CRM (desligável com
 *   channel_connections.settings.auto_create_leads = false).
 * - connection.status: atualiza o status da conexão do WhatsApp.
 * - message.delivered / message.read: avançam o status das mensagens enviadas (✓ → ✓✓ → ✓✓ azul).
 * Os demais eventos são reconhecidos (HTTP 200) e ignorados por enquanto.
 *
 * Idempotência: messages tem UNIQUE (provider, provider_message_id), então um
 * evento repetido pela D-API nunca cria mensagem duplicada.
 */

type Db = SupabaseClient<any, any, any>;
type Json = Record<string, unknown>;

export type DapiEnvelope = {
  event: string;
  sessionId: string;
  traceId: string | null;
  data: Json;
};

export type ProcessResult = {
  handled: boolean;
  reason?: string;
  /** Mensagem nova do cliente numa conversa com a IA ligada: o chamador agenda a resposta automática. */
  aiTrigger?: { organizationId: string; conversationId: string; messageId: string };
  /** Mensagem curta do cliente que pode ser a resposta a um lembrete da agenda. */
  reminderReply?: { organizationId: string; contactId: string; conversationId: string; text: string };
  /** O cliente respondeu a pesquisa de satisfação com uma nota: o chamador agradece. */
  surveyReply?: PendingSurvey;
  optOutReply?: { organizationId:string; contactId:string; conversationId:string; sessionId:string; phone:string };
};

export const DAPI_PROVIDER = 'd-api';
const HISTORY_WINDOW_MS = 10 * 60 * 1000;

const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asString = (value: unknown): string | null =>
  typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;

type DbResult<T> = { data: T | null; error: { message: string; code?: string } | null };

function must<T>(result: DbResult<T>, label: string): T | null {
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  return result.data;
}

/** "5511999999999@s.whatsapp.net" -> "+5511999999999". Retorna null para @lid ou JIDs inválidos. */
export function jidToPhone(jid: unknown): string | null {
  const raw = asString(jid);
  if (!raw) return null;
  const parts = raw.split('@');
  const user = parts[0] ?? '';
  const server = parts[1] ?? '';
  if (server !== 's.whatsapp.net' && server !== 'c.us') return null;
  const digits = (user.split(':')[0] ?? '').replace(/\D/g, '');
  return /^\d{8,15}$/.test(digits) ? `+${digits}` : null;
}

const MESSAGE_TYPE_MAP: Record<string, string> = {
  text: 'text',
  image: 'image',
  video: 'video',
  audio: 'audio',
  ptt: 'audio',
  document: 'document',
  sticker: 'sticker',
  location: 'location',
  list_response: 'interactive',
  template_button_reply: 'interactive',
  buttons_response: 'interactive',
};

/** Tipos aceitos pela tabela messages: text, image, audio, video, document, location, sticker, interactive, system. */
export function mapMessageType(type: string): string {
  return MESSAGE_TYPE_MAP[type] ?? 'text';
}

export function parseTimestamp(value: unknown): string {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (Number.isFinite(n) && n > 0) {
    const ms = n < 1e12 ? n * 1000 : n; // aceita segundos ou milissegundos
    const date = new Date(ms);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  return new Date().toISOString();
}

function isMarketingOptOut(type:string,data:Json,body:string|null):boolean {
  const normalized=(body??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toUpperCase().trim();
  const nested=isRecord(data.data)?data.data:{};
  const buttonReply=isRecord(nested.button_reply)?nested.button_reply:{};
  const interactive=isRecord(nested.interactive)?nested.interactive:{};
  const payload=[asString(nested.selected_id),asString(nested.payload),asString(data.buttonId),asString(data.button_id),asString(data.button_payload),asString(nested.button_payload)].filter(Boolean).join(' ').toUpperCase();
  if(/\b(OPT_OUT|UNSUBSCRIBE|STOP_MARKETING|PARAR_CAMPANHAS|NAO_RECEBER_MAIS)\b/.test(payload)) return true;
  if(type==='template_button_reply'||type==='list_response'||type==='button'||type==='interactive'||type==='button_reply'||type==='quick_reply'||type==='interactive_button_reply') {
    const answer=(asString(nested.selected_title)??asString(nested.selected_display_text)??asString(buttonReply.title)??asString(buttonReply.text)??asString(interactive.title)??asString(nested.title)??asString(nested.button_text)??asString(data.button_text)??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toUpperCase();
    if(answer.includes('NAO RECEBER MAIS')||answer==='PARAR') return true;
  }
  return normalized==='PARAR'||normalized.includes('NAO RECEBER MAIS')||normalized.includes('NAO QUERO RECEBER');
}

function extractBody(type: string, data: Json): string | null {
  const nested = isRecord(data.data) ? data.data : {};
  const media = isRecord(data.media_data) ? data.media_data : {};
  if (type === 'list_response') return asString(nested.selected_title) ?? asString(data.message);
  if (type === 'template_button_reply') return asString(nested.selected_display_text) ?? asString(data.message);
  const text = asString(data.message) ?? asString(media.caption);
  if (text) return text;
  return mapMessageType(type) === 'text' && type !== 'text' ? `[${type}]` : null;
}

async function findConnection(db: Db, sessionId: string) {
  const result = await db
    .from('channel_connections')
    .select('id,organization_id,settings,status')
    .eq('channel', 'whatsapp')
    .eq('provider_account_id', sessionId)
    .limit(1)
    .maybeSingle();
  return must<{ id: string; organization_id: string; settings: Json | null; status: string }>(result, 'channel_connections');
}

/**
 * Celular brasileiro tem o nono dígito ambíguo: o mesmo número físico pode chegar como
 * "+5585999990000" (WhatsApp Web/QR) ou "+558599990000" (API oficial da Meta, ou o que a pessoa
 * digitou num formulário), dependendo da origem. Sem considerar as duas formas, o mesmo cliente
 * vira dois contatos diferentes — e o agendamento feito por um deles fica "invisível" pro outro.
 */
function brPhoneVariants(phone: string): string[] {
  const match = /^\+55(\d{2})(\d{8,9})$/.exec(phone);
  if (!match) return [phone];
  const [, area, subscriber] = match as unknown as [string, string, string];
  if (subscriber.length === 9 && subscriber.startsWith('9')) return [phone, `+55${area}${subscriber.slice(1)}`];
  if (subscriber.length === 8) return [phone, `+55${area}9${subscriber}`];
  return [phone];
}

export async function ensureContact(db: Db, organizationId: string, phone: string, name: string | null): Promise<{ id: string; created: boolean }> {
  const lookup = () =>
    db
      .from('contacts')
      .select('id,full_name')
      .eq('organization_id', organizationId)
      .in('phone_e164', brPhoneVariants(phone))
      .limit(1)
      .maybeSingle();

  const existing = must<{ id: string; full_name: string }>(await lookup(), 'contacts.select');
  if (existing) {
    // Só troca o nome se o contato ainda estiver com o número como nome provisório.
    if (name && name !== phone && existing.full_name === phone) {
      must(await db.from('contacts').update({ full_name: name }).eq('id', existing.id), 'contacts.update');
    }
    return { id: existing.id, created: false };
  }

  const inserted = await db
    .from('contacts')
    .insert({ organization_id: organizationId, full_name: name ?? phone, phone_e164: phone })
    .select('id')
    .single();
  if (inserted.error) {
    // Corrida entre dois eventos simultâneos: o outro já criou o contato.
    if (inserted.error.code === '23505') {
      const again = must<{ id: string }>(await lookup(), 'contacts.reselect');
      if (again) return { id: again.id, created: false };
    }
    throw new Error(`contacts.insert: ${inserted.error.message}`);
  }
  return { id: (inserted.data as { id: string }).id, created: true };
}

type ConversationRow = { id: string; status: string; unread_count: number; last_message_at: string | null; ai_mode?: string | null };

/**
 * Conversa nova já nasce com a IA ligada quando o agente da empresa está liberado, configurado
 * para ligar sozinho e com o canal marcado (ai_channels). '*' para funcionar antes da migração da coluna.
 */
export async function initialAiMode(db: Db, organizationId: string, channel: string = 'whatsapp'): Promise<'on' | 'off'> {
  try {
    const result = await db
      .from('ai_agents')
      .select('*')
      .eq('organization_id', organizationId)
      .maybeSingle();
    const agent = result.data as { is_enabled?: boolean; auto_enable_new_conversations?: boolean; ai_channels?: unknown } | null;
    return agent?.is_enabled && agent.auto_enable_new_conversations && agentChannelEnabled(agent.ai_channels, channel) ? 'on' : 'off';
  } catch {
    return 'off';
  }
}

export async function ensureConversation(db: Db, organizationId: string, contactId: string, nowIso: string): Promise<ConversationRow> {
  const lookup = async () =>
    db
      .from('conversations')
      .select('id,status,unread_count,last_message_at,ai_mode')
      .eq('organization_id', organizationId)
      .eq('contact_id', contactId)
      .eq('channel', 'whatsapp')
      .neq('status', 'closed')
      .order('last_message_at', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
  const existing = must<ConversationRow>(await lookup(), 'conversations.select');
  if (existing) return existing;

  const inserted = await db
    .from('conversations')
    .insert({
      organization_id: organizationId,
      contact_id: contactId,
      channel: 'whatsapp',
      status: 'open',
      unread_count: 0,
      last_message_at: nowIso,
      ai_mode: await initialAiMode(db, organizationId),
    })
    .select('id,status,unread_count,last_message_at,ai_mode')
    .single();
  if (inserted.error) {
    // Corrida entre dois eventos simultâneos (ex.: mensagem do cliente + resposta automática do
    // WhatsApp Business): o banco aceita uma só conversa aberta por contato; usa a que o outro criou.
    if (inserted.error.code === '23505') {
      const again = must<ConversationRow>(await lookup(), 'conversations.reselect');
      if (again) return again;
    }
    throw new Error(`conversations.insert: ${inserted.error.message}`);
  }
  if (!inserted.data) throw new Error('conversations.insert: sem retorno');
  return inserted.data as ConversationRow;
}

async function handleMessageReceived(
  db: Db,
  connection: { organization_id: string; settings?: Json | null },
  envelope: DapiEnvelope,
): Promise<ProcessResult> {
  const { data, sessionId, traceId } = envelope;
  const organizationId = connection.organization_id;

  const messageId = asString(data.id);
  if (!messageId) return { handled: false, reason: 'message_without_id' };
  if (data.is_group === true) return { handled: false, reason: 'group_message' };

  const type = asString(data.type) ?? 'text';
  const nested = isRecord(data.data) ? data.data : {};

  // Reação: ainda não é exibida no Inbox.
  if (type === 'reaction') return { handled: false, reason: 'reaction_ignored' };

  // Mensagem editada: atualiza o texto da mensagem original.
  if (type === 'edited_message') {
    const originalId = asString(nested.original_message_id);
    const newBody = asString(data.message);
    if (!originalId || !newBody) return { handled: false, reason: 'edit_without_target' };
    must(
      await db
        .from('messages')
        .update({ body: newBody })
        .eq('organization_id', organizationId)
        .eq('provider', DAPI_PROVIDER)
        .eq('provider_message_id', originalId),
      'messages.edit',
    );
    return { handled: true };
  }

  // fromMe=true: mensagem enviada pelo próprio número em outro aparelho (a outra ponta é "to").
  const fromMe = data.fromMe === true;
  const counterpart = fromMe ? (isRecord(data.to) ? data.to : {}) : (isRecord(data.from) ? data.from : {});
  const phone = jidToPhone(counterpart.jid);
  if (!phone) return { handled: false, reason: 'counterpart_without_phone' };
  const contactName = asString(counterpart.name) ?? (fromMe ? null : asString(data.from_name));

  // Idempotência rápida: se a mensagem já existe, não faz mais nada.
  const already = must<{ id: string }>(
    await db
      .from('messages')
      .select('id')
      .eq('provider', DAPI_PROVIDER)
      .eq('provider_message_id', messageId)
      .limit(1)
      .maybeSingle(),
    'messages.exists',
  );
  if (already) return { handled: true, reason: 'duplicate' };

  const sentAt = parseTimestamp(data.timestamp);
  const nowIso = new Date().toISOString();
  const contact = await ensureContact(db, organizationId, phone, contactName);
  const contactId = contact.id;
  const inboundBody=extractBody(type,data);
  const optedOut=!fromMe&&isMarketingOptOut(type,data,inboundBody);
  if(optedOut){
    const updated=await db.from('contacts').update({marketing_opt_in:false,marketing_opt_out_at:new Date().toISOString(),marketing_opt_out_source:'whatsapp',marketing_opt_out_reason:inboundBody??'PARAR'}).eq('id',contactId).eq('organization_id',organizationId).select('id').single();
    if(updated.error||!updated.data) throw new Error('contacts.marketing_opt_out: '+(updated.error?.message??'contato não atualizado'));
    const event=await db.from('contact_marketing_events').upsert({organization_id:organizationId,contact_id:contactId,event_type:'opt_out',source:'whatsapp',reason:inboundBody??'PARAR',source_message_id:messageId},{onConflict:'source_message_id',ignoreDuplicates:true});
    if(event.error) throw new Error('contact_marketing_events.opt_out: '+event.error.message);
  }
  // Nota da pesquisa de satisfação ("1" a "5") logo depois de um encerramento: a mensagem fica na
  // conversa encerrada e vira a nota do cliente, sem reabrir o atendimento nem chamar a IA.
  const freshEarly = Date.now() - Date.parse(sentAt) < HISTORY_WINDOW_MS;
  // A opção tocada na lista de notas chega como list_response (interactive), com o título no corpo.
  const answerType = mapMessageType(type);
  const rating = !fromMe && freshEarly && (answerType === 'text' || answerType === 'interactive') ? parseSurveyRating(extractBody(type, data)) : null;
  const pendingSurvey = rating ? await findPendingSurvey(db, { organizationId, contactId, channel: 'whatsapp' }) : null;
  const conversation: ConversationRow = pendingSurvey
    ? { id: pendingSurvey.conversationId, status: 'closed', unread_count: 0, last_message_at: null, ai_mode: 'off' }
    : await ensureConversation(db, organizationId, contactId, sentAt);

  const media = isRecord(data.media_data) ? data.media_data : {};
  const context = isRecord(data.context_info) ? data.context_info : {};
  const row = {
    organization_id: organizationId,
    conversation_id: conversation.id,
    direction: fromMe ? 'outbound' : 'inbound',
    message_type: mapMessageType(type),
    body: extractBody(type, data),
    delivery_status: fromMe ? 'sent' : 'received',
    provider: DAPI_PROVIDER,
    provider_message_id: messageId,
    sent_at: sentAt,
    payload: {
      source: DAPI_PROVIDER,
      event: 'messages.received',
      session_id: sessionId,
      trace_id: traceId,
      original_type: type,
      media_url: asString(data.media_url),
      mimetype: asString(media.mimetype),
      filename: asString(media.filename),
      quoted_message_id: asString(context.quoted_message_id),
      data: Object.keys(nested).length > 0 ? nested : null,
    },
  };

  const inserted = await db
    .from('messages')
    .upsert(row, { onConflict: 'provider,provider_message_id', ignoreDuplicates: true })
    .select('id');
  if (inserted.error) throw new Error(`messages.insert: ${inserted.error.message}`);
  if (!inserted.data || inserted.data.length === 0) return { handled: true, reason: 'duplicate' };
  const insertedId = (inserted.data[0] as { id?: string } | undefined)?.id ?? null;

  if (pendingSurvey && rating) {
    await recordCustomerRating(db, { organizationId, closureId: pendingSurvey.closureId, conversationId: pendingSurvey.conversationId, rating });
    return { handled: true, reason: 'survey_rating', surveyReply: pendingSurvey };
  }

  // Atualiza a conversa. Mensagens antigas (sincronização de histórico) não contam como "não lidas".
  const isFresh = Date.now() - Date.parse(sentAt) < HISTORY_WINDOW_MS;
  const patch: Json = {};
  if (!conversation.last_message_at || Date.parse(sentAt) > Date.parse(conversation.last_message_at)) {
    patch.last_message_at = sentAt;
  }
  if (!fromMe && isFresh) {
    patch.unread_count = (conversation.unread_count ?? 0) + 1;
    if (conversation.status === 'snoozed') patch.status = 'open';
  }
  if (Object.keys(patch).length > 0) {
    must(await db.from('conversations').update(patch).eq('id', conversation.id), 'conversations.update');
  }
  if(optedOut){
    return {handled:true,reason:'marketing_opt_out',optOutReply:freshEarly?{organizationId,contactId,conversationId:conversation.id,sessionId,phone}:undefined};
  }  if (!fromMe && isFresh) {
    must(await db.from('contacts').update({ last_interaction_at: nowIso }).eq('id', contactId), 'contacts.touch');
  }

  // Resposta do cliente a uma campanha: atribui à última mensagem de campanha recente na conversa.
  if(!fromMe&&insertedId){
    const outbound=await db.from('messages').select('id,payload,sent_at').eq('organization_id',organizationId).eq('conversation_id',conversation.id).eq('direction','outbound').eq('provider',DAPI_PROVIDER).order('sent_at',{ascending:false}).limit(10);
    const campaignMessage=((outbound.data??[]) as Array<{id:string;payload:Json|null;sent_at:string|null}>).find(item=>isRecord(item.payload)&&item.payload.source==='campaign'&&item.sent_at!==null&&Date.now()-Date.parse(item.sent_at)<7*24*60*60*1000);
    if(campaignMessage){
      const updated=await db.from('campaign_recipients').update({status:'replied',replied_at:nowIso}).eq('message_id',campaignMessage.id).select('campaign_id').maybeSingle();
      if(!updated.error&&updated.data?.campaign_id){const campaignId=updated.data.campaign_id as string;const counts=await db.from('campaigns').select('replied_count').eq('id',campaignId).maybeSingle();if(!counts.error&&counts.data)await db.from('campaigns').update({replied_count:Number(counts.data.replied_count??0)+1}).eq('id',campaignId);}
    }
  }

  // CRM: número novo que escreve primeiro vira lead. Uma falha aqui nunca pode perder a mensagem.
  const settings = isRecord(connection.settings) ? connection.settings : {};
  if (contact.created && !fromMe && settings.auto_create_leads !== false) {
    try {
      await ensureLeadForContact(db, { organizationId, contactId, title: contactName ?? phone });
    } catch (error) {
      console.warn('[D-API webhook] lead não criado', { sessionId, traceId, message: error instanceof Error ? error.message : String(error) });
    }
  }

  // Agenda: resposta curta ("1", "confirmo", "2", "preciso remarcar") pode ser a resposta a um lembrete.
  // O chamador confere se existe lembrete pendente; se existir, ele trata e a IA não responde.
  const reminderReply = !fromMe && isFresh && row.message_type === 'text' && parseReminderReply(row.body)
    ? { organizationId, contactId, conversationId: conversation.id, text: row.body as string }
    : undefined;

  // IA: só responde mensagem nova do cliente (nunca histórico sincronizado nem o que a empresa enviou).
  if (!fromMe && isFresh && insertedId && conversation.ai_mode === 'on') {
    return { handled: true, aiTrigger: { organizationId, conversationId: conversation.id, messageId: insertedId }, ...(reminderReply ? { reminderReply } : {}) };
  }
  return { handled: true, ...(reminderReply ? { reminderReply } : {}) };
}

async function handleConnectionStatus(
  db: Db,
  connection: { id: string; organization_id: string; settings: Json | null },
  envelope: DapiEnvelope,
): Promise<ProcessResult> {
  const raw = (asString(envelope.data.status) ?? '').toLowerCase();
  const nowIso = new Date().toISOString();
  const settings = isRecord(connection.settings) ? connection.settings : {};

  let patch: Json;
  if (raw === 'connected') {
    const rawPhone = asString(envelope.data.phone);
    const phone = rawPhone ? `+${rawPhone.replace(/\D/g, '')}` : null;
    patch = {
      status: 'connected',
      display_name: phone ? `WhatsApp · ${phone}` : 'WhatsApp conectado',
      settings: { ...settings, connected_phone: phone, connected_at: nowIso },
      updated_at: nowIso,
    };
  } else if (raw === 'disconnected' || raw === 'logged_out') {
    patch = {
      status: 'disconnected',
      display_name: 'WhatsApp desconectado',
      settings: { ...settings, disconnect_reason: asString(envelope.data.reason), disconnected_at: nowIso },
      updated_at: nowIso,
    };
  } else {
    return { handled: false, reason: 'status_not_handled' };
  }

  must(
    await db
      .from('channel_connections')
      .update(patch)
      .eq('id', connection.id)
      .eq('organization_id', connection.organization_id),
    'channel_connections.update',
  );
  return { handled: true };
}

const DELIVERY_RANK: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3 };

/** Entregue/lida: só avança o status (um "entregue" atrasado nunca desfaz um "lida"). */
async function handleDeliveryStatus(db: Db, connection: { organization_id: string }, envelope: DapiEnvelope): Promise<ProcessResult> {
  const messageId = asString(envelope.data.message_id);
  if (!messageId) return { handled: false, reason: 'status_without_message_id' };
  const next = envelope.event === 'message.read' ? 'read' : 'delivered';

  const found = must<{ id: string; delivery_status: string; payload: Json|null }>(
    await db
      .from('messages')
      .select('id,delivery_status,payload')
      .eq('organization_id', connection.organization_id)
      .eq('provider', DAPI_PROVIDER)
      .eq('provider_message_id', messageId)
      .eq('direction', 'outbound')
      .limit(1)
      .maybeSingle(),
    'messages.status_lookup',
  );
  if (!found) return { handled: false, reason: 'message_not_found' };
  const current = DELIVERY_RANK[found.delivery_status];
  if (current === undefined) return { handled: false, reason: 'status_not_advanced' }; // failed/received: não mexe
  if (DELIVERY_RANK[next]! <= current) return { handled: false, reason: 'status_not_advanced' };

  const sourcePayload=isRecord(found.payload)?found.payload:{};
  const pricing=envelope.data.pricing&&typeof envelope.data.pricing==='object'?envelope.data.pricing:null;
  const mergedPayload=pricing?{...sourcePayload,meta_pricing:pricing}:sourcePayload;
  must(await db.from('messages').update({ delivery_status: next, ...(pricing?{payload:mergedPayload}:{}) }).eq('id', found.id), 'messages.status_update');
  if(sourcePayload.source==='campaign'&&sourcePayload.campaign_id){
    const stamp=new Date().toISOString();
    const update=next==='read'?{status:'read',read_at:stamp,...(pricing?{pricing}:{})}:{status:'delivered',delivered_at:stamp,...(pricing?{pricing}:{})};
    const recipient=await db.from('campaign_recipients').update(update).eq('message_id',found.id).select('campaign_id').maybeSingle();
    if(!recipient.error&&recipient.data?.campaign_id){
      const campaignId=recipient.data.campaign_id as string;
      const column=next==='read'?'read_count':'delivered_count';
      const counts=await db.from('campaigns').select('sent_count,delivered_count,read_count').eq('id',campaignId).maybeSingle();
      if(!counts.error&&counts.data) await db.from('campaigns').update({[column]:Number(counts.data[column]??0)+1}).eq('id',campaignId);
    }
  }
  return { handled: true };
}

const HANDLED = new Set(['messages.received', 'connection.status', 'message.delivered', 'message.read']);

export async function processDapiEvent(db: Db, envelope: DapiEnvelope): Promise<ProcessResult> {
  if (!HANDLED.has(envelope.event)) {
    return { handled: false, reason: 'event_not_handled' };
  }

  const connection = await findConnection(db, envelope.sessionId);
  // Sessão desconhecida: responde 200 (nunca 404/410, senão a D-API para de entregar).
  if (!connection) return { handled: false, reason: 'unknown_session' };

  if (envelope.event === 'connection.status') return handleConnectionStatus(db, connection, envelope);
  if (envelope.event === 'message.delivered' || envelope.event === 'message.read') return handleDeliveryStatus(db, connection, envelope);
  return handleMessageReceived(db, connection, envelope);
}
