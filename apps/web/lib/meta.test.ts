import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  instagramDialogUrl, metaAccessTokenParams, metaChannelFromObject,
  metaGraphUrl, metaLongLivedTokenParams, messengerDialogUrl, parseMetaCommentEvents, parseMetaWebhookBody, verifyMetaSignature,
} from './meta';

describe('assinatura do webhook', () => {
  const secret = 'app-secret';
  const body = '{"object":"page","entry":[]}';
  const sign = (text: string, key = secret) => `sha256=${createHmac('sha256', key).update(text, 'utf8').digest('hex')}`;

  it('aceita a assinatura correta', () => {
    expect(verifyMetaSignature(body, sign(body), secret)).toBe(true);
  });
  it('recusa assinatura de outro corpo, outro segredo, cabeçalho ausente ou mal formado', () => {
    expect(verifyMetaSignature(body, sign('outro corpo'), secret)).toBe(false);
    expect(verifyMetaSignature(body, sign(body, 'outro-segredo'), secret)).toBe(false);
    expect(verifyMetaSignature(body, null, secret)).toBe(false);
    expect(verifyMetaSignature(body, 'sha1=abc', secret)).toBe(false);
    expect(verifyMetaSignature(body, 'sha256=xyz', secret)).toBe(false);
  });
});

describe('canal pelo objeto do webhook', () => {
  it.each([['page', 'messenger'], ['instagram', 'instagram']])('%s -> %s', (object, expected) => {
    expect(metaChannelFromObject(object)).toBe(expected);
  });
  it.each(['user', '', null, undefined])('não reconhece %s', object => {
    expect(metaChannelFromObject(object)).toBeNull();
  });
});

describe('URL da Graph API', () => {
  it('monta o endereço com a versão e os parâmetros', () => {
    expect(metaGraphUrl('/me/accounts', { access_token: 'abc' })).toBe('https://graph.facebook.com/v21.0/me/accounts?access_token=abc');
    expect(metaGraphUrl('me', {})).toBe('https://graph.facebook.com/v21.0/me');
  });
});

describe('diálogo de login do Messenger (Facebook)', () => {
  it('monta a URL de autorização com o estado e os escopos de página', () => {
    const url = new URL(messengerDialogUrl({ appId: '123', redirectUri: 'https://app.tendi.com.br/api/meta/oauth/callback', state: 'abc' }));
    expect(url.origin + url.pathname).toBe('https://www.facebook.com/v21.0/dialog/oauth');
    expect(url.searchParams.get('client_id')).toBe('123');
    expect(url.searchParams.get('redirect_uri')).toBe('https://app.tendi.com.br/api/meta/oauth/callback');
    expect(url.searchParams.get('state')).toBe('abc');
    expect(url.searchParams.get('scope')).toBe('pages_show_list,pages_messaging,pages_manage_metadata');
  });
});

describe('diálogo de login do Instagram (Unified login)', () => {
  it('monta a URL de autorização na mesma tela do Facebook, pedindo as permissões de Página e de Instagram', () => {
    const url = new URL(instagramDialogUrl({ appId: '123', redirectUri: 'https://app.tendi.com.br/api/meta/instagram/oauth/callback', state: 'xyz' }));
    expect(url.origin + url.pathname).toBe('https://www.facebook.com/v21.0/dialog/oauth');
    expect(url.searchParams.get('client_id')).toBe('123');
    expect(url.searchParams.get('state')).toBe('xyz');
    expect(url.searchParams.get('config_id')).toBeNull();
    expect(url.searchParams.get('scope')!.split(',')).toEqual(expect.arrayContaining(['pages_show_list', 'pages_manage_metadata', 'instagram_basic', 'instagram_manage_messages']));
  });
});

describe('parâmetros de troca de token do Facebook', () => {
  it('monta os parâmetros do código pelo token', () => {
    expect(metaAccessTokenParams({ appId: '1', appSecret: 's', redirectUri: 'https://x/cb', code: 'c' }))
      .toEqual({ client_id: '1', client_secret: 's', redirect_uri: 'https://x/cb', code: 'c' });
  });
  it('monta os parâmetros da troca para token de longa duração', () => {
    expect(metaLongLivedTokenParams({ appId: '1', appSecret: 's', shortLivedToken: 't' }))
      .toEqual({ grant_type: 'fb_exchange_token', client_id: '1', client_secret: 's', fb_exchange_token: 't' });
  });
});

describe('leitura do corpo do webhook', () => {
  const mk = (overrides: Record<string, unknown> = {}) => ({
    object: 'page',
    entry: [{ id: 'page-1', messaging: [{ sender: { id: 'user-1' }, recipient: { id: 'page-1' }, timestamp: 1700000000000, message: { mid: 'm1', text: 'Oi, tudo bem?' }, ...overrides }] }],
  });

  it('lê uma mensagem de texto', () => {
    expect(parseMetaWebhookBody(mk())).toEqual([{ pageId: 'page-1', senderId: 'user-1', mid: 'm1', text: 'Oi, tudo bem?', kind: 'text', timestamp: '2023-11-14T22:13:20.000Z' }]);
  });

  it('mensagem apagada pelo cliente vira um evento "deleted" com o mesmo mid', () => {
    const body = { object: 'instagram', entry: [{ id: 'ig-1', messaging: [{ sender: { id: 'u1' }, recipient: { id: 'ig-1' }, timestamp: 1700000000000, message: { mid: 'm9', is_deleted: true } }] }] };
    expect(parseMetaWebhookBody(body)).toEqual([expect.objectContaining({ pageId: 'ig-1', senderId: 'u1', mid: 'm9', kind: 'deleted', text: null })]);
  });

  it('lê o formato "changes" do Instagram (o mesmo do Teste do painel da Meta)', () => {
    const body = { object: 'instagram', entry: [{ id: '0', time: 1700000000, changes: [{ field: 'messages', value: {
      sender: { id: '12334' }, recipient: { id: '23245' }, timestamp: '1527459824', message: { mid: 'random_mid', text: 'random_text' },
    } }] }] };
    expect(parseMetaWebhookBody(body)).toEqual([expect.objectContaining({ pageId: '23245', senderId: '12334', mid: 'random_mid', text: 'random_text', kind: 'text' })]);
  });

  it('ignora o eco da própria página', () => {
    expect(parseMetaWebhookBody(mk({ message: { mid: 'm1', text: 'oi', is_echo: true } }))).toEqual([]);
  });

  it('descreve um anexo sem texto', () => {
    const result = parseMetaWebhookBody(mk({ message: { mid: 'm2', attachments: [{ type: 'image', payload: { url: 'https://x' } }] } }));
    expect(result).toEqual([{ pageId: 'page-1', senderId: 'user-1', mid: 'm2', text: '[Imagem]', kind: 'image', timestamp: '2023-11-14T22:13:20.000Z' }]);
  });

  it('ignora eventos sem remetente, sem id da mensagem ou sem corpo de mensagem (entrega/leitura)', () => {
    expect(parseMetaWebhookBody(mk({ message: undefined, delivery: { mids: ['m1'] } }))).toEqual([]);
    expect(parseMetaWebhookBody({ object: 'page', entry: [{ id: '', messaging: [{ sender: { id: 'u1' }, message: { mid: 'm1', text: 'oi' } }] }] })).toEqual([]);
  });

  it('ignora corpo que não é um objeto com entry', () => {
    expect(parseMetaWebhookBody(null)).toEqual([]);
    expect(parseMetaWebhookBody({})).toEqual([]);
    expect(parseMetaWebhookBody('string')).toEqual([]);
  });

  it('lê várias mensagens de várias páginas', () => {
    const body = { object: 'page', entry: [mk().entry[0], { id: 'page-2', messaging: [{ sender: { id: 'user-2' }, timestamp: 1700000001000, message: { mid: 'm3', text: 'Olá' } }] }] };
    expect(parseMetaWebhookBody(body)).toHaveLength(2);
  });
});

describe('leitura de comentários (automação "comente X e receba no direct")', () => {
  const mkComment = (value: Record<string, unknown> = {}) => ({
    object: 'instagram',
    entry: [{ id: 'ig-1', changes: [{ field: 'comments', value: {
      id: 'comment-1', text: 'QUERO', from: { id: 'visitor-1', username: 'fulano' }, media: { id: 'media-1' }, ...value,
    } }] }],
  });

  it('lê um comentário', () => {
    expect(parseMetaCommentEvents(mkComment())).toEqual([
      { pageId: 'ig-1', commentId: 'comment-1', commenterId: 'visitor-1', commenterUsername: 'fulano', text: 'QUERO', mediaId: 'media-1' },
    ]);
  });

  it('commenterUsername fica null quando a Meta não manda o username', () => {
    expect(parseMetaCommentEvents(mkComment({ from: { id: 'visitor-1' } }))[0]).toMatchObject({ commenterUsername: null });
  });

  it('ignora o comentário feito pela própria conta (resposta da equipe ou eco da automação)', () => {
    expect(parseMetaCommentEvents(mkComment({ from: { id: 'ig-1' } }))).toEqual([]);
  });

  it('ignora mudanças que não são de comentário, sem texto, ou sem os ids necessários', () => {
    expect(parseMetaCommentEvents({ object: 'instagram', entry: [{ id: 'ig-1', changes: [{ field: 'messages', value: {} }] }] })).toEqual([]);
    expect(parseMetaCommentEvents(mkComment({ text: '' }))).toEqual([]);
    expect(parseMetaCommentEvents(mkComment({ id: undefined }))).toEqual([]);
    expect(parseMetaCommentEvents(mkComment({ from: {} }))).toEqual([]);
  });

  it('ignora corpo sem entry', () => {
    expect(parseMetaCommentEvents(null)).toEqual([]);
    expect(parseMetaCommentEvents({})).toEqual([]);
  });

  it('mediaId fica null quando o comentário não traz a publicação', () => {
    expect(parseMetaCommentEvents(mkComment({ media: undefined }))[0]).toMatchObject({ mediaId: null });
  });
});
