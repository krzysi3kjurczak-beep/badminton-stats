-- v361: zabezpieczenie ligi.
-- 1) Sędzia-gość (bez konta) zapisuje TYLKO swój mecz, i tylko z ważnym kodem z linku (refereeToken).
-- 2) Niezalogowani tracą prawo zapisu całej ligi (league_state).
-- Uruchom w Supabase → SQL Editor. Krok 2 dopiero, gdy aplikacja v361 jest online.

-- ===== KROK 1: funkcja dla sędziego-gościa =====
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
begin
  v_id := (p_match->>'id')::bigint;
  if v_id is null or coalesce(p_token, '') = '' then
    raise exception 'bad_request';
  end if;

  select payload into v_payload
  from public.league_state
  where league_id = 'default'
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
  where league_id = 'default';

  return v_now;
end;
$$;

revoke all on function public.referee_save_match(jsonb, text, jsonb) from public;
grant execute on function public.referee_save_match(jsonb, text, jsonb) to anon, authenticated;

-- ===== KROK 2 (po wdrożeniu v361): niezalogowani nie zapisują ligi =====
-- drop policy if exists "league_state_insert_anon" on public.league_state;
-- drop policy if exists "league_state_update_anon" on public.league_state;
