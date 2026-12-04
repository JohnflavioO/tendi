-- Nota do cliente no encerramento com classificação.
--
-- Ao encerrar (pela equipe ou pelo agente de IA), o TendiDesk pergunta ao cliente, pelo mesmo canal,
-- a nota do atendimento de 1 a 5. A resposta fica no próprio encerramento, separada da nota da equipe,
-- e não reabre a conversa. Gravação só pelo servidor (chave de serviço); a leitura segue a regra da tabela.

alter table public.conversation_closures
  add column if not exists survey_sent_at timestamptz,
  add column if not exists customer_rating smallint check (customer_rating is null or customer_rating between 1 and 5),
  add column if not exists customer_rated_at timestamptz;

-- Pesquisas esperando resposta (o webhook procura por conversa).
create index if not exists conversation_closures_pending_survey_idx on public.conversation_closures(conversation_id, survey_sent_at desc)
  where survey_sent_at is not null and customer_rating is null;
