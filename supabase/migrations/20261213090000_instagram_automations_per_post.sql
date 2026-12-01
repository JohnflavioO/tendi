-- Automação de comentários do Instagram: escolher uma publicação específica, em vez de valer
-- para qualquer publicação da empresa (o padrão até aqui). media_id nulo continua valendo global.
-- Caption/miniatura/link ficam copiados aqui (não só o id) para a tela listar as automações sem
-- precisar chamar a Graph API de novo a cada carregamento.

alter table public.instagram_comment_automations
  add column if not exists media_id text,
  add column if not exists media_caption text,
  add column if not exists media_thumbnail_url text,
  add column if not exists media_permalink text;

create index if not exists instagram_comment_automations_media_idx on public.instagram_comment_automations(organization_id, media_id) where media_id is not null;
