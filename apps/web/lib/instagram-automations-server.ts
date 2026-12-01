import type { SupabaseClient } from '@supabase/supabase-js';
import type { MetaCommentEvent } from './meta';
import { matchAutomation, type CommentAutomation } from './instagram-automations';
import { ensureMetaContact, ensureMetaConversation, findMetaConnection } from './meta-webhook';

/**
 * Lado com banco e Graph API da automação "comente X e receba no direct": acha a conexão do
 * Instagram pelo id da conta, casa o comentário com as automações ativas da empresa e responde no
 * direct de quem comentou (private reply). Chamado pelo webhook da Meta (lib/meta-webhook.ts não
 * trata comentário, só mensagem — por isso fica num arquivo à parte, como agenda-reminders-server.ts).
 */

type Db = SupabaseClient<any, any, any>;

export type SendPrivateReplyFn = (pageAccessToken: string, commentId: string, text: string) => Promise<unknown>;

export type AutomationOutcome = { handled: boolean; reason?: string; automationId?: string };

export async function runCommentAutomation(db: Db, event: MetaCommentEvent, deps: { sendPrivateReply: SendPrivateReplyFn; now?: () => Date }): Promise<AutomationOutcome> {
  const connection = await findMetaConnection(db, 'instagram', event.pageId);
  if (!connection) return { handled: false, reason: 'connection_not_found' };

  const automations = await db.from('instagram_comment_automations')
    .select('id,keyword,reply_text,is_active,media_id').eq('organization_id', connection.organization_id).eq('is_active', true);
  if (automations.error) throw new Error(`instagram_comment_automations.select: ${automations.error.message}`);
  const automation = matchAutomation((automations.data ?? []) as CommentAutomation[], event.text, event.mediaId);
  if (!automation) return { handled: false, reason: 'no_match' };

  // Trava o comentário antes de responder: se a Meta reentregar o mesmo evento (ela faz isso
  // quando o servidor demora), a segunda vez esbarra na unique constraint e não repete o direct.
  const claim = await db.from('instagram_automation_replies').insert({
    automation_id: automation.id, organization_id: connection.organization_id,
    comment_id: event.commentId, commenter_id: event.commenterId,
  });
  if (claim.error) {
    if (claim.error.code === '23505') return { handled: true, reason: 'already_replied', automationId: automation.id };
    throw new Error(`instagram_automation_replies.insert: ${claim.error.message}`);
  }

  const { data: token, error: tokenError } = await db.rpc('get_channel_secret', { p_connection_id: connection.id });
  if (tokenError || typeof token !== 'string' || !token) throw new Error('Token da conexão do Instagram não encontrado (access token). Reconecte em Conexões.');

  await deps.sendPrivateReply(token, event.commentId, automation.reply_text);

  // Deixa rastro no Inbox para a equipe ver que a automação respondeu; nunca desfaz o envio (já
  // feito pela Graph API) se só esta parte falhar.
  const now = deps.now ?? (() => new Date());
  try {
    const contactId = await ensureMetaContact(db, connection.organization_id, 'instagram', event.commenterId);
    const conversation = await ensureMetaConversation(db, connection.organization_id, contactId, 'instagram', now().toISOString());
    await db.from('messages').insert({
      organization_id: connection.organization_id, conversation_id: conversation.id, direction: 'outbound', message_type: 'text',
      body: automation.reply_text, delivery_status: 'sent', provider: 'instagram', sent_at: now().toISOString(),
      payload: { source: 'instagram_comment_automation', automation_id: automation.id, comment_id: event.commentId, sender: { type: 'system', name: 'Automação de comentário' } },
    });
    await db.from('conversations').update({ last_message_at: now().toISOString() }).eq('id', conversation.id);
  } catch {
    /* ignorado de propósito: ver comentário acima */
  }

  return { handled: true, automationId: automation.id };
}
