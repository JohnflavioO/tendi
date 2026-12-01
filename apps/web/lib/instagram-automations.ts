/**
 * Automação "comente X e receba no direct" (estilo ManyChat) para o Instagram: regras puras de
 * casamento de palavra-chave, sem rede e sem banco. A parte com banco/Graph API fica em
 * instagram-automations-server.ts, igual à separação de agenda.ts / agenda-reminders-server.ts.
 */

export const MAX_KEYWORD_LENGTH = 60;
export const MAX_REPLY_LENGTH = 1000;

const normalize = (value: string) => value
  .toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9\s]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export type CommentAutomation = { id: string; keyword: string; reply_text: string; is_active: boolean };

/** O comentário contém a palavra-chave como palavra inteira (não só como pedaço de outra palavra)? */
export function keywordMatches(commentText: string, keyword: string): boolean {
  const normalizedComment = normalize(commentText);
  const normalizedKeyword = normalize(keyword);
  if (!normalizedComment || !normalizedKeyword) return false;
  return new RegExp(`\\b${escapeRegExp(normalizedKeyword)}\\b`).test(normalizedComment);
}

/** Primeira automação ativa cuja palavra-chave bate com o comentário (ordem = prioridade). */
export function matchAutomation(automations: CommentAutomation[], commentText: string): CommentAutomation | null {
  return automations.find(item => item.is_active && keywordMatches(commentText, item.keyword)) ?? null;
}
