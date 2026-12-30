/**
 * v438: dźwięki aplikacji — prawdziwe nagrania (fortepian, pizzicato, gwizdek, papier, metal) z js/sound-data.js.
 * Bez sieci i bez Supabase; ustawienia tylko w localStorage tego telefonu.
 *
 * Grupy w ustawieniach:
 *   click  — klikanie: miękki klawisz przy guzikach i przełączniki
 *   ui     — akcje: sprzątanie, usuwanie, koperta, seria, migawka, błąd, kłódka, planowanie i dołączanie do gry, raport
 *   match  — mecz: gwizdki, punkt, cofnięcie, losowanie serwisu, start seta, lotka setowa
 *   notif  — powiadomienia: dwie nuty, fanfara (złote), fortepian (bliska osoba), wysłanie reakcji
 */
(function () {
  const KEY = 'badminton-sounds';
  const GROUP_OF = {
    pop: 'click', toggleOn: 'click', toggleOff: 'click',
    sweep: 'ui', crumple: 'ui', shutter: 'ui', error: 'ui', send: 'ui', envelope: 'ui', join: 'ui', tourStep: 'ui', dice: 'ui', lock: 'ui', unlock: 'ui', plan: 'ui', joinGame: 'ui', report: 'ui', connected: 'ui', screenOn: 'ui', alarmSet: 'ui', swap: 'ui', hold: 'ui', // v515: zamiana stron (telefon i ekran), ładowanie przy przytrzymaniu
   
    whistle: 'match', whistleShort: 'match', whistleDouble: 'match', point: 'match', undo: 'match', ratchet: 'match', shuttle: 'match', setPoint: 'match', clearScore: 'match', fan0: 'fan', fan1: 'fan', fan2: 'fan', fan3: 'fan', fan4: 'fan', fan5: 'fan', // v528: własna grupa, jak pozostałe
    ding: 'notif', cheer: 'notif', love: 'notif', react: 'notif', winMatch: 'notif', loseMatch: 'notif', sadSent: 'notif', // v491: wynik meczu u grającego; wiadomość do bliskiej osoby po przegranej
    courtWarn: 'match', courtEnd: 'match', // v441: budzik na korcie razem z meczem
  };
  // najkrótsza przerwa między tym samym dźwiękiem (ms); zgniecenie nie zabrzmi drugi raz przy komunikacie „Usunięto…”
  const EVERYWHERE = new Set(['undo', 'clearScore']);
  const MIN_GAP = { ratchet: 25, crumple: 1500, error: 600, swap: 700 };
  const lastByName = {};
  const DEFAULTS = { on: true, click: true, ui: true, match: true, notif: true, vib: true, fan: true }; // fan: reakcje kibiców (obraz i dźwięk)
  /**
   * v430: wibracje (ms: drganie, przerwa, drganie…) — osobny przełącznik, działają też przy wyciszonych dźwiękach.
   * Punkt i zwykłe kliknięcia celowo bez wibracji.
   */
  const VIBRATIONS = {
    shuttle: [300],                       // start seta
    whistleShort: [130, 90, 130],           // koniec seta
    whistleDouble: [180, 90, 180, 90, 400], // koniec meczu
    dice: [20, 600, 45, 45, 40, 80, 35, 105, 30, 160, 30], // uderzenia kostek po potrząśnięciu
    ratchet: [25],
    crumple: [60],
    cheer: [70, 60, 70, 60, 220],         // sukcesy
    winMatch: [70, 60, 70, 60, 220],
    loseMatch: [260],
    sadSent: [80, 110, 130],
    alarmSet: [40, 60, 40],
    love: [80, 110, 130],                   // uderzenie serca
    react: [80, 110, 130],
    error: [80, 70, 80],
    courtWarn: [400, 200, 400],
    courtEnd: [600, 200, 600, 200, 900],
  };
  const lastVibByName = {};

  let ctx = null;
  let master = null; // głośność w aplikacji (v455: ekran meczu na tablecie ustawia ją telefon)
  let lastPlayAt = 0;
  let reviveTimer = 0, stale = false;

  function readSettings() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!raw || typeof raw !== 'object') return { ...DEFAULTS };
      // v436: klikanie wydzielone z dawnych „Kliknięć” — kto je wyłączył, ma wyłączone jedno i drugie
      return { ...DEFAULTS, click: raw.ui ?? DEFAULTS.ui, ...raw };
    } catch (_) {
      return { ...DEFAULTS };
    }
  }

  let settings = readSettings();

  function saveSettings(next) {
    settings = { ...settings, ...next };
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (_) {}
    return settings;
  }

  /** Czy cokolwiek gra — do ikonki głośniczka (przekreślony, gdy wszystko wyłączone). */
  function anyOn() {
    return !!settings.on && (settings.click || settings.ui || settings.match || settings.notif || settings.fan !== false);
  }

  function ensureCtx() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC({ latencyHint: 'interactive' });
      master = ctx.createGain();
      master.gain.value = settings.vol ?? 1;
      master.connect(ctx.destination);
    } catch (_) {
      return null;
    }
    // zaraz po pierwszym dotknięciu rozpakowujemy próbki, żeby grały bez opóźnienia
    Object.keys(DATA).forEach(name => { loadSample(name).catch(() => {}); });
    return ctx;
  }

  // Przeglądarki pozwalają włączyć dźwięk dopiero po geście użytkownika
  function unlock() {
    const c = ensureCtx();
    if (!c || c.state === 'running') return;
    // v487: po powrocie do przeglądarki bywa też „interrupted”; gdy wznowienie nic nie daje, budujemy dźwięk od nowa
    c.resume().catch(() => {});
    clearTimeout(reviveTimer);
    reviveTimer = setTimeout(() => { if (ctx === c && c.state !== 'running') stale = true; }, 700);
    if (stale) {
      stale = false;
      ctx = null;
      Object.keys(sampleBufs).forEach(k => { delete sampleBufs[k]; });
      try { void c.close(); } catch (_) {}
      ensureCtx()?.resume().catch(() => {});
    }
  }
  // v482: także na końcu dotknięcia; Chrome na Androidzie dopiero wtedy uznaje je za zgodę na dźwięk
  ['pointerdown', 'touchstart', 'keydown', 'pointerup', 'touchend', 'click'].forEach(ev => document.addEventListener(ev, unlock, { capture: true, passive: true }));

  /* ---------- próbki ---------- */
  const DATA = window.BADMINTON_SOUND_DATA || {};
  if (DATA.love) DATA.fan5 = DATA.love; // v523: serce od kibica brzmi jak powiadomienie osobiste
  if (DATA.sweep) DATA.clearScore = DATA.sweep; // to samo zamiatanie, ale w grupie meczu: gra na dodatkowym ekranie
  const sampleBufs = {};

  function loadSample(name) {
    if (!sampleBufs[name]) {
      const raw = atob(DATA[name]);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      // postać z funkcjami zwrotnymi działa też w starszym Safari
      sampleBufs[name] = new Promise((ok, no) => ctx.decodeAudioData(bytes.buffer, ok, no));
      sampleBufs[name].then(b => { lengths[name] = b.duration; }).catch(() => { delete sampleBufs[name]; });
    }
    return sampleBufs[name];
  }

  // Głośność jest wyrównana już w nagraniach (klik najciszej, wygrana i gwizdek najgłośniej).
  // Częste dźwięki grają za każdym razem odrobinę inaczej — mniej męczą.
  const VARY = { pop: 0.05, point: 0.04, undo: 0.04, ratchet: 0.03 };

  const lastSrc = {};
  const lengths = {};

  function stop(name) {
    try { lastSrc[name]?.stop(); } catch (_) {}
  }

  function sample(name, { delay = 0, alt = false, offset = 0 } = {}) {
    const c = ctx;
    const at = c.currentTime + delay;
    loadSample(name).then(buf => {
      const src = c.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = (alt ? 0.88 : 1) * (1 + (Math.random() * 2 - 1) * (VARY[name] || 0));
      src.connect(master);
      src.start(Math.max(at, c.currentTime), offset);
      lastSrc[name] = src;
    }).catch(() => {});
  }

  /**
   * Odtwarza dźwięk, jeśli jego grupa jest włączona. `force` — próbka w ustawieniach (gra zawsze).
   * Pop w tym samym momencie co dźwięk konkretnej akcji jest pomijany (bez dublowania).
   */
  function canVibrate() {
    return typeof navigator.vibrate === 'function';
  }

  function vibrate(pattern) {
    if (!settings.vib || !canVibrate() || document.visibilityState === 'hidden') return false;
    // v431: drgań krótszych niż ok. 35 ms na wielu telefonach w ogóle nie czuć
    const p = typeof pattern === 'number' ? Math.max(35, pattern) : pattern;
    try { return navigator.vibrate(p); } catch (_) { return false; }
  }

  function vibrateFor(name) {
    const pattern = VIBRATIONS[name];
    if (!pattern) return;
    const now = performance.now();
    if (now - (lastVibByName[name] ?? -1e9) < (MIN_GAP[name] || 60)) return;
    lastVibByName[name] = now;
    vibrate(pattern);
  }

  function play(name, { force = false, group = GROUP_OF[name], ...params } = {}) {
    if (!DATA[name]) return false;
    // v455: gdy mecz jest na tablecie, dźwięki meczu grają tylko tam (`court` = pilot z opaski, reszta `force` to próbki w ustawieniach)
    // v518: cofnięcie i wyczyszczenie punktów słychać i tu, i na tablecie, tak jak zmianę stron
    const elsewhere = ['match', 'fan'].includes(GROUP_OF[name]) && !EVERYWHERE.has(name) && (!force || params.court) && !!window.BadmintonScreen?.mutesPhone();
    if (!force) {
      vibrateFor(name); // przed sprawdzeniem wyciszenia — wibracje mają własny przełącznik
      if (!settings.on || !settings[group]) return false;
      if (document.visibilityState === 'hidden') return false;
    }
    if (elsewhere) return false;
    const now = performance.now();
    if (name === 'pop' && now - lastPlayAt < 120) return false;
    if (!force && now - (lastByName[name] ?? -1e9) < (MIN_GAP[name] || 60)) return false;
    const c = ensureCtx();
    if (!c) return false;
    if (c.state === 'suspended') c.resume().catch(() => {});
    lastPlayAt = now;
    lastByName[name] = now;
    try { sample(name, params); } catch (_) { return false; }
    return true;
  }

  window.BadmintonSounds = {
    play,
    stop,
    length: name => lengths[name] || 0,
    getSettings: () => ({ ...settings }),
    setSettings: saveSettings,
    anyOn,
    ready: () => ctx?.state === 'running',
    wake: unlock, // drugi ekran próbuje bez dotknięcia; wiele telewizorów na to pozwala
    setVolume(v) {
      saveSettings({ vol: Math.min(1, Math.max(0, Number(v) || 0)) });
      if (master) master.gain.value = settings.vol;
    },
    vibrate,
    canVibrate,
    groupOf: name => GROUP_OF[name],
  };
})();
