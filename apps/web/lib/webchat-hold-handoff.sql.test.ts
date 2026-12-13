import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * Roda a migração real da identidade assinada num Postgres embutido (PGlite), sobre tabelas
 * mínimas, para provar que NENHUM caminho põe na fila uma conversa com human_allowed = false.
 */
const MIGRATION = join(__dirname, '../../../supabase/migrations/20261223090000_webchat_identidade_assinada.sql');

let db: PGlite;
const ORG = '00000000-0000-4000-8000-000000000001';

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role authenticated; create role anon; create role service_role;
    create schema private;
    create table public.organizations (id uuid primary key);
    create table public.webchat_widgets (id uuid primary key default gen_random_uuid(), organization_id uuid);
    create table public.conversations (
      id uuid primary key default gen_random_uuid(), organization_id uuid not null, channel text not null default 'webchat',
      status text not null default 'open', ai_mode text not null default 'off' check (ai_mode in ('off','on','handoff')),
      assigned_to uuid, unread_count int not null default 0, handoff_at timestamptz
    );
    create table public.messages (
      id uuid primary key default gen_random_uuid(), organization_id uuid, conversation_id uuid, direction text, message_type text,
      body text, delivery_status text, provider text, sent_at timestamptz, payload jsonb, created_at timestamptz default now()
    );
    insert into public.organizations values ('${ORG}');
  `);
  await db.exec(readFileSync(MIGRATION, 'utf8'));
});

async function conversation(human: boolean | null, extra = ''): Promise<string> {
  const ctx = `'{"async_channel":"Escreva para suporte@shopconect.com.br."}'::jsonb`;
  const { rows } = await db.query<{ id: string }>(
    `insert into public.conversations (organization_id, ai_mode, human_allowed, support_context ${extra ? ', assigned_to' : ''})
     values ($1, 'on', $2, ${ctx} ${extra ? `, '${extra}'` : ''}) returning id`, [ORG, human]);
  return rows[0].id;
}
const modeOf = async (id: string) => (await db.query<{ ai_mode: string }>('select ai_mode from public.conversations where id = $1', [id])).rows[0].ai_mode;
const outbound = async (id: string) => (await db.query<{ body: string }>(`select body from public.messages where conversation_id = $1 and direction = 'outbound'`, [id])).rows.map(r => r.body);

describe('gatilho conversations_hold_handoff', () => {
  it('Essencial: pedido do modelo, limite diário ou mensal não põem na fila e orientam o canal assíncrono', async () => {
    for (const _reason of ['modelo', 'limite_diario', 'limite_mensal']) {
      const id = await conversation(false);
      await db.query(`update public.conversations set ai_mode = 'handoff' where id = $1`, [id]);
      expect(await modeOf(id)).toBe('on');
      expect(await outbound(id)).toEqual(['Escreva para suporte@shopconect.com.br.']);
    }
  });

  it('Essencial: conversa que nasceria na fila (widget sem IA) nasce com a IA', async () => {
    const { rows } = await db.query<{ ai_mode: string }>(
      `insert into public.conversations (organization_id, ai_mode, human_allowed) values ($1, 'handoff', false) returning ai_mode`, [ORG]);
    expect(rows[0].ai_mode).toBe('on');
  });

  it('Venda+ e conversas comuns seguem para a fila', async () => {
    for (const human of [true, null]) {
      const id = await conversation(human);
      await db.query(`update public.conversations set ai_mode = 'handoff' where id = $1`, [id]);
      expect(await modeOf(id)).toBe('handoff');
      expect(await outbound(id)).toEqual([]);
    }
  });

  it('downgrade: conversa já com atendente termina com ele; nova chamada não entra', async () => {
    const id = await conversation(true);
    await db.query(`update public.conversations set ai_mode = 'handoff' where id = $1`, [id]);
    await db.query(`update public.conversations set human_allowed = false where id = $1`, [id]);
    await db.query(`update public.conversations set ai_mode = 'handoff', unread_count = 2 where id = $1`, [id]);
    expect(await modeOf(id)).toBe('handoff');
    // Encerrado com o atendente, volta para a IA e uma nova chamada é segurada.
    await db.query(`update public.conversations set ai_mode = 'on' where id = $1`, [id]);
    await db.query(`update public.conversations set ai_mode = 'handoff' where id = $1`, [id]);
    expect(await modeOf(id)).toBe('on');
  });

  it('falha da IA: o servidor chama o fallback, que só age em conversa sem atendente', async () => {
    const blocked = await conversation(false);
    const allowed = await conversation(true);
    const call = async (id: string) => (await db.query<{ r: boolean }>('select public.webchat_no_human_fallback($1, $2) as r', [id, 'falha_ia'])).rows[0].r;
    expect(await call(blocked)).toBe(true);
    expect(await call(allowed)).toBe(false);
    expect(await outbound(blocked)).toHaveLength(1);
    const notes = await db.query<{ body: string }>(`select body from public.messages where conversation_id = $1 and direction = 'internal'`, [blocked]);
    expect(notes.rows[0].body).toContain('Dúvida registrada sem atendente');
  });

  it('sem canal definido usa um texto padrão', async () => {
    const { rows } = await db.query<{ id: string }>(`insert into public.conversations (organization_id, ai_mode, human_allowed) values ($1, 'on', false) returning id`, [ORG]);
    await db.query(`update public.conversations set ai_mode = 'handoff' where id = $1`, [rows[0].id]);
    expect((await outbound(rows[0].id))[0]).toContain('Registramos a sua dúvida');
  });

  it('segredos e jti não ficam acessíveis a usuários do app', async () => {
    const { rows } = await db.query<{ n: number }>(
      `select count(*)::int as n from information_schema.role_table_grants where grantee in ('authenticated','anon') and table_name in ('webchat_signing_secrets','webchat_signed_nonces')`);
    expect(rows[0].n).toBe(0);
  });
});
