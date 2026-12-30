-- v526: prywatne archiwum powiadomień. Zachowane powiadomienie znika ze wspólnych danych ligi i leży tu, więc nikt inny go nie pobiera.
-- Aplikacja czyta tabelę dopiero po otwarciu archiwum i tylko zmiany od ostatniego razu.
create table public.notif_archive (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nid text not null check (char_length(nid) <= 40),
  data jsonb not null check (octet_length(data::text) <= 3000),
  gone boolean not null default false,
  changed_at timestamptz not null default now(),
  primary key (user_id, nid)
);
alter table public.notif_archive enable row level security;
revoke all on public.notif_archive from anon, authenticated;
grant select on public.notif_archive to authenticated;
grant insert (nid, data, gone), update (nid, data, gone) on public.notif_archive to authenticated;
create policy own_read on public.notif_archive for select to authenticated using (user_id = (select auth.uid()));
create policy own_ins on public.notif_archive for insert to authenticated with check (user_id = (select auth.uid()));
create policy own_upd on public.notif_archive for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create function public.notif_archive_touch() returns trigger language plpgsql set search_path = public as $$ begin new.changed_at := now(); return new; end $$;
revoke all on function public.notif_archive_touch() from public, anon, authenticated;
create trigger notif_archive_touch before update on public.notif_archive for each row execute function public.notif_archive_touch();
