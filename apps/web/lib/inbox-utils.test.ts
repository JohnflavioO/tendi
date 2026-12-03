import { describe, expect, it } from 'vitest';
import { MAX_TAGS, addTag, mediaKind, mergeMessages, previewText, refreshMessages, safeMediaUrl, statusLabel } from './inbox-utils';

describe('refreshMessages', () => {
  const m = (id: string, conversation_id: string, created_at: string) => ({ id, conversation_id, created_at });
  it('mantém o histórico já carregado da conversa aberta durante a recarga', () => {
    const current = [m('b1', 'B', '1'), m('b2', 'B', '2'), m('b3', 'B', '3')];
    const latest = [m('a9', 'A', '9'), m('b3', 'B', '3')];
    const threadA = [m('a8', 'A', '8'), m('a9', 'A', '9')];
    expect(refreshMessages(current, ['A', 'B'], latest, threadA).map(x => x.id)).toEqual(['b1', 'b2', 'b3', 'a8', 'a9']);
  });
  it('descarta mensagens de conversas que saíram da lista', () => {
    expect(refreshMessages([m('x', 'X', '1')], ['A'], [m('a', 'A', '2')]).map(x => x.id)).toEqual(['a']);
  });
});

describe('mergeMessages', () => {
  it('junta sem duplicar, a lista mais nova prevalece, e ordena por data', () => {
    const a = [{ id: '1', created_at: '2026-11-10T10:00:00Z', body: 'velha' }, { id: '2', created_at: '2026-11-10T10:05:00Z', body: 'b' }];
    const b = [{ id: '1', created_at: '2026-11-10T10:00:00Z', body: 'atualizada' }, { id: '0', created_at: '2026-11-10T09:00:00Z', body: 'a' }];
    const merged = mergeMessages(a, b);
    expect(merged.map(m => m.id)).toEqual(['0', '1', '2']);
    expect(merged[1].body).toBe('atualizada');
  });
  it('desempata datas iguais pelo id (ordem estável)', () => {
    const merged = mergeMessages([{ id: 'b', created_at: 'T' }, { id: 'a', created_at: 'T' }]);
    expect(merged.map(m => m.id)).toEqual(['a', 'b']);
  });
});

describe('safeMediaUrl', () => {
  it('aceita só http e https', () => {
    expect(safeMediaUrl('https://cdn.exemplo.com/a.jpg?x=1')).toBe('https://cdn.exemplo.com/a.jpg?x=1');
    expect(safeMediaUrl('http://exemplo.com/a.mp3')).toBe('http://exemplo.com/a.mp3');
    expect(safeMediaUrl('javascript:alert(1)')).toBeNull();
    expect(safeMediaUrl('data:text/html;base64,AAAA')).toBeNull();
    expect(safeMediaUrl('//exemplo.com/x')).toBeNull();
    expect(safeMediaUrl('')).toBeNull();
    expect(safeMediaUrl(null)).toBeNull();
    expect(safeMediaUrl(42)).toBeNull();
  });
});

describe('previewText / mediaKind', () => {
  it('usa o texto, ou um rótulo para mídia sem legenda, ou o canal', () => {
    expect(previewText({ body: 'Olá', message_type: 'text' }, 'whatsapp')).toBe('Olá');
    expect(previewText({ body: null, message_type: 'image' }, 'whatsapp')).toBe('📷 Imagem');
    expect(previewText({ body: '  ', message_type: 'audio' }, 'whatsapp')).toBe('🎧 Áudio');
    expect(previewText({ body: null, message_type: 'text' }, 'whatsapp')).toBe('whatsapp');
    expect(previewText(undefined, 'whatsapp')).toBe('whatsapp');
    expect(mediaKind('document')).toBe('document');
    expect(mediaKind('text')).toBeNull();
  });
});

describe('addTag', () => {
  it('adiciona, limpa espaços e vírgulas, e ignora vazio', () => {
    expect(addTag([], '  cliente   vip ').tags).toEqual(['cliente vip']);
    expect(addTag(['a'], 'b, c').tags).toEqual(['a', 'b c']);
    expect(addTag(['a'], '   ').tags).toEqual(['a']);
  });
  it('recusa duplicada (sem diferenciar maiúsculas), etiqueta longa e excesso', () => {
    expect(addTag(['VIP'], 'vip').error).toMatch(/já existe/);
    expect(addTag([], 'x'.repeat(31)).error).toMatch(/até 30/);
    const full = Array.from({ length: MAX_TAGS }, (_, i) => `t${i}`);
    expect(addTag(full, 'nova').error).toMatch(/Limite/);
  });
});

describe('statusLabel', () => {
  it('traduz o status da conversa', () => {
    expect(statusLabel('open')).toBe('Atendimento em andamento');
    expect(statusLabel('closed')).toBe('Encerrada');
    expect(statusLabel('qualquer')).toBe('qualquer');
  });
});
