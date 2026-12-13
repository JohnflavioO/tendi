import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

/** Roda as migrações reais num Postgres embutido: a trava vale mesmo gravando direto no banco. */
const DIR = join(__dirname, '../../../supabase/migrations');
const FREE = '00000000-0000-4000-8000-000000000001'; // cliente comum
const SHOP = '00000000-0000-4000-8000-000000000002'; // liberada (Shopconect)
const OWNER = '11111111-1111-4111-8111-111111111111';
const SUPER = '22222222-2222-4222-8222-222222222222';

let db: PGlite;
let freeWidget = '';
let shopWidget = '';

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role authenticated; create role anon; create role service_role;
    create schema private; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table public.platform_admins (user_id uuid primary key);
    insert into public.platform_admins values ('${SUPER}');
    create table public.organizations (id uuid primary key);
    create table public.webchat_widgets (id uuid primary key default gen_random_uuid(), organization_id uuid);
    create table public.conversations (id uuid primary key default gen_random_uuid(), organization_id uuid, ai_mode text, assigned_to uuid, unread_count int default 0);
    create table public.messages (id uuid primary key default gen_random_uuid(), organization_id uuid, conversation_id uuid, direction text, message_type text, body text, delivery_status text, provider text, sent_at timestamptz, payload jsonb);
    insert into public.organizations values ('${FREE}'), ('${SHOP}');
  `);
  await db.exec(readFileSync(join(DIR, '20261223090000_webchat_identidade_assinada.sql'), 'utf8'));
  await db.exec(readFileSync(join(DIR, '20261226090000_identidade_assinada_liberacao.sql'), 'utf8'));
  freeWidget = (await db.query<{ id: string }>('insert into public.webchat_widgets (organization_id) values ($1) returning id', [FREE])).rows[0].id;
  shopWidget = (await db.query<{ id: string }>('insert into public.webchat_widgets (organization_id) values ($1) returning id', [SHOP])).rows[0].id;
  // Super Admin libera a Shopconect.
  await as(SUPER, `update public.organizations set signed_identity_enabled = true, signed_identity_enabled_by = '${SUPER}', signed_identity_enabled_at = now(), signed_identity_reason = 'Suporte da Shopconect' where id = '${SHOP}'`);
});

async function as(uid: string | null, sql: string) {
  await db.exec(`select set_config('test.uid', '${uid ?? ''}', false)`);
  try { return await db.exec(sql); } finally { await db.exec(`select set_config('test.uid', '', false)`); }
}
const SECRET = 'x'.repeat(43);

describe('identidade assinada só para conta liberada', () => {
  it('clientes atuais nascem sem liberação', async () => {
    const { rows } = await db.query<{ n: number }>('select count(*)::int n from public.organizations where signed_identity_enabled and id <> $1', [SHOP]);
    expect(rows[0].n).toBe(0);
  });

  it('conta sem liberação: não liga, não cadastra origem e não grava segredo, mesmo direto no banco', async () => {
    await expect(as(OWNER, `update public.webchat_widgets set require_signed_identity = true where id = '${freeWidget}'`)).rejects.toThrow(/não liberada/);
    await expect(as(OWNER, `update public.webchat_widgets set allowed_origins = '{https://exemplo.com.br}' where id = '${freeWidget}'`)).rejects.toThrow(/não liberada/);
    await expect(db.query('insert into public.webchat_signing_secrets (widget_id, secret) values ($1, $2)', [freeWidget, SECRET])).rejects.toThrow(/não liberada/);
    await expect(db.query(`insert into public.webchat_widgets (organization_id, require_signed_identity) values ($1, true)`, [FREE])).rejects.toThrow(/não liberada/);
    // O webchat comum continua editável.
    await as(OWNER, `update public.webchat_widgets set organization_id = organization_id where id = '${freeWidget}'`);
  });

  it('dono da conta não se libera sozinho; só o Super Admin', async () => {
    await expect(as(OWNER, `update public.organizations set signed_identity_enabled = true where id = '${FREE}'`)).rejects.toThrow(/Super Admin/);
  });

  it('conta liberada: liga, cadastra origens exatas e grava segredo', async () => {
    await as(OWNER, `update public.webchat_widgets set require_signed_identity = true, allowed_origins = '{https://shopconect.com.br,https://www.shopconect.com.br}' where id = '${shopWidget}'`);
    await db.query('insert into public.webchat_signing_secrets (widget_id, secret) values ($1, $2)', [shopWidget, SECRET]);
    const { rows } = await db.query<{ require_signed_identity: boolean }>('select require_signed_identity from public.webchat_widgets where id = $1', [shopWidget]);
    expect(rows[0].require_signed_identity).toBe(true);
  });

  it('curinga e endereço não exato são recusados, mesmo em conta liberada', async () => {
    for (const origin of ['https://*.shopconect.com.br', 'http://shopconect.com.br', 'https://shopconect.com.br/painel']) {
      await expect(as(OWNER, `update public.webchat_widgets set allowed_origins = '{${origin}}' where id = '${shopWidget}'`)).rejects.toThrow(/Origem inválida/);
    }
  });

  it('desligar sempre pode, mesmo depois de tirar a liberação', async () => {
    await as(SUPER, `update public.organizations set signed_identity_enabled = false where id = '${SHOP}'`);
    await as(OWNER, `update public.webchat_widgets set require_signed_identity = false, allowed_origins = '{}' where id = '${shopWidget}'`);
    await expect(as(OWNER, `update public.webchat_widgets set require_signed_identity = true where id = '${shopWidget}'`)).rejects.toThrow(/não liberada/);
  });
});
