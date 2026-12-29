/*
 * v455: natychmiastowe punkty. Zapis całej ligi trwa około sekundy, więc zmiana w meczu leci też osobno,
 * małą wiadomością na żywo (kanał `mecz-ID`, bez zapisu w bazie) do każdego, kto ma ten mecz na ekranie, także kibica i tabletu.
 * Baza dalej jest źródłem prawdy: jeśli w 20 s nie potwierdzi zmiany, urządzenie wraca do stanu z chmury.
 * Online ma pierwszeństwo: punkt dodany bez internetu do starego wyniku przepada, jeśli mecz w tym czasie zmienił się w chmurze (cloudWins).
 * Pilnuje też, żeby własny punkt nie przepadł, gdy ktoś w tej samej chwili zapisał ligę bez niego (hasLostEdits).
 */
(() => {
  const CONFIRM_MS = 20000, OWN_MS = 10 * 60 * 1000, OFFLINE_MS = 8000, PENDING_KEY = 'badminton-unsent-matches';
  const FIELDS = ['sets', 'scoreA', 'scoreB', 'liveSet', 'serveDuel', 'matchClock', 'matchTiming', 'warmupStartedAt', 'courtAlarm', 'courtSwap'];
  const own = new Map(); // mecz → ostatnia własna zmiana
  // mecz → { base: wersja, od której zaczęliśmy, since: kiedy, at: ostatnia zmiana }, dopóki chmura tego nie ma
  let pending = {};
  try { pending = JSON.parse(localStorage.getItem(PENDING_KEY) || '{}') || {}; } catch (_) {}
  function savePending() { try { localStorage.setItem(PENDING_KEY, JSON.stringify(pending)); } catch (_) {} }
  function openEdit(id) {
    const p = pending[id];
    if (p && BadmintonCloud.cachedMatchAt?.(id) >= p.at) { delete pending[id]; savePending(); return null; }
    return p || null;
  }

  /** Nasza wersja powstała bez internetu na starym stanie, a mecz w chmurze poszedł dalej. */
  function isStale(local, remote) {
    const p = local && remote && pending[local.id], rT = remote?.updatedAt || 0;
    return !!p && local.updatedAt === p.at && rT > p.base && rT < p.at && Date.now() - p.since >= OFFLINE_MS;
  }
  const hasStaleEdits = payload => Object.keys(pending).some(id => isStale(matches.find(x => Number(x.id) === Number(id)), payload?.matches?.find(x => Number(x.id) === Number(id))));
  /** true = zostaje wersja z chmury. */
  function cloudWins(local, remote) {
    const p = pending[local.id];
    if (!p) return false;
    const stale = isStale(local, remote);
    if (!stale && (remote.updatedAt || 0) < p.at) return false;
    delete pending[local.id];
    savePending();
    if (!stale) return false; // chmura ma już naszą albo nowszą wersję
    own.delete(Number(local.id));
    setTimeout(() => showToast('Wynik zmienił się w tym czasie na innym urządzeniu. Zostaje wersja z internetu.', 'warn'), 300);
    return true;
  }

  let link = null, retryAt = 0, sendTimer = 0;

  function liveMatch() {
    if (typeof matches === 'undefined') return null; // wolny start: app.js jeszcze się wczytuje
    const ok = m => m && m.status === 'active' && !isMatchArchive(m);
    const open = matches.find(x => x.id === openMatchId);
    if (ok(open)) return open;
    return matches.find(m => ok(m) && hasActiveLiveSet(m) && isMatchParticipant(m)) || null;
  }

  function close() {
    if (link) BadmintonCloud.closeLiveChannel(link.ch);
    link = null;
  }

  function keep() {
    if (typeof BadmintonCloud === 'undefined' || !BadmintonCloud.openLiveChannel || authBootstrapPending) return;
    // v508: z opaską telefon pracuje dalej z zablokowanym ekranem, więc po zerwaniu łączy się ponownie
    const id = navigator.onLine && (document.visibilityState !== 'hidden' || window.BadmintonPilot?.awake()) ? liveMatch()?.id ?? null : link?.id ?? null;
    if (link && (link.id !== id || !navigator.onLine)) close();
    if (id == null || link || !navigator.onLine || Date.now() < retryAt) return;
    const ch = BadmintonCloud.openLiveChannel(`mecz-${id}`, { broadcast: { self: false } });
    if (!ch) return;
    const mine = link = { id, ch, on: false };
    ch.on('broadcast', { event: 'm' }, x => receive(x.payload));
    ch.on('broadcast', { event: 'fan' }, x => { if (link === mine) window.BadmintonFan?.receive(id, x.payload); });
    ch.on('broadcast', { event: 'draw' }, x => { if (link === mine) showDraw(id, x.payload); });
    ch.subscribe(status => {
      if (link !== mine) return;
      if (status === 'SUBSCRIBED') {
        mine.on = true;
        void BadmintonCloud.catchUp?.(); // to, co przyszło przed połączeniem
      } else { retryAt = Date.now() + 5000; close(); }
    });
  }

  /** Każda zmiana meczu na tym urządzeniu (woła touchMatchUpdated). */
  function touched(m, before = 0) {
    if (!m?.id) return;
    if (m.status === 'active' || pending[m.id]) {
      const p = openEdit(m.id);
      pending[m.id] = { base: p ? p.base : Math.ceil(before), since: p ? p.since : Date.now(), at: m.updatedAt };
      const ids = Object.keys(pending);
      if (ids.length > 30) delete pending[ids[0]];
      savePending();
    }
    own.set(Number(m.id), m.updatedAt);
    if (own.size > 40) own.delete(own.keys().next().value);
    if (!link?.on || Number(link.id) !== Number(m.id)) return;
    clearTimeout(sendTimer);
    sendTimer = setTimeout(() => { // po dokończeniu całej zmiany
      const now = matches.find(x => Number(x.id) === Number(m.id));
      if (!now || now.status !== 'active' || !link?.on || Number(link.id) !== Number(now.id)) return;
      const d = { id: now.id, u: now.updatedAt };
      for (const k of FIELDS) d[k] = now[k] ?? null;
      d.names = { A: now.teamMeta?.A?.name || '', B: now.teamMeta?.B?.name || '' };
      try { void link.ch.send({ type: 'broadcast', event: 'm', payload: d }); } catch (_) {} // baza i tak dostanie zmianę zwykłą drogą
    }, 0);
  }

  const num = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
  // kanał jest otwarty dla każdego z linkiem, więc teksty stamtąd nie mogą nieść znaczników strony
  const plain = v => typeof v === 'string' ? !/[<>]/.test(v) : !v || typeof v !== 'object' || Object.values(v).every(plain);
  function valid(d) {
    return d && plain(d) && Number.isFinite(d.u) && d.u < Date.now() + 864e5 && Array.isArray(d.sets) && d.sets.length < 60
      && d.sets.every(s => s && num(s.n, 99) && num(s.scoreA ?? 0, 99) && num(s.scoreB ?? 0, 99))
      && num(d.scoreA ?? 0, 99) && num(d.scoreB ?? 0, 99)
      && (d.liveSet === null || (d.liveSet && num(d.liveSet.n, 99) && num(d.liveSet.scoreA ?? 0, 99) && num(d.liveSet.scoreB ?? 0, 99)));
  }

  function put(id, next) {
    const i = matches.findIndex(x => Number(x.id) === Number(id));
    if (i < 0) return;
    const before = captureMatchSyncSnapshot();
    BadmintonCloud.keepClean(() => { matches[i] = next(matches[i]); });
    if (before && Number(openMatchId) === Number(id)) {
      pendingRemoteMatchUi = mergeRemoteMatchUi(pendingRemoteMatchUi, reconcileRemoteMatchView(before, matches[i]));
    }
    applyLeagueStateUiFromCloud();
    window.BadmintonPilot?.sync();
  }

  function receive(d) {
    const m = d && matches.find(x => Number(x.id) === Number(d.id));
    if (!m || m.status !== 'active' || !valid(d) || d.u <= (m.updatedAt || 0)) return;
    put(d.id, cur => {
      // wiadomość nie niesie całego meczu (np. nazwy drużyny, sędziego), więc jest o ułamek starsza od pełnego zapisu z bazy,
      // który przyjdzie za chwilę z tym samym czasem i uzupełni resztę
      const remote = { ...cur, updatedAt: d.u - 0.5 };
      for (const k of FIELDS) if (d[k] == null) delete remote[k]; else remote[k] = d[k];
      for (const s of ['A', 'B']) {
        const name = clampPlayerOrTeamName(String(d.names?.[s] || ''));
        if (name && cur.teamMeta?.[s] && name !== cur.teamMeta[s].name) remote.teamMeta = { ...(remote.teamMeta || {}), [s]: { ...cur.teamMeta[s], name } };
      }
      return mergeMatchByUpdatedAt(cur, remote);
    });
    setTimeout(() => {
      const now = matches.find(x => Number(x.id) === Number(d.id)), cloud = BadmintonCloud.cachedMatch(d.id);
      if (!now || !cloud || now.updatedAt !== d.u - 0.5 || (cloud.updatedAt || 0) >= d.u || !navigator.onLine) return;
      put(d.id, () => cloud);
    }, CONFIRM_MS);
  }

  /** Czy w chmurze brakuje zmiany zrobionej tutaj (ktoś zapisał ligę w tej samej chwili). */
  function hasLostEdits(payload) {
    const lost = (payload?.matches || []).some(c => {
      const at = own.get(Number(c.id));
      if (!at || Date.now() - at > OWN_MS || (c.updatedAt || 0) >= at) return false;
      const m = matches.find(x => Number(x.id) === Number(c.id));
      return !!m && m.updatedAt === at;
    });
    if (lost) window.BadmintonScreen?.resend();
    return lost;
  }

  /* ---------- jedna wymiana = jeden punkt, kto by go nie kliknął ----------
     Między dwoma prawdziwymi punktami mija zwykle kilkanaście sekund (lotka wraca do serwującego i jest następna wymiana).
     Opaska: każdy punkt dla którejkolwiek strony, od kogokolwiek (także tej samej osoby), przez 5 s od policzonego to ta sama wymiana.
     Każdy dodany punkt włącza blokadę na nowo, a cofnięcie kasuje ją dla wszystkich.
     Cofnięcie: przez 5 s od innej osoby, 2 s własne. Plus na ekranie i w telefonie: chroni tylko przed punktem dodanym właśnie gdzie indziej. */
  const RALLY = { band: 5000, undo: { theirs: 5000, mine: 2000 }, screen: 4000 };
  let mark = null, lastPt = null, lastUndo = null;
  let began = null; // { id, n, at }: set, który ruszył na naszych oczach i nie ma jeszcze żadnego punktu
  function look(m, mine = false) {
    const ls = m?.liveSet;
    if (!ls) { mark = began = null; return; }
    const now = { id: m.id, n: ls.n, A: ls.scoreA || 0, B: ls.scoreB || 0 };
    if (mark && mark.id === now.id && mark.n === now.n) {
      const dA = now.A - mark.A, dB = now.B - mark.B, at = Date.now();
      if (dA || dB) began = null;
      if (dA > 0 || dB > 0) { lastPt = { side: dB > 0 ? 'B' : 'A', at, mine }; lastUndo = null; }
      else if (dA < 0 || dB < 0) { lastUndo = { side: dB < 0 ? 'B' : 'A', at, mine }; lastPt = null; }
    } else {
      lastPt = lastUndo = null;
      began = !now.A && !now.B ? { id: now.id, n: now.n, at: Date.now() } : null;
    }
    mark = now;
  }
  /** Czy to kliknięcie dotyczy wymiany, która już jest policzona. what: 'A' | 'B' | 'undo', from: 'band' | 'screen' */
  function repeated(m, what, from) {
    look(m);
    const now = Date.now();
    if (what === 'undo') {
      if (!lastUndo) return false;
      if (from === 'screen') return !lastUndo.mine && now - lastUndo.at < RALLY.screen;
      return now - lastUndo.at < (lastUndo.mine ? RALLY.undo.mine : RALLY.undo.theirs);
    }
    if (!lastPt) return false;
    if (from === 'screen') return !lastPt.mine && lastPt.side === what && now - lastPt.at < RALLY.screen;
    return now - lastPt.at < RALLY.band;
  }
  setInterval(() => { const m = liveMatch(); if (m) look(m); }, 250);
  /** v466: przez pierwsze 5 s seta opaska nie dodaje punktu, bo to spóźnione „zacznij set” od kogoś innego. */
  const justBegan = m => { look(m); return !!began && Date.now() - began.at < RALLY.band; };
  /** Set bez żadnego punktu, zaczęty przed chwilą: „cofnij” na opasce może go jeszcze anulować. */
  const canCancelStart = m => { look(m); return !!began && began.n > 1 && Date.now() - began.at < 60000; };
  window.BadmintonRally = { look, repeated, justBegan, canCancelStart, sincePoint: () => lastPt ? Date.now() - lastPt.at : Infinity };

  /* ---------- v490: „Kto serwuje?” u pozostałych ----------
     Serwis losuje albo wybiera ten, kto zaczął set. Reszta widzi to samo okno bez guzików, z tym samym losowaniem. */
  let watch = null, hidden = '';
  const duelKey = m => `${m.id}/${m.serveDuel?.startedAt || ''}`;
  function say(m, event, payload) {
    if (link?.on && Number(link.id) === Number(m.id)) { try { void link.ch.send({ type: 'broadcast', event, payload }); } catch (_) {} }
  }
  const sendDraw = (m, draw) => say(m, 'draw', draw);
  function closeWatch(now) {
    if (!watch) return;
    const el = watch.el;
    watch = null;
    el.classList.add('serve-watch--out');
    setTimeout(() => el.remove(), now ? 0 : 320);
  }
  function paintWatch() {
    if (typeof matches === 'undefined') return;
    const m = matches.find(x => x.id === openMatchId);
    const want = !!m && m.status === 'active' && isServeDuelActive(m) && !hasActiveLiveSet(m) && !canShowServePicker(m) && !isServeDuelStarter(m)
      && !isServePickerTransitioning() && hidden !== duelKey(m) && !document.querySelector('#app-confirm, #app-alert, #app-tour, .roster-rotation-layer');
    if (!want) { closeWatch(); return; }
    if (watch?.key === duelKey(m)) return;
    closeWatch(true);
    const who = getPlayerName(m.serveDuel.startedByPlayerId, m), el = document.createElement('div');
    const side = s => `<div class="serve-picker__choice" data-side="${s}">${renderSideAvatars(m, s, 'avatar-sm')}<span class="serve-picker__name">${escAttr(formatTeam(s === 'A' ? m.teamA : m.teamB, getTeamMeta(m, s), m))}</span></div>`;
    el.className = 'serve-watch';
    el.setAttribute('role', 'status');
    el.innerHTML = `<div class="serve-watch__panel"><button class="serve-watch__close" data-serve-watch type="button" aria-label="Zamknij">${CLOSE_ICON}</button>
      <h3 class="serve-picker__title">Kto serwuje?</h3><p class="serve-picker__hint">${m.serveDuel.startedByPlayerId && getPlayer(m.serveDuel.startedByPlayerId) ? `Losuje <b>${escAttr(who)}</b>. Set otworzy się sam.` : 'Trwa losowanie. Set otworzy się sam.'}</p>
      <div class="serve-picker__choices">${side('A')}${side('B')}</div></div>`;
    document.body.appendChild(el);
    watch = { key: duelKey(m), id: m.id, el };
  }
  function showDraw(id, d) {
    if (!['A', 'B'].includes(d?.side) || !['A', 'B'].includes(d.start) || !Number.isInteger(d.steps) || d.steps < 0 || d.steps > 40) return;
    receiveServeDraw(id, d); // v509: urządzenie, które też mogło losować
    if (!watch || Number(watch.id) !== Number(id)) return;
    const mine = watch, all = [...watch.el.querySelectorAll('.serve-picker__choice')];
    runServeDraw(all, d.start, d.steps, () => watch === mine, () => all.forEach(b => {
      if (b.dataset.side !== d.side) return;
      b.classList.add('serve-picker__choice--selected', 'serve-picker__choice--confirm', 'serve-watch__won');
      b.insertAdjacentHTML('afterbegin', `<span class="serve-picker__shuttle-confirm">${renderShuttleIcon(22, 'shuttle-icon serve-picker__shuttle-confirm-icon')}</span>`);
    }));
  }
  document.addEventListener('click', e => {
    if (!watch || !(e.target.closest?.('[data-serve-watch]') || e.target === watch.el)) return;
    hidden = watch.key;
    closeWatch();
  });
  setInterval(paintWatch, 300);

  setInterval(keep, 700);
  window.addEventListener('offline', close);
  window.BadmintonLive = { say, sendDraw, touched, hasLostEdits, hasStaleEdits, cloudWins };
})();
