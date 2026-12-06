-- WhatsApp templates synced from each customer's own Meta WABA.
-- Marketing consent is intentionally separate from contacts.opt_in (service/transactional contact consent).

alter table public.contacts
  add column if not exists marketing_opt_in boolean not null default false,
  add column if not exists marketing_opt_in_at timestamptz,
  add column if not exists marketing_opt_in_source text,
  add column if not exists marketing_opt_out_at timestamptz,
  add column if not exists marketing_opt_out_source text,
  add column if not exists marketing_opt_out_reason text;

create index if not exists contacts_marketing_audience_idx
  on public.contacts(organization_id, marketing_opt_in, marketing_opt_out_at);

create table if not exists public.contact_marketing_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  event_type text not null check (event_type in ('opt_in', 'opt_out')),
  source text not null,
  reason text,
  source_message_id text,
  actor_id uuid references auth.users(id) on delete set null,
  occurred_at timestamptz not null default now()
);
create unique index if not exists contact_marketing_events_source_message_uidx on public.contact_marketing_events(source_message_id) where source_message_id is not null;
create index if not exists contact_marketing_events_contact_idx
  on public.contact_marketing_events(organization_id, contact_id, occurred_at desc);
alter table public.contact_marketing_events enable row level security;
drop policy if exists contact_marketing_events_select on public.contact_marketing_events;
create policy contact_marketing_events_select on public.contact_marketing_events
  for select to authenticated using (private.has_org_role(organization_id));
revoke insert, update, delete on public.contact_marketing_events from anon, authenticated;
grant select on public.contact_marketing_events to authenticated;

-- Current Meta template catalogue is scoped to the official WhatsApp connection of one workspace.
create table if not exists public.whatsapp_message_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  connection_id uuid not null references public.channel_connections(id) on delete cascade,
  meta_template_id text not null,
  name text not null,
  language text not null,
  category text not null,
  status text not null,
  parameter_format text,
  header_type text,
  header_text text,
  body_text text,
  footer_text text,
  variables jsonb not null default '[]'::jsonb,
  buttons jsonb not null default '[]'::jsonb,
  components jsonb not null default '[]'::jsonb,
  quality_score jsonb,
  validity_seconds integer,
  source_updated_at timestamptz,
  last_synced_at timestamptz not null default now(),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, connection_id, name, language)
);
create index if not exists whatsapp_message_templates_org_status_idx
  on public.whatsapp_message_templates(organization_id, status, category, language);
alter table public.whatsapp_message_templates enable row level security;
drop policy if exists whatsapp_message_templates_select on public.whatsapp_message_templates;
create policy whatsapp_message_templates_select on public.whatsapp_message_templates
  for select to authenticated using (private.has_org_role(organization_id));
revoke insert, update, delete on public.whatsapp_message_templates from anon, authenticated;
grant select on public.whatsapp_message_templates to authenticated;

-- Extend the existing campaign tables; legacy text campaigns remain readable but new sends use a Meta-approved template.
alter table public.campaigns
  add column if not exists template_id uuid references public.whatsapp_message_templates(id) on delete set null,
  add column if not exists template_name text,
  add column if not exists template_language text,
  add column if not exists template_category text,
  add column if not exists template_components jsonb not null default '[]'::jsonb,
  add column if not exists variable_mappings jsonb not null default '{}'::jsonb,
  add column if not exists audience_filters jsonb not null default '{}'::jsonb,
  add column if not exists header_media_url text,
  add column if not exists scheduled_at timestamptz,
  add column if not exists test_sent_at timestamptz,
  add column if not exists skipped_count integer not null default 0,
  add column if not exists delivered_count integer not null default 0,
  add column if not exists read_count integer not null default 0,
  add column if not exists replied_count integer not null default 0;

create index if not exists campaigns_due_template_idx
  on public.campaigns(status, scheduled_at) where status = 'sending';

alter table public.campaign_recipients
  add column if not exists variable_values jsonb not null default '{}'::jsonb,
  add column if not exists message_id uuid references public.messages(id) on delete set null,
  add column if not exists delivered_at timestamptz,
  add column if not exists read_at timestamptz,
  add column if not exists replied_at timestamptz,
  add column if not exists failed_at timestamptz,
  add column if not exists failure_code text,
  add column if not exists pricing jsonb,
  add column if not exists template_category text;

alter table public.campaign_recipients drop constraint if exists campaign_recipients_status_check;
alter table public.campaign_recipients add constraint campaign_recipients_status_check
  check (status in ('pending', 'sending', 'sent', 'delivered', 'read', 'replied', 'failed', 'skipped'));
create index if not exists campaign_recipients_message_idx
  on public.campaign_recipients(message_id) where message_id is not null;
create index if not exists campaign_recipients_status_due_idx
  on public.campaign_recipients(campaign_id, status, claimed_at);
