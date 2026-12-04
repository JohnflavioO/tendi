import { describe, expect, it, vi } from 'vitest';
import { parseSurveyRating } from './closure';
import { findPendingSurvey, recordCustomerRating, sendClosureSurvey, sendSurveyThanks } from './closure-survey-server';
import {
  CLOSURE_NOTICE_TEXT, CLOSURE_SURVEY_BUTTON, CLOSURE_SURVEY_FALLBACK_TEXT, CLOSURE_SURVEY_OPTIONS, CLOSURE_SURVEY_TEXT,
  CLOSURE_SURVEY_WEBCHAT_BODY, CLOSURE_THANKS_TEXT,
} from './closure';

// Banco em memória com só o que a pesquisa de satisfação usa do Supabase.
type Row = Record<string, any>;
class FakeDb {
  t: Record<string, Row[]> = { conversations: [], messages: [], channel_connections: [], conversation_closures: [] };
  n = 0;
  from(table: string) { return new Query(this, table); }
}
class Query {
  mode = 'select'; preds: Array<(r: Row) => boolean> = []; payload: any; orders: Array<[string, boolean]> = []; max = Infinity;
  constructor(private db: FakeDb, private table: string) {}
  select(_c?: string) { return this; }
  insert(row: Row) { this.mode = 'insert'; this.payload = row; return this; }
  update(patch: Row) { this.mode = 'update'; this.payload = patch; return this; }
  eq(c: string, v: any) { this.preds.push(r => r[c] === v); return this; }
  is(c: string, v: any) { this.preds.push(r => (v === null ? r[c] == null : r[c] === v)); return this; }
  in(c: string, v: any[]) { this.preds.push(r => v.includes(r[c])); return this; }
  gte(c: string, v: any) { this.preds.push(r => r[c] != null && r[c] >= v); return this; }
  order(c: string, o?: { ascending?: boolean }) { this.orders.push([c, o?.ascending !== false]); return this; }
  limit(n: number) { this.max = n; return this; }
  private run(): any {
    const rows = this.db.t[this.table]!;
    const matched = rows.filter(r => this.preds.every(p => p(r)));
    if (this.mode === 'insert') { const row = { id: `${this.table}-${++this.db.n}`, ...this.payload }; rows.push(row); return { data: [row], error: null }; }
    if (this.mode === 'update') { matched.forEach(r => Object.assign(r, this.payload)); return { data: matched, error: null }; }
    let out = matched;
    for (const [col, asc] of [...this.orders].reverse()) out = [...out].sort((a, b) => (a[col] === b[col] ? 0 : a[col] > b[col] ? 1 : -1) * (asc ? 1 : -1));
    return { data: out.slice(0, this.max), error: null };
  }
  maybeSingle() { const r = this.run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error }); }
  single() { return this.maybeSingle(); }
  then(resolve: any, reject: any) { return Promise.resolve(this.run()).then(resolve, reject); }
}

const NOW = new Date('2026-12-01T15:00:00Z');

function setup(channel: 'whatsapp' | 'instagram' | 'webchat' = 'whatsapp') {
  const db = new FakeDb();
  db.t.channel_connections.push(
    { id: 'cc-wa', organization_id: 'org1', channel: 'whatsapp', provider_account_id: 'sess-1', status: 'connected', created_at: '2026-01-01' },
    { id: 'cc-ig', organization_id: 'org1', channel: 'instagram', provider_account_id: 'ig-acc', status: 'connected', created_at: '2026-01-01' },
  );
  db.t.conversations.push({ id: 'c1', organization_id: 'org1', contact_id: 'k1', channel, status: 'closed', closed_at: '2026-12-01T14:00:00Z',
    contacts: { phone_e164: '+5585999990000', external_id: 'instagram:IGSID-9' } });
  db.t.conversation_closures.push({ id: 'cl1', organization_id: 'org1', conversation_id: 'c1', survey_sent_at: null, customer_rating: null });
  const send = vi.fn(async (_path: string, _body?: unknown) => ({ messageId: 'WA-9' }));
  const sendMeta = vi.fn(async () => ({ messageId: 'mid-9' }));
  return { db, send, sendMeta, deps: { send, sendMeta, now: () => NOW } };
}

const LIST_BODY = {
  sessionId: 'sess-1', to: '5585999990000', description: CLOSURE_SURVEY_TEXT, buttonText: CLOSURE_SURVEY_BUTTON,
  sections: [{ title: 'Nota do atendimento', rows: CLOSURE_SURVEY_OPTIONS.map(option => ({ rowId: option.id, title: option.title })) }],
};

describe('sendClosureSurvey', () => {
  it('WhatsApp: primeiro o aviso de encerramento, depois, separado, o pedido de nota com a lista de 1 a 5', async () => {
    const { db, send, deps } = setup();
    expect(await sendClosureSurvey(db as any, 'cl1', deps)).toEqual({ ok: true });
    expect(await sendClosureSurvey(db as any, 'cl1', deps)).toEqual({ ok: false, reason: 'already_sent' });
    expect(send.mock.calls).toEqual([
      ['/messages/send/text', { sessionId: 'sess-1', to: '5585999990000', text: CLOSURE_NOTICE_TEXT }],
      ['/interactive/send/list', LIST_BODY],
    ]);
    expect(CLOSURE_SURVEY_TEXT).not.toMatch(/só com o número/i);
    expect(db.t.conversation_closures[0]!.survey_sent_at).toBe(NOW.toISOString());
    expect(db.t.messages).toEqual([
      expect.objectContaining({ direction: 'outbound', message_type: 'text', delivery_status: 'sent', body: CLOSURE_NOTICE_TEXT, payload: expect.objectContaining({ kind: 'closure_notice' }) }),
      expect.objectContaining({ direction: 'outbound', message_type: 'interactive', delivery_status: 'sent', body: CLOSURE_SURVEY_TEXT, payload: expect.objectContaining({ kind: 'closure_survey', closure_id: 'cl1', interactive: expect.objectContaining({ type: 'list' }) }) }),
    ]);
    expect(db.t.messages[1]!.payload.interactive.buttons.map((b: any) => b.title)).toEqual(['1 - Péssimo', '2 - Ruim', '3 - Regular', '4 - Bom', '5 - Ótimo']);
    expect(db.t.conversations[0]!.status).toBe('closed');
  });

  it('WhatsApp sem lista (número oficial): o pedido vai como texto com as opções', async () => {
    const { db, send, deps } = setup();
    send.mockImplementation(async (path: string) => { if (path === '/interactive/send/list') throw new Error('D-API 404'); return { messageId: 'x' }; });
    expect(await sendClosureSurvey(db as any, 'cl1', deps)).toEqual({ ok: true });
    expect(send).toHaveBeenLastCalledWith('/messages/send/text', { sessionId: 'sess-1', to: '5585999990000', text: CLOSURE_SURVEY_FALLBACK_TEXT });
    expect(db.t.messages[1]).toMatchObject({ message_type: 'text', body: CLOSURE_SURVEY_FALLBACK_TEXT, delivery_status: 'sent', payload: expect.objectContaining({ buttons_fallback: true }) });
  });

  it('Instagram: aviso e pedido pela Meta, o pedido com respostas rápidas', async () => {
    const { db, sendMeta, deps } = setup('instagram');
    expect(await sendClosureSurvey(db as any, 'cl1', deps)).toEqual({ ok: true });
    const base = { channel: 'instagram', connectionId: 'cc-ig', accountId: 'ig-acc', recipientId: 'IGSID-9' };
    expect(sendMeta.mock.calls).toEqual([
      [{ ...base, text: CLOSURE_NOTICE_TEXT }],
      [{ ...base, text: CLOSURE_SURVEY_TEXT, quickReplies: CLOSURE_SURVEY_OPTIONS.map(option => option.title) }],
    ]);
  });

  it('conversa reaberta (nova saudação): não manda nada', async () => {
    const { db, send, deps } = setup();
    db.t.conversations[0]!.status = 'open';
    expect(await sendClosureSurvey(db as any, 'cl1', deps)).toEqual({ ok: false, reason: 'conversation_not_closed' });
    expect(send).not.toHaveBeenCalled();
    expect(db.t.conversation_closures[0]!.survey_sent_at).toBeNull();
  });

  it('quem já avaliou nos últimos 30 dias recebe só o aviso, sem novo pedido de nota', async () => {
    const { db, send, deps } = setup();
    db.t.conversations.push({ id: 'c0', organization_id: 'org1', contact_id: 'k1', channel: 'whatsapp', status: 'closed', closed_at: '2026-11-20T10:00:00Z' });
    db.t.conversation_closures.push({ id: 'cl0', organization_id: 'org1', conversation_id: 'c0', survey_sent_at: '2026-11-20T10:00:00Z', customer_rating: 5, customer_rated_at: '2026-11-20T10:05:00Z' });
    expect(await sendClosureSurvey(db as any, 'cl1', deps)).toEqual({ ok: false, reason: 'already_rated' });
    expect(send.mock.calls).toEqual([['/messages/send/text', { sessionId: 'sess-1', to: '5585999990000', text: CLOSURE_NOTICE_TEXT }]]);
    expect(db.t.conversation_closures.find(row => row.id === 'cl1')!.survey_sent_at).toBeNull();
    // Avaliação antiga (mais de 30 dias) não impede o pedido.
    db.t.conversation_closures[1]!.customer_rated_at = '2026-10-01T10:00:00Z';
    db.t.conversation_closures.push({ id: 'cl2', organization_id: 'org1', conversation_id: 'c1', survey_sent_at: null, customer_rating: null });
    expect(await sendClosureSurvey(db as any, 'cl2', deps)).toEqual({ ok: true });
  });

  it('chat do site: aviso e pedido de nota ficam só na própria conversa, sem provedor externo', async () => {
    const { db, send, sendMeta, deps } = setup('webchat');
    expect(await sendClosureSurvey(db as any, 'cl1', deps)).toEqual({ ok: true });
    expect(send).not.toHaveBeenCalled();
    expect(sendMeta).not.toHaveBeenCalled();
    expect(db.t.conversation_closures[0]!.survey_sent_at).toBe(NOW.toISOString());
    expect(db.t.messages).toEqual([
      expect.objectContaining({ direction: 'outbound', message_type: 'text', delivery_status: 'sent', provider: 'webchat', body: CLOSURE_NOTICE_TEXT, payload: expect.objectContaining({ kind: 'closure_notice' }) }),
      expect.objectContaining({ direction: 'outbound', message_type: 'text', delivery_status: 'sent', provider: 'webchat', body: CLOSURE_SURVEY_WEBCHAT_BODY, payload: expect.objectContaining({ kind: 'closure_survey', closure_id: 'cl1' }) }),
    ]);
    // Sem o objeto "interactive": o widget usa a lista numerada no corpo pra desenhar os botões.
    expect(db.t.messages[1]!.payload.interactive).toBeUndefined();
    expect(CLOSURE_SURVEY_WEBCHAT_BODY).toContain('1. 1 - Péssimo');
    expect(CLOSURE_SURVEY_WEBCHAT_BODY).toContain('5. 5 - Ótimo');
  });

  it('envio que falha libera a pesquisa e marca a mensagem como falha', async () => {
    const { db, send, deps } = setup();
    send.mockRejectedValueOnce(new Error('D-API 500'));
    expect(await sendClosureSurvey(db as any, 'cl1', deps)).toEqual({ ok: false, reason: 'D-API 500' });
    expect(db.t.conversation_closures[0]!.survey_sent_at).toBeNull();
    expect(db.t.messages[0]).toMatchObject({ delivery_status: 'failed' });
  });
});

describe('nota recebida', () => {
  it('acha a pesquisa pendente, grava a primeira nota, registra no histórico e agradece', async () => {
    const { db, send, deps } = setup();
    await sendClosureSurvey(db as any, 'cl1', deps);
    const pending = await findPendingSurvey(db as any, { organizationId: 'org1', contactId: 'k1', channel: 'whatsapp', now: NOW });
    expect(pending).toEqual({ closureId: 'cl1', conversationId: 'c1' });
    expect(await recordCustomerRating(db as any, { organizationId: 'org1', closureId: 'cl1', conversationId: 'c1', rating: parseSurveyRating('4 - Bom')!, now: NOW })).toBe(true);
    expect(await recordCustomerRating(db as any, { organizationId: 'org1', closureId: 'cl1', conversationId: 'c1', rating: 1, now: NOW })).toBe(false);
    expect(db.t.conversation_closures[0]).toMatchObject({ customer_rating: 4, customer_rated_at: NOW.toISOString() });
    expect(db.t.messages.find(m => m.payload?.kind === 'closure_rating')).toMatchObject({ direction: 'internal', body: 'Cliente avaliou o atendimento: 4/5' });
    await sendSurveyThanks(db as any, pending!, deps);
    expect(send).toHaveBeenLastCalledWith('/messages/send/text', { sessionId: 'sess-1', to: '5585999990000', text: CLOSURE_THANKS_TEXT });
    expect(await findPendingSurvey(db as any, { organizationId: 'org1', contactId: 'k1', channel: 'whatsapp', now: NOW })).toBeNull();
  });

  it('sem pesquisa enviada, ou depois de 24 h, um número não vira nota', async () => {
    const { db, deps } = setup();
    expect(await findPendingSurvey(db as any, { organizationId: 'org1', contactId: 'k1', channel: 'whatsapp', now: NOW })).toBeNull();
    await sendClosureSurvey(db as any, 'cl1', deps);
    const later = new Date(NOW.getTime() + 25 * 60 * 60 * 1000);
    expect(await findPendingSurvey(db as any, { organizationId: 'org1', contactId: 'k1', channel: 'whatsapp', now: later })).toBeNull();
  });
});
