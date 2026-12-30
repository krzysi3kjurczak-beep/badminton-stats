/*
 * v455: pilot z opaski (np. Mi Band), zegarka albo guzika Bluetooth: wszystko, co umie sterować muzyką.
 * W trakcie seta gra bardzo cichy dźwięk, dzięki czemu telefon oddaje aplikacji guziki sterowania muzyką:
 *   pauza (największy guzik) = punkt dla nas, następny = punkt dla rywali, poprzedni = cofnij punkt.
 * Na opasce zamiast tytułu piosenki jest wynik, a zamiast czasu piosenki czas seta.
 * v458: pilota łączy się już w widoku meczu, przed pierwszym setem; guziki zaczynają liczyć, gdy ruszy set.
 * Kilka telefonów naraz: każdy gracz klika na swoim po wygranej wymianie. Ten sam punkt z dwóch urządzeń liczy się raz
 * (BadmintonRally w live.js), a pilot działa też w przerwie, żeby telefon w torbie nie zasnął przed kolejnym setem.
 * Co robi który guzik, zmienia się w profilu (karta „Pilot z opaski”, zapis na koncie).
 * Włącznik pamiętany tylko na tym telefonie (localStorage); punkty idą tą samą drogą co plus, więc bez dodatkowych zapisów.
 */
(() => {
  const KEY = 'badminton-pilot';
  const BREAK_MAX_MS = 90 * 60 * 1000; // v472: opaska zostaje włączona przez cały mecz, także w długiej przerwie
  const NOTE_MS = 2000;
  let noteTimer = 0;
  const UNDO_LAST_MS = 1800; // tyle opaską można cofnąć punkt kończący seta; dopiero potem gwizdek na wszystkich urządzeniach
  let pressAt = 0; // ostatni sygnał z opaski (lista opasek na ekranie zewnętrznym)
  let ending = null; // { key, at, mine }
  /* v490: punkt cofa tylko ta opaska, która go dodała, i tylko dopóki to jest ostatni punkt; to samo z pomyłkowym startem seta. */
  const myPoints = new Set(); let myStart = '';
  const scoreKey = m => `${m.id}/${m.liveSet.n}/${m.liveSet.scoreA || 0}:${m.liveSet.scoreB || 0}`;
  const WAIT_MAX_MS = 90 * 60 * 1000; // ławka w serii debla
  const media = navigator.mediaSession;
  const DEFAULT_MAP = { prev: 'undo', pause: 'me', next: 'them' };
  /** Ustawienie guzików jest na koncie (profil); zepsuty lub niepełny zapis = domyślne. */
  function keyMap() {
    const x = userSession.pilotMap;
    return x && ['me', 'them', 'undo'].every(v => ['prev', 'pause', 'next'].some(k => x[k] === v)) ? { prev: x.prev, pause: x.pause, next: x.next } : { ...DEFAULT_MAP };
  }
  /* v463: połączenie dotyczy jednego meczu (i jego serii). Wcześniej zostawało na zawsze: nowy mecz sam zatrzymywał muzykę i nie pytał o opaskę. */
  let wanted = false, linked = null;
  const USED_KEY = 'badminton-pilot-used'; // na tym telefonie opaska już kiedyś działała
  const used = () => { try { return localStorage.getItem(USED_KEY) === '1'; } catch (_) { return false; } };
  const setUsed = () => { try { localStorage.setItem(USED_KEY, '1'); } catch (_) {} };
  /* v530: „działa” mówimy tylko po prawdziwym naciśnięciu guzika. Liczy się czas od niego, a nie data, więc granie po północy to dalej ten sam wieczór. */
  const PRESS_KEY = 'badminton-pilot-press', PRESS_MS = 4 * 3600000;
  const fresh = () => { try { const t = Date.now() - Number(localStorage.getItem(PRESS_KEY)); return t >= 0 && t < PRESS_MS; } catch (_) { return false; } };
  /** Aplikacja sama przejęła guziki po utworzeniu meczu i nie wie, czy opaska dziś w ogóle jest (zapis „a:” zamiast „m:”). */
  let auto = false;
  const unsure = () => wanted && auto && !heard;
  const NONE_KEY = 'badminton-pilot-none', NONE_MS = 12 * 3600000; // „Dziś bez opaski”
  const noBand = () => { try { const t = Date.now() - Number(localStorage.getItem(NONE_KEY)); return t >= 0 && t < NONE_MS; } catch (_) { return false; } };
  /** Dzisiejszy mecz; ten zaczęty przed północą liczy się dalej. */
  const tonight = m => m.date === todayIso() || Date.now() - (m.createdAt || 0) < 6 * 3600000;
  function saveLink(id) {
    linked = id;
    try { localStorage.setItem(KEY, id == null ? '0' : `${auto ? 'a' : 'm'}:${id}`); } catch (_) {}
  }
  try {
    const v = localStorage.getItem(KEY) || '';
    if (v === '1') setUsed(); // zapis sprzed v463
    if (/^[am]:\d+$/.test(v)) { linked = Number(v.slice(2)); wanted = true; auto = v[0] === 'a'; }
  } catch (_) {}
  const sameRun = (m, id) => m.id === id || m.rematchOf === id || getSeriesMatches(m).some(x => x.id === id);
  const inLink = m => linked == null || sameRun(m, linked);
  /* v521: opaska przechodzi na następny mecz serii (także zaplanowany i rewanż). Po końcu meczu czeka 5 minut połączona,
     a potem pamiętamy tylko, do której serii należała, i łączymy ją sami, gdy ta seria gra dalej. */
  const LAST_KEY = 'badminton-pilot-last', LAST_MS = 4 * 3600000;
  let last = null, slept = false;
  try { const x = JSON.parse(localStorage.getItem(LAST_KEY) || 'null'); if (x && Number.isSafeInteger(x.id) && Date.now() - x.at < LAST_MS) last = x; } catch (_) {}
  function keepLast(id) {
    last = id == null ? null : { id, at: Date.now() };
    try { if (last) localStorage.setItem(LAST_KEY, JSON.stringify(last)); else localStorage.removeItem(LAST_KEY); } catch (_) {}
  }
  const onHall = m => mayUse(m) || (m.presentIds || []).map(Number).includes(Number(userSession.playerId));
  /** Mecz skończył się przed chwilą, a następny jeszcze nie ruszył. */
  function restMatch() {
    if (linked == null) return null;
    const run = matches.filter(x => sameRun(x, linked) && !isMatchArchive(x));
    if (run.some(x => x.status === 'active')) return null;
    const end = run.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0) || b.id - a.id)[0];
    return end?.status === 'finished' && end.finishedAt && Date.now() - end.finishedAt < NEXT_PLAN_MS && onHall(end) ? end : null;
  }
  const resting = () => wanted && !currentMatch() && !waitingMatch() && !!restMatch();
  function relink() {
    if (wanted || !last || !supported() || typeof matches === 'undefined' || window.BadmintonDesk?.on() || !userSession.loggedIn || Date.now() - last.at > LAST_MS) return;
    const m = matches.find(x => x.status === 'active' && tonight(x) && !isMatchArchive(x) && sameRun(x, last.id) && onHall(x));
    if (!m) return;
    wanted = true; auto = false; heard = fresh(); blocked = false; slept = false; grabs = 0;
    saveLink(last.id);
    armed = m.id;
    paintButton();
    sync();
  }
  setInterval(relink, 2000);
  let audio = null, matchId = null, setN = null, shown = '', shownAt = 0, shownPos = 0, starting = false, blocked = false, endTimer = 0, breakAt = 0, heard = linked != null && !auto && fresh(), probing = null, held = false, armed = linked, pulsing = false, pressed = false, grabs = 0;

  const supported = () => !!media && typeof MediaMetadata === 'function';
  const running = () => !!audio && !audio.paused;

  /** Zawsze ten sam set, nawet gdy ktoś w trakcie zajrzy do innej zakładki. */
  function currentMatch() {
    const live = matches.filter(x => x.status === 'active' && hasActiveLiveSet(x) && mayUse(x) && inLink(x));
    return live.find(x => x.id === openMatchId) || live.find(x => x.id === matchId) || live.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] || null;
  }
  /** Opaska liczy tylko u grających i u sędziego. Kto czeka albo tylko patrzy (także admin i założyciel meczu), ma ją wstrzymaną. */
  const mayUse = m => isMatchParticipant(m) || isMatchRefereeMode(m);
  /** Seria, w której czekam na swoją grę: pilot zostaje włączony, żeby od razu zadziałał, gdy wejdę na kort. */
  function waitingMatch() {
    const me = Number(userSession.playerId);
    const all = matches.filter(x => inLink(x) && x.status === 'active' && !isMatchArchive(x) && tonight(x)
      && (mayUse(x) || (x.presentIds || []).map(Number).includes(me)));
    return all.find(x => x.id === matchId) || all.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] || null;
  }
  /** Mecz trwa i mogę w nim liczyć z ręki, także przed pierwszym setem i między setami. */
  const usable = m => !!m && m.status === 'active' && !isMatchArchive(m) && mayUse(m);
  /** „My” = strona zalogowanego gracza; sędzia i osoba spoza meczu mają stronę lewą. */
  const mySide = m => (m.teamB || []).some(id => Number(id) === Number(userSession.playerId)) ? 'B' : 'A';
  const other = side => side === 'A' ? 'B' : 'A';
  const cut = (s, n) => s.length > n ? `${s.slice(0, n - 1).trim()}.` : s;

  function shortName(m, side) {
    const ids = side === 'A' ? m.teamA : m.teamB, meta = getTeamMeta(m, side);
    if (meta?.name?.trim() && !isAutoTeamName(meta.name, ids)) return cut(meta.name.trim(), 10);
    const names = ids.map(id => getPlayerName(id, m).trim().split(/\s+/)[0]);
    if (names.length < 2) return cut(names[0] || '?', 10);
    let max = 10; // para mieści się w 15 znakach, więc „Krzysiek+Bartek” zostaje w całości
    while (max > 4 && names.map(n => cut(n, max)).join('+').length > 15) max--;
    return names.map(n => cut(n, max)).join('+');
  }
  const isPair = m => m.teamA.length > 1;
  /** v468: nasza strona w tytule. W deblu „My”, żeby nazwy obu par nie wychodziły poza opaskę. */
  const ourName = m => isPair(m) && isMatchParticipant(m) ? 'My' : shortName(m, mySide(m));
  const BLANK = '\u00a0'; // pusta linijka: przy naprawdę pustej przeglądarka wpisuje adres strony

  let loopUrl = '';
  function quietLoop() {
    const rate = 8000, n = rate * 20, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, n * 2, true);
    // v508: Chrome uznaje stronę za grającą dopiero powyżej −72,25 dB (amplituda 6 dawała −78 dB), a „cichą” kartę na Androidzie zamraża
    // ok. minuty po zablokowaniu telefonu, więc opaska przestawała liczyć. 73 = ok. −56 dB przy 40 Hz: dalej niesłyszalne.
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(73 * Math.sin(i * 2 * Math.PI * 40 / rate)), true);
    loopUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    const a = new Audio(loopUrl);
    a.loop = true;
    a.addEventListener('pause', () => {
      if (matchId == null || pulsing) return; // sami wyłączyliśmy
      blocked = true;
      paintButton();
      // próba: guzik opaski trafił do innej muzyki (np. Spotify), więc przejmujemy ją jeszcze raz
      const box = probing && document.querySelector('.pilot-probe');
      if (box && grabs < 3) {
        grabs++;
        box.innerHTML = 'Zegarek sterował inną muzyką. Już go przejmuję.<br><b>Naciśnij guzik jeszcze raz.</b>';
        setTimeout(() => { if (wanted && blocked) { blocked = false; sync(); } }, 700);
        return;
      }
      // rozmowa albo inna muzyka: nie wyrywamy jej dźwięku, wracamy po dotknięciu ekranu
      // v485: opaska, która już działała, po powrocie jest od razu połączona (zielona), bez czekania na kolejny guzik
      offerLost();
    });
    return a;
  }

  /** Tytuł i druga linijka na opasce. Drugą linijkę też ustawiamy zawsze: pusta pokazałaby nazwę strony. */
  function put(title, artist) {
    media.metadata = new MediaMetadata({ title, artist, artwork: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }] });
  }
  const scoreFor = (row, me) => me === 'A' ? `${row.scoreA || 0}:${row.scoreB || 0}` : `${row.scoreB || 0}:${row.scoreA || 0}`;

  /** Set jest wygrany, ale jeszcze otwarty (punkt z opaski). Zamyka go ta opaska, a gdy zniknie, po chwili inna. */
  function closeSet(m) {
    const ls = m.liveSet, key = `${m.id}/${ls.n}/${ls.scoreA}:${ls.scoreB}`;
    if (!isLiveSetEnding(m)) { ending = null; return; }
    if (ending?.key !== key) ending = { key, at: Date.now(), mine: false };
    if (Date.now() - ending.at < UNDO_LAST_MS + (ending.mine ? 0 : 5000)) return;
    ending = null;
    tryAutoFinishLiveSetIfComplete(m);
  }

  /**
   * Druga linijka w trakcie seta: kto serwuje i z której strony kortu (parzysty wynik serwujących = prawa).
   * W deblu nie ma imienia, bo aplikacja nie wie, kto z pary stanął po prawej na początku seta.
   */
  function infoLine(m) {
    const ls = m.liveSet, server = getLiveServer(m);
    if (!server) return `Set ${ls.n}`;
    const court = ((server === 'A' ? ls.scoreA : ls.scoreB) || 0) % 2 ? 'z lewej' : 'z prawej', ours = server === mySide(m);
    // odpowiedź na pytanie „kto serwuje?”: ja = „Ty z prawej” (w deblu „My”), wszyscy inni widzą nazwę serwującego
    const who = !isMatchParticipant(m) ? shortName(m, server) : isPair(m) ? (ours ? 'My' : 'Oni') : ours ? 'Ty' : shortName(m, server);
    return `${who} ${court}`;
  }

  /**
   * v466: co widać, gdy żaden set nie trwa. Pierwszy set meczu (także po zmianie składów) ma losowanie, więc zaczyna się na telefonie.
   * Każdy kolejny można zacząć guzikiem „punkt dla nas”: serwuje zwycięzca poprzedniego. Liczy się tylko naciśnięcie, gdy pytanie już widać.
   */
  const ASK_MS = 7000, ASK_SAFE_MS = 700; // tyle zostaje wynik seta; tyle pytanie musi być na opasce
  let ask = null; // { id, n, at }
  let endOver = false; // wyłączamy, bo seria się skończyła (a nie po długiej przerwie)
  function idleText(m) {
    const me = mySide(m), names = `${ourName(m)} vs ${shortName(m, other(me))}`;
    if (isServeDuelActive(m)) return { title: names, artist: 'Losowanie na telefonie' };
    if (needsServePicker(m)) return { title: names, artist: 'Zacznij na telefonie' };
    // v490: o kolejny set pyta tylko opaska osoby, której telefon prowadzi dodatkowy ekran; przy sędzim zaczyna sędzia
    if (!canScoreMatch(m) || window.BadmintonScreen?.asksHere && !BadmintonScreen.asksHere()) return { title: names, artist: 'Przerwa' };
    const n = (m.sets || []).filter(s => s.status !== 'live').length + 1;
    return { title: `Zacząć ${n}. set?`, artist: BLANK, n }; // kto serwuje i skąd, dopiero po starcie
  }
  function putIdle(m, force) {
    const x = idleText(m), text = `idle${m.id} ${x.title} ${x.artist}`;
    if (!force && text === shown) return;
    if (!x.n) ask = null;
    else if (ask?.id !== m.id || ask.n !== x.n) ask = { id: m.id, n: x.n, at: Date.now() };
    shown = text;
    put(x.title, x.artist);
    try { media.setPositionState(); } catch (_) {} // bez zegara zakończonego seta
  }

  /** „Punkt dla nas” przy pytaniu o kolejny set. true = naciśnięcie zużyte. */
  function startFromBand(btn) {
    const m = ask && matches.find(x => x.id === ask.id);
    if (!m || btn !== 'me' || !shown.startsWith(`idle${ask.id} Zacząć`) || Date.now() - ask.at < ASK_SAFE_MS) return;
    if (!usable(m) || !canScoreMatch(m) || hasActiveLiveSet(m) || isServeDuelActive(m) || idleText(m).n !== ask.n) return;
    ask = null;
    startNextSet(m);
    if (m.liveSet) myStart = `${m.id}/${m.liveSet.n}`;
    window.BadmintonRally.look(m);
    sync();
  }

  function show(m, force) {
    const me = mySide(m), ls = m.liveSet, pts = s => (s === 'A' ? ls.scoreA : ls.scoreB) || 0;
    const last = isLiveSetEnding(m), key = `${ls.n}/${ls.scoreA}:${ls.scoreB}`;
    const title = `${ourName(m)} ${pts(me)}:${pts(other(me))} ${shortName(m, other(me))}`;
    const artist = last ? 'Koniec seta' : infoLine(m);
    const text = `${key} ${title} ${artist}`;
    const pos = getLiveSetElapsed(m), drift = Math.abs(shownPos + (Date.now() - shownAt) / 1000 - pos);
    if (force || text !== shown) {
      put(title, artist);
    }
    if (force || text !== shown || drift > 5) {
      try { media.setPositionState({ duration: 3600 * (Math.floor(pos / 3600) + 1), position: pos, playbackRate: 1 }); } catch (_) {}
      shownAt = Date.now(); shownPos = pos;
    }
    shown = text;
  }

  /** Na 2 s zamiast wyniku: to naciśnięcie nic nie dodało. Nowy punkt w tym czasie od razu wraca z wynikiem. */
  function flash(m, text) {
    const ls = m.liveSet;
    show(m);
    clearTimeout(noteTimer);
    put(`${text} ${scoreFor(ls, mySide(m))}`, infoLine(m));
    noteTimer = setTimeout(() => {
      const now = currentMatch();
      if (now && now.id === matchId && running() && shown) show(now, true);
    }, NOTE_MS);
  }

  function press(key) {
    const btn = keyMap()[key];
    media.playbackState = 'playing';
    const first = !heard;
    pressed = true; pressAt = Date.now();
    try { localStorage.setItem(PRESS_KEY, String(pressAt)); } catch (_) {}
    if (first) { heard = true; auto = false; saveLink(linked); setUsed(); paintButton(); }
    // próba bez punktu tylko wtedy, gdy okno z tą informacją naprawdę jest na ekranie
    if (probing && document.querySelector('.pilot-probe')) { probing(); return; }
    if (first && askDone()) return; // pytaliśmy „czy masz opaskę?”: to naciśnięcie jest tylko odpowiedzią
    const m = currentMatch();
    if (first) showToast(m || ask ? 'Zegarek działa' : 'Zegarek działa. Punkty policzy, gdy ruszy set.', 'info');
    if (!m) { startFromBand(btn); return; }
    if (m.id !== matchId) return;
    if (!canScoreMatch(m)) { flash(m, 'Liczy sędzia'); return; }
    const me = mySide(m), on = !!window.BadmintonSounds?.getSettings().on;
    // potwierdzenie słychać z kortu, także przy zgaszonym ekranie; punkt rywali brzmi niżej
    const what = btn === 'undo' ? 'undo' : btn === 'me' ? me : other(me);
    if (btn !== 'undo' && window.BadmintonRally.justBegan(m)) { flash(m, 'Set już trwa'); return; }
    if (window.BadmintonRally.repeated(m, what, 'band')) {
      // punkt tej wymiany już jest: bez dźwięku, bo nic się nie zmieniło; na opasce tylko krótki napis
      flash(m, btn === 'undo' ? 'Już cofnięte' : 'Już policzone');
      return;
    }
    if (btn === 'undo') {
      if (!(m.liveSet.scoreA || m.liveSet.scoreB)) {
        if (!window.BadmintonRally.canCancelStart(m)) return;
        if (myStart !== `${m.id}/${m.liveSet.n}`) { flash(m, 'Set już trwa'); return; }
        if (on) sfx('undo', { force: true, court: true }); // pomyłkowy start: set znika, wraca pytanie
        removeSetFromMatch(m, m.liveSet.n, true);
        window.BadmintonRally.look(m);
        ask = null; setN = null; breakAt = 0; shown = '';
        sync();
        return;
      }
      if (!myPoints.delete(scoreKey(m))) { flash(m, 'Nie Twój punkt'); return; }
      if (on) sfx('undo', { force: true, court: true });
      undoLiveSetPoint(m);
    } else {
      const side = what;
      if (on) sfx('point', { force: true, court: true, alt: side !== me });
      adjustLiveScore(m, side, 1, { hold: true });
      if (m.liveSet) myPoints.add(scoreKey(m));
      if (isLiveSetEnding(m)) {
        ending = { key: `${m.id}/${m.liveSet.n}/${m.liveSet.scoreA}:${m.liveSet.scoreB}`, at: Date.now(), mine: true };
        setTimeout(sync, UNDO_LAST_MS + 30);
      }
      if (m.liveSet) showLiveUndoChip(m, side);
    }
    sync();
  }

  const HANDLERS = { pause: 'pause', play: 'pause', nexttrack: 'next', previoustrack: 'prev' };
  function setHandlers(on) {
    for (const [act, btn] of Object.entries(HANDLERS)) {
      try { media.setActionHandler(act, on ? () => press(btn) : null); } catch (_) {}
    }
  }

  /**
   * Android oddaje guziki temu, kto ostatni zaczął grać. Gdy przed chwilą grało Spotify, jego „zatrzymano” potrafi
   * przyjść już po naszym starcie i opaska zostaje przy nim, dlatego po chwili zaczynamy grać jeszcze raz.
   */
  async function pulse() {
    if (pressed || pulsing || starting || !running() || matchId == null) return;
    pulsing = true;
    try {
      audio.pause();
      media.playbackState = 'paused';
      await new Promise(r => setTimeout(r, 80));
      if (wanted && matchId != null) {
        await audio.play();
        media.playbackState = 'playing';
        setHandlers(true);
        const m = currentMatch() || matches.find(x => x.id === matchId);
        if (m?.liveSet) show(m, true); else if (m && setN == null) putIdle(m, true);
      }
    } catch (_) { blocked = true; }
    pulsing = false;
    paintButton();
  }

  async function start(m) {
    if (starting) return;
    starting = true;
    clearTimeout(endTimer); endTimer = 0;
    try {
      if (m.liveSet) show(m, true); else putIdle(m, true); // przed dźwiękiem, żeby na opasce nie mignęła sama nazwa aplikacji
      audio = audio || quietLoop();
      if (!audio.hasAttribute('src')) audio.src = loopUrl;
      await audio.play();
      blocked = false;
      matchId = m.id; setN = m.liveSet?.n;
      setHandlers(true);
      media.playbackState = 'playing';
      if (m.liveSet) show(m, true);
      pressed = false;
      setTimeout(pulse, 900);
      setTimeout(pulse, 2600);
    } catch (_) {
      blocked = true; // np. po odświeżeniu strony: telefon czeka na pierwsze dotknięcie
    }
    starting = false;
    if (!wanted) stop();
    paintButton();
  }

  function stop() {
    clearTimeout(endTimer); endTimer = 0;
    matchId = null; setN = null; armed = null; ask = null; shown = ''; blocked = false; breakAt = 0;
    // v468: po meczu opaska ma być pusta. Bez dźwięku w pamięci przeglądarka zamyka odtwarzacz; puste napisy są na wypadek,
    // gdyby jeszcze chwilę wisiał (przy braku napisów wstawia tytuł i adres strony)
    if (supported()) { put(BLANK, BLANK); setHandlers(false); media.playbackState = 'none'; }
    if (audio) { audio.pause(); audio.removeAttribute('src'); audio.load(); }
  }

  /** Mecz, z którym połączono opaskę, albo następna gra tej samej serii jeszcze trwa. */
  function linkAlive() {
    if (!matches.length) return true; // dane jeszcze się wczytują
    const m = matches.find(x => x.id === linked);
    return !!m && (matches.some(x => sameRun(x, m.id) && x.status === 'active' && !isMatchArchive(x)) || !!restMatch());
  }
  /** Koniec meczu: następny zaczyna się bez pilota i z pytaniem o opaskę. */
  function forget() {
    if (heard && linked != null) keepLast(linked);
    wanted = false; heard = false; auto = false;
    saveLink(null);
    try { localStorage.removeItem(`${TIP_KEY}-day`); } catch (_) {}
    paintButton();
  }

  function sync() {
    if (!supported()) return;
    if (!wanted) { if (matchId != null) stop(); return; }
    if (pulsing) return;
    if (matchId == null && !starting && !linkAlive()) { forget(); return; }
    const m = currentMatch();
    if (!m) {
      if (matchId == null) { // połączony przed setem; po odświeżeniu strony także, gdy siedzę na ławce
        const pre = matches.find(x => x.id === armed), go = usable(pre) ? pre : slept ? null : waitingMatch();
        if (!usable(pre)) armed = null;
        if (go && !blocked) void start(go);
        return;
      }
      if (endTimer && endOver && waitingMatch()) { clearTimeout(endTimer); endTimer = 0; breakAt = Date.now(); shown = ''; } // nowa gra serii dotarła chwilę po końcu starej
      if (matchId == null || endTimer) return;
      if (!running() && !blocked) { // v472: także między setami, a nie tylko przed pierwszym
        const pre = matches.find(x => x.id === matchId), back = usable(pre) ? pre : waitingMatch();
        if (back) { void start(back); return; }
      }
      const done = matches.find(x => x.id === matchId), wait = waitingMatch(), rest = wait ? null : restMatch(), over = !wait && !rest;
      if (!breakAt) {
        breakAt = Date.now();
        const s = done?.sets?.find(x => x.n === setN && x.status !== 'live');
        if (s && running()) {
          const me = mySide(done), won = (s.scoreA > s.scoreB) === (me === 'A');
          shown = 'result';
          put(`${!isMatchParticipant(done) ? 'Koniec seta' : won ? 'Wygrany set' : 'Przegrany set'} ${scoreFor(s, me)}`, `Set ${s.n}`);
        }
      }
      const bench = !!wait && !mayUse(wait);
      if (rest && shown !== `rest${!!getNextPlan(rest)}` && Date.now() - breakAt > 6000 && running()) { // koniec meczu: opaska zostaje, guziki nic nie robią
        ask = null;
        shown = `rest${!!getNextPlan(rest)}`;
        put(getNextPlan(rest) ? 'Następny mecz' : 'Koniec meczu', getNextPlan(rest) ? 'Zaraz gramy' : BLANK);
      }
      if (bench && shown !== 'wait' && Date.now() - breakAt > 6000) { // siedzę: guziki nic nie robią
        shown = 'wait';
        put('Czekasz na grę', BLANK);
      }
      // wynik zostaje na chwilę, potem pytanie o kolejny set; nowe składy widać od razu
      if (wait && !bench && running() && !(shown === 'result' && wait.id === matchId && Date.now() - breakAt < ASK_MS)) putIdle(wait);
      // seria trwa: czekamy na kolejny set albo wejście na kort; po ostatnim meczu wynik zostaje na opasce jeszcze chwilę
      if (over || Date.now() - breakAt > (bench ? WAIT_MAX_MS : BREAK_MAX_MS)) { endOver = over; endTimer = setTimeout(() => { slept = !endOver; stop(); }, 6000); }
      return;
    }
    ask = null; slept = false;
    if (breakAt) { breakAt = 0; shown = ''; }
    if (endTimer) { clearTimeout(endTimer); endTimer = 0; shown = ''; }
    if (!running()) { if (!blocked) void start(m); return; }
    matchId = m.id; setN = m.liveSet.n;
    if (linked !== m.id) saveLink(m.id);
    closeSet(m);
    if (m.liveSet) show(m);
  }

  /** „Online” dopiero po pierwszym sygnale: strona nie wie, czy opaska jest połączona z telefonem. */
  const label = () => !wanted ? 'Smartwatch jako pilot: niepołączony' : blocked || !heard ? 'Smartwatch jako pilot: czeka na sygnał' : 'Smartwatch jako pilot: połączony';

  function paintButton() {
    document.querySelectorAll('[data-action="pilot"]').forEach(b => {
      b.classList.toggle('set-play__tool--on', wanted);
      b.classList.toggle('set-play__tool--wait', wanted && (blocked || !heard));
      b.setAttribute('aria-pressed', String(wanted));
      b.setAttribute('aria-label', label());
    });
  }

  const G = d => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${d}</svg>`;
  const G_PREV = G('<path d="M18 5v14L8 12zM5 5h2.4v14H5z"/>'), G_NEXT = G('<path d="M6 5v14l10-7zM16.6 5H19v14h-2.4z"/>'), G_PAUSE = G('<path d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z"/>');

  /** Rysunek guzików opaski: w secie z nazwami stron, w profilu (bez meczu) do klikania. */
  /** Okienko w meczu: co robi który guzik, z nazwami stron (tylko do czytania). */
  function keysHtml(m) {
    const map = keyMap(), name = s => `<b>${escAttr(formatTeam(s === 'A' ? m.teamA : m.teamB, getTeamMeta(m, s), m))}</b>`;
    const what = { me: `punkt dla: ${name(mySide(m))} <small>/&nbsp;zatwierdź</small>`, them: `punkt dla: ${name(other(mySide(m)))}`, undo: 'cofnij punkt' };
    const row = (key, icon) => `<li class="pilot-guide__key${key === 'pause' ? ' pilot-guide__key--main' : ''}${map[key] === 'me' ? ' pilot-guide__key--me' : ''}"><i>${icon}</i><span>${what[map[key]]}</span></li>`;
    return `<ul class="pilot-guide__keys">${row('prev', G_PREV)}${row('pause', G_PAUSE)}${row('next', G_NEXT)}</ul>`;
  }

  /** Profil: rysunek zegarka z guzikami, obok co robią; klamra spina dwa sąsiednie, a jej strzałki zamieniają je miejscami. */
  const KEYS = ['prev', 'pause', 'next'];
  const KEY_ICONS = { prev: G_PREV, pause: G_PAUSE, next: G_NEXT };
  const ACTS = { me: ['+1', 'Punkt dla nas', '/ zatwierdź'], them: ['+1', 'Punkt dla rywali'], undo: ['<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/></svg>', 'Cofnij punkt'] };
  const SWAP_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 20V5M4 9l4-4 4 4M16 4v15M12 15l4 4 4-4"/></svg>';
  function swapHtml() {
    const map = keyMap(), act = i => ACTS[map[KEYS[i]]];
    return `<div class="pilot-swap">
        <div class="pilot-swap__watch" aria-hidden="true"></div>
        ${KEYS.map((k, i) => `<i class="pilot-swap__key" style="grid-row:${i + 2}" aria-hidden="true">${KEY_ICONS[k]}</i>
        <div class="pilot-swap__act pilot-swap__act--${map[k]}" style="grid-row:${i + 2}"><em>${act(i)[0]}</em><span>${act(i)[1]}${act(i)[2] ? ` <small>${act(i)[2]}</small>` : ''}</span></div>`).join('')}
        ${[0, 1].map(i => `<b class="pilot-swap__brace pilot-swap__brace--${i}" aria-hidden="true"></b>
        <button class="pilot-swap__btn pilot-swap__btn--${i}" data-pilot-swap="${i}" type="button" aria-label="Zamień miejscami: ${act(i)[1]} i ${act(i + 1)[1]}">${SWAP_ICON}</button>`).join('')}
      </div>`;
  }

  async function openDialog(m) {
    const answer = showAppConfirm({ title: 'Smartwatch jako pilot', message: ' ', confirmLabel: wanted ? 'Rozłącz' : 'Połącz', cancelLabel: 'Zamknij' });
    const box = document.querySelector('#app-confirm .app-confirm__message');
    if (box) box.outerHTML = `<div class="pilot-guide">
        <p>Połącz i otwórz na zegarku sterowanie muzyką.</p>
        ${keysHtml(m)}
        <p>Zegarek pokaże wynik i&nbsp;kto serwuje, np.&nbsp;„Ty&nbsp;z&nbsp;prawej”. Po secie zapyta o&nbsp;następny.</p>
        <p class="pilot-guide__hint">Guziki zmienisz w profilu.</p>
        <label class="pilot-guide__skip"><input type="checkbox" class="match-filters__draws-cb" id="pilot-skip"${userSession.pilotNoHelp ? ' checked' : ''}><span>Nie pokazuj następnym razem</span></label>
      </div>`;
    const skip = document.getElementById('pilot-skip');
    const ok = await answer;
    if (skip && skip.checked !== !!userSession.pilotNoHelp) { // na koncie, więc działa na wszystkich telefonach tej osoby
      userSession.pilotNoHelp = skip.checked;
      saveState({ cloudScope: 'user' });
    }
    if (!ok) return;
    toggle(m);
    if (wanted) void probe(m);
  }

  /** v508: na telefonie, na którym opaska już działała, przejmujemy jej guziki od razu po utworzeniu meczu.
      Inaczej „play” na opasce włącza Spotify, zanim ktoś zdąży dotknąć „Połącz”.
      v530: strona nie wykryje opaski, więc nic nie obiecujemy, tylko pytamy (offerAsk). Odpowiedzią jest naciśnięcie dowolnego guzika. */
  function autoLink(m) {
    relink(); // ten sam ciąg gier: opaska działała przed chwilą i zostaje połączona
    if (!supported() || wanted || !used() || noBand() || !usable(m) || !isMatchParticipant(m) || m.date !== todayIso()) return;
    toggle(m, true);
  }

  /** Pytanie w widoku meczu (nigdy w secie, żeby próba nie kosztowała punktu). Znika po naciśnięciu guzika opaski. */
  function offerAsk() {
    if (typeof matches === 'undefined') return;
    const el = document.getElementById('pilot-ask');
    if (el?.dataset.done) return;
    const m = matches.find(x => x.id === openMatchId);
    if (!unsure() || !usable(m) || !inLink(m) || hasActiveLiveSet(m)) { el?.remove(); return; }
    const hide = setPlayOpen || matchInfoOpen || isMatchEditMode(m) || !document.querySelector('.match-page:not(.match-page--info-open)')
      || isServePickerTransitioning() || isServeDuelActive(m) || !!document.querySelector('.serve-picker-layer, .serve-watch, .roster-rotation-layer, #app-confirm, #app-alert, #app-tour, #serve-tip, #score-pick, .pick-dialog, #court-alarm');
    if (el) { if (el.hidden && !hide) placeTip(el, true); el.hidden = hide; return; }
    if (hide) return;
    const tip = document.createElement('div');
    tip.id = 'pilot-ask';
    tip.className = 'pilot-tip';
    tip.setAttribute('role', 'status');
    tip.innerHTML = `<span class="pilot-tip__icon">${ICON}</span><span class="pilot-tip__text"><strong>Masz dziś opaskę?</strong><small>Naciśnij na niej dowolny guzik. Ikonka zmieni się na zieloną.</small></span>
      <button type="button" class="pilot-tip__btn" data-pilot-ask="none">Dziś bez opaski</button>`;
    document.body.appendChild(tip);
    placeTip(tip, true);
  }
  setInterval(offerAsk, 500);
  /** Opaska odpowiedziała na pytanie. */
  function askDone() {
    const el = document.getElementById('pilot-ask');
    if (!el || el.hidden || el.dataset.done) return false;
    el.dataset.done = '1';
    el.classList.add('pilot-tip--done');
    el.innerHTML = `<span class="pilot-tip__icon">${ICON}</span><span class="pilot-tip__text"><strong>Opaska działa</strong><small>Od startu seta guziki dodają punkty.</small></span>`;
    playConnected();
    setTimeout(() => el.remove(), 3000);
    return true;
  }
  document.addEventListener('click', e => {
    if (!e.target.closest?.('[data-pilot-ask]')) return;
    document.getElementById('pilot-ask')?.remove();
    if (!unsure()) return;
    try { localStorage.setItem(NONE_KEY, String(Date.now())); } catch (_) {}
    toggle(matches.find(x => x.id === linked) || null);
  });

  function toggle(m, byApp) {
    wanted = !wanted;
    auto = wanted && !!byApp;
    if (wanted && !auto) try { localStorage.removeItem(NONE_KEY); } catch (_) {}
    slept = false;
    keepLast(null); // świadome rozłączenie: następny mecz nie łączy sam
    armed = wanted && m ? m.id : null;
    if (wanted) tipCount(0);
    if (m) tipDone(m); // kto sam łączył lub rozłączał pilota, nie potrzebuje podpowiedzi
    heard = false;
    saveLink(wanted && m ? m.id : null);
    grabs = 0;
    blocked = false;
    paintButton();
    sync();
  }

  document.addEventListener('click', e => {
    if (!e.target.closest?.('[data-action="pilot"]')) return;
    const m = matches.find(x => x.id === openMatchId);
    if (held) { held = false; return; } // to było przytrzymanie, instrukcja już jest otwarta
    if (!usable(m) || !refereeOnly(m) && !requireMatchScore(m)) return;
    if (wanted && noSignal) { void probe(m); return; } // szara, miga: czeka na sygnał, więc pokazujemy próbę zamiast rozłączać
    if (!userSession.pilotNoHelp) { void openDialog(m); return; }
    toggle(m);
    if (wanted) void probe(m); else showToast('Zegarek rozłączony', 'info');
  });
  /** v483: opaska połączona: dwa matowe tony (dawniej odbicie lotki, jak przy punkcie). Gra w telefonie, także gdy dźwięki meczu gra drugi ekran; wyłącza go grupa „Akcje”. */
  function playConnected() { sfx('connected'); }

  /**
   * Strona nie wie, czy opaska jest połączona z telefonem (przeglądarka tego nie udostępnia),
   * dlatego sprawdzamy to naprawdę: czekamy na naciśnięcie guzika.
   */
  async function probe(m) {
    const answer = showAppConfirm({ title: 'Sprawdź zegarek', message: 'Naciśnij teraz dowolny guzik muzyki na zegarku.\nTo próba, punkt się nie doda.', cancelLabel: `${ICON_OFF}<span>Rozłącz</span>` });
    // jeden guzik: okno zamyka sygnał z opaski albo „Rozłącz”; dotknięcie obok i „wstecz” tylko je chowają, pilot dalej czeka
    let off = false;
    document.querySelector('#app-confirm [data-action="app-confirm-ok"]')?.remove();
    const offBtn = document.querySelector('#app-confirm .app-confirm__actions .btn');
    offBtn?.classList.add('pilot-off');
    offBtn?.addEventListener('click', () => { off = true; });
    const text = () => document.querySelector('#app-confirm .app-confirm__message');
    text()?.classList.add('pilot-probe');
    text()?.setAttribute('role', 'status');
    const late = setTimeout(() => {
      const t = text();
      if (!probing || !t) return;
      t.classList.add('pilot-probe--none');
      t.innerHTML = '<b>Brak sygnału z zegarka.</b><br>Sprawdź, czy jest połączony z telefonem (w aplikacji zegarka, np. Mi Fitness), i otwórz na nim sterowanie muzyką. Jeśli widać tam inną muzykę, np. Spotify, zamknij tamtą aplikację w telefonie. Potem naciśnij guzik jeszcze raz.';
    }, 15000);
    probing = () => {
      probing = null;
      clearTimeout(late);
      const t = text();
      if (t) { t.className = 'app-confirm__message pilot-probe pilot-probe--ok'; t.innerHTML = `<b>Pilot online.</b><br>${currentMatch() ? 'Od teraz guziki dodają punkty.' : 'Guziki zaczną dodawać punkty, gdy ruszy set.'}`; }
      playConnected();
      document.querySelector('#app-confirm .app-confirm__actions')?.remove();
      setTimeout(() => { if (t?.isConnected) dismissAppConfirm(true); }, 1600);
    };
    await answer;
    probing = null;
    clearTimeout(late);
    if (off && wanted) toggle(m);
  }

  /** Profil: zwinięta karta; w środku zamiana guzików i trzy krótkie wskazówki. */
  let cardOpen = false;
  function profileCard() {
    if (!supported()) return '';
    if (window.BadmintonDesk?.on()) {
      return `
      <div class="profile-card pilot-card pilot-card--off" aria-disabled="true">
        <div class="pilot-card__head">
          <span class="pilot-card__icon">${ICON}</span>
          <span class="pilot-card__name"><strong>Smartwatch jako pilot</strong><small>Komputer nie obsługuje zegarka. Połączysz go w aplikacji na telefonie.</small></span>
        </div>
      </div>`;
    }
    const line = (icon, text) => `<li>${icon}<span>${text}</span></li>`;
    const g = d => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    return `
      <div class="profile-card pilot-card${cardOpen ? ' pilot-card--open' : ''}">
        <button class="pilot-card__head" data-action="pilot-card" type="button" aria-expanded="${cardOpen}">
          <span class="pilot-card__icon">${ICON}</span>
          <span class="pilot-card__name"><strong>Smartwatch jako pilot</strong><small>Dodawaj punkty z ręki</small></span>
          <svg class="pilot-card__chev" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
        </button>
        ${cardOpen ? `<div class="pilot-card__body">
          ${swapHtml()}
          <ul class="pilot-card__tips">
            ${line(ICON, 'Połączysz zegarek w meczu, taką ikonką u&nbsp;góry')}
            ${line(g('<path d="M5 12.5l4.5 4.5L19 7.5"/>'), 'Po punkcie zobaczysz na nim wynik i&nbsp;kto serwuje')}
            ${line(g('<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>'), 'Aplikacja udaje odtwarzacz muzyki, żeby działał każdy zegarek. Dlatego inna muzyka się zatrzyma')}
          </ul>
          <div class="security-row security-row--sub">
            <span class="security-row__text"><span class="security-row__title">Pokazuj instrukcję w meczu</span></span>
            ${renderUiSwitch({ on: !userSession.pilotNoHelp, action: 'pilot-help', label: 'Pokazuj instrukcję w meczu' })}
          </div>
        </div>` : ''}
      </div>`;
  }
  function repaintCard() {
    const el = document.querySelector('.pilot-card');
    if (el) patchElement(el, profileCard()); // element zostaje, więc strona nie przeskakuje
  }

  document.addEventListener('click', e => {
    if (e.target.closest?.('[data-action="pilot-help"]')) {
      userSession.pilotNoHelp = !userSession.pilotNoHelp;
      if (!userSession.pilotNoHelp) tipCount(0);
      saveState({ cloudScope: 'user' });
      repaintCard();
      return;
    }
    if (e.target.closest?.('[data-action="pilot-card"]')) { cardOpen = !cardOpen; repaintCard(); return; }
    const b = e.target.closest?.('[data-pilot-swap]');
    if (!b) return;
    const map = keyMap(), i = Number(b.dataset.pilotSwap), [k1, k2] = [KEYS[i], KEYS[i + 1]];
    [map[k1], map[k2]] = [map[k2], map[k1]];
    userSession.pilotMap = map;
    saveState({ cloudScope: 'user' });
    repaintCard();
    // oba kafelki wjeżdżają ze starych miejsc, więc widać, co się z czym zamieniło
    const acts = document.querySelectorAll('.pilot-swap__act'), d = acts[i + 1]?.offsetTop - acts[i]?.offsetTop;
    if (d && !matchMedia('(prefers-reduced-motion: reduce)').matches) for (const [el, y] of [[acts[i], d], [acts[i + 1], -d]]) el.animate([{ transform: `translateY(${y}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.3,.8,.3,1)' });
  });

  // przytrzymanie guzika „Pilot” pokazuje instrukcję, gdy jest ukryta
  let holdTimer = 0, noSignal = false;
  document.addEventListener('pointerdown', e => {
    held = false;
    noSignal = wanted && (blocked || !heard); // stan sprzed dotknięcia, bo samo dotknięcie wznawia zatrzymanego pilota
    clearTimeout(holdTimer);
    if (!e.target.closest?.('[data-action="pilot"]')) return;
    holdTimer = setTimeout(() => {
      const m = matches.find(x => x.id === openMatchId);
      if (!usable(m) || document.getElementById('app-confirm')) return;
      held = true;
      void openDialog(m);
    }, 550);
  });
  for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, () => clearTimeout(holdTimer));
  document.addEventListener('contextmenu', e => { if (e.target.closest?.('[data-action="pilot"]')) e.preventDefault(); });
  document.addEventListener('pointerup', () => { if (wanted && blocked) { blocked = false; sync(); } });
  setInterval(() => { if (typeof matches !== 'undefined' && (wanted || matchId != null)) sync(); }, 1000); // app.js wczytuje się po tym pliku

  const ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g transform="rotate(45 12 12)"><rect x="6" y="6.4" width="12" height="11.2" rx="3.2"/><path d="M8.8 6.4V-.1M15.2 6.4V-.1M8.8 17.6v6.5M15.2 17.6v6.5"/></g><path d="M12 8.9v3.3l2.2 1.3"/></svg>';
  const ICON_OFF = ICON.replace('</svg>', '<path d="M4 4l16 16"/></svg>');
  /** Na guziku bez napisu: szara opaska = brak sygnału, zielona z falami = działa (fale pokazuje CSS). */
  /* ---------- podpowiedź dla tych, którzy nie wiedzą, że mogą liczyć z ręki ----------
     Strona nie wykryje opaski, więc pytamy: raz na mecz, gdy gracz do niego wejdzie (także przed setem), dopóki nie połączy pilota.
     Kto trzy razy nie skorzystał, pewnie nie ma opaski: wtedy podpowiedź sama milknie. Komu opaska już działała na tym telefonie, temu pokazuje się zawsze.
     W kolejnych grach tej samej serii już nie pytamy. */
  const TIP_KEY = 'badminton-pilot-tip';
  let tipSet = '';
  const tipCount = add => {
    try {
      const n = add === 0 ? 0 : (Number(localStorage.getItem(`${TIP_KEY}-n2`)) || 0) + (add || 0);
      if (add != null) localStorage.setItem(`${TIP_KEY}-n2`, String(n));
      return n;
    } catch (_) { return 0; }
  };
  function tipDone(m) {
    tipSet = String(m.id);
    try { localStorage.setItem(TIP_KEY, tipSet); localStorage.setItem(`${TIP_KEY}-day`, todayIso()); } catch (_) {}
  }
    function closeTip() { document.getElementById('pilot-tip')?.remove(); }
  /** v466: pływa nad widokiem. W meczu tuż pod górnym paskiem, w secie na dole. Niczego nie przesuwa i czeka na decyzję. */
  function placeTip(tip, inMatch) {
    const bar = inMatch && document.querySelector('.match-page__top')?.getBoundingClientRect();
    tip.classList.toggle('pilot-tip--match', !!bar);
    tip.style.top = bar ? `${Math.max(8, Math.round(bar.bottom + 8))}px` : '';
  }
  function offerTip() {
    if (typeof matches === 'undefined') return;
    const el = document.getElementById('pilot-tip');
    const m = matches.find(x => x.id === openMatchId);
    const inSet = usable(m) && setPlayOpen && setDetailN == null && hasActiveLiveSet(m) && !!document.querySelector('.set-live');
    const inMatch = usable(m) && !setPlayOpen && !matchInfoOpen && !isMatchEditMode(m) && !!document.querySelector('.match-page:not(.match-page--info-open)');
    const here = inSet || inMatch;
    // okno na wierzchu (losowanie, pytanie, samouczek): powiadomienie czeka schowane, żeby nic na siebie nie nachodziło
    const busy = isServePickerTransitioning() || !!m && isServeDuelActive(m) || !!document.querySelector('.serve-picker-layer, .serve-watch, .roster-rotation-layer, #app-confirm, #app-alert, #app-tour, #serve-tip, #score-pick, .pick-dialog, #court-alarm');
    if (el) {
      if (wanted || !m || el.dataset.match !== String(m.id) || hasActiveLiveSet(m) && (m.liveSet.scoreA || m.liveSet.scoreB || getLiveSetElapsed(m) > 60)) { closeTip(); return; }
      const view = inSet ? 'set' : 'match';
      if (here && !busy && (el.hidden || el.dataset.view !== view)) { el.dataset.view = view; placeTip(el, inMatch); }
      el.hidden = !here || busy;
      return;
    }
    if (el || !here || wanted || !supported() || window.BadmintonScreen?.active()) return;
    if (!userSession.loggedIn || !isMatchParticipant(m) || !canScoreMatch(m) || isMatchRefereeMode(m) || !window.matchMedia('(pointer: coarse)').matches) return;
    const key = String(m.id);
    if (tipCount() >= 3 && !used() || tipSet === key || hasActiveLiveSet(m) && getLiveSetElapsed(m) > 60) return; // nie przeszkadzamy w środku seta
    try { if (localStorage.getItem(TIP_KEY) === key || m.rotationFromMatchId && localStorage.getItem(`${TIP_KEY}-day`) === todayIso()) return; } catch (_) {}
    if (busy) return;
    tipDone(m);
    tipCount(1);
    const tip = document.createElement('div');
    tip.id = 'pilot-tip';
    tip.className = 'pilot-tip';
    tip.dataset.match = String(m.id);
    tip.dataset.view = inSet ? 'set' : 'match';
    tip.setAttribute('role', 'status');
    tip.innerHTML = `<span class="pilot-tip__icon">${ICON}</span><span class="pilot-tip__text"><strong>Masz smartwatch lub opaskę?</strong><small>Możesz z ręki dodawać punkty.</small></span>
      <button type="button" class="pilot-tip__btn pilot-tip__btn--main" data-pilot-tip="show">Połącz pilota</button>
      <button type="button" class="pilot-tip__btn" data-pilot-tip="later">Nie teraz</button>`;
    document.body.appendChild(tip);
    placeTip(tip, inMatch);
  }
  /* ---------- v472: opaska straciła guziki (inna muzyka, rozmowa, odświeżenie strony) ---------- */
  let lostAt = 0, retakes = 0, okSince = 0;
  const RETAKE_MS = [1500, 6000, 20000];
  function offerLost() {
    if (typeof matches === 'undefined') return;
    const el = document.getElementById('pilot-lost'), lost = wanted && blocked && !unsure() && !probing && !resting(); // po meczu nie odbieramy guzików muzyce, którą ktoś włączył
    if (!lost) lostAt = 0; else if (!lostAt) lostAt = Date.now();
    // Pierwszeństwa dźwięku na stałe nie da się dostać: Android oddaje go temu, kto zaczął grać ostatni (np. aparat, film, rozmowa).
    // Dlatego odbieramy go z powrotem, także w tle: po 1,5 s, potem po 6 i 20 s. Kto dalej gra, robi to celowo i mu nie przerywamy;
    // powrót do aplikacji próbuje od nowa.
    if (running()) { okSince ||= Date.now(); if (Date.now() - okSince > 60000) retakes = 0; } else okSince = 0;
    if (lost && retakes < RETAKE_MS.length && Date.now() - lostAt > RETAKE_MS[retakes]) { retakes++; lostAt = Date.now(); blocked = false; sync(); return; }
    if (!lost) {
      // wróciło: krótkie potwierdzenie i okienko znika samo
      if (el && !el.dataset.done && wanted && !heard) el.remove(); // nigdy nie dała sygnału, więc nie ma czego potwierdzać
      else if (el && !el.dataset.done && wanted && running()) {
        el.dataset.done = '1';
        el.classList.add('pilot-tip--done');
        playConnected();
        const now = currentMatch(); // v490: w rozgrzewce i przerwie nie ma jeszcze czego liczyć
        el.innerHTML = `<span class="pilot-tip__icon">${ICON}</span><span class="pilot-tip__text"><strong>Połączono ponownie</strong>${now && canScoreMatch(now) ? '<small>Możesz dalej liczyć punkty z ręki.</small>' : ''}</span>`;
        setTimeout(() => el.remove(), 3000);
      } else if (el && !el.dataset.done && !wanted) el.remove();
      return;
    }
    if (document.hidden) return; // okienko dopiero, gdy ktoś patrzy
    if (document.querySelector('#app-confirm, #app-alert, #app-tour, #score-pick, .pick-dialog, #court-alarm, .serve-picker-layer, .roster-rotation-layer') || isServePickerTransitioning()) { if (el) el.hidden = true; return; }
    if (el && !el.dataset.done) { el.hidden = false; return; }
    el?.remove();
    closeTip();
    const tip = document.createElement('div');
    tip.id = 'pilot-lost';
    tip.className = 'pilot-tip pilot-tip--lost';
    tip.setAttribute('role', 'status');
    tip.innerHTML = `<span class="pilot-tip__icon">${ICON_OFF}</span><span class="pilot-tip__text"><strong>Opaska rozłączona</strong><small>Inny dźwięk w telefonie przejął jej guziki.</small></span>
      <button type="button" class="pilot-tip__btn pilot-tip__btn--main" data-pilot-lost="back">Połącz ponownie</button>
      <button type="button" class="pilot-tip__btn" data-pilot-lost="off">Wyłącz</button>`;
    document.body.appendChild(tip);
    placeTip(tip, !setPlayOpen && !!document.querySelector('.match-page'));
  }
  setInterval(offerLost, 700);
  document.addEventListener('visibilitychange', () => { // powrót np. z aparatu: opaska wraca od razu
    if (document.hidden || !wanted || probing || resting()) return;
    retakes = 0;
    if (blocked || matchId != null && !running()) { blocked = false; sync(); }
  });
  document.addEventListener('pointerup', e => { // przed ogólnym „dotknięcie wznawia”, bo „Wyłącz” ma nie wznawiać
    if (!e.target.closest?.('[data-pilot-lost="off"]') || !wanted) return;
    e.stopImmediatePropagation();
    toggle(matches.find(x => x.id === (matchId ?? linked)) || null);
  }, true);
  document.addEventListener('click', e => {
    const what = e.target.closest?.('[data-pilot-tip]')?.dataset.pilotTip;
    if (!what) return;
    closeTip();
    if (what === 'show') {
      const m = matches.find(x => x.id === openMatchId);
      if (!usable(m) || !requireMatchScore(m)) return;
      if (!userSession.pilotNoHelp || wanted) void openDialog(m);
      else { toggle(m); void probe(m); }
    }
  });
  setInterval(offerTip, 1200);
  /** v476: opaska tylko w meczu na żywo. Gdy mecz skończy się na innym urządzeniu, ikonka znika od razu. */
  setInterval(() => {
    const all = document.querySelectorAll('[data-action="pilot"]');
    if (!all.length || typeof matches === 'undefined') return;
    const off = !usable(matches.find(x => x.id === openMatchId));
    all.forEach(b => { if (b.hidden !== off) b.hidden = off; });
  }, 500);
  window.addEventListener('resize', () => setTimeout(() => { // obrót telefonu
    const tip = document.getElementById('pilot-tip');
    if (tip) placeTip(tip, tip.dataset.view === 'match');
  }, 120));

  window.BadmintonPilot = { autoLink, awake: () => wanted && matchId != null && running(),
    sync: () => { if (wanted) sync(); }, // zmiana z innego telefonu: napis na opasce od razu
    icon: ICON,
    keyIcon: k => KEY_ICONS[k] || '',
    /** Guzik „punkt dla nas / zatwierdź” działającej opaski, do pokazania na dodatkowym ekranie. */
    startKey: () => wanted && !blocked && heard ? KEYS.find(k => keyMap()[k] === 'me') : '',
    /** v516: stan opaski na listę ekranu: ok = działa, wait = czeka na pierwszy guzik (gdy ktoś sam ją połączył; przejętej przez aplikację nie zgłaszamy, dopóki nie da sygnału), lost = telefon stracił guziki; '' = niepołączona. */
    state: () => !wanted || unsure() || blocked && resting() ? '' : blocked ? 'lost' : heard ? 'ok' : 'wait',
    pressAt: () => pressAt,
    cardOpen: () => cardOpen,
    profileCard,
    button: m => supported() && !window.BadmintonDesk?.on() && (!m || mayUse(m)) ? `<button class="set-play__tool set-play__tool--pilot${wanted ? ' set-play__tool--on' : ''}${wanted && (blocked || !heard) ? ' set-play__tool--wait' : ''}" data-action="pilot" type="button" aria-pressed="${wanted}" aria-label="${label()}">${ICON}</button>` : '',
    /** Górny pasek meczu: łączenie przed pierwszym setem i między setami. */
    matchButton: m => usable(m) && !isMatchEditMode(m) && !window.BadmintonScreen?.active() ? window.BadmintonPilot.button(m) : '',
  };
})();
