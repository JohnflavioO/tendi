import { describe, expect, it, vi } from 'vitest';
import { findPendingSurvey, recordCustomerRating, sendClosureSurvey, sendSurveyThanks } from './closure-survey-server';
import { CLOSURE_SURVEY_TEXT, CLOSURE_THANKS_TEXT } from './closure';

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
  const send = vi.fn(async () => ({ messageId: 'WA-9' }));
  const sendMeta = vi.fn(async () => ({ messageId: 'mid-9' }));
  return { db, send, sendMeta, deps: { send, sendMeta, now: () => NOW } };
}

describe('sendClosureSurvey', () => {
  it('pergunta a nota pelo WhatsApp uma vez só e não reabre a conversa', async () => {
    const { db, send, deps } = setup();
    expect(await sendClosureSurvey(db as any, 'cl1', deps)).toEqual({ ok: true });
    expect(await sendClosureSurvey(db as any, 'cl1', deps)).toEqual({ ok: false, reason: 'already_sent' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('/messages/send/text', { sessionId: 'sess-1', to: '5585999990000', text: CLOSURE_SURVEY_TEXT });
    expect(db.t.conversation_closures[0]!.survey_sent_at).toBe(NOW.toISOString());
    expect(db.t.messages).toEqual([expect.objectContaining({ direction: 'outbound', delivery_status: 'sent', body: CLOSURE_SURVEY_TEXT, payload: expect.objectContaining({ kind: 'closure_survey', closure_id: 'cl1' }) })]);
    expect(db.t.conversations[0]!.status).toBe('closed');
  });

  it('Instagram vai pela Meta com o id do cliente', async () => {
    const { db, sendMeta, deps } = setup('instagram');
    expect(await sendClosureSurvey(db as any, 'cl1', deps)).toEqual({ ok: true });
    expect(sendMeta).toHaveBeenCalledWith({ channel: 'instagram', connectionId: 'cc-ig', accountId: 'ig-acc', recipientId: 'IGSID-9', text: CLOSURE_SURVEY_TEXT });
  });

  it('chat do site fica sem pesquisa e a reserva é desfeita', async () => {
    const { db, send, deps } = setup('webchat');
    expect(await sendClosureSurvey(db as any, 'cl1', deps)).toEqual({ ok: false, reason: 'channel_without_survey' });
    expect(send).not.toHaveBeenCalled();
    expect(db.t.conversation_closures[0]!.survey_sent_at).toBeNull();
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
    expect(await recordCustomerRating(db as any, { organizationId: 'org1', closureId: 'cl1', conversationId: 'c1', rating: 4, now: NOW })).toBe(true);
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
