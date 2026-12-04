-- Chat do site: a pesquisa de satisfação do encerramento (criada em 20261220090000 e 20261221090000)
-- só funcionava no WhatsApp, Instagram e Messenger — faltava o canal webchat em SURVEY_CHANNELS, e
-- o botão "Encerrar atendimento" do próprio visitante nunca criava um encerramento classificado
-- (só a equipe e a IA criavam). Quem encerra pelo botão do widget é o visitante, não um membro da
-- equipe nem a IA: o check de closed_by_type precisa aceitar esse terceiro valor.
alter table public.conversation_closures drop constraint if exists conversation_closures_closed_by_type_check;
alter table public.conversation_closures add constraint conversation_closures_closed_by_type_check
  check (closed_by_type in ('user', 'ai', 'visitor'));
