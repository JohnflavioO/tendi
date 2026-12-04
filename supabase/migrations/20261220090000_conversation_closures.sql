-- Encerramento de atendimento com classificação (opcional, desligado por padrão).
--
-- Ligado em Configurações, o "Encerrar atendimento" do Inbox abre uma janela com motivo, nota de 1 a 5
-- e comentário. O agente de IA também encerra com motivo quando conclui sozinho. Cada encerramento
-- fica em conversation_closures (base do relatório) e como registro no histórico da conversa.
-- Desligado, nada muda: a conversa fecha como antes, sem janela e sem classificação.

-- 1) A opção da empresa ------------------------------------------------------------------------------
alter table public.organizations
  add column if not exists closure_classification_enabled boolean not null default false;

-- 2) Encerramentos -----------------------------------------------------------------------------------
create table if not exists public.conversation_closures (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  reason text not null check (reason in ('resolved', 'sale', 'appointment', 'support', 'other')),
  rating smallint check (rating is null or rating between 1 and 5),
  comment text check (comment is null or char_length(comment) <= 1000),
  -- Quem encerrou: alguém da equipe ('user', com closed_by) ou o agente de IA ('ai').
  closed_by_type text not null check (closed_by_type in ('user', 'ai')),
  closed_by uuid references auth.users(id) on delete set null,
  closed_by_name text not null check (char_length(closed_by_name) between 1 and 120),
  created_at timestamptz not null default now()
);
create index if not exists conversation_closures_org_created_idx on public.conversation_closures(organization_id, created_at desc);
create index if not exists conversation_closures_conversation_idx on public.conversation_closures(conversation_id);
create index if not exists conversation_closures_closed_by_idx on public.conversation_closures(closed_by);
alter table public.conversation_closures enable row level security;

-- Leitura: membros da empresa. Gravação: só pela função abaixo (equipe) ou pelo servidor (IA, chave de serviço).
drop policy if exists conversation_closures_select on public.conversation_closures;
create policy conversation_closures_select on public.conversation_closures
  for select to authenticated using (private.has_org_role(organization_id));

-- Nome do motivo para o histórico (o mesmo texto da tela).
create or replace function private.closure_reason_label(p_reason text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_reason
    when 'resolved' then 'Resolvido'
    when 'sale' then 'Venda'
    when 'appointment' then 'Agendamento'
    when 'support' then 'Suporte'
    else 'Outro'
  end;
$$;

-- 3) Encerrar pela equipe: fecha a conversa, grava a classificação e deixa o registro no histórico ----
create or replace function public.close_conversation_with_classification(
  p_conversation_id uuid,
  p_reason text,
  p_rating smallint default null,
  p_comment text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_org uuid;
  v_status text;
  v_enabled boolean;
  v_name text;
  v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Entre na sua conta para encerrar o atendimento.' using errcode = '42501';
  end if;
  select c.organization_id, c.status into v_org, v_status
    from public.conversations c where c.id = p_conversation_id for update;
  if v_org is null or not private.has_org_role(v_org) then
    raise exception 'Conversa não encontrada.' using errcode = '42501';
  end if;
  if v_status = 'closed' then
    raise exception 'Este atendimento já foi encerrado.' using errcode = 'P0001';
  end if;
  select o.closure_classification_enabled into v_enabled from public.organizations o where o.id = v_org;
  if not coalesce(v_enabled, false) then
    raise exception 'O encerramento com classificação está desligado em Configurações.' using errcode = 'P0001';
  end if;

  select left(coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(p.email), ''), 'Equipe'), 120) into v_name
    from public.profiles p where p.id = v_user;
  v_name := coalesce(v_name, 'Equipe');

  insert into public.conversation_closures (organization_id, conversation_id, reason, rating, comment, closed_by_type, closed_by, closed_by_name)
  values (v_org, p_conversation_id, p_reason, p_rating, v_comment, 'user', v_user, v_name)
  returning id into v_id;

  update public.conversations
    set status = 'closed', closed_at = now(), unread_count = 0
    where id = p_conversation_id;

  insert into public.messages (organization_id, conversation_id, direction, message_type, body, delivery_status, sender_id, payload)
  values (
    v_org, p_conversation_id, 'internal', 'system',
    'Atendimento encerrado por ' || v_name || ' · Motivo: ' || private.closure_reason_label(p_reason)
      || coalesce(' · Nota ' || p_rating || '/5', '')
      || coalesce(' · "' || v_comment || '"', ''),
    'sent', v_user,
    jsonb_build_object(
      'source', 'closure', 'kind', 'closure', 'closure_id', v_id, 'reason', p_reason, 'rating', p_rating,
      'comment', v_comment, 'closed_by_type', 'user', 'closed_by_name', v_name
    )
  );
  return v_id;
end;
$$;
revoke all on function public.close_conversation_with_classification(uuid, text, smallint, text) from public, anon;
grant execute on function public.close_conversation_with_classification(uuid, text, smallint, text) to authenticated;

-- 4) Ligar e desligar a opção: dono e administrador (ou a plataforma) ----------------------------------
create or replace function public.set_closure_classification(p_organization_id uuid, p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (private.is_platform_super_admin() or private.has_org_role(p_organization_id, array['owner', 'admin'])) then
    raise exception 'Só o dono ou um administrador pode mudar esta opção.' using errcode = '42501';
  end if;
  update public.organizations set closure_classification_enabled = coalesce(p_enabled, false) where id = p_organization_id;
  return coalesce(p_enabled, false);
end;
$$;
revoke all on function public.set_closure_classification(uuid, boolean) from public, anon;
grant execute on function public.set_closure_classification(uuid, boolean) to authenticated;
