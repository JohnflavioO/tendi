-- Webchat com identidade assinada (ex.: suporte da Shopconect dentro do painel do lojista).
--
-- 1) Segredo de assinatura por widget, guardado só para o servidor (sem policy: nem o dono lê).
--    É mostrado uma única vez ao gerar; a rotação mantém o anterior válido por pouco tempo.
-- 2) Configuração de identidade do widget: exigir identidade assinada e origens permitidas.
-- 3) Tokens assinados de uso único: cada jti só passa uma vez.
-- 4) Conversa com trava human_allowed e o contexto de quem escreve (loja, plano, papel).
--    null = conversa comum (WhatsApp, chat anônimo): nada muda para elas.
--    false = só IA. Nenhum caminho põe a conversa na fila: o gatilho abaixo segura a passagem.

create table if not exists public.webchat_signing_secrets (
  widget_id uuid primary key references public.webchat_widgets(id) on delete cascade,
  secret text not null check (char_length(secret) >= 43),
  previous_secret text,
  previous_valid_until timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  rotated_at timestamptz not null default now()
);
alter table public.webchat_signing_secrets enable row level security;
revoke all on public.webchat_signing_secrets from authenticated, anon;
-- Sem policy de propósito: só a chave de serviço (servidor do TendiDesk) lê e grava.

alter table public.webchat_widgets
  add column if not exists require_signed_identity boolean not null default false,
  add column if not exists allowed_origins text[] not null default '{}';

create table if not exists public.webchat_signed_nonces (
  jti text primary key check (char_length(jti) between 16 and 100),
  widget_id uuid not null references public.webchat_widgets(id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz not null default now()
);
create index if not exists webchat_signed_nonces_expires_idx on public.webchat_signed_nonces(expires_at);
alter table public.webchat_signed_nonces enable row level security;
revoke all on public.webchat_signed_nonces from authenticated, anon;

alter table public.conversations
  add column if not exists human_allowed boolean,
  add column if not exists support_context jsonb;

comment on column public.conversations.human_allowed is
  'null: conversa comum. true: pode ir para atendente. false: só IA; o gatilho conversations_hold_handoff impede a fila.';

-- Mensagem de orientação quando a conversa não pode ir para atendente.
create or replace function private.webchat_no_human_reply(p_conversation_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_conv record;
  v_text text;
begin
  select id, organization_id, support_context into v_conv from public.conversations where id = p_conversation_id;
  if not found then return; end if;
  v_text := coalesce(nullif(trim(v_conv.support_context ->> 'async_channel'), ''),
    'Registramos a sua dúvida. A nossa equipe responde pelo canal de suporte informado no seu painel.');
  insert into public.messages (organization_id, conversation_id, direction, message_type, body, delivery_status, provider, sent_at, payload)
  values (v_conv.organization_id, v_conv.id, 'internal', 'text',
    'Dúvida registrada sem atendente (plano sem atendimento humano no chat). Motivo: ' || coalesce(p_reason, 'pedido de atendente') || '.',
    'sent', 'webchat', now(), jsonb_build_object('source', 'webchat', 'event', 'no_human_hold', 'reason', p_reason));
  insert into public.messages (organization_id, conversation_id, direction, message_type, body, delivery_status, provider, sent_at, payload)
  values (v_conv.organization_id, v_conv.id, 'outbound', 'text', v_text,
    'sent', 'webchat', now(), jsonb_build_object('source', 'webchat', 'event', 'no_human_reply', 'reason', p_reason));
end;
$$;
revoke all on function private.webchat_no_human_reply(uuid, text) from public, anon, authenticated;

-- Trava única: qualquer caminho que tente pôr em 'handoff' uma conversa com human_allowed = false
-- (botão, pedido do modelo, limite diário ou mensal, falha) fica com a IA e recebe a orientação.
-- Conversa que já estava com atendente (ex.: antes de um downgrade) segue até terminar.
create or replace function private.conversations_hold_handoff()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.human_allowed is distinct from false or new.ai_mode is distinct from 'handoff' then
    return new;
  end if;
  if tg_op = 'UPDATE' and (old.ai_mode = 'handoff' or old.assigned_to is not null) then
    return new; -- já estava com a equipe: termina com o atendente
  end if;
  new.ai_mode := 'on';
  if tg_op = 'UPDATE' then
    new.unread_count := old.unread_count;
    perform private.webchat_no_human_reply(new.id, 'handoff_bloqueado');
  end if;
  return new;
end;
$$;

drop trigger if exists conversations_hold_handoff on public.conversations;
create trigger conversations_hold_handoff before insert or update of ai_mode on public.conversations
  for each row execute function private.conversations_hold_handoff();

-- Chamada pelo servidor quando a IA falha numa conversa sem atendente: orienta em vez de silenciar.
create or replace function public.webchat_no_human_fallback(p_conversation_id uuid, p_reason text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from public.conversations where id = p_conversation_id and human_allowed = false) then
    return false;
  end if;
  perform private.webchat_no_human_reply(p_conversation_id, p_reason);
  return true;
end;
$$;
revoke all on function public.webchat_no_human_fallback(uuid, text) from public, anon, authenticated;
grant execute on function public.webchat_no_human_fallback(uuid, text) to service_role;
