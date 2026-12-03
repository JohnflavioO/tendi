/** Relatórios do workspace: contas puras (sem rede), para a tela e para o CSV exportado. */
import { channelLabel } from './channels';

export type ReportPeriod = '7' | '30' | '90' | 'all';
export const REPORT_PERIODS: Array<{ value: ReportPeriod; label: string }> = [
  { value: '7', label: 'Últimos 7 dias' },
  { value: '30', label: 'Últimos 30 dias' },
  { value: '90', label: 'Últimos 90 dias' },
  { value: 'all', label: 'Todo o período' },
];

type Stage = { final_type: string | null } | Array<{ final_type: string | null }> | null;
export type ReportRows = {
  contacts: Array<{ id: string; created_at: string }>;
  conversations: Array<{ id: string; status: string; channel: string; created_at: string }>;
  opportunities: Array<{ id: string; amount: number | string | null; created_at: string; crm_stages?: Stage }>;
};

export type ReportSummary = {
  contacts: number; conversations: number; open: number; closed: number;
  opportunities: number; won: number; conversion: number; openValue: number; wonValue: number;
  byChannel: Array<{ channel: string; label: string; count: number }>;
};

const finalType = (stage: Stage | undefined): string | null => {
  const row = Array.isArray(stage) ? stage[0] : stage;
  return row?.final_type ?? null;
};

/** Desde quando contar: null = todo o período. */
export function periodStart(period: ReportPeriod, now: Date = new Date()): Date | null {
  if (period === 'all') return null;
  return new Date(now.getTime() - Number(period) * 24 * 60 * 60 * 1000);
}

export function summarizeReport(rows: ReportRows, period: ReportPeriod, now: Date = new Date()): ReportSummary {
  const start = periodStart(period, now);
  const inPeriod = <T extends { created_at: string }>(list: T[]) => (start ? list.filter(item => Date.parse(item.created_at) >= start.getTime()) : list);
  const contacts = inPeriod(rows.contacts);
  const conversations = inPeriod(rows.conversations);
  const opportunities = inPeriod(rows.opportunities);
  const won = opportunities.filter(item => finalType(item.crm_stages) === 'won');
  // Igual ao CRM: "em aberto" = etapa sem resultado final (nem ganha nem perdida).
  const open = opportunities.filter(item => { const type = finalType(item.crm_stages); return !type || type === 'open'; });
  const sum = (list: typeof opportunities) => list.reduce((total, item) => total + Number(item.amount || 0), 0);
  const channels = new Map<string, number>();
  for (const item of conversations) channels.set(item.channel, (channels.get(item.channel) ?? 0) + 1);
  return {
    contacts: contacts.length,
    conversations: conversations.length,
    open: conversations.filter(item => item.status === 'open').length,
    closed: conversations.filter(item => item.status === 'closed').length,
    opportunities: opportunities.length,
    won: won.length,
    conversion: opportunities.length ? Math.round((won.length / opportunities.length) * 100) : 0,
    openValue: sum(open),
    wonValue: sum(won),
    byChannel: [...channels.entries()].sort((a, b) => b[1] - a[1]).map(([channel, count]) => ({ channel, label: channelLabel(channel), count })),
  };
}

const csvCell = (value: string | number) => {
  const text = String(value);
  return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
const brl = (value: number) => value.toFixed(2).replace('.', ',');

/** CSV com ";" (abre direto no Excel em português). */
export function reportCsv(summary: ReportSummary, periodLabel: string): string {
  const lines: Array<[string, string | number]> = [
    ['Período', periodLabel],
    ['Contatos', summary.contacts],
    ['Conversas', summary.conversations],
    ['Conversas abertas', summary.open],
    ['Conversas encerradas', summary.closed],
    ...summary.byChannel.map(item => [`Conversas · ${item.label}`, item.count] as [string, number]),
    ['Oportunidades', summary.opportunities],
    ['Vendas ganhas', summary.won],
    ['Taxa de conversão (%)', summary.conversion],
    ['Valor em aberto (R$)', brl(summary.openValue)],
    ['Valor ganho (R$)', brl(summary.wonValue)],
  ];
  return ['Indicador;Valor', ...lines.map(([label, value]) => `${csvCell(label)};${csvCell(value)}`)].join('\n');
}
