import { z } from 'zod';

export const offerPrefix = 'marketing-offer:';

export function isOfferDestination(value: string) {
  if (/[\\\s]/.test(value)) return false;
  if (value.startsWith('/') && !value.startsWith('//')) return true;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}

const destination = z.string().trim().max(500).refine(isOfferDestination, 'Informe um caminho interno ou URL HTTPS.');

export const offerSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(100),
  title: z.string().trim().min(1).max(100),
  description: z.string().trim().min(1).max(500),
  ctaLabel: z.string().trim().min(1).max(40),
  ctaUrl: destination,
  imageUrl: z.union([z.literal(''), destination]),
  enabled: z.boolean(),
  startsAt: z.string().datetime().nullable(),
  endsAt: z.string().datetime().nullable(),
  delay: z.number().int().min(0).max(120),
  frequency: z.enum(['session', 'day', 'always']),
  device: z.enum(['all', 'mobile', 'desktop']),
  priority: z.number().int().min(0).max(100),
  theme: z.enum(['light', 'dark']),
}).refine(offer => !offer.startsAt || !offer.endsAt || Date.parse(offer.endsAt) > Date.parse(offer.startsAt), {
  message: 'O fim precisa ser posterior ao início.',
});

export type MarketingOffer = z.infer<typeof offerSchema>;
export type PublicOffer = Omit<MarketingOffer, 'name' | 'enabled' | 'priority'>;

export function isOfferActive(offer: MarketingOffer, now: number) {
  return offer.enabled
    && (!offer.startsAt || Date.parse(offer.startsAt) <= now)
    && (!offer.endsAt || Date.parse(offer.endsAt) > now);
}

export function readOffers(rows: { value: unknown }[]) {
  return rows.flatMap(({ value }) => {
    const parsed = offerSchema.safeParse(value);
    return parsed.success ? [parsed.data] : [];
  }).sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
}
