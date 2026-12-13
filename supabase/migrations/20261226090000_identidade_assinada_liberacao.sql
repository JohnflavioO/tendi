-- Identidade assinada no webchat só para contas liberadas pelo Super Admin (ex.: Shopconect).
-- Clientes atuais seguem com o webchat comum e não veem a seção.
--
-- 1) Liberação na conta, com quem liberou, quando e motivo. Só o Super Admin (ou o servidor) muda.
-- 2) Widget de conta sem liberação não liga require_signed_identity nem cadastra origens,
--    mesmo gravando direto no banco. Desligar sempre pode.
-- 3) Origens só exatas (https://host[:porta]); curinga é recusado.
-- 4) Segredo de assinatura só é gravado para widget de conta liberada.

alter table public.organizations
  add column if not exists signed_identity_enabled boolean not null default false,
  add column if not exists signed_identity_enabled_by uuid,
  add column if not exists signed_identity_enabled_at timestamptz,
  add column if not exists signed_identity_reason text;

create or replace function private.organizations_guard_signed_identity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.signed_identity_enabled is not distinct from old.signed_identity_enabled
     and new.signed_identity_enabled_by is not distinct from old.signed_identity_enabled_by
     and new.signed_identity_enabled_at is not distinct from old.signed_identity_enabled_at
     and new.signed_identity_reason is not distinct from old.signed_identity_reason then
    return new;
  end if;
  -- Sem usuário (chave de serviço) ou Super Admin: pode. Qualquer outro: recusado.
  if auth.uid() is not null and not exists (select 1 from public.platform_admins where user_id = auth.uid()) then
    raise exception 'Só o Super Admin libera a identidade assinada.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists organizations_guard_signed_identity on public.organizations;
create trigger organizations_guard_signed_identity before update on public.organizations
  for each row execute function private.organizations_guard_signed_identity();

create or replace function private.webchat_widgets_guard_signed_identity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_origin text;
begin
  foreach v_origin in array coalesce(new.allowed_origins, '{}') loop
    if v_origin !~ '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:[0-9]{1,5})?$' then
      raise exception 'Origem inválida: use o endereço exato, como https://www.exemplo.com.br.' using errcode = '22023';
    end if;
  end loop;
  if not (new.require_signed_identity or cardinality(coalesce(new.allowed_origins, '{}')) > 0) then
    return new; -- desligado: sempre pode
  end if;
  if tg_op = 'UPDATE'
     and new.require_signed_identity is not distinct from old.require_signed_identity
     and new.allowed_origins is not distinct from old.allowed_origins then
    return new;
  end if;
  if not exists (select 1 from public.organizations where id = new.organization_id and signed_identity_enabled) then
    raise exception 'Identidade assinada não liberada para esta conta.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists webchat_widgets_guard_signed_identity on public.webchat_widgets;
create trigger webchat_widgets_guard_signed_identity before insert or update on public.webchat_widgets
  for each row execute function private.webchat_widgets_guard_signed_identity();

create or replace function private.webchat_signing_secrets_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1 from public.webchat_widgets w join public.organizations o on o.id = w.organization_id
    where w.id = new.widget_id and o.signed_identity_enabled
  ) then
    raise exception 'Identidade assinada não liberada para esta conta.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists webchat_signing_secrets_guard on public.webchat_signing_secrets;
create trigger webchat_signing_secrets_guard before insert or update on public.webchat_signing_secrets
  for each row execute function private.webchat_signing_secrets_guard();
