-- Acesso externo por convite com validade.
--
-- Uma conta TendiDesk de fora da empresa (agência, consultor, quem cobre férias) trabalha no workspace
-- por tempo limitado:
--   1. O dono ou um administrador concede: e-mail, papel (admin, gerente ou atendente — nunca dono),
--      validade (24 h, 7 ou 30 dias) e motivo opcional. O dono concede administrador; o administrador só
--      gerente ou atendente. Nunca para quem já é membro da empresa, nem para si mesmo.
--   2. A pessoa aceita na própria conta, pelo link do e-mail: token de uso único (reenviar gera outro e
--      invalida o anterior) e o e-mail confirmado da sessão tem de ser o do convite. Sem aceite, sem acesso.
--      O convite vence em 7 dias.
--   3. O acesso começa no aceite e cai sozinho na validade. Revogar corta na hora. Renovar é uma nova
--      concessão, com novo aceite.
--
-- Recurso do plano Pro para cima. Limite de acessos ATIVOS ao mesmo tempo: Pro 5, Business 10; Start 0.
-- Pendentes, vencidos e revogados não contam. O limite é conferido ao conceder e ao aceitar, nunca no meio
-- de um acesso: num downgrade, quem já está ativo vai até o fim do prazo, e novos convites e renovações
-- só voltam quando houver vaga (no Start, nunca).
--
-- O acesso externo entra em private.has_org_role, então vale pelas mesmas regras dos membros. O que é só
-- de membro é barrado por políticas RESTRICTIVE e pelas rotas do servidor, que só aceitam vínculo:
-- Time, cobrança, canais, integrações, exclusão da empresa, código de suporte, novos acessos externos,
-- exclusão de contatos e conversas. Disparo de campanha e treino do Agente de IA (prompt e base de
-- conhecimento) só com liberação expressa do dono naquele acesso.
-- Tudo fica registrado em external_access_events.
--
-- O código de suporte (support_access_grants) não muda e não é usado aqui.

-- Limite por plano --------------------------------------------------------------------------------------
alter table public.subscription_plans add column if not exists max_external_access integer not null default 0 check (max_external_access >= 0);
update public.subscription_plans set max_external_access = 0 where code = 'tendi_start';
update public.subscription_plans set max_external_access = 5 where code = 'tendi_pro';
update public.subscription_plans set max_external_access = 10 where code = 'tendi_business';

-- Concessões ---------------------------------------------------------------------------------------------
create table if not exists public.external_access_grants (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  grantee_email text not null check (grantee_email = lower(trim(grantee_email)) and grantee_email like '%_@_%'),
  grantee_user_id uuid references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'manager', 'agent')),
  duration_hours integer not null check (duration_hours in (24, 168, 720)),
  reason text check (reason is null or char_length(reason) <= 300),
  -- Liberações expressas do dono só neste acesso (padrão: bloqueado).
  allow_campaigns boolean not null default false,
  allow_ai_training boolean not null default false,
  -- Resumo (SHA-256) do token do link do e-mail. Some no aceite (uso único) e muda a cada reenvio.
  token_hash text,
  granted_by uuid references auth.users(id) on delete set null,
  renewed_from uuid references public.external_access_grants(id) on delete set null,
  created_at timestamptz not null default now(),
  invite_expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  access_starts_at timestamptz,
  access_expires_at timestamptz,
  declined_at timestamptz,
  canceled_at timestamptz,
  canceled_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  check ((accepted_at is null) = (access_expires_at is null))
);
create index if not exists external_access_grants_org_idx on public.external_access_grants(organization_id, created_at desc);
create index if not exists external_access_grants_email_idx on public.external_access_grants(grantee_email) where accepted_at is null;
create index if not exists external_access_grants_active_idx on public.external_access_grants(grantee_user_id, organization_id) where revoked_at is null and accepted_at is not null;
create index if not exists external_access_grants_granted_by_idx on public.external_access_grants(granted_by);
create index if not exists external_access_grants_renewed_from_idx on public.external_access_grants(renewed_from);
create index if not exists external_access_grants_canceled_by_idx on public.external_access_grants(canceled_by);
create index if not exists external_access_grants_revoked_by_idx on public.external_access_grants(revoked_by);
alter table public.external_access_grants enable row level security;

-- Auditoria (só inserção, sempre pelas funções abaixo) ----------------------------------------------------
create table if not exists public.external_access_events (
  id bigint generated always as identity primary key,
  grant_id uuid not null references public.external_access_grants(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  event text not null check (event in ('granted', 'resent', 'accepted', 'declined', 'canceled', 'invite_expired', 'access_expired', 'revoked', 'entered')),
  actor_id uuid references auth.users(id) on delete set null,
  role text,
  -- Ex.: liberações do dono na concessão ({"campaigns": true, "ai_training": false}).
  details jsonb,
  ip text,
  created_at timestamptz not null default now()
);
create index if not exists external_access_events_grant_idx on public.external_access_events(grant_id, created_at);
create index if not exists external_access_events_org_idx on public.external_access_events(organization_id, created_at desc);
create index if not exists external_access_events_actor_idx on public.external_access_events(actor_id);
alter table public.external_access_events enable row level security;

-- Funções de acesso -------------------------------------------------------------------------------------

-- A pessoa tem um acesso externo ativo nesta empresa, com um destes papéis?
create or replace function private.has_external_access(target_org uuid, allowed_roles text[] default array['owner', 'admin', 'manager', 'agent'])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.external_access_grants g
    where g.organization_id = target_org
      and g.grantee_user_id = (select auth.uid())
      and g.accepted_at is not null
      and g.revoked_at is null
      and g.access_expires_at > now()
      and g.role = any(allowed_roles)
  );
$$;

-- Liberação expressa do dono no acesso externo ativo: 'campaigns' ou 'ai_training'.
create or replace function private.has_external_permission(target_org uuid, permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.external_access_grants g
    where g.organization_id = target_org
      and g.grantee_user_id = (select auth.uid())
      and g.accepted_at is not null and g.revoked_at is null and g.access_expires_at > now()
      and case permission when 'campaigns' then g.allow_campaigns when 'ai_training' then g.allow_ai_training else false end
  );
$$;

-- Vínculo real, suporte autorizado ou Super Admin: quem NÃO é só acesso externo.
create or replace function private.is_org_insider(target_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_org_member(target_org) or private.has_support_access(target_org) or private.is_platform_super_admin();
$$;

-- Papel na empresa: vínculo ativo, acesso de suporte autorizado (vale como dono) ou acesso externo ativo.
create or replace function private.has_org_role(
  target_org uuid,
  allowed_roles text[] default array['owner', 'admin', 'manager', 'agent']
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_org_member(target_org, allowed_roles)
      or private.has_support_access(target_org)
      or private.has_external_access(target_org, allowed_roles);
$$;

-- Limite de acessos externos ativos ao mesmo tempo, pelo plano atual. Sem plano: 0 (recurso do Pro para cima).
create or replace function private.external_access_limit(target_org uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.max_external_access from public.organizations o join public.subscription_plans p on p.code = o.plan_code where o.id = target_org),
    0
  );
$$;

create or replace function private.external_access_active_count(target_org uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.external_access_grants g
   where g.organization_id = target_org and g.accepted_at is not null and g.revoked_at is null and g.access_expires_at > now();
$$;

-- Mensagem do limite (concessão e aceite).
create or replace function private.assert_external_access_slot(target_org uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := private.external_access_limit(target_org);
begin
  if v_limit = 0 then
    raise exception 'Acesso externo está disponível a partir do plano Pro.' using errcode = 'P0001', hint = 'upgrade';
  end if;
  if private.external_access_active_count(target_org) >= v_limit then
    raise exception 'Limite de % acessos externos ativos do plano atingido. Revogue um acesso ou espere um vencer.', v_limit using errcode = 'P0001', hint = 'limit';
  end if;
end;
$$;

-- Token novo do link do convite (texto só sai uma vez; no banco fica o resumo).
create or replace function private.new_external_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select encode(extensions.gen_random_bytes(24), 'hex');
$$;

-- IP de quem chamou (cabeçalho repassado pela API do Supabase), para a auditoria.
create or replace function private.request_ip()
returns text
language sql
stable
set search_path = ''
as $$
  select nullif(split_part(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ''), ',', 1), '');
$$;

-- Registra os vencimentos que ainda não estão na auditoria, com a hora em que de fato venceram.
create or replace function private.record_external_expirations(target_org uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.external_access_events (grant_id, organization_id, event, role, created_at)
  select g.id, g.organization_id, 'invite_expired', g.role, g.invite_expires_at
    from public.external_access_grants g
   where g.organization_id = target_org and g.accepted_at is null and g.declined_at is null and g.canceled_at is null
     and g.invite_expires_at <= now()
     and not exists (select 1 from public.external_access_events e where e.grant_id = g.id and e.event = 'invite_expired');
  insert into public.external_access_events (grant_id, organization_id, event, actor_id, role, created_at)
  select g.id, g.organization_id, 'access_expired', g.grantee_user_id, g.role, g.access_expires_at
    from public.external_access_grants g
   where g.organization_id = target_org and g.accepted_at is not null and g.revoked_at is null
     and g.access_expires_at <= now()
     and not exists (select 1 from public.external_access_events e where e.grant_id = g.id and e.event = 'access_expired');
$$;

-- Quem vê: dono e administrador da empresa (só membros) e a própria pessoa que aceitou. O resumo do token não sai.
drop policy if exists external_access_grants_select on public.external_access_grants;
create policy external_access_grants_select on public.external_access_grants
  for select to authenticated
  using (private.is_org_member(organization_id, array['owner', 'admin']) or grantee_user_id = (select auth.uid()) or private.is_platform_super_admin());

drop policy if exists external_access_events_select on public.external_access_events;
create policy external_access_events_select on public.external_access_events
  for select to authenticated
  using (private.is_org_member(organization_id, array['owner', 'admin']) or private.is_platform_super_admin());

revoke all on public.external_access_grants from authenticated, anon;
revoke all on public.external_access_events from authenticated, anon;
grant select (id, organization_id, grantee_email, grantee_user_id, role, duration_hours, reason, allow_campaigns, allow_ai_training,
  granted_by, renewed_from, created_at, invite_expires_at, accepted_at, access_starts_at, access_expires_at, declined_at,
  canceled_at, canceled_by, revoked_at, revoked_by) on public.external_access_grants to authenticated;
grant select on public.external_access_events to authenticated;

-- Ações --------------------------------------------------------------------------------------------------

-- Conceder (ou renovar, com p_renewed_from). Retorna a concessão e o token do link (só desta vez).
create or replace function public.grant_external_access(
  p_organization_id uuid,
  p_email text,
  p_role text,
  p_duration_hours integer,
  p_reason text default null,
  p_renewed_from uuid default null,
  p_allow_campaigns boolean default false,
  p_allow_ai_training boolean default false
)
returns table(id uuid, token text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_is_owner boolean := private.is_org_member(p_organization_id, array['owner']);
  v_token text := private.new_external_token();
  v_id uuid;
begin
  if not private.is_org_member(p_organization_id, array['owner', 'admin']) then
    raise exception 'Somente o dono ou um administrador da empresa concede acesso externo.' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Informe um e-mail válido.';
  end if;
  if v_email = (select lower(u.email) from auth.users u where u.id = (select auth.uid())) then
    raise exception 'Você não pode conceder acesso externo a si mesmo.';
  end if;
  if p_role is null or p_role not in ('admin', 'manager', 'agent') then
    raise exception 'Papel inválido. O acesso externo pode ser administrador, gerente ou atendente.';
  end if;
  if p_role = 'admin' and not v_is_owner then
    raise exception 'Somente o dono concede acesso externo de administrador.' using errcode = '42501';
  end if;
  if (coalesce(p_allow_campaigns, false) or coalesce(p_allow_ai_training, false)) and not v_is_owner then
    raise exception 'Somente o dono libera campanhas ou o treino do Agente de IA para um acesso externo.' using errcode = '42501';
  end if;
  if p_duration_hours is null or p_duration_hours not in (24, 168, 720) then
    raise exception 'A validade deve ser de 24 horas, 7 dias ou 30 dias.';
  end if;
  if exists (
    select 1 from public.organization_memberships m join auth.users u on u.id = m.user_id
     where m.organization_id = p_organization_id and lower(u.email) = v_email and m.status in ('active', 'invited')
  ) then
    raise exception 'Esta pessoa já faz parte da equipe da empresa.';
  end if;
  if exists (
    select 1 from public.external_access_grants g
     where g.organization_id = p_organization_id and g.grantee_email = v_email and g.revoked_at is null
       and ((g.accepted_at is null and g.declined_at is null and g.canceled_at is null and g.invite_expires_at > now())
         or (g.accepted_at is not null and g.access_expires_at > now()))
  ) then
    raise exception 'Já existe um convite pendente ou um acesso ativo para este e-mail.';
  end if;
  perform private.assert_external_access_slot(p_organization_id);
  if p_renewed_from is not null and not exists (
    select 1 from public.external_access_grants g where g.id = p_renewed_from and g.organization_id = p_organization_id
  ) then
    raise exception 'Concessão de origem não encontrada.';
  end if;

  insert into public.external_access_grants (organization_id, grantee_email, role, duration_hours, reason, granted_by, renewed_from,
    allow_campaigns, allow_ai_training, token_hash)
  values (p_organization_id, v_email, p_role, p_duration_hours, nullif(trim(coalesce(p_reason, '')), ''), (select auth.uid()), p_renewed_from,
    coalesce(p_allow_campaigns, false), coalesce(p_allow_ai_training, false), encode(extensions.digest(v_token, 'sha256'), 'hex'))
  returning external_access_grants.id into v_id;

  insert into public.external_access_events (grant_id, organization_id, event, actor_id, role, details, ip)
  values (v_id, p_organization_id, 'granted', (select auth.uid()), p_role,
    jsonb_build_object('duration_hours', p_duration_hours, 'campaigns', coalesce(p_allow_campaigns, false),
      'ai_training', coalesce(p_allow_ai_training, false), 'renewed_from', p_renewed_from),
    private.request_ip());
  return query select v_id, v_token;
end;
$$;

-- Reenviar: gera um token novo (o link anterior deixa de valer) e registra na auditoria.
create or replace function public.resend_external_access(p_grant_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_grant public.external_access_grants%rowtype;
  v_token text := private.new_external_token();
begin
  select * into v_grant from public.external_access_grants where external_access_grants.id = p_grant_id for update;
  if not found or not private.is_org_member(v_grant.organization_id, array['owner', 'admin']) then
    raise exception 'Convite não encontrado.' using errcode = '42501';
  end if;
  if v_grant.accepted_at is not null or v_grant.declined_at is not null or v_grant.canceled_at is not null or v_grant.invite_expires_at <= now() then
    raise exception 'Só é possível reenviar um convite pendente.';
  end if;
  update public.external_access_grants set token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex') where external_access_grants.id = v_grant.id;
  insert into public.external_access_events (grant_id, organization_id, event, actor_id, role, ip)
  values (v_grant.id, v_grant.organization_id, 'resent', (select auth.uid()), v_grant.role, private.request_ip());
  return v_token;
end;
$$;

-- Revogar um acesso ativo (corta na hora) ou cancelar um convite pendente.
create or replace function public.revoke_external_access(p_grant_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_grant public.external_access_grants%rowtype;
begin
  select * into v_grant from public.external_access_grants where id = p_grant_id for update;
  if not found or not private.is_org_member(v_grant.organization_id, array['owner', 'admin']) then
    raise exception 'Acesso não encontrado.' using errcode = '42501';
  end if;
  if v_grant.revoked_at is not null or v_grant.canceled_at is not null or v_grant.declined_at is not null then
    raise exception 'Este acesso já foi encerrado.';
  end if;
  if v_grant.accepted_at is null then
    update public.external_access_grants set canceled_at = now(), canceled_by = (select auth.uid()), token_hash = null where id = v_grant.id;
    insert into public.external_access_events (grant_id, organization_id, event, actor_id, role, ip)
    values (v_grant.id, v_grant.organization_id, 'canceled', (select auth.uid()), v_grant.role, private.request_ip());
    return 'canceled';
  end if;
  if v_grant.access_expires_at <= now() then
    raise exception 'Este acesso já venceu.';
  end if;
  update public.external_access_grants set revoked_at = now(), revoked_by = (select auth.uid()) where id = v_grant.id;
  insert into public.external_access_events (grant_id, organization_id, event, actor_id, role, ip)
  values (v_grant.id, v_grant.organization_id, 'revoked', (select auth.uid()), v_grant.role, private.request_ip());
  return 'revoked';
end;
$$;

-- Convite do link: dados para a tela de aceite (o token precisa ser o atual e o convite estar pendente).
-- Mostra se o e-mail do convite é o da conta logada, para a tela pedir a troca de conta.
create or replace function public.external_invite_by_token(p_token text)
returns table(
  id uuid, organization_name text, inviter_name text, role text, duration_hours integer, reason text,
  invite_expires_at timestamptz, allow_campaigns boolean, allow_ai_training boolean, email_matches boolean, email_hint text
)
language sql
stable
security definer
set search_path = ''
as $$
  select g.id, o.name, coalesce(nullif(p.full_name, ''), split_part(iu.email, '@', 1)), g.role, g.duration_hours, g.reason,
         g.invite_expires_at, g.allow_campaigns, g.allow_ai_training,
         g.grantee_email = (select lower(u.email) from auth.users u where u.id = (select auth.uid())),
         regexp_replace(g.grantee_email, '^(.).*(@.*)$', '\1***\2')
    from public.external_access_grants g
    join public.organizations o on o.id = g.organization_id
    left join auth.users iu on iu.id = g.granted_by
    left join public.profiles p on p.id = g.granted_by
   where g.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
     and g.accepted_at is null and g.declined_at is null and g.canceled_at is null and g.revoked_at is null
     and g.invite_expires_at > now();
$$;

-- Aceitar pelo link: token atual (uso único) + e-mail confirmado da sessão igual ao do convite.
create or replace function public.accept_external_access(p_token text)
returns table(organization_id uuid, access_expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_grant public.external_access_grants%rowtype;
  v_email text;
  v_confirmed timestamptz;
  v_until timestamptz;
begin
  select lower(u.email), u.email_confirmed_at into v_email, v_confirmed from auth.users u where u.id = (select auth.uid());
  if v_email is null then
    raise exception 'Entre na sua conta para aceitar o convite.' using errcode = '42501';
  end if;
  select * into v_grant from public.external_access_grants g
   where g.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
   for update;
  if not found then
    raise exception 'Link de convite inválido ou já usado. Peça para a empresa reenviar o convite.';
  end if;
  if v_grant.grantee_email <> v_email then
    raise exception 'Este convite foi enviado para outro e-mail. Entre com a conta convidada para aceitar.' using errcode = '42501';
  end if;
  if v_confirmed is null then
    raise exception 'Confirme seu e-mail antes de aceitar o convite.' using errcode = '42501';
  end if;
  if v_grant.accepted_at is not null or v_grant.declined_at is not null or v_grant.canceled_at is not null or v_grant.revoked_at is not null then
    raise exception 'Este convite não está mais disponível.';
  end if;
  if v_grant.invite_expires_at <= now() then
    raise exception 'Este convite venceu. Peça um novo à empresa.';
  end if;
  if exists (select 1 from public.organization_memberships m where m.organization_id = v_grant.organization_id and m.user_id = (select auth.uid()) and m.status in ('active', 'invited')) then
    raise exception 'Você já faz parte da equipe desta empresa.';
  end if;
  perform private.assert_external_access_slot(v_grant.organization_id);

  v_until := now() + make_interval(hours => v_grant.duration_hours);
  update public.external_access_grants g
     set grantee_user_id = (select auth.uid()), accepted_at = now(), access_starts_at = now(), access_expires_at = v_until, token_hash = null
   where g.id = v_grant.id;
  insert into public.external_access_events (grant_id, organization_id, event, actor_id, role, ip)
  values (v_grant.id, v_grant.organization_id, 'accepted', (select auth.uid()), v_grant.role, private.request_ip());
  return query select v_grant.organization_id, v_until;
end;
$$;

create or replace function public.decline_external_access(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_grant public.external_access_grants%rowtype;
begin
  select * into v_grant from public.external_access_grants g
   where g.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
     and g.grantee_email = (select lower(u.email) from auth.users u where u.id = (select auth.uid()))
   for update;
  if not found or v_grant.accepted_at is not null or v_grant.declined_at is not null or v_grant.canceled_at is not null then
    raise exception 'Convite não encontrado.';
  end if;
  update public.external_access_grants set declined_at = now(), token_hash = null where id = v_grant.id;
  insert into public.external_access_events (grant_id, organization_id, event, actor_id, role, ip)
  values (v_grant.id, v_grant.organization_id, 'declined', (select auth.uid()), v_grant.role, private.request_ip());
end;
$$;

-- Há convite pendente para o e-mail desta conta? (só para levar quem não tem empresa à tela certa)
create or replace function public.has_pending_external_invite()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.external_access_grants g
     where g.grantee_email = (select lower(u.email) from auth.users u where u.id = (select auth.uid()))
       and g.accepted_at is null and g.declined_at is null and g.canceled_at is null and g.revoked_at is null
       and g.invite_expires_at > now()
  );
$$;

-- Entrada no workspace (no máximo um registro a cada 30 minutos por concessão).
create or replace function public.log_external_access_entry(p_organization_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_grant public.external_access_grants%rowtype;
begin
  if private.is_org_member(p_organization_id) then return; end if;
  select * into v_grant from public.external_access_grants g
   where g.organization_id = p_organization_id and g.grantee_user_id = (select auth.uid())
     and g.accepted_at is not null and g.revoked_at is null and g.access_expires_at > now()
   order by g.accepted_at desc limit 1;
  if not found then return; end if;
  if exists (select 1 from public.external_access_events e where e.grant_id = v_grant.id and e.event = 'entered' and e.created_at > now() - interval '30 minutes') then
    return;
  end if;
  insert into public.external_access_events (grant_id, organization_id, event, actor_id, role, ip)
  values (v_grant.id, p_organization_id, 'entered', (select auth.uid()), v_grant.role, private.request_ip());
end;
$$;

-- Painel do dono/admin: concessões com situação, nomes, liberações e limite do plano.
create or replace function public.list_external_access(p_organization_id uuid)
returns table(
  id uuid, grantee_email text, grantee_name text, role text, duration_hours integer, reason text, status text,
  allow_campaigns boolean, allow_ai_training boolean,
  granted_by_name text, created_at timestamptz, invite_expires_at timestamptz, accepted_at timestamptz,
  access_expires_at timestamptz, ended_at timestamptz, ended_by_name text, renewed_from uuid
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_org_member(p_organization_id, array['owner', 'admin']) then
    raise exception 'Somente o dono ou um administrador vê os acessos externos.' using errcode = '42501';
  end if;
  perform private.record_external_expirations(p_organization_id);
  return query
    select g.id, g.grantee_email, nullif(gp.full_name, ''), g.role, g.duration_hours, g.reason,
           case
             when g.revoked_at is not null then 'revoked'
             when g.canceled_at is not null then 'canceled'
             when g.declined_at is not null then 'declined'
             when g.accepted_at is not null and g.access_expires_at > now() then 'active'
             when g.accepted_at is not null then 'expired'
             when g.invite_expires_at > now() then 'pending'
             else 'invite_expired'
           end,
           g.allow_campaigns, g.allow_ai_training,
           coalesce(nullif(bp.full_name, ''), split_part(bu.email, '@', 1)), g.created_at, g.invite_expires_at, g.accepted_at,
           g.access_expires_at,
           coalesce(g.revoked_at, g.canceled_at, g.declined_at),
           coalesce(nullif(ep.full_name, ''), split_part(eu.email, '@', 1)),
           g.renewed_from
      from public.external_access_grants g
      left join public.profiles gp on gp.id = g.grantee_user_id
      left join auth.users bu on bu.id = g.granted_by
      left join public.profiles bp on bp.id = g.granted_by
      left join auth.users eu on eu.id = coalesce(g.revoked_by, g.canceled_by)
      left join public.profiles ep on ep.id = coalesce(g.revoked_by, g.canceled_by)
     where g.organization_id = p_organization_id
     order by g.created_at desc;
end;
$$;

-- Limite do plano para a tela (ativos agora e máximo; 0 = plano sem o recurso).
create or replace function public.external_access_quota(p_organization_id uuid)
returns table(active_count integer, access_limit integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_org_member(p_organization_id, array['owner', 'admin']) then
    raise exception 'Somente o dono ou um administrador vê os acessos externos.' using errcode = '42501';
  end if;
  return query select private.external_access_active_count(p_organization_id), private.external_access_limit(p_organization_id);
end;
$$;

-- Histórico de uma concessão (auditoria).
create or replace function public.external_access_history(p_grant_id uuid)
returns table(event text, actor_name text, role text, details jsonb, ip text, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  select g.organization_id into v_org from public.external_access_grants g where g.id = p_grant_id;
  if v_org is null or not private.is_org_member(v_org, array['owner', 'admin']) then
    raise exception 'Acesso não encontrado.' using errcode = '42501';
  end if;
  perform private.record_external_expirations(v_org);
  return query
    select e.event, coalesce(nullif(p.full_name, ''), split_part(u.email, '@', 1)), e.role, e.details, e.ip, e.created_at
      from public.external_access_events e
      left join auth.users u on u.id = e.actor_id
      left join public.profiles p on p.id = e.actor_id
     where e.grant_id = p_grant_id
     order by e.created_at;
end;
$$;

-- Quem está logado entra nesta empresa só com acesso externo? (rotas do servidor e telas)
create or replace function public.my_external_access(p_organization_id uuid)
returns table(role text, access_expires_at timestamptz, allow_campaigns boolean, allow_ai_training boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select g.role, g.access_expires_at, g.allow_campaigns, g.allow_ai_training
    from public.external_access_grants g
   where g.organization_id = p_organization_id and g.grantee_user_id = (select auth.uid())
     and g.accepted_at is not null and g.revoked_at is null and g.access_expires_at > now()
     and not private.is_org_member(p_organization_id)
   order by g.accepted_at desc limit 1;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'grant_external_access(uuid, text, text, integer, text, uuid, boolean, boolean)', 'resend_external_access(uuid)',
    'revoke_external_access(uuid)', 'external_invite_by_token(text)', 'accept_external_access(text)',
    'decline_external_access(text)', 'has_pending_external_invite()', 'log_external_access_entry(uuid)',
    'list_external_access(uuid)', 'external_access_quota(uuid)', 'external_access_history(uuid)', 'my_external_access(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;

-- Áreas só de membros -----------------------------------------------------------------------------------
-- Políticas RESTRICTIVE: somam-se às existentes e barram quem só tem acesso externo.
do $$
declare
  t text;
begin
  -- Tudo (inclusive leitura): cobrança, troca de plano e aprovação do WhatsApp oficial.
  -- (O segredo da identidade assinada do webchat já é fechado para o app: só o servidor lê.)
  foreach t in array array['billing_subscriptions', 'billing_checkouts', 'billing_integrations', 'organization_plan_changes', 'whatsapp_official_approvals'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists %I on public.%I', t || '_insiders_only', t);
      execute format('create policy %I on public.%I as restrictive for all to authenticated using (private.is_org_insider(organization_id)) with check (private.is_org_insider(organization_id))', t || '_insiders_only', t);
    end if;
  end loop;

  -- Escrita só de membros: canais (ver o status continua liberado) e Time.
  foreach t in array array['channel_connections', 'organization_memberships'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists %I on public.%I', t || '_insiders_insert', t);
      execute format('drop policy if exists %I on public.%I', t || '_insiders_update', t);
      execute format('drop policy if exists %I on public.%I', t || '_insiders_delete', t);
      execute format('create policy %I on public.%I as restrictive for insert to authenticated with check (private.is_org_insider(organization_id))', t || '_insiders_insert', t);
      execute format('create policy %I on public.%I as restrictive for update to authenticated using (private.is_org_insider(organization_id)) with check (private.is_org_insider(organization_id))', t || '_insiders_update', t);
      execute format('create policy %I on public.%I as restrictive for delete to authenticated using (private.is_org_insider(organization_id))', t || '_insiders_delete', t);
    end if;
  end loop;

  -- Acesso externo nunca exclui contatos, conversas ou mensagens.
  foreach t in array array['contacts', 'conversations', 'messages'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists %I on public.%I', t || '_insiders_delete', t);
      execute format('create policy %I on public.%I as restrictive for delete to authenticated using (private.is_org_insider(organization_id))', t || '_insiders_delete', t);
    end if;
  end loop;

  -- Campanhas e treino do Agente de IA: membros, ou acesso externo com liberação expressa do dono.
  foreach t in array array['campaigns', 'campaign_recipients'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists %I on public.%I', t || '_external_insert', t);
      execute format('drop policy if exists %I on public.%I', t || '_external_update', t);
      execute format('drop policy if exists %I on public.%I', t || '_external_delete', t);
      execute format('create policy %I on public.%I as restrictive for insert to authenticated with check (private.is_org_insider(organization_id) or private.has_external_permission(organization_id, %L))', t || '_external_insert', t, 'campaigns');
      execute format('create policy %I on public.%I as restrictive for update to authenticated using (private.is_org_insider(organization_id) or private.has_external_permission(organization_id, %L))', t || '_external_update', t, 'campaigns');
      execute format('create policy %I on public.%I as restrictive for delete to authenticated using (private.is_org_insider(organization_id) or private.has_external_permission(organization_id, %L))', t || '_external_delete', t, 'campaigns');
    end if;
  end loop;
  foreach t in array array['ai_agents', 'ai_business_profiles', 'ai_knowledge_items'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists %I on public.%I', t || '_external_insert', t);
      execute format('drop policy if exists %I on public.%I', t || '_external_update', t);
      execute format('drop policy if exists %I on public.%I', t || '_external_delete', t);
      execute format('create policy %I on public.%I as restrictive for insert to authenticated with check (private.is_org_insider(organization_id) or private.has_external_permission(organization_id, %L))', t || '_external_insert', t, 'ai_training');
      execute format('create policy %I on public.%I as restrictive for update to authenticated using (private.is_org_insider(organization_id) or private.has_external_permission(organization_id, %L))', t || '_external_update', t, 'ai_training');
      execute format('create policy %I on public.%I as restrictive for delete to authenticated using (private.is_org_insider(organization_id) or private.has_external_permission(organization_id, %L))', t || '_external_delete', t, 'ai_training');
    end if;
  end loop;
end;
$$;

-- Excluir a empresa: só membros.
drop policy if exists organizations_insiders_delete on public.organizations;
create policy organizations_insiders_delete on public.organizations
  as restrictive for delete to authenticated using (private.is_org_insider(id));

-- Exclusão de contatos, conversas e mensagens também por dentro de funções do banco (ex.: mesclar contatos,
-- que roda como security definer e não passa pelas políticas): acesso externo nunca exclui.
create or replace function private.block_external_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and not private.is_org_insider(old.organization_id)
     and private.has_external_access(old.organization_id) then
    raise exception 'Acesso externo não exclui contatos, conversas ou mensagens.' using errcode = '42501';
  end if;
  return old;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['contacts', 'conversations', 'messages'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists %I on public.%I', t || '_block_external_delete', t);
      execute format('create trigger %I before delete on public.%I for each row execute function private.block_external_delete()', t || '_block_external_delete', t);
    end if;
  end loop;
end;
$$;
