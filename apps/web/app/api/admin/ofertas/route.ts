import { NextResponse } from 'next/server';
import { requireSuperAdmin } from '@/lib/admin-auth';
import { offerPrefix, offerSchema, readOffers } from '@/lib/marketing-offers';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.response;
  const { data, error } = await auth.admin.from('platform_settings').select('value').like('key', `${offerPrefix}%`);
  if (error) return NextResponse.json({ error: 'Não foi possível carregar as ofertas.' }, { status: 500 });
  return NextResponse.json({ offers: readOffers(data) });
}

export async function PUT(request: Request) {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.response;
  const parsed = offerSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json({ error: [issue.path.join('.'), issue.message].filter(Boolean).join(' — ') }, { status: 400 });
  }
  const offer = parsed.data;
  const { error } = await auth.admin.from('platform_settings').upsert({
    key: offerPrefix + offer.id,
    value: offer,
    description: 'Campanha de oferta da landing page',
    updated_at: new Date().toISOString(),
  });
  if (error) return NextResponse.json({ error: 'Não foi possível salvar a oferta.' }, { status: 500 });
  return NextResponse.json({ offer });
}
