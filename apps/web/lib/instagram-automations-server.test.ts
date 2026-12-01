import { describe, expect, it, vi } from 'vitest';
import { runCommentAutomation } from './instagram-automations-server';

type Row = Record<string, any>;
class FakeDb {
  t: Record<string, Row[]> = {
    channel_connections: [], instagram_comment_automations: [], instagram_automation_replies: [],
    contacts: [], conversations: [], messages: [], ai_agents: [], organizations: [], subscription_plans: [],
  };
  n = 0;
  secret = 'page-token-123';
  from(table: string) { return new Query(this, table); }
  rpc(name: string, _params: Record<string, unknown>) {
    if (name === 'get_channel_secret') return Promise.resolve({ data: this.secret, error: null });
    return Promise.resolve({ data: null, error: null });
  }
}
class Query {
  mode: 'select' | 'insert' | 'update' = 'select';
  preds: Array<(row: Row) => boolean> = [];
  payload: any;
  sort: string | null = null;
  max = Infinity;
  constructor(private db: FakeDb, private table: string) {}
  select() { return this; }
  insert(row: Row) { this.mode = 'insert'; this.payload = row; return this; }
  update(patch: Row) { this.mode = 'update'; this.payload = patch; return this; }
  eq(column: string, value: any) { this.preds.push(row => row[column] === value); return this; }
  neq(column: string, value: any) { this.preds.push(row => row[column] !== value); return this; }
  order(column: string) { this.sort = column; return this; }
  limit(count: number) { this.max = count; return this; }
  private run(): { data: any; error: any } {
    const rows = this.db.t[this.table] ?? (this.db.t[this.table] = []);
    if (this.mode === 'insert') {
      if (this.table === 'instagram_automation_replies' && rows.some(row => row.comment_id === this.payload.comment_id)) {
        return { data: null, error: { code: '23505', message: 'duplicate' } };
      }
      const row = { id: `${this.table}-${++this.db.n}`, ...this.payload };
      rows.push(row);
      return { data: [row], error: null };
    }
    let matched = rows.filter(row => this.preds.every(pred => pred(row)));
    if (this.mode === 'update') { matched.forEach(row => Object.assign(row, this.payload)); return { data: matched, error: null }; }
    if (this.sort) matched = [...matched].sort((a, b) => (a[this.sort!] < b[this.sort!] ? 1 : -1));
    return { data: matched.slice(0, this.max), error: null };
  }
  maybeSingle() { const result = this.run(); return Promise.resolve({ data: result.data?.[0] ?? null, error: result.error }); }
  single() { return this.maybeSingle(); }
  then(resolve: any, reject: any) { return Promise.resolve(this.run()).then(resolve, reject); }
}

function seed() {
  const db = new FakeDb();
  db.t.channel_connections.push({ id: 'conn-1', organization_id: 'org-1', channel: 'instagram', provider_account_id: 'ig-1', status: 'connected', settings: { page_id: 'fb-page-1' } });
  db.t.instagram_comment_automations.push({ id: 'auto-1', organization_id: 'org-1', keyword: 'quero', reply_text: 'Aqui está o link!', is_active: true, media_id: null });
  db.t.organizations.push({ id: 'org-1', plan_code: 'tendi_pro' });
  db.t.subscription_plans.push({ code: 'tendi_pro', instagram_automation_enabled: true }, { code: 'tendi_start', instagram_automation_enabled: false });
  return db;
}
const event = (overrides: Partial<{ pageId: string; commentId: string; commenterId: string; commenterUsername: string | null; text: string; mediaId: string | null }> = {}) => ({
  pageId: 'ig-1', commentId: 'comment-1', commenterId: 'visitor-1', commenterUsername: 'joaosilva', text: 'QUERO saber mais', mediaId: 'media-1', ...overrides,
});

describe('runCommentAutomation', () => {
  it('responde no direct quando o comentário bate com a palavra-chave', async () => {
    const db = seed();
    const sendPrivateReply = vi.fn().mockResolvedValue({ ok: true });
    const result = await runCommentAutomation(db as any, event(), { sendPrivateReply });
    expect(result).toEqual({ handled: true, automationId: 'auto-1' });
    expect(sendPrivateReply).toHaveBeenCalledWith('page-token-123', 'fb-page-1', 'comment-1', 'Aqui está o link!');
    expect(db.t.instagram_automation_replies[0]).toMatchObject({ comment_id: 'comment-1', commenter_id: 'visitor-1', automation_id: 'auto-1' });
  });

  it('deixa rastro no Inbox (contato, conversa e mensagem de saída)', async () => {
    const db = seed();
    await runCommentAutomation(db as any, event(), { sendPrivateReply: vi.fn().mockResolvedValue({}) });
    expect(db.t.contacts[0]).toMatchObject({ organization_id: 'org-1', external_id: 'instagram:visitor-1' });
    expect(db.t.conversations[0]).toMatchObject({ organization_id: 'org-1', channel: 'instagram' });
    expect(db.t.messages[0]).toMatchObject({ direction: 'outbound', body: 'Aqui está o link!', provider: 'instagram' });
  });

  it('não responde quando nenhuma automação ativa bate com o texto', async () => {
    const db = seed();
    const sendPrivateReply = vi.fn();
    const result = await runCommentAutomation(db as any, event({ text: 'só passando pra ver' }), { sendPrivateReply });
    expect(result).toEqual({ handled: false, reason: 'no_match' });
    expect(sendPrivateReply).not.toHaveBeenCalled();
  });

  it('reconhece sem agir quando a página não está conectada a nenhuma empresa', async () => {
    const db = seed();
    const sendPrivateReply = vi.fn();
    const result = await runCommentAutomation(db as any, event({ pageId: 'outra-pagina' }), { sendPrivateReply });
    expect(result).toEqual({ handled: false, reason: 'connection_not_found' });
    expect(sendPrivateReply).not.toHaveBeenCalled();
  });

  it('reentrega do mesmo comentário (webhook duplicado) não manda o direct de novo', async () => {
    const db = seed();
    const sendPrivateReply = vi.fn().mockResolvedValue({});
    await runCommentAutomation(db as any, event(), { sendPrivateReply });
    const second = await runCommentAutomation(db as any, event(), { sendPrivateReply });
    expect(second).toEqual({ handled: true, reason: 'already_replied', automationId: 'auto-1' });
    expect(sendPrivateReply).toHaveBeenCalledTimes(1);
  });

  it('ignora automações pausadas da mesma empresa', async () => {
    const db = seed();
    db.t.instagram_comment_automations[0]!.is_active = false;
    const sendPrivateReply = vi.fn();
    const result = await runCommentAutomation(db as any, event(), { sendPrivateReply });
    expect(result).toEqual({ handled: false, reason: 'no_match' });
    expect(sendPrivateReply).not.toHaveBeenCalled();
  });

  it('automação presa a uma publicação não responde comentário feito noutra', async () => {
    const db = seed();
    db.t.instagram_comment_automations[0]!.media_id = 'media-99';
    const sendPrivateReply = vi.fn();
    const result = await runCommentAutomation(db as any, event({ mediaId: 'media-1' }), { sendPrivateReply });
    expect(result).toEqual({ handled: false, reason: 'no_match' });
    expect(sendPrivateReply).not.toHaveBeenCalled();
  });

  it('automação presa a uma publicação responde comentário feito justo nela', async () => {
    const db = seed();
    db.t.instagram_comment_automations[0]!.media_id = 'media-1';
    const sendPrivateReply = vi.fn().mockResolvedValue({});
    const result = await runCommentAutomation(db as any, event({ mediaId: 'media-1' }), { sendPrivateReply });
    expect(result).toEqual({ handled: true, automationId: 'auto-1' });
    expect(sendPrivateReply).toHaveBeenCalledTimes(1);
  });

  it('sem o id da Página guardado (conexão antiga), usa a Página do Messenger da mesma empresa', async () => {
    const db = seed();
    db.t.channel_connections[0]!.settings = {};
    db.t.channel_connections.push({ id: 'conn-2', organization_id: 'org-1', channel: 'messenger', provider_account_id: 'fb-page-old', status: 'connected' });
    const sendPrivateReply = vi.fn().mockResolvedValue({});
    await runCommentAutomation(db as any, event(), { sendPrivateReply });
    expect(sendPrivateReply).toHaveBeenCalledWith('page-token-123', 'fb-page-old', 'comment-1', 'Aqui está o link!');
  });

  it('responde publicamente o comentário quando a automação tem uma resposta pública configurada', async () => {
    const db = seed();
    db.t.instagram_comment_automations[0]!.comment_reply_text = 'Enviei no seu direct! 📩';
    const sendPrivateReply = vi.fn().mockResolvedValue({});
    const replyToComment = vi.fn().mockResolvedValue({});
    await runCommentAutomation(db as any, event(), { sendPrivateReply, replyToComment });
    expect(replyToComment).toHaveBeenCalledWith('page-token-123', 'comment-1', 'Enviei no seu direct! 📩');
  });

  it('sem resposta pública configurada, não chama replyToComment', async () => {
    const db = seed();
    const replyToComment = vi.fn();
    await runCommentAutomation(db as any, event(), { sendPrivateReply: vi.fn().mockResolvedValue({}), replyToComment });
    expect(replyToComment).not.toHaveBeenCalled();
  });

  it('se a resposta pública falhar, a automação continua bem-sucedida (o direct já foi enviado)', async () => {
    const db = seed();
    db.t.instagram_comment_automations[0]!.comment_reply_text = 'Enviei no seu direct! 📩';
    const sendPrivateReply = vi.fn().mockResolvedValue({});
    const replyToComment = vi.fn().mockRejectedValue(new Error('comentário já apagado'));
    const result = await runCommentAutomation(db as any, event(), { sendPrivateReply, replyToComment });
    expect(result).toEqual({ handled: true, automationId: 'auto-1' });
    expect(sendPrivateReply).toHaveBeenCalledTimes(1);
  });

  it('{nome} no direct e na resposta pública vira o usuário de quem comentou', async () => {
    const db = seed();
    db.t.instagram_comment_automations[0]!.reply_text = 'Oi {nome}! Aqui está o link!';
    db.t.instagram_comment_automations[0]!.comment_reply_text = 'Enviei no seu direct, {nome}!';
    const sendPrivateReply = vi.fn().mockResolvedValue({});
    const replyToComment = vi.fn().mockResolvedValue({});
    await runCommentAutomation(db as any, event({ commenterUsername: 'joaosilva' }), { sendPrivateReply, replyToComment });
    expect(sendPrivateReply).toHaveBeenCalledWith('page-token-123', 'fb-page-1', 'comment-1', 'Oi joaosilva! Aqui está o link!');
    expect(replyToComment).toHaveBeenCalledWith('page-token-123', 'comment-1', 'Enviei no seu direct, joaosilva!');
    expect(db.t.messages[0]).toMatchObject({ body: 'Oi joaosilva! Aqui está o link!' });
  });

  it('sem o usuário de quem comentou, {nome} vira vazio em vez de quebrar', async () => {
    const db = seed();
    db.t.instagram_comment_automations[0]!.reply_text = 'Oi {nome}!';
    const sendPrivateReply = vi.fn().mockResolvedValue({});
    await runCommentAutomation(db as any, event({ commenterUsername: null }), { sendPrivateReply });
    expect(sendPrivateReply).toHaveBeenCalledWith('page-token-123', 'fb-page-1', 'comment-1', 'Oi !');
  });

  it('empresa fora do plano Pro: reconhece sem responder, mesmo com a automação criada e ativa', async () => {
    const db = seed();
    db.t.organizations[0]!.plan_code = 'tendi_start';
    const sendPrivateReply = vi.fn();
    const result = await runCommentAutomation(db as any, event(), { sendPrivateReply });
    expect(result).toEqual({ handled: false, reason: 'plan_not_allowed' });
    expect(sendPrivateReply).not.toHaveBeenCalled();
  });

  it('empresa sem plano (organização não encontrada ou sem plan_code): também não responde', async () => {
    const db = seed();
    db.t.organizations = [];
    const sendPrivateReply = vi.fn();
    const result = await runCommentAutomation(db as any, event(), { sendPrivateReply });
    expect(result).toEqual({ handled: false, reason: 'plan_not_allowed' });
    expect(sendPrivateReply).not.toHaveBeenCalled();
  });
});
