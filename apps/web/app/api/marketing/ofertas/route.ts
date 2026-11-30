import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isOfferActive, offerPrefix, readOffers, type PublicOffer } from '@/lib/marketing-offers';

export const dynamic = 'force-dynamic';

export async function GET() {
  const admin = createAdminClient();
  const result = await admin?.from('platform_settings').select('value').like('key', `${offerPrefix}%`);
  const now = Date.now();
  const offers: PublicOffer[] = readOffers(result?.data ?? []).filter(offer => isOfferActive(offer, now))
    .map(({ name, enabled, priority, ...publicOffer }) => publicOffer);
  return NextResponse.json({ offers }, { headers: { 'Cache-Control': 'no-store' } });
}
