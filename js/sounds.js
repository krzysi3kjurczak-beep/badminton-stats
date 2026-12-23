/**
 * v427: dźwięki aplikacji — generowane na żywo przez Web Audio API.
 * Zero plików do pobrania, zero ruchu do sieci i do Supabase; ustawienia tylko w localStorage tego telefonu.
 *
 * Grupy w ustawieniach:
 *   click  — klikanie: pop zwykłych guzików i przełączniki (v436 osobno)
 *   ui     — akcje: miotełka (sprzątanie), zgniecenie (usuwanie), koperta (przeczytane), łączenie w serię, migawka (zrzut), błąd
 *   match  — mecz: gwizdek (start meczu / seta), krótki gwizdek (koniec seta), podwójny gwizdek (koniec meczu), punkt, losowanie, uderzenie lotki (start seta)
 *   notif  — powiadomienia: dzwonek, wiwat (złote), serduszko (bliska osoba i reakcje)
 */
(function () {
  const KEY = 'badminton-sounds';
  const GROUP_OF = {
    pop: 'click', tap: 'click', toggleOn: 'click', toggleOff: 'click', sweep: 'ui', crumple: 'ui', shutter: 'ui', error: 'ui', send: 'ui', envelope: 'ui', join: 'ui', tourStep: 'ui', dice: 'ui', lock: 'ui', unlock: 'ui',
    whistle: 'match', whistleShort: 'match', whistleDouble: 'match', point: 'match', undo: 'match', ratchet: 'match', shuttle: 'match',
    ding: 'notif', cheer: 'notif', love: 'notif',
  };
  // najkrótsza przerwa między tym samym dźwiękiem (ms); zgniecenie nie zabrzmi drugi raz przy komunikacie „Usunięto…”
  const MIN_GAP = { ratchet: 25, crumple: 1500 };
  const lastByName = {};
  const DEFAULTS = { on: true, click: true, ui: true, match: true, notif: true, vib: true };
  /**
   * v430: wibracje (ms: drganie, przerwa, drganie…) — osobny przełącznik, działają też przy wyciszonych dźwiękach.
   * Punkt i zwykłe kliknięcia celowo bez wibracji.
   */
  const VIBRATIONS = {
    shuttle: [300],                       // start seta
    whistleShort: [130, 90, 130],           // koniec seta
    whistleDouble: [180, 90, 180, 90, 400], // koniec meczu
    dice: [40, 50, 35, 40, 30],
    ratchet: [25],
    crumple: [60],
    cheer: [70, 60, 70, 60, 220],         // sukcesy
    love: [80, 110, 130],                   // uderzenie serca
    error: [80, 70, 80],
  };
  const lastVibByName = {};

  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let lastPlayAt = 0;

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
    return !!settings.on && (settings.click || settings.ui || settings.match || settings.notif);
  }

  function ensureCtx() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC({ latencyHint: 'interactive' });
    } catch (_) {
      return null;
    }
    master = ctx.createGain();
    master.gain.value = 0.55;
    // łagodny kompresor — żadne dźwięki nie „strzelają” głośnością
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 4;
    master.connect(comp);
    comp.connect(ctx.destination);
    // 1 s białego szumu, używany przez miotełkę, migawkę, zgniecenie i wiwat
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }

  // Przeglądarki pozwalają włączyć dźwięk dopiero po geście użytkownika
  function unlock() {
    const c = ensureCtx();
    if (c && c.state === 'suspended') c.resume().catch(() => {});
  }
  ['pointerdown', 'touchstart', 'keydown'].forEach(ev => document.addEventListener(ev, unlock, { capture: true, passive: true }));

  /* ---------- klocki ---------- */
  function env(g, t, a, peak, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  function tone({ type = 'sine', f0, f1 = f0, t = 0, dur = 0.12, peak = 0.3, attack = 0.005, detune = 0 }) {
    const c = ctx;
    const at = c.currentTime + t;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.detune.value = detune;
    o.frequency.setValueAtTime(f0, at);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), at + dur);
    env(g, at, attack, peak, dur);
    o.connect(g); g.connect(master);
    o.start(at); o.stop(at + dur + 0.02);
  }

  function noise({ t = 0, dur = 0.1, peak = 0.3, filter = 'bandpass', f0 = 2000, f1 = f0, q = 1, attack = 0.004 }) {
    const c = ctx;
    const at = c.currentTime + t;
    const s = c.createBufferSource();
    s.buffer = noiseBuf;
    const f = c.createBiquadFilter();
    f.type = filter;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, at);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), at + dur);
    const g = c.createGain();
    env(g, at, attack, peak, dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(at, Math.random() * 0.5); s.stop(at + dur + 0.02);
  }

  /**
   * v436: dwie krótkie próbki (razem ok. 10 KB, wpisane w plik — bez pobierania).
   * Zatrzask z biblioteki „SFX Kit” (Wyzowl, pakiet npm sfx-brain-kit, licencja CC0) z dołożonym metalicznym brzmieniem.
   */
  const SAMPLES = {
    unlock: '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',
    lock: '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',
  };
  const sampleBufs = {};

  function loadSample(name) {
    if (!sampleBufs[name]) {
      const raw = atob(SAMPLES[name]);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      // postać z funkcjami zwrotnymi działa też w starszym Safari
      sampleBufs[name] = new Promise((ok, no) => ctx.decodeAudioData(bytes.buffer, ok, no));
      sampleBufs[name].catch(() => { delete sampleBufs[name]; });
    }
    return sampleBufs[name];
  }

  function sample(name, gain) {
    const c = ctx;
    loadSample(name).then(buf => {
      const src = c.createBufferSource();
      const g = c.createGain();
      g.gain.value = gain;
      src.buffer = buf;
      src.connect(g); g.connect(master);
      src.start();
    }).catch(() => {});
  }

  /** Gwizdek sędziowski: dwa bliskie tony ~2,9 kHz z szybkim „trylem” kulki + oddech. */
  function whistle(t, dur, peak = 0.22) {
    const c = ctx;
    const at = c.currentTime + t;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + 0.025);
    g.gain.setValueAtTime(peak, at + dur - 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 5200;
    const lfo = c.createOscillator();
    const lfoGain = c.createGain();
    lfo.frequency.value = 28 + Math.random() * 6;
    lfoGain.gain.value = 110;
    lfo.connect(lfoGain);
    [2850, 2925].forEach((f, i) => {
      const o = c.createOscillator();
      o.type = i ? 'triangle' : 'sine';
      o.frequency.value = f;
      lfoGain.connect(o.frequency);
      o.connect(lp);
      o.start(at); o.stop(at + dur + 0.02);
    });
    lp.connect(g); g.connect(master);
    lfo.start(at); lfo.stop(at + dur + 0.02);
    noise({ t, dur, peak: peak * 0.18, filter: 'bandpass', f0: 3000, q: 2, attack: 0.02 });
  }

  /* ---------- dźwięki ---------- */
  const SOUNDS = {
    // zwykły „pop” przy guzikach — krótki, miękki, z lekką zmianą wysokości (nie męczy)
    // v436: krótkie, niskie pyknięcie na jednej wysokości (bez pójścia w górę)
    pop: () => {
      const f = 385 + Math.random() * 20;
      tone({ type: 'sine', f0: f, f1: f * 0.95, dur: 0.075, peak: 0.44, attack: 0.002 });
      tone({ type: 'sine', f0: f * 2, dur: 0.045, peak: 0.08, attack: 0.002 }); // głośnik telefonu słabo gra same niskie tony
    },
    // v436: metaliczna kłódka — funkcje admina i PIN
    unlock: () => sample('unlock', 0.8),
    lock: () => sample('lock', 0.8),
    tap: () => tone({ type: 'sine', f0: 700, f1: 520, dur: 0.05, peak: 0.12, attack: 0.002 }),
    toggleOn: () => { tone({ f0: 520, f1: 660, dur: 0.06, peak: 0.18 }); tone({ f0: 780, f1: 990, t: 0.05, dur: 0.07, peak: 0.16 }); },
    toggleOff: () => { tone({ f0: 760, f1: 600, dur: 0.06, peak: 0.16 }); tone({ f0: 520, f1: 400, t: 0.05, dur: 0.07, peak: 0.15 }); },
    // miotełka: dwa szurnięcia filtrowanym szumem
    sweep: () => {
      noise({ dur: 0.22, peak: 0.35, filter: 'bandpass', f0: 1800, f1: 5200, q: 0.9, attack: 0.03 });
      noise({ t: 0.2, dur: 0.26, peak: 0.3, filter: 'bandpass', f0: 4800, f1: 1500, q: 0.9, attack: 0.03 });
    },
    // v429: wyrzucenie do kosza — jeden płynny świst w dół i miękkie „bum” na dnie (bez tykania, żeby nie myliło się z losowaniem)
    crumple: () => {
      noise({ dur: 0.3, peak: 0.42, filter: 'bandpass', f0: 2600, f1: 480, q: 0.9, attack: 0.09 });
      tone({ type: 'sine', f0: 520, f1: 150, dur: 0.27, peak: 0.07, attack: 0.06 });
      tone({ type: 'sine', f0: 165, f1: 72, t: 0.25, dur: 0.2, peak: 0.5, attack: 0.006 });
      noise({ t: 0.25, dur: 0.13, peak: 0.3, filter: 'lowpass', f0: 520, f1: 180, q: 0.6, attack: 0.006 });
    },
    // v428: koperta — papier się przesuwa, klapka lekko „puka” (przeczytane i nieprzeczytane tak samo)
    envelope: () => {
      noise({ dur: 0.17, peak: 0.36, filter: 'bandpass', f0: 1500, f1: 4200, q: 0.8, attack: 0.05 });
      noise({ t: 0.15, dur: 0.05, peak: 0.42, filter: 'bandpass', f0: 2600, f1: 1500, q: 0.9, attack: 0.003 });
      tone({ type: 'sine', f0: 420, f1: 260, t: 0.155, dur: 0.06, peak: 0.1, attack: 0.003 });
      noise({ t: 0.2, dur: 0.12, peak: 0.16, filter: 'bandpass', f0: 3400, f1: 2200, q: 0.8, attack: 0.03 });
    },
    // v428: łączenie w serię — dwa tony zbiegają się w jeden i „zatrzask”
    join: () => {
      tone({ type: 'sine', f0: 392, f1: 587, dur: 0.15, peak: 0.15, attack: 0.01 });
      tone({ type: 'sine', f0: 880, f1: 587, dur: 0.15, peak: 0.12, attack: 0.01 });
      noise({ t: 0.15, dur: 0.02, peak: 0.26, filter: 'bandpass', f0: 2400, q: 1.2, attack: 0.001 });
      tone({ type: 'triangle', f0: 587, t: 0.155, dur: 0.24, peak: 0.17, attack: 0.004 });
      tone({ type: 'sine', f0: 880, t: 0.165, dur: 0.24, peak: 0.08, attack: 0.004 });
    },
    // migawka aparatu: „klik-klak”
    shutter: () => {
      noise({ dur: 0.03, peak: 0.45, filter: 'highpass', f0: 2500, q: 0.8, attack: 0.001 });
      tone({ type: 'square', f0: 1800, f1: 900, dur: 0.02, peak: 0.06, attack: 0.001 });
      noise({ t: 0.075, dur: 0.045, peak: 0.35, filter: 'bandpass', f0: 1400, q: 1.2, attack: 0.001 });
    },
    error: () => { tone({ type: 'triangle', f0: 330, f1: 250, dur: 0.12, peak: 0.2 }); tone({ type: 'triangle', f0: 250, f1: 200, t: 0.11, dur: 0.16, peak: 0.18 }); },
    send: () => { tone({ f0: 600, f1: 1200, dur: 0.12, peak: 0.16 }); noise({ dur: 0.14, peak: 0.08, filter: 'bandpass', f0: 1500, f1: 5000, q: 1 }); },

    // v428: losowanie serwisu — jeden ząbek nakręcanego zegarka na każdy przeskok (strony minimalnie różnej wysokości)
    ratchet: ({ alt = false } = {}) => {
      const f = (alt ? 2950 : 2500) + Math.random() * 90;
      noise({ dur: 0.014, peak: 0.3, filter: 'bandpass', f0: f * 1.35, q: 1.6, attack: 0.001 });
      tone({ type: 'triangle', f0: f, f1: f * 0.82, dur: 0.02, peak: 0.1, attack: 0.001 });
      tone({ type: 'sine', f0: alt ? 640 : 560, f1: 380, dur: 0.018, peak: 0.1, attack: 0.001 });
    },
    // v428: rakieta trafia w lotkę — świst zamachu, suche „tok” naciągu i krótki pogłos strun
    shuttle: ({ delay = 0 } = {}) => {
      noise({ t: delay, dur: 0.15, peak: 0.09, filter: 'bandpass', f0: 700, f1: 2600, q: 1.1, attack: 0.1 });
      const t = delay + 0.13;
      noise({ t, dur: 0.028, peak: 0.55, filter: 'bandpass', f0: 2500, f1: 1500, q: 0.8, attack: 0.001 });
      tone({ type: 'triangle', f0: 1050, f1: 520, t, dur: 0.055, peak: 0.34, attack: 0.001 });
      tone({ type: 'sine', f0: 330, f1: 190, t, dur: 0.075, peak: 0.28, attack: 0.001 });
      tone({ type: 'sine', f0: 1480, t, dur: 0.13, peak: 0.05, attack: 0.002 });
      noise({ t: t + 0.03, dur: 0.16, peak: 0.05, filter: 'highpass', f0: 3200, q: 0.6, attack: 0.02 });
    },
    // v428: rzut kostką — stuka o stół coraz niżej i gęściej, na końcu się kładzie
    dice: () => {
      let at = 0;
      [0, 0.12, 0.1, 0.075, 0.055, 0.04, 0.03].forEach((gap, i) => {
        at += gap + Math.random() * 0.012;
        const k = 1 - i * 0.11;
        const f = 1500 + Math.random() * 900;
        noise({ t: at, dur: 0.018, peak: 0.42 * k, filter: 'bandpass', f0: f * 1.5, q: 1.1, attack: 0.001 });
        tone({ type: 'triangle', f0: f, f1: f * 0.7, t: at, dur: 0.028, peak: 0.2 * k, attack: 0.001 });
        tone({ type: 'sine', f0: 270 + Math.random() * 60, f1: 170, t: at, dur: 0.045, peak: 0.22 * k, attack: 0.001 });
      });
    },
    // v428: następny krok samouczka — dwa miękkie dzwonki w górę
    tourStep: () => {
      [[659, 0], [988, 0.085]].forEach(([f, t]) => {
        tone({ type: 'sine', f0: f, t, dur: 0.34, peak: 0.17, attack: 0.004 });
        tone({ type: 'sine', f0: f * 3, t, dur: 0.09, peak: 0.03, attack: 0.002 });
      });
    },
    whistle: () => whistle(0, 0.5),
    whistleShort: () => whistle(0, 0.22, 0.2),
    whistleDouble: () => { whistle(0, 0.2); whistle(0.3, 0.55); },
    point: () => { tone({ type: 'sine', f0: 880, f1: 1100, dur: 0.06, peak: 0.16, attack: 0.002 }); },
    undo: () => { tone({ type: 'sine', f0: 900, f1: 600, dur: 0.08, peak: 0.14, attack: 0.002 }); },

    // zwykłe powiadomienie: dwa „dzwoneczki”
    ding: () => {
      [[988, 0], [1319, 0.11]].forEach(([f, t]) => {
        tone({ type: 'sine', f0: f, t, dur: 0.5, peak: 0.2, attack: 0.004 });
        tone({ type: 'sine', f0: f * 2.01, t, dur: 0.25, peak: 0.05, attack: 0.004 });
      });
    },
    // złote: krótki wiwat (szum tłumu narasta) + fanfara C-E-G-C
    cheer: () => {
      noise({ dur: 0.9, peak: 0.16, filter: 'bandpass', f0: 900, f1: 1400, q: 0.6, attack: 0.18 });
      noise({ t: 0.05, dur: 0.8, peak: 0.1, filter: 'bandpass', f0: 2200, f1: 2800, q: 0.8, attack: 0.15 });
      [523, 659, 784, 1047].forEach((f, i) => {
        tone({ type: 'triangle', f0: f, t: i * 0.09, dur: i === 3 ? 0.55 : 0.18, peak: 0.17, attack: 0.006 });
        tone({ type: 'sine', f0: f * 2, t: i * 0.09, dur: 0.15, peak: 0.04 });
      });
    },
    // bliska osoba / reakcja: ciepły, delikatny akord w górę
    love: () => {
      [[659, 0], [831, 0.12], [988, 0.24]].forEach(([f, t]) => {
        tone({ type: 'sine', f0: f, t, dur: 0.6, peak: 0.15, attack: 0.02 });
        tone({ type: 'sine', f0: f, t, dur: 0.6, peak: 0.08, attack: 0.02, detune: 8 });
      });
    },
  };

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

  function play(name, { force = false, ...params } = {}) {
    const fn = SOUNDS[name];
    if (!fn) return false;
    if (!force) {
      vibrateFor(name); // przed sprawdzeniem wyciszenia — wibracje mają własny przełącznik
      if (!settings.on || !settings[GROUP_OF[name]]) return false;
      if (document.visibilityState === 'hidden') return false;
    }
    const now = performance.now();
    if (name === 'pop' && now - lastPlayAt < 120) return false;
    if (!force && now - (lastByName[name] ?? -1e9) < (MIN_GAP[name] || 60)) return false;
    const c = ensureCtx();
    if (!c) return false;
    if (c.state === 'suspended') c.resume().catch(() => {});
    lastPlayAt = now;
    lastByName[name] = now;
    try { fn(params); } catch (_) { return false; }
    return true;
  }

  window.BadmintonSounds = {
    play,
    getSettings: () => ({ ...settings }),
    setSettings: saveSettings,
    anyOn,
    vibrate,
    canVibrate,
    groupOf: name => GROUP_OF[name],
  };
})();
