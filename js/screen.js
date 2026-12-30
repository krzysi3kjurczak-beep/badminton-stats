/*
 * v455: ekran meczu na drugim urządzeniu (tablet na statywie).
 * Telefon pokazuje link i kod QR; urządzenie z tym linkiem ma tylko ten mecz: samo przechodzi do seta, po secie do podsumowania,
 * a po meczu do następnego meczu tej samej ekipy. Można na nim liczyć punkty, zacząć i zakończyć set oraz zakończyć mecz.
 * Bez logowania zapisuje przez istniejącą funkcję referee_save_match z kodem z linku (tak jak sędzia bez konta), więc nic nowego w bazie.
 * Kto ma link, może zmieniać wynik tego meczu.
 */
(() => {
  const KEY = 'badminton-screen';
  const OUT_KEY = 'badminton-screen-out'; // na telefonie: ostatnio udostępniony ekran (gdy tamten mecz usunięto)
  const FOLLOW_MS = 12 * 60 * 60 * 1000;
  let session = null, touchedAt = 0, liveN = null, lastMatchId = null, ownAt = 0, heardState = null, starting = false, nextOk = null, nextAfter = false, rematchOk = false, wantPick = null;
  try { session = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (_) {}

  const active = () => !!session;
  const fan = () => !!session?.fan; // v495: TV kibica: ten sam układ, ale tylko do oglądania
  let browsing = false; // kibic zajrzał do innych setów albo statystyk

  /* v489: urządzenie pamięta, że było ekranem: stały kod do „Połącz z ostatnim ekranem” i godzina od ostatniego użycia,
     w której po ponownym otwarciu strony od razu pokazuje się ekran startowy. Zalogowany zawsze widzi zwykłą aplikację. */
  const DEV_KEY = 'badminton-screen-dev', LAST_KEY = 'badminton-screen-last', DEV_MS = 60 * 60 * 1000;
  const cleanStart = location.search.length < 2; // link do meczu, zaproszenie itp. ma pierwszeństwo
  const readDev = () => { try { return JSON.parse(localStorage.getItem(DEV_KEY) || 'null'); } catch (_) { return null; } };
  function touchDev() {
    const old = readDev(), id = /^[A-Za-z0-9]{24}$/.test(old?.id) ? old.id : window.BadmintonTv.newCode();
    if (old?.id === id && Date.now() - old.at < 20000) return id;
    try { localStorage.setItem(DEV_KEY, JSON.stringify({ id, at: Date.now(), tv: !!(old?.tv || window.BadmintonTv.isTv()) })); } catch (_) {}
    return id;
  }
  const recentDev = () => { const x = readDev(); return cleanStart && x && Date.now() - x.at < DEV_MS && !userSession.loggedIn ? x : null; };
  /** Telefon: ostatni ekran, na którym pokazywał mecz. */
  const lastScreen = () => { try { const x = JSON.parse(localStorage.getItem(LAST_KEY) || 'null'); return x && /^[A-Za-z0-9]{24}$/.test(x.dev) && Date.now() - x.at < FOLLOW_MS ? x : null; } catch (_) { return null; } };

  /* v484: „ekran połączony”: dźwięk gra na ekranie, więc od razu wiadomo, że go słychać. Tylko po prawdziwym połączeniu,
     nie po odświeżeniu ani przerwie w internecie. Gdy przeglądarka blokuje dźwięk, gra telefon, a ekran odzywa się po dotknięciu. */
  let greet = false, seenAt = 0;
  function sayHello() {
    if (!greet || !session || !link?.on) return;
    if (hasActiveLiveSet(matches.find(x => Number(x.id) === Number(session.matchId)))) { greet = false; return; }
    if (window.BadmintonSounds?.ready()) { greet = false; sfx('screenOn'); }
  }
  function boot() {
    const q = new URLSearchParams(location.search), id = parseInt(q.get('ekran') || '', 10);
    if (id) {
      session = { matchId: id, token: q.get('k') || '' };
      try { sessionStorage.setItem(KEY, JSON.stringify(session)); } catch (_) {}
      history.replaceState({}, document.title, location.pathname);
      greet = true;
    }
    if (!session) return;
    document.documentElement.classList.add('screen');
    if (fan()) { document.documentElement.classList.add('screen--fan'); return; }
    try { sessionStorage.setItem(PENDING_WATCH_KEY, String(session.matchId)); } catch (_) {}
  }

  /** Mecz z linku, a gdy się skończył: nowszy trwający mecz z tym samym kodem. */
  function target() {
    if (!session) return null;
    const own = matches.find(x => Number(x.id) === Number(session.matchId)) || null;
    if (fan()) {
      const next = own && own.status !== 'active' ? window.BadmintonFan?.nextInSeries(own) : null;
      if (!next) return own;
      session = { ...session, matchId: next.id };
      try { sessionStorage.setItem(KEY, JSON.stringify(session)); } catch (_) {}
      return next;
    }
    if (own?.status === 'active' || !session.token) return own;
    const next = matches.filter(x => x.refereeToken === session.token && x.status === 'active' && !isMatchArchive(x))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
    if (!next) return own;
    session = { ...session, matchId: next.id };
    try { sessionStorage.setItem(KEY, JSON.stringify(session)); } catch (_) {}
    if (!userSession.loggedIn) setWatchSession({ matchId: next.id, name: null, joinedAt: Date.now() });
    return next;
  }

  /** Czy to urządzenie może zmieniać wynik tego meczu (zgodny kod, mecz trwa, nie ma sędziego z kontem). */
  function canControl(m) {
    if (starting) return true;
    return !!session && !!m && !!session.token && m.refereeToken === session.token && m.status === 'active'
      && !m.refereePlayerId && Number(m.id) === Number(session.matchId);
  }

  function touched(m) { if (canControl(m) || (session && Number(m?.id) === Number(session.matchId))) touchedAt = ownAt = m.updatedAt || 0; }

  /** Wysyłamy tylko to, co zmieniono na tym ekranie, a nie każdy nowy stan z chmury. */
  function pushPayload() {
    if (starting) return null;
    if (!session?.token || !touchedAt) return null;
    const m = matches.find(x => Number(x.id) === Number(session.matchId));
    if (!m || m.refereePlayerId || m.refereeToken !== session.token || (m.updatedAt || 0) !== touchedAt) return null;
    return { match: JSON.parse(JSON.stringify(m)), token: session.token, notifications: planNotifications.filter(n => Number(n.matchId) === Number(m.id)).slice(-40) };
  }
  function pushed(ref) { if (ref?.match?.updatedAt === touchedAt || !ref) touchedAt = 0; }

  /** Goście dopisani na ekranie: do „Gramy!” żyją tylko tutaj, a synchronizacja nie może ich zgubić. */
  const kept = new Map();
  function newGuests() {
    const present = new Set(normalizePresentIds(rosterRotationDraft?.presentIds));
    return needsServer() ? [...kept.values()].filter(p => present.has(p.id)) : [];
  }
  function keepGuests() {
    if (starting || !needsServer()) return;
    const draft = rosterRotationDraft;
    (draft?.provisionalGuestIds || []).forEach(id => { const p = getPlayer(id); if (p && !kept.has(id)) kept.set(id, { ...p }); });
    kept.forEach((p, id) => { if (!getPlayer(id)) players.push({ ...p }); });
  }
  function dropGuests() {
    if (!kept.size) return;
    const played = new Set(matches.flatMap(m => getMatchPlayerIds(m)));
    players = players.filter(p => !(kept.has(p.id) && p.isGuest && !played.has(p.id)));
    kept.clear();
  }

  /** Okno zmiany składów otwarte na ekranie, a mecz w tym czasie skończono, usunięto albo zaczęto następny. */
  function followRotation() {
    keepGuests();
    const src = matches.find(x => x.id === rosterRotationSourceMatchId);
    if (!src || (src.status !== 'active' && !canGoOn(src)) || src.rosterRotationNextMatchId || hasActiveLiveSet(src)) {
      closeRosterRotationForm();
      showToast('Gra zmieniła się na innym urządzeniu', 'info');
    }
  }

  /** v488: set, który właśnie ruszył, powiększa się od środka zamiast wskakiwać. */
  let enterTimer = 0, entered = '';
  function enterSet() {
    const root = document.documentElement;
    root.classList.add('screen--enter');
    clearTimeout(enterTimer);
    enterTimer = setTimeout(() => root.classList.remove('screen--enter'), 900);
  }
  /** Przy wielu setach lista przewija się w bok; ostatni set jest zawsze widoczny. */
  let listed = '';
  function showLastSet(m) {
    const list = document.querySelector('.match-page__aside .set-list'), n = list?.querySelectorAll('.set-row').length || 0;
    const key = `${m.id}/${n}`;
    if (!list || !n || key === listed) return;
    listed = key;
    list.scrollLeft = list.scrollWidth;
  }

  const line = d => `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const CLOSE = line('<path d="M6 6l12 12M18 6L6 18"/>');
  const LIST = line('<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>');
  const STATS = line('<path d="M4 20V10M10 20V4M16 20v-6M22 20V8"/>');
  /** Po meczu wynik zostaje na ekranie, a następny mecz tej ekipy wskoczy sam. v480: „Zamknij mecz” albo 10 minut bez nowego meczu wraca do łączenia z innym. */
  const END_MS = 10 * 60000;
  let endId = null, endAt = 0;
  function paintEnd(m) {
    const box = document.getElementById('screen-end'), aside = document.querySelector('.match-page__aside');
    // v480: zwycięzca przy swojej stronie, nie w osobnym polu na dole
    const root = document.documentElement, ended = !!m && m.status !== 'active' && !!session;
    root.classList.toggle('screen--end', ended);
    if (!ended) endId = null;
    else if (endId !== m.id) { endId = m.id; endAt = Date.now(); }
    else if (Date.now() - endAt > END_MS) { endId = null; exit(); return; }
    const who = ended ? document.querySelector('.match-page .match-hero__row--win') : null;
    if (who && who.dataset.win !== winnerLabelText(m)) who.dataset.win = winnerLabelText(m);
    const st = ended && !who ? document.querySelector('.match-page .match-hero__status') : null;
    const even = m && isNoWinnerMatch(m) ? 'Bez zwycięzcy: była zmiana zawodnika' : 'Remis';
    if (st && document.querySelector('.match-detail__winner') && st.dataset.draw !== even) st.dataset.draw = even;
    if (!m || m.status === 'active' || !aside) { box?.remove(); return; }
    const plan = getNextPlan(m), go = canGoOn(m), again = !go && canRematch(m), state = `${go}/${again}/${plan?.at || 0}`;
    if (box && aside.contains(box) && box.dataset.go === state) return;
    box?.remove();
    aside.insertAdjacentHTML('beforeend', `<div class="screen-end${plan ? ' screen-end--plan' : ''}" id="screen-end" data-go="${state}">
        <button class="btn screen-end__info" data-action="toggle-match-info" type="button">${STATS}<span>${plan ? 'Szczegóły' : 'Szczegóły meczu'}</span></button>
        ${go ? `<button class="btn btn--rotation${plan ? ' btn--plan' : ''}" data-action="open-roster-rotation" data-match-id="${m.id}" type="button">${plan ? `${NEXT_PLAN_ICON}<span class="plan-two"><small>Następny mecz</small><b>${nextPlanTeams(m)}</b></span>` : 'Zmień składy'}</button>`
          : again ? `<button class="btn btn--primary" data-action="screen-rematch" type="button"><span>Rewanż</span></button>`
          : `<button class="btn btn--primary" data-action="screen-close" type="button">${CLOSE}<span>Zamknij mecz</span></button>`}</div>`);
  }

  function sync() {
    if (!session || authBootstrapPending) return;
    if (starting || rosterRotationOpen) { if (rosterRotationOpen && !starting) followRotation(); return; }
    dropGuests();
    if (!fan()) void checkNext();
    const m = target();
    paintGone(m);
    paintEnd(m);
    if (!m) return;
    if (isServePickerTransitioning() || document.querySelector('#score-pick, #app-confirm, .pick-dialog, .sub-dialog')) return;
    if (Number(openMatchId) !== Number(m.id) || currentTab !== 'matches' || profileOpen || rolePickerOpen) {
      profileOpen = false; rolePickerOpen = false; notifCenterOpen = false;
      openMatch(m.id);
      render();
    }
    if (lastMatchId !== m.id) { lastMatchId = m.id; liveN = null; }
    const live = hasActiveLiveSet(m);
    playRemote(m, live);
    if (wantPick === Number(m.id)) {
      wantPick = null;
      if (isServeDuelActive(m) && !canShowServePicker(m)) { servePickerMatchId = m.id; render(); }
    }
    // set mógł otworzyć też sam mecz (zmiana z telefonu), więc liczy się pierwszy moment, w którym trwa
    const now = live ? `${m.id}/${m.liveSet.n}` : '';
    if (now && now !== entered) { enterSet(); browsing = false; }
    entered = now;
    if (live) {
      liveN = m.liveSet.n;
      if (!browsing && !canShowServePicker(m) && (!setPlayOpen || setDetailN != null || editSetN != null)) {
        setPlayOpen = true; setDetailN = null; editSetN = null; matchInfoOpen = false;
        render();
      }
    } else if (m.status !== 'active') {
      liveN = null;
      if (setPlayOpen) { setPlayOpen = false; setDetailN = null; render(); }
    } else if (liveN != null) {
      const done = (m.sets || []).some(s => s.n === liveN && s.status !== 'live');
      if (done && setDetailN == null) { openFinishedSetDetail(liveN, m); render(); }
      liveN = null;
    }
    paintBar(live);
    showLastSet(m);
  }

  /**
   * Mecz usunięto (albo link prowadzi donikąd): ekran niczego już nie pokazuje ani nie zapisuje.
   * Czeka na kolejny mecz tej ekipy, a po 10 minutach sam się zamyka.
   */
  /* ---------- następna gra w serii debla prosto z ekranu ---------- */
  const loggedIn = () => userSession.loggedIn && hasAuthAccount();
  const needsServer = () => !!session && !loggedIn();
  /** v509: po meczu debla „Zmień składy” prosto z ekranu wyniku. Bez konta dopiero, gdy baza na to pozwala (screen_next_match z 29.12). */
  const canGoOn = m => !!session && !fan() && !!m && m.status === 'finished' && !isMatchArchive(m) && Number(m.id) === Number(session.matchId) && !!session.token
    && m.refereeToken === session.token && isDoublesMatch(m) && !m.rosterRotationNextMatchId && Date.now() - (m.finishedAt || m.updatedAt || 0) < FOLLOW_MS && (loggedIn() || nextAfter);
  /** v519: po singlu te same osoby jeszcze raz. Baza musi to umieć („_3”). */
  const canRematch = m => !!session && !fan() && !starting && !!m && m.status === 'finished' && !isMatchArchive(m) && Number(m.id) === Number(session.matchId) && !!session.token
    && m.refereeToken === session.token && m.teamA?.length === 1 && m.teamB?.length === 1 && !m.refereePlayerId && !m.rosterRotationNextMatchId && Date.now() - (m.finishedAt || m.updatedAt || 0) < FOLLOW_MS && rematchOk;
  async function startRematch() {
    const m = matches.find(x => Number(x.id) === Number(session?.matchId));
    if (!canRematch(m) || !await showTapConfirm({ title: 'Zacząć rewanż?', confirmLabel: 'Rewanż' }) || !canRematch(m)) return;
    starting = true;
    const now = Date.now();
    const next = {
      id: nextMatchId(), date: todayIso(), teamA: [...m.teamA], teamB: [...m.teamB], teamMeta: m.teamMeta || null, scoreA: 0, scoreB: 0, sets: [], status: 'active', result: null, winnerId: null, isArchive: false,
      createdAt: now, updatedAt: now, rematchOf: m.id, ...(m.presentIds ? { presentIds: [...m.presentIds] } : {}), ...(getMatchPlaceId(m) ? { placeId: getMatchPlaceId(m) } : {}), ...(m.courtSwap ? { courtSwap: m.courtSwap } : {}),
      matchClock: { elapsedSec: 0, status: 'idle', lastTickAt: null, startedAt: null }, warmupStartedAt: now, matchTiming: { restSec: 0, breakPeriods: [], phase: 'warmup', phaseStartedAt: now }, setPoints: DEFAULT_SET_POINTS,
      serveDuel: null, refereeToken: session.token, screenOn: true,
    };
    delete next.serveDuel;
    try {
      const res = await BadmintonCloud.screenNextMatch({ p_source: { id: m.id }, p_match: next, p_teams: {}, p_token: session.token, p_guests: [] });
      const id = Number(res?.match_id);
      session = { ...session, matchId: id };
      try { sessionStorage.setItem(KEY, JSON.stringify(session)); } catch (_) {}
      if (!loggedIn()) setWatchSession({ matchId: id, name: null, joinedAt: Date.now() });
      starting = false;
      for (let i = 0; i < 8 && !(await BadmintonCloud.catchUp?.({ again: true })); i++) await new Promise(r => setTimeout(r, 300));
    } catch (_) {
      showToast('Nie udało się zacząć rewanżu. Spróbuj jeszcze raz albo zrób to na telefonie.', 'error');
    }
    starting = false;
    sync();
  }
  document.addEventListener('click', e => { if (session && e.target.closest?.('[data-action="screen-rematch"]')) void startRematch(); });
  const canStartNext = () => !!session && (loggedIn() || nextOk === true);
  /** Czy baza ma już funkcję dla ekranu (bez niej guzik „Zmień składy” się nie pokazuje). */
  async function checkNext() {
    if (!session || nextOk !== null) return;
    nextOk = false;
    try { await BadmintonCloud.screenNextMatch({ p_source: null, p_match: null, p_teams: null, p_token: '', p_guests: [] }); nextOk = true; } catch (err) {
      if (/bad_request/.test(err?.message || '')) { nextOk = true; nextAfter = /bad_request_2/.test(err.message); rematchOk = /bad_request_2_3/.test(err.message); }
      else if (!/PGRST202|42883|404|not find|does not exist/i.test(`${err?.code} ${err?.message}`)) setTimeout(() => { nextOk = null; }, 20000);
    }
    if (nextOk && openMatchId != null) render();
  }
  async function startNext() {
    if (starting) return;
    const sourceId = rosterRotationSourceMatchId;
    const guests = newGuests().map(p => ({ id: p.id, displayName: p.displayName }));
    const keep = JSON.stringify({ matches, teams });
    const back = () => { const k = JSON.parse(keep); matches = k.matches; teams = k.teams; };
    starting = true;
    createMatchFromRotationDraft();
    const source = matches.find(x => x.id === sourceId), next = matches.find(x => Number(x.rotationFromMatchId) === Number(sourceId) && x.status === 'active');
    if (!source || !next || rosterRotationOpen) { starting = false; return; } // formularz pokazał, czego brakuje
    const old = new Set(JSON.parse(keep).teams.map(t => t.id));
    const fresh = side => { const t = teams.find(x => x.id === next.teamMeta?.[side]?.teamId); return t && !old.has(t.id) ? t : null; };
    next.refereeToken = session.token;
    next.screenOn = true;
    try {
      const res = await BadmintonCloud.screenNextMatch({ p_source: source, p_match: next, p_teams: { A: fresh('A'), B: fresh('B') }, p_token: session.token, p_guests: guests });
      const id = Number(res?.match_id);
      session = { ...session, matchId: id };
      try { sessionStorage.setItem(KEY, JSON.stringify(session)); } catch (_) {}
      setWatchSession({ matchId: id, name: null, joinedAt: Date.now() });
      if (id !== next.id || guests.length) { back(); clearServePickerTransition(); servePickerMatchId = null; openMatchId = null; } // ktoś był szybszy albo inny numer: bierzemy stan z bazy
      if (guests.length) { const ids = new Set(guests.map(g => g.id)); players = players.filter(p => !ids.has(p.id)); }
      kept.clear();
      starting = false;
      // stan z nową grą mógł przyjść już w trakcie „Gramy!”, zanim cofnęliśmy zmiany robocze, więc bierzemy go jeszcze raz
      for (let i = 0; i < 8 && !(await BadmintonCloud.catchUp?.({ again: true })); i++) await new Promise(r => setTimeout(r, 300));
      if (!res.taken) wantPick = id; // wybór serwisu zostaje na ekranie, gdy nowa gra wróci z bazy
    } catch (err) {
      starting = false;
      back();
      servePickerMatchId = null;
      openMatchId = sourceId;
      render();
      showToast('Nie udało się zacząć gry. Spróbuj jeszcze raz albo zrób to na telefonie.', 'error');
    }
  }

  let goneAt = 0;
  let startedAt = Date.now();
  function paintGone(m) {
    const gone = !m && (lastMatchId != null || (matches.length > 0 && Date.now() - startedAt > 8000));
    const box = document.getElementById('screen-gone');
    if (!gone) { goneAt = 0; if (box) { box.remove(); document.documentElement.classList.remove('screen--gone'); } return; }
    if (!goneAt) {
      goneAt = Date.now();
      touchedAt = ownAt = 0; heardState = null; liveN = null;
      stopCourtAlarm();
      dismissAppConfirm(false);
      clearSetTimer();
      setPlayOpen = false; setDetailN = null; editSetN = null; openMatchId = null;
      render();
    }
    if (!box) {
      const el = document.createElement('div');
      el.id = 'screen-gone';
      el.className = 'screen-gone';
      el.setAttribute('role', 'status');
      el.innerHTML = `${CAST}<strong>${lastMatchId != null ? 'Ten mecz został usunięty' : 'Nie ma takiego meczu'}</strong><p>Kolejny mecz tej ekipy pojawi się tu sam.</p><button class="btn btn--primary" data-action="screen-leave" type="button">Zamknij ekran</button>`;
      document.body.appendChild(el);
      document.documentElement.classList.add('screen--gone');
      document.documentElement.classList.remove('screen--set');
    }
    if (Date.now() - goneAt > 10 * 60 * 1000) exit();
  }

  /** Dźwięki tego, co zmieniono na telefonie albo opasce (własne kliknięcia grają od razu, przy guziku). */
  function playRemote(m, live) {
    const now = { id: m.id, status: m.status, n: live ? m.liveSet.n : 0, a: live ? m.liveSet.scoreA || 0 : 0, b: live ? m.liveSet.scoreB || 0 : 0, c: live ? m.liveSet.clearedAt || 0 : 0 };
    const was = heardState;
    heardState = now;
    if (!was || was.id !== now.id || (m.updatedAt || 0) === ownAt) return;
    if (was.status === 'active' && now.status === 'finished' && (!now.notifyDeferred || m.nextLineup)) sfx('whistleDouble'); // zmiana składów to nie koniec gry
    else if (was.n && !now.n) sfx('whistleShort');
    else if (now.n && was.n !== now.n) { sfx('whistle'); sfx('shuttle', { delay: 0.7 }); }
    else if (now.a + now.b > was.a + was.b) {
      sfx('point', { alt: now.b > was.b });
      if (getSetShuttleSides(m, now.a, now.b).length) setTimeout(() => sfx('setPoint'), 250);
    } else if (!(now.a + now.b) && was.a + was.b && (now.c !== was.c || was.a + was.b > 1)) sfx('clearScore');
    else if (now.a + now.b < was.a + was.b) sfx('undo');
  }

  /* ---------- połączenie telefon–tablet (kanał na żywo, bez zapisów w bazie) ---------- */
  let link = null, screens = [], retryAt = 0, tracked = '';
  /* v490: telefon, który ostatnio pokazał mecz na ekranie, „prowadzi” go: tylko jego opaska pyta o kolejny set,
     a ekran rysuje na guziku startu znak guzika tej opaski. { by: gracz, at: kiedy pokazał, key: guzik opaski } */
  let op = null, opSent = 0;
  const outShare = () => { try { return JSON.parse(localStorage.getItem(OUT_KEY) || 'null'); } catch (_) { return null; } };
  const opNow = () => screens.map(x => x.op).find(x => x && Number(x.by) > 0) || null;
  const mineOut = () => { const o = outShare(); return !!o && !!link && o.token === link.token; };
  const asksHere = () => session || !connected() || (opNow() ? Number(opNow().by) === Number(userSession.playerId) : mineOut());
  function tellOp() {
    if (session || !link?.on || !connected() || !userSession.playerId || !mineOut() || Date.now() - opSent < 2500) return;
    const me = { by: Number(userSession.playerId), at: outShare().at, key: window.BadmintonPilot?.startKey() || '' }, now = opNow();
    if (now && (now.by !== me.by ? now.at >= me.at : now.at === me.at && now.key === me.key)) return;
    opSent = Date.now();
    void link.ch.send({ type: 'broadcast', event: 'op', payload: me });
  }
  function takeOp(x) {
    const next = { by: Number(x?.by), at: Number(x?.at), key: ['prev', 'pause', 'next'].includes(x?.key) ? x.key : '' };
    if (!(next.by > 0) || !(next.at > 0) || next.at > Date.now() + 864e5 || (op && op.by !== next.by && op.at > next.at)) return;
    const paint = op?.key !== next.key;
    op = next;
    announce();
    if (paint && !document.querySelector('.set-live, .serve-picker-layer, .roster-rotation-layer')) render();
  }
  /** Znak guzika opaski na „Rozpocznij set” (tylko na dodatkowym ekranie). */
  const bandTag = () => session && op?.key ? `<i class="band-key" aria-hidden="true">${window.BadmintonPilot.keyIcon(op.key)}</i>` : '';

  /** Telefon: trwający mecz pokazany na ekranie. */
  function sharedMatch() {
    // po meczu debla kort jeszcze trwa: budzik dalej ma dzwonić tylko na ekranie
    // v521: także 5 minut po meczu (następny zaraz ruszy) i u kogoś z ławki z połączoną opaską, żeby ekran jej nie zgubił
    const band = !!window.BadmintonPilot?.state(), me = Number(userSession.playerId);
    const recent = x => x.status === 'finished' && !!x.finishedAt && Date.now() - x.finishedAt < NEXT_PLAN_MS;
    const mine = x => canEditMatch(x) || band && (x.presentIds || []).map(Number).includes(me);
    const ok = x => x?.screenOn && x.refereeToken && (x.status === 'active' || getLiveCourtEnd(x) > 0 || recent(x)) && !isMatchArchive(x) && mine(x) && Date.now() - (x.createdAt || 0) < FOLLOW_MS;
    const open = matches.find(x => x.id === openMatchId);
    if (ok(open) && open.status === 'active') return open;
    const live = matches.find(x => x.status === 'active' && ok(x));
    if (live) return live;
    // v522: gram już coś innego, czego na tym ekranie nie ma: stary mecz nie trzyma łącza (inaczej nowy udawał połączony)
    if (matches.some(x => x.status === 'active' && x.date === todayIso() && !isMatchArchive(x) && isMatchParticipant(x))) return matches.find(x => ok(x) && !recent(x)) || null;
    return (ok(open) ? open : matches.find(ok)) || null;
  }

  function closeLink() {
    if (link) BadmintonCloud.closeLiveChannel(link.ch);
    link = null; tracked = ''; bandSaid = '';
    setScreens([]);
  }
  function setScreens(list) {
    const before = screens.length, fresh = Date.now() - seenAt > 5 * 60000;
    screens = list;
    if (before || list.length) seenAt = Date.now();
    if (!before && list.length && fresh && !session) setTimeout(() => { if (screens.length && !screens.some(x => x.sound)) sfx('screenOn'); }, 1500);
    if (!!before !== !!list.length) paintCast();
    // v472: tablet zeskanował kod, więc okno z kodem jest już niepotrzebne
    if (list.length > before && document.querySelector('#app-confirm .screen-share:not(.screen-share--on)')) {
      dismissAppConfirm(false);
      showToast('Ekran połączony', 'success');
    }
    const dev = list.map(x => x.dev).find(x => /^[A-Za-z0-9]{24}$/.test(x)); // v489: do „Połącz z ostatnim ekranem”
    if (dev) { try { localStorage.setItem(LAST_KEY, JSON.stringify({ dev, at: Date.now() })); } catch (_) {} }
  }

  /** v476: głośność zmieniona z telefonu: pasek na chwilę na ekranie i krótki dźwięk na próbę. */
  let volTimer = 0, volSaid = 0;
  function showVolume() {
    const v = Math.round((window.BadmintonSounds?.getSettings().vol ?? 1) * 100);
    let el = document.getElementById('screen-volume');
    if (!el) {
      el = document.createElement('div');
      el.id = 'screen-volume';
      el.className = 'screen-volume';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    const waves = v === 0 ? '<path d="M16 9.5l5 5M21 9.5l-5 5"/>' : `<path d="M15.5 9a4.2 4.2 0 0 1 0 6"/>${v > 50 ? '<path d="M18.3 6.2a8.2 8.2 0 0 1 0 11.6"/>' : ''}`;
    el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4z" fill="currentColor"/>${waves}</svg><span class="screen-volume__bar"><i style="width:${v}%"></i></span><b>${v}%</b>`;
    clearTimeout(volTimer);
    volTimer = setTimeout(() => el.remove(), 1800);
  }

  function keepLink() {
    // v482: po połączeniu ekran od razu próbuje przejąć dźwięki, bez czekania na dotknięcie
    if (session && !window.BadmintonSounds?.ready()) window.BadmintonSounds?.wake?.();
    if (typeof BadmintonCloud === 'undefined' || !BadmintonCloud.openLiveChannel || authBootstrapPending) return;
    const token = session ? session.token : userSession.loggedIn ? sharedMatch()?.refereeToken : null;
    if (link && (link.token !== token || !navigator.onLine)) closeLink();
    if (!token || !navigator.onLine || Date.now() < retryAt) return;
    if (!link) {
      const ch = BadmintonCloud.openLiveChannel(`ekran-${token}`, { broadcast: { self: false } });
      if (!ch) return;
      const mine = link = { token, ch, on: false };
      if (session) ch.on('presence', { event: 'sync' }, () => { if (link === mine) takeBands(Object.values(ch.presenceState()).flat().filter(x => x.role === 'band')); });
      if (!session) ch.on('presence', { event: 'sync' }, () => { if (link === mine) setScreens(Object.values(ch.presenceState()).flat().filter(x => x.role === 'screen')); });
      else {
        ch.on('broadcast', { event: 'vol' }, x => { window.BadmintonSounds?.setVolume(x.payload?.v); showVolume(); sfx('pop', { force: true }); clearTimeout(volSaid); volSaid = setTimeout(announce, 900); }); // v487: jedno zgłoszenie po całym przesunięciu, bo wiele naraz zrywało łącze
        ch.on('broadcast', { event: 'stop' }, () => exit());
        ch.on('broadcast', { event: 'op' }, x => { if (link === mine) takeOp(x.payload); });
      }
      ch.subscribe(status => {
        if (link !== mine) return;
        if (status === 'SUBSCRIBED') { mine.on = true; tracked = ''; announce(); }
        else if (status !== 'SUBSCRIBED') { retryAt = Date.now() + 5000; closeLink(); }
      });
    }
    announce();
    tellOp();
    sayHello();
  }
  /** Po meczu ekran świeci jeszcze 20 minut (kolejny mecz ekipy), potem tablet może zgasnąć i nie rozładuje się przez noc. */
  function awake() {
    if (!session) return false;
    const m = matches.find(x => Number(x.id) === Number(session.matchId));
    return !m || m.status === 'active' || Date.now() - (m.finishedAt || m.updatedAt || 0) < 20 * 60 * 1000;
  }
  /* ---------- v516: czyje opaski działają ----------
     Telefon z połączoną opaską zgłasza się na tym samym kanale co ekran (obecność, bez zapisów w bazie). */
  let bandSaid = '', bandSaidAt = 0;
  function tellBand() {
    if (session || !link?.on || !userSession.playerId) return;
    const st = window.BadmintonPilot?.state() || '';
    if (!st && !bandSaid) return; // bez opaski telefon nic nie wysyła
    const key = `${link.token}/${st}`, at = window.BadmintonPilot.pressAt();
    if (key === bandSaid && (at <= bandSaidAt || Date.now() - bandSaidAt < 10000)) return; // naciśnięcia najwyżej co 10 s
    bandSaid = st ? key : ''; bandSaidAt = Date.now();
    void link.ch.track({ role: 'band', by: Number(userSession.playerId), st, at });
  }
  const bands = new Map(); // gracz → { st, at, since }
  function takeBands(list) {
    const here = new Map();
    for (const x of list) {
      const by = Number(x.by), st = ['ok', 'wait', 'lost'].includes(x.st) ? x.st : '';
      if (!Number.isSafeInteger(by) || by <= 0 || !getPlayer(by)) continue;
      const was = here.get(by);
      if (!was || (Number(x.at) || 0) >= was.at) here.set(by, { st, at: Math.min(Date.now(), Number(x.at) || 0) });
    }
    for (const [by, x] of here) {
      if (!x.st) { bands.delete(by); continue; } // rozłączona w telefonie
      const was = bands.get(by);
      bands.set(by, { ...x, since: was?.st === x.st ? was.since : Date.now() });
    }
    for (const [by, x] of bands) if (!here.has(by) && x.st !== 'gone') bands.set(by, { ...x, st: 'gone', since: Date.now() }); // telefon zniknął: opaska zostaje na liście bez sygnału
    paintBands();
  }
  const bandList = () => {
    const m = matches.find(x => Number(x.id) === Number(session?.matchId)), ids = m ? new Set([...getMatchPlayerIds(m), ...(m.presentIds || [])].map(Number)) : null;
    const over = !!m && m.status !== 'active'; // po meczu telefon może już zniknąć i to nie jest usterka
    return [...bands].filter(([by, x]) => (!ids || ids.has(by)) && !(over && x.st === 'gone')).filter(([, x]) => x.st !== 'gone' || Date.now() - x.since < 30 * 60000)
      .map(([by, x]) => ({ by, ...x })).sort((a, b) => getPlayerName(a.by).localeCompare(getPlayerName(b.by), 'pl'));
  };
  const ago = t => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 15 ? 'przed chwilą' : s < 60 ? `${Math.floor(s / 10) * 10} s temu` : `${Math.floor(s / 60)} min temu`; };
  const sits = x => { const m = matches.find(y => Number(y.id) === Number(session?.matchId)); return !!m && m.status === 'active' && !getMatchPlayerIds(m).map(Number).includes(x.by) && Number(m.refereePlayerId) !== x.by; };
  const bandText = x => x.st === 'ok' && sits(x) ? ['Odpoczywa', 'Połączona, policzy po wejściu na kort'] : x.st === 'ok' ? ['Działa', x.at ? `Ostatni sygnał ${ago(x.at)}` : 'Połączona']
    : x.st === 'wait' ? ['Czeka', 'Naciśnij dowolny guzik na opasce']
      : ['Brak sygnału', x.st === 'gone' ? 'Telefon stracił połączenie' : 'Inna aplikacja przejęła guziki opaski'];
  const bandButton = () => {
    const list = !session || fan() ? [] : bandList();
    return list.length ? `<button class="clock-ctl screen-tools__bands${list.some(x => x.st !== 'ok') ? ' screen-tools__bands--warn' : ''}" data-action="screen-bands" type="button" aria-label="Opaski: ${list.length}">${window.BadmintonPilot.icon}</button>` : '';
  };
  /** Ikonka i otwarta lista bez rysowania ekranu od nowa. */
  function paintBands() {
    if (!session) return;
    const html = bandButton();
    document.querySelectorAll('.screen-tools').forEach(box => {
      const el = box.querySelector('.screen-tools__bands');
      if (box.dataset.bands === html && !!el === !!html) return;
      box.dataset.bands = html;
      el?.remove();
      if (html) box.querySelector('.screen-tools__cast')?.insertAdjacentHTML('beforebegin', html);
    });
    const open = document.getElementById('band-list');
    if (!open) return;
    const list = bandList();
    if (!list.length) { open.remove(); return; }
    const rows = list.map(x => { const [a, b] = bandText(x); return `<li class="band-list__row band-list__row--${x.st === 'ok' ? 'ok' : x.st === 'wait' ? 'wait' : 'lost'}">${renderAvatarHtml(getPlayerName(x.by), getPlayerAvatarUrl(x.by), 'avatar-sm')}<span class="band-list__who"><strong>${escAttr(getPlayerName(x.by))}</strong><small>${b}</small></span><b class="band-list__st">${a}</b></li>`; }).join('');
    const ul = open.querySelector('ul');
    if (ul.dataset.html !== rows) { ul.dataset.html = rows; ul.innerHTML = rows; }
  }
  function toggleBands() {
    const open = document.getElementById('band-list');
    if (open) { open.remove(); return; }
    const el = document.createElement('div');
    el.id = 'band-list';
    el.className = 'band-list';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Połączone opaski');
    el.innerHTML = `<div class="band-list__head"><strong>Połączone opaski</strong><button type="button" class="band-list__x" data-action="screen-bands" aria-label="Zamknij">${CLOSE}</button></div><ul></ul>`;
    document.body.appendChild(el);
    paintBands();
  }
  document.addEventListener('pointerdown', e => { if (!e.target.closest?.('#band-list, [data-action="screen-bands"]')) document.getElementById('band-list')?.remove(); }, true);
  setInterval(() => { if (typeof matches !== 'undefined' && session) paintBands(); }, 1000);

  /** Tablet mówi, że jest i czy gra dźwięki (przeglądarka pozwala na nie dopiero po dotknięciu ekranu). */
  function announce() {
    if (!session) { tellBand(); return; }
    if (!link?.on) return;
    const s = window.BadmintonSounds?.getSettings() || {}, me = { role: 'screen', d: kind, dev: touchDev(), sound: !!(window.BadmintonSounds?.ready() && s.on && s.match), vol: s.vol ?? 1, ...(op ? { op } : {}) };
    const key = JSON.stringify(me);
    if (key === tracked) return;
    tracked = key;
    void link.ch.track(me);
  }
  /** v486: czym naprawdę jest ten ekran. Kod dla telewizora można otworzyć też na telefonie, tablecie czy laptopie. */
  const kind = (() => {
    const ua = navigator.userAgent, touch = navigator.maxTouchPoints > 0;
    if (/\bTV\b|GoogleTV|SmartTV|SMART-TV|BRAVIA|Web0S|AFT[A-Z]|CrKey|HbbTV|Tizen(?!.*Mobile)/i.test(ua)) return 'tv';
    if (touch && (/Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1))) return Math.min(screen.width, screen.height) < 600 ? 'phone' : 'tablet';
    if (/Windows|Macintosh|CrOS/i.test(ua) || (/X11|Linux/i.test(ua) && !/Android/i.test(ua))) return 'laptop';
    return 'tv';
  })();
  const KINDS = { tv: 'telewizorze', phone: 'drugim telefonie', tablet: 'tablecie', laptop: 'komputerze' };
  const placeName = d => Object.hasOwn(KINDS, d) ? KINDS[d] : 'ekranie';
  const connected = () => screens.length > 0;
  /** v515: „Mecz jest na ekranie” dopiero, gdy ekran naprawdę się zgłosi; ta sama chwila co zielona ikonka. */
  function whenOn(before = 0, dev = '', ms = 12000) {
    const from = Date.now();
    retryAt = 0;
    return new Promise(done => {
      const look = () => {
        keepLink();
        const ok = screens.length > before || (before > 0 && screens.some(x => x.dev === dev) && Date.now() - from > 1500);
        if (!ok && Date.now() - from < ms) return;
        clearInterval(t);
        paintCast();
        done(ok);
      };
      const t = setInterval(look, 120);
      look();
    });
  }
  const mutesPhone = () => !session && screens.some(x => x.sound);
  function paintCast() {
    const open = matches.find(x => x.id === openMatchId);
    document.querySelectorAll('.icon-btn--cast').forEach(b => {
      b.hidden = !canShare(open); // mecz skończony na innym urządzeniu
      b.classList.toggle('icon-btn--cast-on', connected());
      const name = connected() ? 'Mecz jest na ekranie' : 'Pokaż mecz na ekranie';
      if (b.getAttribute('aria-label') !== name) b.setAttribute('aria-label', name);
    });
  }

  /** v472: rozłączenie: w meczu i w secie w tym samym miejscu (w secie obok jest jeszcze pauza). */
  const canFull = () => !!document.documentElement.requestFullscreen && document.fullscreenEnabled !== false;
  const goFull = () => document.documentElement.requestFullscreen({ navigationUI: 'hide' })?.catch?.(() => {});
  /** v487: po wyjściu z przeglądarki i powrocie bywa, że pełny ekran jest tylko „na papierze”: paski systemu wróciły. */
  const reallyFull = () => !!document.fullscreenElement && (kind === 'laptop' || kind === 'tv' || innerHeight * (window.visualViewport?.scale || 1) >= (innerHeight > innerWidth ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height)) - 12);
  async function fullAgain() {
    if (document.fullscreenElement) { try { await document.exitFullscreen(); } catch (_) {} }
    goFull();
  }
  /** Pełny ekran zawsze: przeglądarka pozwala na niego dopiero po dotknięciu, więc włącza go pierwsze dotknięcie gdziekolwiek. */
  window.addEventListener('pointerup', e => {
    if (!session && !window.BadmintonScan?.pending() && !document.getElementById('screen-tv') || reallyFull() || !canFull() || e.target.closest?.('[data-action="screen-off"], .tap-confirm')) return;
    void fullAgain();
  }, true);
  const setTools = () => !session ? '' : `<div class="screen-tools">
      ${fan() ? `<button class="clock-ctl screen-tools__stats" data-action="screen-browse" type="button" aria-label="Inne sety i statystyki">${STATS}</button>` : ''}
      ${bandButton()}<button class="clock-ctl screen-tools__cast" data-action="screen-off" type="button" aria-label="${fan() ? 'Lista meczów' : 'Rozłącz ten ekran'}">${fan() ? LIST : CAST}</button></div>`;
  /** v505: strzałki zmiany stron: jeden element na środku ekranu, więc w secie, w przerwie i po secie są w tym samym miejscu. */
  function paintSwap() {
    const m = matches.find(x => x.id === openMatchId);
    const show = !!session && !fan() && !!m && isMatchActive(m) && canScoreMatch(m) && !!document.querySelector('.set-live, .match-hero__teams') && !document.querySelector('.set-detail-glass');
    let el = document.getElementById('screen-swap');
    if (!show) { el?.remove(); return; }
    if (el) return;
    el = document.createElement('button');
    el.id = 'screen-swap';
    el.type = 'button';
    el.className = 'court-swap court-swap--screen';
    el.dataset.action = 'court-swap';
    el.setAttribute('aria-label', 'Zamień strony');
    el.innerHTML = COURT_SWAP_ICON;
    document.getElementById('app').appendChild(el);
  }
  function paintBar(live) {
    let bar = document.getElementById('screen-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'screen-bar';
      bar.className = 'screen-bar';
      bar.innerHTML = setTools();
      document.getElementById('app').appendChild(bar);
      const tip = document.createElement('p');
      tip.className = 'screen-tap';
      tip.textContent = kind === 'tv' || kind === 'laptop' ? 'Kliknij gdziekolwiek, żeby włączyć pełny ekran i dźwięk' : canFull() ? 'Dotknij gdziekolwiek, żeby włączyć pełny ekran i dźwięk' : 'Dotknij gdziekolwiek, żeby włączyć dźwięk';
      document.getElementById('app').appendChild(tip);
    }
    document.documentElement.classList.toggle('screen--set', live);
    paintSwap();
    const clock = document.getElementById('match-clock-display');
    clock?.classList.toggle('match-board__clock-time--h', clock.textContent.trim().length > 5);
    document.documentElement.classList.toggle('screen--mute', !window.BadmintonSounds?.ready());
  }

  // Na tym ekranie działają tylko guziki meczu i seta; reszta aplikacji jest niedostępna.
  const ALLOWED = ['play-set', 'resume-set-play', 'end-match', 'pick-server', 'draw-server', 'cancel-serve-picker-backdrop',
    'cancel-serve-picker', 'score-a-plus', 'score-b-plus', 'score-minus', 'live-undo-point', 'live-clear-score', 'cancel-live-set', 'pause-set-timer', 'resume-set-timer', 'court-swap', 'screen-off', 'screen-close', 'toggle-match-info', 'close-match-info', 'screen-leave', 'court-edit', 'court-stop', 'open-roster-rotation', 'screen-edit-set', 'screen-bands', 'screen-rematch'];
  // kibic: oglądanie setów i statystyk; reszta (punkty, koniec, składy) i tak się u niego nie pokazuje
  const ALLOWED_FAN = ['open-set', 'resume-set-play', 'close-set-play', 'toggle-match-info', 'close-match-info', 'screen-off', 'screen-close', 'screen-leave', 'screen-browse'];
  const ALLOWED_BOX = '.roster-rotation-layer, #app-confirm, #app-alert, .tap-confirm, .serve-change, .sub-dialog, #band-list, #score-pick, .score-pick, #court-alarm, .pick-dialog, #time-pick-root, .serve-picker-layer, .set-play__field, #test-mode-intro, #screen-off, #screen-tv, #fan-bar, #fan-tv, #fan-who, #fan-send';
  function allowed(t) {
    if (!t?.closest) return true;
    if (t.closest(ALLOWED_BOX)) return true;
    const el = t.closest('[data-action], button, a, input, [role="button"]');
    if (!el) return true;
    const act = el.dataset.action;
    if (fan()) return ALLOWED_FAN.includes(act);
    return ALLOWED.includes(act) || (act === 'close-set-play' && !document.querySelector('.set-live'));
  }
  for (const type of ['click', 'pointerdown', 'touchstart', 'contextmenu']) {
    window.addEventListener(type, e => {
      if (!session || allowed(e.target)) return;
      e.stopImmediatePropagation();
      if (type === 'click' || type === 'contextmenu') e.preventDefault();
    }, { capture: true, passive: false });
  }

  function closeViews() {
    document.getElementById('screen-gone')?.remove();
    document.documentElement.classList.remove('screen--set', 'screen--gone');
    paintEnd(null);
    dismissAppConfirm(false);
    stopCourtAlarm();
    clearSetTimer();
    touchedAt = ownAt = goneAt = 0; liveN = lastMatchId = heardState = wantPick = null;
    setPlayOpen = matchInfoOpen = false; setDetailN = editSetN = null; openMatchId = null;
    startedAt = Date.now();
  }
  /** Bez przeładowania strony, bo ono wyłącza pełny ekran. Tablet dalej jest tylko widzem, więc niczego nie zapisuje. */
  function exit() {
    if (!session) return;
    const wasFan = fan();
    closeLink();
    session = null; op = null; browsing = false;
    closeViews();
    try { sessionStorage.removeItem(KEY); sessionStorage.removeItem(PENDING_WATCH_KEY); sessionStorage.removeItem(WATCH_SESSION_KEY); } catch (_) {}
    if (wasFan) window.BadmintonFan.paintTv(); // lista meczów
    else { touchDev(); window.BadmintonScan?.show(); } // zostaje też po odświeżeniu
    document.documentElement.classList.remove('screen', 'screen--fan');
    render(); // pod spodem nie zostaje stary set
  }
  /** v495: telewizor w domu: mecz wybrany z listy, bez kodu, więc bez prawa do zmian. */
  function connectFan(id) {
    closeViews();
    session = { matchId: id, token: '', fan: true }; op = null; browsing = false;
    try { sessionStorage.setItem(KEY, JSON.stringify(session)); } catch (_) {}
    document.documentElement.classList.add('screen', 'screen--fan');
    document.getElementById('screen-bar')?.remove();
    sync();
  }
  /** Nowy mecz z kodu zeskanowanego w tej samej karcie. */
  function connect(id, token) {
    closeLink();
    closeViews();
    session = { matchId: id, token }; op = null; bands.clear();
    greet = true;
    try { sessionStorage.setItem(KEY, JSON.stringify(session)); } catch (_) {}
    if (!userSession.loggedIn) { setSessionRole('spectator'); setWatchSession({ matchId: id, name: null, joinedAt: Date.now() }); }
    document.documentElement.classList.add('screen');
    void BadmintonCloud.catchUp?.({ again: true }); // mecz mógł powstać przed chwilą
    retryAt = 0;
    keepLink(); // v515: od razu mówi telefonowi, że jest
    sync();
  }

  /* ---------- telefon: pokaż na tablecie ---------- */

  const CAST = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5"/><path d="M3 12.5a7.5 7.5 0 0 1 7.5 7.5M3 16.5a3.5 3.5 0 0 1 3.5 3.5"/><path d="M3 20h.010"/></svg>';

  const canShare = m => !session && !!m && userSession.loggedIn && hasAuthAccount() && isMatchActive(m) && !isMatchArchive(m) && !isMatchEditMode(m) && canEditMatch(m);
  const castButton = (m, cls = '') => canShare(m) ? `<button class="icon-btn icon-btn--cast${cls && ` ${cls}`}${connected() ? ' icon-btn--cast-on' : ''}${isAdminOnlyMatchEdit(m) ? ' admin-only' : ''}" data-action="screen-share" type="button" aria-label="${connected() ? 'Mecz jest na ekranie' : 'Pokaż mecz na ekranie'}">${CAST}</button>` : '';

  function screenUrl(m) {
    if (!m.screenOn) {
      m.screenOn = true;
      if (!m.refereeToken) m.refereeToken = newRefereeToken();
      touchMatchUpdated(m);
      saveState({ immediatePush: true });
    }
    try { localStorage.setItem(OUT_KEY, JSON.stringify({ token: m.refereeToken, at: Date.now(), by: m.createdByPlayerId, ids: getMatchPlayerIds(m) })); } catch (_) {}
    return `${getAppShareUrl()}?ekran=${m.id}&k=${ensureRefereeToken(m)}`;
  }

  /** Następny mecz tej samej ekipy dostaje ten sam kod, więc tablet sam na niego przejdzie. */
  function carry(match) {
    if (!match || match.status !== 'active' || match.refereeToken) return;
    const ids = getMatchPlayerIds(match), now = Date.now();
    const prev = matches.filter(x => x.id !== match.id && x.screenOn && x.refereeToken && now - (x.createdAt || 0) < FOLLOW_MS
      && (Number(x.createdByPlayerId) === Number(match.createdByPlayerId) || getMatchPlayerIds(x).filter(id => ids.includes(id)).length >= 2))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
    let token = prev?.refereeToken;
    if (!token) {
      try {
        const o = JSON.parse(localStorage.getItem(OUT_KEY) || 'null');
        if (o && now - o.at < FOLLOW_MS && (Number(o.by) === Number(match.createdByPlayerId) || o.ids.filter(id => ids.includes(id)).length >= 2)) token = o.token;
      } catch (_) {}
    }
    if (!token || matches.some(x => x.id !== match.id && x.status === 'active' && !isMatchArchive(x) && x.refereeToken === token && x.id !== prev?.id)) return;
    match.refereeToken = token;
    match.screenOn = true;
  }

  function loadQr() {
    if (window.qrcode) return Promise.resolve(window.qrcode);
    return new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = 'js/vendor/qrcode.js';
      s.onload = () => ok(window.qrcode);
      s.onerror = no;
      document.head.appendChild(s);
    });
  }

  async function qrSvg(url) {
    const q = (await loadQr())(0, 'M');
    q.addData(url); q.make();
    return q.createSvgTag({ cellSize: 4, margin: 12, scalable: true });
  }
  /** Numer meczu i kod do wysłania na telewizor (js/tv.js). */
  const screenKey = m => { screenUrl(m); return { id: m.id, k: m.refereeToken }; };

  /** Tablet już pokazuje mecz: głośność i rozłączenie. */
  async function openConnected(m) {
    const vol = Math.round((screens[0]?.vol ?? 1) * 100), silent = !mutesPhone(), d = screens.length === 1 ? screens[0].d : '';
    const answer = showAppConfirm({ title: `Mecz jest na ${placeName(d)}`, message: ' ', confirmLabel: 'Gotowe', cancelLabel: 'Rozłącz ekran' });
    const box = document.querySelector('#app-confirm .app-confirm__message');
    if (box) box.outerHTML = `<div class="screen-share screen-share--on">
        <p>${silent ? `${d === 'tv' ? 'Kliknij pilotem telewizora' : d === 'laptop' ? 'Kliknij na komputerze' : 'Dotknij tamtego ekranu'}, żeby włączyć dźwięk. Na razie dźwięki meczu grają w tym telefonie.` : 'Dźwięki meczu grają teraz tylko na ekranie.'}</p>
        <label class="screen-vol"><span>Głośność ekranu</span><input type="range" id="screen-vol" min="0" max="100" step="5" value="${vol}"></label>
        <button class="screen-share__copy" id="screen-again" type="button">Pokaż kod jeszcze raz</button>
      </div>`;
    let again = false, off = false;
    // v486: na oknie, a nie na guziku: przy prawdziwym dotknięciu aplikacja zamykała okno, zanim guzik zdążył się odezwać, i ekran się nie rozłączał
    const onOff = e => { if (e.target.closest?.('#app-confirm .app-confirm__actions [data-action="app-confirm-cancel"]')) off = true; };
    window.addEventListener('click', onOff, true);
    // także w trakcie przesuwania, ale najwyżej kilka razy na sekundę; ostatnia wartość dochodzi zawsze
    let sent = null, sendAt = 0, sendLater = 0;
    const sendVol = e => {
      const v = Number(e.target.value) / 100, go = () => { if (v === sent) return; sent = v; sendAt = Date.now(); void link?.ch.send({ type: 'broadcast', event: 'vol', payload: { v } }); };
      clearTimeout(sendLater);
      if (Date.now() - sendAt > 220) go(); else sendLater = setTimeout(go, 220);
    };
    for (const ev of ['input', 'change']) document.getElementById('screen-vol')?.addEventListener(ev, sendVol);
    document.getElementById('screen-again')?.addEventListener('click', () => { again = true; dismissAppConfirm(true); });
    await answer;
    window.removeEventListener('click', onOff, true);
    if (again) { void openShare(m); return; }
    if (off) void link?.ch.send({ type: 'broadcast', event: 'stop', payload: {} });
  }

  /** v489: ekran, na którym ostatnio był mecz, jeszcze czeka: jedno pytanie zamiast kodu. */
  let asking = false;
  async function openFirst(m) {
    const last = lastScreen();
    if (!last) { void openShare(m); return; }
    if (asking) return;
    asking = true;
    showToast('Szukam ostatniego ekranu…', 'info');
    const here = await window.BadmintonTv.ping(last.dev).catch(() => null);
    asking = false;
    if (connected()) { void openConnected(m); return; }
    if (!canShare(m) || Number(openMatchId) !== Number(m.id) || document.querySelector('#app-confirm')) return;
    if (!here) { void openShare(m); return; }
    const what = { tv: 'Telewizor', phone: 'Drugi telefon', tablet: 'Tablet', laptop: 'Komputer' }[here.d] || 'Ekran';
    const yes = await showAppConfirm({ title: 'Połączyć z ostatnim ekranem?', message: `${what}, na którym był poprzedni mecz, czeka na połączenie.`, confirmLabel: 'Połącz', cancelLabel: 'Połącz inny' });
    if (yes) void window.BadmintonTv.present(m, last.dev);
    else if (Number(openMatchId) === Number(m.id)) setTimeout(() => void openShare(m), 60);
  }

  async function openShare(m) {
    const url = screenUrl(m);
    const answer = showAppConfirm({ title: 'Dodatkowy ekran', message: ' ', confirmLabel: navigator.share ? 'Wyślij link' : 'Kopiuj link', cancelLabel: 'Zamknij' });
    const box = document.querySelector('#app-confirm .app-confirm__message');
    if (box) {
      box.outerHTML = `<div class="screen-share">
        <div class="screen-share__qr" id="screen-qr" role="img" aria-label="Kod QR z linkiem do ekranu meczu"></div>
        <div class="screen-share__text">
          <p><strong>Pokaż czas i punkty na tablecie, telewizorze albo drugim telefonie.</strong></p>
          <p>Zeskanuj ten kod tamtym urządzeniem albo wyślij mu link. Kto ma link, może zmieniać wynik.</p>
          <div class="screen-share__more">${navigator.share ? '<button class="screen-share__copy" data-action="screen-copy" type="button">Kopiuj link</button>' : ''}
          <button class="screen-share__copy screen-share__tv" id="screen-tv-help" type="button">${window.BadmintonScan?.icon || ''}<span>Mam kod QR</span></button></div>
        </div></div>`;
      document.getElementById('screen-tv-help')?.addEventListener('click', () => { dismissAppConfirm(false); setTimeout(() => void BadmintonTv.openPhone(m), 60); });
      document.querySelector('[data-action="screen-copy"]')?.addEventListener('click', () => void copy(url));
    }
    qrSvg(url).then(svg => { const el = document.getElementById('screen-qr'); if (el) el.innerHTML = svg; }).catch(() => document.getElementById('screen-qr')?.remove());
    if (!(await answer)) return;
    if (navigator.share) {
      try { await navigator.share({ title: 'Ekran meczu', url }); } catch (err) { if (err?.name !== 'AbortError') void copy(url); }
    } else void copy(url);
  }
  async function copy(url) {
    try { await navigator.clipboard.writeText(url); showToast('Link skopiowany', 'success'); } catch (_) { showToast('Nie udało się skopiować linku', 'error'); }
  }

  document.addEventListener('click', e => {
    const act = e.target.closest?.('[data-action^="screen-"]')?.dataset.action;
    if (act === 'screen-share') {
      const m = matches.find(x => x.id === openMatchId);
      if (canShare(m)) void (connected() ? openConnected(m) : openFirst(m));
    } else if (act === 'screen-off') {
      const on = matches.find(x => Number(x.id) === Number(session?.matchId))?.status === 'active';
      showTapConfirm(fan() ? { title: 'Wrócić do listy meczów?' } : { title: 'Rozłączyć ten ekran?', note: on ? 'Mecz trwa dalej na telefonach.' : '' }).then(ok => { if (ok) exit(); });
    } else if (act === 'screen-close') {
      showTapConfirm({ title: 'Zamknąć ten mecz?' }).then(ok => { if (ok) exit(); });
    }
    if (act === 'screen-edit-set') {
      const m = matches.find(x => x.id === openMatchId);
      if (m && canEditSetScores(m)) openScorePick(m, 'edit', 'A', Number(e.target.closest('[data-set-n]').dataset.setN));
    }
    if (act === 'screen-bands') toggleBands();
    if (act === 'screen-leave') exit();
    if (act === 'screen-browse') { browsing = true; setPlayOpen = false; setDetailN = null; render(); }
    else if (fan() && e.target.closest?.('[data-action="resume-set-play"]')) browsing = false;
  });
  const ready = () => typeof matches !== 'undefined'; // app.js wczytuje się po tym pliku
  setInterval(() => { if (ready() && session) sync(); }, 300);
  setInterval(() => { if (!ready()) return; if (session && !fan() || document.getElementById('screen-tv')) touchDev(); keepLink(); if (!session) paintCast(); else void syncWakeLock(); }, 1500);
  window.addEventListener('offline', () => closeLink());

  /** Ekran, który nie pokazuje trwającego meczu, przyjmie nowy (czeka na stronie startowej albo stoi na wyniku). */
  const free = () => !fan() && !!document.getElementById('screen-tv') || (!!session && !fan() && matches.find(x => Number(x.id) === Number(session.matchId))?.status !== 'active');
  window.BadmintonScreen = { icon: CAST, whenOn, count: () => screens.length, fan, connectFan, asksHere, bandTag, touchDev, recentDev, free, kind, placeName, boot, connect, allowed, canFull, goFull, qrSvg, screenKey, canShare, setTools, canGoOn, active, canControl, touched, pushPayload, pushed, castButton, carry, mutesPhone, awake, canStartNext, needsServer, startNext, startingNext: () => starting, keepGuests: () => { if (rosterRotationOpen) keepGuests(); }, matchId: () => session ? session.matchId : null, resend: () => { if (session) touchedAt = ownAt; } };
})();
