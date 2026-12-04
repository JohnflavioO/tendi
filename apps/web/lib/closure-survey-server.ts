import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CLOSURE_NOTICE_TEXT, CLOSURE_SURVEY_BUTTON, CLOSURE_SURVEY_FALLBACK_TEXT, CLOSURE_SURVEY_OPTIONS, CLOSURE_SURVEY_TEXT,
  CLOSURE_SURVEY_WEBCHAT_BODY, CLOSURE_THANKS_TEXT, SURVEY_COOLDOWN_MS, SURVEY_WINDOW_MS, customerRatingText,
} from './closure';

/**
 * Nota do cliente no encerramento: depois que o atendimento é encerrado, o servidor manda ao cliente,
 * pelo mesmo canal, primeiro o aviso de encerramento e depois, numa mensagem separada, o pedido de nota
 * com as opções de 1 a 5. Quando o cliente escolhe, grava no encerramento sem reabrir a conversa.
 * Sempre com a chave de serviço (quem chama é uma rota já autorizada, a IA ou o webhook).
 */

type Db = SupabaseClient<any, any, any>;
type Json = Record<string, unknown>;

/** POST na D-API (WhatsApp). */
export type SurveySendFn = (path: string, body: Json) => Promise<unknown>;
/** Envio pela Graph API da Meta (Instagram/Messenger); quickReplies vira os botões de resposta rápida. */
export type SurveyMetaSendFn = (input: { channel: 'instagram' | 'messenger'; connectionId: string; accountId: string; recipientId: string; text: string; quickReplies?: string[] }) => Promise<unknown>;
export type SurveyDeps = { send?: SurveySendFn; sendMeta?: SurveyMetaSendFn; now?: () => Date };

export const SURVEY_CHANNELS = ['whatsapp', 'instagram', 'messenger', 'webchat'] as const;
const senderFor = (kind: SurveyKind) => ({ type: 'system', name: kind === 'closure_notice' ? 'Encerramento' : 'Pesquisa de satisfação' });
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300);
const text = (value: unknown) => (typeof value === 'string' ? value : '');

type ConversationRow = { id: string; organization_id: string; contact_id: string | null; channel: string; status: string; contacts: unknown };
type SurveyKind = 'closure_notice' | 'closure_survey' | 'closure_survey_thanks';
type Target =
  | { channel: 'whatsapp'; send: SurveySendFn; sessionId: string; phone: string }
  | { channel: 'instagram' | 'messenger'; sendMeta: SurveyMetaSendFn; connectionId: string; accountId: string; recipientId: string }
  | { channel: 'webchat' };

async function loadConversation(db: Db, conversationId: string): Promise<ConversationRow | null> {
  const found = await db.from('conversations').select('id,organization_id,contact_id,channel,status,contacts(phone_e164,external_id)').eq('id', conversationId).maybeSingle();
  return found.data as ConversationRow | null;
}

/** Para onde mandar: a sessão do WhatsApp ou a conta da Meta da empresa, e o cliente. Null quando não dá. */
async function resolveTarget(db: Db, conversation: ConversationRow, deps: SurveyDeps): Promise<Target | { reason: string }> {
  if (!(SURVEY_CHANNELS as readonly string[]).includes(conversation.channel)) return { reason: 'channel_without_survey' };
  // Chat do site: sem provedor externo, a mensagem só precisa ficar na conversa — o widget lê por polling.
  if (conversation.channel === 'webchat') return { channel: 'webchat' };
  const contact = (Array.isArray(conversation.contacts) ? conversation.contacts[0] : conversation.contacts) as { phone_e164?: string | null; external_id?: string | null } | null;
  if (conversation.channel === 'whatsapp') {
    const phone = text(contact?.phone_e164).replace(/\D/g, '');
    const connection = await db.from('channel_connections').select('provider_account_id,status').eq('organization_id', conversation.organization_id).eq('channel', 'whatsapp').maybeSingle();
    const sessionId = text(connection.data?.provider_account_id);
    if (!deps.send || !/^\d{8,15}$/.test(phone) || !sessionId || connection.data?.status !== 'connected') return { reason: 'whatsapp_unavailable' };
    return { channel: 'whatsapp', send: deps.send, sessionId, phone };
  }
  const channel = conversation.channel as 'instagram' | 'messenger';
  const externalId = text(contact?.external_id);
  const recipientId = externalId.startsWith(`${channel}:`) ? externalId.slice(channel.length + 1) : '';
  const connection = await db.from('channel_connections').select('id,provider_account_id,status').eq('organization_id', conversation.organization_id).eq('channel', channel).order('created_at', { ascending: false }).limit(1).maybeSingle();
  const accountId = text(connection.data?.provider_account_id);
  if (!deps.sendMeta || !recipientId || !accountId || connection.data?.status !== 'connected') return { reason: `${channel}_unavailable` };
  return { channel, sendMeta: deps.sendMeta, connectionId: text(connection.data?.id), accountId, recipientId };
}

/**
 * Manda uma mensagem automática da pesquisa e registra no Inbox, sem mexer no status nem no modo da IA.
 * Com `options`, vai com as notas de 1 a 5: lista no WhatsApp, respostas rápidas no Instagram/Messenger;
 * se o WhatsApp recusar a lista, vai como texto com as opções, uma por linha.
 */
async function deliverSurveyMessage(db: Db, conversation: ConversationRow, target: Target, input: { body: string; kind: SurveyKind; closureId: string; options?: boolean }, deps: SurveyDeps): Promise<{ ok: boolean; reason?: string }> {
  const now = deps.now ?? (() => new Date());
  const titles = CLOSURE_SURVEY_OPTIONS.map(option => option.title);
  const isWebchat = target.channel === 'webchat';
  // Chat do site: a lista numerada no corpo vira botões no widget (ver CLOSURE_SURVEY_WEBCHAT_BODY);
  // sem o objeto "interactive" dos outros canais, que o widget não entende.
  const body = input.options && isWebchat ? CLOSURE_SURVEY_WEBCHAT_BODY : input.body;
  const payload: Json = {
    source: 'closure', kind: input.kind, closure_id: input.closureId, sender: senderFor(input.kind),
    ...(input.options && !isWebchat ? { interactive: { type: target.channel === 'whatsapp' ? 'list' : 'quick_replies', buttons: CLOSURE_SURVEY_OPTIONS.map(option => ({ id: option.id, title: option.title })) } } : {}),
  };
  const inserted = await db.from('messages').insert({
    organization_id: conversation.organization_id, conversation_id: conversation.id, direction: 'outbound',
    message_type: input.options && !isWebchat ? 'interactive' : 'text', body, delivery_status: isWebchat ? 'sent' : 'queued',
    provider: target.channel === 'whatsapp' ? 'd-api' : target.channel, sent_at: now().toISOString(), payload,
  }).select('id').single();
  if (inserted.error || !inserted.data) return { ok: false, reason: 'message_insert_failed' };
  const rowId = (inserted.data as { id: string }).id;
  // Chat do site: não há provedor externo pra chamar, quem lê é o navegador do visitante por polling.
  if (isWebchat) return { ok: true };
  try {
    if (target.channel === 'whatsapp') {
      if (input.options) {
        try {
          await target.send('/interactive/send/list', {
            sessionId: target.sessionId, to: target.phone, description: input.body, buttonText: CLOSURE_SURVEY_BUTTON,
            sections: [{ title: 'Nota do atendimento', rows: CLOSURE_SURVEY_OPTIONS.map(option => ({ rowId: option.id, title: option.title })) }],
          });
        } catch (listError) {
          // Provedor sem lista (ex.: número oficial): o pedido vai como texto, com as opções uma por linha.
          console.warn('[Pesquisa] lista recusada, enviando como texto', { conversationId: conversation.id, message: errorText(listError) });
          await target.send('/messages/send/text', { sessionId: target.sessionId, to: target.phone, text: CLOSURE_SURVEY_FALLBACK_TEXT });
          const { interactive: _interactive, ...textPayload } = payload;
          void _interactive;
          await db.from('messages').update({ message_type: 'text', body: CLOSURE_SURVEY_FALLBACK_TEXT, payload: { ...textPayload, buttons_fallback: true } }).eq('id', rowId);
        }
      } else {
        await target.send('/messages/send/text', { sessionId: target.sessionId, to: target.phone, text: input.body });
      }
    } else {
      await target.sendMeta({
        channel: target.channel, connectionId: target.connectionId, accountId: target.accountId, recipientId: target.recipientId,
        text: input.body, ...(input.options ? { quickReplies: titles } : {}),
      });
    }
    await db.from('messages').update({ delivery_status: 'sent', sent_at: now().toISOString() }).eq('id', rowId);
    return { ok: true };
  } catch (error) {
    await db.from('messages').update({ delivery_status: 'failed', payload: { ...payload, error: errorText(error) } }).eq('id', rowId);
    return { ok: false, reason: errorText(error) };
  }
}

/** O contato já avaliou algum atendimento nos últimos 30 dias? Então não pede de novo. */
async function ratedRecently(db: Db, conversation: ConversationRow, now: Date): Promise<boolean> {
  if (!conversation.contact_id) return false;
  const conversations = await db.from('conversations').select('id').eq('organization_id', conversation.organization_id).eq('contact_id', conversation.contact_id);
  const ids = ((conversations.data ?? []) as Array<{ id: string }>).map(row => row.id);
  if (!ids.length) return false;
  const since = new Date(now.getTime() - SURVEY_COOLDOWN_MS).toISOString();
  const rated = await db.from('conversation_closures').select('id').in('conversation_id', ids).gte('customer_rated_at', since).limit(1).maybeSingle();
  return Boolean(rated.data);
}

/**
 * Depois do encerramento (uma vez por encerramento): primeiro o aviso de que o atendimento foi encerrado,
 * depois, separado, o pedido de nota com as opções de 1 a 5. Só com a conversa ainda encerrada, e não
 * pede de novo a quem já avaliou recentemente (o aviso de encerramento vai mesmo assim).
 */
export async function sendClosureSurvey(db: Db, closureId: string, deps: SurveyDeps): Promise<{ ok: boolean; reason?: string }> {
  const now = deps.now ?? (() => new Date());
  const found = await db.from('conversation_closures').select('id,conversation_id,survey_sent_at').eq('id', closureId).maybeSingle();
  const closure = found.data as { id: string; conversation_id: string | null; survey_sent_at: string | null } | null;
  if (!closure?.conversation_id) return { ok: false, reason: 'closure_not_found' };
  if (closure.survey_sent_at) return { ok: false, reason: 'already_sent' };
  const conversation = await loadConversation(db, closure.conversation_id);
  if (!conversation) return { ok: false, reason: 'conversation_not_found' };
  // Nunca no meio de um atendimento: se a conversa já foi reaberta, não manda nada.
  if (conversation.status !== 'closed') return { ok: false, reason: 'conversation_not_closed' };
  const target = await resolveTarget(db, conversation, deps);
  if ('reason' in target) return { ok: false, reason: target.reason };
  // Reserva antes de enviar: duas chamadas nunca mandam o aviso e a pergunta duas vezes.
  const reserved = await db.from('conversation_closures').update({ survey_sent_at: now().toISOString() }).eq('id', closureId).is('survey_sent_at', null).select('id');
  if (reserved.error || !reserved.data?.length) return { ok: false, reason: 'already_sent' };
  const release = () => db.from('conversation_closures').update({ survey_sent_at: null }).eq('id', closureId);

  const skipSurvey = await ratedRecently(db, conversation, now());
  const notice = await deliverSurveyMessage(db, conversation, target, { body: CLOSURE_NOTICE_TEXT, kind: 'closure_notice', closureId }, deps);
  if (!notice.ok) { await release(); return notice; }
  if (skipSurvey) {
    // Sem pedido de nota: libera a marca para uma resposta qualquer não virar nota por engano.
    await release();
    return { ok: false, reason: 'already_rated' };
  }
  const survey = await deliverSurveyMessage(db, conversation, target, { body: CLOSURE_SURVEY_TEXT, kind: 'closure_survey', closureId, options: true }, deps);
  // Não enviou: libera a pesquisa, assim uma resposta "5" qualquer não vira nota por engano.
  if (!survey.ok) await release();
  return survey;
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
  try {
    const conversation = await loadConversation(db, input.conversationId);
    if (!conversation) return;
    const target = await resolveTarget(db, conversation, deps);
    if ('reason' in target) return;
    await deliverSurveyMessage(db, conversation, target, { body: CLOSURE_THANKS_TEXT, kind: 'closure_survey_thanks', closureId: input.closureId }, deps);
  } catch {
    // melhor esforço
  }
}
