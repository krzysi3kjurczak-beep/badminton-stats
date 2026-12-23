-- v445: tryb testowy
-- Wklej w Supabase → SQL Editor → Run (jednorazowo; można powtórzyć bez szkody).
--
-- Prawdziwa liga (wiersz „default”) w trybie testowym jest nietykalna: blokuje ją baza, więc także telefony
-- ze starą wersją aplikacji nic w niej nie zmienią. Wszyscy pracują na kopii (wiersz „test”).
-- Wyłączenie: kopia znika, a do prawdziwej ligi trafiają tylko zgłoszenia błędów z odpowiedziami
-- i nowe konta (puste, bez meczów). Włącza i wyłącza tylko admin.

insert into public.leagues (id, name) values ('mode', 'Tryb testowy: stan'), ('test', 'Tryb testowy: kopia ligi')
on conflict (id) do nothing;

insert into public.league_state (league_id, payload)
select 'mode', '{"on": false}'::jsonb
where not exists (select 1 from public.league_state where league_id = 'mode');

create or replace function public.test_mode_on()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (payload->>'on')::boolean from public.league_state where league_id = 'mode'), false);
$$;

create or replace function public.league_test_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_id text := case when tg_op = 'DELETE' then old.league_id else new.league_id end;
  v_mode jsonb;
begin
  if coalesce(current_setting('app.test_mode_admin', true), '') = '1' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if v_id = 'mode' then
    raise exception 'TEST_MODE: stan trybu zmienia tylko admin';
  end if;
  select payload into v_mode from public.league_state where league_id = 'mode';
  if v_id = 'default' and coalesce((v_mode->>'on')::boolean, false) then
    raise exception 'TEST_MODE: prawdziwa liga jest zablokowana';
  end if;
  if v_id = 'test' then
    if tg_op = 'DELETE' or not coalesce((v_mode->>'on')::boolean, false)
       or new.payload->>'testId' is distinct from v_mode->>'id' then
      raise exception 'TEST_MODE: ten test jest zakończony';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists league_test_guard on public.league_state;
create trigger league_test_guard before insert or update or delete on public.league_state
  for each row execute function public.league_test_guard();

create or replace function public.assert_test_mode_admin()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  -- Lista adminów jak APP_ADMIN_EMAILS w js/app.js
  if auth.uid() is null or lower(coalesce(auth.jwt() ->> 'email', '')) not in ('krzysi3k.jurczak@gmail.com') then
    raise exception 'Not allowed';
  end if;
end;
$$;

-- p_seed: zmyśleni zawodnicy, drużyny, mecze i plan na czas testu (układa je aplikacja).
create or replace function public.test_mode_start(p_seed jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_mode jsonb;
  v_league jsonb;
  v_copy jsonb;
  v_kind text;
  v_now timestamptz := now();
  v_id text := 'test-' || (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  perform public.assert_test_mode_admin();
  select payload into v_mode from public.league_state where league_id = 'mode' for update;
  if coalesce((v_mode->>'on')::boolean, false) then return v_mode; end if;
  select payload into v_league from public.league_state where league_id = 'default' for update;
  if v_league is null then raise exception 'no_league'; end if;

  v_copy := v_league || jsonb_build_object('testId', v_id);
  foreach v_kind in array array['players', 'teams', 'matches', 'plannedSessions'] loop
    if jsonb_typeof(p_seed->v_kind) = 'array' then
      if exists (select 1 from jsonb_array_elements(coalesce(v_league->v_kind, '[]')) a
                 join jsonb_array_elements(p_seed->v_kind) b on a->>'id' = b->>'id') then
        raise exception 'SEED_TAKEN';
      end if;
      v_copy := jsonb_set(v_copy, array[v_kind], coalesce(v_copy->v_kind, '[]') || (p_seed->v_kind));
    end if;
  end loop;

  perform set_config('app.test_mode_admin', '1', true);
  delete from public.league_state where league_id = 'test';
  insert into public.league_state (league_id, payload, updated_at) values ('test', v_copy, v_now);

  -- co istniało przed testem: tego aplikacja nie pozwala usuwać
  v_mode := jsonb_build_object('on', true, 'id', v_id, 'startedAt', (extract(epoch from v_now) * 1000)::bigint,
    'base', jsonb_build_object(
      'matches', coalesce((select jsonb_agg(e->'id') from jsonb_array_elements(coalesce(v_league->'matches', '[]')) e), '[]'),
      'players', coalesce((select jsonb_agg(e->'id') from jsonb_array_elements(coalesce(v_league->'players', '[]')) e), '[]'),
      'teams', coalesce((select jsonb_agg(e->'id') from jsonb_array_elements(coalesce(v_league->'teams', '[]')) e), '[]'),
      'plans', coalesce((select jsonb_agg(e->'id') from jsonb_array_elements(coalesce(v_league->'plannedSessions', '[]')) e), '[]')));
  update public.league_state set payload = v_mode, updated_at = v_now where league_id = 'mode';
  perform set_config('app.test_mode_admin', '', true);
  return v_mode;
end;
$$;

create or replace function public.test_mode_end()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_mode jsonb;
  v_real jsonb;
  v_test jsonb;
  v_bugs jsonb;
  v_new jsonb;
  v_push jsonb;
  v_now timestamptz := now();
  v_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  perform public.assert_test_mode_admin();
  select payload into v_mode from public.league_state where league_id = 'mode' for update;
  if not coalesce((v_mode->>'on')::boolean, false) then return v_mode; end if;
  select payload into v_real from public.league_state where league_id = 'default' for update;
  select payload into v_test from public.league_state where league_id = 'test' for update;
  if v_real is null then raise exception 'no_league'; end if;

  -- 1) zgłoszenia błędów i odpowiedzi (także zmienione w teście: załatwione, przeczytane)
  select coalesce(jsonb_agg(n), '[]') into v_bugs
  from jsonb_array_elements(coalesce(v_test->'planNotifications', '[]')) n
  where n->>'type' in ('bug_report', 'bug_reply');

  -- 2) konta założone w teście: ten sam numer, nazwa i zdjęcie, bez meczów i ustawień
  select coalesce(jsonb_agg(jsonb_build_object('id', p->'id', 'displayName', p->'displayName', 'isGuest', false,
           'avatarUrl', coalesce(p->'avatarUrl', 'null'), 'authUserId', p->'authUserId',
           'createdAt', coalesce(p->'createdAt', to_jsonb(v_ms)), 'updatedAt', v_ms)), '[]') into v_new
  from jsonb_array_elements(coalesce(v_test->'players', '[]')) p
  where coalesce(p->>'authUserId', '') <> ''
    and exists (select 1 from auth.users u where u.id::text = p->>'authUserId')
    and not coalesce(v_real->'tombstones'->'players' ? (p->>'id'), false)
    and not exists (select 1 from jsonb_array_elements(coalesce(v_real->'players', '[]')) r
                    where r->>'id' = p->>'id' or r->>'authUserId' = p->>'authUserId');

  select coalesce(jsonb_object_agg(s.key, s.value), '{}') into v_push
  from jsonb_each(coalesce(v_test->'pushSubscriptions', '{}')) s
  where exists (select 1 from jsonb_array_elements(v_new) p where p->>'id' = s.key);

  v_real := v_real || jsonb_build_object(
    'planNotifications', coalesce((select jsonb_agg(n) from jsonb_array_elements(coalesce(v_real->'planNotifications', '[]')) n
       where not exists (select 1 from jsonb_array_elements(v_bugs) b where b->>'id' = n->>'id')), '[]') || v_bugs,
    'players', coalesce(v_real->'players', '[]') || v_new,
    'pushSubscriptions', coalesce(v_real->'pushSubscriptions', '{}') || v_push);

  perform set_config('app.test_mode_admin', '1', true);
  update public.league_state set payload = v_real, updated_at = v_now where league_id = 'default';
  v_mode := jsonb_build_object('on', false, 'endedAt', v_ms);
  update public.league_state set payload = v_mode, updated_at = v_now where league_id = 'mode';
  delete from public.league_state where league_id = 'test';
  perform set_config('app.test_mode_admin', '', true);
  return v_mode;
end;
$$;

revoke all on function public.test_mode_start(jsonb), public.test_mode_end(), public.assert_test_mode_admin(), public.league_test_guard() from public, anon;
grant execute on function public.test_mode_start(jsonb), public.test_mode_end() to authenticated;
revoke all on function public.test_mode_on() from public;
grant execute on function public.test_mode_on() to anon, authenticated;

-- Uwagi do miejsc (kody) leżą poza ligą, więc w trybie testowym też są zablokowane.
create or replace function public.venue_notes_test_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.test_mode_on() then raise exception 'TEST_MODE: uwagi są zablokowane'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
-- W teście konto może założyć każdy, kto ma link, więc kodów nie widzi nikt poza adminem.
drop policy if exists "venue_notes_select" on public.venue_notes;
create policy "venue_notes_select" on public.venue_notes for select to authenticated
  using (not public.test_mode_on() or lower(coalesce(auth.jwt() ->> 'email', '')) in ('krzysi3k.jurczak@gmail.com'));

drop trigger if exists venue_notes_test_guard on public.venue_notes;
create trigger venue_notes_test_guard before insert or update or delete on public.venue_notes
  for each row execute function public.venue_notes_test_guard();

-- Kont nie usuwa się w trybie testowym (tego nie dałoby się cofnąć).
create or replace function public.delete_account()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if public.test_mode_on() then raise exception 'TEST_MODE: usuwanie kont jest zablokowane'; end if;
  delete from public.app_state where user_id = auth.uid();
  delete from auth.users where id = auth.uid();
end;
$$;

create or replace function public.admin_delete_user(target_user_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  caller_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if caller_email not in ('krzysi3k.jurczak@gmail.com') then raise exception 'Not allowed'; end if;
  if target_user_id is null or target_user_id = auth.uid() then raise exception 'Invalid target'; end if;
  if public.test_mode_on() then raise exception 'TEST_MODE: usuwanie kont jest zablokowane'; end if;
  delete from public.app_state where user_id = target_user_id;
  delete from auth.users where id = target_user_id;
end;
$$;

-- Sędzia bez konta: w trybie testowym zapisuje do kopii.
create or replace function public.referee_save_match(
  p_match jsonb,
  p_token text,
  p_notifications jsonb default '[]'::jsonb
)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payload jsonb;
  v_idx int;
  v_old jsonb;
  v_id bigint;
  v_now timestamptz := now();
  v_notifs jsonb;
  v_n jsonb;
  v_added int := 0;
  v_league text := case when public.test_mode_on() then 'test' else 'default' end;
begin
  v_id := (p_match->>'id')::bigint;
  if v_id is null or coalesce(p_token, '') = '' then
    raise exception 'bad_request';
  end if;

  select payload into v_payload
  from public.league_state
  where league_id = v_league
  for update;
  if v_payload is null then
    raise exception 'no_league';
  end if;

  select (t.i - 1)::int, t.m into v_idx, v_old
  from jsonb_array_elements(coalesce(v_payload->'matches', '[]'::jsonb)) with ordinality as t(m, i)
  where (t.m->>'id')::bigint = v_id
  limit 1;

  if v_old is null then
    raise exception 'match_not_found';
  end if;
  if coalesce(v_old->>'refereeToken', '') = '' or v_old->>'refereeToken' <> p_token then
    raise exception 'bad_token';
  end if;
  if v_old->>'status' = 'finished' then
    raise exception 'match_finished';
  end if;
  if (v_old->>'refereePlayerId') is not null then
    raise exception 'referee_taken';
  end if;

  -- sędzia nie zmienia składu, twórcy, kodu ani przypisanego sędziego z kontem
  p_match := p_match || jsonb_build_object(
    'id', v_old->'id',
    'teamA', v_old->'teamA',
    'teamB', v_old->'teamB',
    'teamMeta', coalesce(v_old->'teamMeta', 'null'::jsonb),
    'createdByPlayerId', coalesce(v_old->'createdByPlayerId', 'null'::jsonb),
    'createdAt', coalesce(v_old->'createdAt', 'null'::jsonb),
    'refereeToken', v_old->'refereeToken',
    'refereePlayerId', 'null'::jsonb
  );

  v_payload := jsonb_set(v_payload, array['matches', v_idx::text], p_match);

  -- powiadomienia o tym meczu (np. koniec meczu, osiągnięcia) — tylko nowe, max 40
  v_notifs := coalesce(v_payload->'planNotifications', '[]'::jsonb);
  if jsonb_typeof(p_notifications) = 'array' then
    for v_n in select * from jsonb_array_elements(p_notifications) loop
      exit when v_added >= 40;
      if (v_n->>'matchId')::bigint is distinct from v_id then continue; end if;
      if exists (
        select 1 from jsonb_array_elements(v_notifs) e where e->>'id' = v_n->>'id'
      ) then continue; end if;
      v_notifs := v_notifs || jsonb_build_array(v_n);
      v_added := v_added + 1;
    end loop;
    v_payload := jsonb_set(v_payload, '{planNotifications}', v_notifs);
  end if;

  update public.league_state
  set payload = v_payload, updated_at = v_now
  where league_id = v_league;

  return v_now;
end;
$$;
