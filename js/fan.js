/*
 * v494: tryb kibica. Kibic to ktoś, kto patrzy na trwający mecz, ale w nim nie gra i nie sędziuje: z linku, z guzika „Kibicuj”,
 * z powiadomienia od bliskiej osoby albo z telewizora w domu (…/kibic). Słyszy dźwięki meczu i wysyła reakcje.
 * Reakcje lecą kanałem na żywo meczu (js/live.js), nigdzie się nie zapisują i nie trafiają do powiadomień.
 * Kto wszedł z linku bez konta, jest tylko w tym meczu (jak sędzia); resztę aplikacji dostaje po jego końcu.
 */
(() => {
  const KINDS = ['👏', '🔥', '😱', '😢', '💪', '❤️'], LABELS = ['Brawa', 'Ogień', 'Zaskoczenie', 'Smutek', 'Siła', 'Serce'];
  const KEY = 'badminton-fan', LINK_KEY = 'badminton-fan-link', NAME_KEY = 'badminton-fan-name', SOUND_KEY = 'badminton-fan-sound', MUTE_KEY = 'badminton-fan-mute', TV_KEY = 'badminton-fan-tv', TIP_KEY = 'badminton-fan-tip';
  const KEEP_MS = 12 * 3600000, SOUND_GAP_MS = 3000, SEND_MS = 280;
  const read = (store, key) => { try { return store.getItem(key); } catch (_) { return null; } };
  const write = (store, key, v) => { try { if (v == null) store.removeItem(key); else store.setItem(key, v); } catch (_) {} };
  const json = (store, key) => { try { return JSON.parse(read(store, key) || 'null'); } catch (_) { return null; } };
  const ready = () => typeof matches !== 'undefined' && typeof authBootstrapPending !== 'undefined' && !authBootstrapPending;
  const plain = (s, n = 20) => String(s || '').replace(/[<>\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);

  const q = new URLSearchParams(location.search);
  if (q.get('kibic')) { write(sessionStorage, TV_KEY, '1'); write(sessionStorage, 'badminton-app-role', 'spectator'); history.replaceState({}, document.title, location.pathname); }
  const onTv = () => read(sessionStorage, TV_KEY) === '1';

  /* ---------- kto kibicuje ---------- */
  let state = json(localStorage, KEY); // { id: mecz, at }
  if (state && !(Date.now() - state.at < KEEP_MS)) state = null;
  const seriesOf = m => resolveMatchSeriesId(m) ?? Number(m.id);
  function start(id) { state = { id: Number(id), at: Date.now() }; write(localStorage, KEY, JSON.stringify(state)); }
  function stop() { state = null; write(localStorage, KEY, null); }
  const linkOnly = () => !userSession.loggedIn && read(sessionStorage, LINK_KEY) === '1' && !!getWatchSession();
  const release = () => write(sessionStorage, LINK_KEY, null);
  function isFan(m) {
    if (!m || isMatchArchive(m) || isMatchParticipant(m) || isMatchRefereeMode(m) || isHallHelper(m)) return false; // v510: kto jest na hali, może liczyć punkty
    if (window.BadmintonScreen?.active()) return BadmintonScreen.fan();
    if (isSpectatorMode()) return true;
    const mine = state && matches.find(x => Number(x.id) === state.id);
    return !!state && (state.id === Number(m.id) || !!mine && seriesOf(mine) === seriesOf(m));
  }
  const current = () => ready() ? matches.find(x => x.id === openMatchId) : null;

  function enter(m) {
    start(m.id);
    if (hasActiveLiveSet(m)) resumeLiveSetView(); else render();
    showToast('Kibicujesz! Wysyłaj reakcje zawodnikom.', 'success');
    paint();
  }

  /** Seria debla to dla kibica jedna całość: po zmianie składów sam przechodzi do następnej gry. */
  const nextInSeries = m => matches.filter(x => x.status === 'active' && x.id !== m.id && !isMatchArchive(x) && (x.createdAt || 0) >= (m.createdAt || 0) && seriesOf(x) === seriesOf(m))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] || null;
  function follow() {
    const m = current();
    if (!m || m.status !== 'finished' || window.BadmintonScreen?.active() || !isFan(m) || Date.now() - (m.finishedAt || 0) > 30 * 60000) return;
    const next = nextInSeries(m);
    if (!next) return;
    if (state) start(next.id);
    openMatch(next.id);
    showToast(`Kolejna gra: ${formatTeam(next.teamA, getTeamMeta(next, 'A'), next)} vs ${formatTeam(next.teamB, getTeamMeta(next, 'B'), next)}`, 'info');
  }

  /* ---------- dźwięki meczu u kibica (na telewizorze gra je js/screen.js) ---------- */
  const soundOn = () => read(localStorage, SOUND_KEY) !== '0';
  let was = null;
  function listen(m) {
    if (window.BadmintonScreen?.active()) { was = null; return; }
    const live = m && hasActiveLiveSet(m), now = m ? { id: m.id, st: m.status, n: live ? m.liveSet.n : 0, a: live ? m.liveSet.scoreA || 0 : 0, b: live ? m.liveSet.scoreB || 0 : 0, c: live ? m.liveSet.clearedAt || 0 : 0 } : null;
    const old = was;
    was = now;
    if (!old || !now || old.id !== now.id || !isFan(m) || !soundOn()) return;
    if (old.st === 'active' && now.st === 'finished') { if (!m.notifyDeferred || m.nextLineup) sfx('whistleDouble'); }
    else if (old.n && !now.n) sfx('whistleShort');
    else if (now.n && old.n !== now.n) { sfx('whistle'); sfx('shuttle', { delay: 0.7 }); }
    else if (now.a + now.b > old.a + old.b) {
      sfx('point', { alt: now.b > old.b });
      if (getSetShuttleSides(m, now.a, now.b).length) setTimeout(() => sfx('setPoint'), 250);
    } else if (!(now.a + now.b) && old.a + old.b && (now.c !== old.c || old.a + old.b > 1)) sfx('clearScore');
    else if (now.a + now.b < old.a + old.b) sfx('undo');
  }

  /* ---------- reakcje: wysyłanie ---------- */
  const fanId = (() => { let id = read(localStorage, 'badminton-fan-id'); if (!/^[a-z0-9]{8,16}$/.test(id || '')) { id = Math.random().toString(36).slice(2, 12).padEnd(8, '0'); write(localStorage, 'badminton-fan-id', id); } return id; })();
  const myName = () => plain((userSession.loggedIn && getCurrentPlayer()?.displayName) || read(localStorage, NAME_KEY));
  let batch = null;
  function react(k) {
    const m = current();
    if (!m || !isFan(m) || m.status !== 'active') return;
    if (!myName()) { askName(); return; } // bez imienia nic nie leci
    floatUp(k, 1);
    playReaction(k);
    window.BadmintonSounds?.vibrate(12);
    if (batch && batch.k !== k) flush();
    if (batch) batch.c += 1;
    else batch = { k, c: 1, m, timer: setTimeout(flush, SEND_MS) };
    openedAt = Date.now();
  }
  function flush() {
    if (!batch) return;
    const { k, c, m, timer } = batch;
    clearTimeout(timer);
    batch = null;
    window.BadmintonLive?.say(m, 'fan', { k, c: Math.min(c, 8), n: myName(), f: fanId });
  }

  /* ---------- reakcje: odbieranie ---------- */
  const mutes = () => json(localStorage, MUTE_KEY) || [];
  const heardFrom = new Map(); // kibic → [czasy], żeby nikt nie zalał ekranu
  function receive(id, d) {
    const m = current() || matches.find(x => Number(x.id) === Number(id));
    if (!m || Number(m.id) !== Number(id) || isMatchRefereeMode(m)) return; // sędzia reakcji nie widzi
    if (!Number.isInteger(d?.k) || d.k < 0 || d.k >= KINDS.length || !Number.isInteger(d.c) || d.c < 1 || !/^[a-z0-9]{8,16}$/.test(d.f || '')) return;
    if (window.BadmintonSounds?.getSettings().fan === false || mutes().includes(d.f)) return;
    const now = Date.now(), list = (heardFrom.get(d.f) || []).filter(t => now - t < 5000);
    if (list.length >= 25) return;
    list.push(now);
    heardFrom.set(d.f, list);
    if (heardFrom.size > 60) heardFrom.delete(heardFrom.keys().next().value);
    floatUp(d.k, Math.min(d.c, 8));
    playReaction(d.k);
    chip(d.f, plain(d.n), d.k);
  }

  let soundAt = 0;
  function playReaction(k) {
    if (Date.now() - soundAt < SOUND_GAP_MS || (isFan(current()) && !soundOn())) return;
    soundAt = Date.now();
    sfx(`fan${k}`);
  }
  function layer() {
    let el = document.getElementById('fan-float');
    if (!el) {
      el = document.createElement('div');
      el.id = 'fan-float';
      el.innerHTML = '<div class="fan-float__sky" aria-hidden="true"></div><div class="fan-float__chips" role="status"></div>';
      document.body.appendChild(el);
    }
    return el;
  }
  function floatUp(k, n) {
    if (document.hidden) return;
    const sky = layer().firstElementChild;
    for (let i = 0; i < n * 2 && sky.childElementCount < 44; i++) {
      const e = document.createElement('span');
      e.textContent = KINDS[k];
      // przy brzegach, żeby środek (wynik i plusy) był czytelny
      const side = Math.random() < 0.5 ? 2 + Math.random() * 22 : 74 + Math.random() * 20;
      e.style.cssText = `left:${side}%;--dx:${Math.round(Math.random() * 60 - 30)}px;--s:${(0.75 + Math.random() * 0.75).toFixed(2)};animation-duration:${(1.9 + Math.random() * 1.1).toFixed(2)}s;animation-delay:${(i * 0.09).toFixed(2)}s`;
      e.addEventListener('animationend', () => e.remove());
      sky.appendChild(e);
    }
  }
  function chip(f, name, k) {
    const box = layer().lastElementChild;
    let el = [...box.children].find(x => x.dataset.f === f);
    if (!el) {
      if (box.childElementCount >= 3) box.firstElementChild.remove();
      el = document.createElement('button');
      el.type = 'button';
      el.dataset.f = f;
      el.innerHTML = '<i></i><span></span>';
      box.appendChild(el);
    }
    el.className = `fan-chip fan-chip--${k}`;
    el.dataset.name = name;
    el.querySelector('i').textContent = KINDS[k];
    el.querySelector('span').textContent = name ? `Kibic: ${name}` : 'Kibic';
    clearTimeout(Number(el.dataset.t));
    el.dataset.t = String(setTimeout(() => { el.classList.add('fan-chip--out'); setTimeout(() => el.remove(), 260); }, 3600));
  }

  /* ---------- pasek kibica ---------- */
  const line = d => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICON = line('<path d="M6 21V3.5M6 4.5l13 4.6L6 13.8"/>'); // chorągiewka: kibicowanie
  const SMILE = line('<circle cx="12" cy="12" r="9"/><path d="M8 14.2a4.8 4.8 0 008 0M9 9.4h.01M15 9.4h.01"/>'); // buźka: reakcje
  const SOUND = on => line(`<path d="M11 5L6 9H3v6h3l5 4z"/>${on ? '<path d="M15.5 8.5a5 5 0 010 7M18.6 5.4a9 9 0 010 13.2"/>' : '<path d="M16 9.5l5 5M21 9.5l-5 5"/>'}`);
  const TVICON = line('<rect x="2" y="4.5" width="20" height="13" rx="2"/><path d="M8 21h8"/>');
  const LINKICON = line('<path d="M10 14a4.5 4.5 0 006.4 0l3-3A4.5 4.5 0 0013 4.6l-1 1M14 10a4.5 4.5 0 00-6.4 0l-3 3A4.5 4.5 0 0011 19.4l1-1"/>');
  const PEN = line('<path d="M4 20h4L19 9l-4-4L4 16z"/>');
  let open = false, openedAt = 0, key = '';
  const busy = () => !!document.querySelector('#app-confirm, #app-alert, #app-tour, .serve-watch, .pick-dialog, #install-sheet, .confirm-sheet, #fan-invite, #fan-ways, #fan-who, #fan-send, #fan-tv, #screen-gone') || profileOpen || notifCenterOpen || rolePickerOpen || matchInfoOpen;
  function paint() {
    if (!ready()) return;
    const m = current(), fan = !!m && isFan(m) && currentTab === 'matches' && !openPlayerId;
    const live = fan && m.status === 'active' && !isMatchEditMode(m);
    const ended = fan && m.status === 'finished' && !m.notifyDeferred && !window.BadmintonScreen?.active() && (linkOnly() || !!state && Number(m.id) === state.id);
    document.documentElement.classList.toggle('fan-link', linkOnly());
    document.documentElement.classList.toggle('fan-on', live || ended);
    let bar = document.getElementById('fan-bar');
    if (!live && !ended) { bar?.remove(); key = ''; open = false; return; }
    if (live && !myName() && !busy()) { askName(); return; } // askName samo rysuje pasek
    if (open && Date.now() - openedAt > 7000) open = false;
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'fan-bar';
      document.body.appendChild(bar);
      key = '';
    }
    bar.hidden = busy();
    const named = !userSession.loggedIn, tv = !!window.BadmintonScreen?.active(), cast = !tv && setPlayOpen, now = [live, open, soundOn(), named && myName(), tv, cast].join('|');
    if (now === key) return;
    key = now;
    const at = bar.contains(document.activeElement) ? document.activeElement.dataset.fan || 'open' : '';
    bar.className = `fan-bar${open && live ? ' fan-bar--open' : ''}`;
    bar.innerHTML = ended ? '<button type="button" class="fan-bar__main" data-fan="close">Zamknij mecz</button>'
      : open ? `<div class="fan-bar__row" role="group" aria-label="Reakcje">${KINDS.map((x, i) => `<button type="button" data-fan-kind="${i}" aria-label="${LABELS[i]}">${x}</button>`).join('')}</div>`
        : `<div class="fan-bar__foot">
          <button type="button" class="fan-bar__side" data-fan="sound" aria-pressed="${soundOn()}" aria-label="Dźwięki meczu: ${soundOn() ? 'włączone' : 'wyłączone'}">${SOUND(soundOn())}</button>
          <button type="button" class="fan-bar__main" data-fan="open" aria-expanded="false">${SMILE}<span>Zareaguj</span></button>
          ${named ? `<button type="button" class="fan-bar__side" data-fan="name" aria-label="Twoje imię: ${escAttr(myName() || 'brak')}">${PEN}</button>` : ''}${cast ? `<button type="button" class="fan-bar__side" data-fan="tv" aria-label="Kibicuj na telewizorze">${TVICON}</button>` : ''}
        </div>`;
    if (at) (bar.querySelector(open ? '[data-fan-kind]' : `[data-fan="${at}"]`) || bar.querySelector('button'))?.focus({ preventScroll: true }); // pilot zostaje na pasku
  }

  /* ---------- v496: imię kibica, zanim wyśle pierwszą reakcję ---------- */
  const setName = v => write(localStorage, NAME_KEY, plain(v) || null);
  const field = id => `<input class="profile-card__input" id="${id}" type="text" maxlength="20" autocomplete="given-name" enterkeyhint="done" data-tv-text placeholder="np. Ola" aria-label="Twoje imię" value="${escAttr(myName())}">`;
  let afterName = null;
  const closeName = () => { document.getElementById('fan-who')?.remove(); afterName = null; };
  /** Osobny widok na cały ekran, taki sam na telefonie i telewizorze. Kto ma konto, nigdy go nie widzi. */
  function askName(after = null) {
    closeName();
    afterName = after;
    open = false;
    const el = document.createElement('div');
    el.id = 'fan-who';
    el.className = 'screen-off fan-who';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Twoje imię');
    el.innerHTML = `<div class="fan-who__in"><span class="fan-who__pic">${ICON}</span><h1>Jak masz na imię?</h1><p>Zawodnicy zobaczą je przy Twoich reakcjach.</p>${field('fan-name')}
      <button type="button" class="btn btn--primary" data-fan="name-ok">Kibicuję</button></div>`;
    document.body.appendChild(el);
    document.getElementById('fan-name').focus({ preventScroll: true });
    paint();
  }
  function endName() {
    const box = document.getElementById('fan-name'), v = plain(box?.value);
    if (!v) { box?.classList.remove('fan-who__miss'); void box?.offsetWidth; box?.classList.add('fan-who__miss'); box?.focus(); return; }
    setName(v);
    const go = afterName;
    closeName();
    go?.();
    paint();
  }
  document.addEventListener('input', e => {
    if (!('tvText' in (e.target.dataset || {}))) return;
    e.target.dataset.typed = '1';
    if (e.target.id === 'fan-tv-name') setName(e.target.value);
  });
  document.addEventListener('keydown', e => { // telefon i komputer: Enter zatwierdza (na telewizorze robi to js/tv.js)
    if (e.key !== 'Enter' || e.defaultPrevented || onTv()) return;
    if (e.target.id === 'fan-name') { e.preventDefault(); endName(); }
  });
  window.addEventListener('keydown', e => { // „Wstecz” na pilocie zwija reakcje
    const back = !!afterName && !!document.getElementById('fan-who'); // TV: z pytania o imię wraca do listy meczów
    if (!(open || back) || !(['Escape', 'GoBack', 'BrowserBack', 'XF86Back'].includes(e.key) || e.keyCode === 461 || e.keyCode === 10009)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (back) { closeName(); document.querySelector('#fan-tv [data-fan-match]')?.focus({ preventScroll: true }); return; }
    open = false; paint();
  }, true);

  document.addEventListener('click', e => {
    const kind = e.target.closest?.('[data-fan-kind]');
    if (kind) { react(Number(kind.dataset.fanKind)); return; }
    const c = e.target.closest?.('.fan-chip');
    if (c) { void muteFan(c.dataset.f, c.dataset.name); return; }
    const act = e.target.closest?.('[data-fan]')?.dataset.fan;
    if (open && !act && !heldOpen && !e.target.closest?.('#fan-bar')) { open = false; paint(); }
    if (!act) return;
    if (act === 'open') {
      if (heldOpen) { heldOpen = false; return; }
      if (!myName()) { askName(); return; }
      open = true; openedAt = Date.now(); paint();
    } else if (act === 'sound') {
      write(localStorage, SOUND_KEY, soundOn() ? '0' : '1');
      paint();
      showToast(soundOn() ? 'Dźwięki meczu włączone' : 'Dźwięki meczu wyłączone', 'info');
    } else if (act === 'name') askName();
    else if (act === 'name-ok') endName();
    else if (act === 'ways') openWays();
    else if (act === 'ways-close') closeWays();
    else if (act === 'tv') void tvHelp();
    else if (act === 'tv-share') void shareTv();
    else if (act === 'send-pick') { const c = sendCode; closeSend(); void sendTo(c, Number(e.target.closest('[data-fan-match]').dataset.fanMatch)); }
    else if (act === 'send-close') closeSend();
    else if (act === 'close') finish();
    else if (act === 'enter') { const m = current(); closeTip(); if (m) enter(m); }
    else if (act === 'later') closeTip();
    else if (act === 'join') { closeInvite(); document.getElementById('profile-btn')?.click(); }
    else if (act === 'browse') { closeInvite(); release(); stop(); closeMatch(); paint(); }
    else if (act === 'stay') closeInvite();
    else if (act === 'pick') pickTv(Number(e.target.closest('[data-fan-match]').dataset.fanMatch));
  });

  // przytrzymanie „Zareaguj” rozwija reakcje, a puszczenie palca na jednej z nich od razu ją wysyła
  let holdTimer = 0, heldOpen = false, from = [0, 0];
  document.addEventListener('pointerdown', e => {
    clearTimeout(holdTimer);
    heldOpen = false;
    if (!e.target.closest?.('[data-fan="open"]') || open || !myName()) return;
    from = [e.clientX, e.clientY];
    holdTimer = setTimeout(() => { heldOpen = open = true; openedAt = Date.now(); paint(); }, 260);
  });
  document.addEventListener('pointerup', e => {
    clearTimeout(holdTimer);
    if (!heldOpen) return;
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-fan-kind]');
    if (el && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 24) react(Number(el.dataset.fanKind));
    setTimeout(() => { heldOpen = false; }, 60);
  });
  document.addEventListener('contextmenu', e => { if (e.target.closest?.('#fan-bar')) e.preventDefault(); });

  /** Zawodnik może uciszyć jednego kibica; wszystkie reakcje wyłącza się w ustawieniach dźwięków. */
  async function muteFan(f, name) {
    if (isFan(current())) return;
    const ok = await showAppConfirm({ title: name ? `Kibic: ${name}` : 'Kibic', message: 'Wyciszony kibic nie pokaże Ci już reakcji na tym urządzeniu. Wszystkie reakcje wyłączysz w profilu, pod ikoną głośnika.', confirmLabel: 'Wycisz', cancelLabel: 'Zamknij' });
    if (!ok) return;
    write(localStorage, MUTE_KEY, JSON.stringify([...new Set([...mutes(), f])].slice(-40)));
    [...document.querySelectorAll('.fan-chip')].find(x => x.dataset.f === f)?.remove();
    showToast('Kibic wyciszony', 'info');
  }

  /* ---------- po meczu ---------- */
  function finish() {
    if (userSession.loggedIn || !linkOnly()) { stop(); closeMatch(); paint(); return; }
    closeInvite();
    const el = document.createElement('div');
    el.id = 'fan-invite';
    el.className = 'fan-invite';
    el.innerHTML = `<div class="fan-invite__panel" role="dialog" aria-label="Zagraj też"><span class="fan-invite__pic" aria-hidden="true">🏸</span>
      <h2>Też chcesz pograć w badmintona?</h2><p>Załóż konto, umawiaj się na grę i zbieraj własne wyniki, odznaki i miejsca w rankingu.</p>
      <button type="button" class="btn btn--primary btn--full" data-fan="join">Załóż konto</button>
      <button type="button" class="btn btn--outline btn--full" data-fan="browse">Poznaj jako obserwator</button>
      <button type="button" class="fan-invite__back" data-fan="stay">Wróć do wyniku</button></div>`;
    document.body.appendChild(el);
  }
  const closeInvite = () => document.getElementById('fan-invite')?.remove();

  /* ---------- zachęta dla zalogowanych, którzy nie grają ---------- */
  let tipFor = 0;
  const closeTip = () => document.getElementById('fan-tip')?.remove();
  function tip() {
    const m = current(), el = document.getElementById('fan-tip');
    const want = !!m && userSession.loggedIn && getSessionRole() === 'player' && isMatchLiveActive(m) && !isMatchEditMode(m) && !isMatchParticipant(m) && !isMatchRefereeMode(m) && !isHallHelper(m) && !hasFreshRefereeRequest(m)
      && !isFan(m) && !setPlayOpen && currentTab === 'matches' && !window.BadmintonScreen?.active();
    if (!want) { closeTip(); return; }
    if (el) { el.hidden = busy(); return; }
    const seen = json(localStorage, TIP_KEY) || { n: 0, id: 0 };
    if (busy() || tipFor === Number(m.id) || seen.id === Number(m.id) || seen.n >= 6 || document.querySelector('#pilot-tip, #referee-ask.referee-ask--open')) return;
    tipFor = Number(m.id);
    write(localStorage, TIP_KEY, JSON.stringify({ n: seen.n + 1, id: tipFor }));
    const t = document.createElement('div');
    t.id = 'fan-tip';
    t.className = 'pilot-tip pilot-tip--fan';
    t.setAttribute('role', 'status');
    t.innerHTML = `<span class="pilot-tip__icon">${ICON}</span><span class="pilot-tip__text"><strong>Kibicuj na żywo</strong><small>Słuchaj meczu i wysyłaj reakcje zawodnikom.</small></span>
      <button type="button" class="pilot-tip__btn pilot-tip__btn--main" data-fan="enter">Kibicuj</button><button type="button" class="pilot-tip__btn" data-fan="later">Nie teraz</button>`;
    document.body.appendChild(t);
  }
  const canEnter = m => userSession.loggedIn && isMatchLiveActive(m) && !isMatchEditMode(m) && !isMatchParticipant(m) && !isMatchRefereeMode(m) && !isHallHelper(m) && !isFan(m);
  /** v519: jeden guzik kibicowania; w środku: tutaj, na telewizorze, link dla znajomych. Gdy zostaje tylko telewizor, otwiera go od razu. */
  function button(m, canShare = false) {
    if (window.BadmintonScreen?.active()) return '';
    const small = i => i.replace(/width="22" height="22"/, 'width="18" height="18"'), here = canEnter(m), share = canShare && !linkOnly();
    if (!here && !share) return `<button class="match-invite-row__btn match-invite-row__btn--tv" data-fan="tv" type="button">${small(TVICON)}Kibicuj na telewizorze</button>`;
    return `<button class="match-invite-row__btn match-invite-row__btn--${here ? 'fan' : 'watch'}" data-fan="ways" type="button">${small(ICON)}${here ? 'Kibicuj' : 'Kibicowanie'}</button>`;
  }
  const closeWays = () => document.getElementById('fan-ways')?.remove();
  function openWays() {
    const m = current();
    closeWays();
    if (!m) return;
    const here = canEnter(m), share = canEditMatch(m) || isSpectatorReadOnly();
    const row = (act, icon, title, sub) => `<button type="button" class="fan-way" ${act}>${icon}<span><strong>${title}</strong><small>${sub}</small></span></button>`;
    const el = document.createElement('div');
    el.id = 'fan-ways';
    el.className = 'fan-invite';
    el.innerHTML = `<div class="fan-invite__panel" role="dialog" aria-modal="true" aria-label="Kibicowanie"><h2>Kibicowanie</h2>
      ${here ? row('data-fan="enter"', ICON, 'Kibicuj tutaj', 'Dźwięki meczu i reakcje na tym urządzeniu') : ''}
      ${share ? row('data-action="share-watch-invite"', LINKICON, 'Wyślij link do meczu', 'Znajomi zobaczą wynik na żywo') : ''}
      ${row('data-fan="tv"', TVICON, 'Kibicuj na telewizorze', 'Duży wynik na ekranie w domu')}
      <button type="button" class="fan-invite__back" data-fan="ways-close" data-action="fan-ways-close">Zamknij</button></div>`;
    el.addEventListener('click', e => { if (e.target === el || e.target.closest('.fan-way')) setTimeout(closeWays, 0); });
    document.body.appendChild(el);
  }

  /* ---------- v495: TV kibica: lista meczów na żywo, potem ekran meczu bez guzików zmieniających wynik ---------- */
  let tvKey = '';
  const liveNow = () => matches.filter(m => m.status === 'active' && isMatchLiveActive(m) && !isMatchArchive(m) && Date.now() - Math.max(m.updatedAt || 0, m.createdAt || 0) < 4 * 3600000).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  function listHtml(list, act) {
    const side = (m, s) => `<span class="fan-tv__side">${renderSideAvatars(m, s, 'avatar-sm')}<b>${escAttr(formatTeam(s === 'A' ? m.teamA : m.teamB, getTeamMeta(m, s), m))}</b></span>`;
    return `<div class="fan-tv__list">${list.map(m => {
      const ls = hasActiveLiveSet(m) ? m.liveSet : null;
      return `<button type="button" class="fan-tv__match" data-fan="${act}" data-fan-match="${m.id}">${side(m, 'A')}<span class="fan-tv__score"><strong>${m.scoreA || 0}:${m.scoreB || 0}</strong><small>${ls ? `set ${ls.n} · ${ls.scoreA || 0}:${ls.scoreB || 0}` : (m.sets || []).length ? 'przerwa' : 'rozgrzewka'}</small></span>${side(m, 'B')}</button>`;
    }).join('')}</div>`;
  }
  function paintTv() {
    let el = document.getElementById('fan-tv');
    const show = onTv() && !window.BadmintonScreen?.active();
    listenTv(show);
    if (!show) { if (el) { el.remove(); tvKey = ''; document.getElementById('app')?.removeAttribute('inert'); } return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'fan-tv';
      el.className = 'screen-off fan-tv';
      document.body.appendChild(el);
      document.getElementById('app')?.setAttribute('inert', '');
      tvKey = '';
    }
    const list = ready() ? liveNow() : [];
    if (!el.firstChild) {
      el.innerHTML = `<div class="fan-tv__in"><h1>Kibicuj na żywo</h1>${userSession.loggedIn && myName() ? '' : `<label class="fan-tv__who"><span>Twoje imię</span>${field('fan-tv-name')}</label>`}<div class="fan-tv__body"></div></div>${window.BadmintonScreen.kind === 'phone' ? '' : `<aside class="fan-tv__qr"><div class="fan-tv__code" role="img" aria-label="Kod QR do zeskanowania telefonem"></div><p>Zeskanuj telefonem,<br>a mecz otworzy się tutaj sam</p></aside>`}`;
      void paintQr();
      if (!myName()) document.getElementById('fan-tv-name')?.focus({ preventScroll: true });
    }
    const html = list.length ? `<p>Wybierz mecz</p>${listHtml(list, 'pick')}` : `<p>${!navigator.onLine ? 'Brak internetu na tym urządzeniu' : ready() && matches.length ? 'Teraz nikt nie gra. Gdy zacznie się mecz, pojawi się tutaj sam.' : 'Szukam meczów…'}</p>`;
    if (html === tvKey) return;
    tvKey = html;
    const at = document.activeElement?.dataset?.fanMatch;
    el.querySelector('.fan-tv__body').innerHTML = html;
    if (document.activeElement?.id === 'fan-tv-name' || document.getElementById('fan-who')) return; // ktoś właśnie wpisuje imię
    (at && el.querySelector(`[data-fan-match="${at}"]`) || el.querySelector('[data-fan-match]'))?.focus({ preventScroll: true });
  }
  function pickTv(id) {
    if (!matches.some(m => Number(m.id) === id)) return;
    if (!myName()) { askName(() => pickTv(id)); return; }
    window.BadmintonScreen.goFull();
    window.BadmintonScreen.connectFan(id);
    paintTv();
  }

  /* ---------- v498: kod QR na TV kibica: telefon wysyła na telewizor numer meczu i imię, kanałem „tv-KOD” jak w js/tv.js ---------- */
  const CODE = /^[A-Za-z0-9]{24}$/;
  const appUrl = () => location.origin + location.pathname.replace(/index\.html$/i, '');
  let tvCode = '', tvCh = null, tvRetry = 0;
  async function paintQr() {
    const box = document.querySelector('.fan-tv__code');
    if (!box) return;
    tvCode = window.BadmintonTv.newCode();
    try { box.innerHTML = await window.BadmintonScreen.qrSvg(`${appUrl()}?kibicTv=${tvCode}`); }
    catch (_) { document.querySelector('.fan-tv__qr')?.remove(); }
  }
  function listenTv(on) {
    if (!on) { if (tvCh) BadmintonCloud.closeLiveChannel(tvCh); tvCh = null; tvCode = ''; return; }
    if (tvCh || !tvCode || !ready() || !navigator.onLine || Date.now() < tvRetry) return;
    const c = BadmintonCloud.openLiveChannel(`tv-${tvCode}`, { broadcast: { self: false } });
    if (!c) return;
    tvCh = c;
    let taken = false;
    c.on('broadcast', { event: 'fan' }, x => {
      const id = Number(x?.payload?.id);
      if (tvCh !== c || !liveNow().some(m => Number(m.id) === id)) return; // meczu jeszcze tu nie ma: telefon ponowi prośbę
      void c.send({ type: 'broadcast', event: 'ok', payload: {} });
      if (taken) return;
      taken = true;
      const n = plain(x.payload.n);
      if (n) setName(n);
      setTimeout(() => { closeName(); window.BadmintonScreen.connectFan(id); paintTv(); }, 400);
    });
    c.subscribe(status => {
      if (tvCh !== c || status === 'SUBSCRIBED') return;
      tvCh = null; tvRetry = Date.now() + 4000; BadmintonCloud.closeLiveChannel(c);
    });
  }

  /* telefon */
  function readCode(text) {
    let u;
    try { u = new URL(String(text)); } catch (_) { return null; }
    const c = u.searchParams.get('kibicTv') || '', dir = p => p.replace(/index\.html$/, '');
    return u.origin === location.origin && dir(u.pathname) === dir(location.pathname) && CODE.test(c) ? c : null;
  }
  const tvText = () => `📺 Kibicuj na telewizorze 🏸 Wpisz w przeglądarce telewizora: ${FAN_TV_ADDRESS}`;
  async function shareTv() {
    try {
      if (navigator.share) await navigator.share({ text: tvText() });
      else { await navigator.clipboard.writeText(tvText()); showToast('Skopiowano adres na telewizor', 'success'); }
    } catch (err) { if (err?.name !== 'AbortError') showToast(`Nie udało się wysłać. Adres: ${FAN_TV_ADDRESS}`, 'warn'); }
  }
  async function tvHelp() {
    const m = current();
    const answer = showAppConfirm({ title: 'Kibicuj na telewizorze', message: ' ', confirmLabel: 'Zeskanuj kod', cancelLabel: 'Zamknij' });
    const el = document.querySelector('#app-confirm .app-confirm__message');
    if (el) {
      const [host, path] = FAN_TV_ADDRESS.split('/');
      el.outerHTML = `<div class="tv-help"><span class="tv-help__pic">${window.BadmintonTv.icon}</span>
        <ol><li>Otwórz przeglądarkę na telewizorze i wpisz adres:<strong class="tv-help__url tv-help__url--big">${host}<wbr>/${path}</strong></li>
        <li>Zeskanuj telefonem kod, który się tam pokaże. Mecz otworzy się sam. Możesz też wybrać go pilotem.</li></ol>
        <button class="screen-share__copy" data-fan="tv-share" type="button">${navigator.share ? 'Wyślij adres' : 'Kopiuj adres'}</button></div>`;
    }
    if (!(await answer)) return;
    window.BadmintonScan.open({ hint: 'Skieruj aparat na kod QR na telewizorze', bad: 'To nie jest kod z telewizora kibica', read: readCode, hit: c => void sendTo(c, m?.id) });
  }
  let sendCode = '';
  const closeSend = () => { document.getElementById('fan-send')?.remove(); sendCode = ''; };
  /** Który mecz: otwarty, ten, któremu już kibicuję, własny albo jedyny, który trwa. Gdy trudno zgadnąć, telefon pyta. */
  async function sendTo(c, id = null) {
    const list = liveNow(), has = x => x && list.find(m => Number(m.id) === Number(x));
    const m = has(id) || has(state?.id) || has(getWatchSession()?.matchId) || (userSession.loggedIn && has(getPlayerLiveMatch(userSession.playerId)?.id)) || (list.length === 1 ? list[0] : null);
    if (!list.length) { showToast('Teraz nikt nie gra. Zeskanuj kod, gdy zacznie się mecz.', 'warn'); return; }
    if (!m) {
      closeSend();
      sendCode = c;
      const el = document.createElement('div');
      el.id = 'fan-send';
      el.className = 'screen-off fan-tv';
      el.innerHTML = `<div class="fan-tv__in"><h1>Który mecz na telewizor?</h1><p></p>${listHtml(list, 'send-pick')}<button type="button" class="btn btn--outline" data-fan="send-close">Anuluj</button></div>`;
      document.body.appendChild(el);
      return;
    }
    if (!userSession.loggedIn && !myName()) { askName(() => void sendTo(c, m.id)); return; }
    showToast('Łączę z telewizorem…', 'info');
    const ok = await sendFan(c, { id: Number(m.id), n: isMatchParticipant(m) ? '' : myName() }); // grający pokazuje mecz komuś innemu, więc imię wpisze ten ktoś
    if (!ok) { showToast('Telewizor nie odpowiada. Odśwież na nim stronę i zeskanuj nowy kod.', 'error'); return; }
    showToast('Mecz jest na telewizorze', 'success');
    if (!userSession.loggedIn && openMatchId !== m.id) { primeWatchEntry(m.id); write(sessionStorage, LINK_KEY, '1'); openMatch(m.id); }
  }
  function sendFan(c, payload) {
    const ch = BadmintonCloud.openLiveChannel(`tv-${c}`, { broadcast: { self: false } });
    if (!ch) return Promise.resolve(false);
    return new Promise(done => {
      let again = 0;
      const end = ok => { clearInterval(again); clearTimeout(stopAt); BadmintonCloud.closeLiveChannel(ch); done(ok); };
      const stopAt = setTimeout(() => end(false), 12000);
      ch.on('broadcast', { event: 'ok' }, () => end(true));
      ch.subscribe(status => {
        if (status !== 'SUBSCRIBED' || again) return;
        const go = () => void ch.send({ type: 'broadcast', event: 'fan', payload });
        go();
        again = setInterval(go, 1200);
      });
    });
  }
  // kod zeskanowany zwykłym aparatem telefonu
  const scanned = q.get('kibicTv') || '';
  if (scanned) {
    history.replaceState({}, document.title, location.pathname);
    if (CODE.test(scanned)) {
      if (!json(localStorage, 'badminton-app-state')?.userSession?.loggedIn) write(sessionStorage, 'badminton-app-role', 'spectator');
      const since = Date.now();
      let asked = false;
      const wait = setInterval(() => {
        if (!ready()) return;
        if (!userSession.loggedIn && !asked) { asked = true; void BadmintonCloud.syncLeagueForSpectator?.()?.catch?.(() => {}); }
        if (!liveNow().length && Date.now() - since < 9000) return;
        clearInterval(wait);
        void sendTo(scanned);
      }, 300);
    }
  }

  let synced = 0;
  function syncTv() { // bez konta: lista meczów prosto z chmury i zmiany na żywo
    if (!onTv() || !ready() || synced || typeof BadmintonCloud === 'undefined' || !BadmintonCloud.isConfigured()) return;
    synced = 1;
    BadmintonCloud.syncLeagueForSpectator?.().then(() => BadmintonCloud.subscribeSpectatorLeague?.()).catch(() => { setTimeout(() => { synced = 0; }, 8000); });
  }

  setInterval(() => {
    if (!ready()) { if (onTv() && document.body) try { paintTv(); } catch (_) {} return; }
    const m = current();
    listen(m); follow(); paint(); tip();
    if (onTv()) { syncTv(); paintTv(); }
  }, 300);

  window.BadmintonFan = { readCode, start, stop, enter, isFan, linkOnly, release, receive, button, nextInSeries, onTv, paintTv, icon: ICON, clearMutes: () => write(localStorage, MUTE_KEY, null), markLink: () => write(sessionStorage, LINK_KEY, '1') };
})();
