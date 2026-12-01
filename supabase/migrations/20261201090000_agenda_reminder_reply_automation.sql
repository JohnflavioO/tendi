-- Remarcação e cancelamento automáticos pela resposta do lembrete/confirmação no WhatsApp.
--
-- "Cancelar" agora cancela o agendamento na hora (cancelled_at), sem precisar de gente.
-- "Remarcar" oferece as primeiras vagas livres do mesmo profissional (reschedule_options) e, quando
-- o cliente escolhe uma, move o agendamento sozinho; só quando não há vaga, ou o cliente não escolhe
-- nenhuma das opções, é que a equipe assume (como já acontecia antes desta migração).

alter table public.appointments
  add column if not exists cancelled_at timestamptz,
  add column if not exists reschedule_options jsonb;

alter table public.appointments drop constraint if exists appointments_reminder_reply_check;
alter table public.appointments
  add constraint appointments_reminder_reply_check
  check (reminder_reply is null or reminder_reply in ('confirmed', 'cancelled', 'reschedule', 'reschedule_offered'));
