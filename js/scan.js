/*
 * v472: ekran zewnętrzny po rozłączeniu. Tablet nie wraca do zwykłej aplikacji (gracz / kibic), tylko czeka na nowy mecz:
 * jeden guzik włącza aparat, a kod QR z telefonu od razu otwiera mecz. Działa do zamknięcia karty (sessionStorage).
 */
(() => {
  const KEY = 'badminton-screen-off';
  const svg = (d, size = 24, w = 1.8) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const OFF = svg('<path d="M9 4h10a2 2 0 0 1 2 2v10M17.5 20H14M3 8.5V6c0-.6.3-1.2.7-1.5M3 12.5a7.5 7.5 0 0 1 7.5 7.5M3 16.5a3.5 3.5 0 0 1 3.5 3.5M3 3l18 18"/>', 24, 1.6);
  const SCAN = svg('<path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><path d="M7.5 7.5h3v3h-3zM13.5 7.5h3v3h-3zM7.5 13.5h3v3h-3zM13.5 13.5h1M16.5 13.5v3M13.5 16.5h1"/>', 26);
  const FLIP = svg('<path d="M20 11a8 8 0 0 0-14.5-3.5L4 9M4 4v5h5M4 13a8 8 0 0 0 14.5 3.5L20 15M20 20v-5h-5"/>', 22);
  let box = null, stream = null, timer = 0, cams = [], cam = 0, run = 0;

  const pending = () => { try { return sessionStorage.getItem(KEY) === '1'; } catch (_) { return false; } };
  const mark = on => { try { if (on) sessionStorage.setItem(KEY, '1'); else sessionStorage.removeItem(KEY); } catch (_) {} };

  /** Tylko link do ekranu meczu w tej aplikacji; cokolwiek innego jest pomijane. */
  function read(text) {
    let u;
    try { u = new URL(String(text)); } catch (_) { return null; }
    const id = u.searchParams.get('ekran') || '', k = u.searchParams.get('k') || '';
    const dir = p => p.replace(/index\.html$/, '');
    if (u.origin !== location.origin || dir(u.pathname) !== dir(location.pathname) || !/^\d+$/.test(id) || !/^[\w-]{6,80}$/.test(k)) return null;
    return `${location.pathname}?ekran=${id}&k=${k}`;
  }

  function home() {
    stop();
    box.innerHTML = `<div class="screen-off__in">${OFF}<h1>Ekran rozłączony</h1><p>Otwórz mecz w telefonie, dotknij ikonki ekranu i zeskanuj kod.</p>
      <button class="btn btn--primary" data-scan="start" type="button">${SCAN}<span>Połącz ekran z meczem</span></button></div>`;
  }
  /** back: skaner otwarty z wyniku meczu, więc „Anuluj” wraca do niego. */
  let back = false;
  /** mode: skaner w telefonie na kod z telewizora (js/tv.js): { hint, bad, read, hit }. */
  let mode = null;
  function close() { stop(); box?.remove(); box = null; back = false; mode = null; document.getElementById('app')?.removeAttribute('inert'); }
  function show(fromMatch = false) {
    if (box) return;
    back = fromMatch;
    box = document.createElement('div');
    box.id = 'screen-off';
    box.className = 'screen-off';
    document.body.appendChild(box);
    document.getElementById('app')?.setAttribute('inert', '');
    if (!back) home();
    box.addEventListener('click', e => {
      const what = e.target.closest('[data-scan]')?.dataset.scan;
      if (what === 'start') void start();
      else if (what === 'cancel') { if (back) close(); else home(); }
      else if (what === 'flip') { cam = (cam + 1) % cams.length; void open(); }
    });
  }

  function fail(title, text) {
    stop();
    box.innerHTML = `<div class="screen-off__in">${SCAN}<h1>${title}</h1><p>${text}</p>
      <button class="btn btn--primary" data-scan="start" type="button">${SCAN}<span>Spróbuj ponownie</span></button>${back ? '<button class="btn" data-scan="cancel" type="button">Anuluj</button>' : ''}</div>`;
  }
  const hint = text => { const el = box.querySelector('.screen-off__hint'); if (el) el.textContent = text; };
  const HINT = 'Skieruj aparat na kod QR w telefonie';

  async function start() {
    cams = []; cam = 0;
    box.innerHTML = `<div class="screen-off__cam"><video playsinline muted autoplay></video><span class="screen-off__frame" aria-hidden="true"></span>
      <p class="screen-off__hint" role="status">Włączam aparat…</p>
      <div class="screen-off__row"><button class="btn" data-scan="cancel" type="button">Anuluj</button><button class="btn" data-scan="flip" type="button" hidden>${FLIP}<span>Drugi aparat</span></button></div></div>`;
    if (!navigator.mediaDevices?.getUserMedia) { fail('Ta przeglądarka nie włączy aparatu', mode ? 'Zeskanuj kod zwykłym aparatem telefonu.' : 'Zeskanuj kod zwykłym aparatem tabletu albo wyślij sobie link z telefonu.'); return; }
    await open();
  }
  async function open() {
    stop();
    const mine = ++run;
    try {
      const id = cams[cam]?.deviceId;
      const got = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...(id ? { deviceId: { exact: id } } : { facingMode: 'environment' }), width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (mine !== run || !box.querySelector('video')) { got.getTracks().forEach(t => t.stop()); return; }
      stream = got;
      const video = box.querySelector('video');
      video.srcObject = got;
      // przedni aparat pokazujemy jak lustro, wtedy łatwiej trafić kodem
      const used = got.getVideoTracks()[0]?.getSettings?.() || {};
      video.classList.toggle('screen-off__mirror', used.facingMode === 'user');
      await video.play().catch(() => {});
      hint(mode?.hint || HINT);
      if (!cams.length) {
        cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput' && d.deviceId);
        cam = Math.max(0, cams.findIndex(d => d.deviceId === used.deviceId));
      }
      const flip = box.querySelector('[data-scan="flip"]');
      if (flip) flip.hidden = cams.length < 2;
      await reader();
      if (mine === run) look(video, mine);
    } catch (err) {
      if (mine !== run) return;
      if (/NotAllowed|Security/.test(err?.name)) fail('Aparat jest zablokowany', 'Zezwól tej stronie na aparat w ustawieniach przeglądarki (ikonka obok adresu) i spróbuj ponownie.');
      else if (/NotFound|Overconstrained/.test(err?.name)) fail('Nie widzę aparatu', mode ? 'Zeskanuj kod innym telefonem.' : 'Zeskanuj kod innym aparatem albo wyślij sobie link z telefonu.');
      else fail('Aparat się nie włączył', 'Zamknij inne aplikacje, które go używają, i spróbuj ponownie.');
    }
  }
  function stop() {
    run++;
    clearTimeout(timer);
    stream?.getTracks().forEach(t => t.stop());
    stream = null;
  }

  let loading = null;
  function reader() {
    return loading ||= new Promise((ok, no) => {
      if (window.jsQR) { ok(); return; }
      const s = document.createElement('script');
      s.src = 'js/vendor/jsqr.js?v=1';
      s.onload = ok;
      s.onerror = () => { loading = null; no(new Error('jsqr')); };
      document.head.appendChild(s);
    });
  }
  /** Łączy bez przeładowania strony, żeby pełny ekran został. Gdyby się nie udało w kilka sekund, otwiera zwykły link. */
  function join(url) {
    const q = new URL(url, location.href).searchParams, id = Number(q.get('ekran')), from = Date.now();
    mark(false);
    try { BadmintonScreen.connect(id, q.get('k')); } catch (_) { location.href = url; return; }
    const wait = setInterval(() => {
      if (openMatchId === id && document.querySelector('.match-page')) { clearInterval(wait); close(); }
      else if (Date.now() - from > 7000) { clearInterval(wait); location.href = url; }
    }, 100);
  }
  const canvas = document.createElement('canvas');
  function look(video, mine) {
    if (mine !== run) return;
    const w = video.videoWidth, h = video.videoHeight;
    if (w && h) {
      const k = Math.min(1, 900 / Math.max(w, h));
      canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
      const c = canvas.getContext('2d', { willReadFrequently: true });
      c.drawImage(video, 0, 0, canvas.width, canvas.height);
      const hit = window.jsQR(c.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' });
      if (hit?.data) {
        const url = (mode?.read || read)(hit.data);
        if (url && mode) {
          const { hit: done } = mode;
          close();
          done(url);
          return;
        }
        if (url) {
          stop();
          hint('Łączę z meczem…');
          box.querySelector('.screen-off__cam')?.classList.add('screen-off__cam--ok');
          join(url);
          return;
        }
        hint(mode?.bad || 'To nie jest kod ekranu meczu. W telefonie otwórz mecz i dotknij ikonki ekranu.');
      }
    }
    timer = setTimeout(() => look(video, mine), 160);
  }

  if (new URLSearchParams(location.search).get('ekran')) mark(false); // ktoś otworzył nowy link zwykłym aparatem
  const isTv = () => !!window.BadmintonTv?.isTv(); // telewizor nie ma aparatu, więc sam pokazuje kod
  if (pending() && !isTv()) show();
  window.BadmintonScan = { show: () => { mark(true); close(); if (isTv()) BadmintonTv.show(); else show(); }, read, pending, open: (opts = null) => { if (!opts && isTv()) { BadmintonTv.show(true); return; } show(true); mode = opts; void start(); } };
})();
