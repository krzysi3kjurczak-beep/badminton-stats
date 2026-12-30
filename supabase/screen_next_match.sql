-- v456: ekran meczu (tablet bez konta) zaczyna następną grę w serii debla („Zmień składy”).
-- Działa tylko z kodem z linku do trwającego meczu. Może: zakończyć ten mecz, dodać JEDEN następny z tej samej serii
-- zapisać do dwóch nowych par i do czterech nowych gości. Nie zmienia zawodników, innych meczów ani ustawień.
-- W trybie testowym pisze do kopii, tak jak referee_save_match.
-- Uruchom w Supabase → SQL Editor. Można uruchomić wiele razy.
drop function if exists public.screen_next_match(jsonb, jsonb, jsonb, text);
create or replace function public.screen_next_match(
  p_source jsonb,
  p_match jsonb,
  p_teams jsonb,
  p_token text,
  p_guests jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payload jsonb;
  v_league text := case when public.test_mode_on() then 'test' else 'default' end;
  v_idx int;
  v_old jsonb;
  v_src bigint;
  v_id bigint;
  v_team jsonb;
  v_team_id bigint;
  v_side text;
  v_ids jsonb;
  v_guest jsonb;
  v_name text;
  v_gid bigint;
  v_key text;
  v_now timestamptz := now();
begin
  v_src := (p_source->>'id')::bigint;
  if v_src is null or p_match is null or coalesce(p_token, '') = '' then
    raise exception 'bad_request_2_3'; -- „_3”: umie też rewanż po singlu (v519); „_2”: ekran wie, że może zacząć grę także po zakończonym meczu (v509)
  end if;
  if length(p_source::text) > 60000 or length(p_match::text) > 20000 or length(coalesce(p_teams, '{}'::jsonb)::text) > 4000 then
    raise exception 'too_big';
  end if;

  select payload into v_payload from public.league_state where league_id = v_league for update;
  if v_payload is null then raise exception 'no_league'; end if;

  select (t.i - 1)::int, t.m into v_idx, v_old
  from jsonb_array_elements(coalesce(v_payload->'matches', '[]'::jsonb)) with ordinality as t(m, i)
  where (t.m->>'id')::bigint = v_src
  limit 1;

  if v_old is null then raise exception 'match_not_found'; end if;
  if coalesce(v_old->>'refereeToken', '') = '' or v_old->>'refereeToken' <> p_token then raise exception 'bad_token'; end if;
  -- ktoś był szybszy na telefonie: oddajemy jego mecz
  if (v_old->>'rosterRotationNextMatchId') is not null then
    return jsonb_build_object('match_id', (v_old->>'rosterRotationNextMatchId')::bigint, 'taken', true);
  end if;
  -- v509: mecz właśnie skończony (do 12 godzin): następna gra tej samej ekipy, a zapisany wynik zostaje bez zmian
  if v_old->>'status' is distinct from 'active' then
    if v_old->>'status' is distinct from 'finished'
       or coalesce((v_old->>'finishedAt')::numeric, (v_old->>'updatedAt')::numeric, 0) < (extract(epoch from v_now) - 12 * 3600) * 1000 then
      raise exception 'match_finished';
    end if;
    p_source := v_old || jsonb_build_object('updatedAt', greatest((extract(epoch from v_now) * 1000)::bigint, coalesce((v_old->>'updatedAt')::numeric, 0)::bigint + 1));
  end if;
  if (v_old->>'refereePlayerId') is not null then raise exception 'referee_taken'; end if;
  -- v519: rewanż po skończonym singlu: te same dwie osoby, osobny mecz (nie seria), bez nowych gości i drużyn
  if jsonb_array_length(v_old->'teamA') = 1 and jsonb_array_length(v_old->'teamB') = 1 then
    if v_old->>'status' is distinct from 'finished' then raise exception 'not_doubles'; end if;
    if p_match->'teamA' is distinct from v_old->'teamA' or p_match->'teamB' is distinct from v_old->'teamB' then raise exception 'bad_players'; end if;
    select greatest(
      coalesce((select max((m->>'id')::bigint) from jsonb_array_elements(v_payload->'matches') m), 0),
      coalesce((select max(k::bigint) from jsonb_object_keys(coalesce(v_payload->'tombstones'->'matches', '{}'::jsonb)) k where k ~ '^\d+$'), 0)
    ) + 1 into v_id;
    p_match := (p_match - 'rotationFromMatchId' - 'rotationSessionId' - 'rosterRotationNextMatchId' - 'liveSet' - 'nextLineup') || jsonb_build_object(
      'id', v_id, 'status', 'active', 'sets', '[]'::jsonb, 'scoreA', 0, 'scoreB', 0, 'rematchOf', v_src,
      'teamMeta', coalesce(v_old->'teamMeta', 'null'::jsonb),
      'createdByPlayerId', coalesce(v_old->'createdByPlayerId', 'null'::jsonb),
      'refereeToken', v_old->'refereeToken', 'refereePlayerId', 'null'::jsonb, 'screenOn', true
    );
    p_source := (p_source - 'nextLineup') || jsonb_build_object('rosterRotationNextMatchId', v_id);
    v_payload := jsonb_set(v_payload, array['matches', v_idx::text], p_source);
    v_payload := jsonb_set(v_payload, '{matches}', jsonb_build_array(p_match) || (v_payload->'matches'));
    update public.league_state set payload = v_payload, updated_at = v_now where league_id = v_league;
    return jsonb_build_object('match_id', v_id, 'updated_at', v_now);
  end if;
  if jsonb_array_length(v_old->'teamA') <> 2 then raise exception 'not_doubles'; end if;

  -- nowi goście wpisani na ekranie (najwyżej 4); ktoś o tym imieniu już jest = to ta osoba
  if jsonb_typeof(p_guests) = 'array' then
    if jsonb_array_length(p_guests) > 4 then raise exception 'too_many_guests'; end if;
    for v_guest in select * from jsonb_array_elements(p_guests) loop
      v_name := left(btrim(regexp_replace(coalesce(v_guest->>'displayName', ''), '[<>[:cntrl:]]', '', 'g')), 27);
      if v_name = '' or jsonb_typeof(v_guest->'id') is distinct from 'number' then raise exception 'bad_guest'; end if;
      v_gid := null;
      select (p->>'id')::bigint into v_gid from jsonb_array_elements(coalesce(v_payload->'players', '[]'::jsonb)) p
      where lower(btrim(p->>'displayName')) = lower(v_name) limit 1;
      if v_gid is null then
        select greatest(
          coalesce((select max((p->>'id')::bigint) from jsonb_array_elements(coalesce(v_payload->'players', '[]'::jsonb)) p), 0),
          coalesce((select max(k::bigint) from jsonb_object_keys(coalesce(v_payload->'tombstones'->'players', '{}'::jsonb)) k where k ~ '^\d+$'), 0),
          -- numery nadane na ekranie nie mogą się pomieszać z nowymi
          coalesce((select max((g->>'id')::bigint) from jsonb_array_elements(p_guests) g), 0)
        ) + 1 into v_gid;
        v_payload := jsonb_set(v_payload, '{players}', coalesce(v_payload->'players', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
          'id', v_gid, 'displayName', v_name, 'isGuest', true, 'authUserId', null,
          'createdByPlayerId', coalesce(v_old->'createdByPlayerId', 'null'::jsonb),
          'createdAt', (extract(epoch from v_now) * 1000)::bigint, 'updatedAt', (extract(epoch from v_now) * 1000)::bigint
        )));
      end if;
      foreach v_key in array array['teamA', 'teamB', 'presentIds'] loop
        if jsonb_typeof(p_match->v_key) = 'array' then
          p_match := jsonb_set(p_match, array[v_key], (
            select coalesce(jsonb_agg(case when x = v_guest->'id' then to_jsonb(v_gid) else x end order by o), '[]'::jsonb)
            from jsonb_array_elements(p_match->v_key) with ordinality as e(x, o)));
        end if;
      end loop;
    end loop;
  end if;

  -- cztery różne osoby z listy zawodników
  v_ids := coalesce(p_match->'teamA', '[]'::jsonb) || coalesce(p_match->'teamB', '[]'::jsonb);
  if jsonb_typeof(p_match->'teamA') <> 'array' or jsonb_typeof(p_match->'teamB') <> 'array'
     or jsonb_array_length(p_match->'teamA') <> 2 or jsonb_array_length(p_match->'teamB') <> 2
     or (select count(distinct x) from jsonb_array_elements_text(v_ids) x) <> 4
     or (select count(*) from jsonb_array_elements(coalesce(v_payload->'players', '[]'::jsonb)) p where v_ids @> jsonb_build_array(p->'id')) <> 4 then
    raise exception 'bad_players';
  end if;

  -- numer nowego meczu: większy od wszystkich, także usuniętych
  select greatest(
    coalesce((select max((m->>'id')::bigint) from jsonb_array_elements(v_payload->'matches') m), 0),
    coalesce((select max(k::bigint) from jsonb_object_keys(coalesce(v_payload->'tombstones'->'matches', '{}'::jsonb)) k where k ~ '^\d+$'), 0)
  ) + 1 into v_id;

  -- nowe pary zapisują się jako drużyny
  foreach v_side in array array['A', 'B'] loop
    v_ids := p_match->('team' || v_side);
    select (t->>'id')::bigint into v_team_id
    from jsonb_array_elements(coalesce(v_payload->'teams', '[]'::jsonb)) t
    where jsonb_array_length(coalesce(t->'playerIds', '[]'::jsonb)) = 2 and t->'playerIds' @> v_ids
    limit 1;
    v_team := p_teams->v_side;
    if v_team_id is null and jsonb_typeof(v_team) = 'object' then
      select greatest(
        coalesce((select max((t->>'id')::bigint) from jsonb_array_elements(coalesce(v_payload->'teams', '[]'::jsonb)) t), 0),
        coalesce((select max(k::bigint) from jsonb_object_keys(coalesce(v_payload->'tombstones'->'teams', '{}'::jsonb)) k where k ~ '^\d+$'), 0)
      ) + 1 into v_team_id;
      v_payload := jsonb_set(v_payload, '{teams}', coalesce(v_payload->'teams', '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
        'id', v_team_id,
        'name', left(coalesce(v_team->>'name', ''), 40),
        'avatarUrl', null,
        'playerIds', v_ids,
        'updatedAt', (extract(epoch from v_now) * 1000)::bigint
      )));
    end if;
    if v_team_id is not null then
      p_match := jsonb_set(p_match, array['teamMeta', v_side, 'teamId'], to_jsonb(v_team_id), true);
    end if;
  end loop;

  -- zakończony mecz: skład, twórca i kod zostają takie, jakie były
  p_source := (p_source - 'nextLineup') || jsonb_build_object(
    'id', v_old->'id', 'teamA', v_old->'teamA', 'teamB', v_old->'teamB',
    'teamMeta', coalesce(v_old->'teamMeta', 'null'::jsonb),
    'createdByPlayerId', coalesce(v_old->'createdByPlayerId', 'null'::jsonb),
    'createdAt', coalesce(v_old->'createdAt', 'null'::jsonb),
    'refereeToken', v_old->'refereeToken', 'refereePlayerId', 'null'::jsonb,
    'status', 'finished', 'rosterRotationNextMatchId', v_id
  );
  p_match := p_match || jsonb_build_object(
    'id', v_id, 'status', 'active', 'sets', '[]'::jsonb, 'scoreA', 0, 'scoreB', 0,
    'createdByPlayerId', coalesce(v_old->'createdByPlayerId', 'null'::jsonb),
    'rotationFromMatchId', v_src,
    'rotationSessionId', coalesce(v_old->'rotationSessionId', to_jsonb(v_src)),
    'refereeToken', v_old->'refereeToken', 'refereePlayerId', 'null'::jsonb, 'screenOn', true
  );
  if (v_old->'rotationSessionId') is null or v_old->'rotationSessionId' = 'null'::jsonb then
    p_source := p_source || jsonb_build_object('rotationSessionId', v_src);
  end if;

  v_payload := jsonb_set(v_payload, array['matches', v_idx::text], p_source);
  v_payload := jsonb_set(v_payload, '{matches}', jsonb_build_array(p_match) || (v_payload->'matches'));

  update public.league_state set payload = v_payload, updated_at = v_now where league_id = v_league;
  return jsonb_build_object('match_id', v_id, 'updated_at', v_now);
end;
$$;

revoke all on function public.screen_next_match(jsonb, jsonb, jsonb, text, jsonb) from public;
grant execute on function public.screen_next_match(jsonb, jsonb, jsonb, text, jsonb) to anon, authenticated;
