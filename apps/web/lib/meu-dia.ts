/**
 * "Meu dia" (tela Início): regras puras para montar as listas a partir das tabelas que já existem.
 * Sem import com `@/` para o vitest conseguir carregar.
 */

export type ThreadMessage = { direction: string; created_at: string };

/**
 * Desde quando o cliente espera resposta: a mensagem mais antiga do cliente depois da última
 * resposta da empresa (da equipe ou da IA). Notas internas não contam. null = não está esperando.
 * Aceita as mensagens em qualquer ordem.
 */
export function waitingSince(messages: ThreadMessage[] | null | undefined): string | null {
  const thread = (messages ?? [])
    .filter(item => item.direction === 'inbound' || item.direction === 'outbound')
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  if (thread[0]?.direction !== 'inbound') return null;
  let since = thread[0].created_at;
  for (const item of thread) {
    if (item.direction !== 'inbound') break;
    since = item.created_at;
  }
  return since;
}

/** Tempo de espera em palavras curtas: "agora", "12 min", "3 h", "2 dias". */
export function formatWaiting(since: string | Date, now: Date = new Date()): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(since).getTime()) / 60_000));
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? '1 dia' : `${days} dias`;
}

/** Etapa aberta do funil (sem tipo final ou "open"); ganho e perdido ficam de fora. */
export const isOpenStage = (finalType: string | null | undefined): boolean => !finalType || finalType === 'open';

export const FOLLOW_UP_DAYS = 2;

/** Dias inteiros desde a última mudança da oportunidade. */
export const daysSince = (instant: string, now: Date = new Date()): number =>
  Math.max(0, Math.floor((now.getTime() - Date.parse(instant)) / 86_400_000));

/** Oportunidade parada: aberta e sem mudança há mais de FOLLOW_UP_DAYS dias. */
export const isStalled = (updatedAt: string, now: Date = new Date(), days = FOLLOW_UP_DAYS): boolean =>
  now.getTime() - Date.parse(updatedAt) > days * 86_400_000;

export type AiEvent = { conversation_id: string | null; outcome: string };

/**
 * Resumo do dia do agente de IA: conversas diferentes que ele respondeu, conversas que passou
 * para a equipe e agendamentos que ele mesmo marcou (appointments.source = 'ai').
 */
export function aiDaySummary(events: AiEvent[], aiAppointments: number): { replied: number; handoff: number; booked: number } {
  // Evento sem conversa (apagada depois) conta como uma conversa à parte.
  const distinct = (outcome: string) => {
    const rows = events.filter(item => item.outcome === outcome);
    return new Set(rows.flatMap(item => item.conversation_id ? [item.conversation_id] : [])).size + rows.filter(item => !item.conversation_id).length;
  };
  return { replied: distinct('replied'), handoff: distinct('handoff'), booked: aiAppointments };
}
