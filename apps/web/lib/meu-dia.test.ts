import { describe, expect, it } from 'vitest';
import { aiDaySummary, daysSince, formatWaiting, isOpenStage, isStalled, waitingSince } from './meu-dia';

const at = (minute: number) => new Date(Date.UTC(2026, 11, 3, 12, minute)).toISOString();

describe('waitingSince', () => {
  it('conta a partir da primeira mensagem do cliente depois da última resposta', () => {
    expect(waitingSince([
      { direction: 'outbound', created_at: at(0) },
      { direction: 'inbound', created_at: at(5) },
      { direction: 'internal', created_at: at(6) },
      { direction: 'inbound', created_at: at(9) },
    ])).toBe(at(5));
  });
  it('não espera quando a última mensagem é da empresa', () => {
    expect(waitingSince([{ direction: 'inbound', created_at: at(1) }, { direction: 'outbound', created_at: at(2) }])).toBeNull();
  });
  it('conversa só com mensagens do cliente espera desde a primeira', () => {
    expect(waitingSince([{ direction: 'inbound', created_at: at(8) }, { direction: 'inbound', created_at: at(3) }])).toBe(at(3));
  });
  it('sem mensagens não espera', () => {
    expect(waitingSince([])).toBeNull();
    expect(waitingSince(null)).toBeNull();
  });
});

describe('formatWaiting', () => {
  const now = new Date(Date.UTC(2026, 11, 3, 12, 0));
  it('escreve o tempo em palavras curtas', () => {
    expect(formatWaiting(now, now)).toBe('agora');
    expect(formatWaiting(new Date(now.getTime() - 12 * 60_000), now)).toBe('12 min');
    expect(formatWaiting(new Date(now.getTime() - 3 * 3_600_000), now)).toBe('3 h');
    expect(formatWaiting(new Date(now.getTime() - 26 * 3_600_000), now)).toBe('1 dia');
    expect(formatWaiting(new Date(now.getTime() - 50 * 3_600_000), now)).toBe('2 dias');
  });
});

describe('follow-up', () => {
  const now = new Date(Date.UTC(2026, 11, 3, 12, 0));
  it('só etapas abertas', () => {
    expect(isOpenStage(null)).toBe(true);
    expect(isOpenStage('open')).toBe(true);
    expect(isOpenStage('won')).toBe(false);
    expect(isOpenStage('lost')).toBe(false);
  });
  it('parada há mais de 2 dias', () => {
    expect(isStalled(new Date(now.getTime() - 49 * 3_600_000).toISOString(), now)).toBe(true);
    expect(isStalled(new Date(now.getTime() - 47 * 3_600_000).toISOString(), now)).toBe(false);
    expect(daysSince(new Date(now.getTime() - 73 * 3_600_000).toISOString(), now)).toBe(3);
  });
});

describe('aiDaySummary', () => {
  it('conta conversas diferentes por resultado', () => {
    expect(aiDaySummary([
      { conversation_id: 'a', outcome: 'replied' },
      { conversation_id: 'a', outcome: 'replied' },
      { conversation_id: 'b', outcome: 'replied' },
      { conversation_id: 'b', outcome: 'handoff' },
      { conversation_id: null, outcome: 'handoff' },
      { conversation_id: 'c', outcome: 'error' },
    ], 2)).toEqual({ replied: 2, handoff: 2, booked: 2 });
  });
});
