-- v511: „koniec gry” do bliskich wysyła serwer, 10 minut po ostatnim meczu albo po całej serii. Żaden telefon nie musi być otwarty.
-- Zgoda = włączone powiadomienia osobiste i wybrana osoba (oraz niewyłączone „Wysyłaj samo”). Zasady te same co getPersonalDoneState w js/app.js.
-- Najpierw wdrożyć funkcję plan-reminders z obsługą { "outbox": true }. Można uruchomić wiele razy.
create table if not exists public.push_outbox (
  id bigint generated always as identity primary key,
  player_id bigint not null,
  title text not null,
  body text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.push_outbox enable row level security;
revoke all on public.push_outbox from anon, authenticated;
grant select, delete on public.push_outbox to service_role;

-- co już poszło: gdyby inny telefon w tej samej chwili nadpisał ligę, wiadomość nie wyjdzie drugi raz
create table if not exists public.personal_sent_log (
  dedupe_key text primary key,
  sent_at timestamptz not null default now()
);
alter table public.personal_sent_log enable row level security;
revoke all on public.personal_sent_log from anon, authenticated;

create or replace function public.personal_tick()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now bigint := (extract(epoch from now()) * 1000)::bigint;
  v_today text := to_char(now() at time zone 'Europe/Warsaw', 'YYYY-MM-DD');
  v_yesterday text := to_char((now() at time zone 'Europe/Warsaw') - interval '1 day', 'YYYY-MM-DD');
  v_payload jsonb;
  v_day jsonb;
  v_p jsonb;
  v_pid bigint;
  v_date text;
  v_mine jsonb;
  v_sent_at numeric;
  v_newer jsonb;
  v_tos jsonb;
  v_fresh jsonb;
  v_last bigint;
  v_type text;
  v_games jsonb;
  v_won int; v_lost int; v_drawn int; v_count int;
  v_to bigint;
  v_key text;
  v_id bigint;
  v_meta jsonb;
  v_name text;
  v_title text;
  v_body text;
  v_new jsonb := '[]'::jsonb;
  v_sent jsonb;
  v_total int := 0;
begin
  delete from public.push_outbox where created_at < now() - interval '2 hours';
  delete from public.personal_sent_log where sent_at < now() - interval '7 days';

  -- tani warunek: jakiś mecz skończył się 10 minut do 6 godzin temu
  select payload into v_payload from public.league_state where league_id = 'default';
  if public.test_mode_on() or v_payload is null or not exists (
    select 1 from jsonb_array_elements(coalesce(v_payload->'matches', '[]'::jsonb)) m
    where m->>'date' in (v_today, v_yesterday) and m->>'status' = 'finished'
      and (m->>'finishedAt')::numeric between v_now - 6 * 3600000 and v_now - 600000
  ) then
    if exists (select 1 from public.push_outbox) then perform public.push_outbox_kick(); end if;
    return 0;
  end if;

  select payload into v_payload from public.league_state where league_id = 'default' for update;
  select coalesce(jsonb_agg(m), '[]'::jsonb) into v_day from jsonb_array_elements(v_payload->'matches') m
  where m->>'date' in (v_today, v_yesterday) and coalesce(m->>'isArchive', 'false') <> 'true'
    -- v531: mecz w miejscu testowym (np. Domek) nigdy nie trafia do bliskich
    and not exists (select 1 from jsonb_array_elements(coalesce(v_payload->'venues', '[]'::jsonb)) v
                    where v->>'test' = 'true' and coalesce(v->>'deletedAt', '') = '' and v->>'id' = coalesce(nullif(m->>'placeId', ''), m->'planMeta'->>'placeId'));
  select coalesce(max((n->>'id')::numeric), 0)::bigint into v_id from jsonb_array_elements(coalesce(v_payload->'planNotifications', '[]'::jsonb)) n;

  for v_p in select x from jsonb_array_elements(coalesce(v_payload->'players', '[]'::jsonb)) x
    where coalesce(x->>'isGuest', 'false') <> 'true' and x->'personalNotify'->>'on' = 'true' and coalesce(x->'personalNotify'->>'auto', 'true') <> 'false'
  loop
    v_pid := (v_p->>'id')::bigint;
    -- ostatni dzień gry tej osoby
    select max(m->>'date') into v_date from jsonb_array_elements(v_day) m where (m->'teamA') @> to_jsonb(v_pid) or (m->'teamB') @> to_jsonb(v_pid);
    continue when v_date is null;
    select coalesce(jsonb_agg(m), '[]'::jsonb) into v_mine from jsonb_array_elements(v_day) m
    where m->>'date' = v_date and ((m->'teamA') @> to_jsonb(v_pid) or (m->'teamB') @> to_jsonb(v_pid));

    -- jeszcze gra (porzucony mecz nie blokuje)
    continue when exists (
      select 1 from jsonb_array_elements(v_mine) m where m->>'status' <> 'finished'
        and v_now - greatest(coalesce((m->>'updatedAt')::numeric, 0), coalesce((m->>'createdAt')::numeric, 0)) < 3 * 3600000
        and (jsonb_array_length(coalesce(nullif(m->'sets', 'null'::jsonb), '[]'::jsonb)) > 0 or coalesce(m->'liveSet', 'null'::jsonb) <> 'null'::jsonb
             or v_now - coalesce((m->>'createdAt')::numeric, 0) < 30 * 60000));

    select coalesce(max((n->>'createdAt')::numeric), 0) into v_sent_at from jsonb_array_elements(coalesce(v_payload->'planNotifications', '[]'::jsonb)) n
    where n->>'type' in ('personal_done', 'personal_more') and (n->>'fromPlayerId')::bigint = v_pid and n->'meta'->>'date' = v_date;

    select coalesce(jsonb_agg(m), '[]'::jsonb) into v_newer from jsonb_array_elements(v_mine) m
    where m->>'status' = 'finished' and coalesce((m->>'createdAt')::numeric, 0) > v_sent_at
      -- v514: mecz bez zwycięzcy (w każdym secie zmiana zawodnika) nie wchodzi do wyników
      and not (coalesce(jsonb_array_length(nullif(m->'sets', 'null'::jsonb)), 0) > 0
               and not exists (select 1 from jsonb_array_elements(nullif(m->'sets', 'null'::jsonb)) s where jsonb_typeof(s->'subs') is distinct from 'array'));

    -- bliscy, którzy istnieją, nie wyciszyli i nie grali we wszystkich tych meczach
    select coalesce(jsonb_agg(distinct (t.v)::bigint), '[]'::jsonb) into v_tos
    from jsonb_array_elements_text(case when jsonb_typeof(v_p->'personalNotify'->'toPlayerIds') = 'array' then v_p->'personalNotify'->'toPlayerIds'
                                        when jsonb_typeof(v_p->'personalNotify'->'toPlayerId') = 'number' then jsonb_build_array(v_p->'personalNotify'->'toPlayerId') else '[]'::jsonb end) t(v)
    join lateral (select x from jsonb_array_elements(v_payload->'players') x where x->>'id' = t.v and coalesce(x->>'isGuest', 'false') <> 'true') r on true
    where not coalesce(r.x->'personalMuted', '[]'::jsonb) @> to_jsonb(v_pid)
      and exists (select 1 from jsonb_array_elements(v_newer) m where not ((m->'teamA') @> to_jsonb((t.v)::bigint) or (m->'teamB') @> to_jsonb((t.v)::bigint)));
    continue when jsonb_array_length(v_tos) = 0;

    select coalesce(jsonb_agg(m order by (m->>'createdAt')::numeric), '[]'::jsonb) into v_fresh from jsonb_array_elements(v_newer) m
    where not exists (select 1 from jsonb_array_elements(v_tos) t where (m->'teamA') @> t or (m->'teamB') @> t);
    continue when jsonb_array_length(v_fresh) = 0;

    -- 10 minut od ostatniego końca, najwyżej 6 godzin; usunięte (testowe) mecze zatrzymują automat jak w aplikacji
    continue when exists (select 1 from jsonb_array_elements(v_fresh) m where (m->>'finishedAt') is null);
    continue when not exists (select 1 from (select max((m->>'finishedAt')::numeric) f from jsonb_array_elements(v_mine) m where m->>'status' = 'finished') z
                              where z.f between v_now - 6 * 3600000 and v_now - 600000);
    continue when coalesce((v_p->>'personalAutoSkipAt')::numeric, 0) > 0
      and not exists (select 1 from jsonb_array_elements(v_fresh) m where (m->>'createdAt')::numeric > (v_p->>'personalAutoSkipAt')::numeric);

    select max((m->>'id')::bigint), count(*),
      count(*) filter (where g.own > g.other), count(*) filter (where g.own < g.other), count(*) filter (where g.own = g.other),
      jsonb_agg(jsonb_build_object('s', g.own || ':' || g.other, 'r', case when g.own > g.other then 'w' when g.own < g.other then 'l' else 'd' end, 'vs', g.vs) order by (m->>'createdAt')::numeric)
    into v_last, v_count, v_won, v_lost, v_drawn, v_games
    from jsonb_array_elements(v_fresh) m
    cross join lateral (select (m->'teamA') @> to_jsonb(v_pid) as a) s
    cross join lateral (
      select string_agg(coalesce((select x->>'displayName' from jsonb_array_elements(v_payload->'players') x where x->>'id' = i.id limit 1), '?'), ' & ' order by i.o) as names
      from jsonb_array_elements_text(case when s.a then m->'teamB' else m->'teamA' end) with ordinality i(id, o)) n
    cross join lateral (
      select coalesce((m->>(case when s.a then 'scoreA' else 'scoreB' end))::int, 0) as own, coalesce((m->>(case when s.a then 'scoreB' else 'scoreA' end))::int, 0) as other,
        case when coalesce(btrim(m->'teamMeta'->(case when s.a then 'B' else 'A' end)->>'name'), '') = '' or left(lower(n.names), length(btrim(m->'teamMeta'->(case when s.a then 'B' else 'A' end)->>'name'))) = lower(btrim(m->'teamMeta'->(case when s.a then 'B' else 'A' end)->>'name'))
          then n.names else btrim(m->'teamMeta'->(case when s.a then 'B' else 'A' end)->>'name') end as vs) g;

    v_type := case when v_sent_at > 0 then 'personal_more' else 'personal_done' end;
    v_name := coalesce(v_p->>'displayName', '');
    v_meta := jsonb_build_object('won', v_won, 'lost', v_lost, 'drawn', v_drawn, 'count', v_count, 'date', v_date, 'games', v_games, 'ach', '[]'::jsonb, 'auto', true, 'v', floor(random() * 60)::int);
    v_title := case when v_type = 'personal_more' then '🏸 ' || v_name || ': gra trwała dalej'
                    else (case when v_won > 0 and v_lost = 0 then '🏆 ' when v_lost > 0 and v_won = 0 then '😢 ' else '🏠 ' end) || v_name || ': koniec gry na dziś' end;
    v_body := 'Wygrane: ' || v_won || ', przegrane: ' || v_lost || case when v_drawn > 0 then ', remisy: ' || v_drawn else '' end || '. Wyniki: '
      || (select string_agg((x->>'s') || ' (' || (x->>'vs') || ')', ', ' order by o) from jsonb_array_elements(v_games) with ordinality e(x, o)) || '.';

    v_sent := '[]'::jsonb;
    for v_to in select (x)::text::bigint from jsonb_array_elements(v_tos) x loop
      v_key := 'pers-' || v_type || '-' || v_last || '-' || v_last || '-' || v_pid || '-' || v_to;
      continue when exists (select 1 from jsonb_array_elements(coalesce(v_payload->'planNotifications', '[]'::jsonb)) n where n->>'dedupeKey' = v_key);
      insert into public.personal_sent_log (dedupe_key) values (v_key) on conflict do nothing;
      continue when not found;
      v_id := v_id + 1;
      v_new := v_new || jsonb_build_array(jsonb_build_object('id', v_id, 'type', v_type, 'playerId', v_to, 'sessionId', null, 'matchId', v_last, 'token', null, 'joinToken', null,
        'fromPlayerId', v_pid, 'joinPlayerId', null, 'dedupeKey', v_key, 'meta', v_meta, 'createdAt', v_now));
      insert into public.push_outbox (player_id, title, body, data) values (v_to, v_title, left(v_body, 900), jsonb_build_object(
        'notifId', v_id, 'notifType', v_type, 'tag', 'league-notif-' || v_id, 'kind', 'personal', 'matchId', v_last,
        'url', 'https://krzysi3kjurczak-beep.github.io/badminton-stats/?notif=' || v_id,
        'reacts', case when v_won = 0 and v_lost > 0 then '["sad","hug"]'::jsonb else '["heart","clap"]'::jsonb end));
      v_sent := v_sent || to_jsonb(v_to);
      v_total := v_total + 1;
    end loop;
    if jsonb_array_length(v_sent) > 0 then
      v_id := v_id + 1;
      v_new := v_new || jsonb_build_array(jsonb_build_object('id', v_id, 'type', 'personal_sent', 'playerId', v_pid, 'sessionId', null, 'matchId', v_last, 'token', null, 'joinToken', null,
        'fromPlayerId', v_pid, 'joinPlayerId', null, 'dedupeKey', 'pers-sent-' || v_type || '-' || v_last || '-' || v_pid,
        'meta', jsonb_build_object('to', v_sent, 'more', v_type = 'personal_more', 'auto', true, 'sad', v_lost > v_won), 'createdAt', v_now));
    end if;
  end loop;

  if jsonb_array_length(v_new) > 0 then
    update public.league_state
    set payload = jsonb_set(v_payload, '{planNotifications}', coalesce(v_payload->'planNotifications', '[]'::jsonb) || v_new), updated_at = now()
    where league_id = 'default';
  end if;
  if exists (select 1 from public.push_outbox) then perform public.push_outbox_kick(); end if;
  return v_total;
end;
$$;

-- prosi funkcję plan-reminders o wysłanie kolejki; sama kolejka nie przyjmuje niczego z zewnątrz
create or replace function public.push_outbox_kick()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform net.http_post(
    url := 'https://prmmnqcjyvghphvnmhkh.supabase.co/functions/v1/plan-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', 'sb_publishable_7biSNLrByyB3ZTrwSxrPuw_omRIcN--'),
    body := '{"outbox": true}'::jsonb
  );
end;
$$;

revoke all on function public.personal_tick() from public, anon, authenticated;
revoke all on function public.push_outbox_kick() from public, anon, authenticated;

select cron.schedule('personal-tick', '* * * * *', 'select public.personal_tick();');
