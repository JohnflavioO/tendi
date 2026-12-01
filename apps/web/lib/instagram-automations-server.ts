import type { SupabaseClient } from '@supabase/supabase-js';
import type { MetaCommentEvent } from './meta';
import { matchAutomation, renderAutomationText, type CommentAutomation } from './instagram-automations';
import { ensureMetaContact, ensureMetaConversation, findMetaConnection } from './meta-webhook';

/**
 * Lado com banco e Graph API da automação "comente X e receba no direct": acha a conexão do
 * Instagram pelo id da conta, casa o comentário com as automações ativas da empresa e responde no
 * direct de quem comentou (private reply). Chamado pelo webhook da Meta (lib/meta-webhook.ts não
 * trata comentário, só mensagem — por isso fica num arquivo à parte, como agenda-reminders-server.ts).
 */

type Db = SupabaseClient<any, any, any>;

export type SendPrivateReplyFn = (pageAccessToken: string, pageId: string, commentId: string, text: string) => Promise<unknown>;
export type ReplyToCommentFn = (pageAccessToken: string, commentId: string, text: string) => Promise<unknown>;

export type AutomationOutcome = { handled: boolean; reason?: string; automationId?: string };

/**
 * Id da Página do Facebook ligada à conta do Instagram: quem recebe o POST da resposta privada
 * (não é a conta do Instagram). Vem do que foi guardado ao conectar; em conexões antigas, sem essa
 * informação, usa o Messenger da mesma empresa (mesma Página), como em /api/meta/instagram/check.
 */
async function resolveFacebookPageId(db: Db, organizationId: string, settings: Record<string, unknown> | null): Promise<string> {
  const stored = settings && typeof settings.page_id === 'string' ? settings.page_id : '';
  if (stored) return stored;
  const { data } = await db.from('channel_connections').select('provider_account_id')
    .eq('organization_id', organizationId).eq('channel', 'messenger').eq('status', 'connected').order('created_at', { ascending: false }).limit(1).maybeSingle();
  return (data as { provider_account_id?: string | null } | null)?.provider_account_id ?? '';
}

/**
 * O plano da empresa inclui a automação de comentários? (coluna subscription_plans.instagram_automation_enabled,
 * mesmo padrão da 2ª via de boleto em boleto-server.ts). Conferido aqui, na hora de disparar — não
 * só na tela — pra uma empresa que fez downgrade depois de criar automações não continuar usando.
 */
export async function organizationHasInstagramAutomationPlan(db: Db, organizationId: string): Promise<boolean> {
  const { data: org } = await db.from('organizations').select('plan_code').eq('id', organizationId).maybeSingle();
  const planCode = (org as { plan_code?: string | null } | null)?.plan_code;
  if (!planCode) return false;
  const { data: plan } = await db.from('subscription_plans').select('instagram_automation_enabled').eq('code', planCode).maybeSingle();
  return (plan as { instagram_automation_enabled?: boolean } | null)?.instagram_automation_enabled === true;
}

export async function runCommentAutomation(db: Db, event: MetaCommentEvent, deps: { sendPrivateReply: SendPrivateReplyFn; replyToComment?: ReplyToCommentFn; now?: () => Date }): Promise<AutomationOutcome> {
  const connection = await findMetaConnection(db, 'instagram', event.pageId);
  if (!connection) return { handled: false, reason: 'connection_not_found' };

  if (!(await organizationHasInstagramAutomationPlan(db, connection.organization_id))) return { handled: false, reason: 'plan_not_allowed' };

  const automations = await db.from('instagram_comment_automations')
    .select('id,keyword,reply_text,is_active,media_id,comment_reply_text').eq('organization_id', connection.organization_id).eq('is_active', true);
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

  const pageId = await resolveFacebookPageId(db, connection.organization_id, connection.settings);
  if (!pageId) throw new Error('Página do Facebook da conexão do Instagram não identificada. Reconecte em Conexões.');

  // {nome} vira o usuário do Instagram de quem comentou — é o único dado de identificação que o
  // webhook de comentário traz (a Meta não entrega o primeiro nome de verdade por privacidade).
  const vars = { nome: event.commenterUsername ?? '' };
  const directText = renderAutomationText(automation.reply_text, vars);
  await deps.sendPrivateReply(token, pageId, event.commentId, directText);

  // Resposta pública opcional no próprio comentário, pra o lead não achar que foi ignorado
  // enquanto a resposta de verdade (com link, etc.) vai só no direct. Nunca desfaz o direct, já
  // enviado, se só esta parte falhar (comentário de resposta, por exemplo, não pode ser respondido).
  if (automation.comment_reply_text && deps.replyToComment) {
    try {
      await deps.replyToComment(token, event.commentId, renderAutomationText(automation.comment_reply_text, vars));
    } catch (error) {
      console.warn('[Instagram] falha ao responder publicamente o comentário', { commentId: event.commentId, message: error instanceof Error ? error.message : String(error) });
    }
  }

  // Deixa rastro no Inbox para a equipe ver que a automação respondeu; nunca desfaz o envio (já
  // feito pela Graph API) se só esta parte falhar.
  const now = deps.now ?? (() => new Date());
  try {
    const contactId = await ensureMetaContact(db, connection.organization_id, 'instagram', event.commenterId);
    const conversation = await ensureMetaConversation(db, connection.organization_id, contactId, 'instagram', now().toISOString());
    await db.from('messages').insert({
      organization_id: connection.organization_id, conversation_id: conversation.id, direction: 'outbound', message_type: 'text',
      body: directText, delivery_status: 'sent', provider: 'instagram', sent_at: now().toISOString(),
      payload: { source: 'instagram_comment_automation', automation_id: automation.id, comment_id: event.commentId, sender: { type: 'system', name: 'Automação de comentário' } },
    });
    await db.from('conversations').update({ last_message_at: now().toISOString() }).eq('id', conversation.id);
  } catch {
    /* ignorado de propósito: ver comentário acima */
  }

  return { handled: true, automationId: automation.id };
}
