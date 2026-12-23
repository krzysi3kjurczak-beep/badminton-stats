# Dźwięki w aplikacji: raport (v427, 23.12.2026)

> **Od v438 dźwięki są prawdziwymi nagraniami, a nie syntezą.** Opis poniżej dotyczy starszych wersji. Aktualna lista grup jest na początku `js/sounds.js`, a źródła nagrań w `DZWIEKI-LICENCJE.md`.

## Najważniejsze w skrócie
- Dźwięki działają od wersji **v427**.
- **Supabase nie jest obciążone w ogóle.** Dźwięki nie są plikami, które trzeba pobierać. Telefon „gra” je sam (Web Audio API, wbudowane w każdą przeglądarkę). Nie ma ruchu do sieci, nie ma ruchu do Supabase, a licencje nie są potrzebne.
- **Aplikacja prawie nic nie zyskuje na wadze.** Cały moduł to jeden mały plik `js/sounds.js` (ok. 10 KB, mniej niż jedno zdjęcie profilowe). Odtwarza się z pamięci telefonu, nawet bez internetu.
- **Ustawienia dźwięków są tylko na danym telefonie** (localStorage). Nie są wysyłane do chmury.

## Gdzie są ustawienia
- **Profil** → mały okrągły **głośniczek** obok adresu e-mail. Na przycisku nie ma napisu.
  - Głośniczek z falami: jakieś dźwięki są włączone.
  - Głośniczek przekreślony: wszystko wyłączone.
- Kliknięcie otwiera **mini okienko**:
  - **Dźwięki**: główny wyłącznik wszystkiego.
  - **Klikanie**: zwykłe guziki i przełączniki (od v436 osobno).
  - **Akcje**: sprzątanie, usuwanie, zrzut, wysyłanie, losowanie.
  - **Mecz**: gwizdki seta i meczu, punkty.
  - **Powiadomienia**: dzwonek, wiwat, serduszka.
- Włączenie grupy od razu odtwarza jej próbkę.
- Główny wyłącznik nie zmienia ustawień grup, tylko je wyszarza. Włączenie grupy włącza też główny, a wyłączenie grup go nie wyłącza (v429).

## Jakie dźwięki i kiedy
| Dźwięk | Kiedy | Grupa |
|---|---|---|
| Pop (krótki, niski, od v436) | Zwykłe guziki | Klikanie |
| Kłódka: odblokowanie / zablokowanie (metaliczne, próbka CC0) | Poprawny PIN lub biometria (funkcje admina, zmiana PIN-u, zmiana konta Google) / ręczne zamknięcie kłódki, zapisanie PIN-u | Akcje |
| Miotełka (dwa szurnięcia) | „Wyczyść” w powiadomieniach i zgłoszeniach, czyszczenie wyniku i filtrów | Akcje |
| Zgniecenie i wrzucenie do kosza | Usunięcie po potwierdzeniu, usunięcie zaznaczonych powiadomień i zgłoszeń, komunikat „Usunięto…” | Akcje |
| Migawka aparatu („klik-klak”) | Zrobienie zrzutu ekranu | Akcje |
| Wysłanie (świst w górę) | Wysłanie zgłoszenia błędu | Akcje |
| Cichy dźwięk błędu | Czerwony komunikat o błędzie | Akcje |
| **Gwizdek** | Start meczu i start każdego seta (raz, nie przy wznowieniu po pauzie) | Mecz |
| Krótki gwizdek | Koniec seta | Mecz |
| **Podwójny gwizdek** | Koniec meczu | Mecz |
| Cichy „tik” w górę / w dół | Plus punktu / cofnięcie punktu | Mecz |
| Dzwonek (dwa tony) | Zwykłe powiadomienie | Powiadomienia |
| **Wiwat + fanfara** | Złote powiadomienia (wygrana, osiągnięcie, seria, awans) | Powiadomienia |
| **Serduszko** (ciepły akord) | Powiadomienie od bliskiej osoby, reakcja od niej, wysłanie reakcji, „Powiadom” | Powiadomienia |

## Moje dodatkowe pomysły, już wdrożone
- Cichy „tik” przy każdym punkcie i odwrotny przy cofnięciu: słychać, że punkt się zapisał, bez patrzenia w ekran.
- Krótki gwizdek na koniec seta, osobny od podwójnego na koniec meczu.
- Serduszko także przy wysyłaniu reakcji i przy „Powiadom”, nie tylko przy odbieraniu.
- Wiwat nie nakłada się na podwójny gwizdek. Przychodzi sekundę po nim.
- Pop nie dubluje się z dźwiękiem akcji: gdy guzik ma swój dźwięk, gra tylko ten.
- Szybkie stukanie nie robi „karabinu”: ten sam dźwięk nie zagra drugi raz w ciągu 60 ms.
- Gdy aplikacja jest w tle, dźwięki z niej nie grają.
- Łagodny kompresor wyrównuje głośność, więc nic nie „strzela” w uszy.

## Pomysły na później (do decyzji)
1. **Prawdziwe nagrania zamiast generowanych.** Gwizdek i wiwat syntetyczne brzmią dobrze, ale nagranie z boiska byłoby bardziej „żywe”.
   - Pliki MP3 lub OGG po 5–20 KB leżałyby w aplikacji na GitHubie, nie w Supabase.
   - Moduł jest przygotowany na łatwą podmianę jednego dźwięku na plik.
2. **Suwak głośności** w okienku dźwięków.
3. **Dźwięk przy piłce setowej i meczowej**, np. „napięcie” przy 14:x.
4. **Własne dźwięki w powiadomieniach push**, gdy telefon jest zablokowany. Przeglądarki na Androidzie tego nie pozwalają: zawsze gra systemowy dźwięk powiadomienia. Tego nie da się obejść.
5. **Wibracje razem z dźwiękami** (aplikacja już ma wibracje w kilku miejscach). Można by je dodać do tego samego okienka.

## Gdzie szukać darmowych dźwięków, gdyby jednak były potrzebne pliki
Szukaj licencji **CC0** albo równie swobodnej, bez obowiązku podpisywania autora:
- **Kenney.nl** (kenney.nl/assets, paczki „Interface Sounds”, „UI Audio”): CC0, świetne popy i kliknięcia do aplikacji.
- **Freesound.org**: ogromna baza. Filtruj licencję „Creative Commons 0”. Hasła: „referee whistle”, „crowd cheer short”, „paper crumple”, „broom sweep”, „camera shutter”.
- **Pixabay Sound Effects** (pixabay.com/sound-effects): darmowe także do aplikacji, bez podpisu.
- **Mixkit** (mixkit.co/free-sound-effects): darmowe, krótkie efekty, licencja Mixkit.
- **Zapsplat.com**: darmowe po rejestracji, wymaga podpisu autora w wersji bez konta płatnego.

Wskazówki techniczne, gdyby pliki weszły:
- Pliki krótkie (poniżej 1 s), format **OGG/MP3, mono, 64 kb/s**, każdy po kilka do kilkunastu KB.
- Trzymać w folderze `sounds/` aplikacji, czyli na GitHub Pages. **Nigdy w Supabase Storage.**
- Dopisać je do `ASSETS` w `sw.js`. Pobiorą się raz przy instalacji i potem grają offline.

## Problemy i ograniczenia
- **Nie słyszałem dźwięków.** Testowałem w przeglądarce na komputerze bez odsłuchu. Sprawdziłem, że każdy z 17 dźwięków odtwarza się bez błędu i odpala w dobrym momencie: start i koniec seta, koniec meczu, punkt, powiadomienia, usuwanie, błąd. **Brzmienie trzeba ocenić na telefonie.** Jeśli coś jest za głośne, za ciche albo brzydkie, napisz które, a poprawię w kilka minut.
- **iPhone:** gdy przełącznik wyciszenia z boku telefonu jest włączony, iOS wycisza dźwięki stron. To ustawienie telefonu, nie aplikacji.
- **Pierwszy dotyk:** przeglądarka pozwala grać dopiero po pierwszym dotknięciu ekranu. Pierwszy pop po otwarciu aplikacji może się nie odezwać. To zabezpieczenie przeglądarek.
- **Dźwięki działają tylko na telefonie, który wykonuje akcję.** Ktoś, kto tylko ogląda mecz na innym telefonie, nie słyszy cudzych gwizdków. Słyszy natomiast swoje powiadomienia.
- Domyślnie dźwięki są **włączone** we wszystkich grupach. Każdy może je wyłączyć głośniczkiem.

## Pliki
- `js/sounds.js`: generator dźwięków i ustawienia (`window.BadmintonSounds`).
- `js/app.js`: `sfx()`, `SFX_BY_ACTION`, okienko `#sound-panel` (`renderSoundBtn`, `openSoundPanel`), podpięcia w meczu i w powiadomieniach.
- `css/styles.css`: `.sound-btn`, `.sound-panel`.

## Zmiany w v428
- **Zgniecenie** zrobione od nowa: szelest papieru bez basowego uderzenia, gra raz (wcześniej potrafiło zagrać dwa razy).
- Nowe dźwięki: nakręcany zegarek (przeskoki losowania serwisu), uderzenie lotki (start każdego seta, zaraz po gwizdku), koperta (przeczytane / nieprzeczytane), łączenie w serię, kostka (każde losowanie), krok samouczka. Ukończony samouczek gra wiwatem.
- Głośniczek: dwie fale = wszystko włączone, jedna fala = część, przekreślony = nic.

## Zmiany w v429
- **Wyrzucanie**: płynny świst w dół i miękkie „bum” zamiast szelestu, który przypominał losowanie.
- **Start seta**: gwizdek i po nim lotka, od razu po ustaleniu serwisu (wcześniej ok. 3,5 s później, po animacji).

## Zmiany w v430
- **Wibracje** z osobnym przełącznikiem w okienku głośniczka: start seta, koniec seta i meczu, losowanie, usuwanie, sukcesy, bliscy, błędy. Bez punktów i zwykłych kliknięć. Działają też przy wyciszonych dźwiękach. iPhone nie pozwala stronom wibrować, więc tam przełącznika nie ma.
