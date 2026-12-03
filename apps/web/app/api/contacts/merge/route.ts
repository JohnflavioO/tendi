import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);

/**
 * POST /api/contacts/merge { organizationId, keepId, mergeId }
 * Mescla dois contatos da mesma pessoa. Roda com a sessão de quem pediu: a função do banco
 * (merge_contacts) confere o papel (dono, admin ou gestor) e faz tudo numa transação.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!isUuid(body?.organizationId) || !isUuid(body?.keepId) || !isUuid(body?.mergeId)) {
    return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
  }
  const supabase = (await createClient()) as any;
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) return NextResponse.json({ error: 'Faça login para continuar.' }, { status: 401 });

  const { data, error } = await supabase.rpc('merge_contacts', { p_organization_id: body!.organizationId, p_keep_id: body!.keepId, p_merge_id: body!.mergeId });
  if (error) {
    // Banco ainda sem a função (migração 20261219090000_merge_contacts.sql não aplicada).
    if (error.code === 'PGRST202' || error.code === '42883') return NextResponse.json({ error: 'A mesclagem de contatos ainda está sendo ativada. Tente de novo mais tarde.' }, { status: 503 });
    if (error.code === '42501') return NextResponse.json({ error: error.message }, { status: 403 });
    console.error('[contacts/merge] falha', { code: error.code, message: error.message });
    return NextResponse.json({ error: 'Não foi possível mesclar os contatos.' }, { status: 500 });
  }
  return NextResponse.json({ ok: true, result: data });
}
