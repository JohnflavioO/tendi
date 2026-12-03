import { describe, expect, it } from 'vitest';
import { contactDisplayName, findPhoneDuplicates, formatPhoneBR, isNamelessContact, phoneKey } from './contact-duplicates';

describe('phoneKey', () => {
  it('trata o celular com e sem o 9 extra como o mesmo número', () => {
    expect(phoneKey('+55 85 99999-0000')).toBe(phoneKey('558599990000'));
    expect(phoneKey('(85) 99999-0000')).toBe(phoneKey('+5585999990000'));
  });
  it('ignora números curtos demais', () => {
    expect(phoneKey('1234')).toBeNull();
    expect(phoneKey(null)).toBeNull();
  });
});

describe('findPhoneDuplicates', () => {
  it('agrupa a mesma pessoa cadastrada duas vezes, do mais antigo para o mais novo', () => {
    const groups = findPhoneDuplicates([
      { id: 'lead', full_name: '5585999990000', phone_e164: '+5585999990000', created_at: '2026-12-02' },
      { id: 'contato', full_name: 'Maria', phone_e164: '558599990000', created_at: '2026-11-01' },
      { id: 'outro', full_name: 'João', phone_e164: '+5585988887777', created_at: '2026-11-05' },
      { id: 'sem', full_name: 'Visitante do site', phone_e164: null },
    ]);
    expect(groups.map(group => group.map(item => item.id))).toEqual([['contato', 'lead']]);
  });
});

describe('nome de exibição', () => {
  it('reconhece lead sem nome', () => {
    expect(isNamelessContact('5585999990000')).toBe(true);
    expect(isNamelessContact('+55 (85) 99999-0000')).toBe(true);
    expect(isNamelessContact('Visitante do site')).toBe(true);
    expect(isNamelessContact('Maria 2')).toBe(false);
  });
  it('mostra o telefone formatado quando não há nome', () => {
    expect(formatPhoneBR('+5585999990000')).toBe('(85) 99999-0000');
    expect(contactDisplayName('5585999990000', '+5585999990000')).toBe('Lead (85) 99999-0000');
    expect(contactDisplayName('', null)).toBe('Lead sem nome');
    expect(contactDisplayName('Maria', '+5585999990000')).toBe('Maria');
  });
});
