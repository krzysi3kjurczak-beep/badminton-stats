# Handoff â€” Badminton App (lipiec 2026)

**Dla nowego agenta:** przeczytaj ten plik **w caĹ‚oĹ›ci** przed zmianami. To jedyne ĹşrĂłdĹ‚o prawdy o projekcie. Po wiÄ™kszych zmianach **zaktualizuj ten dokument** i podbij cache (checklist na koĹ„cu). SkrĂłt: `AGENTS.md`.

---

## Szybki start

| Co | Gdzie |
|----|--------|
| **Live (GitHub Pages)** | https://krzysi3kjurczak-beep.github.io/badminton-stats/ |
| **Repo** | `krzysi3kjurczak-beep/badminton-stats` |
| **GaĹ‚Ä…Ĺş** | `main` |
| **Ostatni push** | v318 â€” oszczÄ™dzanie transferu Supabase + zegary bez dryfu (v319 w przygotowaniu: zdjÄ™cia w Storage) |
| **Cache PWA** | `sw.js` â†’ `badminton-stats-v321`; `index.html` â†’ `APP_CACHE_VER = '321'` |
| **Skrypty** | `js/app.js?v=321`, `js/cloud.js?v=321`, `js/push.js?v=321`, `css/styles.css?v=321` |
| **Wersja danych** | `STATE_VERSION = 27` w `js/app.js` |
| **Motyw** | Mobile-first PWA, ciemny UI, akcent `#3dd68c` |
| **JÄ™zyk UI** | Polski |

Lokalny dev: `node serve.js` â†’ otwĂłrz IP:3456 na telefonie (ta sama sieÄ‡ Wiâ€‘Fi).

---

## Architektura (jednym zdaniem)

Jednoplikowa aplikacja **HTML + CSS + vanilla JS** (bez bundlera): stan w `localStorage`, opcjonalna synchronizacja **Supabase** (profil + wspĂłlna liga), render przez `innerHTML` + delegacja zdarzeĹ„ na `#content`.

```
index.html
  â”śâ”€â”€ css/styles.css
  â”śâ”€â”€ js/config.js          (URL + anon key Supabase â€” gitignored w produkcji uĹĽytkownika)
  â”śâ”€â”€ js/cloud.js           (auth, push/pull, realtime league_state)
  â””â”€â”€ js/app.js             (~17k linii: UI, mecze live, statystyki, planowanie, powiadomienia, merge)
  â”śâ”€â”€ js/push.js            (Web Push: rejestracja subskrypcji, lokalny push)
sw.js                       (service worker, precache)
manifest.json               (PWA)
supabase/*.sql              (schema bazy)
docs/                       (ten plik + setup Supabase/Google)
```

**Brak frameworka, brak testĂłw automatycznych, brak TypeScript.**

---

## Przechowywanie danych

### Lokalnie (`localStorage`)

| Klucz | ZawartoĹ›Ä‡ |
|-------|-----------|
| `badminton-app-state` | CaĹ‚y stan aplikacji (liga + sesja) |
| `badminton-ui-state` | UI: zakĹ‚adka, otwarty mecz, profil, `reopenMatchEdit` |
| `badminton-sync-meta` | Metadane syncu chmurowego (legacy); od v299 per konto: `badminton-sync-meta:<user_id>` |
| `badminton-biometric-store` | WebAuthn credential IDs per user |
| `badminton-install-dismiss` | Ukrycie banera instalacji PWA |

### `sessionStorage`

| Klucz | ZawartoĹ›Ä‡ |
|-------|-----------|
| `badminton-pending-claim` | `{ playerId, token }` â€” deep link przejÄ™cia goĹ›cia |
| `badminton-pending-join` | `{ token }` â€” deep link zaproszenia do ligi |
| `badminton-pending-plan` | `{ token }` â€” deep link planowania treningu (`?plan=`) |
| `badminton-app-role` | `'spectator'` \| `'player'` â€” wybĂłr roli z ekranu powitalnego (tylko `sessionStorage`) |
| `badminton-serve-picker-match` | ID meczu z aktywnym serve pickerem |
| `badminton-referee-session` | `{ matchId, joinedAt }` â€” aktywna sesja trybu sÄ™dziego (link `?referee=` lub po zatwierdzeniu proĹ›by) |
| `badminton-pending-referee` | ID meczu z URL `?referee=` przed wejĹ›ciem w sesjÄ™ |

### Supabase (gdy `js/config.js` skonfigurowany)

| Tabela | ZawartoĹ›Ä‡ |
|--------|-----------|
| `app_state` | `user_id` â†’ JSON profilu (`userSession`, `pinHash`, powiadomienia) |
| `league_state` | `league_id = 'default'` â†’ JSON ligi (`players`, `teams`, `matches`, `plannedSessions`, **`planNotifications`**, **`pushSubscriptions`**, `tombstones`, `signupInvites`, `leagueResetAt`) |

**Realtime:** subskrypcja zmian `league_state` â†’ `applyLeagueState` z `merge: false` gdy `cloud.leagueResetAt > local`.

**Usuwanie (v21+):** `recordLeagueTombstone()` + filtrowanie przed merge â€” tombstone zawsze wygrywa. Push ligi przez `exportLeagueState()`.

**Wyzeruj ligÄ™ (v22+):** zostajÄ… tylko zawodnicy z `authUserId`; `leagueResetAt` wymusza peĹ‚ne nadpisanie u wszystkich klientĂłw (bez merge ze starym localStorage). ~~Admin v229: jednorazowy `adminRepairLeagueOnce()`~~ â€” **usuniÄ™te v259** (kasowaĹ‚o ligÄ™ przy pierwszym logowaniu admina na nowym urzÄ…dzeniu). SQL awaryjny: `supabase/league_reset_keep_accounts.sql`.

**Bez `config.js`:** tylko lokalnie; `matchPermissionsActive()` zwraca `false` â†’ edycja meczĂłw dla wszystkich.

Instrukcje setup: `docs/SUPABASE-SETUP.md`, `docs/GOOGLE-LOGIN.md`.

---

## Model danych

### Zawodnik (`players[]`)

```js
{
  id: number,                    // kolejne int, unikalne
  displayName: string,           // unikalne case-insensitive w lidze
  isGuest?: boolean,             // goĹ›Ä‡ bez konta
  authUserId?: string,           // UUID Supabase po rejestracji
  avatarUrl?: string,            // data URL lub URL
  createdByPlayerId?: number,  // kto dodaĹ‚ goĹ›cia
  pendingClaim?: {               // zaproszenie goĹ›cia â†’ peĹ‚ne konto
    token: string,
    createdAt: number,
    email?: string,              // opcjonalne wiÄ…zanie (rzadko uĹĽywane)
    lastSharedAt?: number,
    lastSharedVia?: string,
  },
  updatedAt?: number,
}
```

### DruĹĽyna (`teams[]`)

```js
{ id, name, avatarUrl?, playerIds: [id1, id2], updatedAt? }
```

### Mecz (`matches[]`)

```js
{
  id, date, teamA: [playerId...], teamB: [...],
  scoreA, scoreB,              // liczba WYGRANYCH setĂłw (nie punkty!)
  status: 'active' | 'finished',
  result?: 'win' | 'draw',
  winnerId?: number,
  sets: SetRow[],
  updatedAt?, createdAt?,
  matchClock?: { elapsedSec, status: 'idle'|'running'|'stopped', lastTickAt, startedAt },
  matchTiming?: { restSec, breakPeriods[], phase, phaseStartedAt },
  firstSetStartedAt?, warmupStartedAt?,
  liveSet?: LiveSet,          // trwajÄ…cy set (tylko gdy active)
  serveDuel?: { startedAt, serveSec, serveTickAt, startedByPlayerId },
  teamMeta?: { A: { name?, avatarUrl?, teamId? }, B: {...} },  // deble
  tempGuests?: { [negativeId]: 'ImiÄ™' },  // goĹ›cie tymczasowi w trakcie meczu
  isArchive?: boolean,
  rotationSessionId?: number,     // ID korzenia serii (debel rotacja skĹ‚adĂłw)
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
  courtCount: 1â€“4,
  status: 'open' | 'started' | 'cancelled',
  pool: [playerId],             // wielokortowoĹ›Ä‡: zapis przez link
  slots: [{
    id, label, format,
    teamA: (id|null)[], teamB: (id|null)[],
    startedMatchId?,             // po starcie kortu
  }],
  createdAt, updatedAt,
}
```

**Flow:** FAB tylko w Planowaniu (konto wymagane) â†’ link â†’ logowanie â†’ doĹ‚Ä…czenie (singiel 1 kort: auto A/B; debel 1 kort: wybĂłr strony; multi: pula) â†’ organizator przypisuje z puli â†’ start peĹ‚nego kortu tworzy normalny `match`.

### Powiadomienia in-app (`planNotifications[]`, v246+)

Przechowywane w **stanie ligi** (sync miÄ™dzy urzÄ…dzeniami). To **nie** osobna tabela â€” tablica w `league_state.payload`.

```js
{
  id: number,
  type: string,           // patrz lista typĂłw poniĹĽej
  playerId: number,       // odbiorca
  sessionId?, matchId?, token?, joinToken?,
  fromPlayerId?, joinPlayerId?,
  dedupeKey?, meta?, createdAt, readAt?,
}
```

**Typy aktywne:** `invite`, `league_invite`, `join`, `plan_updated`, `plan_cancelled`, `plan_started`, `plan_assigned`, `plan_leave`, `plan_reminder_24h`, `plan_reminder_2h`, `match_finished_won`, `match_finished_lost`, `match_finished_draw`, `win_streak`, `referee_request`, `referee_approved`, `referee_rejected`.

**WyĹ‚Ä…czone / ukryte:** `match_set_won`, `match_set_lost` â€” nie generowane (v267).

**Kluczowe funkcje:** `queueLeagueNotification()`, `processIncomingPlanNotifications()`, `showNotifFloatingBanner()`, `openPlanNotification()`, `deletePlanNotificationsByIds()`.

**Push:** `dispatchPlanPush()` â†’ Edge Function `send-push`; lokalnie `showLocalPlanPush()` + baner 4 s gdy apka widoczna.

**Preferencje kategorii (v297+):** profil â†’ â€žWĹ‚Ä…cz powiadomieniaâ€ť (od razu panel checkboxĂłw) â†’ â€žZarzÄ…dzaj powiadomieniamiâ€ť. Grupy: `invites`, `plans`, `matches`. SÄ™dziowanie zawsze wĹ‚Ä…czone. Zapis w `userSession.notificationPrefs` + kopia na `player.notificationPrefs`.

**Kluczowe funkcje (v297):** `normalizeNotificationPrefs()`, `shouldDeliverNotificationToPlayer()`, `renderProfileNotificationsCard()`.

### `pushSubscriptions` (v250+)

Mapa `{ [playerId]: PushSubscriptionJSON }` w stanie ligi â€” uĹĽywana przez backend do wysyĹ‚ki Web Push.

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

### Ekran powitalny (wybĂłr roli) â€” v153

Przed logowaniem uĹĽytkownik **musi wybraÄ‡ rolÄ™** (`sessionStorage` â†’ `badminton-app-role`):

| Rola | WartoĹ›Ä‡ | Zachowanie |
|------|---------|------------|
| **Kibic** | `spectator` | Bez logowania; zakĹ‚adki **Statystyki** + **Mecze**; **Zawodnicy** ukryci; brak FAB; brak profili; nagĹ‚Ăłwek â€žZaloguj siÄ™ i grajâ€ť |
| **Zawodnik** | `player` | Bramka logowania (`renderAuthScreen` z chmurÄ… lub `renderPlayerLocalAuthScreen` bez `config.js`) |

**Kiedy welcome:** cold start (brak roli), po **kaĹĽdym wylogowaniu** (`clearSessionRole()`), po zamkniÄ™ciu apki.

**Funkcje:** `needsWelcomeScreen()`, `shouldShowPlayerAuthChrome()`, `isSpectatorMode()`, `enforceSpectatorTabAccess()`, `canCreateMatch()` â†’ `false` dla kibica.

**Deep linki `?claim=` / `?join=`:** welcome z wyrĂłĹĽnionÄ… kartÄ… â€žGraj jako zawodnikâ€ť + baner zaproszenia (nie pomijajÄ… welcome).

### Bramka logowania (po wyborze zawodnika)

- `shouldShowPlayerAuthChrome()` â€” rola `player`, brak `userSession.loggedIn`
- `shouldShowAuthChrome()` â€” alias do powyĹĽszego
- `needsInviteAuthScreen()` â€” deep link w sesji (baner na welcome/auth)
- Bez Supabase: `renderPlayerLocalAuthScreen()` â€” â€žKontynuuj lokalnieâ€ť + hint o `config.js`

### Rejestracja e-mail

- **Confirm email OFF** w Supabase (Providers â†’ Email) â€” konto aktywne od razu po e-mail + hasĹ‚o + PIN
- `completeEmailRegistration()` â†’ `signUpWithEmail()`; jeĹ›li brak sesji, fallback `signInWithPassword()`
- Walidacja po polsku (`formatAuthError`, `novalidate` na formularzu); kostka losuje hasĹ‚o (jak przy nazwie druĹĽyny)
- PIN 4 cyfry przy rejestracji â†’ `setUserPin()` po pierwszym logowaniu
- Google OAuth: `signInWithGoogle()` â€” nie dziaĹ‚a w webview Messengera/Instagram (`isInAppBrowser()` â†’ ostrzeĹĽenie)

### PrzejÄ™cie konta goĹ›cia (`?claim=PLAYER_ID&t=TOKEN`)

1. `parseClaimFromUrl()` â†’ `sessionStorage` + `inviteAuthMode = 'guest'` + rola `player` (pomija welcome i kibica)
2. Od razu ekran auth (Google + e-mail) â€” bez welcome i kibica; domyĹ›lnie zakĹ‚adka â€žZaĹ‚ĂłĹĽ kontoâ€ť
3. Po rejestracji/logowaniu: `tryApplyGuestClaim(user)` w `finishAuthSession()` (`allowGuestClaim: true`) â€” **nie** przy samym otwarciu linku
   - Ten sam `player.id`, `isGuest=false`, `authUserId=user.id`
   - Mecze/statystyki/druĹĽyny zostajÄ… (ID siÄ™ nie zmienia)
   - **Jednorazowe** â€” po claim token niewaĹĽny
   - Przy linku na nowym urzÄ…dzeniu: bez lokalnego goĹ›cia rejestracja **czeka** na sync ligi (`claimPending`); po `applyLeagueStateUiFromCloud()` â†’ `tryRetryGuestClaimAfterLeagueSync()`
   - Przy aktywnym `?claim=` nie tworzy nowego zawodnika â€” czeka na sync lub Ĺ‚Ä…czy z goĹ›ciem po tokenie z linku
   - Token z linku dziaĹ‚a nawet gdy `pendingClaim` nie zdÄ…ĹĽyĹ‚ zsynchronizowaÄ‡ siÄ™ z chmury
   - Po bĹ‚Ä™dnym utworzeniu duplikatu: `repairFailedGuestClaimMerges()` Ĺ‚Ä…czy goĹ›cia ze statystykami z pustym kontem (np. Milan/Mlian)
   - Przy aktywnym `?claim=` nie Ĺ‚Ä…czy goĹ›cia po samym imieniu â€” tylko po tokenie z URL
   - Zalogowany uĹĽytkownik z profilem otwierajÄ…cy link testowy â€” claim ignorowany (goĹ›Ä‡ zostaje goĹ›ciem)
4. Admin w profilu goĹ›cia: â€žWyĹ›lij link do przejÄ™cia kontaâ€ť / â€žKopiuj linkâ€ť (panel `renderGuestClaimAdminCard`)
5. â†’ automatycznie panel uĹĽytkownika (PIN, avatar, instalacja)

### Zaproszenie nowego gracza (`?join=TOKEN`)

1. `parseJoinFromUrl()` â†’ `signupInvites` rozwiÄ…zywane po syncu
2. Ekran **welcome** z banerem â€žX zapraszaâ€ť â†’ wybĂłr roli â†’ â€žGraj jako zawodnikâ€ť â†’ rejestracja
3. FAB **ZaproĹ› nowego gracza** â€” udostÄ™pnia tekst + link (jak sÄ™dziowanie), bez samej grafiki

### PIN i biometria

- PIN: 4 cyfry, pola `.pin-input` â€” `bindPinInputGuards()` (tylko cyfry)
- Hash: `hashPin(pin, userKey)` w `userSession.pinHash`
- Operacje chronione: usuwanie druĹĽyny/zawodnika, reset statystyk, zmiana Google, usuniÄ™cie konta
- WebAuthn opcjonalnie (`hasBiometricEnrolled`, `verifyDeviceBiometric`)

---

## Zaproszenia i udostÄ™pnianie

### ĹąrĂłdĹ‚a zaproszeĹ„

| Akcja | Funkcja |
|-------|---------|
| FAB â†’ ZaproĹ› nowego gracza | `createSignupInvite()` â†’ share sheet |
| Profil goĹ›cia â†’ WyĹ›lij link do przejÄ™cia konta | `ensureGuestClaimToken()` â†’ `shareTextInvite()` (tekst + link, native share) |
| Profil goĹ›cia â†’ Kopiuj link | schowek: tekst + URL `?claim=` |

### Share sheet (`openInviteShareSheet`, `dispatchInviteShare`)

**GoĹ›Ä‡ / nowy gracz:** tylko tekst + klikalny URL (`navigator.share` lub schowek) â€” **bez grafiki PNG**.

**SÄ™dziowanie / kibicowanie:** tekst + link (bez grafiki).

**Inne (legacy):** kanaĹ‚y z grafikÄ… PNG w schowku â€” tylko jeĹ›li sheet zostanie otwarty dla innego typu payloadu.

**WaĹĽne (ograniczenia platform):**
- **Nie uĹĽywaÄ‡** `navigator.share({ files })` dla zaproszeĹ„ goĹ›cia / do ligi â€” Messengery czÄ™sto wysyĹ‚ajÄ… sam obrazek bez linku
- Baner PNG: `generateInviteShareImage()` â€” tylko dla legacy share sheet

### Deep linki

```
https://.../badminton-stats/?claim=3&t=uuid      â†’ przejÄ™cie goĹ›cia
https://.../badminton-stats/?join=uuid           â†’ zaproszenie do ligi
https://.../badminton-stats/?plan=token          â†’ zaplanowana gra
https://.../badminton-stats/?match=ID            â†’ otwarcie meczu (push/deep link)
https://.../badminton-stats/?referee=ID          â†’ tryb sÄ™dziego (link do meczu)
https://.../badminton-stats/?watch=ID            â†’ oglÄ…danie meczu (kibic)
```

Po parsowaniu query usuwane przez `history.replaceState` (zostaje w `sessionStorage`).

---

## Tryb sÄ™dziego (v203â€“v204)

- Link `?referee=MATCH_ID` â†’ sesja w `sessionStorage` (`badminton-referee-session`)
- SÄ™dzia: konto zalogowane **lub** goĹ›Ä‡ z imieniem (`refereeGuest`, `refereeGuestName`)
- Uprawnienia: serwis, punkty, zakoĹ„czenie seta/meczu â€” jak uczestnik + `canRefereeControlMatch`
- ProĹ›ba o sÄ™dziowanie â†’ powiadomienie `referee_request` / `approved` / `rejected`
- Po zakoĹ„czeniu meczu przez sÄ™dziego-goĹ›cia: przejĹ›cie w tryb kibica na tym meczu
- UI: badge â€žSÄ™dzia: â€¦â€ť, ukryte zaproszenia dla aktywnego sÄ™dziego

---

## Mecze na ĹĽywo â€” logika kluczowa

### Fazy meczu (`getMatchPhase`)

`warmup` â†’ `serve_duel` (1. set) â†’ `live` (set trwa) â†’ `break` (pauza seta) â†’ kolejny set

### Zegary

- GĹ‚Ăłwny zegar meczu startuje przy **1. secie** (`firstSetStartedAt`)
- Przed 1. setem: sub-zegar rozgrzewki (niebieski)
- MiÄ™dzy setami: sub-zegar przerwy (ĹĽĂłĹ‚ty); gĹ‚Ăłwny zegar leci dalej
- Set live: wĹ‚asny zegar; pauza tylko w overlay (`pauseLiveSet` â†’ `paused`)

### Rozegranie seta

1. Serve picker (kto serwuje) â€” `renderServePickerOverlay`, `finalizeServeSide`
2. Overlay seta â€” `renderSetPlayOverlay`, `setPlayOpen = true`
3. Punkty: `adjustLiveScore` â†’ `immediatePush`; auto-koniec przy `isSetComplete()` (21+ z 2 pkt przewagi, 30 max)
4. **ZakoĹ„cz set:** `finishLiveSet` â†’ `syncScoresFromSetForm` â†’ `commitLiveSet`
   - Sync wyniku: **nie nadpisuj** wyniku z +/- zerami z pĂłl formularza (`domA+domB >= modelA+modelB`)
   - Po commicie: `beginLiveSettling(3000)` â€” ochrona przed nadpisaniem ze zdalnej kopii

### ZakoĹ„czony set â€” UI

- Klik w wiersz seta â†’ `setDetailN` â†’ podglÄ…d (`renderSetDetailOverlay`)
- Edytuj / UsuĹ„ (gdy `canEditSetScores`)
- ZakoĹ„czony mecz: edycja setĂłw po â€žEdytuj meczâ€ť (`reopenMatchEdit`)

### Uprawnienia

| Akcja | Kto |
|-------|-----|
| PodglÄ…d meczĂłw / live | wszyscy |
| Nowy mecz | zalogowany z kontem Supabase (`canCreateMatch`) |
| Edycja/usuwanie meczu, setĂłw, live | uczestnik meczu **lub** admin |
| Admin | `APP_ADMIN_EMAILS` w `app.js` |

`canEditMatch(m)`, `canEditSetScores(m)`, `isMatchPlayableLive(m)` â€” sprawdzaÄ‡ przed akcjami.

### Status â€žW GRZEâ€ť

- Chip `ingame-chip` tylko gdy `isMatchPlayableLive(m)` (aktywny mecz + uczestnik moĹĽe wejĹ›Ä‡)
- Klik â†’ `openMatch(id)`

---

## Synchronizacja multi-device

### PrzepĹ‚yw zapisu

```
saveState({ immediatePush? })
  â†’ localStorage
  â†’ debounced push (cloud.js) lub immediatePush przy live
  â†’ flushPush() najpierw mergeLeagueFromCloud(), potem upsert
```

### Merge meczĂłw (`mergeMatchByUpdatedAt`)

KolejnoĹ›Ä‡ reguĹ‚ (skrĂłt):

1. Lokalnie zakoĹ„czony set, zdalnie wciÄ…ĹĽ `liveSet` â†’ **preferuj lokalny** (`isSetFinishedInMatch`)
2. Lokalny aktywny set, zdalnie brak â†’ preferuj lokalny (jeĹ›li `lT >= rT`)
3. Zdalne anulowanie live + nowszy `updatedAt` â†’ preferuj zdalny
4. `openProtected` â€” otwarty widok seta / serve picker / `isLiveSettling()` â†’ chroni lokalny stan (~1 s tolerancja)
5. DomyĹ›lnie: nowszy `updatedAt` wygrywa
6. Oba majÄ… ten sam live set â†’ `mergeActiveLiveSetScores` (nowszy czas lub wyĹĽsza suma punktĂłw)

### Merge czasu (`mergeMatchTimings`)

- **Max** elapsed dla meczu, seta, rozgrzewki, przerwy (nigdy nie cofaj czasu w dĂłĹ‚)
- Status zegara z wyniku merge, nie â€žrunning zawsze wygrywaâ€ť

### Po merge

`scrubGhostLiveSet()` â†’ `repairSetRows()` â†’ `recalcMatchScores()` (wynik meczu = liczba wygranych setĂłw)

### UI bez peĹ‚nego renderu

- `softUpdateMatchDetail(m, remoteHints)` â€” aktualizuje DOM meczu przy realtime
- `reconcileRemoteMatchView(before, after)` â€” hinty: `closeSetPlay`, `mountSetPlay`, `liveSetEnded`
- `pendingRemoteMatchUi` â€” bufor hintĂłw miÄ™dzy merge a paint

---

## Centrum powiadomieĹ„ (v267â€“v269)

### UI
- **Dzwonek** w pasku gĂłrnym (`#notif-center-btn`, `#notif-center-badge`) â€” widoczny dla zalogowanych z kontem (nie kibic)
- **Panel** montowany na `#app` jako `#notif-center-root` (NIE w `#content`!)
- **PĹ‚ywajÄ…cy baner** ~4 s (`#notif-float`) przy nowym powiadomieniu â€” tap otwiera szczegĂłĹ‚y
- Stare zielone banery w treĹ›ci usuniÄ™te (`mountPlanNotificationBanners` = no-op)

### Stan UI
```
notifCenterOpen, notifListSelectMode, notifListSelectedIds
notifFloatShownIds, notifFloatTimer
```

### Handlery zdarzeĹ„
- **`document.addEventListener('click', handleNotifUiClick)`** â€” zamykanie (X, backdrop), otwieranie, usuwanie, zaznaczanie
- **PuĹ‚apka v268:** handlery na `#content` nie widzÄ… panelu â†’ panel nie zamykaĹ‚ siÄ™; naprawione przez delegacjÄ™ na `document`
- **PuĹ‚apka v269:** pasek multi-select (`.notif-list-select-bar`) wymaga `pointer-events: auto` â€” root ma `pointer-events: none`
- Long-press na pozycji â†’ tryb zaznaczania + usuĹ„ (jak mecze/plany)
- `refreshNotifCenterUi()` â€” odĹ›wieĹĽa panel bez peĹ‚nego `render()`; zachowuje `scrollTop` listy

### Otwieranie powiadomienia
`openPlanNotification(id)` â€” oznacza `readAt`, zamyka panel, nawiguje (plan / mecz / join / profil).

---

## Statystyki zawodnikĂłw (v270)

### PodziaĹ‚ singiel / debel
`computePlayerStats(id)` zwraca **trzy kubeĹ‚ki:**
```js
{ singles: Stats, doubles: Stats, combined: Stats }
```
Routing: `isDoublesMatch(m)` â†’ `(teamA.length > 1 || teamB.length > 1)`.

**PrzeĹ‚Ä…cznik** `ĹÄ…cznie | Singiel | Debel` (`statsFormatView`, `h2hFormatView`):
- Statystyki globalne ligi
- Ranking zawodnikĂłw (sortowanie per format!)
- Profil zawodnika
- Konfrontacja H2H (filtruje teĹĽ listÄ™ meczĂłw) â€” **Zawodnicy | DruĹĽyny** (`h2hEntityView`), druĹĽyny tylko debel (`computeTeamH2HStats`)

**Partial refresh (v272):** `set-stats-format` / `set-h2h-format` â†’ `refreshStatsFormatUi()` â€” aktualizuje tylko `#stats-format-content`, `#player-detail-stats` lub `#h2h-comparison` (+ klasy przyciskĂłw toggle), bez peĹ‚nego `render()`. Scroll `#content` zachowany.

**Konfrontacja (v273):** menu â€žKonfrontacjaâ€ť; przeĹ‚Ä…cznik `Zawodnicy | DruĹĽyny`; dyskretny â€žWyczyĹ›Ä‡ wybĂłrâ€ť; `resetH2HView()` przy wyjĹ›ciu (stats-back, zmiana podwidoku, zmiana zakĹ‚adki).

**Bez podziaĹ‚u (celowo):**
- Kafelki zawodnikĂłw na liĹ›cie â€” `computeWins()` Ĺ‚Ä…cznie
- Statystyki druĹĽyn â€” tylko debel (`computeTeamStats`)

### Metryki w kubeĹ‚ku (`createParticipantStatsShell` â†’ `finalizeParticipantStats`)
Mecze/sety/wygrane, skutecznoĹ›Ä‡ %, punkty, tempo, przewagi (margin), serwis (z lotkÄ… / bez), czas gry.

**Funkcje:** `pickParticipantStatsBucket()`, `renderStatsFormatToggle()`, `renderParticipantStatsRows()`, `computeH2HStats()`, `computeGlobalStats()` (teĹĽ S/D/combined).

---

## Serie meczĂłw i rotacja skĹ‚adĂłw (v256â€“v266)

### Seria meczĂłw
- Pole `rotationSessionId` na meczach debla â€” wspĂłlny ID serii
- Lista meczĂłw grupuje serie w zwijane bloki (`matchSeriesExpanded`)
- Serie **nie wpĹ‚ywajÄ… na ranking** â€” to wizualna grupa powiÄ…zanych meczĂłw
- Long-press nagĹ‚Ăłwka serii â†’ usuĹ„ caĹ‚Ä… seriÄ™
- Long-press meczu â†’ multi-select: usuĹ„ / poĹ‚Ä…cz w seriÄ™ (ten sam dzieĹ„)

### Rotacja skĹ‚adĂłw (debel)
- **Po zakoĹ„czeniu meczu:** FAB/historia â€” â€žZmiana skĹ‚adĂłwâ€ť (gdy `canOpenRosterRotation` â€” tylko **aktywny debel**, â‰Ą1 set, widok live)
- KoĹ„czy bieĹĽÄ…cy mecz, otwiera formularz nowego z tymi samymi zawodnikami
- Sync: uczestnicy nowego meczu przechodzÄ… automatycznie (`processRotationLeagueSync`)
- Formularz rotacji **nie** jest usuwany przez `dismissAllMatchOverlays` przy syncu

---

## Zaznaczanie wielokrotne (v264â€“v265)

| Kontekst | WejĹ›cie | Akcje |
|----------|---------|-------|
| Lista meczĂłw | Long-press karty | UsuĹ„, PoĹ‚Ä…cz w seriÄ™ |
| Zaplanowane gry | Long-press karty | UsuĹ„ wiele |
| Centrum powiadomieĹ„ | Long-press pozycji | UsuĹ„ wiele |

WspĂłlny wzorzec: `*ListSelectMode`, `*ListSelectedIds`, pasek na dole (`match-list-select-bar`).

---

## Render i stan UI

### GĹ‚Ăłwne zmienne (pamiÄ™Ä‡)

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

### Punkt wejĹ›cia

`bootstrap()` â†’ `BadmintonCloud.init()` â†’ `render()`

`render()` kolejnoĹ›Ä‡:
1. `needsWelcomeScreen()` â†’ `renderWelcomeChrome` (STOP)
2. `shouldShowPlayerAuthChrome()` â†’ `renderAuthGateChrome` (STOP)
3. `profileOpen` â†’ `renderProfile()`
4. ZakĹ‚adka: stats / matches / players
5. Overlays: `mountNotifCenterPanel()`, `mountPlanOverlays()`, `mountInviteShareSheet()`, â€¦

### Delegacja zdarzeĹ„

| Cel | Zakres | Uwagi |
|-----|--------|-------|
| GĹ‚Ăłwna logika UI | `#content` click (**`async`!**) | mecze, profile, plany, formularze |
| Invite share sheet | `#app` click | modal poza content |
| **Centrum powiadomieĹ„** | **`document` click** | panel w `#app`, nie w `#content` |
| Long-press (notif) | `document` pointerdown/up | anulowanie timera |
| Plan modal host | `document` capture (v249) | klik poza modalem |

**PuĹ‚apka:** `await` poza `async` handler = **martwy JS** (v151/v152).

### Modale

- `showAppConfirm()` â€” Promise, overlay `#app-confirm` (nie `window.confirm` dla waĹĽnych akcji)
- `showToast(message, 'success'|'warn'|'info')`

---

## Pliki â€” mapa odpowiedzialnoĹ›ci

| Plik | Rola |
|------|------|
| `js/app.js` | CaĹ‚a logika UI (~17k linii): stan, mecze live, statystyki, planowanie, powiadomienia, merge |
| `js/cloud.js` | Supabase client, auth, push/pull, realtime, `resendSignupEmail` |
| `js/push.js` | Web Push: permission, subscription, `showLocalPlanPush` |
| `js/config.js` | `window.APP_CONFIG` â€” **nie commituj prawdziwych kluczy** |
| `js/config.example.js` | Szablon configu |
| `css/styles.css` | Wszystkie style (~6k linii) |
| `sw.js` | Service worker, lista `ASSETS`, `CACHE` version |
| `index.html` | Shell PWA, nawigacja, FAB, wersje cache |
| `manifest.json` | Ikony PWA |
| `supabase/schema.sql` | Tabela `app_state` |
| `supabase/league_schema.sql` | Tabela `league_state` + RLS |
| `supabase/delete_account.sql` | RPC usuwania wĹ‚asnego konta |
| `supabase/admin_delete_user.sql` | RPC usuwania konta innego uĹĽytkownika przez admina (v316) |
| `supabase/avatars_storage.sql` | Bucket `avatars` na zdjÄ™cia + polityka zapisu (v319) |
| `AGENTS.md` | SkrĂłt dla agenta (odnoĹ›nik tutaj) |

---

## Changelog (v144â€“v153)

| Wersja | Temat |
|--------|--------|
| v144 | Status â€žW GRZEâ€ť tylko przy realnym aktywnym meczu; klikalny chip |
| v145 | Zaproszenia goĹ›Ä‡â†’konto + nowy gracz; share sheet; landing logowania |
| v146 | Reset nawigacji zakĹ‚adek; baner PIN po logowaniu |
| v147 | Baner zaproszenia PNG; fix profilu przy sync |
| v148 | Instagram + SMS zamiast Facebook w share |
| v149 | Share per-kanaĹ‚ z linkiem; `?claim=` wymusza auth; przejÄ™cie goĹ›cia |
| v150 | Pola PIN: tylko cyfry (`bindPinInputGuards`) |
| v151 | Rejestracja: zielony komunikat + resend; fix koĹ„czenia seta |
| v152 | **Hotfix:** `content` click handler â†’ `async` (v151 miaĹ‚ `await` w sync â†’ caĹ‚y JS siÄ™ nie Ĺ‚adowaĹ‚) |
| v204 | **Tryb sÄ™dziego v2:** jeden sÄ™dzia (konto/goĹ›Ä‡), auto-przypisanie z linku dla zalogowanych, upgrade goĹ›Ä‡â†’konto po logowaniu, badge â€žSÄ™dzia: â€¦â€ť, ukryte zaproszenia dla sÄ™dziego, padding niebieskiej ramki |
| v203 | **Tryb sÄ™dziego (naprawa):** sesja linkowa przetrwa odĹ›wieĹĽenie; sync chmury (`ensureRefereeLeagueSync`); uprawnienia linku tylko gdy brak innego sÄ™dziego; serve picker + anulowanie dla sÄ™dziego; auto-mount UI przy syncu zdalnym |
| v169 | **Info meczu:** â€žSety przedĹ‚uĹĽoneâ€ť (z ?), tempo pkt/min (strony + mecz), oĹ› czasu (rozgrzewka/serwis/gra/przerwy miÄ™dzy setami), najkrĂłtszy set |
| v244 | **Planowanie UX:** ZaproĹ› do gry, edycja/korty do 6, nazwy kortĂłw, mapy, fix przypisywania z ligi |
| v245 | **Planowanie v2:** ikona miejsca, â€žZaplanujâ€ť, mapy w szczegĂłĹ‚ach, realtime pula, archiwum/auto-archiwum, Edytuj/Archiwizuj/UsuĹ„ (admin+twĂłrca), start kortu â†’ widok meczu |
| v246 | **Planowanie zaproszenia:** menu ZaproĹ› w aplikacji / link, `planNotifications`, przypisywanie tylko z puli, debel 2v1 z potwierdzeniem, ikony UI |
| v247 | **Planowanie UI fix:** sloty z ciÄ…gĹ‚Ä… obwĂłdkÄ… (nieaktywne bez puli), modal zaproszeĹ„ wyĹ›rodkowany ze scrollem |
| v248 | **Fix modal zaproszeĹ„** (klik na #app), `planMeta` w meczu z planowania, mapy w widoku meczu |
| v249 | **Fix modal zaproszeĹ„ v2:** `document` capture + `body` host, auto-zamykanie przy zmianie zakĹ‚adki, Escape |
| v250 | **Push planowania:** Web Push (zaproszenie + doĹ‚Ä…czenie), `js/push.js`, `pushSubscriptions`, tekst â€žzaprasza do gryâ€ť |
| v253 | **Nawigacja/UX planĂłw:** domyĹ›lnie zakĹ‚adka Mecze, â€žZaplanowaneâ€ť zamiast â€žPlanowanieâ€ť, szybsze wejĹ›cie z `?plan=` bezpoĹ›rednio do zaplanowanej gry dla zalogowanego zawodnika |
| v254 | **Push peĹ‚ny:** przypomnienia 24h/2h, zmiana/odwoĹ‚anie/start planu, leave/assign, set/mecz live, sÄ™dziowanie, zaproszenia do ligi in-app, seria 5 wygranych; `queueLeagueNotification`, cron `plan-reminders`, deep-link `?match=` |
| v256 | **Rotacja skĹ‚adĂłw po deblu:** przycisk â€žZmiana skĹ‚adĂłwâ€ť po zakoĹ„czeniu meczu, formularz nowego meczu z tymi samymi zawodnikami |
| v257 | **Fix rotacji:** klik nie dziaĹ‚aĹ‚ (przechwytywany przez `[data-match-id]` â†’ `openMatch`); przycisk zielony (`btn--primary`) |
| v258 | **Rotacja v2:** pusty formularz, auto-dopasowanie istniejÄ…cej druĹĽyny po skĹ‚adzie, unikalne nazwy druĹĽyn, ikona zdjÄ™cia zamiast avatarĂłw graczy, sÄ™dzia w skĹ‚adzie â†’ widok zawodnika bez auto-sÄ™dziowania |
| v259 | **Fix sync:** usuniÄ™ty `adminRepairLeagueOnce` (kasowaĹ‚ ligÄ™ na nowym urzÄ…dzeniu admina); blokada pustego pusha nad peĹ‚nÄ… chmurÄ… |
| v260 | **Fix rotacji:** formularz â€žZmiana skĹ‚adĂłwâ€ť nie znika przy syncu chmury (`dismissAllMatchOverlays` nie usuwa warstwy rotacji) |
| v261 | **Seria meczĂłw:** start przy â€žZmiana skĹ‚adĂłwâ€ť (`rotationSessionId` na korzeniu); rozwijana grupa w liĹ›cie meczĂłw (bez wpĹ‚ywu na ranking) |
| v262 | **Seria fix:** zwijanie przez CSS (gĂłra/dĂłĹ‚); jednorazowa migracja â€” wczorajsze mecze â†’ jedna seria |
| v263 | **Rotacja w trakcie meczu:** â€žZmiana skĹ‚adĂłwâ€ť obok â€žZakoĹ„cz meczâ€ť (debel, gdy `canEndMatch`); klik koĹ„czy mecz i otwiera formularz; sync â€” uczestnicy nowego meczu przechodzÄ… automatycznie |
| v264 | **Serie + zaznaczanie:** neutralny styl ramek serii; long-press serii â†’ usuĹ„ caĹ‚Ä… seriÄ™; long-press meczu â†’ tryb zaznaczania (usuĹ„ / poĹ‚Ä…cz w seriÄ™ â€” ten sam dzieĹ„) |
| v265 | **Zaznaczanie planĂłw:** long-press na zaplanowanej grze â†’ tryb zaznaczania (usuĹ„ wiele naraz); dziaĹ‚a na aktywnych i zarchiwizowanych |
| v266 | **Fix rotacji:** â€žZmiana skĹ‚adĂłwâ€ť tylko w trakcie aktywnego debla (â‰Ą1 set); znika po zakoĹ„czeniu / powrocie do historii |
| v267 | **Centrum powiadomieĹ„:** dzwonek z licznikiem w pasku; push takĹĽe przy otwartej apce; bez powiadomieĹ„ o setach |
| v268 | **Centrum powiadomieĹ„ UX:** fix zamykania (X + klik poza); long-press â†’ zaznaczanie wielu + usuĹ„; pĹ‚ywajÄ…cy baner ~4 s przy nowym powiadomieniu |
| v269 | **Fix powiadomieĹ„:** pasek usuĹ„ klikalny (`pointer-events`); zachowanie scrolla listy przy zaznaczaniu |
| v270 | **Statystyki S/D:** przeĹ‚Ä…cznik ĹÄ…cznie/Singiel/Debel w globalnych, rankingu, profilu i H2H; kafelki zawodnikĂłw bez zmian (Ĺ‚Ä…cznie) |
| v297 | **Preferencje powiadomieĹ„:** profil â€” WĹ‚Ä…cz/WyĹ‚Ä…cz + â€žZarzÄ…dzaj powiadomieniamiâ€ť (4 kategorie); filtr push, centrum i banera |
| v298 | **Fix UX powiadomieĹ„:** panel bez flashu, WĹ‚Ä…cz â†’ od razu checkboxy, sÄ™dziowanie zawsze ON, zielony â€žZarzÄ…dzajâ€ť |
| v299 | **Fix sync multi-konto:** meta sync per user_id, pusta lokalna liga â†’ zawsze pull z chmury, odĹ›wieĹĽanie przy focus/online |
| v300 | **Fix sync czÄ™Ĺ›ciowej ligi:** chmura wygrywa gdy ma wiÄ™cej meczĂłw/zawodnikĂłw; avatar z app_state; strzaĹ‚ka na ZarzÄ…dzaj |
| v301 | **Fix sync tombstones:** merge z chmury nie filtruje remote lokalnymi tombstones; peĹ‚ny pull gdy brak meczĂłw |
| v302 | **Krytyczny fix push:** blokada regresji (uboĹĽszy stan nie nadpisuje chmury); auto-restore z localStorage |
| v303 | **Reset hasĹ‚a e-mail:** link â€žNie pamiÄ™tam hasĹ‚aâ€ť, walidacja e-maila zawodnika, ekran nowego hasĹ‚a z linku; wyĹ›rodkowany guzik â€žZarzÄ…dzaj powiadomieniamiâ€ť |
| v304 | **Merge druĹĽyn po skĹ‚adzie:** `mergeDuplicateTeamsByRoster` + relink `teamId` w meczach po `playerIds` (fix 9 lipca: Krzysztof+Kamila â†’ druĹĽyna 6) |
| v305 | **Uprawnienia druĹĽyn:** edycja nazwy/zdjÄ™cia â€” czĹ‚onkowie skĹ‚adu + admin; usuwanie druĹĽyny â€” tylko admin; edycja w meczu per strona A/B. Admin: tylko `krzysi3k.jurczak@gmail.com` |
| v306 | **Historia meczĂłw w profilach:** rozwijana sekcja pod statystykami (zawodnik, druĹĽyna, H2H) z filtrami jak w ksiÄ™dze meczĂłw; uczestnik profilu zablokowany jako â€žwymaganyâ€ť |
| v307 | **Powiadomienia:** dyskretny link â€žZaznacz wszystkieâ€ť na pasku zaznaczania (gdy nie wszystkie zaznaczone) |
| v308 | **Statystyki meczu/seta:** wspĂłlny ukĹ‚ad panelu â€” strzaĹ‚ka powrotu nad kartÄ…; nagĹ‚Ăłwek ze stronami bez ciemnego tĹ‚a; scroll tylko w treĹ›ci (fix nachodzenia danych) |
| v309 | **Fix scroll** paneli statystyk meczu/seta (flex height); **sticky** paski Mecze/Zaplanowane i Zawodnicy/DruĹĽyny przy scrollu |
| v310 | **StrzaĹ‚ka powrotu** w panelu statystyk meczu/seta â€” wewnÄ…trz karty (absolute), bez zajmowania miejsca na nazwy |
| v311 | **Fix claim goĹ›cia:** brak duplikatu przy rejestracji z linku; auto-merge goĹ›Ä‡+konto; natychmiastowy push tokenu claim |
| v312 | **Claim goĹ›cia v2:** naprawa gdy stary link w sesji blokowaĹ‚ dopasowanie po nazwie; auto-merge po sync z chmury + push; admin: rÄ™czne podpiÄ™cie UUID z Supabase Authentication |
| v313 | **Sync claim do chmury:** push po przejÄ™ciu goĹ›cia nie blokowany jako â€žregresjaâ€ť; merge graczy preferuje konto nad goĹ›ciem; force push po claim / logowaniu |
| v314 | **Zaznaczanie meczĂłw:** fix `healOrphanUiState` kasujÄ…cego tryb wyboru; `user-select: none` w apce (inputy bez zmian); long press bez zaznaczania tekstu |
| v315 | **UI zaznaczania:** znacznik na peĹ‚nej karcie meczu przy dacie (nie na wysokoĹ›ci avatarĂłw); wiÄ™kszy lewy padding |
| v320 | **Systemowe â€žwsteczâ€ť (Android):** wczeĹ›niej zamykaĹ‚o PWA (apka nie uĹĽywa historii). Teraz `syncNavGuards()` trzyma w `history` po jednym wpisie `{bmBack:n}` na otwarte okno i podekran (`getBackDepth`), `popstate` klika widoczny przycisk z `BACK_OVERLAY_ACTIONS`, a potem `BACK_SCREEN_ACTIONS`. StrzaĹ‚ka w apce zdejmuje nadmiarowe wpisy (`history.go(-n)` + `navPopSuppress`). Na ekranie gĹ‚Ăłwnym â€žwsteczâ€ť zamyka apkÄ™ jak dawniej |
| v319 | **ZdjÄ™cia w Supabase Storage:** bucket `avatars` (`supabase/avatars_storage.sql`, publiczny odczyt, zapis tylko `authenticated`, 1 MB, jpeg/png/webp). Nowe zdjÄ™cia: `prepareAvatarFromFile` â†’ `BadmintonCloud.uploadAvatarDataUrl` (nazwa = SHA-256, `cacheControl` 1 rok, sprawdzenie HEAD) â†’ w danych tylko URL; bez sesji/sieci fallback na data URL. `migrateInlineAvatarsToStorage()` (po starcie i po syncu ligi) przenosi istniejÄ…ce data URL z zawodnikĂłw, druĹĽyn i `teamMeta` zakoĹ„czonych meczĂłw. `sw.js`: cache-first dla avatarĂłw w osobnej pamiÄ™ci `badminton-avatars-v1` (przetrwa aktualizacje). Przed migracjÄ… zdjÄ™cia = ~557 z 618 kB ligi (5 unikalnych, 22 kopie w meczach) |
| v318 | **OszczÄ™dzanie transferu Supabase (egress) bez spowolnienia syncu:** `pullFromLeague()` najpierw pyta tylko o `updated_at`, peĹ‚ny payload (~620 kB) tylko gdy siÄ™ zmieniĹ‚ (`leagueRowCache`, zasilany teĹĽ z Realtime i wĹ‚asnego pusha). Cichy push co 4 s (`pushLeagueQuiet`) pomija wysyĹ‚kÄ™, gdy zmieniĹ‚y siÄ™ tylko zegary (`elapsedSec`, `lastTickAt`, `serveSec`, `serveTickAt` â€” odcisk `leagueFingerprint`). Akcje uĹĽytkownika (`flushPush`, `immediatePush`) bez zmian â€” wysyĹ‚ane od razu. Symulacja: 44 â†’ 2 peĹ‚ne pobrania, 14 â†’ 3 zapisy. **Zegary bez dryfu:** tykniÄ™cia przesuwajÄ… `lastTickAt += delta*1000`, a `mergeMatchTimings` liczy w ms (`splitClockMs`) zamiast zaokrÄ…glaÄ‡ i ustawiaÄ‡ â€žterazâ€ť â€” wczeĹ›niej ~21 s straty na 10 min przy nierĂłwnym tykaniu |
| v317 | **Fix usuwania (sync):** `isLeagueRegression` liczy chmurÄ™ bez encji z lokalnym tombstone (`withoutLocallyDeleted`) â€” wczeĹ›niej kaĹĽde usuniÄ™cie zawodnika/meczu/druĹĽyny blokowaĹ‚o push i usuniÄ™ty wracaĹ‚ po odĹ›wieĹĽeniu. `removePlayerFromData` daje tombstone takĹĽe meczom i druĹĽynom, ktĂłre znikajÄ… razem z zawodnikiem |
| v316 | **KolejnoĹ›Ä‡ meczĂłw:** lista i historia w profilach sortowane `compareMatchesNewestFirst` (data â†“, `createdAt` â†“) â€” wczeĹ›niej kolejnoĹ›Ä‡ tablicy po merge z chmury (mecz z innego urzÄ…dzenia lÄ…dowaĹ‚ na koĹ„cu). **Usuwanie konta przez admina:** RPC `admin_delete_user` (`supabase/admin_delete_user.sql`) kasuje `auth.users` + `app_state`; wczeĹ›niej zostawaĹ‚o konto logowania i zawodnik wracaĹ‚ przy kolejnym logowaniu |

---

## PuĹ‚apki dla agenta (czytaj!)

1. **`await` tylko w `async` funkcjach** â€” bĹ‚Ä…d skĹ‚adni = martwa aplikacja (zero klikniÄ™Ä‡). Handler: `content?.addEventListener('click', async e => {`
2. **Cache:** podbij **trzy miejsca:** `sw.js` `CACHE`, `index.html` `APP_CACHE_VER`, oraz `?v=` na `app.js`, `cloud.js`, `push.js` i `styles.css` w `index.html`
3. **Nie uĹĽywaj** `navigator.share({ files })` jako domyĹ›lnego share dla Messengera/WhatsApp
4. **Welcome przed auth** â€” `?claim=` / `?join=` / `?plan=` pokazujÄ… welcome z wyrĂłĹĽnionym â€žGraj jako zawodnikâ€ť
5. **`commitLiveSet`** + merge: po zakoĹ„czeniu seta chroni `beginLiveSettling` i reguĹ‚a `isSetFinishedInMatch`
6. **`syncScoresFromSetForm`:** pola input mogÄ… byÄ‡ nieaktualne vs model z przyciskĂłw +
7. **Supabase Confirm email:** mail idzie z Supabase, nie z apki â€” sprawdĹş SMTP/spam; w dev moĹĽna wyĹ‚Ä…czyÄ‡ Confirm
8. **`js/config.js`** w `.gitignore` â€” na Pages musi byÄ‡ w deployu u uĹĽytkownika
9. **Commit/push** tylko na wyraĹşnÄ… proĹ›bÄ™ uĹĽytkownika
10. **`_live_app.js`, `fonts/roboto-mono*`** â€” lokalne Ĺ›mieci, nie commitowaÄ‡
11. **Przyciski z `data-match-id` + `data-action`** â€” ogĂłlny handler listy meczĂłw ignoruje elementy z `data-action`; inaczej klik trafia w `openMatch()` zamiast w dedykowany handler
12. **Sync miÄ™dzy urzÄ…dzeniami** wymaga **tego samego konta Google/e-mail** + chmury Supabase; kaĹĽda przeglÄ…darka ma wĹ‚asny `localStorage`. Pusty stan na nowym PC = zaloguj siÄ™ i dotknij badge sync w profilu. **Nigdy** nie pushuj pustej/uboĹĽszej ligi nad peĹ‚nÄ… (v302: `isLeagueRegression` w `pushToLeague`; v259: pusta liga)
13. **Centrum powiadomieĹ„** montuje siÄ™ na `#app`, handlery na `document` â€” nie przenoĹ› logiki z powrotem na `#content`
14. **Pasek zaznaczania powiadomieĹ„** â€” `pointer-events: auto` (rodzic `.notif-center-root` ma `none`)
15. **`mergePlanNotifications`** Ĺ‚Ä…czy lokalne i zdalne â€” usuniÄ™cie wymaga filtrowania + push; brak tombstone dla powiadomieĹ„
16. **Statystyki:** `computePlayerStats` zwraca `{ singles, doubles, combined }` â€” nie traktuj wyniku jako pĹ‚askiego obiektu
17. **Rotacja skĹ‚adĂłw** â€” przycisk tylko w **aktywnym** deblu z â‰Ą1 setem; znika po zakoĹ„czeniu meczu
18. **KolejnoĹ›Ä‡ `matches[]` nie jest gwarantowana** â€” merge z chmury dopisuje nowe mecze na koĹ„cu. Do wyĹ›wietlania zawsze sortuj (`compareMatchesNewestFirst`), nie polegaj na `unshift`
19. **UsuniÄ™cie zawodnika z kontem** â€” sam tombstone nie wystarczy; konto w `auth.users` odtworzy zawodnika (`ensurePlayerForAuthUser`) przy logowaniu. Admin woĹ‚a `admin_delete_user`
20. **Limit egress Supabase (Free: 5 GB/mies.)** â€” liga to jeden JSON ~620 kB; kaĹĽdy upsert jest rozsyĹ‚any przez Realtime do wszystkich urzÄ…dzeĹ„. Nie dodawaj peĹ‚nych pobraĹ„ ani pushy w pÄ™tlach; korzystaj z `pullFromLeague()` (cache + `updated_at`). Nowe pola tykajÄ…ce co sekundÄ™ dopisz do `VOLATILE_LEAGUE_KEYS` w `cloud.js`
22. **Nowe okno / podekran ze strzaĹ‚kÄ… lub â€žZamknijâ€ť** â€” dopisz jego `data-action` do `BACK_OVERLAY_ACTIONS` (okna) lub `BACK_SCREEN_ACTIONS` (ekrany), inaczej systemowe â€žwsteczâ€ť go pominie
21. **ZdjÄ™cia nigdy jako data URL w danych ligi** â€” zawsze przez `prepareAvatarFromFile` (Storage). Pliki w `avatars` sÄ… niezmienne (nazwa = hash); nie nadpisuj ich pod tÄ… samÄ… nazwÄ…

---

## Backlog / znane ograniczenia

- [ ] Wiele lig / `league_members` â€” teraz jedna liga `default`
- [x] Powiadomienia push + centrum in-app â€” `planNotifications[]`, `queueLeagueNotification`, baner, multi-delete
- [x] Statystyki singiel/debel z przeĹ‚Ä…cznikiem (v270)
- [ ] Normalizacja SQL zamiast JSON blob w `league_state`
- [ ] Share: Messengers nie zawsze wspierajÄ… obrazek+link programowo (schowek + deep link to workaround)
- [ ] Reset hasĹ‚a e-mail â€” brak dedykowanego UI w apce
- [ ] Testy automatyczne â€” brak

### Ustalenia MVP ligi

1. Jedna wspĂłlna liga (`league_id = default`)
2. Realtime + tombstones dla usuniÄ™Ä‡
3. Nowy mecz: kaĹĽdy zalogowany z kontem
4. Edycja: uczestnik + admin; podglÄ…d live: wszyscy

---

## Checklist po wiÄ™kszych zmianach

- [ ] `CACHE` w `sw.js`
- [ ] `APP_CACHE_VER` w `index.html`
- [ ] `?v=` na `js/app.js`, `js/cloud.js`, **`js/push.js`**, **`css/styles.css`** w `index.html`
- [ ] `STATE_VERSION` + migracja w `applyLeagueState()` / `loadState()` jeĹ›li zmiana modelu
- [ ] Zaktualizuj **ten plik** (`docs/HANDOFF.md`) â€” wersja, changelog, nowe puĹ‚apki
- [ ] Zaktualizuj `AGENTS.md` jeĹ›li zmieniĹ‚y siÄ™ konwencje
- [ ] Przetestuj na telefonie: live set, sync, claim URL, rejestracja

---

## Git (Windows, autor bez globalnego config)

```powershell
& "C:\Program Files\Git\bin\git.exe" add .
& "C:\Program Files\Git\bin\git.exe" -c user.name="krzysi3kjurczak-beep" -c user.email="krzysi3kjurczak-beep@users.noreply.github.com" commit -m "..."
& "C:\Program Files\Git\bin\git.exe" push
```

---

## SĹ‚ownik funkcji (najczÄ™Ĺ›ciej uĹĽywane)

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

## Mapa zakĹ‚adek UI

```
Bottom nav
â”śâ”€â”€ Statystyki (stats)
â”‚   â”śâ”€â”€ Statystyki globalne   [statsSubView=global]   + przeĹ‚Ä…cznik S/D
â”‚   â”śâ”€â”€ Ranking zawodnikĂłw    [statsSubView=players]  + przeĹ‚Ä…cznik S/D
â”‚   â””â”€â”€ Konfrontacja (H2H)    [statsSubView=h2h]      + przeĹ‚Ä…cznik S/D
â”śâ”€â”€ Mecze (matches)
â”‚   â”śâ”€â”€ Lista / filtry / serie / multi-select
â”‚   â”śâ”€â”€ SzczegĂłĹ‚ meczu (openMatchId)
â”‚   â”śâ”€â”€ Zaplanowane (matchesRosterTab=planned)
â”‚   â””â”€â”€ Overlay: set play, serve picker, info meczu
â””â”€â”€ Zawodnicy (players) â€” ukryte dla kibica
    â”śâ”€â”€ Kafelki zawodnikĂłw (wygrane Ĺ‚Ä…cznie)
    â”śâ”€â”€ Kafelki druĹĽyn
    â””â”€â”€ Profil zawodnika / druĹĽyny + przeĹ‚Ä…cznik S/D

Top bar: logo | dzwonek powiadomieĹ„ | avatar â†’ profil
FAB (planowanie): tylko zalogowany zawodnik, zakĹ‚adka mecze + planned
```

---

*Ostatnia aktualizacja dokumentacji: grudzieĹ„ 2026, cache v319, `STATE_VERSION` 27.*
