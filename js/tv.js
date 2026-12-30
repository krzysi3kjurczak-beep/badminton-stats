/*
 * v479: telewizor albo telebim jako ekran meczu. Odwrotnie niż przy tablecie: to telewizor pokazuje kod QR, a skanuje telefon.
 * Telewizor otwiera …/tv, losuje jednorazowy kod i słucha na kanale na żywo „tv-KOD”. Telefon po zeskanowaniu wysyła tam numer meczu
 * i kod z linku do ekranu, a dalej działa zwykły ekran meczu (js/screen.js). Bez zapisów w bazie; po każdym połączeniu kod jest nowy.
 */
(() => {
  const KEY = 'badminton-tv', CODE = /^[A-Za-z0-9]{24}$/;
  const TV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1.6" y="4" width="20.8" height="13" rx="1.5" fill="currentColor" fill-opacity=".2"/><path d="M6.6 17l-1.5 3M17.4 17l1.5 3"/></svg>';
  const params = new URLSearchParams(location.search);
  if (params.get('telewizor')) { try { sessionStorage.setItem(KEY, '1'); } catch (_) {} }
  const isTv = () => { try { return sessionStorage.getItem(KEY) === '1' || sessionStorage.getItem('badminton-fan-tv') === '1'; } catch (_) { return false; } };
  const appUrl = () => location.origin + location.pathname.replace(/index\.html$/i, '');
  // v490: krótki adres założony na TinyURL; w kopii pod innym adresem zostaje zwykły
  const tvAddress = () => location.host === 'krzysi3kjurczak-beep.github.io' ? 'tinyurl.com/kortTV' : `${appUrl()}tv`.replace(/^https?:\/\//, '');

  /* ---------- telewizor ---------- */
  let box = null, ch = null, code = '', timer = 0, lock = null, joining = false, shownAt = 0;

  function newCode() {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'; // 57 znaków
    let s = '';
    while (s.length < 24) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 228 && s.length < 24) s += abc[b % 57];
    return s;
  }
  function closeChannel() { if (ch) BadmintonCloud.closeLiveChannel(ch); ch = null; }
  function close() {
    clearInterval(timer);
    closeChannel();
    box?.remove(); box = null; code = ''; joining = false;
    lock?.release?.().catch(() => {}); lock = null;
    document.getElementById('app')?.removeAttribute('inert');
  }
  const say = (text, warn) => { const el = box?.querySelector('.tv-qr__state'); if (el) { el.textContent = text; el.classList.toggle('tv-qr__state--warn', !!warn); } };

  function show() {
    if (box) return;
    box = document.createElement('div');
    box.id = 'screen-tv';
    box.className = 'screen-off tv-qr';
    box.innerHTML = `<div class="tv-qr__in"><div class="tv-qr__code" role="img" aria-label="Kod QR do zeskanowania telefonem"></div>
      <div class="tv-qr__text"><h1>Pokaż tu swój mecz</h1>
        <ol><li>Otwórz mecz w telefonie</li><li>Dotknij ikonki ekranu i wybierz „Mam kod QR”</li><li>Zeskanuj ten kod</li></ol>
        <button class="btn tv-qr__cam" data-tv="cam" type="button" hidden>${BadmintonScan.icon}<span>Zeskanuj kod z telefonu</span></button>
        <button class="tv-qr__full" data-tv="full" type="button">${/phone|tablet/.test(BadmintonScreen.kind) ? 'Dotknij' : 'Kliknij'} gdziekolwiek, żeby włączyć ${BadmintonScreen.canFull() ? 'pełny ekran i ' : ''}dźwięk</button>
        <p class="tv-qr__state" role="status">Łączę z internetem…</p></div></div>`;
    document.body.appendChild(box);
    document.getElementById('app')?.setAttribute('inert', '');
    box.addEventListener('click', e => {
      if (!e.target.closest('.tv-qr')) return;
      if (e.target.closest('[data-tv="cam"]')) { window.BadmintonScreen?.goFull(); BadmintonScan.open(); return; }
      tries++; window.BadmintonScreen?.goFull(); setTimeout(paintFull, 400);
    });
    box.querySelector('[data-tv="full"]').focus(); // „OK” na pilocie od razu trafia w guzik
    void paintCode();
    timer = setInterval(tick, 1000);
    tick();
    navigator.wakeLock?.request?.('screen').then(l => { if (box) lock = l; else l.release(); }).catch(() => {});
    shownAt = Date.now();
    // aparat ma tablet, telefon i zwykle laptop: wtedy można też zeskanować kod z telefonu tym urządzeniem
    navigator.mediaDevices?.enumerateDevices?.().then(l => { const b = box?.querySelector('[data-tv="cam"]'); if (b) b.hidden = !l.some(d => d.kind === 'videoinput'); }).catch(() => {});
  }
  function paintFull() {
    const btn = box?.querySelector('[data-tv="full"]');
    if (btn) btn.hidden = !!window.BadmintonSounds?.ready() && (!!document.fullscreenElement || !window.BadmintonScreen?.canFull());
  }
  async function paintCode() {
    code = newCode();
    const mine = code;
    try {
      const svg = await BadmintonScreen.qrSvg(`${appUrl()}?tv=${mine}`);
      if (box && code === mine) box.querySelector('.tv-qr__code').innerHTML = svg;
    } catch (_) { say('Nie udało się pokazać kodu. Odśwież stronę.', true); }
  }
  function tick() {
    if (!box || joining) return;
    if (lock && BadmintonScreen.kind !== 'tv' && Date.now() - shownAt > 20 * 60 * 1000) { lock.release?.().catch(() => {}); lock = null; } // tablet nie rozładuje się przez noc
    paintFull();
    if (!navigator.onLine) { closeChannel(); say('Brak internetu na tym urządzeniu', true); return; }
    if (ch || !code || typeof BadmintonCloud === 'undefined' || typeof authBootstrapPending === 'undefined' || authBootstrapPending) return;
    const c = BadmintonCloud.openLiveChannel(`tv-${code}`, { broadcast: { self: false } });
    if (!c) return;
    ch = c;
    c.on('broadcast', { event: 'show' }, x => { if (ch === c) take(x.payload, c); });
    c.subscribe(status => {
      if (ch !== c) return;
      if (status === 'SUBSCRIBED') say('Czekam na telefon');
      else { closeChannel(); say('Łączę ponownie…', true); }
    });
  }
  /* v489: stały kod tego urządzenia. Zna go tylko telefon, który już pokazywał na nim mecz, i może podłączyć następny bez skanowania.
     Ekran słucha tylko wtedy, gdy nie pokazuje trwającego meczu. */
  let own = null, ownRetry = 0;
  setInterval(() => {
    if (typeof matches === 'undefined' || typeof authBootstrapPending === 'undefined' || authBootstrapPending) return;
    const want = BadmintonScreen.free() && navigator.onLine;
    if (own && !want) { const c = own; own = null; BadmintonCloud.closeLiveChannel(c); }
    if (own || !want || Date.now() < ownRetry) return;
    const c = BadmintonCloud.openLiveChannel(`tv-${BadmintonScreen.touchDev()}`, { broadcast: { self: false } });
    if (!c) return;
    own = c;
    c.on('broadcast', { event: 'hi' }, () => { if (own === c) void c.send({ type: 'broadcast', event: 'here', payload: { d: BadmintonScreen.kind } }); });
    c.on('broadcast', { event: 'show' }, x => { if (own === c) take(x.payload, c); });
    c.subscribe(status => {
      if (own !== c || status === 'SUBSCRIBED') return;
      own = null; ownRetry = Date.now() + 5000; BadmintonCloud.closeLiveChannel(c);
    });
  }, 1500);
  /** Telefon pyta ostatni ekran, czy jeszcze czeka. */
  function ping(dev) {
    const c = BadmintonCloud.openLiveChannel(`tv-${dev}`, { broadcast: { self: false } });
    if (!c) return Promise.resolve(null);
    return new Promise(done => {
      let again = 0;
      const end = x => { clearInterval(again); clearTimeout(stop); BadmintonCloud.closeLiveChannel(c); done(x); };
      const stop = setTimeout(() => end(null), 2600);
      c.on('broadcast', { event: 'here' }, x => end({ d: x?.payload?.d }));
      c.subscribe(status => {
        if (status !== 'SUBSCRIBED' || again) return;
        const go = () => void c.send({ type: 'broadcast', event: 'hi', payload: {} });
        go();
        again = setInterval(go, 600);
      });
    });
  }

  function take(p, from) {
    const id = Number(p?.id), k = String(p?.k || '');
    if (!Number.isSafeInteger(id) || id <= 0 || !/^[\w-]{6,80}$/.test(k)) return;
    void from.send({ type: 'broadcast', event: 'ok', payload: { d: BadmintonScreen.kind } }); // telefon ponawia prośbę, dopóki nie dostanie odpowiedzi
    if (joining) return;
    joining = true;
    say('Otwieram mecz…');
    try { sessionStorage.removeItem('badminton-screen-off'); } catch (_) {}
    BadmintonScreen.connect(id, k);
    const since = Date.now(), wait = setInterval(() => {
      if (openMatchId === id && document.querySelector('.match-page')) { clearInterval(wait); joining = false; setTimeout(close, 300); }
      else if (Date.now() - since > 7000) { clearInterval(wait); location.href = `${location.pathname}?ekran=${id}&k=${k}`; }
    }, 100);
  }

  /* ---------- pilot: strzałki, OK, „Wstecz” ---------- */
  const LAYERS = ['.tap-confirm', '#app-alert', '#app-confirm', '.sub-dialog', '#band-list', '#screen-tv', '#fan-who', '#fan-send', '#fan-tv', '#score-pick', '.pick-dialog', '#court-alarm', '.roster-rotation-layer', '.serve-picker-layer', '.match-info-layer', '.overlay-layer'];
  const DIRS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const BACK_KEYS = new Set(['Escape', 'GoBack', 'BrowserBack', 'XF86Back']);
  const CANCEL = '[data-action="app-confirm-cancel"], [data-action="app-alert-ok"], [data-action="score-pick-close"], [data-action="close-match-info"], [data-action="cancel-serve-picker"], .set-detail__back, [data-action="close-roster-rotation"], .band-list__x';
  let last = '', lastAt = null, tries = 0;
  const seen = el => { const r = el.getBoundingClientRect(); return r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && getComputedStyle(el).visibility !== 'hidden'; };
  function layer() {
    for (const s of LAYERS) {
      const el = [...document.querySelectorAll(s)].find(x => !x.hidden && (s === '.tap-confirm' || x.querySelector('button')));
      if (el && s !== '.tap-confirm') return el;
    }
    return document.body;
  }
  const buttons = () => [...layer().querySelectorAll('button:not([disabled]), a[href], [role="button"], input[type="range"], input[data-tv-text]')].filter(el => seen(el) && BadmintonScreen.allowed(el));
  const nameOf = el => el.dataset.tv ? `[data-tv="${el.dataset.tv}"]` : el.dataset.action ? `[data-action="${el.dataset.action}"]${el.dataset.side ? `[data-side="${el.dataset.side}"]` : ''}` : '';
  const current = list => list.includes(document.activeElement) ? document.activeElement : last ? list.find(el => el.matches(last)) || null : null;
  const middle = el => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  function keep(el) { last = nameOf(el); lastAt = middle(el); }
  /** Guzik zniknął (np. pauza zamieniła się w „graj”): bierzemy ten, który stoi w tym samym miejscu. */
  const inPlace = list => lastAt ? list.map(el => [el, Math.hypot(middle(el)[0] - lastAt[0], middle(el)[1] - lastAt[1])]).filter(x => x[1] < 40).sort((a, b) => a[1] - b[1])[0]?.[0] : null;
  function pick(el) {
    if (!el) return;
    document.documentElement.classList.add('tv-keys');
    keep(el);
    el.focus({ preventScroll: true });
    el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }
  function next(from, [dx, dy], list) {
    const a = from.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = null, cost = Infinity, level = false; // level: w lewo i w prawo najpierw guziki na tej samej wysokości (z plusa na drugi plus)
    for (const el of list) {
      if (el === from) continue;
      const b = el.getBoundingClientRect(), x = b.left + b.width / 2 - ax, y = b.top + b.height / 2 - ay;
      const along = x * dx + y * dy, aside = Math.abs(dx ? y : x);
      if (along < 6) continue;
      const c = along + aside * 2.2, same = !!dx && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.height, b.height) * .5;
      if (same && !level || same === level && c < cost) { level = same; cost = c; best = el; }
    }
    return best;
  }
  window.addEventListener('keydown', e => {
    if (!isTv() || typeof matches === 'undefined') return;
    const typing = /^(TEXTAREA|SELECT)$/.test(e.target.tagName) || (e.target.tagName === 'INPUT' && e.target.type !== 'range');
    // pole tekstowe: OK otwiera klawiaturę telewizora, strzałki góra/dół wychodzą z pola, a Enter po wpisaniu przechodzi do guzika
    const text = typing && 'tvText' in (e.target.dataset || {});
    if (typing && !(text && (DIRS[e.key]?.[1] || (e.key === 'Enter' && e.target.dataset.typed)))) return;
    if (text && e.key === 'Enter') { e.preventDefault(); delete e.target.dataset.typed; pick(next(e.target, [0, 1], buttons())); return; }
    const list = buttons(), now = current(list);
    if (DIRS[e.key]) {
      if (e.target.type === 'range' && DIRS[e.key][0]) return; // suwak: lewo/prawo zmienia wartość
      e.preventDefault();
      pick(now ? next(now, DIRS[e.key], list) || now : list.find(el => el.matches('.set-play__pt-btn, .btn--primary')) || list[0]);
      return;
    }
    if (e.key === 'Enter') {
      if (e.repeat) { e.preventDefault(); return; } // przytrzymane OK nie dodaje kolejnych punktów
      // pierwsze OK włącza tylko dźwięk i pełny ekran, żeby przypadkiem nie dodać punktu
      const quiet = !window.BadmintonSounds?.ready(), windowed = BadmintonScreen.canFull() && !document.fullscreenElement;
      if (windowed) BadmintonScreen.goFull();
      if (BadmintonScreen.active() && (quiet || (windowed && tries++ < 1))) { e.preventDefault(); return; }
      if (now) keep(now);
      if (now && document.activeElement !== now) { e.preventDefault(); pick(now); now.click(); }
      return;
    }
    if (BACK_KEYS.has(e.key) || e.keyCode === 461 || e.keyCode === 10009) { // „Wstecz”: LG 461, Samsung 10009
      if (document.querySelector('.tap-confirm')) { e.preventDefault(); closeTapConfirm(false); return; }
      const btn = [...layer().querySelectorAll(CANCEL)].find(seen);
      if (!btn) return;
      e.preventDefault();
      btn.click();
    }
  }, true);
  // po przerysowaniu ekranu ramka zostaje na tym samym guziku; po otwarciu okna przechodzi do niego
  setInterval(() => {
    if (!document.documentElement.classList.contains('tv-keys') || !isTv() || typeof matches === 'undefined') return;
    const list = buttons();
    if (!list.length || list.includes(document.activeElement)) return;
    const el = last && list.find(x => x.matches(last)) || inPlace(list) || list.find(x => x.matches('.set-play__pt-btn, .btn--primary')) || list[0];
    if (!/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) { el.focus({ preventScroll: true }); keep(el); }
  }, 250);

  /* ---------- telefon ---------- */
  function readCode(text) {
    let u;
    try { u = new URL(String(text)); } catch (_) { return null; }
    const c = u.searchParams.get('tv') || '', dir = p => p.replace(/index\.html$/, '');
    return u.origin === location.origin && dir(u.pathname) === dir(location.pathname) && CODE.test(c) ? c : null;
  }
  async function send(m, target) {
    const c = BadmintonCloud.openLiveChannel(`tv-${target}`, { broadcast: { self: false } });
    if (!c) return false;
    const payload = BadmintonScreen.screenKey(m);
    return new Promise(done => {
      let again = 0;
      const end = ok => { clearInterval(again); clearTimeout(stop); BadmintonCloud.closeLiveChannel(c); done(ok); };
      const stop = setTimeout(() => end(false), 9000);
      c.on('broadcast', { event: 'ok' }, x => end({ d: x?.payload?.d }));
      c.subscribe(status => {
        if (status !== 'SUBSCRIBED' || again) return;
        const go = () => void c.send({ type: 'broadcast', event: 'show', payload });
        go();
        again = setInterval(go, 1200);
      });
    });
  }
  async function present(m, target) {
    showToast('Łączę z ekranem…', 'info');
    const before = BadmintonScreen.count(), to = await send(m, target);
    if (to && await BadmintonScreen.whenOn(before, target)) showToast(`Mecz jest na ${BadmintonScreen.placeName(to.d)}`, 'success');
    else showToast('Ekran nie odpowiada. Odśwież na nim stronę i zeskanuj nowy kod.', 'error');
  }
  async function openPhone(m) {
    const answer = showAppConfirm({ title: 'Mam kod QR', message: ' ', confirmLabel: 'Zeskanuj kod', cancelLabel: 'Zamknij' });
    const el = document.querySelector('#app-confirm .app-confirm__message');
    if (el) {
      const [host, ...rest] = tvAddress().split('/');
      el.outerHTML = `<div class="tv-help"><span class="tv-help__pic">${TV}</span>
        <ol><li>Na telewizorze, tablecie albo komputerze otwórz przeglądarkę i wpisz adres:<strong class="tv-help__url">${escAttr(host)}<wbr>/${rest.map(x => escAttr(x)).join('/<wbr>')}</strong></li>
        <li>Zeskanuj telefonem kod, który się tam pokaże.</li></ol>
        <p>Adres wpisujesz tylko raz, potem zapisz go tam w zakładkach.</p></div>`;
    }
    if (!(await answer)) return;
    BadmintonScan.open({ hint: 'Skieruj aparat na kod QR na tamtym ekranie', bad: 'To nie jest kod z dodatkowego ekranu', read: readCode, hit: c => void present(m, c) });
  }

  // kod z telewizora zeskanowany zwykłym aparatem telefonu
  const asked = params.get('tv') || '';
  if (asked) {
    history.replaceState({}, document.title, location.pathname);
    if (CODE.test(asked)) {
      const from = Date.now(), wait = setInterval(async () => {
        if (typeof matches === 'undefined' || authBootstrapPending) return;
        const m = userSession.loggedIn ? getPlayerLiveMatch(userSession.playerId) : null, ok = m && BadmintonScreen.canShare(m);
        if (!ok && Date.now() - from < 6000) return;
        clearInterval(wait);
        if (!ok) { showToast(userSession.loggedIn ? 'Najpierw zacznij mecz, potem zeskanuj kod z ekranu.' : 'Zaloguj się i zacznij mecz, potem zeskanuj kod z ekranu.', 'warn'); return; }
        if (await showAppConfirm({ title: 'Pokazać mecz na tym ekranie?', message: 'Będzie można na nim też zmieniać wynik.', confirmLabel: 'Pokaż', cancelLabel: 'Anuluj' })) void present(m, asked);
      }, 300);
    }
  }

  /** Strona startowa ekranu: adres dla ekranu, rozłączony ekran po odświeżeniu albo urządzenie, które było ekranem w ostatniej godzinie. */
  const start = () => {
    if (window.BadmintonScreen?.active() || window.BadmintonFan?.onTv()) return; // TV kibica ma własną listę (js/fan.js)
    const dev = BadmintonScreen.recentDev();
    if (isTv() || BadmintonScan.pending()) { show(); return; }
    if (!dev) return;
    // czy ktoś jest zalogowany, wiadomo dopiero po odpowiedzi z chmury
    const wait = setInterval(() => {
      if (typeof authBootstrapPending === 'undefined' || authBootstrapPending) return;
      clearInterval(wait);
      if (userSession.loggedIn || BadmintonScreen.active()) return;
      if (dev.tv) { try { sessionStorage.setItem(KEY, '1'); } catch (_) {} } // po zamknięciu przeglądarki pilot dalej działa
      show();
    }, 100);
  };
  window.BadmintonTv = { newCode, close, ping, present, isTv, show, start, openPhone, readCode, icon: TV };
})();
