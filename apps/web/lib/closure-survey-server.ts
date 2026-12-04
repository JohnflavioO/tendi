import type { SupabaseClient } from '@supabase/supabase-js';
import { CLOSURE_SURVEY_TEXT, CLOSURE_THANKS_TEXT, SURVEY_WINDOW_MS, customerRatingText } from './closure';

/**
 * Nota do cliente no encerramento: o servidor pergunta a nota pelo mesmo canal da conversa e, quando
 * o cliente responde com um número de 1 a 5, grava no encerramento sem reabrir a conversa.
 * Sempre com a chave de serviço (quem chama é uma rota já autorizada, a IA ou o webhook).
 */

type Db = SupabaseClient<any, any, any>;
type Json = Record<string, unknown>;

/** POST na D-API (WhatsApp). */
export type SurveySendFn = (path: string, body: Json) => Promise<unknown>;
/** Envio pela Graph API da Meta (Instagram/Messenger). */
export type SurveyMetaSendFn = (input: { channel: 'instagram' | 'messenger'; connectionId: string; accountId: string; recipientId: string; text: string }) => Promise<unknown>;
export type SurveyDeps = { send?: SurveySendFn; sendMeta?: SurveyMetaSendFn; now?: () => Date };

export const SURVEY_CHANNELS = ['whatsapp', 'instagram', 'messenger'] as const;
const SENDER = { type: 'system', name: 'Pesquisa de satisfação' };
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300);
const text = (value: unknown) => (typeof value === 'string' ? value : '');

type ConversationRow = { id: string; organization_id: string; channel: string; contacts: unknown };

/**
 * Manda uma mensagem automática da pesquisa (a pergunta ou o agradecimento) numa conversa encerrada,
 * registra no Inbox e não mexe no status nem no modo da IA. Canais sem pesquisa (chat do site) ficam de fora.
 */
async function sendSurveyMessage(db: Db, conversationId: string, body: string, kind: 'closure_survey' | 'closure_survey_thanks', closureId: string, deps: SurveyDeps): Promise<{ ok: boolean; reason?: string }> {
  const now = deps.now ?? (() => new Date());
  const found = await db.from('conversations').select('id,organization_id,channel,contacts(phone_e164,external_id)').eq('id', conversationId).maybeSingle();
  const conversation = found.data as ConversationRow | null;
  if (!conversation) return { ok: false, reason: 'conversation_not_found' };
  if (!(SURVEY_CHANNELS as readonly string[]).includes(conversation.channel)) return { ok: false, reason: 'channel_without_survey' };
  const contact = (Array.isArray(conversation.contacts) ? conversation.contacts[0] : conversation.contacts) as { phone_e164?: string | null; external_id?: string | null } | null;

  let deliver: () => Promise<unknown>;
  let provider: string;
  if (conversation.channel === 'whatsapp') {
    const phone = text(contact?.phone_e164).replace(/\D/g, '');
    const connection = await db.from('channel_connections').select('provider_account_id,status').eq('organization_id', conversation.organization_id).eq('channel', 'whatsapp').maybeSingle();
    const sessionId = text(connection.data?.provider_account_id);
    if (!deps.send || !/^\d{8,15}$/.test(phone) || !sessionId || connection.data?.status !== 'connected') return { ok: false, reason: 'whatsapp_unavailable' };
    const send = deps.send;
    deliver = () => send('/messages/send/text', { sessionId, to: phone, text: body });
    provider = 'd-api';
  } else {
    const channel = conversation.channel as 'instagram' | 'messenger';
    const externalId = text(contact?.external_id);
    const recipientId = externalId.startsWith(`${channel}:`) ? externalId.slice(channel.length + 1) : '';
    const connection = await db.from('channel_connections').select('id,provider_account_id,status').eq('organization_id', conversation.organization_id).eq('channel', channel).order('created_at', { ascending: false }).limit(1).maybeSingle();
    const accountId = text(connection.data?.provider_account_id);
    if (!deps.sendMeta || !recipientId || !accountId || connection.data?.status !== 'connected') return { ok: false, reason: `${channel}_unavailable` };
    const sendMeta = deps.sendMeta;
    const connectionId = text(connection.data?.id);
    deliver = () => sendMeta({ channel, connectionId, accountId, recipientId, text: body });
    provider = channel;
  }

  const payload = { source: 'closure', kind, closure_id: closureId, sender: SENDER };
  const inserted = await db.from('messages').insert({
    organization_id: conversation.organization_id, conversation_id: conversation.id, direction: 'outbound', message_type: 'text',
    body, delivery_status: 'queued', provider, sent_at: now().toISOString(), payload,
  }).select('id').single();
  if (inserted.error || !inserted.data) return { ok: false, reason: 'message_insert_failed' };
  const rowId = (inserted.data as { id: string }).id;
  try {
    await deliver();
    await db.from('messages').update({ delivery_status: 'sent', sent_at: now().toISOString() }).eq('id', rowId);
    return { ok: true };
  } catch (error) {
    await db.from('messages').update({ delivery_status: 'failed', payload: { ...payload, error: errorText(error) } }).eq('id', rowId);
    return { ok: false, reason: errorText(error) };
  }
}

/** Pergunta a nota ao cliente logo depois do encerramento (uma vez por encerramento). */
export async function sendClosureSurvey(db: Db, closureId: string, deps: SurveyDeps): Promise<{ ok: boolean; reason?: string }> {
  const now = deps.now ?? (() => new Date());
  const found = await db.from('conversation_closures').select('id,conversation_id,survey_sent_at').eq('id', closureId).maybeSingle();
  const closure = found.data as { id: string; conversation_id: string | null; survey_sent_at: string | null } | null;
  if (!closure?.conversation_id) return { ok: false, reason: 'closure_not_found' };
  // Reserva antes de enviar: duas chamadas nunca mandam a pergunta duas vezes.
  const reserved = await db.from('conversation_closures').update({ survey_sent_at: now().toISOString() }).eq('id', closureId).is('survey_sent_at', null).select('id');
  if (reserved.error || !reserved.data?.length) return { ok: false, reason: 'already_sent' };
  const result = await sendSurveyMessage(db, closure.conversation_id, CLOSURE_SURVEY_TEXT, 'closure_survey', closureId, deps);
  // Não enviou: libera a pesquisa, assim uma resposta "5" qualquer não vira nota por engano.
  if (!result.ok) await db.from('conversation_closures').update({ survey_sent_at: null }).eq('id', closureId);
  return result;
}

export type PendingSurvey = { closureId: string; conversationId: string };

/** Pesquisa enviada nas últimas 24 h, ainda sem nota, numa conversa encerrada deste contato e canal. */
export async function findPendingSurvey(db: Db, input: { organizationId: string; contactId: string; channel: string; now?: Date }): Promise<PendingSurvey | null> {
  const now = input.now ?? new Date();
  const since = new Date(now.getTime() - SURVEY_WINDOW_MS).toISOString();
  const conversations = await db.from('conversations').select('id').eq('organization_id', input.organizationId)
    .eq('contact_id', input.contactId).eq('channel', input.channel).eq('status', 'closed').gte('closed_at', since)
    .order('closed_at', { ascending: false }).limit(5);
  const ids = ((conversations.data ?? []) as Array<{ id: string }>).map(row => row.id);
  if (!ids.length) return null;
  const closures = await db.from('conversation_closures').select('id,conversation_id').in('conversation_id', ids)
    .is('customer_rating', null).gte('survey_sent_at', since).order('survey_sent_at', { ascending: false }).limit(1).maybeSingle();
  const row = closures.data as { id: string; conversation_id: string } | null;
  return row ? { closureId: row.id, conversationId: row.conversation_id } : null;
}

/**
 * Grava a nota do cliente (só a primeira resposta vale) e deixa o registro no histórico.
 * Devolve false quando a pesquisa já tinha nota.
 */
export async function recordCustomerRating(db: Db, input: { organizationId: string; closureId: string; conversationId: string; rating: number; now?: Date }): Promise<boolean> {
  const at = (input.now ?? new Date()).toISOString();
  const updated = await db.from('conversation_closures').update({ customer_rating: input.rating, customer_rated_at: at })
    .eq('id', input.closureId).is('customer_rating', null).select('id');
  if (updated.error || !updated.data?.length) return false;
  await db.from('messages').insert({
    organization_id: input.organizationId, conversation_id: input.conversationId, direction: 'internal', message_type: 'system',
    body: customerRatingText(input.rating), delivery_status: 'sent', sender_id: null,
    payload: { source: 'closure', kind: 'closure_rating', closure_id: input.closureId, customer_rating: input.rating },
  });
  return true;
}

/** Agradece a nota (melhor esforço: falha aqui não desfaz a nota). */
export async function sendSurveyThanks(db: Db, input: PendingSurvey, deps: SurveyDeps): Promise<void> {
  await sendSurveyMessage(db, input.conversationId, CLOSURE_THANKS_TEXT, 'closure_survey_thanks', input.closureId, deps).catch(() => undefined);
}
