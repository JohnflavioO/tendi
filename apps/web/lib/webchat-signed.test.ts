import { describe, expect, it } from 'vitest';
import { originAllowed, signIdentity, verifySignedIdentity, type SignedIdentityClaims } from './webchat-signed';
import { loadSigningSecrets, requestWebchatHuman, startSignedWebchatSession, loadWebchatState } from './webchat-server';
import { webchatState, normalizeWebchatSettings } from './webchat-config';

const SECRET = 'a'.repeat(43);
const OTHER = 'b'.repeat(43);
const NOW = new Date('2026-12-13T15:00:00Z');
const T = Math.floor(NOW.getTime() / 1000);

function claims(extra: Partial<SignedIdentityClaims> = {}): SignedIdentityClaims {
  return {
    wid: 'pk-shopconect', sub: 'usr_0123456789abcdef', name: 'Maria Lojista', iat: T, exp: T + 300,
    jti: `jti-${Math.random().toString(36).slice(2)}-0000000000`, plan: 'essencial', role: 'dono',
    store: { name: 'Loja da Maria', url: 'https://maria.shopconect.com.br' }, tags: ['plano:essencial', 'papel:dono'],
    async_channel: 'Escreva para suporte@shopconect.com.br.', ...extra,
  };
}
const verify = (token: string, now = NOW, secrets = [SECRET]) => verifySignedIdentity(token, { secrets, publicKey: 'pk-shopconect', now });

describe('verifySignedIdentity', () => {
  it('aceita token válido e lê loja, plano, papel e etiquetas', () => {
    const result = verify(signIdentity(SECRET, claims()));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.identity).toMatchObject({ externalId: 'usr_0123456789abcdef', name: 'Maria Lojista', humanAllowed: false, tags: ['plano:essencial', 'papel:dono'] });
    expect(result.identity.context).toMatchObject({ store_name: 'Loja da Maria', store_url: 'https://maria.shopconect.com.br', plan: 'essencial', role: 'dono' });
  });

  it('human_allowed nasce desligado: só um true explícito libera atendente', () => {
    for (const human of [undefined, 'true', 1, null] as unknown[]) {
      const result = verify(signIdentity(SECRET, claims({ human: human as boolean })));
      expect(result.ok && result.identity.humanAllowed).toBe(false);
    }
    const venda = verify(signIdentity(SECRET, claims({ human: true, plan: 'venda+' })));
    expect(venda.ok && venda.identity.humanAllowed).toBe(true);
  });

  it('recusa assinatura de outro segredo, token adulterado e widget diferente', () => {
    expect(verify(signIdentity(OTHER, claims()))).toEqual({ ok: false, reason: 'assinatura_invalida' });
    const [body, sig] = signIdentity(SECRET, claims()).split('.');
    const forged = Buffer.from(JSON.stringify({ ...claims(), human: true })).toString('base64url');
    expect(verify(`${forged}.${sig}`)).toEqual({ ok: false, reason: 'assinatura_invalida' });
    expect(verify(`${body}.${sig}x`).ok).toBe(false);
    expect(verify(signIdentity(SECRET, claims({ wid: 'outro-widget' })))).toEqual({ ok: false, reason: 'widget_diferente' });
  });

  it('recusa token vencido, com validade acima de 5 minutos ou emitido no futuro', () => {
    expect(verify(signIdentity(SECRET, claims()), new Date(NOW.getTime() + 301_000))).toEqual({ ok: false, reason: 'vencido' });
    expect(verify(signIdentity(SECRET, claims({ exp: T + 3600 })))).toEqual({ ok: false, reason: 'validade_longa' });
    expect(verify(signIdentity(SECRET, claims({ iat: T + 120, exp: T + 300 })))).toEqual({ ok: false, reason: 'emitido_no_futuro' });
  });

  it('recusa sem segredo, sem ID externo opaco, sem jti ou malformado', () => {
    expect(verify(signIdentity(SECRET, claims()), NOW, [])).toEqual({ ok: false, reason: 'sem_segredo' });
    expect(verify(signIdentity(SECRET, claims({ sub: 'maria@email.com' })))).toEqual({ ok: false, reason: 'sub_invalido' });
    expect(verify(signIdentity(SECRET, claims({ jti: 'curto' })))).toEqual({ ok: false, reason: 'jti_invalido' });
    expect(verify('sem-ponto').ok).toBe(false);
    expect(verifySignedIdentity(undefined, { secrets: [SECRET], publicKey: 'pk-shopconect' }).ok).toBe(false);
  });

  it('na rotação, o segredo anterior ainda vale', () => {
    expect(verify(signIdentity(OTHER, claims()), NOW, [SECRET, OTHER]).ok).toBe(true);
  });

  it('descarta etiquetas fora do padrão e URL que não é https', () => {
    const result = verify(signIdentity(SECRET, claims({ tags: ['plano:venda+', 'X Y', '<script>'], store: { name: 'L', url: 'javascript:alert(1)' } })));
    expect(result.ok && result.identity.tags).toEqual(['plano:venda+']);
    expect(result.ok && result.identity.context.store_url).toBeNull();
  });
});

describe('originAllowed', () => {
  it('confere origem exata e subdomínio curinga, sem aceitar vazio ou http', () => {
    const allowed = ['https://www.shopconect.com.br', 'https://*.shopconect.com.br'];
    expect(originAllowed('https://www.shopconect.com.br', allowed)).toBe(true);
    expect(originAllowed('https://maria.shopconect.com.br', allowed)).toBe(true);
    expect(originAllowed('https://shopconect.com.br.evil.com', allowed)).toBe(false);
    expect(originAllowed('http://www.shopconect.com.br', allowed)).toBe(false);
    expect(originAllowed(null, allowed)).toBe(false);
    expect(originAllowed('https://www.shopconect.com.br', [])).toBe(false);
  });
});

// ---------- banco falso (igual ao de webchat-server.test.ts, com unicidade de jti e delete) ----------
type Row = Record<string, any>;
class FakeDb {
  t: Record<string, Row[]> = { contacts: [], conversations: [], webchat_sessions: [], messages: [], ai_agents: [], organizations: [], webchat_widgets: [], webchat_signed_nonces: [], webchat_signing_secrets: [], ai_business_profiles: [] };
  n = 0;
  from(table: string) { return new Query(this, table); }
}
class Query {
  mode: 'select' | 'insert' | 'update' | 'delete' = 'select';
  preds: Array<(row: Row) => boolean> = [];
  payload: any;
  sort: string | null = null;
  asc = true;
  max = Infinity;
  head = false;
  constructor(private db: FakeDb, private table: string) {}
  select(_c?: string, opts?: { count?: string; head?: boolean }) { this.head = Boolean(opts?.head); return this; }
  insert(row: Row) { this.mode = 'insert'; this.payload = row; return this; }
  update(patch: Row) { this.mode = 'update'; this.payload = patch; return this; }
  delete() { this.mode = 'delete'; return this; }
  eq(c: string, v: any) { this.preds.push(r => r[c] === v); return this; }
  neq(c: string, v: any) { this.preds.push(r => r[c] !== v); return this; }
  in(c: string, v: any[]) { this.preds.push(r => v.includes(r[c])); return this; }
  is(c: string, v: any) { this.preds.push(r => (v === null ? r[c] == null : r[c] === v)); return this; }
  lt(c: string, v: any) { this.preds.push(r => r[c] < v); return this; }
  order(c: string, o?: { ascending?: boolean }) { this.sort = c; this.asc = o?.ascending !== false; return this; }
  limit(n: number) { this.max = n; return this; }
  private run(): { data: any; error: any; count?: number } {
    const rows = this.db.t[this.table] ?? (this.db.t[this.table] = []);
    if (this.mode === 'insert') {
      if (this.table === 'webchat_signed_nonces' && rows.some(r => r.jti === this.payload.jti)) return { data: null, error: { code: '23505', message: 'duplicate key' } };
      const row = { id: `${this.table}-${++this.db.n}`, created_at: new Date(Date.now() + this.db.n).toISOString(), ...this.payload };
      rows.push(row);
      return { data: [row], error: null };
    }
    let matched = rows.filter(r => this.preds.every(p => p(r)));
    if (this.mode === 'update') { matched.forEach(r => Object.assign(r, this.payload)); return { data: matched, error: null }; }
    if (this.mode === 'delete') { this.db.t[this.table] = rows.filter(r => !matched.includes(r)); return { data: matched, error: null }; }
    if (this.sort) matched = [...matched].sort((a, b) => (a[this.sort!] < b[this.sort!] ? -1 : 1) * (this.asc ? 1 : -1));
    return { data: this.head ? null : matched.slice(0, this.max), count: matched.length, error: null };
  }
  maybeSingle() { const r = this.run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error }); }
  single() { return this.maybeSingle(); }
  then(resolve: any, reject: any) { return Promise.resolve(this.run()).then(resolve, reject); }
}

const WIDGET = { id: 'widget-1', organization_id: 'org-1', is_enabled: true, display_name: 'Suporte', greeting_message: 'Oi', color: '#004751', ai_enabled: true };
function seed() {
  const db = new FakeDb();
  db.t.ai_agents.push({ organization_id: 'org-1', is_enabled: true, auto_enable_new_conversations: true });
  db.t.webchat_widgets.push({ ...WIDGET, settings: {} });
  return db;
}
function identityFor(extra: Partial<SignedIdentityClaims> = {}) {
  const result = verify(signIdentity(SECRET, claims(extra)));
  if (!result.ok) throw new Error(result.reason);
  return result.identity;
}

describe('startSignedWebchatSession', () => {
  it('conversa chega identificada e etiquetada, com contexto da loja e só IA no Essencial', async () => {
    const db = seed();
    const started = await startSignedWebchatSession(db as any, WIDGET, identityFor(), NOW);
    expect(started).toMatchObject({ ok: true, humanAllowed: false });
    expect(db.t.contacts[0]).toMatchObject({ external_id: 'ext:usr_0123456789abcdef', full_name: 'Maria Lojista', tags: ['plano:essencial', 'papel:dono'] });
    expect(db.t.conversations[0]).toMatchObject({ channel: 'webchat', human_allowed: false, support_context: { store_name: 'Loja da Maria', plan: 'essencial', role: 'dono', signed: true } });
    expect(db.t.messages[0].body).toContain('Conversa identificada: Maria Lojista · Loja da Maria');
    expect(JSON.stringify(db.t)).not.toContain(SECRET);
  });

  it('token reaproveitado é recusado (uso único)', async () => {
    const db = seed();
    const identity = identityFor();
    expect((await startSignedWebchatSession(db as any, WIDGET, identity, NOW)).ok).toBe(true);
    expect(await startSignedWebchatSession(db as any, WIDGET, identity, NOW)).toEqual({ ok: false, status: 401, error: 'Identidade já utilizada.' });
  });

  it('outro aparelho: mesmo contato e mesma conversa, histórico igual', async () => {
    const db = seed();
    const a = await startSignedWebchatSession(db as any, WIDGET, identityFor(), NOW);
    const b = await startSignedWebchatSession(db as any, WIDGET, identityFor(), NOW);
    expect(a.ok && b.ok && a.conversationId).toBe(b.ok ? b.conversationId : 'x');
    expect(db.t.contacts).toHaveLength(1);
    expect(db.t.conversations).toHaveLength(1);
    expect(db.t.webchat_sessions).toHaveLength(2);
  });

  it('downgrade: corta o humano sem mexer na conversa que já está com o atendente', async () => {
    const db = seed();
    await startSignedWebchatSession(db as any, WIDGET, identityFor({ human: true, plan: 'venda+', tags: ['plano:venda+'] }), NOW);
    Object.assign(db.t.conversations[0], { ai_mode: 'handoff', assigned_to: 'atendente-1' });
    await startSignedWebchatSession(db as any, WIDGET, identityFor({ plan: 'essencial', tags: ['plano:essencial'] }), NOW);
    expect(db.t.conversations[0]).toMatchObject({ human_allowed: false, ai_mode: 'handoff', assigned_to: 'atendente-1' });
    expect(db.t.contacts[0].tags).toEqual(['plano:essencial']);
  });

  it('só espiando (create=false) sem conversa: não cria contato nem conversa', async () => {
    const db = seed();
    const peek = await startSignedWebchatSession(db as any, WIDGET, identityFor(), NOW, false);
    expect(peek).toMatchObject({ ok: true, token: null });
    expect(db.t.contacts).toHaveLength(0);
    expect(db.t.conversations).toHaveLength(0);
  });
});

describe('trava de atendente por conversa', () => {
  async function started(human: boolean) {
    const db = seed();
    const result = await startSignedWebchatSession(db as any, WIDGET, identityFor({ human }), NOW);
    if (!result.ok || !result.conversationId) throw new Error('falhou');
    db.t.conversations[0].ai_mode = 'on';
    return { db, session: { organizationId: 'org-1', contactId: db.t.contacts[0].id, conversationId: result.conversationId, aiMode: 'on' } };
  }

  it('Essencial: forçar o botão no navegador não põe na fila', async () => {
    const { db, session } = await started(false);
    expect(await requestWebchatHuman(db as any, session)).toEqual({ ok: false, status: 403, error: 'Esta conversa é atendida pela IA.' });
    expect(db.t.conversations[0].ai_mode).toBe('on');
  });

  it('Venda+: chama atendente', async () => {
    const { db, session } = await started(true);
    expect(await requestWebchatHuman(db as any, session)).toEqual({ ok: true });
    expect(db.t.conversations[0].ai_mode).toBe('handoff');
  });

  it('estado do chat esconde o atendente quando não é permitido', async () => {
    const { db, session } = await started(false);
    expect(await loadWebchatState(db as any, session, NOW)).toEqual({ mode: 'ai', humanAllowed: false });
    const settings = normalizeWebchatSettings({});
    expect(webchatState({ conversation: { status: 'open', ai_mode: 'on', assigned_to: null, human_allowed: true }, settings, position: null, inHours: true, hoursText: '' })).toEqual({ mode: 'ai' });
  });
});

describe('loadSigningSecrets', () => {
  it('traz o anterior só dentro do prazo da rotação', async () => {
    const db = seed();
    db.t.webchat_signing_secrets.push({ widget_id: 'widget-1', secret: SECRET, previous_secret: OTHER, previous_valid_until: new Date(NOW.getTime() + 60_000).toISOString() });
    expect(await loadSigningSecrets(db as any, 'widget-1', NOW)).toEqual([SECRET, OTHER]);
    expect(await loadSigningSecrets(db as any, 'widget-1', new Date(NOW.getTime() + 120_000))).toEqual([SECRET]);
    expect(await loadSigningSecrets(db as any, 'outro', NOW)).toEqual([]);
  });
});
