-- Mesclar contatos duplicados (mesma pessoa cadastrada duas vezes, ex.: lead do chat do site e
-- contato do WhatsApp com o mesmo telefone). Tudo numa transação: ou move tudo, ou nada.
--
-- Quem pode: dono, administrador ou gestor da empresa (mesma regra do CRM).
-- O contato "mantido" recebe as conversas, mensagens (via conversa), oportunidades, atividades,
-- agendamentos, lembretes, sessões do chat do site, consentimentos, campanhas, pontos de
-- fidelidade e histórico de carteira do contato "mesclado", que depois é apagado.
-- Campos vazios do mantido (telefone, e-mail, nome genérico) são completados com os do mesclado.
-- Etiquetas são somadas sem repetir.
--
-- Regra "uma conversa aberta por contato e canal": se os dois têm conversa aberta no mesmo canal,
-- as mensagens da conversa do mesclado passam para a do mantido e a conversa vazia é apagada.

create or replace function public.merge_contacts(p_organization_id uuid, p_keep_id uuid, p_merge_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_keep public.contacts%rowtype;
  v_merge public.contacts%rowtype;
  v_pair record;
  v_moved_conversations int := 0;
begin
  if p_keep_id = p_merge_id then raise exception 'Escolha dois contatos diferentes.' using errcode = '22023'; end if;
  if not private.has_org_role(p_organization_id, array['owner', 'admin', 'manager']::text[]) then
    raise exception 'Só dono, administrador ou gestor podem mesclar contatos.' using errcode = '42501';
  end if;

  select * into v_keep from public.contacts where id = p_keep_id and organization_id = p_organization_id for update;
  select * into v_merge from public.contacts where id = p_merge_id and organization_id = p_organization_id for update;
  if v_keep.id is null or v_merge.id is null then raise exception 'Contato não encontrado nesta empresa.' using errcode = 'P0002'; end if;
  -- Carteira privada: o gestor só mescla contatos que ele consegue ver.
  if not private.sales_portfolio_can_view_contact(p_organization_id, v_keep.id, v_keep.owner_id)
     or not private.sales_portfolio_can_view_contact(p_organization_id, v_merge.id, v_merge.owner_id) then
    raise exception 'Você não tem acesso a um dos contatos.' using errcode = '42501';
  end if;

  -- 1) Conversas abertas no mesmo canal: junta as mensagens na conversa do mantido.
  for v_pair in
    select m.id as merge_conversation, k.id as keep_conversation
    from public.conversations m
    join public.conversations k on k.organization_id = m.organization_id and k.contact_id = p_keep_id
      and k.channel = m.channel and k.status <> 'closed'
    where m.organization_id = p_organization_id and m.contact_id = p_merge_id and m.status <> 'closed'
  loop
    update public.messages set conversation_id = v_pair.keep_conversation where conversation_id = v_pair.merge_conversation;
    update public.webchat_sessions set conversation_id = v_pair.keep_conversation where conversation_id = v_pair.merge_conversation;
    update public.conversations k set
      last_message_at = greatest(k.last_message_at, m.last_message_at),
      unread_count = coalesce(k.unread_count, 0) + coalesce(m.unread_count, 0)
    from public.conversations m where k.id = v_pair.keep_conversation and m.id = v_pair.merge_conversation;
    delete from public.conversations where id = v_pair.merge_conversation;
  end loop;

  -- 2) Tudo o que aponta para o contato mesclado passa para o mantido.
  update public.conversations set contact_id = p_keep_id where organization_id = p_organization_id and contact_id = p_merge_id;
  get diagnostics v_moved_conversations = row_count;
  update public.opportunities set contact_id = p_keep_id where organization_id = p_organization_id and contact_id = p_merge_id;
  update public.crm_activities set contact_id = p_keep_id where organization_id = p_organization_id and contact_id = p_merge_id;
  update public.appointments set contact_id = p_keep_id where contact_id = p_merge_id;
  update public.scheduled_reminders set contact_id = p_keep_id where contact_id = p_merge_id;
  update public.webchat_sessions set contact_id = p_keep_id where contact_id = p_merge_id;
  update public.contact_consent_events set contact_id = p_keep_id where contact_id = p_merge_id;
  update public.campaign_recipients set contact_id = p_keep_id where contact_id = p_merge_id;
  update public.loyalty_point_events set contact_id = p_keep_id where contact_id = p_merge_id;
  update public.sales_portfolio_transfers set contact_id = p_keep_id where contact_id = p_merge_id;
  update public.sales_portfolio_claims set contact_id = p_keep_id where contact_id = p_merge_id;

  -- 3) Completa o que falta no mantido. O telefone e o ID externo só mudam de dono depois de
  --    apagar o mesclado (são únicos por empresa).
  delete from public.contacts where id = p_merge_id;
  update public.contacts set
    full_name = case
      when coalesce(trim(full_name), '') = '' or full_name = 'Visitante do site'
        or regexp_replace(full_name, '\D', '', 'g') = coalesce(regexp_replace(phone_e164, '\D', '', 'g'), '#')
      then coalesce(nullif(trim(v_merge.full_name), ''), full_name)
      else full_name end,
    phone_e164 = coalesce(phone_e164, v_merge.phone_e164),
    email = coalesce(email, v_merge.email),
    external_id = coalesce(external_id, v_merge.external_id),
    owner_id = coalesce(owner_id, v_merge.owner_id),
    opt_in = opt_in or coalesce(v_merge.opt_in, false),
    tags = (select coalesce(array_agg(distinct tag), '{}') from unnest(coalesce(tags, '{}') || coalesce(v_merge.tags, '{}')) as tag),
    loyalty_points = coalesce(loyalty_points, 0) + coalesce(v_merge.loyalty_points, 0)
  where id = p_keep_id;

  return jsonb_build_object('keepId', p_keep_id, 'mergedId', p_merge_id, 'conversationsMoved', v_moved_conversations);
end $$;

revoke all on function public.merge_contacts(uuid, uuid, uuid) from public, anon;
grant execute on function public.merge_contacts(uuid, uuid, uuid) to authenticated;
