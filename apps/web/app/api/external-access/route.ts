import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { isUuid } from '@/lib/team-route';
import { isRole } from '@/lib/team';
import { isExternalDuration } from '@/lib/external-access';
import { sendGrantInvite } from '@/lib/external-access-email';

export const dynamic = 'force-dynamic';

/**
 * POST /api/external-access { organizationId, email, role, durationHours, reason?, renewedFrom?, allowCampaigns?, allowAiTraining? }
 * Concede acesso externo (o banco confere quem concede, papel, validade, duplicidade e limite do plano)
 * e envia o convite por e-mail.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const supabase = (await createClient()) as any;
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) return NextResponse.json({ error: 'Faça login para continuar.' }, { status: 401 });
  if (!isUuid(body?.organizationId)) return NextResponse.json({ error: 'Empresa inválida.' }, { status: 400 });
  if (!isRole(body?.role) || body?.role === 'owner') return NextResponse.json({ error: 'Papel inválido.' }, { status: 400 });
  if (!isExternalDuration(body?.durationHours)) return NextResponse.json({ error: 'A validade deve ser de 24 horas, 7 dias ou 30 dias.' }, { status: 400 });
  if (body?.renewedFrom != null && !isUuid(body.renewedFrom)) return NextResponse.json({ error: 'Concessão inválida.' }, { status: 400 });

  const { data: created, error } = await supabase.rpc('grant_external_access', {
    p_organization_id: body!.organizationId,
    p_email: String(body?.email ?? ''),
    p_role: body!.role,
    p_duration_hours: body!.durationHours,
    p_reason: typeof body?.reason === 'string' ? body.reason.slice(0, 300) : null,
    p_renewed_from: body?.renewedFrom ?? null,
    p_allow_campaigns: body?.allowCampaigns === true,
    p_allow_ai_training: body?.allowAiTraining === true,
  });
  if (error) return NextResponse.json({ error: error.message, reason: error.hint ?? null }, { status: error.code === '42501' ? 403 : 400 });
  const row = (Array.isArray(created) ? created[0] : created) as { id: string; token: string } | null;
  if (!row?.id || !row.token) return NextResponse.json({ error: 'Não foi possível criar o convite.' }, { status: 500 });
  const grantId = row.id;

  const origin = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') || new URL(request.url).origin;
  const sent = await sendGrantInvite(supabase, origin, grantId, row.token);
  return NextResponse.json({ id: grantId, emailSent: sent.ok, ...(sent.ok ? {} : { warning: sent.message }) }, { status: 201 });
}
