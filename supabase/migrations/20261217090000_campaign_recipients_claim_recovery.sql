-- O lote de campanhas (5 campanhas x 20 destinatários, com 1,2s entre envios) já passa dos 60s
-- de maxDuration da função. Quando a Vercel corta a função no meio, o destinatário que estava
-- marcado como 'sending' fica preso nesse status pra sempre, porque o cron só repega quem está
-- 'pending'. Esta migration guarda quando cada destinatário foi reservado (claimed_at) pra o cron
-- poder reaproveitar quem travou há mais tempo do que uma execução real levaria.
alter table public.campaign_recipients add column if not exists claimed_at timestamptz;

-- Destinatários já travados em 'sending' antes desta migration: marca como reaproveitáveis já.
update public.campaign_recipients set claimed_at = now() - interval '1 hour'
where status = 'sending' and claimed_at is null;
