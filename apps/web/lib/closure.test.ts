import { describe, expect, it } from 'vitest';
import { closureHistoryText, extractCloseRequest, isClosureReason, normalizeRating, summarizeClosures } from './closure';

describe('extractCloseRequest', () => {
  it('tira o marcador e lê o motivo em português', () => {
    expect(extractCloseRequest('Obrigada, até logo!\n\n[[ENCERRAR: agendamento]]')).toEqual({ text: 'Obrigada, até logo!', close: 'appointment' });
    expect(extractCloseRequest('Pronto! [[encerrar:Resolvido]]')).toEqual({ text: 'Pronto!', close: 'resolved' });
  });
  it('motivo desconhecido ou ausente vira "outro"', () => {
    expect(extractCloseRequest('Tchau [[ENCERRAR: xyz]]').close).toBe('other');
    expect(extractCloseRequest('Tchau [[ENCERRAR]]').close).toBe('other');
  });
  it('sem marcador não encerra', () => {
    expect(extractCloseRequest('Posso ajudar em algo mais?')).toEqual({ text: 'Posso ajudar em algo mais?', close: null });
  });
});

describe('closureHistoryText', () => {
  it('monta o registro com nota e comentário opcionais', () => {
    expect(closureHistoryText({ closedByName: 'Duda', reason: 'sale' })).toBe('Atendimento encerrado por Duda · Motivo: Venda');
    expect(closureHistoryText({ closedByName: 'Ana', reason: 'support', rating: 4, comment: ' cliente satisfeito ' }))
      .toBe('Atendimento encerrado por Ana · Motivo: Suporte · Nota 4/5 · "cliente satisfeito"');
  });
});

describe('validação', () => {
  it('motivos e notas', () => {
    expect(isClosureReason('resolved')).toBe(true);
    expect(isClosureReason('closed')).toBe(false);
    expect(normalizeRating('5')).toBe(5);
    expect(normalizeRating(0)).toBeNull();
    expect(normalizeRating(6)).toBeNull();
    expect(normalizeRating('')).toBeNull();
  });
});

describe('summarizeClosures', () => {
  it('conta por motivo, por quem encerrou e faz a média das notas', () => {
    const summary = summarizeClosures([
      { reason: 'sale', rating: 5, closed_by_type: 'user', closed_by_name: 'Ana' },
      { reason: 'resolved', rating: null, closed_by_type: 'ai', closed_by_name: 'Duda' },
      { reason: 'resolved', rating: 4, closed_by_type: 'ai', closed_by_name: 'Duda' },
    ]);
    expect(summary.total).toBe(3);
    expect(summary.byReason).toMatchObject({ sale: 1, resolved: 2, appointment: 0 });
    expect(summary.byPerson).toEqual([{ name: 'Duda', ai: true, count: 2 }, { name: 'Ana', ai: false, count: 1 }]);
    expect(summary.averageRating).toBe(4.5);
    expect(summary.rated).toBe(2);
  });
});
