-- A correção do endpoint de foto de perfil (GET /contacts/{phone} em vez de /contacts/{phone}/avatar,
-- feita em 02cae1c) só vale pra consultas novas. Contatos já verificados nos últimos 3 dias com o
-- endpoint antigo (sem foto, por não ser documentado) ficam "em cache" até o prazo normal vencer —
-- por isso continuavam sem foto mesmo depois da correção. Zera a marca pra forçar nova consulta.
update public.contacts set avatar_checked_at = null where avatar_url is null and avatar_checked_at is not null;
