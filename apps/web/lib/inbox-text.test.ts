import { describe, expect, it } from 'vitest';
import { textBlocks, withoutOptionLines } from './inbox-text';

describe('leitura das mensagens no Inbox', () => {
  it('com botões, o texto mostra só a pergunta (as opções ficam nos botões)', () => {
    expect(withoutOptionLines('Qual plano faz mais sentido?\n\nStart\nPro', ['Start', 'Pro'])).toBe('Qual plano faz mais sentido?');
    expect(withoutOptionLines('Qual horário?\n\n1. Manhã\n2. Tarde', ['Manhã', 'Tarde'])).toBe('Qual horário?');
    expect(withoutOptionLines('Texto sem opções', ['Sim', 'Não'])).toBe('Texto sem opções');
  });

  it('mensagem longa vira blocos menores; curta fica como está', () => {
    expect(textBlocks('Oi! Tudo bem?')).toEqual(['Oi! Tudo bem?']);
    expect(textBlocks('Primeiro parágrafo.\n\nSegundo parágrafo.')).toEqual(['Primeiro parágrafo.', 'Segundo parágrafo.']);
    const long = 'O Start atende até 4 pessoas. O Pro atende até 10. Os dois têm Agente de IA e CRM. O teste grátis dura 7 dias, sem cartão. Quer que eu mande o link para você começar agora mesmo hoje? Se preferir, também posso chamar alguém da equipe para conversar com você sobre o melhor plano.';
    const blocks = textBlocks(long);
    expect(blocks.length).toBeGreaterThan(1);
    expect(blocks.join(' ')).toBe(long);
  });
});
