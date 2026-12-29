-- v509: apka pobiera tylko to, co się zmieniło, zamiast całej ligi (136 KB) przy każdym punkcie.
-- 1) league_pulse: malutki wiersz „liga zmieniła się o …”, tylko on idzie na żywo do urządzeń.
-- 2) league_delta: urządzenie podaje skróty tego, co ma, a baza oddaje tylko części z innym skrótem.
-- Nic nie zmienia w danych ligi ani w uprawnieniach (ligę i tak może czytać każdy). Można uruchomić wiele razy.
create table if not exists public.league_pulse (
  league_id text primary key,
  updated_at timestamptz not null default now()
);
alter table public.league_pulse enable row level security;
drop policy if exists "league_pulse_select" on public.league_pulse;
create policy "league_pulse_select" on public.league_pulse for select to anon, authenticated using (true);
revoke all on public.league_pulse from anon, authenticated;
grant select on public.league_pulse to anon, authenticated;

create or replace function public.league_pulse_touch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.league_pulse (league_id, updated_at) values (new.league_id, new.updated_at)
  on conflict (league_id) do update set updated_at = excluded.updated_at;
  return null;
end;
$$;
revoke all on function public.league_pulse_touch() from public;
drop trigger if exists league_pulse_touch on public.league_state;
create trigger league_pulse_touch after insert or update on public.league_state
  for each row execute function public.league_pulse_touch();
insert into public.league_pulse (league_id, updated_at) select league_id, updated_at from public.league_state
  on conflict (league_id) do update set updated_at = excluded.updated_at;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'league_pulse') then
    alter publication supabase_realtime add table public.league_pulse;
  end if;
end;
$$;

-- p_tags = { "k": { "players": "skrót", … }, "m": { "id meczu": "skrót", … } }
create or replace function public.league_delta(p_league text, p_tags jsonb default '{}'::jsonb)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with l as (
    select payload, updated_at from public.league_state where league_id = p_league
  ), k as (
    select e.key, e.value, left(md5(e.value::text), 12) as tag from l, jsonb_each(l.payload) e where e.key <> 'matches'
  ), m as (
    select t.v, t.o, t.v->>'id' as id, left(md5(t.v::text), 12) as tag
    from l, jsonb_array_elements(case when jsonb_typeof(l.payload->'matches') = 'array' then l.payload->'matches' else '[]'::jsonb end) with ordinality as t(v, o)
  )
  select jsonb_build_object(
    'updated_at', l.updated_at,
    'keys', (select coalesce(jsonb_agg(k.key), '[]'::jsonb) from k),
    'k', (select coalesce(jsonb_object_agg(k.key, k.value), '{}'::jsonb) from k where k.tag is distinct from (p_tags->'k'->>k.key)),
    'kt', (select coalesce(jsonb_object_agg(k.key, k.tag), '{}'::jsonb) from k where k.tag is distinct from (p_tags->'k'->>k.key)),
    'ids', (select coalesce(jsonb_agg(m.v->'id' order by m.o), '[]'::jsonb) from m),
    'm', (select coalesce(jsonb_agg(m.v), '[]'::jsonb) from m where m.tag is distinct from (p_tags->'m'->>m.id)),
    'mt', (select coalesce(jsonb_object_agg(m.id, m.tag), '{}'::jsonb) from m where m.id is not null and m.tag is distinct from (p_tags->'m'->>m.id))
  ) from l;
$$;
revoke all on function public.league_delta(text, jsonb) from public;
grant execute on function public.league_delta(text, jsonb) to anon, authenticated;
