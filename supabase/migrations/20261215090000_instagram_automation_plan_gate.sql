-- Automação de comentários do Instagram é um recurso do plano Pro, igual à 2ª via de boleto
-- (boleto_second_copy_enabled). Mesmo padrão: coluna em subscription_plans, lida pelo servidor
-- (ao disparar a automação) e pela tela (pra mostrar o convite de upgrade em vez do formulário).

alter table public.subscription_plans
  add column if not exists instagram_automation_enabled boolean not null default false;

update public.subscription_plans set instagram_automation_enabled = true where code = 'tendi_pro';
update public.subscription_plans set instagram_automation_enabled = false where code = 'tendi_start';
