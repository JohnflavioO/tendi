/**
 * Automação "comente X e receba no direct" (estilo ManyChat) para o Instagram: regras puras de
 * casamento de palavra-chave, sem rede e sem banco. A parte com banco/Graph API fica em
 * instagram-automations-server.ts, igual à separação de agenda.ts / agenda-reminders-server.ts.
 */

export const MAX_KEYWORD_LENGTH = 60;
export const MAX_REPLY_LENGTH = 1000;
export const MAX_COMMENT_REPLY_LENGTH = 500;

const normalize = (value: string) => value
  .toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9\s]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * media_id nulo = vale para qualquer publicação da empresa; preenchido = só nessa publicação.
 * comment_reply_text (opcional) = resposta pública no próprio comentário, além do direct.
 */
export type CommentAutomation = { id: string; keyword: string; reply_text: string; is_active: boolean; media_id: string | null; comment_reply_text: string | null };

/** O comentário contém a palavra-chave como palavra inteira (não só como pedaço de outra palavra)? */
export function keywordMatches(commentText: string, keyword: string): boolean {
  const normalizedComment = normalize(commentText);
  const normalizedKeyword = normalize(keyword);
  if (!normalizedComment || !normalizedKeyword) return false;
  return new RegExp(`\\b${escapeRegExp(normalizedKeyword)}\\b`).test(normalizedComment);
}

/**
 * Primeira automação ativa cuja palavra-chave bate com o comentário (ordem = prioridade). Uma
 * automação presa a uma publicação (media_id) só vale pra comentário feito justo nela.
 */
export function matchAutomation(automations: CommentAutomation[], commentText: string, mediaId: string | null): CommentAutomation | null {
  return automations.find(item =>
    item.is_active
    && (item.media_id === null || item.media_id === mediaId)
    && keywordMatches(commentText, item.keyword)
  ) ?? null;
}
