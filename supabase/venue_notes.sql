-- Uwagi do miejsc gry, np. kod do wejścia (v437)
-- Wklej w Supabase → SQL Editor → Run (jednorazowo), potem w aplikacji:
-- Panel admina → Miejsca gry → „Włącz uwagi dla zalogowanych”.
--
-- Dane ligi można czytać bez logowania (tryb kibica), dlatego uwagi mają osobną tabelę:
-- czyta je tylko zalogowany, dodać może zalogowany przy nowym miejscu, a zmienić tylko admin.

create table if not exists public.venue_notes (
  place_id text primary key check (char_length(place_id) <= 40),
  notes text not null default '' check (char_length(notes) <= 300)
);

alter table public.venue_notes enable row level security;

revoke all on public.venue_notes from anon;
grant select, insert, update on public.venue_notes to authenticated;

drop policy if exists "venue_notes_select" on public.venue_notes;
create policy "venue_notes_select" on public.venue_notes
  for select to authenticated using (true);

drop policy if exists "venue_notes_insert" on public.venue_notes;
create policy "venue_notes_insert" on public.venue_notes
  for insert to authenticated with check (true);

-- Lista adminów jak APP_ADMIN_EMAILS w js/app.js
drop policy if exists "venue_notes_update" on public.venue_notes;
create policy "venue_notes_update" on public.venue_notes
  for update to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) in ('krzysi3k.jurczak@gmail.com'))
  with check (lower(coalesce(auth.jwt() ->> 'email', '')) in ('krzysi3k.jurczak@gmail.com'));
