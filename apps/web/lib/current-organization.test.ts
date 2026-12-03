import { describe, expect, it } from 'vitest';
import { pickOrganization, rememberOrganization, rememberedOrganizationId } from './current-organization';

const visible = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

function memoryStore() {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
}

describe('pickOrganization', () => {
  it('a empresa pedida no endereço vem primeiro', () => {
    expect(pickOrganization(visible, new Set(['b', 'c']), 'c', 'b')?.id).toBe('c');
  });

  it('sem endereço, volta para a última empresa aberta (ex.: "Voltar ao Inbox")', () => {
    expect(pickOrganization(visible, new Set(['b', 'c']), null, 'c')?.id).toBe('c');
  });

  it('ignora a última empresa se a pessoa não trabalha mais nela', () => {
    expect(pickOrganization(visible, new Set(['b']), null, 'c')?.id).toBe('b');
  });

  it('sem nada lembrado, a primeira em que a pessoa trabalha (não a primeira do cadastro)', () => {
    expect(pickOrganization(visible, new Set(['b', 'c']), null, null)?.id).toBe('b');
  });
});

describe('última empresa aberta', () => {
  it('é guardada por pessoa', () => {
    const store = memoryStore();
    rememberOrganization('user-1', 'c', store);
    expect(rememberedOrganizationId('user-1', store)).toBe('c');
    expect(rememberedOrganizationId('user-2', store)).toBeNull();
  });
});
