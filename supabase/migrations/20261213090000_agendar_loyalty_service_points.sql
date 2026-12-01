create or replace function private.award_loyalty_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_enabled boolean;
  v_points integer;
  v_loyalty jsonb;
  v_service_points jsonb;
begin
  -- Só credita na transição PARA "completed" (nunca de novo se já estava completed).
  if new.status is distinct from 'completed' or old.status is not distinct from 'completed' or new.contact_id is null then
    return new;
  end if;

  select agenda_settings->'loyalty' into v_loyalty
    from public.organizations where id = new.organization_id;
  v_enabled := coalesce(v_loyalty->'enabled' = 'true'::jsonb, false);
  if v_loyalty->>'pointsPerVisit' in ('5', '10', '20', '50', '100') then
    v_points := (v_loyalty->>'pointsPerVisit')::integer;
  end if;

  select v_loyalty->'servicePoints'->service.id::text into v_service_points
    from public.agenda_services service
    where service.id = new.service_id and service.organization_id = new.organization_id;
  if jsonb_typeof(v_service_points) = 'number' and v_service_points::text ~ '^[0-9]{1,4} or v_points is null or v_points <= 0 then
    return new;
  end if;

  if not exists (select 1 from public.contacts where id = new.contact_id and organization_id = new.organization_id) then
    return new;
  end if;

  insert into public.loyalty_point_events (organization_id, contact_id, appointment_id, points, reason)
  values (new.organization_id, new.contact_id, new.id, v_points, 'completed_appointment')
  on conflict (appointment_id) where appointment_id is not null do nothing;

  if found then
    update public.contacts set loyalty_points = loyalty_points + v_points where id = new.contact_id and organization_id = new.organization_id;
  end if;
  return new;
end;
$$;

 then
    if v_service_points::text::integer <= 1000 then
      v_points := v_service_points::text::integer;
    end if;
  end if;

  if not v_enabled or v_points is null or v_points <= 0 then
    return new;
  end if;

  insert into public.loyalty_point_events (organization_id, contact_id, appointment_id, points, reason)
  values (new.organization_id, new.contact_id, new.id, v_points, 'completed_appointment')
  on conflict (appointment_id) where appointment_id is not null do nothing;

  if found then
    update public.contacts set loyalty_points = loyalty_points + v_points where id = new.contact_id;
  end if;
  return new;
end;
$$;
