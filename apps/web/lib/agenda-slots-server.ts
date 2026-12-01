import type { SupabaseClient } from '@supabase/supabase-js';
import { dayRange, freeSlots, isBlockingStatus, localParts, weekdayOf, zonedToUtc, type Interval } from './agenda';

/**
 * Vagas livres de um profissional: usado pelo agendamento público (agenda-public-server.ts) e pela
 * remarcação automática via WhatsApp (agenda-reminders-server.ts). Separado dos dois para que nenhum
 * importe do outro (ambos já importam coisas um do outro em outros pontos).
 */

type Db = SupabaseClient<any, any, any>;

/** "2026-11-30" cabe na janela de dias a partir de hoje (hoje até hoje + windowDays)? */
function withinBookingWindow(day: string, timeZone: string, windowDays: number, now: Date): boolean {
  const today = localParts(now, timeZone).day;
  const from = zonedToUtc(today, 0, timeZone);
  const to = zonedToUtc(day, 0, timeZone);
  const diffDays = Math.round((to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000));
  return diffDays >= 0 && diffDays <= windowDays;
}

export type SlotsInput = {
  organizationId: string; timeZone: string; professionalId: string; durationMinutes: number; day: string;
  windowDays: number; minNoticeMinutes: number; now?: Date;
};

/** Horários de início livres (minutos do dia, hora local) de um profissional para um serviço, num dia. */
export async function listAvailableSlots(admin: Db, input: SlotsInput): Promise<number[]> {
  const now = input.now ?? new Date();
  if (!withinBookingWindow(input.day, input.timeZone, input.windowDays, now)) return [];

  const weekday = weekdayOf(input.day);
  const [hourRows, appointmentRows] = await Promise.all([
    admin.from('agenda_hours').select('starts,ends').eq('professional_id', input.professionalId).eq('weekday', weekday),
    admin.from('appointments').select('starts_at,ends_at,status')
      .eq('organization_id', input.organizationId).eq('professional_id', input.professionalId)
      .gte('starts_at', dayRange(input.day, input.timeZone).from.toISOString())
      .lt('starts_at', dayRange(input.day, input.timeZone).to.toISOString()),
  ]);
  const hours: Interval[] = ((hourRows.data ?? []) as Array<{ starts: string; ends: string }>)
    .map(row => ({ start: Number(row.starts.slice(0, 2)) * 60 + Number(row.starts.slice(3, 5)), end: Number(row.ends.slice(0, 2)) * 60 + Number(row.ends.slice(3, 5)) }));
  const busy: Interval[] = ((appointmentRows.data ?? []) as Array<{ starts_at: string; ends_at: string; status: string }>)
    .filter(row => isBlockingStatus(row.status))
    .map(row => ({ start: localParts(row.starts_at, input.timeZone).minutes, end: localParts(row.ends_at, input.timeZone).minutes }));

  const todayLocal = localParts(now, input.timeZone);
  const earliest = input.day === todayLocal.day ? todayLocal.minutes + input.minNoticeMinutes : undefined;
  return freeSlots({ hours, busy, duration: input.durationMinutes, earliest });
}
