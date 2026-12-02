-- A migration que criou instagram_automation_enabled (20261215090000) só ligou pro plano Pro
-- e esqueceu o Business, que fica acima do Pro e devia ter tudo que ele tem (mesmo padrão já
-- usado em whatsapp_buttons_enabled, que liga tendi_pro e tendi_business juntos).
update public.subscription_plans set instagram_automation_enabled = true where code = 'tendi_business';
