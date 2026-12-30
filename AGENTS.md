# Badminton App — wskazówki dla agenta

**Zawsze czytaj i aktualizuj `docs/HANDOFF.md` po większych zmianach** — to pełna dokumentacja projektu.

## Projekt
PWA HTML/CSS/JS (vanilla), mobile-first, ciemny motyw, akcent `#3dd68c`.

- **Live:** https://krzysi3kjurczak-beep.github.io/badminton-stats/
- **Cache:** `badminton-stats-v528` (`sw.js` + `APP_CACHE_VER` w `index.html`)
- **Dane:** `STATE_VERSION = 27` w `js/app.js`

## Pliki kluczowe
| Plik | Rola |
|------|------|
| `js/app.js` | Logika UI (~17k linii), stan, mecze live, statystyki, planowanie, powiadomienia, merge |
| `js/cloud.js` | Supabase auth + realtime + push/pull |
| `js/pilot.js` | Pilot z opaski: guziki muzyki (Media Session) dodają punkty w secie na żywo |
| `js/screen.js` | Ekran meczu na tablecie: link/QR, tryb „tylko ten mecz”, zapis kodem z linku |
| `js/tv.js` | Telewizor jako ekran meczu: adres `…/tv`, kod QR na telewizorze, parowanie kanałem `tv-KOD` |
| `js/live.js` | Natychmiastowe punkty: mała wiadomość na żywo obok zapisu ligi, pilnowanie zgubionych zmian |
| `js/push.js` | Web Push (subskrypcja, lokalny push) |
| `js/config.js` | URL + anon key (puste = tylko lokalnie) |
| `css/styles.css` | Style |
| `docs/HANDOFF.md` | **Pełny handoff — czytaj najpierw** |
| `docs/SUPABASE-SETUP.md` | Setup chmury |

## Dane
- **Lokalnie:** `localStorage` → `badminton-app-state`
- **Chmura:** Supabase `app_state` (profil) + `league_state` (liga `default`)
- **Powiadomienia:** `planNotifications[]` w stanie ligi (nie osobna tabela)
- **Nowy mecz:** `matches.unshift()` + `saveState()`; FAB → planowanie / nowy mecz

## Konwencje
- Zawodnik: `{ id, displayName, isGuest?, authUserId? }` — nazwy unikalne (case-insensitive)
- Gość z claim: `pendingClaim.token`, link `?claim=ID&t=TOKEN`
- Drużyna: `{ id, name, avatarUrl?, playerIds }`; debel: `teamMeta.A/B`
- Mecz: `status: active|finished`; `scoreA/B` = wygrane sety; `liveSet` podczas gry
- Seria debla: `rotationSessionId`, `rotationFromMatchId`
- Statystyki: `computePlayerStats()` → `{ singles, doubles, combined }`
- Po zmianach: podbić cache (`sw.js`, `index.html` APP_CACHE_VER + `?v=` na JS/CSS)
- **Bezpieczeństwo (v361):** niezalogowani nie zapisują `league_state` — sędzia-gość tylko przez RPC `referee_save_match` (`supabase/referee_secure.sql`, kod `m.refereeToken`); `send-push` wymaga tokenu zalogowanego użytkownika
- **Punkt po punkcie (v361):** set liczony plusami ma `pts` („AB…”) i `ptt` (0,1 s); `getSetPointLog` odrzuca niezgodne i „dojeżdżane” szybkim klikaniem
- **Planowanie (v365):** plan = jedna lista osób `roster[id]={t,s:in|no|out}` → `pool` (kolejność zapisów, ponad skład = rezerwa), pola `court`, `notes`; bez kortów/stron A/B (`slots` puste, stare migruje `normalizePlannedSession`); start meczu = `startMatchFromPlan` → zwykły formularz (`draft.fromPlanId`); archiwizacja 5 h po terminie, archiwum tylko w panelu admina
- **Powiadomienia osobiste (v365):** `player.personalNotify {on,toPlayerId}` + typy `personal_*`; nigdy, gdy odbiorca gra lub sędziuje ten mecz
- **Admin (v359):** kolor `--admin` (fiolet `#a78bfa`); akcja dostępna tylko dzięki adminowi → klasa `admin-only` / `adminOnlyClass(ownRight)`; panel admina w profilu pod „Wyloguj się”, odblokowanie PIN-em (`adminPanelUnlocked`, blokuje się po wyjściu z profilu)
- **Sędzia (v390):** prośba (`refereeRequestPlayerId/At`, ważna 5 min) → okno `#referee-ask` u grających i admina, pierwsza decyzja wygrywa (`refereeRequestDecision`); link sędziowski bez zgody; grający usuwa, sędzia rezygnuje; zmiana sędziego w trakcie seta → `breakLivePointLog` (`pbpBad`, set poza statystykami punkt po punkcie)
- **Welcome (v153):** rola w `sessionStorage` (`badminton-app-role`: `spectator`|`player`); kibic = stats+mecze bez FAB/profili; logout → welcome
- **Zrzuty (v387–v402):** aparat `#shot-btn` → zrzut widoku bez paska, menu i dymków; tylko IndexedDB `badminton-shots` (bez Supabase, bez syncu); „Moje zrzuty” `#shots-btn` — przytrzymanie zaznacza, Do galerii/Udostępnij/Usuń; dymek „zrzut na pamiątkę” (`findShotSuggestion`) + ramka `addShotMemoryFrame`
- **Zaznaczanie (v396):** przytrzymanie, zielona obwódka bez kółek, `renderSelectAllBar` + akcje `renderNotifTool` w `.shot-tools`; powiadomienia usuwa też przesunięcie w bok (v402)
- **v402:** ekran nie gaśnie przy meczu/secie na żywo (`syncWakeLock`); cofnięcie punktu strzałką lub przesunięciem wyniku w dół (`undoLastLivePoint`); „Ty kontra …” na profilu rywala → Konfrontacja (`openRivalH2H`, wstecz do rywala); `monthly_summary` za poprzedni miesiąc tylko przy rozegranych meczach
- **Ikona (v403):** `icon-*.png` pełny kwadrat z tłem, osobne `icon-maskable-*`; profil: karta Bezpieczeństwo zawsze pod imieniem; pusta lista planów z przyciskiem „Zaplanuj grę”
- **Instalacja (v405):** pływający baner `#pwa-install` dla zalogowanych w przeglądarce (krzyżyk = do końca sesji) → okno `#install-sheet`; po instalacji Android otwiera aplikację (`openInstalledAppNow`). SW bez przeładowań (v404)
- **Profil (v406):** karta Forma (`renderFormCard`) pod miejscem w rankingu (sam numer), u zawodnika i drużyny; podium rankingu (v407) = obwódka złoto/srebro/brąz, w profilu sam kolorowy numer; ex aequo = to samo miejsce
- **v411:** wynik seta z okna `#score-pick` ściśle wg przepisów (`isValidFinalSetScore`), bez wpisywania; na żywo „Cofnij punkt”/„Wyczyść”, niepełny set tylko anulować (czas odjęty od meczu); seria debla → „Zakończ grę”, `deferNotify` + `notifySeriesFinished`; „koniec gry” bliskim sam po 15 min (`processPersonalAutoSend`); podsumowania miesiąca/roku o 20:00 (`getDueSummaryPeriods`, błękit); `bug_report` (fiolet) do `player.appAdmin`; ikony push: od v426 zawsze ikona apki + `badge-96.png`; „Wyczyść” w centrum usuwa od razu
- **Dźwięki (v427):** `js/sounds.js` — Web Audio, bez plików i bez Supabase; `sfx(name)` w app.js, ustawienia w `localStorage` `badminton-sounds` (główny + Kliknięcia/Mecz/Powiadomienia), głośniczek `.sound-btn` w profilu → `#sound-panel`; nowy guzik bez dźwięku specjalnego dostaje pop sam, dźwięk akcji → wpis w `SFX_BY_ACTION`
- **Nagrania (v523):** `js/sound-data.js` ma własny numer `?v=s523` w `index.html` i `SOUNDS` w `sw.js`; zmieniać oba tylko, gdy zmienią się nagrania (inaczej każdy pobiera 0,5 MB przy każdej wersji)
- **Pomysły odłożone:** serwis zwycięzcy seta (pytać przy propozycjach)

## Pułapki
- `await` tylko w `async` handlerach (v151/v152 — martwa apka przy błędzie składni)
- Share Messengera/WhatsApp: nie `navigator.share({files})` jako pierwszy krok
- `?claim=` / `?join=` / `?plan=` → welcome z wyróżnionym „Graj jako zawodnik”, potem auth
- **Centrum powiadomień** montowane na `#app` — handlery na `document`, nie `#content`
- Pasek usuwania powiadomień: `pointer-events: auto` na `.notif-list-select-bar`
- Przyciski z `data-match-id` + `data-action` — ogólny handler listy ignoruje elementy z `data-action`
- Commit/push **tylko na prośbę użytkownika**
- Nie commitować: `_live_app.js`, `fonts/roboto-mono*`, `supabase/.temp/`

## Push (Windows)
```powershell
& "C:\Program Files\Git\bin\git.exe" add .
& "C:\Program Files\Git\bin\git.exe" -c user.name="krzysi3kjurczak-beep" -c user.email="krzysi3kjurczak-beep@users.noreply.github.com" commit -m "..."
& "C:\Program Files\Git\bin\git.exe" push
```