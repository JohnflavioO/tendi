-- Resposta pública opcional no próprio comentário, além do direct — pra o comentário do lead não
-- ficar "no vácuo" publicamente enquanto a resposta de verdade (com o link, etc.) vai só no direct.

alter table public.instagram_comment_automations
  add column if not exists comment_reply_text text check (comment_reply_text is null or char_length(trim(comment_reply_text)) <= 500);
