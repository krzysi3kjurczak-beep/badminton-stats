-- Usuwanie konta innego użytkownika przez admina (v316)
-- Wklej w Supabase → SQL Editor → Run (jednorazowo)
--
-- Bez tego admin usuwał tylko zawodnika z ligi, a konto logowania zostawało
-- w auth.users. Po ponownym logowaniu tym mailem apka tworzyła zawodnika od nowa.

create or replace function public.admin_delete_user(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  -- Lista adminów jak APP_ADMIN_EMAILS w js/app.js
  if caller_email not in ('krzysi3k.jurczak@gmail.com') then
    raise exception 'Not allowed';
  end if;
  if target_user_id is null or target_user_id = auth.uid() then
    raise exception 'Invalid target';
  end if;
  delete from public.app_state where user_id = target_user_id;
  delete from auth.users where id = target_user_id;
end;
$$;

revoke all on function public.admin_delete_user(uuid) from public;
grant execute on function public.admin_delete_user(uuid) to authenticated;
