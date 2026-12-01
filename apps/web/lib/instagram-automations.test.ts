import { describe, expect, it } from 'vitest';
import { keywordMatches, matchAutomation } from './instagram-automations';

describe('keywordMatches', () => {
  it.each([
    ['QUERO', 'QUERO'], ['quero', 'QUERO'], ['Quero saber mais', 'quero'],
    ['eu QUERO!!', 'quero'], ['vocês têm pra entregar?', 'entregar'], ['Promoção', 'promocao'],
  ])('"%s" bate com a palavra-chave "%s"', (comment, keyword) => {
    expect(keywordMatches(comment, keyword)).toBe(true);
  });

  it.each([
    ['desquerote', 'quero'], ['não quero nada', 'quero mais'], ['', 'quero'], ['quero', ''],
  ])('"%s" não bate com "%s"', (comment, keyword) => {
    expect(keywordMatches(comment, keyword)).toBe(false);
  });

  it('casa frase inteira como palavra-chave', () => {
    expect(keywordMatches('quero saber o preço', 'quero saber')).toBe(true);
    expect(keywordMatches('eu quero, mas vou saber depois', 'quero saber')).toBe(false);
  });
});

describe('matchAutomation', () => {
  const automations = [
    { id: 'a1', keyword: 'quero', reply_text: 'x', is_active: true, media_id: null, comment_reply_text: null },
    { id: 'a2', keyword: 'preço', reply_text: 'y', is_active: false, media_id: null, comment_reply_text: null },
  ];

  it('acha a primeira automação ativa cuja palavra bate (vale pra qualquer publicação)', () => {
    expect(matchAutomation(automations, 'QUERO sim!', 'media-1')?.id).toBe('a1');
    expect(matchAutomation(automations, 'QUERO sim!', null)?.id).toBe('a1');
  });

  it('ignora automações pausadas', () => {
    expect(matchAutomation(automations, 'qual o preço?', 'media-1')).toBeNull();
  });

  it('retorna null sem nenhuma automação batendo', () => {
    expect(matchAutomation(automations, 'oi, bom dia', 'media-1')).toBeNull();
  });

  it('automação presa a uma publicação só vale pra comentário feito nela', () => {
    const scoped = [{ id: 'a3', keyword: 'quero', reply_text: 'z', is_active: true, media_id: 'media-1', comment_reply_text: null }];
    expect(matchAutomation(scoped, 'quero isso', 'media-1')?.id).toBe('a3');
    expect(matchAutomation(scoped, 'quero isso', 'media-2')).toBeNull();
    expect(matchAutomation(scoped, 'quero isso', null)).toBeNull();
  });
});
