# Handoff — Badminton App (grudzień 2026)

**Dla nowego agenta:** przeczytaj ten plik **w całości** przed zmianami. To jedyne źródło prawdy o projekcie. Po większych zmianach **zaktualizuj ten dokument** i podbij cache (checklist na końcu). Skrót: `AGENTS.md`.

---

## Szybki start

| Co | Gdzie |
|----|--------|
| **Live (GitHub Pages)** | https://krzysi3kjurczak-beep.github.io/badminton-stats/ |
| **Repo** | `krzysi3kjurczak-beep/badminton-stats` |
| **Gałąź** | `main` |
| **Ostatni push** | v537 (1.01.2027) |
| **Cache PWA** | `sw.js` → `badminton-stats-v537`; `index.html` → `APP_CACHE_VER = '537'` |
| **Skrypty** | `js/app.js?v=529`, `js/cloud.js?v=529`, `js/push.js?v=529`, `css/styles.css?v=529`, `css/desk.css?v=529`, `js/desk.js?v=529`, `js/logo.js?v=529` |
| **Wersja danych** | `STATE_VERSION = 27` w `js/app.js` |
| **Motyw** | Mobile-first PWA, ciemny UI, akcent `#3dd68c` |
| **Język UI** | Polski |

Lokalny dev: `node serve.js` → otwórz IP:3456 na telefonie (ta sama sieć Wi‑Fi).

---

## Architektura (jednym zdaniem)

Jednoplikowa aplikacja **HTML + CSS + vanilla JS** (bez bundlera): stan w `localStorage`, opcjonalna synchronizacja **Supabase** (profil + wspólna liga), render przez `innerHTML` + delegacja zdarzeń na `#content`.

```
index.html
  ├── css/styles.css
  ├── js/config.js          (URL + anon key Supabase — gitignored w produkcji użytkownika)
  ├── js/cloud.js           (auth, push/pull, realtime league_state)
  └── js/app.js             (~17k linii: UI, mecze live, statystyki, planowanie, powiadomienia, merge)
  ├── js/push.js            (Web Push: rejestracja subskrypcji, lokalny push)
sw.js                       (service worker, precache)
manifest.json               (PWA)
supabase/*.sql              (schema bazy)
docs/                       (ten plik + setup Supabase/Google)
```

**Brak frameworka, brak testów automatycznych, brak TypeScript.**

---

## Przechowywanie danych

### Lokalnie (`localStorage`)

| Klucz | Zawartość |
|-------|-----------|
| `badminton-app-state` | Cały stan aplikacji (liga + sesja) |
| `badminton-ui-state` | UI: zakładka, otwarty mecz, profil, `reopenMatchEdit` |
| `badminton-sync-meta` | Metadane syncu chmurowego (legacy); od v299 per konto: `badminton-sync-meta:<user_id>` |
| `badminton-biometric-store` | WebAuthn credential IDs per user |
| `badminton-install-dismiss` | Ukrycie banera instalacji PWA |
| `badminton-shot-suggest` | Lista kluczy wydarzeń, przy których pokazano już dymek „zrzut na pamiątkę” (`m-<id>`, `ach-<id>`, `rank1-<rok>`, `month-<RRRR-MM>`; maks. 300) |
| `badminton-shot-hint-2` | Jednorazowa podpowiedź samouczka o aparacie i „Moich zrzutach” (v400; stary klucz `badminton-shot-hint`) |

### IndexedDB

| Baza | Zawartość |
|------|-----------|
| `badminton-shots` | Zrzuty ekranu (`{ id, name, blob, createdAt }`). **Tylko na tym urządzeniu i w tej przeglądarce** — bez Supabase, bez limitu liczby (od v395). Aplikacja prosi o `navigator.storage.persist()`; wyczyszczenie danych przeglądarki kasuje zrzuty niezapisane w galerii telefonu |

### `sessionStorage`

| Klucz | Zawartość |
|-------|-----------|
| `badminton-pending-claim` | `{ playerId, token }` — deep link przejęcia gościa |
| `badminton-pending-join` | `{ token }` — deep link zaproszenia do ligi |
| `badminton-pending-plan` | `{ token }` — deep link planowania treningu (`?plan=`) |
| `badminton-app-role` | `'spectator'` \| `'player'` — wybór roli z ekranu powitalnego (tylko `sessionStorage`) |
| `badminton-serve-picker-match` | ID meczu z aktywnym serve pickerem |
| `badminton-referee-session` | `{ matchId, joinedAt }` — aktywna sesja trybu sędziego (link `?referee=` lub po zatwierdzeniu prośby) |
| `badminton-pending-referee` | ID meczu z URL `?referee=` przed wejściem w sesję |

### Supabase (gdy `js/config.js` skonfigurowany)

| Tabela | Zawartość |
|--------|-----------|
| `app_state` | `user_id` → JSON profilu (`userSession`, `pinHash`, powiadomienia) |
| `league_state` | `league_id = 'default'` → JSON ligi (`players`, `teams`, `matches`, `plannedSessions`, **`planNotifications`**, **`pushSubscriptions`**, `tombstones`, `signupInvites`, `leagueResetAt`) |

**Realtime:** subskrypcja zmian `league_state` → `applyLeagueState` z `merge: false` gdy `cloud.leagueResetAt > local`.

**Usuwanie (v21+):** `recordLeagueTombstone()` + filtrowanie przed merge — tombstone zawsze wygrywa. Push ligi przez `exportLeagueState()`.

**Wyzeruj ligę (v22+):** zostają tylko zawodnicy z `authUserId`; `leagueResetAt` wymusza pełne nadpisanie u wszystkich klientów (bez merge ze starym localStorage). ~~Admin v229: jednorazowy `adminRepairLeagueOnce()`~~ — **usunięte v259** (kasowało ligę przy pierwszym logowaniu admina na nowym urządzeniu). SQL awaryjny: `supabase/league_reset_keep_accounts.sql`.

**Bez `config.js`:** tylko lokalnie; `matchPermissionsActive()` zwraca `false` → edycja meczów dla wszystkich.

Instrukcje setup: `docs/SUPABASE-SETUP.md`, `docs/GOOGLE-LOGIN.md`.

---

## Model danych

### Zawodnik (`players[]`)

```js
{
  id: number,                    // kolejne int, unikalne
  displayName: string,           // unikalne case-insensitive w lidze
  isGuest?: boolean,             // gość bez konta
  authUserId?: string,           // UUID Supabase po rejestracji
  avatarUrl?: string,            // data URL lub URL
  createdByPlayerId?: number,  // kto dodał gościa
  pendingClaim?: {               // zaproszenie gościa → pełne konto
    token: string,
    createdAt: number,
    email?: string,              // opcjonalne wiązanie (rzadko używane)
    lastSharedAt?: number,
    lastSharedVia?: string,
  },
  updatedAt?: number,
}
```

### Drużyna (`teams[]`)

```js
{ id, name, avatarUrl?, playerIds: [id1, id2], updatedAt? }
```

### Mecz (`matches[]`)

```js
{
  id, date, teamA: [playerId...], teamB: [...],
  scoreA, scoreB,              // liczba WYGRANYCH setów (nie punkty!)
  status: 'active' | 'finished',
  result?: 'win' | 'draw',
  winnerId?: number,
  sets: SetRow[],
  updatedAt?, createdAt?,
  matchClock?: { elapsedSec, status: 'idle'|'running'|'stopped', lastTickAt, startedAt },
  matchTiming?: { restSec, breakPeriods[], phase, phaseStartedAt },
  firstSetStartedAt?, warmupStartedAt?,
  liveSet?: LiveSet,          // trwający set (tylko gdy active)
  serveDuel?: { startedAt, serveSec, serveTickAt, startedByPlayerId },
  teamMeta?: { A: { name?, avatarUrl?, teamId? }, B: {...} },  // deble
  tempGuests?: { [negativeId]: 'Imię' },  // goście tymczasowi w trakcie meczu
  isArchive?: boolean,
  rotationSessionId?: number,     // ID korzenia serii (debel rotacja składów)
  rotationFromMatchId?: number,   // poprzedni mecz w serii
  planMeta?: { sessionId, slotId, token? },  // mecz utworzony z planowania
  refereePlayerId?, refereeGuest?, refereeGuestName?, refereeRecord?,
}
```

### Set (`sets[]`)

```js
{ n, scoreA, scoreB, status: 'live'|'finished', durationSec?, firstServer?: 'A'|'B' }
```

### `liveSet` (runtime)

```js
{
  n, scoreA, scoreB, elapsedSec,
  status: 'idle'|'running'|'paused'|'serve_pending',
  lastTickAt, firstServer?, serveSec?,
}
```

### Zaproszenie do ligi (`signupInvites[]`)

```js
{ token: uuid, invitedByPlayerId?, createdAt, lastSharedAt?, lastSharedVia? }
```

### Planowanie (`plannedSessions[]`, v23+)

```js
{
  id, token,                    // link: ?plan=<token>
  createdByPlayerId,
  scheduledAt,                  // ISO datetime
  placeId,                      // PLAN_VENUES (hardcoded)
  defaultFormat: 'singles' | 'doubles',
  courtCount: 1–4,
  status: 'open' | 'started' | 'cancelled',
  pool: [playerId],             // wielokortowość: zapis przez link
  slots: [{
    id, label, format,
    teamA: (id|null)[], teamB: (id|null)[],
    startedMatchId?,             // po starcie kortu
  }],
  createdAt, updatedAt,
}
```

**Flow:** FAB tylko w Planowaniu (konto wymagane) → link → logowanie → dołączenie (singiel 1 kort: auto A/B; debel 1 kort: wybór strony; multi: pula) → organizator przypisuje z puli → start pełnego kortu tworzy normalny `match`.

### Powiadomienia in-app (`planNotifications[]`, v246+)

Przechowywane w **stanie ligi** (sync między urządzeniami). To **nie** osobna tabela — tablica w `league_state.payload`.

```js
{
  id: number,
  type: string,           // patrz lista typów poniżej
  playerId: number,       // odbiorca
  sessionId?, matchId?, token?, joinToken?,
  fromPlayerId?, joinPlayerId?,
  dedupeKey?, meta?, createdAt, readAt?,
}
```

**Typy aktywne:** `invite`, `league_invite`, `join`, `plan_updated`, `plan_cancelled`, `plan_started`, `plan_assigned`, `plan_leave`, `plan_decline`, `plan_info`, `plan_reminder_24h`, `plan_reminder_2h`, `match_finished_won`, `match_finished_lost`, `match_finished_draw`, `referee_assigned`, `win_streak`, `achievement`, `rank_up`, `monthly_summary` (v402), `referee_request`, `referee_approved`, `referee_rejected` oraz osobiste `personal_*` (od bliskich, różowe).

**Złote (gratulacje):** `GOLD_NOTIF_TYPES` = wygrany mecz, osiągnięcie, seria, awans w rankingu, podsumowanie miesiąca.

**Wyłączone / ukryte:** `match_set_won`, `match_set_lost` — nie generowane (v267).

**Kluczowe funkcje:** `queueLeagueNotification()`, `processIncomingPlanNotifications()`, `showNotifFloatingBanner()`, `openPlanNotification()`, `deletePlanNotificationsByIds()`.

**Push:** `dispatchPlanPush()` → Edge Function `send-push`; lokalnie `showLocalPlanPush()` + baner 4 s gdy apka widoczna.

**Preferencje kategorii (v384–v393):** kategorie `games` (plany + zaproszenia), `reminders`, `matches` (wyniki + sędziowanie), `progress` (osiągnięcia, seria, ranking, podsumowanie miesiąca), `referee`; mapowanie typ → kategoria w `NOTIFICATION_CATEGORY_BY_TYPE`. Powiadomień osobistych **nie da się wyłączyć** (osobna różowa karta w profilu, `player.personalNotify`). Włączenie powiadomień na telefon włącza wszystkie kategorie; lista rodzajów rozwinięta, gdy push włączony (`notifManageOpen = null` = idź za pushem). Zapis w `userSession.notificationPrefs` + kopia na `player.notificationPrefs`.

**Kluczowe funkcje (v297):** `normalizeNotificationPrefs()`, `shouldDeliverNotificationToPlayer()`, `renderProfileNotificationsCard()`.

### `pushSubscriptions` (v250+)

Mapa `{ [playerId]: PushSubscriptionJSON }` w stanie ligi — używana przez backend do wysyłki Web Push.

### `userSession`

```js
{
  playerId, avatarUrl, notifications: boolean,
  notificationPrefs?: { invites, plans, matches, referee },  // v297
  loggedIn: boolean, authEmail?,
  pinHash?: string,   // SHA-256(PIN + userKey), tylko w profilu chmurowym
}
```

### Tombstones (`leagueTombstones`)

```js
{ matches: { [id]: deletedAt }, players: {}, teams: {} }
```

---

## Autentykacja i onboarding

### Ekran powitalny (wybór roli) — v153

Przed logowaniem użytkownik **musi wybrać rolę** (`sessionStorage` → `badminton-app-role`):

| Rola | Wartość | Zachowanie |
|------|---------|------------|
| **Kibic** | `spectator` | Bez logowania; zakładki **Statystyki** + **Mecze**; **Zawodnicy** ukryci; brak FAB; brak profili; nagłówek „Zaloguj się i graj” |
| **Zawodnik** | `player` | Bramka logowania (`renderAuthScreen` z chmurą lub `renderPlayerLocalAuthScreen` bez `config.js`) |

**Kiedy welcome:** cold start (brak roli), po **każdym wylogowaniu** (`clearSessionRole()`), po zamknięciu apki.

**Funkcje:** `needsWelcomeScreen()`, `shouldShowPlayerAuthChrome()`, `isSpectatorMode()`, `enforceSpectatorTabAccess()`, `canCreateMatch()` → `false` dla kibica.

**Deep linki `?claim=` / `?join=`:** welcome z wyróżnioną kartą „Graj jako zawodnik” + baner zaproszenia (nie pomijają welcome).

### Bramka logowania (po wyborze zawodnika)

- `shouldShowPlayerAuthChrome()` — rola `player`, brak `userSession.loggedIn`
- `shouldShowAuthChrome()` — alias do powyższego
- `needsInviteAuthScreen()` — deep link w sesji (baner na welcome/auth)
- Bez Supabase: `renderPlayerLocalAuthScreen()` — „Kontynuuj lokalnie” + hint o `config.js`

### Rejestracja e-mail

- **Confirm email OFF** w Supabase (Providers → Email) — konto aktywne od razu po e-mail + hasło + PIN
- `completeEmailRegistration()` → `signUpWithEmail()`; jeśli brak sesji, fallback `signInWithPassword()`
- Walidacja po polsku (`formatAuthError`, `novalidate` na formularzu); kostka losuje hasło (jak przy nazwie drużyny)
- PIN 4 cyfry przy rejestracji → `setUserPin()` po pierwszym logowaniu
- Google OAuth: `signInWithGoogle()` — nie działa w webview Messengera/Instagram (`isInAppBrowser()` → ostrzeżenie)

### Przejęcie konta gościa (`?claim=PLAYER_ID&t=TOKEN`)

1. `parseClaimFromUrl()` → `sessionStorage` + `inviteAuthMode = 'guest'` + rola `player` (pomija welcome i kibica)
2. Od razu ekran auth (Google + e-mail) — bez welcome i kibica; domyślnie zakładka „Załóż konto”
3. Po rejestracji/logowaniu: `tryApplyGuestClaim(user)` w `finishAuthSession()` (`allowGuestClaim: true`) — **nie** przy samym otwarciu linku
   - Ten sam `player.id`, `isGuest=false`, `authUserId=user.id`
   - Mecze/statystyki/drużyny zostają (ID się nie zmienia)
   - **Jednorazowe** — po claim token nieważny
   - Przy linku na nowym urządzeniu: bez lokalnego gościa rejestracja **czeka** na sync ligi (`claimPending`); po `applyLeagueStateUiFromCloud()` → `tryRetryGuestClaimAfterLeagueSync()`
   - Przy aktywnym `?claim=` nie tworzy nowego zawodnika — czeka na sync lub łączy z gościem po tokenie z linku
   - Token z linku działa nawet gdy `pendingClaim` nie zdążył zsynchronizować się z chmury
   - Po błędnym utworzeniu duplikatu: `repairFailedGuestClaimMerges()` łączy gościa ze statystykami z pustym kontem (np. Milan/Mlian)
   - Przy aktywnym `?claim=` nie łączy gościa po samym imieniu — tylko po tokenie z URL
   - Zalogowany użytkownik z profilem otwierający link testowy — claim ignorowany (gość zostaje gościem)
4. Admin w profilu gościa: „Wyślij link do przejęcia konta” / „Kopiuj link” (panel `renderGuestClaimAdminCard`)
5. → automatycznie panel użytkownika (PIN, avatar, instalacja)

### Zaproszenie nowego gracza (`?join=TOKEN`)

1. `parseJoinFromUrl()` → `signupInvites` rozwiązywane po syncu
2. Ekran **welcome** z banerem „X zaprasza” → wybór roli → „Graj jako zawodnik” → rejestracja
3. FAB **Zaproś nowego gracza** — udostępnia tekst + link (jak sędziowanie), bez samej grafiki

### PIN i biometria

- PIN: 4 cyfry, pola `.pin-input` — `bindPinInputGuards()` (tylko cyfry)
- Hash: `hashPin(pin, userKey)` w `userSession.pinHash`
- Operacje chronione: usuwanie drużyny/zawodnika, reset statystyk, zmiana Google, usunięcie konta
- WebAuthn opcjonalnie (`hasBiometricEnrolled`, `verifyDeviceBiometric`)

---

## Zaproszenia i udostępnianie

### Źródła zaproszeń

| Akcja | Funkcja |
|-------|---------|
| FAB → Zaproś nowego gracza | `createSignupInvite()` → share sheet |
| Profil gościa → Wyślij link do przejęcia konta | `ensureGuestClaimToken()` → `shareTextInvite()` (tekst + link, native share) |
| Profil gościa → Kopiuj link | schowek: tekst + URL `?claim=` |

### Share sheet (`openInviteShareSheet`, `dispatchInviteShare`)

**Gość / nowy gracz:** tylko tekst + klikalny URL (`navigator.share` lub schowek) — **bez grafiki PNG**.

**Sędziowanie / kibicowanie:** tekst + link (bez grafiki).

**Inne (legacy):** kanały z grafiką PNG w schowku — tylko jeśli sheet zostanie otwarty dla innego typu payloadu.

**Ważne (ograniczenia platform):**
- **Nie używać** `navigator.share({ files })` dla zaproszeń gościa / do ligi — Messengery często wysyłają sam obrazek bez linku
- Baner PNG: `generateInviteShareImage()` — tylko dla legacy share sheet

### Deep linki

```
https://.../badminton-stats/?claim=3&t=uuid      → przejęcie gościa
https://.../badminton-stats/?join=uuid           → zaproszenie do ligi
https://.../badminton-stats/?plan=token          → zaplanowana gra
https://.../badminton-stats/?match=ID            → otwarcie meczu (push/deep link)
https://.../badminton-stats/?referee=ID          → tryb sędziego (link do meczu)
https://.../badminton-stats/?watch=ID            → oglądanie meczu (kibic)
```

Po parsowaniu query usuwane przez `history.replaceState` (zostaje w `sessionStorage`).

---

## Tryb sędziego (v203–v204, przebudowa v390–v391)

- **Link** `?referee=MATCH_ID` (+ kod `m.refereeToken`) → sesja w `sessionStorage` (`badminton-referee-session`). Sędzia z linku **nie potrzebuje zgody**; zalogowany wchodzi od razu jako sędzia. Link otwarty przez uczestnika meczu jest odrzucany.
- **Sędzia:** konto zalogowane **lub** gość z imieniem (`refereeGuest`, `refereeGuestName`); gość zapisuje tylko przez RPC `referee_save_match` (v361).
- **Prośba o sędziowanie** (kibic lub zawodnik spoza meczu, tylko mecz aktywny bez sędziego): `requestRefereeRole` → `refereeRequestPlayerId/At` (ważna 5 min, `REFEREE_REQUEST_TTL_MS`). U **wszystkich grających i admina** wyskakuje okno `#referee-ask` (`syncRefereeAskPopup`, sprawdzanie co 1,5 s) — nie centrum powiadomień. **Pierwsza decyzja wygrywa** (`decideRefereeRequest` najpierw odświeża ligę z chmury, zapisuje `refereeRequestDecision {playerId, ok, byPlayerId, at}`); proszący dostaje wynik (`checkRefereeRequestOutcome`) i przy zgodzie wchodzi od razu w tryb sędziego.
- **Usunięcie / rezygnacja:** grający może „Usuń” sędziego (z potwierdzeniem), sędzia może zrezygnować (`resignRefereeRole`; gość czeka na `flushLeaguePush`). Punkty zostają.
- **Zmiana sędziego w trakcie seta** → `breakLivePointLog`: set dostaje `pbpBad`, więc **nie liczy się do statystyk punkt po punkcie** (wynik seta się liczy).
- **UI:** chip „Sędziujesz jako {imię}”; w trybie sędziego zamiast dolnego menu niebieski kafelek „Tryb sędziego” z gwizdkiem (`.bottom-nav__referee`); gwizdek to liniowa ikona `WHISTLE_ICON`. Kolor sędziego: niebieski (`.app--referee` podmienia `--accent`) — **nigdzie indziej nie używać niebieskiego jako akcentu**.
- Po zakończeniu meczu przez sędziego-gościa: przejście w tryb kibica na tym meczu.

---

## Mecze na żywo — logika kluczowa

### Fazy meczu (`getMatchPhase`)

`warmup` → `serve_duel` (1. set) → `live` (set trwa) → `break` (pauza seta) → kolejny set

### Zegary

- Główny zegar meczu startuje przy **1. secie** (`firstSetStartedAt`)
- Przed 1. setem: sub-zegar rozgrzewki (niebieski)
- Między setami: sub-zegar przerwy (żółty); główny zegar leci dalej
- Set live: własny zegar; pauza tylko w overlay (`pauseLiveSet` → `paused`)

### Rozegranie seta

1. Serve picker (kto serwuje) — `renderServePickerOverlay`, `finalizeServeSide`
2. Overlay seta — `renderSetPlayOverlay`, `setPlayOpen = true`
3. Punkty: `adjustLiveScore` → `immediatePush`; auto-koniec przy `isSetComplete()` (21+ z 2 pkt przewagi, 30 max)
   - **Cofnięcie ostatniego punktu (v402):** po każdym plusie na 4 s pojawia się mała strzałka cofania w rogu pola wyniku (`showLiveUndoChip`, ruch w dół podpowiada gest); dotknięcie albo **przesunięcie wyniku w dół** (≥45 px) → `undoLastLivePoint`. Cofa tylko, gdy ostatni punkt w `pts` należy do tej strony (inaczej komunikat), więc zapis punkt po punkcie zostaje poprawny
   - **Ekran nie gaśnie (v402):** `syncWakeLock()` (wołane z `updateAppChrome`, `softUpdateMatchDetail`, `visibilitychange`) trzyma Screen Wake Lock, gdy `shouldKeepScreenOn()` — otwarty set, losowanie serwisu albo strona aktywnego meczu. W innych widokach blokada jest zwalniana. Wymaga przeglądarki z Wake Lock API (Android Chrome; iPhone — Safari 16.4+, aplikacja z ekranu głównego od iOS 18.4)
4. **Zakończ set:** `finishLiveSet` → `syncScoresFromSetForm` → `commitLiveSet`
   - Sync wyniku: **nie nadpisuj** wyniku z +/- zerami z pól formularza (`domA+domB >= modelA+modelB`)
   - Po commicie: `beginLiveSettling(3000)` — ochrona przed nadpisaniem ze zdalnej kopii

### Zakończony set — UI

- Klik w wiersz seta → `setDetailN` → podgląd (`renderSetDetailOverlay`)
- Edytuj / Usuń (gdy `canEditSetScores`)
- Zakończony mecz: edycja setów po „Edytuj mecz” (`reopenMatchEdit`)

### Uprawnienia

| Akcja | Kto |
|-------|-----|
| Podgląd meczów / live | wszyscy |
| Nowy mecz | zalogowany z kontem Supabase (`canCreateMatch`) |
| Edycja/usuwanie meczu, setów, live | uczestnik meczu **lub** admin |
| Admin | `APP_ADMIN_EMAILS` w `app.js` |

`canEditMatch(m)`, `canEditSetScores(m)`, `isMatchPlayableLive(m)` — sprawdzać przed akcjami.

### Status „W GRZE”

- Chip `ingame-chip` tylko gdy `isMatchPlayableLive(m)` (aktywny mecz + uczestnik może wejść)
- Klik → `openMatch(id)`

---

## Synchronizacja multi-device

### Przepływ zapisu

```
saveState({ immediatePush? })
  → localStorage
  → debounced push (cloud.js) lub immediatePush przy live
  → flushPush() najpierw mergeLeagueFromCloud(), potem upsert
```

### Merge meczów (`mergeMatchByUpdatedAt`)

Kolejność reguł (skrót):

1. Lokalnie zakończony set, zdalnie wciąż `liveSet` → **preferuj lokalny** (`isSetFinishedInMatch`)
2. Lokalny aktywny set, zdalnie brak → preferuj lokalny (jeśli `lT >= rT`)
3. Zdalne anulowanie live + nowszy `updatedAt` → preferuj zdalny
4. `openProtected` — otwarty widok seta / serve picker / `isLiveSettling()` → chroni lokalny stan (~1 s tolerancja)
5. Domyślnie: nowszy `updatedAt` wygrywa
6. Oba mają ten sam live set → `mergeActiveLiveSetScores` (nowszy czas lub wyższa suma punktów)

### Merge czasu (`mergeMatchTimings`)

- **Max** elapsed dla meczu, seta, rozgrzewki, przerwy (nigdy nie cofaj czasu w dół)
- Status zegara z wyniku merge, nie „running zawsze wygrywa”

### Po merge

`scrubGhostLiveSet()` → `repairSetRows()` → `recalcMatchScores()` (wynik meczu = liczba wygranych setów)

### UI bez pełnego renderu

- `softUpdateMatchDetail(m, remoteHints)` — aktualizuje DOM meczu przy realtime
- `reconcileRemoteMatchView(before, after)` — hinty: `closeSetPlay`, `mountSetPlay`, `liveSetEnded`
- `pendingRemoteMatchUi` — bufor hintów między merge a paint

---

## Centrum powiadomień (v267–v269)

### UI
- **Dzwonek** w pasku górnym (`#notif-center-btn`, `#notif-center-badge`) — widoczny dla zalogowanych z kontem (nie kibic)
- **Panel** montowany na `#app` jako `#notif-center-root` (NIE w `#content`!)
- **Pływający baner** ~4 s (`#notif-float`) przy nowym powiadomieniu — tap otwiera szczegóły
- Stare zielone banery w treści usunięte (`mountPlanNotificationBanners` = no-op)

### Stan UI
```
notifCenterOpen, notifListSelectMode, notifListSelectedIds
notifFloatShownIds, notifFloatTimer
```

### Handlery zdarzeń
- **`document.addEventListener('click', handleNotifUiClick)`** — zamykanie (X, backdrop), otwieranie, usuwanie, zaznaczanie
- **Pułapka v268:** handlery na `#content` nie widzą panelu → panel nie zamykał się; naprawione przez delegację na `document`
- **Pułapka v269:** pasek multi-select (`.notif-list-select-bar`) wymaga `pointer-events: auto` — root ma `pointer-events: none`
- Long-press na pozycji → tryb zaznaczania + usuń (jak mecze/plany)
- `refreshNotifCenterUi()` — odświeża panel bez pełnego `render()`; zachowuje `scrollTop` listy

### Zaznaczanie (v396–v402)
- **Przytrzymanie** pozycji (550 ms) włącza zaznaczanie; zaznaczona pozycja ma tylko **zieloną obwódkę** (bez kółek i ptaszków, pozycje się nie przesuwają)
- Pasek u góry: liczba zaznaczonych + „Zaznacz wszystkie” / „Odznacz wszystkie” (`renderSelectAllBar` — wspólny z „Moimi zrzutami”)
- Pasek akcji na dole — ikony z podpisem (`renderNotifTool`, `.shot-tools`): Anuluj, **„Oznacz jako przeczytane” / „Oznacz jako nieprzeczytane”** (widoczne tylko, gdy coś zaznaczono; koperta otwarta = przeczytane, zamknięta = nieprzeczytane, `renderEnvelopeIcon(open)`), Usuń
- W nagłówku bez zaznaczania jest tylko „Wyczyść” (zaznacza wszystkie — usuwa dopiero kosz); dawny „Przeczytane wszystkie” usunięty w v402

### Otwieranie powiadomienia
`openPlanNotification(id)` — oznacza `readAt`, zamyka panel, nawiguje (plan / mecz / join / profil). Osiągnięcie → profil z podświetloną odznaką, `rank_up` → karta rankingu (`focusNotifTarget`), `monthly_summary` → Statystyki, ekran podsumowania miesiąca.

---

## Zrzuty ekranu (v387–v402)

- **Aparat** `#shot-btn` w górnym pasku robi zrzut **tylko widoku**: bez górnego paska, dolnego menu, plusa, komunikatów i dymków (`SHOT_SKIP_IDS`, `SHOT_SKIP_CLASSES`). `captureAppView` → `captureAppViewRaw` (biblioteka `js/vendor/html-to-image.js`, ładowana leniwie; zdjęcia awatarów wstawiane jako dane przez `inlineShotImages`). Wysokość = ekran − górny pasek (`shotTopHeight`) − menu (`shotNavHeight`)
- **Zapis tylko w aplikacji** (IndexedDB `badminton-shots`, `storeShot`). Na telefon trafia dopiero przy „Do galerii” (`saveShotsToDevice`: iPhone — arkusz udostępniania, Android — pobranie). Zrzuty **nie synchronizują się** między urządzeniami
- **Animacja** (`playShotAnimation`): błysk na obszarze zrzutu, zdjęcie cofa się i zwija do ikony galerii `#shots-btn`, która świeci na zielono ~1,4 s (`.top-bar__shots-btn--got`). Komunikat „Zrzut zapisany w aplikacji” 3,5 s, zrzucany przesunięciem
- **Moje zrzuty** (`#shot-gallery`, przycisk `#shots-btn` z ikoną wachlarza zdjęć): przytrzymanie zdjęcia = zaznaczanie (zielona obwódka), pasek „Zaznacz wszystkie”, akcje ikonami: Anuluj / Do galerii / Udostępnij / Usuń (z potwierdzeniem). Podgląd jednego zrzutu ma te same akcje. Zaznaczanie **nie przebudowuje siatki** (`patchShotGalleryList`), żeby zdjęcia nie migały. Systemowe „wstecz”: zaznaczanie → podgląd → lista → zamknięcie

### Dymek „zrób zrzut na pamiątkę” (v397–v402)
- Tylko zalogowany zawodnik, którego dotyczy sukces widoczny na ekranie; nie dla kibica, sędziego, w trakcie seta ani przy otwartych oknach (`canShowShotSuggest`)
- Kiedy (`findShotSuggestion`): ekran zakończonego meczu z ostatnich 12 h — nowa odznaka (pierwszeństwo), seria 3/5/10/15/20 wygranych, wygrana (osobny tekst „bez straty seta”); własny profil z 1. miejscem w rankingu sezonu; ekran podsumowania miesiąca. Każde wydarzenie raz na urządzeniu (`badminton-shot-suggest`)
- Wygląd: zielony dymek pod paskiem ze strzałką na aparat, aparat na zielono; 6 s, znika przy zmianie widoku (`shotSuggestViewKey`) albo po przesunięciu w bok
- Odznaka: przycisk „Pokaż odznakę” najpierw otwiera własny profil z podświetloną odznaką, potem robi zrzut
- **Ramka pamiątkowa (v402):** zrzut z dymka dostaje na dole pasek z logo (`icons/logo-shuttle.png`, ładowane tylko wtedy), tytułem wydarzenia, „Badminton App” i datą (`addShotMemoryFrame`). Zwykły zrzut aparatem jest bez ramki
- Wydajność: mecz z już pokazanym dymkiem jest pomijany od razu, osiągnięcia liczone raz, ranking tylko po zmianie danych

---

## Instalacja aplikacji (v405)

- **Baner** `#pwa-install` (pływający, lekko dryfuje): zalogowany w przeglądarce, nie w aplikacji (`isStandaloneApp`), na telefonie albo gdy Chrome dał `beforeinstallprompt`. Widoczny w każdym widoku poza setem na żywo i oknem instalacji. Krzyżyk chowa go **do końca sesji** (`sessionStorage badminton-install-hide`), nie na zawsze
- Klik → okno `#install-sheet` (montowane na `#app`) z tą samą treścią co krok 2 zaproszenia (`renderInviteInstallStep({ sheet: true })`): Android/Chrome — przycisk „Zainstaluj” (`runDeferredInstall`), iPhone — instrukcja Udostępnij → Do ekranu początkowego
- Po instalacji (`appinstalled` lub akceptacja) → `localStorage badminton-app-installed`, a na Androidzie po 1,2 s próba otwarcia aplikacji (`openInstalledAppNow` → link `intent://`). Gdy aplikacja jest zainstalowana, baner w przeglądarce Androida zmienia się w „Otwórz”. iPhone nie pozwala otworzyć aplikacji z przeglądarki
- Samouczek ma krok „Zainstaluj aplikację” tylko w przeglądarce (`onlyIf` w `APP_TOUR_STEPS`); przycisk „Przewodnik” jest małą pigułką na górze profilu obok konta

## Ty kontra rywal (v402)

- Na profilu **innego** zawodnika (zalogowany, nie kibic) karta `renderRivalH2HCard`: bilans wygranych meczów, remisy, sety, 5 ostatnich wyników (zielone/czerwone), w bieżącym sezonie statystyk. Bez wspólnych meczów karty nie ma
- Dotknięcie → `openRivalH2H`: Statystyki → Konfrontacja z zalogowanym jako pierwszym i rywalem jako drugim; w dolnym menu podświetlają się Statystyki. Przycisk wstecz ma imię rywala, a „wstecz” (także systemowe, `stats-back`) wraca do profilu rywala (`h2hReturnPlayerId`, kasowane w `resetH2HView`)

## Forma i miejsce w rankingu w profilu (v406)

- Pod kartą „Miejsce w rankingu” (sam numer miejsca, bez „z N”; 1.–3. miejsce w kolorze podium) jest karta **Forma** `renderFormCard(sideOf)` — u zawodnika i u drużyny: 5 ostatnich zakończonych meczów (singiel i debel razem, wszystkie sezony), kolorowe wyniki jak w „Ty kontra …”, od najnowszego. **Bez oceny i komentarza** (decyzja użytkownika, v408)
- **Podium (v407):** w listach rankingów miejsca 1–3 mają obwódkę i numer w kolorze złota / srebra / brązu (`leaderboard__row--p1..p3`, `--gold`, `--silver`, `--bronze`); w profilu tylko kolorowy numer (`rank-card__value--1..3`). Ex aequo po sportowemu: dwóch na 1. miejscu = dwa złota, następny jest 3. (brąz)
- „Ty kontra …” pokazuje się tylko przy wspólnych meczach w wybranym sezonie

- **v412:** kafelki karty Forma to przyciski (`open-form-match`) → mecz; „wstecz” (`closeMatch` + `formReturn`) wraca do profilu zawodnika/drużyny w tym samym miejscu, strzałka podpisana imieniem/nazwą

## Powiadomienia na telefon (v412)

- Przełącznik „Powiadomienia na telefon” wyłącza naraz wszystkie rodzaje z `NOTIFICATION_PREF_GROUPS` (osobiste zostają) i chowa listę „Rodzaje powiadomień”; włączenie włącza wszystkie i pokazuje listę

---

## Podsumowanie miesiąca (v402) i roku (v411)

- **v411:** `monthly_summary` przychodzi **ostatniego dnia miesiąca od 20:00**, `yearly_summary` **31 grudnia od 20:00** (`getDueSummaryPeriods`, `SUMMARY_HOUR`). Wysyła pierwszy zalogowany telefon zawodnika, który jest wtedy otwarty — **dla wszystkich zawodników z kontem** (sprawdzanie po wczytaniu ligi i co 5 min, gdy karta widoczna). Bez otwartej aplikacji o 20:00 nic nie wyjdzie (brak serwera z harmonogramem). Zaległe: poprzedni miesiąc w pierwszych 7 dniach, poprzedni rok do 14 stycznia
- Kolor **neutralny (błękit `#7dd3fc`)**, nie złoty — `SUMMARY_NOTIF_TYPES`, klasa `notif-center__item--summary`
- `computeYearSummary(pid, 'RRRR')` = `computeMonthSummary` (okres to prefiks daty) + najlepszy miesiąc, liczba miesięcy, odznaki zdobyte w roku (`ach`); ekran ten sam (`renderStatsMonthSummary` rozpoznaje `meta.year`)
- (do v410) Po wczytaniu ligi z chmury zalogowany zawodnik dostawał `monthly_summary` za **poprzedni miesiąc** — **tylko jeśli rozegrał w nim choć jeden mecz**. Powtórce zapobiega sprawdzenie, czy w `planNotifications` jest już takie powiadomienie (także usunięte — usuwanie jest miękkie)
- `computeMonthSummary(pid, 'RRRR-MM')` → `meta`: mecze, wygrane/przegrane/remisy, sety, punkty, najlepsza seria, dni gry, najczęstszy partner i rywal
- Otwarcie → `statsSubView = 'month'`, `monthSummaryMeta`, ekran `renderStatsMonthSummary` (złota karta) + dymek zrzutu na pamiątkę

---

## Statystyki zawodników (v270)

### Podział singiel / debel
`computePlayerStats(id)` zwraca **trzy kubełki:**
```js
{ singles: Stats, doubles: Stats, combined: Stats }
```
Routing: `isDoublesMatch(m)` → `(teamA.length > 1 || teamB.length > 1)`.

**Przełącznik** `Łącznie | Singiel | Debel` (`statsFormatView`, `h2hFormatView`):
- Statystyki globalne ligi
- Ranking zawodników (sortowanie per format!)
- Profil zawodnika
- Konfrontacja H2H (filtruje też listę meczów) — **Zawodnicy | Drużyny** (`h2hEntityView`), drużyny tylko debel (`computeTeamH2HStats`)

**Partial refresh (v272):** `set-stats-format` / `set-h2h-format` → `refreshStatsFormatUi()` — aktualizuje tylko `#stats-format-content`, `#player-detail-stats` lub `#h2h-comparison` (+ klasy przycisków toggle), bez pełnego `render()`. Scroll `#content` zachowany.

**Konfrontacja (v273):** menu „Konfrontacja”; przełącznik `Zawodnicy | Drużyny`; dyskretny „Wyczyść wybór”; `resetH2HView()` przy wyjściu (stats-back, zmiana podwidoku, zmiana zakładki).

**Bez podziału (celowo):**
- Kafelki zawodników na liście — `computeWins()` łącznie
- Statystyki drużyn — tylko debel (`computeTeamStats`)

### Metryki w kubełku (`createParticipantStatsShell` → `finalizeParticipantStats`)
Mecze/sety/wygrane, skuteczność %, punkty, tempo, przewagi (margin), serwis (z lotką / bez), czas gry.

**Funkcje:** `pickParticipantStatsBucket()`, `renderStatsFormatToggle()`, `renderParticipantStatsRows()`, `computeH2HStats()`, `computeGlobalStats()` (też S/D/combined).

---

## Serie meczów i rotacja składów (v256–v266)

### Seria meczów
- Pole `rotationSessionId` na meczach debla — wspólny ID serii
- Lista meczów grupuje serie w zwijane bloki (`matchSeriesExpanded`)
- Serie **nie wpływają na ranking** — to wizualna grupa powiązanych meczów
- Long-press nagłówka serii → usuń całą serię
- Long-press meczu → multi-select: usuń / połącz w serię (ten sam dzień)

### Rotacja składów (debel)
- **Po zakończeniu meczu:** FAB/historia — „Zmiana składów” (gdy `canOpenRosterRotation` — tylko **aktywny debel**, ≥1 set, widok live)
- Kończy bieżący mecz, otwiera formularz nowego z tymi samymi zawodnikami
- Sync: uczestnicy nowego meczu przechodzą automatycznie (`processRotationLeagueSync`)
- Formularz rotacji **nie** jest usuwany przez `dismissAllMatchOverlays` przy syncu

### Koniec gry i powiadomienia (v411)
- W meczu należącym do serii (`resolveMatchSeriesId`) przycisk to **„Zakończ grę”** (okno: „Koniec serii ze zmianami składów…”)
- Zmiana składów kończy mecz przez `finalizeMatch(m, { deferNotify: true })` → `m.notifyDeferred`, **bez powiadomień** (także osobistych)
- „Zakończ grę” → `notifySeriesFinished(seriesId)`: jedno `series_finished` na zawodnika (mecze, bilans, sety), odznaki i awanse w rankingu liczone od stanu sprzed całej serii (`notifyAchievements(m, before)`, `notifyRankChangesFor`)
- Bliscy: tylko różowy przycisk „Powiadom…” (`personal-done`) po końcu gry; **gdy nikt nie kliknie — po 15 min wysyła się sam** (`processPersonalAutoSend` co minutę na każdym zalogowanym telefonie, `PERSONAL_AUTO_MS`), także w singlu. Wysyłający dostaje w centrum `personal_sent` („Wysłano automatycznie po 15 min”). Działa tylko dla meczów z `m.finishedAt` (od v411) i do 6 h po końcu

---

## Zaznaczanie wielokrotne (v264–v265)

| Kontekst | Wejście | Akcje |
|----------|---------|-------|
| Lista meczów | Long-press karty | Usuń, Połącz w serię |
| Zaplanowane gry | Long-press karty | Usuń wiele |
| Centrum powiadomień | Long-press pozycji | Usuń wiele |

Wspólny wzorzec: `*ListSelectMode`, `*ListSelectedIds`, pasek na dole (`match-list-select-bar`).

---

## Render i stan UI

### Główne zmienne (pamięć)

```
// Nawigacja
currentTab: 'stats' | 'matches' | 'players'
statsSubView: null | 'global' | 'players' | 'h2h'
statsFormatView: 'combined' | 'singles' | 'doubles'
h2hFormatView: 'combined' | 'singles' | 'doubles'
h2hEntityView: 'players' | 'teams'
h2hPlayerA, h2hPlayerB, h2hTeamA, h2hTeamB, h2hPickerOpen

// Profile / encje
profileOpen, openMatchId, openPlayerId, openTeamId
openPlannedSessionId, planningArchivedOpen

// Formularze
newMatchOpen, newMatchDraft, newTeamOpen, newTeamDraft
newPlannedOpen, newPlannedDraft, planEditOpen, planEditDraft
rosterRotationOpen, rosterRotationDraft, rosterRotationSourceMatchId

// Mecz live
setPlayOpen, setDetailN, editSetN, reopenMatchEdit, matchEditSnapshot
matchInfoOpen, servePickerPhase, servePickerMatchId
liveSettlingUntil, beginLiveSettling()

// Multi-select
matchListSelectMode, matchListSelectedIds
planListSelectMode, planListSelectedIds
notifListSelectMode, notifListSelectedIds

// Powiadomienia
notifCenterOpen

// Zaproszenia / auth
inviteShareOpen, inviteSharePayload, inviteAuthMode
authBootstrapPending, profileAuthMode, pinSetupOpen
rolePickerOpen  // welcome screen

// Serie
matchSeriesExpanded: Set<seriesId>
```

### Punkt wejścia

`bootstrap()` → `BadmintonCloud.init()` → `render()`

`render()` kolejność:
1. `needsWelcomeScreen()` → `renderWelcomeChrome` (STOP)
2. `shouldShowPlayerAuthChrome()` → `renderAuthGateChrome` (STOP)
3. `profileOpen` → `renderProfile()`
4. Zakładka: stats / matches / players
5. Overlays: `mountNotifCenterPanel()`, `mountPlanOverlays()`, `mountInviteShareSheet()`, …

### Delegacja zdarzeń

| Cel | Zakres | Uwagi |
|-----|--------|-------|
| Główna logika UI | `#content` click (**`async`!**) | mecze, profile, plany, formularze |
| Invite share sheet | `#app` click | modal poza content |
| **Centrum powiadomień** | **`document` click** | panel w `#app`, nie w `#content` |
| Long-press (notif) | `document` pointerdown/up | anulowanie timera |
| Plan modal host | `document` capture (v249) | klik poza modalem |

**Pułapka:** `await` poza `async` handler = **martwy JS** (v151/v152).

### Modale

- `showAppConfirm()` — Promise, overlay `#app-confirm` (nie `window.confirm` dla ważnych akcji)
- `showToast(message, 'success'|'warn'|'info')`

---

## Pliki — mapa odpowiedzialności

| Plik | Rola |
|------|------|
| `js/app.js` | Cała logika UI (~17k linii): stan, mecze live, statystyki, planowanie, powiadomienia, merge |
| `js/cloud.js` | Supabase client, auth, push/pull, realtime, `resendSignupEmail` |
| `js/push.js` | Web Push: permission, subscription, `showLocalPlanPush` |
| `js/config.js` | `window.APP_CONFIG` — **nie commituj prawdziwych kluczy** |
| `js/config.example.js` | Szablon configu |
| `css/styles.css` | Wszystkie style (~6k linii) |
| `sw.js` | Service worker, lista `ASSETS`, `CACHE` version |
| `index.html` | Shell PWA, nawigacja, FAB, wersje cache |
| `manifest.json` | Ikony PWA |
| `supabase/schema.sql` | Tabela `app_state` |
| `supabase/league_schema.sql` | Tabela `league_state` + RLS |
| `supabase/delete_account.sql` | RPC usuwania własnego konta |
| `supabase/admin_delete_user.sql` | RPC usuwania konta innego użytkownika przez admina (v316) |
| `supabase/avatars_storage.sql` | Bucket `avatars` na zdjęcia + polityka zapisu (v319) |
| `AGENTS.md` | Skrót dla agenta (odnośnik tutaj) |

---

## Changelog (v144–v153)

| Wersja | Temat |
|--------|--------|
| v144 | Status „W GRZE” tylko przy realnym aktywnym meczu; klikalny chip |
| v145 | Zaproszenia gość→konto + nowy gracz; share sheet; landing logowania |
| v146 | Reset nawigacji zakładek; baner PIN po logowaniu |
| v147 | Baner zaproszenia PNG; fix profilu przy sync |
| v148 | Instagram + SMS zamiast Facebook w share |
| v149 | Share per-kanał z linkiem; `?claim=` wymusza auth; przejęcie gościa |
| v150 | Pola PIN: tylko cyfry (`bindPinInputGuards`) |
| v151 | Rejestracja: zielony komunikat + resend; fix kończenia seta |
| v152 | **Hotfix:** `content` click handler → `async` (v151 miał `await` w sync → cały JS się nie ładował) |
| v204 | **Tryb sędziego v2:** jeden sędzia (konto/gość), auto-przypisanie z linku dla zalogowanych, upgrade gość→konto po logowaniu, badge „Sędzia: …”, ukryte zaproszenia dla sędziego, padding niebieskiej ramki |
| v203 | **Tryb sędziego (naprawa):** sesja linkowa przetrwa odświeżenie; sync chmury (`ensureRefereeLeagueSync`); uprawnienia linku tylko gdy brak innego sędziego; serve picker + anulowanie dla sędziego; auto-mount UI przy syncu zdalnym |
| v169 | **Info meczu:** „Sety przedłużone” (z ?), tempo pkt/min (strony + mecz), oś czasu (rozgrzewka/serwis/gra/przerwy między setami), najkrótszy set |
| v244 | **Planowanie UX:** Zaproś do gry, edycja/korty do 6, nazwy kortów, mapy, fix przypisywania z ligi |
| v245 | **Planowanie v2:** ikona miejsca, „Zaplanuj”, mapy w szczegółach, realtime pula, archiwum/auto-archiwum, Edytuj/Archiwizuj/Usuń (admin+twórca), start kortu → widok meczu |
| v246 | **Planowanie zaproszenia:** menu Zaproś w aplikacji / link, `planNotifications`, przypisywanie tylko z puli, debel 2v1 z potwierdzeniem, ikony UI |
| v247 | **Planowanie UI fix:** sloty z ciągłą obwódką (nieaktywne bez puli), modal zaproszeń wyśrodkowany ze scrollem |
| v248 | **Fix modal zaproszeń** (klik na #app), `planMeta` w meczu z planowania, mapy w widoku meczu |
| v249 | **Fix modal zaproszeń v2:** `document` capture + `body` host, auto-zamykanie przy zmianie zakładki, Escape |
| v250 | **Push planowania:** Web Push (zaproszenie + dołączenie), `js/push.js`, `pushSubscriptions`, tekst „zaprasza do gry” |
| v253 | **Nawigacja/UX planów:** domyślnie zakładka Mecze, „Zaplanowane” zamiast „Planowanie”, szybsze wejście z `?plan=` bezpośrednio do zaplanowanej gry dla zalogowanego zawodnika |
| v254 | **Push pełny:** przypomnienia 24h/2h, zmiana/odwołanie/start planu, leave/assign, set/mecz live, sędziowanie, zaproszenia do ligi in-app, seria 5 wygranych; `queueLeagueNotification`, cron `plan-reminders`, deep-link `?match=` |
| v256 | **Rotacja składów po deblu:** przycisk „Zmiana składów” po zakończeniu meczu, formularz nowego meczu z tymi samymi zawodnikami |
| v257 | **Fix rotacji:** klik nie działał (przechwytywany przez `[data-match-id]` → `openMatch`); przycisk zielony (`btn--primary`) |
| v258 | **Rotacja v2:** pusty formularz, auto-dopasowanie istniejącej drużyny po składzie, unikalne nazwy drużyn, ikona zdjęcia zamiast avatarów graczy, sędzia w składzie → widok zawodnika bez auto-sędziowania |
| v259 | **Fix sync:** usunięty `adminRepairLeagueOnce` (kasował ligę na nowym urządzeniu admina); blokada pustego pusha nad pełną chmurą |
| v260 | **Fix rotacji:** formularz „Zmiana składów” nie znika przy syncu chmury (`dismissAllMatchOverlays` nie usuwa warstwy rotacji) |
| v261 | **Seria meczów:** start przy „Zmiana składów” (`rotationSessionId` na korzeniu); rozwijana grupa w liście meczów (bez wpływu na ranking) |
| v262 | **Seria fix:** zwijanie przez CSS (góra/dół); jednorazowa migracja — wczorajsze mecze → jedna seria |
| v263 | **Rotacja w trakcie meczu:** „Zmiana składów” obok „Zakończ mecz” (debel, gdy `canEndMatch`); klik kończy mecz i otwiera formularz; sync — uczestnicy nowego meczu przechodzą automatycznie |
| v264 | **Serie + zaznaczanie:** neutralny styl ramek serii; long-press serii → usuń całą serię; long-press meczu → tryb zaznaczania (usuń / połącz w serię — ten sam dzień) |
| v265 | **Zaznaczanie planów:** long-press na zaplanowanej grze → tryb zaznaczania (usuń wiele naraz); działa na aktywnych i zarchiwizowanych |
| v266 | **Fix rotacji:** „Zmiana składów” tylko w trakcie aktywnego debla (≥1 set); znika po zakończeniu / powrocie do historii |
| v267 | **Centrum powiadomień:** dzwonek z licznikiem w pasku; push także przy otwartej apce; bez powiadomień o setach |
| v268 | **Centrum powiadomień UX:** fix zamykania (X + klik poza); long-press → zaznaczanie wielu + usuń; pływający baner ~4 s przy nowym powiadomieniu |
| v269 | **Fix powiadomień:** pasek usuń klikalny (`pointer-events`); zachowanie scrolla listy przy zaznaczaniu |
| v270 | **Statystyki S/D:** przełącznik Łącznie/Singiel/Debel w globalnych, rankingu, profilu i H2H; kafelki zawodników bez zmian (łącznie) |
| v297 | **Preferencje powiadomień:** profil — Włącz/Wyłącz + „Zarządzaj powiadomieniami” (4 kategorie); filtr push, centrum i banera |
| v298 | **Fix UX powiadomień:** panel bez flashu, Włącz → od razu checkboxy, sędziowanie zawsze ON, zielony „Zarządzaj” |
| v299 | **Fix sync multi-konto:** meta sync per user_id, pusta lokalna liga → zawsze pull z chmury, odświeżanie przy focus/online |
| v300 | **Fix sync częściowej ligi:** chmura wygrywa gdy ma więcej meczów/zawodników; avatar z app_state; strzałka na Zarządzaj |
| v301 | **Fix sync tombstones:** merge z chmury nie filtruje remote lokalnymi tombstones; pełny pull gdy brak meczów |
| v302 | **Krytyczny fix push:** blokada regresji (uboższy stan nie nadpisuje chmury); auto-restore z localStorage |
| v303 | **Reset hasła e-mail:** link „Nie pamiętam hasła”, walidacja e-maila zawodnika, ekran nowego hasła z linku; wyśrodkowany guzik „Zarządzaj powiadomieniami” |
| v304 | **Merge drużyn po składzie:** `mergeDuplicateTeamsByRoster` + relink `teamId` w meczach po `playerIds` (fix 9 lipca: Krzysztof+Kamila → drużyna 6) |
| v305 | **Uprawnienia drużyn:** edycja nazwy/zdjęcia — członkowie składu + admin; usuwanie drużyny — tylko admin; edycja w meczu per strona A/B. Admin: tylko `krzysi3k.jurczak@gmail.com` |
| v306 | **Historia meczów w profilach:** rozwijana sekcja pod statystykami (zawodnik, drużyna, H2H) z filtrami jak w księdze meczów; uczestnik profilu zablokowany jako „wymagany” |
| v307 | **Powiadomienia:** dyskretny link „Zaznacz wszystkie” na pasku zaznaczania (gdy nie wszystkie zaznaczone) |
| v308 | **Statystyki meczu/seta:** wspólny układ panelu — strzałka powrotu nad kartą; nagłówek ze stronami bez ciemnego tła; scroll tylko w treści (fix nachodzenia danych) |
| v309 | **Fix scroll** paneli statystyk meczu/seta (flex height); **sticky** paski Mecze/Zaplanowane i Zawodnicy/Drużyny przy scrollu |
| v310 | **Strzałka powrotu** w panelu statystyk meczu/seta — wewnątrz karty (absolute), bez zajmowania miejsca na nazwy |
| v311 | **Fix claim gościa:** brak duplikatu przy rejestracji z linku; auto-merge gość+konto; natychmiastowy push tokenu claim |
| v312 | **Claim gościa v2:** naprawa gdy stary link w sesji blokował dopasowanie po nazwie; auto-merge po sync z chmury + push; admin: ręczne podpięcie UUID z Supabase Authentication |
| v313 | **Sync claim do chmury:** push po przejęciu gościa nie blokowany jako „regresja”; merge graczy preferuje konto nad gościem; force push po claim / logowaniu |
| v314 | **Zaznaczanie meczów:** fix `healOrphanUiState` kasującego tryb wyboru; `user-select: none` w apce (inputy bez zmian); long press bez zaznaczania tekstu |
| v315 | **UI zaznaczania:** znacznik na pełnej karcie meczu przy dacie (nie na wysokości avatarów); większy lewy padding |
| v324 | **Bez przeskoku po animacji serwisu:** podgląd seta budowany jako „trwa” (z przyciskiem pauzy, jak widok na żywo); etap seta bez `transform` (transform zmieniał punkt odniesienia absolutnego napisu „Set N”, który nachodził na zegar). Pozycje wszystkich elementów przed/po podmianie identyczne; strzałka „wróć” pojawia się łagodnie |
| v325 | **Sezony (lata kalendarzowe):** pasek „Sezon: 2027 · 2026 · Wszystkie” w menu statystyk, statystykach globalnych, rankingu, konfrontacji, profilu zawodnika i drużyny; domyślnie bieżący rok (`statsSeason = null`), wybór w stanie UI sesji. Historia meczów w profilach i konfrontacji filtrowana sezonem. Nowy wskaźnik „Zdobyte punkty” (`pointsAgainst` → `pointWinRate`), porównywalny między setami do 15 i 21. Kafelki w zakładce Zawodnicy oraz logika gości/kont liczą wszystkie mecze; lista meczów — w paczce 3 |
| v326 | **Lista meczów po dniach gry:** `renderMatchListHtml` grupuje mecze po `date` (`groupMatchesByDay`); najnowszy dzień i dzień z grywalnym meczem na żywo (`isMatchPlayableLive`) rozwinięte, starsze dni jedną linijką (dzień tygodnia, data, liczba meczów, gracze). Poprzednie sezony jako zwinięty blok „Sezon RRRR”. Ręczne zwinięcia w `matchDayOpenOverrides` / `matchSeasonExpanded` (pamięć sesji). Przy aktywnych filtrach lista płaska jak dawniej. Serie działają wewnątrz dnia. Licznik „1 mecz / 2 mecze / 5 meczów” |
| v327 | **Sezony — poprawki:** przełączenie sezonu bez przebudowy strony (`applyStatsSeasonChange` podmienia tylko dane: lista meczów, panele statystyk, karta drużyny `#team-detail-stats`, historie `[data-entity-history]`), ekran nie skacze. Pasek sezonu usunięty z menu statystyk. Każdy widok startuje od bieżącego sezonu (`syncSeasonToView` w `render()` kasuje wybór przy zmianie ekranu; otwarcie meczu z listy i powrót nie kasuje). Pasek sezonu także na liście meczów (`getMatchesListForDisplay` filtruje sezonem; „Wszystkie” = bieżący rok po dniach + starsze sezony w blokach). `updateEntityHistoryDOM` zachowuje tytuł sekcji |
| v328 | **Usunięcia nie wracają (sync):** urządzenie ze starą, „bogatszą” kopią ligi nie brało z chmury znaczników usunięcia (`resolveLeagueApplyMode` → apply:false) i nadpisywało chmurę — usunięte mecze/zawodnicy/drużyny wracały. Teraz `hasUnseenCloudTombstones` wymusza merge, porównanie „bogatszy” liczy lokalną ligę bez encji usuniętych w chmurze (`withoutCloudDeleted`), a `pushToLeague` zawsze dokleja znaczniki z chmury i odfiltrowuje usunięte (`mergeTombstoneMaps`) — bezpiecznik dla każdej ścieżki zapisu, także `force` |
| v329 | **Porządek statystyk:** „Wygrane na przewagi” (strona/profil) vs „Sety na przewagi” (mecz/globalne); serwis → „Wygrane przy swoim serwisie / przy serwisie rywala”; usunięte „Śr. punktów / mecz”; remisy w profilu i konfrontacji (`matchesDrawn`); panel meczu bez dubli (strony: punkty, % punktów, przewagi, serwis); szczegół seta: `renderSetSideStatsBlock` (% punktów, przewaga, tempo). **Ranking** (`sortPlayersForRanking`): wygrane sety → % zdobytych punktów → wygrane mecze; kolumna „% setów” zamiast czasu. **Globalne:** bez Zakończone/Na żywo/Śr. pkt/set/Śr. czas seta; sekcja „Rekordy sezonu” (`computeSeasonRecords`) |
| v330 | **Filtry:** w panelach filtrów (lista meczów i każda historia meczów) pole „Sezon” — te same przyciski `set-stats-season` co pasek, więc stan jest jeden; zmiana sezonu przycina daty filtrów (`clampFiltersToSeason`), pola dat mają `min`/`max` sezonu (`seasonDateBoundsAttrs`). Lista meczów: „Rodzaj” (Wszystkie/Singiel/Debel, `matchFilters.format`). Historia zawodnika: Rodzaj, „Wynik” (wygrane/przegrane/remisy, `filters.result`), „Partner (w deblu)” i „Rywal” (`partnerIds`/`opponentIds`, `matchPassesPlayerFilters`) zamiast Uczestnik/Zwycięzca/Tylko remisy. Drużyna i konfrontacje — pola jak dawniej. Synchronizacja przycisków sezonu tylko po `.season-bar__chip[data-season]` (te same klasy mają Rodzaj/Wynik) |
| v331 | **Poprawki po testach.** Filtry: `minmax(0,1fr)` + `min-width:0` na polach dat (Android nie wylewa panelu). PIN: `reconcilePinKey` nie kasuje PIN-u przy starcie/synchronizacji (tylko gdy `pinKey` to inne konto), `verifyUserPin` liczy hash z zapisanego `pinKey`. Okno statystyk meczu: wiersz „Statystyki” ze strzałką (nie nachodzi na nazwy), bez „Zdobyte punkty”, przy 0 setów pusty stan. Szczegół seta: zamiast „Statystyk stron” lista `renderSetSummaryRows` (Przewaga „Nazwa +N”, łączne tempo tylko gdy set ≥ 1 min, Na przewagi). Konfrontacja: bez tempa i śr. pkt/set stron, czas w podpisie, przyklejony pasek `.h2h-sticky` (pokazuje się po zjechaniu hero, `syncH2HStickyBar` na scroll okna). `appAlert(msg, 'error'|'warn'|'info')` zamiast wszystkich `alert()`; „Zakończ set” wyszarzony przy remisie (`syncFinishSetTieState`). Lista: rozwinięty dzień w ramce, seria ze złotym paskiem i „Seria · N gier”, strzałki: zwinięte v / rozwinięte ^; znacznik zaznaczenia w prawym górnym rogu karty. Drużyny w konflikcie z drugą stroną ukryte w pickerze („w grze” zostają). **Zmiana składów:** przycisk „Zmień składy” (kontur, `.btn--rotation`) w meczu i obok „Rozpocznij set N” w szczególe ostatniego seta (debel); kliknięcie tylko otwiera okno (`draft.rotationSourceId`), mecz kończy się i łączy w serię dopiero w `createMatchFromRotationDraft`; okno startuje z obecnymi parami (`applyPairToDraftSide`, nowe pary domyślnie zapisywane jako drużyny). **Kto jest na hali + Losuj składy** (rotacja i nowy debel): `presentIds` zapisywane w meczu, seria je dziedziczy (`getSeriesPresentIds`); `computeFairDoublesLineup` — grają ci z najmniejszą liczbą gier w serii (lub w dniu), pary najrzadsze, bez powtórki ostatnich par; animacja przeskoków |
| v332 | Karty meczów: szara obwódka = mecz bez zalogowanego, zielona `.match-card--mine` = udział, złota `.match-card--my-win` = zwycięstwo (także karty w serii — usunięta zielona reguła dla compact). Seria: szary pasek i neutralne kolory (złoto tylko dla zwycięstw). Jedyna seria w rozwiniętym dniu rozwija się od razu (`autoOpen`, `isMatchSeriesExpanded`, ręczne zwinięcie pamiętane w `matchSeriesCollapsed`) |
| v333 | Karty debla na liście: zdjęcia nad nazwą (`flex-direction: column`, awatary `order:-1`), nazwa na całą szerokość strony, do 2 linijek — koniec ucinania do „Krz &..”. Złota ramka wygranej stonowana (1.5px, bez poświaty) |
| v334 | **Uprawnienia meczu.** Mecz zapisuje `createdByPlayerId`; `isMatchCreator` → `canEditMatch` true (także po zakończeniu — poprawki), też zmiana składów i zarządzanie serią. „Sędziuj mecz” (zalogowany, nie gra, nie twórca, mecz trwa) przydziela sędziego od razu, bez zgody (`requestRefereeRole`, powiadomienie `referee_assigned` dla grających). Grający/twórca/admin mogą „Odbierz” przy etykiecie sędziego (`revokeRefereeRole`, `refereeRevokedAt` — `reconcileRefereeSession` czyści sesję sędziego). Kibic bez konta nadal tylko ogląda; link „Zaproś do sędziowania” bez zmian. Stare prośby (`refereeRequestPlayerId`) nadal da się zatwierdzić bannerem |
| v335 | Przełączenie dnia na liście (`toggle-match-day`) czyści `matchSeriesExpanded`/`matchSeriesCollapsed` dla serii z tego dnia — każde otwarcie dnia: jedyna seria rozwinięta, kilka serii zwiniętych |
| v336 | **Kafelki zamiast list rozwijanych** (nowy mecz singiel/debel, zmiana składów, nowa drużyna): `renderSlotTileButton` (miejsce na zawodnika), `renderTilePickerGrid` (sekcje Drużyny — kwadratowe zdjęcia, Na hali, Zawodnicy, Goście, „+ Nowy gość”; „w grze” wyszarzone z zieloną kropką, drużyny w konflikcie z drugą stroną ukryte). Debel bez przełącznika Istniejąca/Nowa: `syncDraftSideTeam` — para zapisana jako drużyna → karta z nazwą; nowa para → nazwa (kostka), zdjęcie, „Zapisz drużynę” domyślnie zaznaczone (`saveTeamTouchedA/B`). Stary blok jako `renderDoublesTeamBlockLegacy` (nieużywany). „Kto jest na hali?” jako pierwszy przycisk; kafelki z ✓, „+ Nowy gość” (`present-add-guest`, `confirmPresentGuest`); „Losuj składy” dopiero od 4 osób; podczas losowania karta pokazuje „Losowanie…” zamiast skakać nazwą |
| v337 | „Kto jest na hali?” zielony (`btn--primary`) + przycisk „?” (`present-help` → `appAlert` info: po co lista obecnych i jak działa losowanie). Od 4 osób: „Losuj składy” + „Ułóż ręcznie” (`present-manual` — otwiera pierwsze puste miejsce i przewija do drużyn). `scrollFormToEl` / `scrollFormToSlot`: przewijanie `.new-match-layer__scroll` po otwarciu wyboru zawodnika, po wyborze, po otwarciu listy obecnych i na starcie losowania (do kart drużyn). Panel kafelków bez własnego przewijania. Placeholder „Nazwa drużyny”, etykieta „nazwa i zdjęcie są opcjonalne” |
| v338 | Losowanie składów ~0,5 s krócej (9–11 klatek, 55+11·i ms). Kostka na „Losuj składy” nie znika (`flex-shrink:0` na svg, mniejszy padding w `.present-picker__actions`) |
| v339 | Kostka na „Losuj” serwisu. **Drużyny zawsze zapisywane:** usunięte checkboxy „Zapisz drużynę na przyszłość” (nowy mecz, zmiana składów, edycja drużyny w meczu); `saveTeamFromDraft` zawsze `registerTeam`; zajęta automatyczna nazwa → dopisek „ 2”. `reassignPlayerIdEverywhere` (scalenie konta z gościem): przepina też `createdByPlayerId` i `presentIds`, usuwa drużyny z jednym graczem, a dwie drużyny tej samej pary scala `mergeTeamInto` (zostaje ta z większą liczbą meczów). Zwykłe przejęcie gościa zostawia jego id — drużyny bez zmian |
| v340 | **Widok meczu.** `renderMatchHero` (zamiast `renderMatchFace` large w `renderMatchDetailPage`): `data-phase` (live/break/paused/warmup/finished → kolor obwódki), wiersz statusu (`.match-detail__live` + `.match-hero__subclocks` z zegarem rozgrzewki/przerwy w kolorze statusu), duży zegar `#match-clock-display`, dwa wiersze drużyn (`.match-board__side--a/b.match-hero__row`: zdjęcia, nazwa do 2 linii, ołówek przy nazwie, `[data-hero-pts]` punkty seta na żywo, `[data-hero-sets]` wygrane sety, puchar przy zwycięzcy). Aktualizacje: `updateMatchBoardFromModel` (wariant hero), `updateLiveScoresDOM` (punkty), `updateMatchClockDOM` (subzegary do `.match-hero__subclocks`), `updateMatchDetailLiveBadge` (zmiana fazy = ponowny render karty). Status „Pauza w secie” (`liveSet.status==='paused'`). Sety jako kafelki 2 kol. (poziomo 4): w trakcie zielona kropka + czas `.set-row__live-time`, pauza żółta. Przyciski: główny „Rozpocznij set N”, pod nim para „Zmień składy” + „Zakończ mecz” (`FINISH_FLAG_ICON`, `btn--end-match` czerwony kontur). **Usuwanie meczu:** `canDeleteMatch` / `requireMatchDelete` — admin i twórca (`createdByPlayerId`); kosz, menu kontekstowe, zaznaczanie wielu, `deleteMatchById`, `deleteMatchesByIds`. Poziomo (`app--match-landscape`): `#app` bez max-width, drużyny obok siebie (B odwrócona), duży zegar/punkty, hero nie sticky |
| v341 | Zmiana składów bez górnej notki; `rosterRotationDraftFromMatch` nie wpisuje poprzednich par (puste miejsca, obecni z serii). Debel (nowy mecz i zmiana składów): karty drużyn dopiero po „Losuj składy” / „Ułóż ręcznie” (`draft.lineupOpen`) albo gdy jakieś miejsce jest już zajęte; oba przyciski od 4 osób, wcześniej tylko „Zaznacz co najmniej 4 osoby”. Odznaczenie osoby z hali zwalnia jej miejsce w składzie (toast). „?” w zmianie składów: osobny tekst (dochodzący/wychodzący). Niepełny skład przy starcie: alert „Niepełny skład” |
| v342 | Odznaczenie z hali osoby ze składu: `draft.leftSlots[slot]=id` → `renderSlotTileButton` dodaje `.slot-tile--left` (żółta ramka, 3 mrugnięcia) i podpis „X wyszedł(a) z hali”; ponowne zaznaczenie tej osoby czyści podpis; wybór kogoś na to miejsce też (podpis tylko gdy slot pusty). Po odznaczeniu `scrollFormToSlot` do zwolnionego miejsca |
| v343 | `STAT_HELP_TEXTS` przepisane krótko z przykładami (bez „dawnych setów do 21”). `renderStatHelp(id, text, title)` — przycisk z `data-help-text/title`, klik → `appAlert(info)` (jak „Kto jest na hali?”), bez dymka pod spodem. Podpis zwolnionego miejsca: `guessPolishLeftVerb` (imię na -a = „poszła”, wyjątki `MALE_NAMES_ENDING_A`, reszta „poszedł”). Decyzja: bez nowych znaków zapytania — to do przyszłego samouczka |
| v344 | Widok meczu: lżejsze nazwy, lotka przy numerze seta, złoty medal zamiast pucharu, bez dublowania zwycięzcy; set: lotka na zdjęciu, remis tłumaczony dopiero po dotknięciu „Zakończ set”. Wspólny kalendarz w aplikacji także w filtrach (`renderFilterDates`, `filterCalendar`), „dziś” z czasu serwera (`syncServerClock`), przyszłe daty zablokowane. Filtry jako dymek; konfrontacja ma filtry z sezonem nad porównaniem (`renderH2HFilterBar`). Wybór do składu w zakładkach (`renderTabbedTilePicker`), Zawodnicy/Goście w „Kto jest na hali”, start meczu dopiero po ułożeniu składów, „Gramy!”. Rekordy rozwijane (`openSeasonRecord`). Ranking: wygrane sety → wygrane mecze poza seriami → w seriach → mniej rozegranych setów. Daty: „16 grudnia, środa” (`formatDate`). |
| v345 | Ranking: część wygranych setów („38 z 50”, 76%), bez progu, remis → więcej wygranych setów. Planowanie: nasz kalendarz (`renderPlanDateField`), przeszłość wyszarzona, bez cofania przed bieżący miesiąc. |
| v346 | Ranking (decyzja użytkownika): wygrane sety → skuteczność setów → wygrane mecze; ma premiować częste granie, bez progu. |
| v347 | Ranking: szara kolumna „Wygrane mecze”; identyczny wynik (w tym wszyscy bez wygranego seta) = to samo miejsce (`compareRankingStats`). |
| v348 | Ranking: przy pełnym remisie decyduje część zdobytych punktów (bez kolumny); osoby bez wygranego seta nadal ex aequo na końcu. |
| v349 | Seria: „Gramy!” otwiera od razu wybór serwisu, kolejna gra bez rozgrzewki (`isSeriesFollowUp`), pasek serii nad tablicą (`renderMatchSeriesStrip`). „Odpoczywa: …” pod składami (`renderLineupRest`). Widok seta: lotka w kółku, pasek punktów na minutę. Aparat/krzyżyk w stylu lotki. Powiadomienia: licznik w osobnym pasku. |
| v350 | **PIN:** od v322 `loadState()` biegł przed definicją `DEFAULT_SET_POINTS` → wyjątek → skasowany `localStorage` przy każdym starcie. Rozruch przeniesiony na koniec `app.js`, `catch` nie kasuje danych, `cloud.js` nie nadpisuje PIN-u pustym (`cloudPin`, `adoptCloudPin`, `forgetPin`). Pasek serii chronologicznie z zaznaczoną bieżącą grą. Lotka w kafelku seta pod wynikiem serwującego. Przerwa/pauza/odpoczynek: `--break` (#ff9248), złoto tylko dla zwycięzcy. |
| v351 | Mecz w serii: data na samej górze, nad paskiem gier; kafelek bieżącej gry tylko z numerem. |
| v352 | Dziubek filtra pod środkiem ikony (prosty róg dymka); opis rankingu: „Liczy się liczba wygranych setów, a następnie…”. |
| v353 | Profil: karta „Bezpieczeństwo” (PIN: ustaw / zmień / nie pamiętam; biometria i powiadomienia jako przełączniki `.ui-switch`; zmiana konta Google przyciskiem) zamiast okna „Ustawienia logowania”. Rejestracja e-mailem bez PIN-u. Reset hasła bez sprawdzania listy zawodników. Komunikaty bez odniesień do Supabase. |
| v354 | Zaproszenie (`?join` / `?claim` / `?plan`) bez logowania: `renderInviteOnboarding()` — 3 kroki: 1) otwórz w przeglądarce (Android `intent://` do Chrome, iPhone `x-safari-https://`, plus instrukcja i „Skopiuj link”), 2) instalacja (Android `beforeinstallprompt`, iPhone 3 kroki; „Pomiń”), 3) logowanie Google (e-mail pod „Inny sposób”). Zaproszenia trzymane też w localStorage 14 dni (`inviteStoreSet/Get/Remove`) — zainstalowana apka na Androidzie je widzi. iPhone: na kroku 2 adres z tokenem + manifest `data:` ze `start_url` zaproszenia; awaryjnie w zainstalowanej apce „Wklej link zaproszenia”. Formularz e-mail wydzielony do `renderAuthEmailBlock()`. |
| v355 | Zmiana PIN-u w osobnym oknie `renderPinChangeModal()`: najpierw obecny PIN („Dalej”), potem nowy + powtórz; „Nie pamiętam PIN-u” w tym samym oknie. W zaproszeniu krok 3: Google, pod nim od razu formularz e-mail (bez powtórzonej notki o gościu). Po świadomym zalogowaniu (flaga `badminton-open-profile-after-login` w sessionStorage) zawsze otwiera się profil. Zdjęcie i imię w jednej karcie. |
| v356 | `openAvatarCropper(file)` — okno kadrowania (przesuń, przybliż palcami / suwakiem, kółko), wynik 256×256; wpięte w `prepareAvatarFromFile` (profil, drużyny, szybka edycja w meczu; anulowanie = `null`). Powiadomienia: przełącznik „Na telefon” (`notificationPrefs.push`, wyłączony = tylko w aplikacji, bez subskrypcji push), rodzaje jako przełączniki. Bezpieczeństwo: Konto Google nad PIN-em; biometria i powiadomienia odświeżają tylko swoją kartę. Profil nie przebudowuje się przy synchronizacji, gdy nic się nie zmieniło (`profileRenderKey`). Okna od dołu nad klawiaturą (`--kb-inset` z `visualViewport`), pole przewijane na środek. |
| v357 | Powiadomienia w aplikacji zawsze (bez warunku `userSession.notifications`); jedyny przełącznik „Powiadomienia na telefon” (`toggle-notif-push`, `isPushDeliveryOn()` = notifications && prefs.push). Zaproszenia: link niesie imię (`&od=` przy join, `&n=` przy claim) → nagłówek „X zaprasza Cię do ligi” albo „Ktoś zaprasza Cię do gry”; krótsze teksty wiadomości; krok instalacji z wyjaśnieniem; po instalacji na Androidzie „Otwórz aplikację” (`buildOpenInstalledAppIntent`). Karta gościa (admin): bez liczby meczów; „Naprawa ręczna (UUID)” zastąpiona „Ma już konto? Połącz” — wybór zawodnika z konta + potwierdzenie (`admin-merge-guest` → `adminForceLinkGuestPlayer`). |
| v358 | `syncBottomNav`: przy `profileOpen` żadna zakładka nie ma `bottom-nav__item--active` — każda wyprowadza z profilu. |
| v359 | **Osiągnięcia:** `ACHIEVEMENTS` (18), `computePlayerAchievements(pid, pool)` liczone z meczów (bez zapisu), karta w profilu zawodnika; `notifyAchievements(m)` po zakończeniu meczu (porównanie z pulą bez tego meczu) → typ `achievement`, grupa `achievements` w preferencjach (domyślnie wł.). `notifyWinStreaks` nie jest już wołane (serie = osiągnięcia). **Zdobyte punkty** usunięte ze statystyk, porównań i rankingu (ranking: sety → skuteczność setów → wygrane mecze). Remisy bez „?”. **Panel admina** (`renderAdminPanel`) tylko dla `isAppAdmin()`, zablokowany, odblokowanie PIN-em/biometrią: kopia ligi (JSON z `exportLeagueState`), usuń zawodnika (wybór z listy), wyzeruj ligę, usuń konto i dane (przeniesione z profilu — zwykły użytkownik nie ma już tego przycisku). Kolor admina `--admin` + `admin-only` na: usuwanie drużyny, zawodnika (gdy nie własny gość), meczu (gdy nie twórca), planu (gdy nie organizator), karta gościa (`admin-card`). |
| v360 | Link sędziowski `?referee=ID&rt=TOKEN` (`m.refereeToken`, `ensureRefereeToken`); bez zgodnego kodu `tryClaimRefereeRole` → `badtoken` (stare mecze bez tokenu działają jak dawniej); odebranie sędziowania zmienia kod (stary link przestaje działać). Teksty zaproszeń do kibicowania i sędziowania z imieniem zapraszającego; ikona kibicowania = oko. Plus w pustym polu zawodnika jako SVG (wyśrodkowany). „Konto” usunięte, „Gość · bez konta” jako zwykły podpis pod imieniem. **Uwaga bezpieczeństwa:** polityki `league_state_*_anon` w `supabase/league_schema.sql` pozwalają anonimowo nadpisać całą ligę (anon key jest publiczny) — do naprawy przez RPC dla sędziego-gościa. |
| v361 | **Bezpieczeństwo:** RPC `referee_save_match(p_match, p_token, p_notifications)` (security definer) — sędzia-gość zapisuje tylko swój mecz z ważnym `refereeToken`, bez zmiany składu/twórcy; `flushLeaguePush` bez konta → `pushRefereeGuestMatch` (hook `getRefereeGuestPush`). Polityki `league_state_insert_anon`/`update_anon` usunięte w bazie. `send-push` sprawdza JWT (`BadmintonCloud.getAccessToken()` w `push.js`). Odczyt ligi przez anon nadal otwarty (e-maile, subskrypcje) — do zrobienia. **Punkt po punkcie:** `recordLivePoint` w `adjustLiveScore` (`pts`, `ptt`, `pt0`, `pbpBad` przy cofnięciu nie ostatniego punktu lub starcie nie od 0:0), przenoszone w `commitLiveSet`; `getSetPointLog` (zgodność z wynikiem, ≥6 pkt, śr. ≥3 s, ≤35% odstępów <1,5 s), `analyzeSetLog` (seria, odrobiona strata, serwis/odbiór — serwuje zwycięzca poprzedniej wymiany, lotki setowe i obronione, śr. czas punktu). Sekcja „Punkt po punkcie” w statystykach zawodnika/drużyny, konfrontacji, statystykach meczu i seta. **Osiągnięcia:** wspólny `computeSideAchievements`; nowe `pt_streak_7`, `comeback_5`, `big_win`; `TEAM_ACHIEVEMENTS` + karta w panelu drużyny (nad sezonem), powiadomienia do członków. Osiągnięcia zawodnika nad sezonem i formatem. Drużyny/debel: „Wygrane przy serwisie rywali”. |
| v362 | Prywatność: `player.authEmail` nie trafia do `league_state` (`stripPlayerPrivateFields` w `exportLeagueState` i `applyLeagueState`; `syncPlayerAuthEmail` tylko usuwa pole). Własny e-mail = `userSession.authEmail` (tabela `app_state`, tylko właściciel). Stare e-maile usunięte z bazy SQL-em. Nadal czytelne bez logowania: kody przejęcia gości, kody sędziów, subskrypcje push (bez klucza VAPID nic z nimi nie zrobić). |
| v363 | **Usuń moje konto** (`.profile-delete-own`, nie-admin): `releasePlayerBeforeAccountDelete` zamienia zawodnika w gościa (bez `authUserId`, push sub usunięta), flush ligi, potem `delete_account`. **Push od sędziego-gościa:** powiadomienie bez konta dostaje `pushPending`; `relayPendingGuestPushes` (w `processIncomingPlanNotifications`) wysyła je z pierwszego zalogowanego telefonu (losowe opóźnienie, `pushRelayedAt` trwałe w `mergePlanNotifications`, max 15 min). **Ramka admina:** `isAdminOnlyMatchEdit/TeamEdit/MatchTeamEdit/PlanEdit`; `.admin-edit-frame` (mecz w edycji/aktywny), `.admin-edit-box` + `ADMIN_EDIT_TAG` „Edycja admina” (drużyna, panel drużyny w meczu, edycja planu); ołówek meczu `admin-only`. **Przewodnik:** `APP_TOUR_STEPS` (7 kroków, podświetlenie `.app-tour__spot` + karta), start po pierwszym ustawieniu PIN-u, `userSession.tourDoneAt` (w `exportUserState`), przycisk „Przewodnik po aplikacji” w profilu. |
| v364 | Konfrontacja od nowa (karta wyniku; drużyny ze wspólnym graczem = porównanie bez historii), osiągnięcia w przesuwanych stronach, przewodnik nad wylogowaniem, zmiana konta Google PIN-em, „Rozpocznij mecz” dopiero z pełnym składem, „Na hali” tylko w deblu, plus nie znika po powrocie do zakładki |
| v365 | Planowanie od nowa: jedna lista osób z rezerwą, „Nie mogę”, kort i informacje od organizatora, automatyczne zaproszenia dla kont, start meczu przez zwykły formularz (także z niepełnym składem), łączenie jednoczesnych zapisów (`mergePlannedSessions`). Archiwum planów w panelu admina. Powiadomienia osobiste (`personal_*`) |
| v366 | Plan: „Dodaj do kalendarza” (Google albo plik .ics; 2 h, miejsce, kort, skład) dla organizatora, admina i zapisanych przed startem. Mecz: „Koniec na dziś” — powiadomienie osobiste `personal_done` z bilansem dnia |
| v367 | Ikony kalendarzy (Google, iPhone z dniem gry) przy „Dodaj do kalendarza”; nowe ikony w menu statystyk |
| v368 | Listy wyboru z własną strzałką odsuniętą od krawędzi, równe marginesy w „Powiadomieniach osobistych” |
| v369 | Konfrontacja drużyn bez własnego zdjęcia: dwa awatary mieszczą się w karcie, prostszy opis przy wspólnym graczu; ikony dolnego menu w stylu ikon statystyk (SVG w index.html, bez `tab-matches.png`); kłódki panelu admina i PIN-u otwarte/zamknięte (`renderLockIcon`) |
| v370 | Logo i nazwa → lista meczów; konfrontacja: dwa pola i okno z kafelkami (`renderH2HPickerDialog`, szukanie od 13 pozycji); ranking ze zdjęciami; powiadomienia o końcu meczu z wynikiem od strony odbiorcy i rywalem (`getMatchResultLine`) |
| v371 | Filtry osób (lista meczów, historia zawodnika/drużyny, konfrontacja) w oknie z kafelkami: wspólne `renderPickDialog`, stan `filterPicker` |
| v372 | Rankingi: zawodnicy / drużyny (`rankingEntityView`, `getPlayerRanking`, `getTeamRanking`), 4. kryterium = zdobyte punkty, kolumny przełączane nagłówkiem (przyklejony), poziomo pełna szerokość i wszystkie kolumny (`app--ranking`); pasek „Miejsce w rankingu” w profilu zawodnika i drużyny (`renderRankCard`); statystyki w przesuwanych stronach (`.stats-pages`; 3 przy setach na żywo, inaczej 2) |
| v373 | Przełączniki w jednej pigułce (`.stats-format-toggle`, też Rodzaj/Wynik w filtrach), sezon jako małe menu (`renderSeasonBar` → `.season-select`), rząd `renderStatsControls` (format + sezon); ranking: linia pod Zawodnicy/Drużyny, przełączenie bez przebudowy ekranu |
| v374 | Porządki: historia w profilu zawodnika idzie za przełącznikiem Łącznie/Singiel/Debel (bez „Rodzaj” i „Sezon” w jej filtrach), konfrontacja bez powtórzonego „Wygrane mecze”, jednolite nazwy czasu i tempa, „Lider” z opisem wszystkich sezonów; usunięte ~40 nieużywanych funkcji i ~1300 linii nieużywanego CSS |
| v375 | Powiadomienia: klik i push prowadzą do zdarzenia (mecz, set, osiągnięcie, plan bez auto-zapisu; `?notif=ID` + postMessage z sw.js), centrum z kopertami przeczytane/nowe, Zaznacz, Wyczyść, kosz; `readAt/unreadAt/deletedAt` scalane po czasie (`isNotifRead`). Osobiste dla każdego konta: różowy panel, kafelki osób z kontem, link do aplikacji; „Koniec na dziś” różowy, tylko w dniu meczu, raz. Serwis: „Pierwszy serwis w secie”, „Sety wygrane z/bez pierwszego serwisu”, karta „Punkty”; prostsze pomoce „?”, bez zdublowanych pasków tempa w secie. |
| v376 | Tryb sędziego cały niebieski (`--accent` nadpisany w `.app--referee`, `.match-page--referee`, `.overlay-layer--referee`, `.serve-picker-layer--referee`); plik .ics planu ma 2 przypomnienia (VALARM -P1D i -PT2H; Google przez link używa domyślnych przypomnień użytkownika); tempo meczu bez wyboru serwującego (`computeTempoPlaySec`). |
| v377 | Kolory stron meczu: `--side-a` jasna szarość, `--side-b` ciemna (`--side-b-text` dla nazw); paski, obwódki zdjęć (`renderSideAvatars` domyślnie `side-a/side-b`, kwadrat drużyny lub zdjęcia obu zawodników), nazwy stron w nagłówkach statystyk meczu/seta i w konfrontacji (też kafelki wyboru). Paski znikają przy wartościach w % (`parseInfoStatPair`), „Odrobiona strata” od 3 pkt (`COMEBACK_MIN`), także w widoku seta. |
| v378 | Powiadomienia osobiste: kilka osób (`personalNotify.toPlayerIds`, `toPlayerId` = pierwsza dla starszych wersji, `getPersonalRecipients`); w profilu tylko wybrane osoby + kafelek Wybierz/Zmień, wybór w różowym oknie z kafelkami (`mountPersonalPicker`); „link” w ramce. Start: jedno duże logo (min(200px,52vw), preload), płynne zniknięcie osłony (`dismissBootCover`), po 0,45 s zielony pasek biegnący dookoła kwadratu logo. |
| v379 | Powiadomienia osobiste: kafelek „Zmień” z małą ikoną użytkownika, pusty kafelek „Dodaj”; włączenie od razu otwiera wybór osób; zamknięcie okna bez nikogo wybranego wyłącza powiadomienia osobiste. |
| v380 | „Koniec na dziś”: raz na dzień, z każdego zakończonego meczu dnia (`getPersonalDoneState`, `meta.date`); po kolejnych meczach ponownie jako `personal_more`; wysyłający dostaje ciche `personal_sent` (bez pusha, `silent`). Serduszko: `personal_heart` do wysyłającego, przycisk w centrum (`notif-heart`, `heartAt` scalane) i akcja „❤️ Wyślij serduszko” w pushu (sw.js postMessage `heart-notif` lub `?notif=ID&heart=1`). |
| v381 | Przycisk po meczu krótszy: „Powiadom: Imię” dla jednej osoby, „Powiadom bliskich” dla kilku (serduszko, różowy). |
| v382 | Reakcje bliskiej osoby: serduszko albo oklaski (jedna) na każde powiadomienie osobiste (`canReactNotif`, `sendPersonalReaction`, typ `personal_reaction` z `meta.r`, `reaction/reactedAt` scalane); w centrum dwa przyciski, w pushu akcje „❤️ Serduszko” i „👏 Oklaski” (`?notif=ID&react=clap` lub postMessage `react-notif`). |
| v383 | Reakcje: pozytywne (serduszko/brawa) i negatywne (😢/🤗 „trzymaj się”, `NEGATIVE_PERSONAL_TYPES`); tylko raz i tylko przy pierwszym obejrzeniu — push albo centrum otwarte z nowym powiadomieniem (`notifReactWindow`, `reactClosedAt` scalane). Bez powiadomień osobistych po secie; po meczu tekst z przebiegu (`describePersonalMatch`: crush/sweep/close/comeback, led/heavy, seria wygranych). |
| v384 | Powiadomienia: 4 kategorie (`games`, `matches`, `progress`, `personal`; stare klucze mapowane w `normalizeNotificationPrefs`), awans w rankingu `rank_up` (`notifyRankChanges`, tylko zawodnik), złote: wygrany mecz/osiągnięcie/ranking (`GOLD_NOTIF_TYPES`), klik → konkretna odznaka/ranking podświetlone (`focusNotifTarget`), teksty osobiste w formie żeńskiej (`[on|ona]`, `isLikelyFemaleName`), zaznaczanie w centrum z przyciskami jak przy meczach. |
| v385 | Osobny przełącznik „Przypomnienia o grach” (`reminders`: `plan_reminder_24h/2h`); funkcja `plan-reminders` sprawdza ustawienia zawodnika (`remindersOff`) — wymaga wdrożenia w Supabase. |
| v386 | Powiadomienie zawodnika o własnym meczu z przebiegiem (`OWN_MATCH_STORY`, meta z `describePersonalMatch`: pewnie/na styk/odrobione/prowadzenie stracone, seria). `plan-reminders` wdrożona w Supabase 22.12.2026. |
| v387 | Zrzut ekranu: aparat obok dzwonka (`#shot-btn`, widoczny dla wszystkich poza welcome i trybem sędziego), `captureAppView` (html-to-image 1.11.13 w `js/vendor/`, ładowane leniwie; zdjęcia wstawiane jako dane, nieudane pomijane; sticky pasek przypinany na czas zrzutu), zapis `BadmintonApp_RRRR-MM-DD_GG-MM-SS.png` (Android: pobranie, iPhone: arkusz udostępniania), kopia lokalna w IndexedDB `badminton-shots` (maks. 60, bez Supabase), przytrzymanie / „Zobacz” → Moje zrzuty; krok w samouczku + jednorazowa podpowiedź (`badminton-shot-hint`). |
| v388 | Samouczek: profil wspomina powiadomienia osobiste, krok Powiadomienia — ranking i różowe od bliskich z reakcjami. |
| v389 | Komunikat o zrzucie na dole nad menu, szeroki i prostokątny (u góry zasłaniała go systemowa ikona pobierania). |
| v390 | Ekran roli spójny z aplikacją (bez niebieskiego); prośba o sędziowanie z oknem zgody u grających i admina (pierwsza decyzja wygrywa); rezygnacja sędziego; zmiana sędziego w trakcie seta wyłącza statystyki punkt po punkcie tego seta. |
| v391 | Tryb sędziego: zamiast menu niebieski kafelek z gwizdkiem; gwizdek jako ikona liniowa (jak reszta) wszędzie w aplikacji. |
| v392 | Synchronizacja: nowy set z innego telefonu otwiera widok seta na ekranie meczu, koniec seta pokazuje podsumowanie jak na telefonie liczącym, losowanie serwisu nie blokuje cudzych zmian; wynik seta z ołówkiem (można wpisać) i wyraźniejszy plus. |
| v393 | Powiadomienia: bez przełącznika Bliscy (nie da się ich wyłączyć), rodzaje rozwinięte i włączone razem z powiadomieniami na telefon, osobiste w osobnej różowej karcie; zrzuty: bez menu i plusa, zaznaczanie i usuwanie wielu, Udostępnij zamiast Zapisz, systemowe wstecz wraca do listy, komunikat 8 s z przesuwaniem, większy aparat. |
| v394 | Moje zrzuty: bez usuwania i zaznaczania (aplikacja nie ma dostępu do galerii), informacja, że usuwa się w galerii telefonu. |
| v395 | Zrzuty tylko w aplikacji (bez pobierania), animacja błysku i miniatury nad menu, komunikat 3,5 s; Moje zrzuty: zaznaczanie, Do galerii / Udostępnij / Usuń ikonami, także dla jednego zrzutu. |
| v396 | Zaznaczanie przytrzymaniem (zrzuty i powiadomienia) z zieloną obwódką, bez kółek; akcje ikonami z podpisem (Anuluj, Nieprzeczytane, Usuń…); osobny przycisk galerii zrzutów (wachlarz zdjęć), animacja zrzutu leci do galerii. |
| v397 | Dymek „zrób zrzut na pamiątkę” (4 s, strzałka na aparat): wygrany mecz, seria 3/5/10/15/20 zwycięstw, nowa odznaka (najpierw otwiera odznakę w profilu, potem zrzut), 1. miejsce w rankingu sezonu; tylko zalogowany zawodnik, każde wydarzenie raz (localStorage badminton-shot-suggest). |
| v398 | Dymek zrzutu: 6 s, płynnie znika przy zmianie widoku, zrzucany przesunięciem w bok, aparat zielony zamiast obwódki; animacja zrzutu: zdjęcie cofa się i zwija do ikony galerii (ikona pulsuje). |
| v399 | Zrzut bez górnego paska (pomijany, bez przypinania); cieńsza obwódka awatara w pasku (1,5 px); ikona galerii dłużej zielona po przyjęciu zrzutu. |
| v400 | Zaznaczanie zrzutów bez przebudowy siatki (zdjęcia się nie przeładowują); samouczek: osobne kroki „Zrzut ekranu” i „Moje zrzuty”, jednorazowa podpowiedź o nowościach (klucz badminton-shot-hint-2). |
| v401 | Dymek zrzutu lżejszy: osiągnięcia liczone raz (nie dla każdej odznaki), mecz z już pokazanym dymkiem pomijany od razu, ranking sprawdzany tylko po zmianie danych. |
| v402 | Ekran nie gaśnie przy meczu/secie na żywo (Wake Lock); cofnięcie punktu strzałką lub przesunięciem wyniku w dół; karta „Ty kontra …” na profilu rywala → Konfrontacja (wstecz do rywala); podsumowanie miesiąca (monthly_summary, tylko gdy grał); ramka na zrzucie pamiątkowym; powiadomienia: usuwanie przesunięciem, oznaczanie tylko po zaznaczeniu, nowe koperty i teksty; dokumentacja odświeżona. |
| v403 | Nowa ikona aplikacji (pełne tło, osobna maskable dla Androida, favicony); profil: zdjęcie i imię na górze, Bezpieczeństwo pod spodem; pusta lista zaplanowanych gier z przyciskiem „Zaplanuj grę”. |
| v404 | Link do aplikacji otwiera się raz: bez przeładowań przy zmianie service workera (wcześniej podwójna instalacja i 2 przeładowania), launch_handler w manifeście, linki bez index.html, offline z linkiem z parametrami. |
| v405 | Pływający baner instalacji dla zalogowanych w przeglądarce → okno instalacji, po instalacji aplikacja otwiera się sama (Android); samouczek z nowymi funkcjami i krokiem instalacji; mały przycisk „Przewodnik” na górze profilu. |
| v406 | Karta Forma (5 ostatnich meczów) u zawodnika i drużyny; w profilu sam numer miejsca w rankingu; złota obwódka lidera w rankingach; odstęp karty „Ty kontra”; ekran ładowania z nową ikoną dopasowaną do paska; cofanie historii nie wychodzi poza aplikację. |
| v407 | Podium rankingów: miejsca 1–3 ze złotą, srebrną i brązową obwódką i numerem, w profilach kolorowy numer; ex aequo dzielą kolor. |
| v408 | Karta Forma pokazuje tylko 5 ostatnich wyników (większe), bez oceny i komentarza. |
| v409 | **Synchronizacja — ten sam stan wszędzie.** Kibic z zapisanymi meczami nigdy nie pytał chmury o nowsze (`ensureLeagueHydratedFromCloud` tylko przy pustej lidze) — teraz `catchUp()` działa bez konta, a `applySpectatorRow` ustawia dokładnie stan z chmury. Nieudana wysyłka: znacznik `badminton-league-unsent` + `scheduleRetry` (5–60 s) i ponowienie po powrocie sieci. `startAutoSync` co 30 s sprawdza `updated_at` (tylko widoczna aplikacja), po ponownym połączeniu Realtime też. „Bogatsza” stara kopia najpierw dołącza stan z chmury (`hasEntitiesMissingIn`), `tryRestoreLeagueFromLocalBeforeSync` nie nadpisuje już ligi; `healCloud` dopisuje to, co chmura zgubiła przy równoczesnym zapisie. |
| v410 | Bezpieczniejsze dosyłanie do chmury (healCloud): tylko mecze, najwyżej raz na 5 min — bez wskrzeszania scalonych zawodników i bez pętli wysyłek. |
| v411 | Wynik seta z listy wg przepisów (bez wpisywania), cofanie i czyszczenie punktów na żywo, anulowany set bez czasu; seria debla: „Zakończ grę” i jedno podsumowanie; różowy przycisk sam po 15 min; „Wyczyść” (miotełka) i „Przeczytaj wszystkie”; podsumowanie miesiąca i roku o 20:00 (błękit); Zgłoś błąd (fiolet) + Poznaj apkę; kolorowe ikony push; podium w profilu; zdjęcia w zrzutach; menu w ekranie; krzyżyk w secie; aparat tylko dla zalogowanych; czytelna seria setów. |
| v412 | Kafelki formy otwierają mecz (wstecz → profil); wyłączenie powiadomień na telefon wyłącza wszystkie rodzaje (poza osobistymi) i chowa listę, włączenie włącza wszystkie. |
| v413 | Okno wyniku seta bez odświeżania i ze stałym rozmiarem (niedozwolone liczby przygaszone), podpowiedź 15/21; nowa ikona miotełki. |
| v414 | Podpowiedź 15 w oknie wyniku tylko pogrubieniem (bez zieleni, bez 21). |
| v415 | Krzyżyk zamknięcia w szczegółach seta znów działa (był przykryty nagłówkiem). |
| v416 | Fioletowe okienko zgłoszenia z robaczkiem; centrum zgłoszonych błędów w panelu admina (zaznaczanie, usuwanie, miotełka); spokojniejsza wysyłka zgłoszenia; zaproszenie sędziego także dla założyciela meczu, który nie gra. |
| v417 | Przycisk Sędziuj bez zgody dla założyciela meczu i gdy grają sami goście; zwycięski wynik biały, złoty tylko przy wygranej użytkownika telefonu. |
| v418 | Admin: fioletowy przycisk zmiany nazwy gościa na górze jego profilu. |
| v419 | Zmiana nazwy gościa: mały fioletowy ołówek przy nazwie zamiast dużego przycisku. |
| v420 | Sędzia: duży przycisk Zrezygnuj na dole zamiast kafelka, niebieskie okno rezygnacji; zaproszenie sędziego tylko dla grającego z kontem. |
| v421 | Fioletowe zaproszenie sędziego dla admina, który nie gra i nie sędziuje. |
| v422 | Nie można grać i sędziować naraz; cały tryb sędziego na niebiesko (wynik seta, serwis, okna potwierdzeń); Forma: 5 ostatnich meczów. |
| v423 | Zgłoszone błędy: zaznaczanie bez odświeżania; po odblokowaniu panelu admina widok sam przewija się do panelu. |
| v424 | Usuwanie zawodnika z fioletowych kafelków (PIN bez zmian), luźniejszy panel admina; fioletowe zaproszenie admina pod Sędziuj; niedostępne Zakończ mecz ukryte. |
| v425 | Naprawa różowego przycisku dla bliskich (gdy bliska osoba grała część meczów dnia lub wisiał porzucony mecz); ponowne dotknięcie liczby zeruje wynik seta; podpis Zareaguj pod reakcjami. |
| v426 | Push: ikona aplikacji, biała lotka na pasku; jedno pełne powiadomienie dla bliskiej osoby; push bliskiej osoby → centrum powiadomień, reakcje do skutku; zakończony set nie cofa się przy synchronizacji. |
| v427 | Dźwięki generowane w przeglądarce (bez plików i Supabase), głośniczek w profilu z 3 grupami, gwizdki meczu i seta, wiwat, serduszka |
| v428 | Zaznaczanie po przytrzymaniu nie gubi następnego dotknięcia (`suppressNextClick`/`shotSuppressClick` zerowane przy `pointerdown`); mecze i plany: zielona obwódka i ikony akcji jak w galerii; górny pasek klikalny przy otwartym formularzu (`app--form-open`); kafelek Zawodników → zakładka Zawodnicy; usunięcie meczu przed wysłaniem wiadomości do bliskiej osoby wstrzymuje automat (`personalAutoSkipAt`), a automat najpierw pobiera stan z chmury. Dźwięki: nowe zgniecenie, `ratchet` (losowanie), `shuttle` (start seta, po gwizdku), `envelope` (przeczytane/nieprzeczytane), `join` (seria). Samouczek: podświetlone miejsce klikalne (`data-tour="open"` → `enterAppTourStep`), w środku ten sam krok z drugim tekstem (`inside`, może być funkcją zależną od ekranu), `appTourInside`, dymek zwijany; `create-match`/`create-planned-session` zablokowane w trakcie; dźwięki `tourStep` i `cheer` na koniec. Głośniczek ma 3 stany (`getSoundLevel`: wszystko / część / nic), główny wyłącznik w osobnym kafelku; pasek synchronizacji ma stałą szerokość („łączenie…”). Baza nazw drużyn: 325 (było 35), bez powtórek w 80 ostatnich losowaniach; dźwięk `dice` przy każdym losowaniu. |
| v429 | Galeria: powiększony zrzut przewija się w prawo i w lewo (palec, strzałki, klawisze, `goShotView`), krzyżyk w podglądzie wraca do listy zrzutów; wyrzucanie: płynny świst i miękkie uderzenie zamiast szelestów; start seta (`sfxSetStart`: gwizdek, po nim lotka) gra w chwili ustalenia serwisu (`confirmServeSide`), bez losowania od razu. Panel dźwięków: główny wyłącznik w szarej ramce, nie zmienia grup (tylko wyszarza, nadal klikalne); włączenie grupy włącza główny, wyłączenie grup go nie wyłącza. |
| v430 | Raport roczny: końcowe miejsca w rankingach (łącznie, singiel, debel, najlepsza drużyna; `computeYearRanks`, zapisane w `meta.ranks`) i słowo na koniec roku (`getYearVerdict`: gratulacje, pocieszenie, zachęta przy `few` — do 5 meczów albo poniżej ćwierci najaktywniejszego). Wibracje: `VIBRATIONS` w `js/sounds.js` (start seta, koniec seta i meczu, losowanie, usuwanie, sukcesy, bliscy, błędy; bez punktów i kliknięć), osobny przełącznik `vib` w okienku głośniczka, niezależny od wyciszenia; w kodzie używaj `BadmintonSounds.vibrate()`, nie `navigator.vibrate`. |
| v431 | Mocniejsze wibracje (min. 35 ms) i próbka z podpowiedzią przy włączaniu; `syncNavGuards` kasuje wpisy historii „do przodu” (`navTrimForward`) i `overscroll-behavior-x: none` — prawdopodobna przyczyna szarego pasa przy prawej krawędzi (podgląd gestu „do przodu” w Chrome). |
| v432 | Set bez guzika „Zakończ set”: kończy go plus przy poprawnym wyniku albo okno wyniku (dotknięcie liczby, strzałka `SCORE_CARET_ICON`) → Zatwierdź; „Anuluj set” tylko w tym oknie z krótkim wyjaśnieniem. Po secie: Wróć do meczu / Rozpocznij set N zamiast krzyżyka, Zmień składy pod spodem. Górny pasek klikalny nad każdym dużym oknem (`#app:has(...)`), centrum powiadomień nad oknami (z-index 240). Samouczek: krzyżyk w rogu zamiast „Pomiń”. |
| v433 | Link dla bliskiej osoby: jednorazowy token `k-…` w `signupInvites` (14 dni, `usedAt/usedBy`). Nowa osoba po PIN-ie i samouczku (`maybeCompleteKinJoin`) → różowe `personal_kin_ask` u nadawcy z Dodaj / Nie teraz; zgoda (`answerKinAsk`) otwiera profil na karcie bliskich, a dodana osoba dostaje `personal_kin_added` z możliwością wyciszenia (`player.personalMuted`, `isPersonalMuted`). |
| v434 | Kłódki panelu admina i PIN-u narysowane od nowa (`renderLockIcon`: pałąk unosi się prosto, bez obracania). Próbka wibracji 1,2 s — Android 13+ może pomijać drgania do 1 s przy wyłączonych wibracjach dotyku. Potwierdzenie w dymku `showTapConfirm` (drugie dotknięcie tego samego przycisku, 4,5 s): czyszczenie i anulowanie trwającego seta, usuwanie planu i zrzutów, start z niepełnym składem, rezygnacja/usunięcie sędziego, zapis meczu archiwalnego. Duże okno (`showAppConfirm`) zostaje dla meczów, serii, zakończonych setów, łączenia kont i zakończenia meczu. Cofnij punkt / Wyczyść ukryte przy 0:0. **Panel admina** w grupach (Zawodnicy, Mecze i kopia, Usuwanie): kosz meczów (`matchTrash` w danych ligi, 30 dni, `goneAt` = przywrócony/usunięty), „Przywróć z kopii” (`applyLeagueBackup` — tylko dopisuje brakujące, nie rusza obecnych; bez planów), lista kont (`renderAdminPeople`), wiadomość do wszystkich (`admin_message`), odpowiedź na zgłoszenie (`bug_reply`, `bugReplyAt`). Przywrócony mecz/zawodnik/drużyna dostaje **nowy numer** (tombstone jest trwały), mecz pamięta stary w `restoredFrom`. Przed „Wyzeruj ligę” kopia pobiera się sama. **Kłódka admina:** fioletowe funkcje widać zawsze, ale klik przy zamkniętej kłódce (`ADMIN_GATED` + `adminGate()` w `requireMatch…`) prowadzi do PIN-u w profilu i po odblokowaniu wraca (`adminReturn`). Odblokowanie tylko w pamięci, 10 min bez dotyku (v435) = blokada, 5 złych PIN-ów = minuta przerwy; menu zwinięte przy każdym wejściu. Gości usuwa tylko admin; twórca wysyła `guest_request`, odpowiedź `guest_reply`. **Samouczek nowości** dla wracających (`NEWS_ID`, `NEWS_STEPS`, `scheduleNewsTour`): raz na urządzenie, nie w trakcie meczu; przy kolejnych nowościach zmień `NEWS_ID` i kroki. **Jeden kosz** (mecze, drużyny, plany; `getTrashCount`, `emptyTrash`): drużyny w `matchTrash` z id `team-N`, plany jako `status: 'deleted'` + `deletedAt` (po 30 dniach `compactDeletedPlan` zostawia ślad; przywrócony plan ma nowe id i token). **Miejsca gry** admina: `venues` w danych ligi, `getPlanVenues()`; wpis o id wbudowanego miejsca je zmienia lub chowa. Admin zmienia imię/zdjęcie każdego zawodnika (`avatarOff` = zdjęcie nie wraca z Google), łączy gości (`mergeGuests`), serie można rozłączyć (`unlinkMatchesFromSeries`). Czynności admina są fioletowe także w oknach i komunikatach (`adminToneFromTap`); miejsce może mieć `mapsUrl` z Map Google (`parseMapsLink`). |
| v435 | Panel admina: rozwijanie, zwijanie i kłódka podmieniają tylko panel (`updateAdminPanelDOM`), powrót z głębszych opcji od v436 ląduje od razu przy panelu, bez przewijania (`backToAdminProfile`), biometria pyta od razu po dotknięciu kłódki, gdy jest włączona (`startAdminUnlock`), a PIN zostaje jako drugi sposób. Nazwa i ikona biometrii zależą od urządzenia (`BIOMETRIC_KIND`: Face ID / Touch ID / odcisk palca). |
| v436 | Samouczek: „Dalej” / „Gotowe” pojawia się dopiero po wejściu w pokazywane miejsce i 1,5 s (`appTourEntered`, `TOUR_LOOK_MS`), krzyżyk działa zawsze. Krok z `focus` przewija do elementu nad dymkiem i go podświetla (`focusTourTarget`): różowa karta bliskich, własny gość. Przy usuwaniu zawodnik czyta, że przywraca administrator, a admin, że kosz jest w panelu (`getTrashNote`, `toastDeleted`); mecz bez rozegranych setów nie trafia do kosza i okno to mówi. Komunikat po zamknięciu kłódki. Profil zawodnika: „Ty kontra” i bliźniacza karta „w parze” (`renderDuoCards`, `renderPairCard`), przesuwane w bok, gdy są obie; bez meczów w sezonie pokazują wszystkie sezony (`pickDuoPool`). Sekcja rankingu znika bez miejsca w sezonie. Administrator ma w profilu zawodnika fioletową obwódkę i podpis (`isPlayerAdmin`, znacznik `appAdmin`, działa dla każdego admina); na pasku i w panelu użytkownika obwódka jest fioletowa tylko przy otwartej kłódce (`syncAdminRing`, `body.admin-on`). Powiadomienia o usuniętym meczu są ukryte (`isNotifMatchGone`), po przywróceniu wracają. Dźwięki: „Klikanie” (`click`) osobno od „Akcji” (`ui`); nowy, niższy i krótszy pop; `lock` / `unlock` to próbki CC0 wpisane w `js/sounds.js` (`SAMPLES`). |
| v437 | **Miejsce w każdym meczu.** `match.placeId` (`getMatchPlaceId`: też `planMeta.placeId`), wymagane przy nowym meczu; kolejny mecz serii i mecz z planu dziedziczą. Formularz: `renderNewMatchPlace` + `startPlaceDetection` (geolokalizacja, najbliższe miejsce ≤ 500 m; pozycja nie jest nigdzie zapisywana). Okno kafelków `placePicker` (mecz, plan, edycja, admin), nowe miejsce z OpenStreetMap przez Photon (`searchPlaces`, bez Supabase) albo z pozycji telefonu; dodaje każdy z kontem, zmienia tylko admin. Adres i położenie trzech stałych miejsc dociąga raz `ensureVenueCoords`. Filtr „Miejsce” (`placeIds`, `none` = Bez miejsca) w Meczach, profilach i konfrontacji. Uwagi/kody: tabela `venue_notes` (`supabase/venue_notes.sql`, tylko zalogowani; w lidze sam `notesAt`), włącza admin w Miejscach gry; jedno zapytanie na miejsce, potem pamięć telefonu. Zakładka „Zaplanowane” bez konta: sam komunikat `renderPlanningGate` |
| v438 | **Nowe dźwięki z prawdziwych nagrań** (`js/sound-data.js`, próbki wybrane przez właściciela; źródła w `docs/DZWIEKI-LICENCJE.md`); `js/sounds.js` już niczego nie syntezuje, głośność wyrównana w próbkach. Nowe: `setPoint` (każda lotka setowa, grupa Mecz), `react` (wysłanie reakcji, Powiadomienia), `plan`, `joinGame`, `report` (Akcje). Przełączniki grają `toggleOn`/`toggleOff` (`role=switch`). Okienko głośniczka bez opisów pod grupami. **Budzik na korcie**: `match.courtAlarm {at, upd}` (w serii liczy się najnowszy wpis, `getCourtAlarm`), przełącznik w nowym meczu, `tickCourtAlarms` co 3 s dzwoni 5 min przed końcem i na koniec (3×) u grających i sędziego z otwartą aplikacją; osobna grupa dźwięków `alarm`. Wyłącza go koniec meczu / „Zakończ grę” / usunięcie, a po pojedynczym meczu debla „Kończymy granie” lub 15 min. Plan ma `endsAt` (od–do). `supabase/functions/plan-reminders` (wdrożona 23.12.2026): godzina w strefie Europe/Warsaw, nazwa miejsca zamiast id, a całą ligę czyta tylko, gdy zbliża się gra. Tabela `venue_notes` założona. Ułamki w statystykach przez `fmtStat` (przecinek). Set w poziomie bez dolnego menu. **Lotki setowe i meczowe** (zawsze „lotki”, nigdy „piłki”): znacznik przy stronie w trwającym secie (`renderSetShuttleTag`), wiersze w statystykach tylko gdy były, w profilu grupa ze średnimi na set i mecz (`shuttleStatRows`); meczowe wynikają z ostatniego seta zakończonego meczu z min. 2 setami (`getMatchShuttles`) |
| v439 | Nowy klik i przełączniki (SFX Kit, `click-button-soft`). Podświetlenie dotyku Androida wyłączone globalnie (`html`). `mountPickDialog`: okna z kafelkami pojawiają się i znikają w 140 ms, bez rozmywania ekranu (migało); znikające okno nie ma id ani `data-action`, więc „wstecz” go nie widzi |
| v440 | Okienko głośniczka: pod każdym przełącznikiem krótki opis, co włącza (`sub` w `SOUND_GROUPS`) |
| v441 | Okienko głośniczka: prostsze opisy, „Wszystkie dźwięki” i „Wibracje” bez opisu; budzik na korcie należy do grupy `match` (osobny przełącznik `alarm` usunięty, stary zapis jest pomijany) |
| v442 | Nowy singiel: po wybraniu jednego zawodnika (także nowego gościa) od razu otwiera się lista dla drugiego, jeśli jest pusty (`openOtherSinglesSlot`); podwójne stuknięcie nie wybiera drugiego. Własny wybór godziny (`renderTimeField`, `time-open`) zamiast systemowego zegara: czas na korcie i planowanie; wartość siedzi w ukrytym polu i wysyła `change`. `appAlert` typu warn/error bez tytułu = pomarańczowe powiadomienie (`showToast`). `patchDom` w `morphServePickerToLiveSetView`: okno seta nie jest podmieniane po rozwinięciu. Dłuższy gwizdek na koniec seta. Okna `showAppConfirm` w stylu komunikatów (pasek, ikona, kolorowy tytuł): czerwone przy `danger`, zielone zwykłe, fioletowe admina, niebieskie sędziego; tekst o koszu jeden dla wszystkich. Miejsca gry: „Lokalizacja” otwiera mapę w aplikacji (`openVenueMap`, Leaflet 1.9.4 z jsDelivr z sumą kontrolną, wczytywany dopiero tu; kafelki OSM), przesuwa się mapę pod pinezką, zapis = dokładny punkt (`gps`). Konfrontacja: okno zamyka się po każdym wyborze; guziki „Wyczyść” z miotełką |
| v443 | Nowe miejsce na jednym ekranie z mapą (`renderVenueMap`, także admin): wyszukiwarka nad mapą, wynik przenosi pinezkę i podpowiada nazwę, ikonka celownika w prawym dolnym rogu, własna nazwa. Miejsca z listy to zielone kropki; przy pinezce do 120 m od istniejącego guzik wybiera istniejące (`getSamePlace`). Widoki `search`/`confirm` usunięte |
| v444 | Zgłoszenie błędu bez emoji biedronki (zostaje ikona robaka) i z dźwiękiem błędu (`error`, przełącznik „Powiadomienia”); nowy dźwięk błędu: niskie pizzicato (VSCO-2-CE). Gra przy czerwonych powiadomieniach (każde „nie udało się” jest czerwone) i przy czerwonych napisach w formularzach (`FORM_ERROR_SEL`); pomarańczowe podpowiedzi są ciche. Ten sam dźwięk razem z dużym oknem ostrzeżenia (`sfxDangerWindow`: `showAppConfirm` z `danger` albo „nie da się cofnąć”, usuwanie konta, zawodnika, drużyny, czyszczenie ligi); dymki `showTapConfirm` bez dźwięku. Wybór godziny to przewijane kółka (`startTimeWheel`, co 5 minut, dźwięk `ratchet`). Panele filtrów (mecze, historia w profilu, konfrontacja) odświeżają tylko różnice (`patchElement`), „Wyczyść” widać dopiero przy włączonym filtrze. W `.admin-edit-box` kostka, aparat i zapis fioletowe |
| v445 | Powiadomienia osobiste: zamiast kafelka „Zmień” mały okrągły plus (`.personal-notify__plus`); treść linku dla bliskiej osoby bez imienia nadawcy na początku. **Koniec migania:** `render()` przez `paintScreen` — ten sam ekran dostaje tylko różnice (`patchDom`, klucze `patchKey`), inny rysuje się od zera; częściowe odświeżenia przez `patchElement`/`patchContent`. Nowe miejsca też tak pisz, nie przez `innerHTML`/`outerHTML`. Ikona „Zaznacz/Odznacz wszystkie” (`renderSelectAllIcon`). Konto usunięte przez admina: telefon ze starym logowaniem sam się wylogowuje (`forgetDeletedAccount`). **Tryb testowy** (panel admina → Testy, PIN lub biometria): wiersz `league_state` „mode” mówi, czy trwa; wtedy wszyscy czytają i piszą kopię „test”, a zapis do „default” blokuje wyzwalacz w bazie. Pamięć telefonu ma osobne klucze `:test-…` (`modeKey`), zmiana trybu = przeładowanie strony (`switchMode`). Włączanie i wyłączanie: funkcje `test_mode_start` / `test_mode_end` (`supabase/test_mode.sql`); po teście zostają zgłoszenia błędów z odpowiedziami i nowe konta. Usuwanie rzeczy sprzed testu: `testLocked`. Push tylko dla zgłoszeń. Sześcioro zmyślonych zawodników z historią: `buildTestLeague` (zawsze ten sam zestaw). W teście logowanie tylko przez Google (`renderAuthEmailBlock`) |
| v446 | Kod do wejścia (uwagi miejsca) tylko w zaplanowanej grze i tylko dla zapisanych, nie w widoku meczu. Tryb testowy: uwagi do miejsc sprzed testu (kod do wejścia) niewidoczne dla wszystkich (`areVenueNotesHidden`), a baza oddaje je w teście tylko adminowi (polityka `venue_notes_select` w `test_mode.sql`). Nowy, wolniejszy rzut kostką (potrząśnięcie i dwie kostki, Kenney CC0) |
| v447 | Okna wyboru (`.pick-dialog`, `.plan-picker__panel--dialog`): równe odstępy, guziki się nie stykają („Zapisz” i „Wyłącz budzik”, „Wstecz” przy wyborze miejsca) |
| v448 | Nazwy zawodników i drużyn nigdzie nie są ucinane: pola na nazwy to `textarea.name-area` (rosną w dół, Enter kończy), teksty się zawijają, skład drużyny pokazuje pełne imiona (`isAutoTeamName`), w singlu z długimi imionami zdjęcie jest nad imieniem |
| v449 | **Serwis wg przepisów BWF:** kolejny set zaczyna zwycięzca poprzedniego (`assignNextSetServer`; `getAlternatingFirstServer` tylko dla starych setów bez zapisu). Lotka w widoku seta = kto TERAZ serwuje (`getLiveServer`: ostatni punkt w `pts`), przeskakuje po każdym punkcie (`updateServeMark`). Lotka usunięta z kafelków setów i szczegółów seta (tam wiersz „Pierwszy serwis”). Krok w samouczku i nowość (`shuttle: true`, bez wchodzenia) |
| v450 | Krótszy krok o serwisie w samouczku i nowościach („Kto teraz serwuje?”); `icons/shuttlecock.png` bez ledwo widocznego tła (przy zmianie pliku podbij `?v=` w `renderShuttleIcon`) |
| v451 | Krok „Kto serwuje?”: także kto zaczyna nowy set (zwycięzca poprzedniego); nowość pokazuje się wszystkim jeszcze raz |
| v452 | Dymek „Serwuje …” przy lotce przez 4 s po starcie kolejnego seta w tym samym meczu (`showServeTip`); w pierwszym secie i nowym meczu serii nie, bo tam jest wybór serwisu |
| v453 | **Widok poziomy całej aplikacji:** klasa `html.land` (`syncOrientationLayout`: telefon lub tablet trzymany w poziomie, szerokość od 560 px; klawiatura w pionie jej nie włącza). Wszystkie reguły w sekcji „POZIOMO” na końcu `styles.css`: menu i plus w pasku z lewej (`--rail`, `--nav-height: 0`), niższy górny pasek, treść w kolumnach, set na żywo jako tablica wyników z dużymi plusami. Usunięte `app--match-landscape`. Nowy ekran = sprawdź też w poziomie 667×331 i 844×360. Pion bez zmian |
| v454 | Ekran seta na żywo w POZIOMIE jako tablica wyników: wielki zegar, duże zdjęcia, lotka i punkty, mniejszy plus; skaluje się do okna (`.set-live`, container queries cqw/cqh); pion celowo bez zmian. Kibic nie widzi już guzika pauzy. |
| v455 | **Pilot z opaski** (`js/pilot.js`, Media Session): w secie na żywo guzik „Pilot” w `.set-play__tools`; pauza = punkt dla nas, następny = rywale, poprzedni = cofnij. Na opasce wynik, skrócone nazwy i czas seta. Działanie guzików i pokazywanie instrukcji: profil, karta „Pilot z opaski” (`userSession.pilotMap`, `pilotNoHelp`, na koncie). Po włączeniu próba sygnału (przeglądarka nie zna stanu połączenia opaski). Kilka telefonów naraz, także 4 w deblu: ten sam punkt z dwóch urządzeń w ciągu 5 s liczy się raz. Włącznik w `localStorage` `badminton-pilot`, bez zapisów w Supabase poza zwykłymi punktami. Strona testowa: `pilot.html`. **Ekran meczu na tablecie** (`js/screen.js`): ikonka w pasku meczu → QR/link `?ekran=ID&k=TOKEN` (`m.refereeToken`, `m.screenOn`); na tablecie tylko mecz i set (`html.screen`, biała lista kliknięć), zapis bez konta przez `referee_save_match`, następny mecz ekipy dziedziczy kod (`carry`). Kanał Realtime `ekran-TOKEN` (obecność, głośność, rozłączenie; bez zapisów): ikonka świeci, gdy tablet jest połączony, a dźwięki meczu grają wtedy tylko na nim (`mutesPhone`). `mergeRemoteMatchUi`: start/koniec seta nie ginie przy dwóch szybkich zmianach. **Synchronizacja** (`js/live.js`): zmiana meczu idzie też kanałem `mecz-ID` (ok. 0,1–0,3 s), `touchMatchUpdated` rośnie zawsze, `guardOwnEdits` dosyła punkt nadpisany przez równoczesny zapis. |
| v456 | Powiadomienie admina `admin_match_started` („Ktoś zaczął grać”): start meczu, w którym admin nie gra, nie zaczął go i nie jest na hali; jedno na serię; prowadzi do meczu, znika po usunięciu meczu. Widok meczu na drugim ekranie = tablica wyników (też telefon, pion i poziom). Budzik na korcie: dzwoni tylko na podłączonym ekranie, OK (`courtAlarm.ack`) i przedłużenie działają wszędzie naraz, przedłużenia tylko +30 min i +1 godz. Podpowiedź o opasce (`#pilot-tip`) i krok w samouczku/nowościach. Usunięty mecz zamyka drugi ekran (`#screen-gone`). **Zmiana składów:** okno od razu z propozycją (`suggestDoublesLineup`: gra, kto siedział; bez powtórek par), „Losuj inne” = prawdziwy los (`drawOtherLineup`), lista obecnych z ostatniej gry. Z ekranu bez konta przez `screen_next_match` (`supabase/screen_next_match.sql`, do uruchomienia ręcznie; bez niej guzik „Zmień składy” na ekranie się nie pokazuje). |
| v457 | **Jedna wymiana = jeden punkt** (`BadmintonRally` w `js/live.js`): opaska: przez 5 s od punktu nie doda się żaden następny, dla żadnej strony i od nikogo (cofnąć można; po zepsutym serwisie następny punkt może być szybko, więc nie dłużej), cofnięcie 5 s cudze / 2 s własne; plus chroni przed punktem dodanym właśnie gdzie indziej (4 s). Pilot liczy tylko u grających i sędziego; kto siedzi w serii, ma go wstrzymanego (`waitingMatch`) i działa znów sam po wejściu. Szybka wiadomość `mecz-<id>` niesie też nazwy drużyn i ma wersję o 0,5 starszą od wiersza z bazy, żeby zmiany spoza `FIELDS` (nazwa, sędzia, zasady, obecni) nie ginęły na innych telefonach (błąd od v455). Pominięte naciśnięcie pokazuje na opasce przez 2 s „Już policzone 5:3” / „Już cofnięte 4:3”. Napis widzi tylko ten, kto kliknął. Cofnięcie kasuje blokadę dla wszystkich, każdy dodany punkt włącza ją na nowo. **Ostatni punkt seta z opaski** czeka 3 s (`adjustLiveScore(…, { hold: true })`, `isLiveSetEnding`, `closeSet` w `js/pilot.js`): „Koniec seta? 15:3 / Pomyłka? Cofnij”, potem set się zamyka i dopiero wtedy gwizdek; gdy ten telefon zniknie, po 8 s zamyka inny z pilotem. Po secie „Wygrany/Przegrany set 15:3”. Druga linijka (`infoLine`): singiel „Serwujesz z prawej” / „Serwuje z lewej” / „Setowa, ty z prawej”, debel „Serwujemy z prawej” / „Serwują z lewej” / „Setowa, my z prawej” (bez imienia: aplikacja nie zna ustawienia w parze). |
| v458 | **Pilot łączony już w widoku meczu**: `BadmintonPilot.matchButton(m)` w górnym pasku (przed pierwszym setem i między setami), `armed` + `putNames` w `js/pilot.js` („Krzysiek vs Kuba / Zaraz gramy”), guziki liczą dopiero w secie. Guzik ma samą ikonkę: szara = brak sygnału (miga, gdy połączony i czeka), zielona z falami = opaska odpowiedziała; opis tylko w `aria-label` (`label()`). Podpowiedź z guzikiem „Połącz pilota” pojawia się po wejściu gracza do meczu, raz na mecz, nie po rozłączeniu i nie w kolejnych grach serii (`tipDone`). |
| v459 | Okno „Sprawdź opaskę” ma tylko „Rozłącz” z ikonką (dotknięcie obok je chowa, pilot dalej czeka). Ciemne pole wyboru w instrukcji pilota i w filtrach osi czasu (jak w filtrach meczów). Podpowiedź o opasce bez „Nie pokazuj”: milknie sama po trzech meczach bez połączenia (`badminton-pilot-tip-n` w telefonie), wraca po włączeniu w profilu. |
| v460 | Dźwięk startu seta 1 (gwizdek + lotka) gra z otwarciem panelu seta i startem zegara (ok. 2,4 s po wyborze serwującego), nie w chwili wyboru. Usunięta zbędna pauza 1,2 s, w której panel był już widoczny, a zegar stał. Kolejne sety bez zmian: dźwięk od razu. Guzik opaski w secie stoi na środku (siatka `1fr auto 1fr`). Dotknięcie szarej, migającej ikonki otwiera okno próby (nie rozłącza); przy ukrytej instrukcji szara ikonka od razu łączy i otwiera próbę. Próba bez punktu tylko przy widocznym oknie `.pilot-probe`; pierwszy sygnał poza oknem pokazuje „Opaska działa”. **Tablet, zmiana składów**: gość dopisany na tablecie nie znika, gdy w tej samej chwili przyjdzie stan z innego telefonu (`BadmintonScreen.keepGuests` w `applyLeagueState`), a nowa gra otwiera się od razu po „Gramy!” (`catchUp({ again: true })`). |
| v461 | Druga linijka na opasce (`infoLine`) odpowiada na „kto serwuje?”: serwujący widzi „Ty z prawej” (w deblu para „My z prawej”), wszyscy inni i sędzia nazwę, np. „Maciek z lewej” (w deblu nazwę pary). Lotka setowa: „Setowa, ty z prawej”. Jedno zdanie o tym w instrukcji pilota i w profilu. |
| v462 | Opaska nie pokazuje już lotki setowej (usunięte „Setowa, …”), zawsze tylko kto serwuje i z której strony. Lotka setowa w aplikacji (znaczek, dźwięk, statystyki) bez zmian. |
| v463 | **Połączenie opaski tylko na dany mecz i jego serię** (`badminton-pilot` = `m:<id>`, `linkAlive`, `forget`): nowy mecz nie zatrzymuje już sam muzyki i znowu pyta o opaskę. Podpowiedź nie zależy od „Nie pokazuj” w instrukcji, a komu opaska już działała (`badminton-pilot-used`), temu pokazuje się przy każdym meczu. **Przejmowanie guzików od Spotify**: `pulse()` zaczyna grać drugi raz 0,9 s i 2,6 s po starcie (Android oddaje guziki ostatniemu, kto zaczął grać); gdy w trakcie próby inna muzyka przejmie dźwięk, pilot odbiera go sam (do 3 razy). Nie do sprawdzenia w symulacji, wymaga prawdziwego telefonu. Podpowiedź w widoku meczu odsuwa treść (`placeTip`, `has-pilot-tip`) i zostaje do wyboru; wcześniej przez 15 s zasłaniała miejsce i godzinę kortu. Powtórne kliknięcie opaski bez dźwięku. |
| v464 | **Miejsce gry**: `findNearestVenue` szuka do 500 m + błąd położenia z telefonu (do 2 km); gdy błąd obejmuje kilka miejsc, wybiera częściej używane; przy błędzie ponad 300 m jeden dokładniejszy odczyt GPS. **Przypomnienie o końcu czasu** w nowym meczu domyślnie wyłączone (włączone tylko, gdy budzik tej ekipy już trwa albo mecz jest z planu z godziną końca). **Nowe logo**: jeden rysunek wektorowy `icons/logo.svg`, wszystkie ikony robi `python3 scripts/build-logo.py` (stary `build-logo.ps1` nieaktualny). Ekran ładowania ma logo wpisane w `index.html` w polu 288 px (znak 179 px), tak samo jak systemowy ekran startowy Androida (ikona maskable, 0.62) i `icons/ios/start-*.png` na iPhonie i iPadzie; zmiana jednego wymaga zmiany pozostałych. |
| v465 | **Smartwatch jako pilot** (dawniej „Pilot z opaski”; w krótkich napisach „zegarek”, o słuchawkach nie piszemy). Karta w profilu zwinięta (`cardOpen`), w środku `swapHtml`: rysunek zegarka z guzikami, obok znaczek i działanie, a klamry ze strzałkami (`data-pilot-swap`) zamieniają dwa sąsiednie. Krok samouczka i nowość (`NEWS_ID` 465) prowadzą do karty w profilu i każą ją rozwinąć. |
| v466 | **Start seta z opaski, pływająca podpowiedź, przewinięcie po zamknięciu okna.** `pilot.js`: gdy set nie trwa, `putIdle` pokazuje „Zacząć N. set?” + kto serwuje (4 s po wyniku seta, `ASK_MS`), a przed pierwszym setem i po zmianie składów „Zacznij na telefonie” (losowanie). Zaczyna tylko guzik „punkt dla nas” (`startFromBand` → `startNextSet` w app.js, wspólne z guzikiem w telefonie), gdy pytanie widać od 0,7 s. `BadmintonRally.justBegan`: 5 s od startu opaska nie dodaje punktu, napis „Set już trwa”. `canCancelStart`: „cofnij” przy 0:0 (set > 1, bez żadnego punktu, do 60 s) usuwa set przez `removeSetFromMatch`. `endOver`: opaska nie rozłącza się, gdy koniec starego meczu serii dotrze przed nowym. Podpowiedź `#pilot-tip` jest `fixed`, niczego nie przesuwa, czeka na decyzję i chowa się pod oknami. Nawigacja: `pushNavGuard` pamięta ekran (`getScreenKey`), a `holdScroll` trzyma stronę w miejscu, gdy cofnięcie wpisu historii zamyka tylko okno; do `BACK_OVERLAY_ACTIONS` doszły `admin-unlock-close`, `admin-delete-pick-close`, `close-delete-account`. |
| v467 | Poprawki z testów na telefonie: „Lotka setowa” w pionie to plakietka na górnej krawędzi pola strony (wcześniej przyklejona do plusa); w poziomie i na dużym ekranie bez zmian. W instrukcji zegarka „/ zatwierdź” mniejszym drukiem i bez łamania po ukośniku. Pod wynikiem „Cofnij” i „Wyczyść” stoją na środku pod swoją stroną, zegarek między nimi; w pionie do 480 px krótki napis „Cofnij” (`.set-play__tool-more`). |
| v468 | **Poprawki z testów na żywym telefonie i opasce.** Opaska: w deblu tytuł „My 1:0 Milan+Ola” (`ourName`; para do 15 znaków), druga linijka „My/Oni z prawej/z lewej”; przy „Zacząć N. set?” i „Czekasz na grę” druga linijka pusta (`BLANK` = twarda spacja, bo przy pustej przeglądarka wpisuje adres strony); po meczu `stop()` zwalnia dźwięk (`removeAttribute('src')`), żeby odtwarzacz zniknął z opaski. Zmiana składów bez podwójnego gwizdka (`deferNotify`, na ekranie `notifyDeferred`). `patchDom`: wartość TEXTAREA/SELECT czytana przed przeniesieniem dzieci (kostka losująca nazwę drużyny zostawiała puste pole). `startMatchViewAtTop`: mecz i set otwierają się od góry. Dymek „Serwuje…” znika przy anulowaniu seta. Dolny pasek nie zakrywa okien w profilu otwartym z meczu. Plakietka „Lotka setowa” w pionie pod nazwą strony, w połowie drogi do wyniku. |
| v469 | (wydane razem z v468) **Widok na komputer** (`js/desk.js`, `css/desk.css`): mysz i okno od 900 px dają na `<html>` klasy `land desk` (`syncOrientationLayout`), czyli układ poziomy + menu z nazwami z lewej (212 px), „Dodaj” na dole menu i lista `#desk-list` obok otwartego meczu, planu, zawodnika albo drużyny. Lista jest bez identyfikatorów, odświeża ją `BadmintonDesk.paint()` (z `updateAppChrome`, `softUpdateMatchList` i co 2 s), a kliknięcia obsługuje ta sama funkcja co na ekranach (`onContentClick`). Esc = wstecz. Zegarek na komputerze: karta wyszarzona, bez guzika w meczu i bez kroku w samouczku. Ekran przy korcie (`html.screen`) i telefony bez zmian. **Porządki:** usunięte 12 nieużywanych funkcji i stałych, ok. 80 martwych reguł CSS i `scripts/build-logo.ps1` (jest `build-logo.py`). |
| v470 | **Animacja logo na górnym pasku** (`js/logo.js`): kliknięcie logo lub nazwy (`#home-btn`) przenosi do Meczów jak dotąd i odtwarza 1 s animacji — lotka odlatuje lobem i wraca, a paski zamieniają się w smugi, robią jeden obrót i wracają do kształtu z logo. Logo na pasku to teraz SVG wstawiane zamiast PNG (PNG zostaje, gdy skrypt się nie wczyta), w tym samym miejscu i rozmiarze. Kliknięcie w trakcie nie zaczyna od nowa; przy „ogranicz ruch” animacji nie ma. |
| v471 | **Lotka w logo sama leci** w dwóch chwilach: start seta (`sfxSetStart`, 0,3 s po gwizdku, więc połowa lotu wypada równo z uderzeniem) i otwarcie aplikacji (`BadmintonLogo.land`, tylko lądowanie 0,4 s; tylko gdy zapis na urządzeniu mówi, że ktoś był już zalogowany i po samouczku: `landOnOpen` w `loadState`). Samouczek nowości rusza wtedy po 1 s zamiast 3 s. Animacja trwa 0,8 s. **Plus przy otwieraniu seta**: kliknięcie w chwili, gdy set się rozwija, nie przepada (`earlyPoints`). **Drugi ekran**: przed setem 1 zamiast guzika jest „Zacznij set 1 na telefonie” (`startsOnPhone`; nie dotyczy gry po „Zmień składy”), a podczas wyboru serwisu na telefonie duże okno bez zamykania (`paintServeWait`). |
| v472 | **Drugi ekran czytelny z kortu** (`js/screen.js`, sekcja v472 w `css/styles.css`): duży numer seta, zielona linia między stronami, biała lotka pod punktami (`.serve-big`), zdjęcie w linii z punktami, większa „Lotka setowa”, dolny rząd na środku, wysokości w `dvh` (paski przeglądarki). Zamiast „Ekran meczu / Wyjdź” zielona ikonka rozłączania z „Kliknij jeszcze raz” (`screen-off`). Pełny ekran i dźwięk włącza pierwsze dotknięcie. Po meczu „Szczegóły meczu” i „Połącz inny mecz” (`paintEnd`). Po rozłączeniu osobny ekran (`js/scan.js`, `sessionStorage badminton-screen-off`) ze skanerem QR (`js/vendor/jsqr.js`, ładowany dopiero po kliknięciu; przyjmuje tylko linki `?ekran=` tej aplikacji). Okno z kodem QR w telefonie zamyka się po połączeniu. **Telefon**: większe zdjęcia i nazwy w secie w pionie; włączona pauza pomarańczowa (`clock-ctl--paused`). **Opaska**: po utracie dźwięku wraca też między setami, sama do 3 razy, potem okienko „Połącz ponownie” (`offerLost`); przerwa do 90 min. |
| v473 | Lądowanie lotki przy otwarciu aplikacji: start 0,5 s po zniknięciu ekranu startowego i 0,9 s trwania (było 0,18 s i 0,4 s); nowości ruszają po 1,7 s. |
| v474 | Lądowanie lotki przy otwarciu aplikacji trwa 0,65 s (start bez zmian, 0,5 s); nowości ruszają po 1,45 s. |
| v475 | Znaki pauzy i „graj” zajmują 48% guzika w każdym widoku. Drugi ekran: „Set N” od lewej krawędzi pola zawodnika, zegar o 5% mniejszy, większe imiona. |
| v476 | **Opaska** odzyskuje dźwięk także w tle (po 1,5 / 6 / 20 s) i od razu po powrocie do aplikacji; ikonka znika, gdy mecz skończy się na innym urządzeniu. **Drugi ekran**: rozłączenie (`exit`) i ponowne łączenie z kodu (`connect`) bez przeładowania strony, więc pełny ekran zostaje; zmiana głośności z telefonu pokazuje na nim pasek i gra `pop` (`showVolume`). Tekstu nie da się zaznaczyć nigdzie poza polami do pisania (reguła na `body`, bo okna są poza `#app`). |
| v477 | Profil w poziomie: dwie stałe kolumny (`.profile-col`, w pionie `display: contents`), pod nimi zegarek i „Wyloguj się” obok siebie, panel admina na całą szerokość; rozwinięty zegarek na całą szerokość. Opisy przy biometrii i powiadomieniach zawijają się zamiast „…”. |
| v478 | Karta „Smartwatch jako pilot”: klamry tuż przy opisach guzików, cała grupa wyśrodkowana (`.pilot-swap`, kolumna opisów `max-content`). |
| v479 | **Telewizor jako ekran meczu** (`js/tv.js`, `tv/index.html`): adres `…/badminton-stats/tv` pokazuje kod QR (`?tv=KOD`, jednorazowy, 24 znaki), telefon skanuje go z okna „Pokaż na ekranie” → „Mam telewizor” albo zwykłym aparatem (wtedy pyta o zgodę) i wysyła `{id, k}` kanałem na żywo `tv-KOD`; dalej zwykły `BadmintonScreen.connect`. Bez zmian w bazie. „OK” na pilocie włącza pełny ekran i dźwięk. Po rozłączeniu nowy kod. **Pilot**: strzałki chodzą po dozwolonych guzikach (`next`, ramka `html.tv-keys`), OK klika, „Wstecz” (Escape, LG 461, Samsung 10009) zamyka okna; przytrzymane OK nie powtarza punktu. Stara przeglądarka telewizora dostaje jasny komunikat. Naprawione „Anuluj” w skanerze na ekranie po meczu (`ALLOWED_BOX`). Google Cast odłożone do czasu, aż będzie telewizor do testów (wymaga rejestracji aplikacji). |
| v480 | **Poprawki po próbie na prawdziwym Google TV.** Podsumowanie seta: większe zdjęcia (`--sd`) i nazwy (`--sn`), na ekranie szersze okno. Widok meczu i set na drugim ekranie: szara linia między stronami. Koniec meczu: `screen--end`, zwycięzca przy swojej stronie (`data-win`), dół równej wysokości (`--bh`), „Zamknij mecz” (`screen-close`) zamiast „Połącz inny mecz”, a po 10 min bez nowego meczu ekran zamyka się sam (`END_MS`). Guzik ekranu nad ramką. Zakończenie meczu i serii oraz usunięcie otwartego meczu na żywo pytają dymkiem (`showTapConfirm`); usuwanie zakończonych, archiwalnych i z listy dalej oknem, bo kosz widzi tylko admin. Napis „Kliknij gdziekolwiek, żeby włączyć pełny ekran i dźwięk”. Nowa ikonka telewizora. |
| v481 | **Ekran startowy i logowanie na wszystkich rozmiarach** (tylko CSS, koniec `styles.css`): `.app--welcome` i `.app--auth-gate` na środku ekranu, wielkość przez `zoom` w progach (tablet pionowo, 1280, 1700, 2300 px); od 900×560 dwie kolumny z zielonym polem z logo po lewej, także przy logowaniu i rejestracji. Zaproszenie krok po kroku (`.onboard`) też wyśrodkowane i powiększone. |
| v482 | **Duży monitor**: `syncUiZoom` (app.js) powiększa całą aplikację do 2 razy (`zoom` na `body`, klasa `html.desk-big`, zmienna `--z`; okno od 1800×900, tylko `html.desk`), treść na środku. **Ważne:** w stylach jednostki vh/vw/dvh pisz jako `calc(N / var(--z, 1))`, a okienka ustawiane z JS licz przez `uiRect`, `uiVw`, `uiVh` (przeglądarka podaje punkty ekranu, style liczą się w punktach aplikacji). `sw.js`: otwarcie strony zawsze pyta serwer o nowszą wersję (`cache: 'no-cache'`), wcześniej do 10 minut mogła być stara. **Set i mecz:** „Zakończ mecz” w trakcie seta nie zamyka już seta po cichu, tylko pyta („Wróć do seta”, `resumeLiveSetView`); „Anuluj set” widoczny w secie na telefonie i drugim ekranie (`cancel-live-set`); poziomo opaska stoi u góry obok pauzy. **Dymek** (`showTapConfirm`) bierze kolory z klikniętego guzika (`tapConfirmColors`). **Dźwięk:** drugi ekran próbuje przejąć go od razu po połączeniu (`BadmintonSounds.wake`); jeśli przeglądarka nie pozwala, po pierwszym dotknięciu. |
| v483 | **Dźwięk „opaska połączona”** (`connected`, własna synteza: dwa matowe tony) zamiast odbicia lotki: po pierwszym sygnale przy sprawdzaniu zegarka i po „Połączono ponownie”. Należy do grupy „Akcje”. |
| v484 | **Panel z wynikiem** (`.match-hero`) w trakcie seta otwiera set, jak kafelek; w przerwie i rozgrzewce nie. **Dźwięk „ekran połączony”** (`screenOn`, trzy tony, grupa „Akcje”): gra na ekranie (`sayHello`), nie po odświeżeniu; gdy przeglądarka blokuje dźwięk, gra telefon, a ekran po pierwszym dotknięciu. |
| v485 | **Opaska**: w secie także w pionie ikonka stoi w prawym górnym rogu, na dole Cofnij, Anuluj set, Wyczyść w jednym rzędzie. Po przerwie albo odświeżeniu ikonka jest od razu zielona, gdy pilot znów gra (`heard` nie jest już zerowane przy pauzie), zgodnie z komunikatem „Połączono ponownie”; przy nim gra `connected`. |
| v486 | **Set**: „Cofnij punkt” pełną nazwą (telefon w pionie: dwie linijki), ikonka ekranu obok opaski (`castButton(m, 'set-play__cast')`), poziomo pauza zaraz za zegarem, na drugim ekranie także w pionie; w pionie na drugim ekranie lotka na zdjęciu serwującego. **Ekran**: „Rozłącz ekran” działa przy prawdziwym dotknięciu (nasłuch na `window`), `BadmintonScreen.kind` rozpoznaje telewizor, telefon, tablet i komputer. **Miejsce**: klub badmintona spoza listy (OpenStreetMap przez Overpass, zapas Photon; do 200 m, błąd odczytu do 300 m) dodaje się sam do meczu i do `venues` ze stałym id `v-osm-…`, usunięty nie wraca; ikonka szara / szary–zielony przy szukaniu / zielona / drży na czerwono. |
| v487 | **Cofanie** pamięta drogę użytkownika (`navTrail`, `noteScreen`, `navBack`; do 30 ekranów, w pamięci otwartej aplikacji), strzałka w aplikacji dalej idzie poziom wyżej. **Drugi ekran**: pasek głośności od razu na środku, jedno zgłoszenie obecności po przesunięciu, pełny ekran i dźwięk wracają po wyjściu z przeglądarki. **Dane**: usunięte miejsce zostawia numer i ewentualnie nazwę (`compactVenue`), usunięte powiadomienie traci treść (`keptNotifMeta`: zostaje miesiąc, rok, dzień). Wiadomość do wszystkich liczy tylko osoby z `authUserId`. Zapis punktów seta odpada dopiero przy średniej poniżej 1,5 s albo ponad połowie punktów szybszych niż 1 s. **Tryb testowy**: QR bez znaku wodnego, kosz usuwa rzeczy z testu, po przełączeniu powrót do panelu admina. |
| v488 | **Drugi ekran**: punkty wielkości zegara, u góry duże zdjęcie z nazwą, lotka po lewej punktów, plus po prawej (poziomo od 431 px wysokości; niżej i w pionie układ osobny). Podsumowanie seta na cały ekran (`container setsum`) z 4 statystykami, zwycięzca złoty, lista setów przewijana od 4 setów (`showLastSet`), jedno okno czekania na telefon ze zmianą tekstu (`paintServeWait`), set powiększa się ze środka (`enterSet`, `screen--enter`). **Lotka setowa**: żółta obwódka pola punktów wszędzie, napis z numerem w ramce tylko w telefonie, bez licznika po zmianie strony. „Do końca…” szare, czerwone przez ostatnie 5 minut. Przegrany wynik `--lose`. Statystyki seta: punkty przy swoim serwisie, największa przewaga (`lead`). `fitSetPlaySideNames` nie zmniejsza już dużych nazw bez potrzeby. |
| v489 | **Łączenie ekranu**: ekran ma stały kod urządzenia (`badminton-screen-dev`, tylko na nim i na telefonach, które na nim grały) i słucha na kanale `tv-KOD`, gdy nie pokazuje trwającego meczu (`BadmintonScreen.free`). Telefon pamięta ostatni ekran 12 h (`badminton-screen-last`), pyta go (`BadmintonTv.ping`) i proponuje „Połącz” / „Połącz inny”. Jedna strona startowa dla wszystkich urządzeń (`BadmintonTv.show`): kod QR i guzik aparatu, wraca przez godzinę od ostatniego użycia, nie u zalogowanych. „Mam kod QR” zamiast „Mam telewizor”, krótsze okno „Dodatkowy ekran”. |
| v490 | **Set, opaska, sędzia, składy.** Opaska: koniec seta = wynik + „Koniec seta” (cofnięcie 5 s, `UNDO_LAST_MS`), potem „Wygrany/Przegrany set” 7 s (`ASK_MS`), potem pytanie; cofa tylko opaska, która dodała ten punkt (`myPoints`); gdy jest dodatkowy ekran, o kolejny set pyta tylko telefon, który go ostatnio udostępnił (`asksHere`, wiadomość `op` na kanale `ekran-…`), a ekran rysuje guzik tej opaski na „Rozpocznij set” (`bandTag`). Losowanie serwisu: `.serve-watch` u pozostałych (js/live.js, wiadomość `draw`), bez dźwięku kostki; dymek przy guziku po dotknięciu panelu rozgrzewki. Sędzia: `refereeOnly(m)` → punkty i start seta tylko u sędziego, ekran nie pokazuje sędziego. Zmiana składów: `rankDoublesLineups` (lista od najlepszego, `mustRest`), miotełka i dwie strzałki, zamiana po dotknięciu osoby, „kto usiądzie zamiast”. „Mam kod QR”: `tinyurl.com/kortTV` (założony przez Krzyśka, prowadzi na `/tv/`, wielkość liter bez znaczenia). |
| v491 | **Dźwięki i powiadomienia.** Nowe próbki: `winMatch` (trybuny), `loseMatch` (puzon), `sadSent`, `alarmSet`; `clearScore` = zamiatanie w grupie meczu (gra na dodatkowym ekranie); głośniejsze gwizdki, `setPoint` dłuższy o 1 s. `showNotifFloatingBanner`: wynik (`resultNotifKind`) 3,5 s po końcu meczu, odznaki i ranking po nim kolejno (`notifFloatFreeAt`), dymek o zrzucie dopiero potem. Teksty końca dnia dla bliskich: `PERSONAL_DAY_TEXTS` (all/good/even/weak/none). Dzwonek w ustawieniach `notifBell`, „na urządzenie” zamiast „na telefon”, obwódki zdjęć 1 px. |
| v492 | **Początek.** `mustInstallFirst()`: na telefonie w przeglądarce najpierw ekran instalacji (bez kibica/sędziego z linku, ekranu, TV, trwającej gry; pominięcie na jedną sesję), instrukcja Safari z ikonami. Biometria przed PIN-em: `bioOnHere()` wystarcza zamiast PIN-u, w oknach `.sheet-pin-only` / „Użyj PIN-u” (`body.sheet-pin`), Windows Hello. `startFirstTour` + stróż co 2,5 s (iPhone po logowaniu Google). Samouczek: nowa kolejność, krok „Dodatkowy ekran”, strzałka i pierścień. |
| v493 | **Miejsca.** `venues[].hidden` (oko) i `.test` (probówka, jedno): przy wyborze widzi je tylko admin (`getPickVenues`), mecze z testowego nie liczą się nigdzie w statystykach (`countedMatches`, `isPracticeMatch`). „Domek” oznacza się sam raz (`markHomeAsTest`). |
| v494 | **Tryb kibica** (`js/fan.js`): guzik „Kibicuj”, link `?watch=` = tylko ten mecz (`linkOnly`), powiadomienie od bliskiej osoby, seria debla idzie sama; 6 reakcji kanałem `mecz-ID` (zdarzenie `fan`, bez zapisu), dźwięk najwyżej co 3 s, wyciszanie kibica i przełącznik „Reakcje kibiców”; sędzia ich nie widzi. Dźwięki meczu bez głosu. |
| v495 | **TV kibica**: adres `…/kibic` → `?kibic=1`, lista meczów na żywo, potem `BadmintonScreen.connectFan` (sesja ekranu bez kodu, tylko podgląd, `html.screen--fan`), inne sety i statystyki guzikiem u góry. |
| v496 | Zaproszenie dla kibica ma dopisek z krótkim adresem na telewizor: `tinyurl.com/kibicTV` → `/kibic/` (`FAN_TV_ADDRESS`, `payload.after`). „Zareaguj” zamienia się w rząd ikon (zwija się po 7 s, po dotknięciu obok albo „Wstecz”). Imię kibica przed pierwszą reakcją: widok `#fan-who` (`askName`) po wejściu w kibicowanie bez konta i pole na starcie TV kibica (`#fan-tv-name`); `js/tv.js` obsługuje pola `data-tv-text` pilotem. Rozgrzewka u kibica jest w widoku meczu (`.match-hero--fanwarm`), bez okienka. Miejsce testowe fioletowe także w wybranym polu (`.place-field--test`), a `getPickVenues` nigdy nie daje ukrytych i testowych nie-adminowi. |
| v497 | Imię kibica bez konta jest obowiązkowe: usunięty guzik „Tylko oglądam”. „Wstecz” na pilocie wraca z pytania o imię do listy meczów. |
| v498 | „Oglądaj na telewizorze” (guzik w meczu, w secie ikona na pasku kibica): adres `FAN_TV_ADDRESS`, wysyłanie i skaner. TV kibica pokazuje kod QR `?kibicTv=KOD`; telefon wysyła kanałem `tv-KOD` zdarzenie `fan` `{id, n}` (mecz i imię), telewizor odpowiada `ok` i robi `connectFan`; bez zapisów w bazie i bez prawa do zmian. Rola bez logowania nazywa się wszędzie „Poznaj jako obserwator”. |
| v499 | **Wymuszona zmiana serwisu (admin):** przełącznik w panelu admina (domyślnie wyłączony, pamięta go urządzenie: `badminton-admin-force-serve`), potem 3 szybkie kliknięcia kafelka strony (`forceServe`). Przy 0:0 zmienia `liveSet.firstServer`, później `liveSet.srv {s,a,b}` ważne tylko przy tym wyniku, a punkt zdobyty po zmianie dostaje wpis w `srvAt` seta (statystyki serwisu, `analyzeSetLog`); w 1. secie dopiero od pierwszego punktu. Kolejny set dalej zaczyna zwycięzca poprzedniego (BWF), także po wymuszonej zmianie. Po wykryciu miejsca okręca się pinezka (`place-field--hit`). `getSamePlace` nie zdradza ukrytych i testowych miejsc nie-adminowi. |
| v500 | Panel admina: instrukcja wymuszonej zmiany serwisu domyślnie schowana, rozwija ją „i” w kółku (`admin-force-serve-info`). |
| v501 | Wymuszona zmiana serwisu: zamiast trzech kliknięć **przytrzymanie kafelka 2,5 s** (`FORCE_SERVE_HOLD_MS`, wypełnianie `set-play__side--holding`), działa też w 1. secie przy 0:0 (po losowaniu). Instrukcja pod „i” zwija się po wyjściu z ekranu. |
| v502 | „Zmień składy” po secie ma zielony kontur (wcześniej szary), tak jak na ekranie meczu. |
| v503 | „Zmień składy” po wyczyszczeniu: wpisani zawodnicy znikają z listy, aż skład ma cztery osoby; dopiero wtedy do zamiany są wszyscy (`renderRotationSwapGrid`). Miotełka i strzałki są na pływającym pasku razem z „Gramy!” (`.rotation-bar`). |
| v504 | Pod formularzami (`.new-match-layer`) w pionie jest pełne tło, więc nie wystają spod nich guziki meczu; pasek składów bez ciemnej obwódki. |
| v505 | **Zmiana stron:** strzałki na środku kreski na ekranie zewnętrznym (`#screen-swap`, zawsze w tym samym punkcie) i małe w telefonie każdego, kto może wpisywać punkty (`courtSwapButton`). Wspólne dla wszystkich urządzeń i kibiców: `match.courtSwap {on, at}` (kanał na żywo + chmura, łączone po własnym `at`), klasa `html.court-swapped`, `syncCourtSwap` z płynnym przejazdem. To tylko kolejność na ekranie; A/B, wynik i statystyki bez zmian. Po meczu widok wraca do A po lewej. |
| v506 | Zmiana stron tylko tam, gdzie drużyny są obok siebie: w telefonie w secie i po secie, na ekranie zewnętrznym wszędzie. Lista jedna pod drugą na stronie meczu (i kafelki setów pod nią) zostaje w stałej kolejności, bez strzałek. |
| v507 | Ekran zewnętrzny: strzałki zmiany stron nie zasłaniają okien „Zacznij set 1” i „Kto serwuje”; kropka statusu w przerwie i rozgrzewce tak duża jak w secie. |
| v508 | Opaska przy zablokowanym telefonie: cichy dźwięk był poniżej progu „słyszalności” Chrome (−72,25 dB), więc Android zamrażał stronę po ok. minucie. Teraz ok. −56 dB przy 40 Hz; kanał na żywo i odświeżanie działają też w tle, gdy gra opaska (`BadmintonPilot.awake`). Kto już używał opaski na tym telefonie, ma ją połączoną od razu po utworzeniu meczu (`autoLink`); muzyka wtedy milknie. Plan po grze 29.12: `docs/PLAN-29-12.md`. |
| v509 | Ekran zewnętrzny po grze 29.12: set 1 i losowanie serwisu na ekranie i na każdym telefonie prowadzącym (`isServeDuelStarter`, `claimServeDraw`/`receiveServeDraw`: liczy się wcześniejszy klik, reszta pokazuje to samo losowanie, `servePickerHidden`); okna „na telefonie” usunięte; set bez zdjęć, duże nazwy; „Pauza” w secie (`renderPauseBadge`), „Przerwa” tylko między setami; opaska: cofnięcie ostatniego punktu 3 s; podsumowanie seta bez strzałek, na ekranie „Edytuj wynik” (`openScorePick(m,'edit')`); punkty przy kresce; mały budzik (`court-alarm--screen`) z „Anuluj set”/„Zakończ mecz”; pełne tło zmiany składów; większe okno punktów ze stronami jak na korcie; po meczu debla „Zmień składy” (`canGoOn`; zmiana w bazie wgrana 29.12.2026: `supabase/screen_next_match.sql`, baza odpowiada wtedy `bad_request_2`); szary minus pod plusem na każdym urządzeniu (`score-minus`, zabiera ostatni punkt tej strony z zapisu `pts`); lotka na ekranie przy dolnej krawędzi punktów, środek między plusem a minusem (`--sq`); imiona pary w dwóch linijkach (`.nm-br`); telefon: duże punkty, lotka pod punktami zamiast na zdjęciu; transfer: `league_pulse` (sygnał) + `league_delta` (tylko zmienione części, `cloudBase`) zamiast całej ligi 136 kB przy każdym zapisie; bez `supabase/league_delta.sql` w bazie działa po staremu (`deltaOk = false`) |
| v510 | Punkty liczy każdy zalogowany z listy „na hali” (`isHallHelper`: `presentIds`, nie gra, nie sędziuje): plusy, minusy, serwis, pauza, start seta; bez kończenia meczu, składów i anulowania seta. Taka osoba nie wpada w tryb kibica, nawet gdy wcześniej kliknęła „Kibicuj”. Rozgrzewka turkusowa `#2dd9e0` |
| v511 | „Koniec gry” do bliskich wszystkich grających wysyła serwer 10 min po meczu albo serii: `supabase/personal_push.sql` (`personal_tick` co minutę w pg_cron, kolejka `push_outbox`, wysyłka funkcją `plan-reminders` z `{outbox:true}`, `personal_sent_log` przeciw powtórkom); zasady i klucze jak `getPersonalDoneState`, telefon po 15 min tylko w zapasie. Przełącznik „Wysyłanie automatyczne” (`personalNotify.auto`). Karta w profilu zwinięta po każdym wejściu (`personalPanelOpen`). Po 5 min pytanie w centrum powiadomień (`getPersonalAsk`, nic nie zapisuje) |
| v512 | Szukanie drużyn (`teamSearch`, `getFoundTeams`): pole na imię albo nazwę (bez polskich znaków też działa) i rząd zawodników; jedna osoba = jej drużyny, dwie = wspólna. Od 7 drużyn; po wyjściu z zakładki czyści się, po powrocie z drużyny zostaje; goście na końcu rzędu. Nowa drużyna: od razu informacja „Taka drużyna już jest” z „Otwórz” (`renderNewTeamExisting`), bez blokady „jest w grze”, zajęta automatyczna nazwa dostaje numer (`freeAutoTeamName`), osoby obok siebie (`renderNewTeamPlayers`), zdjęcie pierwszej osoby od razu u góry, bez „(opcjonalnie)” |
| v513 | Zmiana serwującego dla każdego, kto liczy punkty (telefon i ekran zewnętrzny): przytrzymanie lotki 1,2 s (`SERVE_HOLD_MS`, `.serve-big--holding`), dymek „Zmienić serwującego?” (`.serve-change`), potem `forceServe`. Przełącznik i przytrzymanie kafelka z panelu admina usunięte W deblu dymek pyta „Zmienić stronę serwisu?”, w singlu „Zmienić serwującego?”. Własna nazwa drużyny: krótka na środku dwóch linijek, dłuższa w dwóch, słów nie dzielimy. Zwykły set na żywo: mniejsze punkty, po prawej mniejszy plus i minus, lotka na lewym dolnym rogu punktów, strzałki na środku, plus jako rysunek (wyśrodkowany). ZASADA użytkownika: uwagi do ekranu zewnętrznego NIE dotyczą zwykłego seta w aplikacji. „Lotka setowa” bez licznika, jako nagłówek okna z punktami. Statystyki lotek setowych (`shuttleStatRows`): wykorzystane, set za pierwszą, średnio na set, obronione, najwięcej obronionych w secie, meczowe wykorzystane. Każdy procent to `StatRatio` („6 z 10” albo „60%”), dotknięcie wiersza `[data-stat-swap]` przełącza wszystkie i zapamiętuje (`badminton-stat-share`), opisy pod „?” mają wersję procentową w `STAT_HELP_SHARE`. Kolory stron (`--side-a` #8accff, `--side-b` #f5858c) tylko w statystykach meczu i seta oraz w konfrontacji; set na żywo i karty meczów zostają neutralne. |
| v514 | Przytrzymanie lotki trwa 1,8 s (`SERVE_HOLD_MS`, ten sam czas w CSS `.serve-big--holding::after`); tyle samo będzie miało przytrzymanie nazwy drużyny. **Naprawa błędu z v513:** na ekranie zewnętrznym `.serve-big` miało `position: static`, więc jego niewidoczne pole dotyku zasłaniało plus, minus i punkty strony serwującej. Zwykły set w pionie: kafelki zawsze równe (`minmax(0, 1fr)`), mniejszy plus i minus, lotka 40 px pod punktami. Minus przy zerze niewidoczny. Krótkie dotknięcie lotki: dymek „Przytrzymaj, aby zmienić stronę serwisu” (`showServeHoldTip`). Miotła („Pokaż wszystkie”, „Wyczyść składy”) gra `sweep`. **Telefon użytkownika ma 360 punktów szerokości**: układ zawsze mierzyć przy 320–430, nie tylko 384 |
| v515 | **Zmiana zawodnika w deblu (kontuzja):** przytrzymanie nazwy strony 1,8 s (litery wypełniają się, `.nm--holding`), dymek, okno `.sub-dialog` (kto schodzi, kto wchodzi z `presentIds`), brak wolnych = „Anuluj set”. Dane: `liveSet.subs` / `sets[].subs` `[{side,out,in,a,b}]`, skład meczu bez zmian; `courtIds` = kto na korcie. Set ze zmianą: każdemu do setów i punktów (`playerSetPoints`, tylko czas na korcie), nie parom, nie konfrontacji, nie do wyniku meczu (`recalcMatchScores`). `isNoWinnerMatch` = „Bez zwycięzcy” z powodem; nie jest remisem ani rozegranym meczem. Po takim secie tylko „Zmień składy” (bez osoby, która zeszła). `personal_push.sql` pomija takie mecze (uruchomione w Supabase 30.12). **Ekran:** komunikat „Mecz jest na …” dopiero po zgłoszeniu ekranu (`BadmintonScreen.whenOn`), razem z zieloną ikonką. **Dźwięki:** `swap` (świst, telefon i ekran), `hold` (ładowanie, urywa się po puszczeniu). „Lotka setowa” w `.set-play__field`, jedna całość ze złotą ramką. Po końcu seta guziki podsumowania nie reagują 1,2 s (`SET_DONE_GUARD_MS`), bo wyskakują w miejscu plusa. Cofnięcie ostatniego punktu opaską: 1,8 s (`UNDO_LAST_MS`, było 3 s). Ikonka opaski bez fal, aktywna wygląda jak aktywna ikonka ekranu |
| v516 | **Lista opasek na ekranie zewnętrznym** (`js/screen.js`): telefon z połączoną opaską zgłasza się obecnością na kanale `ekran-<kod>` (`tellBand`, `role: 'band'`, bez zapisów w bazie; naciśnięcia najwyżej co 10 s), ekran zbiera (`takeBands`, `bands`), ikonka `.screen-tools__bands` obok ikonki ekranu tylko, gdy ktoś ma opaskę (pomarańczowa kropka = któraś nie działa), dotknięcie otwiera `#band-list`. Stany: Działa, Czeka (nikt jeszcze nie nacisnął guzika), Brak sygnału (telefon zniknął albo inna aplikacja przejęła guziki). Rozładowanej opaski strona nie widzi. **Zmiana zawodnika:** przytrzymać można nazwę albo zdjęcia (`.set-play__side-head`), wypełnia się jedno i drugie; krótkie dotknięcie pokazuje „Przytrzymaj, aby wymienić zawodnika”. W secie na żywo kolejność ikonek jak na stronie meczu: opaska, ekran. Dźwięki `swap` i `hold` są w grupie „Akcje” |
| v517 | Połączona opaska i ekran w secie na żywo pełne zielone, jak na stronie meczu. Grubość linii wszystkich zwykłych ikonek ok. 1,8 punktu (reguły `svg[width=…]` na końcu `styles.css`: nowa ikonka ma viewBox 24 i atrybut `width` równy wielkości na ekranie), guziki 36 px (strona meczu, set) mają ikonki 25 px, 40 px (telefon poziomo) 27 px, 44 px (ekran zewnętrzny) 30 px. Nowa ikonka smartwatcha (J8): po przekątnej, otwarty pasek, wskazówki; jedno miejsce: `ICON` w `js/pilot.js` |
| v518 | Cofnięcie punktu i wyczyszczenie punktów słychać na klikanym telefonie i na ekranie zewnętrznym (`EVERYWHERE` w `js/sounds.js`), jak zmianę stron. `liveSet.clearedAt`: tablet i kibic odróżniają sprzątanie od cofnięcia jedynego punktu |
| v519 | Następny mecz w serii debla planowany w trakcie gry: `match.nextLineup` (własny czas `at`, scalanie `mergeNextPlan`), widoczny dla admina i osób na hali; wejście: „+” na liście meczów i kremowy guzik w meczu (`--warmup`, ten sam kolor co rozgrzewka); znika po innym meczu serii albo 5 min po końcu gry (kasowany też z bazy). „Rewanż” po singlu na ekranie zewnętrznym (`screen-rematch`, `rematchOf`, SQL `screen_next_match` z odpowiedzią `bad_request_2_3`). Kibicowanie: jeden guzik (`data-fan="ways"`) z oknem: tutaj, link, telewizor |
| v520 | Plan jest razem z guzikami meczu: gdy istnieje, nie ma guzika dodawania ani „Zmień składy”, tylko „Zakończ mecz” (`nextPlanInActions`), a „Zacznij” dopiero po nim; koniec z planem odkłada podsumowanie (`notifyDeferred`), wysyła je wygaśnięcie planu; w trakcie seta zamiast „Zmień składy” (i tak nie działało) jest „Następny mecz”. Panel planowania kremowy (`.new-match-layer--plan` nadpisuje `--accent`, `--accent-rgb`). Guzik kolejnego składu ma ikonę osoby ze strzałkami, a przy pustym składzie `FILL_LINEUP_ICON` (`rotationNextBtn`). Linie ikonek w całej apce ok. 1,5 punktu |
| v521 | Ekran zewnętrzny: w podsumowaniu seta zaplanowany skład jest pod kremowym guzikiem „Następny mecz: imiona” (zamiast „Zakończ mecz”); „Gramy!” kończy trwający mecz i zaczyna następny. Opaska zostaje połączona na następny mecz serii i rewanż: 5 min po meczu czeka (`restMatch`), potem łączy się sama (`relink`, `badminton-pilot-last`); ręczne rozłączenie to kasuje. Telefon z opaską jest na kanale ekranu także na ławce |
| v522 | Nocny przegląd. **Naprawy:** „wstecz” zamyka okno kibicowania, menu pod „+” oraz dymki zmiany serwisu i zawodnika (`BACK_OVERLAY_ACTIONS`); pilot TV w lewo/prawo najpierw trzyma się wysokości (`next` w `tv.js`); po połączeniu gościa z kontem nowy numer dostają też `subs` i `nextLineup` (`mapMatchExtraIds`); telefon po meczu nie udaje połączenia z ekranem, gdy gra już coś innego (`sharedMatch`); długie imiona po secie na wąskim telefonie; guzik planu nad meczem w widoku poziomym; większe pola dotyku małych guzików. **Szybkość:** pamięć napisów dat (`formattedDates`), odświeżanie w secie pisze tylko zmiany (`setText`/`setClass`), `sw.js` instaluje pliki pod adresami z `?v=` (bez podwójnego pobierania), nagrania mają własny numer `?v=s515` i osobną pamięć `badminton-sounds-v1` |
| v523 | **Telefon w pionie** w zainstalowanej aplikacji (`mayRotate`, `syncOrientationLock`): obracają się tylko mecz i set, ekran zewnętrzny, kibicowanie, zrzuty, ranking i konfrontacja; tablet, laptop, karta przeglądarki i iPhone bez zmian. **Bez powiększania palcami** (`viewport` maximum-scale, na iPhonie `touch-action`); zrzuty przybliżają się same (dwa palce, dwa stuknięcia). „Kto jest na hali?”: wszyscy goście, dawno niewidziani na końcu (wcześniej po 90 dniach znikali: sprawa Kuby). `formatDuration`: koniec z „3 h 60 min”. Reakcje kibiców: prawdziwe nagrania, serce = `love`. |
| v524 | **Statystyki:** bez „Lotki setowe na set”; tempo wszędzie z punktów obu stron (`addSetTempo`, `tempoOf`; profil liczył tylko własne), bez setów wklikanych po fakcie; sety z pierwszym serwisem i bez niego jako proporcja; „Średnio punktów w secie” w profilu tylko z setów do 15 (`sets15`); panel meczu z jednym setem bez średniej przewagi i pierwszego serwisu; nowe wyjaśnienia. Sprawdzone osobnym przeliczeniem 65 meczów ligi. |
| v525 | Dopisek **„mało danych”** (`fewSetsTag`, `PBP_FEW_SETS = 5`) przy „Punkt po punkcie” i „Lotki setowe i meczowe” w profilu zawodnika i drużyny oraz w konfrontacji, gdy jest mniej niż 5 setów liczonych na żywo; w statystykach meczu bez dopisku. |
| v526 | **Archiwum powiadomień.** W centrum przesunięcie w prawo chowa, w lewo usuwa (ikona pod wiadomością, `.notif-swipe`), do tego ikona pudełka i „Archiwum” przy zaznaczaniu. Zachowane (`archivePlanNotifications`) dostaje `deletedAt` w lidze i trafia do prywatnej tabeli `notif_archive` (`supabase/notif_archive.sql`, RLS tylko właściciel) oraz `localStorage` `badminton-notif-archive-<uid>`; baza jest czytana dopiero po otwarciu archiwum, tylko zmiany (`pullNotifArchive`). Wejście: profil → karta powiadomień. W teście wyłączone. |
| v527 | Wyraźne poziome linie (2 punkty) między działami statystyk globalnych, nad tabelą rankingu i między grupami w konfrontacji (reguły na końcu `styles.css`). |
| v528 | **Dźwięk powiadomienia systemowego** „Serwis i as”: `sounds/badminton-powiadomienie.mp3`, w panelu dźwięków odsłuch, pobieranie i instrukcja (`renderSystemSoundRow`), zapis przez okno „gdzie zapisać” (`showSaveFilePicker`, w zapasie zwykłe pobranie); „Reakcje kibiców” to zwykła grupa dźwięków (`fan`), razem z pozostałymi; strona nie może go narzucić, każdy ustawia go w telefonie. Powiadomienie systemowe jest ciche, gdy nasza aplikacja jest na ekranie (`isAppVisible` w `sw.js`, `silent` w `push.js`; okna Pompek się nie liczą), a dźwięki centrum powiadomień w aplikacji grają jak dotąd. |
| v529 | „Jak ustawić?” w panelu dźwięków po rozwinięciu samo przewija się na ekran, a po zamknięciu panelu zwija się. Panel dźwięków ma nagłówek z iksem (przyklejony), przyciemnione tło (`#sound-backdrop`) i zamyka go też „wstecz”. Treść zależy od urządzenia (`getDeviceKind`): Android zainstalowany albo w przeglądarce, iPhone/iPad (bez pobierania), komputer. |
| v530 | **Opaska bez obietnic** (`pilot.js`): strona nie wykryje opaski, więc po utworzeniu meczu `autoLink` dalej przejmuje guziki (żeby nie ruszyło Spotify), ale zamiast „Opaska przejęta” pokazuje w widoku meczu `#pilot-ask` „Masz dziś opaskę? Naciśnij dowolny guzik” (`offerAsk`, `askDone`; nigdy w secie). Zapis `a:<id>` = przejęta przez aplikację, `m:<id>` = potwierdzona lub połączona ręcznie. Do pierwszego sygnału `state()` = '' (nie ma jej na liście ekranu). „Dziś bez opaski” wycisza na 12 h (`badminton-pilot-none`). Zielona po odświeżeniu i w kolejnym meczu serii tylko, gdy prawdziwe naciśnięcie było do 4 h temu (`badminton-pilot-press`, `fresh`); mecz zaczęty przed północą liczy się dalej (`tonight`). **Centrum powiadomień:** w prawo = usuń, w lewo = archiwum, ikona znika od razu po niedokończonym przesunięciu, archiwum tylko po zaznaczeniu; cztery akcje mieszczą się od 320 px. |
| v531 | **Miejsce testowe nikogo nie zawiadamia**: `queueLeagueNotification` dla meczu z `isPracticeMatch` przepuszcza tylko wiadomości do osoby, która zapisuje mecz, a osobistych nigdy; `getPersonalDoneState` i `notifyPersonalStart` liczą tylko `countedMatches()`; `skipPersonalAutoForPractice` wstrzymuje automat serwera, gdy tego dnia nie było prawdziwego meczu. Pełny warunek na serwerze jest w `supabase/personal_push.sql` (wgrane do Supabase 30.12.2026). **Tryb testowy**: `getPlanNotificationCopy` dopisuje „🧪 Test:” i „To tylko próba aplikacji.” do wiadomości dla bliskich. Pytanie po grze: „Wyślij” / „Pomiń tym razem”. |
| v532 | **„Koniec gry” do bliskich nie wychodzi drugi raz.** Telefon odblokowany po dłuższym czasie wysyłał zapasową wiadomość na podstawie danych sprzed wysyłki serwera (`catchUp` wracał z niczym, gdy trwało inne pobieranie albo nie było jeszcze sieci) i nadpisywał wpis serwera tym samym numerem. Teraz `processPersonalAutoSend` czeka na `BadmintonCloud.ensureFresh()`; bez świeżych danych nic nie wysyła i próbuje za minutę. |
| v533 | **Przegląd wszystkich statystyk** (niezależne przeliczenie 65 meczów i losowych lig). Czas meczu zakończonego = od startu pierwszego seta do końca ostatniego (`getFinishedMatchSec`). Tempo w meczu liczy `addSetTempo` jak profil; sety wklikane po fakcie (`hasRealSetTime`, poniżej 1,5 s na punkt) nie wchodzą do tempa, średniego, najkrótszego i najdłuższego seta. Średnia przerwa z tego samego czasu co „Czas przerw”; procenty osi czasu z gry i przerw. Przy jednym secie bez średnich i skrajnych setów. Podsumowanie miesiąca i roku liczone przy otwarciu. Serie, forma i odznaki według dnia gry (`compareMatchesNewestFirst`), bez meczów nierozstrzygniętych. Nazwy: „Przerwy między setami”, „Średnia suma punktów w secie”, „Najdłuższy mecz … sam czas gry”; opis punktów w deblu. |
| v534 | **Początek każdego sezonu:** dopóki w bieżącym roku nikt nie zagrał, lista meczów, rankingi, statystyki globalne, konfrontacja i profile pokazują „Sezon RRRR czeka na pierwszy mecz” i przycisk do ostatniego sezonu z meczami (`renderNewSeasonHint`). Bez wpisanego roku; sprawdzone symulacją przełomu 2026/27, 2027/28 i roku bez gry. |
| v535 | **Mniej ruchu do Supabase, porządki.** `cloud.js`: zapis = jedno sprawdzenie wersji (`mergeAndPushLeague`, wiersz przekazany do `pushToLeague({row})`), bez wysyłki, gdy chmura ma to samo (`cloudHasAll`, `canon`), jeden zapis naraz (`flushPush` łączy prośby), `app_state` tylko po zmianie (`lastUserPrint`), `pullFromLeague({recent})` przy starcie; `SIGNED_IN` przy powrocie do karty nie loguje od nowa (`syncedUserId`, hak `isSignedInAs`); `lostEdits` wymusza wysyłkę zgubionych zmian. Zrzut ekranu z bocznym menu (`shotNavSpace`). Pilot TV zamyka komunikat (`.app-alert__ok`). Usunięte nieużywane funkcje, style i obrazki. Supabase: zadanie `plan-reminders-15min` woła funkcję tylko, gdy jakaś gra (open/started) jest w oknie przypomnienia 24 h albo 2 h. |
| v536 | Archiwum powiadomień: wpis otwiera to, dokąd prowadził (`openArchivedNotif`), „Przywróć” oddaje go do centrum z nowym numerem i `restoredAt` (stary ma znacznik usunięcia). Podsumowania porównują z poprzednim okresem, w którym zawodnik grał (`renderSummaryCompare`). Ikona pod przesuwaną wiadomością gaśnie z ruchem palca. Po powrocie z tła (10 min) aplikacja sama przechodzi na nową wersję (`refreshIfOutdated`), nie w trakcie meczu. |
| v537 | „Twój rok na korcie” (`js/story.js`, krój `fonts/inter-display-black.woff2`): opowieść o roku na pełnym ekranie. Okno 31.12 od 20:00 do 14.01 liczy `activeYear()`, rok jest parametrem, więc nic nie trzeba zmieniać co roku. Plansze wybiera `build()` z danych (najwyżej 8 środkowych wg `v`), kolory i hasła przesuwają się z rokiem. Baner: do obejrzenia w Meczach i Statystykach, potem tylko w Statystykach. Powiadomienie roczne otwiera opowieść, pod nią jest tabela. |
| — | **Wibracja opaski: zrezygnowano** (24.12.2026). Strona nie może sama jej uruchomić, a powiadomienia wymagałyby włączenia w aplikacji zegarka u każdego gracza; w próbie na Mi Band 9 w ogóle nie doszły. Strony testowe `wibracja.html` i `pilot.html` usunięte. |
| v323 | **Losowanie i animacja serwisu:** losowanie 20–29 bardzo szybkich przeskoków (ok. 2,3–3 s, losowa strona startowa, zwalnia na końcu — przebieg nic nie zdradza). Rozwinięcie kafelka w widok seta w 3 krokach bez nakładania napisów na ramkę: wybór gaśnie → okno rośnie (FLIP, zmierzony rozmiar docelowy = widok na żywo) → pojawia się set; brak skoku przy przejściu w widok na żywo |
| v322 | **Zasady BWF 3×15 + koniec walki o serwis:** `isSetComplete(a,b,target)` — do 15, od 14:14 przewaga 2, przy 20:20 decyduje punkt (max 21); system meczu w `m.setPoints` (nowe = 15), stare bez pola → `getMatchSetPoints` wykrywa z wyników (21:19, 22+ → 21); stare mecze „Sety do 21 (dawne zasady)” w szczegółach. Liczba setów bez limitu, mecz nie kończy się sam. Brak przerwy przy 8 i zmiany stron (świadomie). Walka o serwis: bez czasu, statusu (faza `serve_duel` pokazuje „Rozgrzewka”) i statystyk; w pickerze przycisk **Losuj** (`drawServeSide`). Podsumowanie ostatniego seta: przycisk „Rozpocznij set N” (`canStartNextSetFromDetail`, `data-action="play-set"`) |
| v321 | **Wyjście z apki „wstecz” dwa razy:** na ekranie głównym (`isMainAppUi`) dodatkowy wpis w historii; pierwsze „wstecz” → toast „Naciśnij wstecz jeszcze raz, aby wyjść” (`exitArmedUntil`, 2 s), drugie zamyka apkę. Okienko „Tak/Nie” niemożliwe — strona nie może sama zamknąć PWA |
| v320 | **Systemowe „wstecz” (Android):** wcześniej zamykało PWA (apka nie używa historii). Teraz `syncNavGuards()` trzyma w `history` po jednym wpisie `{bmBack:n}` na otwarte okno i podekran (`getBackDepth`), `popstate` klika widoczny przycisk z `BACK_OVERLAY_ACTIONS`, a potem `BACK_SCREEN_ACTIONS`. Strzałka w apce zdejmuje nadmiarowe wpisy (`history.go(-n)` + `navPopSuppress`). Na ekranie głównym „wstecz” zamyka apkę jak dawniej |
| v319 | **Zdjęcia w Supabase Storage:** bucket `avatars` (`supabase/avatars_storage.sql`, publiczny odczyt, zapis tylko `authenticated`, 1 MB, jpeg/png/webp). Nowe zdjęcia: `prepareAvatarFromFile` → `BadmintonCloud.uploadAvatarDataUrl` (nazwa = SHA-256, `cacheControl` 1 rok, sprawdzenie HEAD) → w danych tylko URL; bez sesji/sieci fallback na data URL. `migrateInlineAvatarsToStorage()` (po starcie i po syncu ligi) przenosi istniejące data URL z zawodników, drużyn i `teamMeta` zakończonych meczów. `sw.js`: cache-first dla avatarów w osobnej pamięci `badminton-avatars-v1` (przetrwa aktualizacje). Przed migracją zdjęcia = ~557 z 618 kB ligi (5 unikalnych, 22 kopie w meczach) |
| v318 | **Oszczędzanie transferu Supabase (egress) bez spowolnienia syncu:** `pullFromLeague()` najpierw pyta tylko o `updated_at`, pełny payload (~620 kB) tylko gdy się zmienił (`leagueRowCache`, zasilany też z Realtime i własnego pusha). Cichy push co 4 s (`pushLeagueQuiet`) pomija wysyłkę, gdy zmieniły się tylko zegary (`elapsedSec`, `lastTickAt`, `serveSec`, `serveTickAt` — odcisk `leagueFingerprint`). Akcje użytkownika (`flushPush`, `immediatePush`) bez zmian — wysyłane od razu. Symulacja: 44 → 2 pełne pobrania, 14 → 3 zapisy. **Zegary bez dryfu:** tyknięcia przesuwają `lastTickAt += delta*1000`, a `mergeMatchTimings` liczy w ms (`splitClockMs`) zamiast zaokrąglać i ustawiać „teraz” — wcześniej ~21 s straty na 10 min przy nierównym tykaniu |
| v317 | **Fix usuwania (sync):** `isLeagueRegression` liczy chmurę bez encji z lokalnym tombstone (`withoutLocallyDeleted`) — wcześniej każde usunięcie zawodnika/meczu/drużyny blokowało push i usunięty wracał po odświeżeniu. `removePlayerFromData` daje tombstone także meczom i drużynom, które znikają razem z zawodnikiem |
| v316 | **Kolejność meczów:** lista i historia w profilach sortowane `compareMatchesNewestFirst` (data ↓, `createdAt` ↓) — wcześniej kolejność tablicy po merge z chmury (mecz z innego urządzenia lądował na końcu). **Usuwanie konta przez admina:** RPC `admin_delete_user` (`supabase/admin_delete_user.sql`) kasuje `auth.users` + `app_state`; wcześniej zostawało konto logowania i zawodnik wracał przy kolejnym logowaniu |

---

## Pułapki dla agenta (czytaj!)

1. **`await` tylko w `async` funkcjach** — błąd składni = martwa aplikacja (zero kliknięć). Handler: `content?.addEventListener('click', async e => {`
2. **Cache:** podbij **trzy miejsca:** `sw.js` `CACHE`, `index.html` `APP_CACHE_VER`, oraz `?v=` na `app.js`, `cloud.js`, `push.js` i `styles.css` w `index.html`
3. **Nie używaj** `navigator.share({ files })` jako domyślnego share dla Messengera/WhatsApp
4. **Welcome przed auth** — `?claim=` / `?join=` / `?plan=` pokazują welcome z wyróżnionym „Graj jako zawodnik”
5. **`commitLiveSet`** + merge: po zakończeniu seta chroni `beginLiveSettling` i reguła `isSetFinishedInMatch`
6. **`syncScoresFromSetForm`:** pola input mogą być nieaktualne vs model z przycisków +
7. **Supabase Confirm email:** mail idzie z Supabase, nie z apki — sprawdź SMTP/spam; w dev można wyłączyć Confirm
8. **`js/config.js`** w `.gitignore` — na Pages musi być w deployu u użytkownika
9. **Commit/push** tylko na wyraźną prośbę użytkownika
10. **`_live_app.js`, `fonts/roboto-mono*`** — lokalne śmieci, nie commitować
11. **Przyciski z `data-match-id` + `data-action`** — ogólny handler listy meczów ignoruje elementy z `data-action`; inaczej klik trafia w `openMatch()` zamiast w dedykowany handler
12. **Sync między urządzeniami** wymaga **tego samego konta Google/e-mail** + chmury Supabase; każda przeglądarka ma własny `localStorage`. Pusty stan na nowym PC = zaloguj się i dotknij badge sync w profilu. **Nigdy** nie pushuj pustej/uboższej ligi nad pełną (v302: `isLeagueRegression` w `pushToLeague`; v259: pusta liga)
13. **Centrum powiadomień** montuje się na `#app`, handlery na `document` — nie przenoś logiki z powrotem na `#content`
14. **Pasek zaznaczania powiadomień** — `pointer-events: auto` (rodzic `.notif-center-root` ma `none`)
15. **`mergePlanNotifications`** łączy lokalne i zdalne — usunięcie wymaga filtrowania + push; brak tombstone dla powiadomień
16. **Statystyki:** `computePlayerStats` zwraca `{ singles, doubles, combined }` — nie traktuj wyniku jako płaskiego obiektu
17. **Rotacja składów** — przycisk tylko w **aktywnym** deblu z ≥1 setem; znika po zakończeniu meczu
18. **Kolejność `matches[]` nie jest gwarantowana** — merge z chmury dopisuje nowe mecze na końcu. Do wyświetlania zawsze sortuj (`compareMatchesNewestFirst`), nie polegaj na `unshift`
19. **Usunięcie zawodnika z kontem** — sam tombstone nie wystarczy; konto w `auth.users` odtworzy zawodnika (`ensurePlayerForAuthUser`) przy logowaniu. Admin woła `admin_delete_user`
20. **Limit egress Supabase (Free: 5 GB/mies.)** — liga to jeden JSON ~620 kB; każdy upsert jest rozsyłany przez Realtime do wszystkich urządzeń. Nie dodawaj pełnych pobrań ani pushy w pętlach; korzystaj z `pullFromLeague()` (cache + `updated_at`). Nowe pola tykające co sekundę dopisz do `VOLATILE_LEAGUE_KEYS` w `cloud.js`
22. **Nowe okno / podekran ze strzałką lub „Zamknij”** — dopisz jego `data-action` do `BACK_OVERLAY_ACTIONS` (okna) lub `BACK_SCREEN_ACTIONS` (ekrany), inaczej systemowe „wstecz” go pominie
23. **Punktacja seta** — zawsze przez `isSetComplete(a, b, getMatchSetPoints(m))` / `isSetOnAdvantage(..., getMatchSetPoints(m))`; nie wpisuj na sztywno 21 ani 15
24. **Animacja „Kto serwuje?” → set** — rozmiar okna sterowany z JS (`lockServeShellSize` → `measureServeShellFinalSize` mierzy finalny układ na zwykłej warstwie → `clearServeExpandInlineSize` przy morph). Nie dodawaj CSS-owych przejść `max-width`/`min-height` na `.serve-expand-shell`; zmiany układu widoku seta na żywo pomiar uwzględni sam
25. **Sezony** — widoki statystyk liczą z `getStatsSeasonMatches()` (`computePlayerStats(id, pool)`, `computeTeamStats(id, pool)`); wywołanie bez `pool` = wszystkie mecze (logika gości, kont, scalania — tak ma zostać). Nowy ekran ze statystykami → dodaj `renderSeasonBar()` i obsłuż go w `applyStatsSeasonChange` (miękka podmiana, nie `render()`)
26. **Testy lokalne nigdy nie zapisują do produkcji** — przed testem podmień funkcje `BadmintonCloud` na puste (`Promise.resolve(null)`), `dispatchPlanPush` i `showLocalPlanPush` na puste; po teście wyczyść `localStorage`, `sessionStorage`, IndexedDB `badminton-shots`. Niezalogowany naprawdę i tak nie zapisze `league_state` (RLS), ale testowe mecze zostają w `localStorage`
27. **Zrzut ekranu** — nowy pływający element (dymek, komunikat, okno) dopisz do `SHOT_SKIP_IDS`/`SHOT_SKIP_CLASSES`, inaczej trafi na zdjęcie. Pasek górny jest pomijany, więc go **nie przypinaj** (dawne `pinTopBarForShot` dodawało puste miejsce)
28. **Wake Lock** — w podglądzie przeglądarki w aplikacji Claude blokada jest odrzucana (`NotAllowedError`); testuj logikę przez podmianę `navigator.wakeLock`, działanie na telefonie
31. **Ekran ładowania** (`#boot-cover` w `index.html`) używa `icons/icon-512.png` z zaokrągleniem 22% i ramką `rx=58` — przy zmianie ikony zmień oba miejsca
33. **`healCloud` (cloud.js)** dosyła do chmury **tylko mecze** i najwyżej raz na 5 min (v410). Nie rozszerzaj na zawodników/drużyny: gość scalony z kontem znika bez tombstone i stary telefon by go wskrzeszał; bez limitu czasu dwa urządzenia mogłyby dosyłać sobie ligę (~600 kB) w pętli
34. **Wynik seta (v411, v413)** — okno budowane raz, kolejne dotknięcia tylko zmieniają klasy (bez migania); siatka zawsze 0…limit, niedozwolone liczby przygaszone (`score-pick__num--off`), przy pustym wyborze pogrubiona podpowiedź 15 (`--hint`, tylko mecze do 15; bez koloru). Wynik wybiera się w oknie `#score-pick` (`openScorePick`, `isValidFinalSetScore` = set kończy się dokładnie na tym punkcie; `getScorePickOptions`). Pola `#archive-score-*` / `#set-score-*` zostały, ale są tylko do odczytu — nie wracaj do wpisywania. Niepełnego seta na żywo nie da się zapisać: „Zakończ set” otwiera wybór wyniku, inaczej trzeba anulować set (jego czas odejmuje się od zegara meczu: `m.voidSetSec`)
35. **Zgłoś błąd (v411, v416)** — okienko po otwarciu fioletowe z robaczkiem (`appAlert(…, 'bug')`); w panelu admina „Zgłoszone błędy” (`renderAdminBugs`, `adminBugsOpen`): dotknięcie zaznacza, „Zaznacz wszystkie”, kosz usuwa zaznaczone, miotełka wszystkie — usunięte dostają `bugDoneAt` (niezależnie od usuwania z centrum powiadomień). Wysyłka: najpierw chowa klawiaturę i okno, powiadomienie po 0,4 s. → `bug_report` (fiolet) do zawodników z `player.appAdmin` (ustawia `ensureAdminPlayerFlag` na telefonie admina). Gdy admin jeszcze się nie zalogował po v411, zgłoszenie nie ma adresata — zostaje link mailto
38. **Sędziuj bez zgody (v417)**: `canRefereeWithoutConsent` — założyciel meczu albo mecz bez żadnego grającego z kontem (np. dwóch gości): przycisk „Sędziuj” od razu ustawia `refereePlayerId` (bez prośby). Pozostali: „Poproś o sędziowanie” jak dotąd
39. **Złoty zwycięzca (v417)**: w karcie meczu (`match-hero__row--win`) zwycięzca jest biały; złoto (`--mywin`) tylko, gdy wygrał zalogowany na tym telefonie (`isUserSideInMatch`, `isUserMatchWin`)
40. **Nazwa gościa (v418)**: admin w profilu gościa ma mały fioletowy ołówek przy nazwie (`.guest-rename__pen`, v419; formularz `renderGuestRenameAdmin`, `guestRenameId`) → pole + Anuluj/Zapisz (Enter zapisuje); `renamePlayer` sprawdza unikalność, podbija `updatedAt` i zapisuje od razu do chmury
37. **Zaproś do sędziowania (v420)** widzi tylko grający w meczu, zalogowany własnym kontem (nie gość). Założyciel, który nie gra, ma „Sędziuj” (niebieski). Admin, który nie gra i nie sędziuje, ma dodatkowo fioletowe „Zaproś do sędziowania” (`adminRefInvite`, v421)
47. **v426**: push — ikona zawsze `icon-192.png`, pasek stanu `icons/badge-96.png` (biała sylwetka), kolorowe `notif-*.png` usunięte; akcje reakcji z `data.reacts` (`notifReactActions`). Bliska osoba dostaje **jedno** powiadomienie: `personal_done/more` z wynikami (`meta.games`) i odznakami (`meta.ach`, `buildPersonalDoneDetails`); `notifyPersonalMatchFinished` i `personal_achievement` po meczu wyłączone. Push od bliskiej osoby → centrum powiadomień (`openNotifCenterAt`, `data.kind='personal'`), reakcja z pusha → wysłana + centrum. Reagować można do 7 dni, dopóki nie wysłano (bez `reactClosedAt`/okna pierwszego obejrzenia). Merge: zakończony set wygrywa z tym samym setem na żywo bez względu na zegary
48. **v427 dźwięki**: `js/sounds.js` (`window.BadmintonSounds`) — dźwięki generowane Web Audio API, bez plików, sieci i Supabase; ustawienia tylko w `localStorage` `badminton-sounds` `{on,ui,match,notif}`. W `app.js`: `sfx(name)`, `SFX_BY_ACTION` (miotełka/zgniecenie/punkt/cofnij/wysyłka), globalny pop w fazie capture (bez dublowania, `play` pomija pop <120 ms po innym dźwięku). Gwizdek: start meczu (`createMatchFromDraft`) i seta (`startSetTimer`, raz na `id:n`, nie po pauzie); krótki — koniec seta; podwójny — `finalizeMatch` (`sfxMatchEndAt`, wiwat 1 s później); migawka — `playShotAnimation`; zgniecenie — `app-confirm-ok` z `danger` i toast „Usunięto…”; błąd — toast `error`; powiadomienia w `showNotifFloatingBanner`: złote = cheer, `personal_*` = love, reszta = ding. Ustawienia: głośniczek `.sound-btn` w `.profile-top-row` (bez napisu, przekreślony gdy wszystko wyłączone) → `#sound-panel` (główny + 3 grupy). Raport: `docs/DZWIEKI-RAPORT.md`
46. **v425**: `getPersonalDoneState` — bliska osoba, która grała część meczów dnia, nie blokuje już przycisku na cały dzień (liczą się mecze bez niej); porzucony mecz (bez setów >30 min albo nieruszany 3 h) nie blokuje. Auto-wysyłka po 15 min działa, gdy apka jest otwarta u kogoś zalogowanego (do 6 h). Ponowne dotknięcie wybranej liczby w `#score-pick` zeruje oba wyniki. Pod reakcjami podpis „Zareaguj” (`.notif-reacts-wrap`)
45. **v424**: usuwanie zawodnika w panelu admina — „Usuń zawodnika” otwiera fioletowe okno z kafelkami (`mountAdminDeletePicker`, `adminDeletePickId`; jeden wybór, okno od razu się zamyka, „Zmień”), potem dotychczasowe okno z PIN-em (`deletePlayerOpen`); grający teraz — kafelek wyłączony. Panel z większymi odstępami. Fioletowe zaproszenie admina pod „Sędziuj”, wyśrodkowane, szerokość połowy (`match-invite-row--with-admin`). Niedostępne „Zakończ mecz” jest ukryte
44. **Panel admina (v423)**: zaznaczanie zgłoszeń bez `render()` (`updateAdminBugsSelectionDOM`, pasek `renderAdminBugsBar`); po odblokowaniu i po powrocie z Archiwum/Zgłoszeń `scrollToAdminPanel()` — `window.scrollTo` z wyliczoną pozycją (`scrollIntoView` nie działa przy `overflow-x: clip`), 380 ms po zamknięciu klawiatury
42. **Grasz albo sędziujesz (v422)**: `isMatchRefereeMode` zwraca false dla grającego, `isRefereePlayingInMatch` — sędzia, który gra, nie liczy się jako sędzia (`hasActiveReferee`). Grający zawsze wpisuje wynik w zwykłym widoku
43. **Niebieski tryb sędziego (v422)**: klasa `body.referee-ui` (obok `.app--referee`) — okna z body (wynik seta, losowanie serwisu, dymki) też na niebiesko; każde `showAppConfirm` w trybie sędziego dostaje `tone:'referee'` (gwizdek, niebieskie przyciski, także „danger”). Kolory stron, awatary i statystyki bez zmian. Forma: podpis „5 ostatnich meczów”
41. **Rezygnacja sędziego (v420)**: zamiast „Zrezygnuj” w pasku „Sędziujesz jako” — dolny kafelek trybu sędziego jest dużym przyciskiem „Zrezygnuj z sędziowania” (`syncBottomNav`, handler na `document`); okno potwierdzenia `showAppConfirm({tone:'referee'})` w całości niebieskie z gwizdkiem
36. **Ikony push (v411)**: tekstu powiadomienia systemowego nie da się pokolorować — kolor kategorii niesie ikona `icons/notif-{pink,gold,violet,blue}.png` (`notifIconFor` w `sw.js` i `push.js`)
32. **`syncNavGuards`** cofa historię tylko o własne wpisy (`history.state.bmBack`) — inaczej `history.go(-n)` wychodził poza aplikację i wyglądało to jak samoczynne przeładowanie
29. **Nowe akcje zaznaczania** — używaj wspólnych `renderSelectAllBar` i `renderNotifTool` w `.shot-tools`; zaznaczenie = zielona obwódka, bez kółek
30. **Service worker bez przeładowań (v404)** — nie dodawaj `controllerchange → location.reload()` ani osobnego `reg.update()` obok `register('sw.js?v=…')`: to dawało dwie instalacje i 2 przeładowania (link do aplikacji otwierał się 3 razy). HTML/JS/CSS są network-first, więc nowy kod jest i bez przeładowania. Manifest ma `launch_handler: navigate-existing` (Android: link otwiera już działające okno aplikacji). Linki budować przez `getAppShareUrl()` (bez `index.html`)
21. **Zdjęcia nigdy jako data URL w danych ligi** — zawsze przez `prepareAvatarFromFile` (Storage). Pliki w `avatars` są niezmienne (nazwa = hash); nie nadpisuj ich pod tą samą nazwą

---

## Backlog / znane ograniczenia

- [ ] Wiele lig / `league_members` — teraz jedna liga `default`
- [x] Powiadomienia push + centrum in-app — `planNotifications[]`, `queueLeagueNotification`, baner, multi-delete
- [x] Statystyki singiel/debel z przełącznikiem (v270)
- [ ] Normalizacja SQL zamiast JSON blob w `league_state`
- [ ] Share: Messengers nie zawsze wspierają obrazek+link programowo (schowek + deep link to workaround)
- [ ] Reset hasła e-mail — brak dedykowanego UI w apce
- [ ] Testy automatyczne — brak
- [x] **Ikona aplikacji (v403):** pełny kwadrat z ciemnym tłem (`icon-192/512/180`, bez wpieczonych rogów — iPhone nie dorysowuje czarnych), osobne `icon-maskable-192/512` z lotką w bezpiecznej strefie (Android). Generowane z `icons/logo-shuttle.png` (przycięta do treści, ~86% / 74% ikony). iPhone pokaże nową ikonę dopiero po ponownym dodaniu do ekranu głównego
- [x] **Serwis zwycięzcy seta (zasada BWF)** — zrobione w v449
- [ ] Zrzuty między urządzeniami — świadomie brak (wymagałoby Supabase Storage i transferu)

### Ustalenia MVP ligi

1. Jedna wspólna liga (`league_id = default`)
2. Realtime + tombstones dla usunięć
3. Nowy mecz: każdy zalogowany z kontem
4. Edycja: uczestnik + admin; podgląd live: wszyscy

---

## Checklist po większych zmianach

- [ ] `CACHE` w `sw.js`
- [ ] `APP_CACHE_VER` w `index.html`
- [ ] `?v=` na `js/app.js`, `js/cloud.js`, **`js/push.js`**, **`css/styles.css`** w `index.html`
- [ ] `STATE_VERSION` + migracja w `applyLeagueState()` / `loadState()` jeśli zmiana modelu
- [ ] Zaktualizuj **ten plik** (`docs/HANDOFF.md`) — wersja, changelog, nowe pułapki
- [ ] Zaktualizuj `AGENTS.md` jeśli zmieniły się konwencje
- [ ] Przetestuj na telefonie: live set, sync, claim URL, rejestracja

---

## Git (Windows, autor bez globalnego config)

```powershell
& "C:\Program Files\Git\bin\git.exe" add .
& "C:\Program Files\Git\bin\git.exe" -c user.name="krzysi3kjurczak-beep" -c user.email="krzysi3kjurczak-beep@users.noreply.github.com" commit -m "..."
& "C:\Program Files\Git\bin\git.exe" push
```

---

## Słownik funkcji (najczęściej używane)

| Obszar | Funkcje |
|--------|---------|
| Stan | `loadState`, `saveState`, `applyLeagueState`, `applyPersistedState`, `exportLeagueState` |
| Auth | `bootstrap`, `finishAuthSession`, `needsWelcomeScreen`, `isSpectatorMode`, `shouldShowPlayerAuthChrome`, `tryApplyGuestClaim` |
| Mecz live | `beginLiveSet`, `commitLiveSet`, `finishLiveSet`, `adjustLiveScore`, `finalizeServeSide`, `finalizeMatch` |
| Merge | `mergeMatchByUpdatedAt`, `mergeMatchTimings`, `mergePlanNotifications`, `scrubGhostLiveSet`, `softUpdateMatchDetail` |
| Zaproszenia | `openInviteShareSheet`, `dispatchInviteShare`, `buildGuestInvitePayload`, `parseClaimFromUrl`, `parsePlanFromUrl` |
| Planowanie | `createPlannedSessionFromDraft`, `tryJoinPlannedSession`, `startPlannedSlot`, `renderPlannedSessionDetail`, `sendPlanInAppInvites` |
| Powiadomienia | `queueLeagueNotification`, `openPlanNotification`, `mountNotifCenterPanel`, `handleNotifUiClick`, `showNotifFloatingBanner` |
| Statystyki | `computePlayerStats`, `pickParticipantStatsBucket`, `computeH2HStats`, `computeGlobalStats`, `renderStatsFormatToggle` |
| Serie / rotacja | `ensureMatchSeriesStarted`, `getMatchSeriesMembers`, `openRosterRotationForm`, `canOpenRosterRotation` |
| Render | `render()`, `renderWelcomeScreen`, `renderMatchDetailPage`, `renderSetPlayOverlay`, `renderAuthScreen` |
| Uprawnienia | `canEditMatch`, `canCreateMatch`, `canEditSetScores`, `isAppAdmin`, `canManagePlannedSession` |

---

## Mapa zakładek UI

```
Bottom nav
├── Statystyki (stats)
│   ├── Statystyki globalne   [statsSubView=global]   + przełącznik S/D
│   ├── Ranking zawodników    [statsSubView=players]  + przełącznik S/D
│   ├── Konfrontacja (H2H)    [statsSubView=h2h]      + przełącznik S/D (z profilu rywala: powrót do rywala)
│   └── Podsumowanie miesiąca [statsSubView=month]    (z powiadomienia monthly_summary)
├── Mecze (matches)
│   ├── Lista / filtry / serie / multi-select
│   ├── Szczegół meczu (openMatchId)
│   ├── Zaplanowane (matchesRosterTab=planned)
│   └── Overlay: set play, serve picker, info meczu
└── Zawodnicy (players) — ukryte dla kibica
    ├── Kafelki zawodników (wygrane łącznie)
    ├── Kafelki drużyn
    └── Profil zawodnika / drużyny + przełącznik S/D (+ karta „Ty kontra …” u rywala)

Top bar: logo | aparat (zrzut) | Moje zrzuty (wachlarz) | dzwonek powiadomień | avatar → profil
Tryb sędziego: zamiast bottom nav niebieski kafelek „Tryb sędziego”
FAB (planowanie): tylko zalogowany zawodnik, zakładka mecze + planned
```

---

*Ostatnia aktualizacja dokumentacji: 22 grudnia 2026, cache v402, `STATE_VERSION` 27.*
