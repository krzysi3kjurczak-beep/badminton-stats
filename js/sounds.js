/**
 * v427: dźwięki aplikacji — generowane na żywo przez Web Audio API.
 * Zero plików do pobrania, zero ruchu do sieci i do Supabase; ustawienia tylko w localStorage tego telefonu.
 *
 * Grupy (max 3 w ustawieniach):
 *   ui     — kliknięcia: pop, miotełka (sprzątanie), zgniecenie (usuwanie), koperta (przeczytane), łączenie w serię, migawka (zrzut), błąd
 *   match  — mecz: gwizdek (start meczu / seta), krótki gwizdek (koniec seta), podwójny gwizdek (koniec meczu), punkt, losowanie, uderzenie lotki (start seta)
 *   notif  — powiadomienia: dzwonek, wiwat (złote), serduszko (bliska osoba i reakcje)
 */
(function () {
  const KEY = 'badminton-sounds';
  const GROUP_OF = {
    pop: 'ui', tap: 'ui', toggleOn: 'ui', toggleOff: 'ui', sweep: 'ui', crumple: 'ui', shutter: 'ui', error: 'ui', send: 'ui', envelope: 'ui', join: 'ui', tourStep: 'ui', dice: 'ui',
    whistle: 'match', whistleShort: 'match', whistleDouble: 'match', point: 'match', undo: 'match', ratchet: 'match', shuttle: 'match',
    ding: 'notif', cheer: 'notif', love: 'notif',
  };
  // najkrótsza przerwa między tym samym dźwiękiem (ms); zgniecenie nie zabrzmi drugi raz przy komunikacie „Usunięto…”
  const MIN_GAP = { ratchet: 25, crumple: 1500 };
  const lastByName = {};
  const DEFAULTS = { on: true, ui: true, match: true, notif: true, vib: true };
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
      return raw && typeof raw === 'object' ? { ...DEFAULTS, ...raw } : { ...DEFAULTS };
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
    return !!settings.on && (settings.ui || settings.match || settings.notif);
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
    pop: () => {
      const f = 520 + Math.random() * 60;
      tone({ type: 'sine', f0: f * 1.5, f1: f * 0.75, dur: 0.07, peak: 0.22, attack: 0.002 });
    },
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
