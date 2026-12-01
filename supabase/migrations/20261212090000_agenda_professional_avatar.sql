alter table public.agenda_professionals
  add column if not exists avatar_url text;

comment on column public.agenda_professionals.avatar_url is
  'Foto exibida no agendamento público. Null usa a inicial do nome.';
