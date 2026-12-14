-- Acesso externo: aceite também pelo aviso no painel.
--
-- Quem já tem conta (inclusive com empresa própria) vê no painel os convites pendentes para o seu e-mail
-- confirmado e aceita ou recusa ali, sem depender do link do e-mail. As regras são as mesmas do aceite pelo
-- link: e-mail confirmado da sessão igual ao do convite, convite pendente e dentro do prazo, não ser membro,
-- vaga no plano. Aceitar ou recusar por qualquer caminho apaga o token, então o link do e-mail deixa de valer
-- (continua de uso único). A auditoria registra o caminho usado (details.via = 'panel').

-- Convites pendentes para o e-mail confirmado de quem está logado.
create or replace function public.my_pending_external_invites()
returns table(
  id uuid, organization_name text, inviter_name text, role text, duration_hours integer, reason text,
  invite_expires_at timestamptz, allow_campaigns boolean, allow_ai_training boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select g.id, o.name, coalesce(nullif(p.full_name, ''), split_part(iu.email, '@', 1)), g.role, g.duration_hours, g.reason,
         g.invite_expires_at, g.allow_campaigns, g.allow_ai_training
    from public.external_access_grants g
    join public.organizations o on o.id = g.organization_id
    join auth.users me on me.id = (select auth.uid()) and me.email_confirmed_at is not null
    left join auth.users iu on iu.id = g.granted_by
    left join public.profiles p on p.id = g.granted_by
   where g.grantee_email = lower(me.email)
     and g.accepted_at is null and g.declined_at is null and g.canceled_at is null and g.revoked_at is null
     and g.invite_expires_at > now()
     and not exists (select 1 from public.organization_memberships m where m.organization_id = g.organization_id and m.user_id = me.id and m.status in ('active', 'invited'))
   order by g.created_at desc;
$$;

-- Aceitar pelo painel.
create or replace function public.accept_external_access_from_panel(p_grant_id uuid)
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
  if v_confirmed is null then
    raise exception 'Confirme seu e-mail antes de aceitar o convite.' using errcode = '42501';
  end if;
  select * into v_grant from public.external_access_grants g where g.id = p_grant_id for update;
  if not found or v_grant.grantee_email <> v_email then
    raise exception 'Convite não encontrado.' using errcode = '42501';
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
  insert into public.external_access_events (grant_id, organization_id, event, actor_id, role, details, ip)
  values (v_grant.id, v_grant.organization_id, 'accepted', (select auth.uid()), v_grant.role, jsonb_build_object('via', 'panel'), private.request_ip());
  return query select v_grant.organization_id, v_until;
end;
$$;

-- Recusar pelo painel.
create or replace function public.decline_external_access_from_panel(p_grant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_grant public.external_access_grants%rowtype;
begin
  select * into v_grant from public.external_access_grants g
   where g.id = p_grant_id
     and g.grantee_email = (select lower(u.email) from auth.users u where u.id = (select auth.uid()) and u.email_confirmed_at is not null)
   for update;
  if not found or v_grant.accepted_at is not null or v_grant.declined_at is not null or v_grant.canceled_at is not null or v_grant.revoked_at is not null then
    raise exception 'Convite não encontrado.';
  end if;
  update public.external_access_grants set declined_at = now(), token_hash = null where id = v_grant.id;
  insert into public.external_access_events (grant_id, organization_id, event, actor_id, role, details, ip)
  values (v_grant.id, v_grant.organization_id, 'declined', (select auth.uid()), v_grant.role, jsonb_build_object('via', 'panel'), private.request_ip());
end;
$$;

revoke all on function public.my_pending_external_invites() from public, anon;
revoke all on function public.accept_external_access_from_panel(uuid) from public, anon;
revoke all on function public.decline_external_access_from_panel(uuid) from public, anon;
grant execute on function public.my_pending_external_invites() to authenticated;
grant execute on function public.accept_external_access_from_panel(uuid) to authenticated;
grant execute on function public.decline_external_access_from_panel(uuid) to authenticated;
