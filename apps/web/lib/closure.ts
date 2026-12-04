/**
 * Encerramento de atendimento com classificação (opcional, ligado em Configurações).
 * Regras puras, usadas na tela, no relatório e na resposta da IA. Sem import com `@/` (vitest).
 */

export const CLOSURE_REASONS = ['resolved', 'sale', 'appointment', 'support', 'other'] as const;
export type ClosureReason = (typeof CLOSURE_REASONS)[number];

export const CLOSURE_REASON_LABEL: Record<ClosureReason, string> = {
  resolved: 'Resolvido',
  sale: 'Venda',
  appointment: 'Agendamento',
  support: 'Suporte',
  other: 'Outro',
};

export const isClosureReason = (value: unknown): value is ClosureReason =>
  typeof value === 'string' && (CLOSURE_REASONS as readonly string[]).includes(value);

export const MAX_CLOSURE_COMMENT = 1000;

/** Nota opcional de 1 a 5; qualquer outra coisa vira "sem nota". */
export function normalizeRating(value: unknown): number | null {
  const number = typeof value === 'string' ? Number(value) : value;
  return typeof number === 'number' && Number.isInteger(number) && number >= 1 && number <= 5 ? number : null;
}

/** Texto do registro no histórico da conversa (o mesmo que o banco grava quando a equipe encerra). */
export function closureHistoryText(input: { closedByName: string; reason: ClosureReason; rating?: number | null; comment?: string | null }): string {
  const rating = normalizeRating(input.rating);
  const comment = input.comment?.trim();
  return `Atendimento encerrado por ${input.closedByName} · Motivo: ${CLOSURE_REASON_LABEL[input.reason]}`
    + (rating ? ` · Nota ${rating}/5` : '')
    + (comment ? ` · "${comment}"` : '');
}

/**
 * Marcador que o agente de IA põe no fim da resposta quando conclui o atendimento sozinho:
 * [[ENCERRAR: resolvido]]. Aceita o motivo em português ou o código; sem motivo válido, "outro".
 */
export const CLOSE_MARKER = 'ENCERRAR';
const CLOSE_PATTERN = new RegExp(`\\[\\[\\s*${CLOSE_MARKER}\\s*(?::([^\\]]*))?\\]\\]`, 'gi');

const REASON_WORDS: Record<string, ClosureReason> = {
  resolvido: 'resolved', resolved: 'resolved',
  venda: 'sale', sale: 'sale',
  agendamento: 'appointment', appointment: 'appointment',
  suporte: 'support', support: 'support',
  outro: 'other', other: 'other',
};

const plain = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

export function extractCloseRequest(raw: string): { text: string; close: ClosureReason | null } {
  let close: ClosureReason | null = null;
  const text = raw.replace(CLOSE_PATTERN, (_match, reason: string | undefined) => {
    close = REASON_WORDS[plain(reason ?? '')] ?? 'other';
    return '';
  }).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text, close };
}

/** Instrução extra do prompt quando a empresa ligou o encerramento com classificação. */
export function closurePromptInstructions(): string {
  return [
    'Encerramento do atendimento:',
    `- Quando o atendimento estiver concluído (o cliente teve o que precisava e se despediu ou confirmou que não precisa de mais nada), escreva sua última mensagem normalmente e acrescente no fim o marcador [[${CLOSE_MARKER}: motivo]].`,
    '- Use como motivo uma destas palavras: resolvido, venda, agendamento, suporte ou outro.',
    '- Nunca use esse marcador junto com a transferência para um atendente, nem enquanto o cliente ainda tiver dúvidas.',
  ].join('\n');
}

export type ClosureRow = { reason: string; rating: number | null; closed_by_type: string; closed_by_name: string; customer_rating?: number | null };

/** Resumo para o relatório: total, por motivo, por quem encerrou e nota média. */
export function summarizeClosures(rows: ClosureRow[]) {
  const byReason = Object.fromEntries(CLOSURE_REASONS.map(reason => [reason, 0])) as Record<ClosureReason, number>;
  const byPerson = new Map<string, { name: string; ai: boolean; count: number }>();
  let ratingSum = 0;
  let rated = 0;
  let customerSum = 0;
  let customerRated = 0;
  for (const row of rows) {
    byReason[isClosureReason(row.reason) ? row.reason : 'other'] += 1;
    const ai = row.closed_by_type === 'ai';
    const key = `${ai ? 'ai' : 'user'}:${row.closed_by_name}`;
    const person = byPerson.get(key) ?? { name: row.closed_by_name, ai, count: 0 };
    person.count += 1;
    byPerson.set(key, person);
    const rating = normalizeRating(row.rating);
    if (rating) { ratingSum += rating; rated += 1; }
    const customer = normalizeRating(row.customer_rating);
    if (customer) { customerSum += customer; customerRated += 1; }
  }
  return {
    total: rows.length,
    byReason,
    byPerson: [...byPerson.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    averageRating: rated ? Math.round((ratingSum / rated) * 10) / 10 : null,
    rated,
    averageCustomerRating: customerRated ? Math.round((customerSum / customerRated) * 10) / 10 : null,
    customerRated,
  };
}

// Nota do cliente -----------------------------------------------------------------------------------

/** Primeira mensagem ao cliente quando o atendimento é encerrado (pela equipe ou pela IA). */
export const CLOSURE_NOTICE_TEXT = 'Seu atendimento foi encerrado. Obrigado pelo contato!';
/** Pedido de nota, numa mensagem separada, logo depois do aviso de encerramento, com as opções de 1 a 5. */
export const CLOSURE_SURVEY_TEXT = 'Como você avalia o atendimento que recebeu?';
/** Texto do botão que abre a lista de notas no WhatsApp (até 20 caracteres). */
export const CLOSURE_SURVEY_BUTTON = 'Escolher nota';
/** As opções de nota (título até 20 caracteres: cabe no WhatsApp e no Instagram). */
export const CLOSURE_SURVEY_OPTIONS = [
  { rating: 1, id: 'nota-1', title: '1 - Péssimo' },
  { rating: 2, id: 'nota-2', title: '2 - Ruim' },
  { rating: 3, id: 'nota-3', title: '3 - Regular' },
  { rating: 4, id: 'nota-4', title: '4 - Bom' },
  { rating: 5, id: 'nota-5', title: '5 - Ótimo' },
] as const;
/** Se o provedor recusar a lista, o pedido vai como texto com as opções, uma por linha. */
export const CLOSURE_SURVEY_FALLBACK_TEXT = `${CLOSURE_SURVEY_TEXT}\n\n${CLOSURE_SURVEY_OPTIONS.map(option => option.title).join('\n')}`;
/**
 * Pedido de nota no chat do site: lista numerada no fim do texto — o widget (webchat.js) já
 * transforma esse formato em botões clicáveis, o mesmo mecanismo usado pelas opções da IA.
 */
export const CLOSURE_SURVEY_WEBCHAT_BODY = `${CLOSURE_SURVEY_TEXT}\n\n${CLOSURE_SURVEY_OPTIONS.map((option, index) => `${index + 1}. ${option.title}`).join('\n')}`;
/** Quem já avaliou um atendimento nesse período não recebe o pedido de novo. */
export const SURVEY_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
export const CLOSURE_THANKS_TEXT = 'Obrigado pela sua avaliação! Se precisar de algo, é só mandar mensagem.';
/** Até quando uma resposta do cliente ainda vale como nota da pesquisa. */
export const SURVEY_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Lê a nota que o cliente respondeu: a opção tocada ("4 - Bom"), "4", "nota 4", "4/5", "4 estrelas" ou "⭐⭐⭐⭐".
 * Qualquer outra mensagem não é nota (segue como conversa normal).
 */
export function parseSurveyRating(text: string | null | undefined): number | null {
  const value = (text ?? '').trim();
  if (!value) return null;
  const stars = value.replace(/\uFE0F/g, '');
  if (/^(?:⭐|🌟|★)+$/u.test(stars)) {
    const count = [...stars].length;
    return count >= 1 && count <= 5 ? count : null;
  }
  const match = plain(value).match(/^(?:nota\s*)?([1-5])\s*(?:\/\s*5|de\s*5)?\s*(?:estrelas?)?\s*(?:[-–]\s*(?:pessimo|ruim|regular|bom|otimo))?\s*[.!]*$/);
  return match ? Number(match[1]) : null;
}

export function customerRatingText(rating: number): string {
  return `Cliente avaliou o atendimento: ${rating}/5`;
}
