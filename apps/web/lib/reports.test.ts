import { describe, expect, it } from 'vitest';
import { reportCsv, summarizeReport, type ReportRows } from './reports';

const now = new Date('2026-12-03T12:00:00Z');
const rows: ReportRows = {
  contacts: [{ id: 'c1', created_at: '2026-12-01T00:00:00Z' }, { id: 'c2', created_at: '2026-01-01T00:00:00Z' }],
  conversations: [
    { id: 'v1', status: 'open', channel: 'whatsapp', created_at: '2026-12-02T00:00:00Z' },
    { id: 'v2', status: 'closed', channel: 'webchat', created_at: '2026-06-01T00:00:00Z' },
    { id: 'v3', status: 'closed', channel: 'whatsapp', created_at: '2026-06-01T00:00:00Z' },
  ],
  opportunities: [
    { id: 'o1', amount: 100, created_at: '2026-12-02T00:00:00Z', crm_stages: { final_type: null } },
    { id: 'o2', amount: '250.5', created_at: '2026-05-01T00:00:00Z', crm_stages: [{ final_type: 'won' }] },
    { id: 'o3', amount: 40, created_at: '2026-05-01T00:00:00Z', crm_stages: { final_type: 'lost' } },
  ],
};

describe('summarizeReport', () => {
  it('todo o período bate com os totais das telas de origem', () => {
    const s = summarizeReport(rows, 'all', now);
    expect(s).toMatchObject({ contacts: 2, conversations: 3, open: 1, closed: 2, opportunities: 3, won: 1, conversion: 33, openValue: 100, wonValue: 250.5 });
    expect(s.byChannel).toEqual([{ channel: 'whatsapp', label: 'WhatsApp', count: 2 }, { channel: 'webchat', label: 'Chat do site', count: 1 }]);
  });

  it('filtra pelo período escolhido', () => {
    const s = summarizeReport(rows, '7', now);
    expect(s).toMatchObject({ contacts: 1, conversations: 1, opportunities: 1, won: 0, openValue: 100 });
  });
});

describe('reportCsv', () => {
  it('gera CSV com ponto e vírgula e valores em reais', () => {
    const csv = reportCsv(summarizeReport(rows, 'all', now), 'Todo o período');
    expect(csv.split('\n')[0]).toBe('Indicador;Valor');
    expect(csv).toContain('Valor ganho (R$);250,50');
    expect(csv).toContain('Conversas · Chat do site;1');
  });
});
