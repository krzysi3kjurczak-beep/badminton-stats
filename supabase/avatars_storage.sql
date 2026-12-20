-- Magazyn zdjęć profilowych i drużyn (v319)
-- Wklej w Supabase → SQL Editor → Run (jednorazowo)
--
-- Zdjęcia były zapisane w JSON ligi (data URL) i pobierane przy każdej synchronizacji (~90% rozmiaru ligi).
-- Teraz aplikacja wysyła je do bucketu `avatars`, a w danych trzyma tylko adres.
-- Nazwa pliku = SHA-256 zawartości (bez duplikatów, plik nigdy się nie zmienia).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Odczyt: bucket publiczny (adresy /object/public/avatars/...), polityka SELECT niepotrzebna.
-- Zapis: tylko zalogowani użytkownicy aplikacji, tylko nowe pliki (bez nadpisywania i usuwania).
drop policy if exists "avatars_insert_authenticated" on storage.objects;
create policy "avatars_insert_authenticated"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'avatars');
