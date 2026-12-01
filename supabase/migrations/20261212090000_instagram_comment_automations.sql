-- Automação "comente X e receba no direct" (estilo ManyChat) para o Instagram.
--
-- Quando alguém comenta em qualquer publicação da empresa com uma palavra-chave cadastrada, o
-- webhook da Meta (lib/meta-webhook.ts) casa o texto do comentário com as automações ativas e
-- responde no direct do comentarista (private reply da Graph API), sem precisar de ninguém da
-- equipe. instagram_automation_replies guarda qual comentário já foi respondido, pra um reenvio
-- do mesmo evento pela Meta (ela reentrega se demorarmos) nunca mandar o direct duas vezes.

create table if not exists public.instagram_comment_automations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  keyword text not null check (char_length(trim(keyword)) between 1 and 60),
  reply_text text not null check (char_length(trim(reply_text)) between 1 and 1000),
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists instagram_comment_automations_org_idx on public.instagram_comment_automations(organization_id);
-- Casamento por palavra-chave só olha automações ativas da empresa: índice cobre a busca do webhook.
create index if not exists instagram_comment_automations_active_idx on public.instagram_comment_automations(organization_id) where is_active;

drop trigger if exists instagram_comment_automations_set_updated_at on public.instagram_comment_automations;
create trigger instagram_comment_automations_set_updated_at before update on public.instagram_comment_automations
  for each row execute function private.set_updated_at();

alter table public.instagram_comment_automations enable row level security;

drop policy if exists instagram_comment_automations_select on public.instagram_comment_automations;
create policy instagram_comment_automations_select on public.instagram_comment_automations
  for select to authenticated using (private.has_org_role(organization_id, array['owner', 'admin', 'manager']));
drop policy if exists instagram_comment_automations_manage on public.instagram_comment_automations;
create policy instagram_comment_automations_manage on public.instagram_comment_automations
  for all to authenticated
  using (private.has_org_role(organization_id, array['owner', 'admin']))
  with check (private.has_org_role(organization_id, array['owner', 'admin']));

-- Idempotência: um comment_id só aparece aqui uma vez (a Meta reentrega o mesmo evento se o
-- servidor demorar a responder 200). Sem policy de propósito: só o servidor (chave de serviço) usa.
create table if not exists public.instagram_automation_replies (
  id uuid primary key default gen_random_uuid(),
  automation_id uuid not null references public.instagram_comment_automations(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  comment_id text not null unique,
  commenter_id text not null,
  created_at timestamptz not null default now()
);
create index if not exists instagram_automation_replies_org_idx on public.instagram_automation_replies(organization_id);

alter table public.instagram_automation_replies enable row level security;
revoke all on public.instagram_automation_replies from authenticated, anon;
