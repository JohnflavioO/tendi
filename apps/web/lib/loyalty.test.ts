import { describe, expect, it } from 'vitest';
import { normalizeLoyaltySettings } from './loyalty';

describe('normalizeLoyaltySettings', () => {
  it('cai no padrão (desligado, 10 pontos) para valor vazio ou inválido', () => {
    expect(normalizeLoyaltySettings(null)).toEqual({ enabled: false, pointsPerVisit: 10, servicePoints: {} });
    expect(normalizeLoyaltySettings({ loyalty: { enabled: true, pointsPerVisit: 7 } }))
      .toEqual({ enabled: true, pointsPerVisit: 10, servicePoints: {} });
  });

  it('aceita um valor válido da lista', () => {
    expect(normalizeLoyaltySettings({ loyalty: { enabled: true, pointsPerVisit: 50 } }))
      .toEqual({ enabled: true, pointsPerVisit: 50, servicePoints: {} });
  });
  it('preserva zero e rejeita valores de serviço inválidos', () => {
    const first = '10000000-0000-4000-8000-000000000001';
    const second = '10000000-0000-4000-8000-000000000002';
    const third = '10000000-0000-4000-8000-000000000003';
    const settings = normalizeLoyaltySettings({ loyalty: {
      enabled: true, pointsPerVisit: 5, servicePoints: { [first]: 0, [second]: 25, [third]: 1001, invalid: 50 },
    } });
    expect(settings.servicePoints).toEqual({ [first]: 0, [second]: 25 });
  });
});
