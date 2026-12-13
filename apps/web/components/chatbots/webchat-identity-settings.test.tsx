import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({}) }));
const { SignedIdentitySection, parseOrigins } = await import('./webchat-identity-settings');

const props = { widgetId: 'w1', organizationId: 'o1', canManage: true, initial: {} };

describe('seção Identidade assinada', () => {
  it('conta sem liberação não vê a seção', () => {
    expect(renderToStaticMarkup(<SignedIdentitySection {...props} enabled={false} />)).toBe('');
  });

  it('conta liberada vê a seção com exemplo de origens exatas', () => {
    const html = renderToStaticMarkup(<SignedIdentitySection {...props} enabled />);
    expect(html).toContain('Identidade assinada');
    expect(html).toContain('Gerar segredo');
    expect(html).toContain('https://www.exemplo.com.br');
    expect(html).not.toContain('*.');
  });
});

describe('parseOrigins', () => {
  it('aceita só endereços exatos', () => {
    expect(parseOrigins('https://shopconect.com.br\nhttps://www.shopconect.com.br/')).toEqual({ ok: true, origins: ['https://shopconect.com.br', 'https://www.shopconect.com.br'] });
    expect(parseOrigins('https://preview-abc.vercel.app')).toMatchObject({ ok: true });
  });
  it('recusa curinga, http e caminho', () => {
    expect(parseOrigins('https://*.shopconect.com.br')).toMatchObject({ ok: false, error: expect.stringMatching(/Curinga/) });
    expect(parseOrigins('http://shopconect.com.br')).toMatchObject({ ok: false });
    expect(parseOrigins('https://shopconect.com.br/painel')).toMatchObject({ ok: false });
  });
});
