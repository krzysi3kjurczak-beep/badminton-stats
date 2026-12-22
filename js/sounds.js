/**
 * v427: dźwięki aplikacji — generowane na żywo przez Web Audio API.
 * Zero plików do pobrania, zero ruchu do sieci i do Supabase; ustawienia tylko w localStorage tego telefonu.
 *
 * Grupy (max 3 w ustawieniach):
 *   ui     — kliknięcia: pop, miotełka (sprzątanie), zgniecenie (usuwanie), migawka (zrzut), błąd
 *   match  — mecz: gwizdek (start meczu / seta), krótki gwizdek (koniec seta), podwójny gwizdek (koniec meczu), punkt
 *   notif  — powiadomienia: dzwonek, wiwat (złote), serduszko (bliska osoba i reakcje)
 */
(function () {
  const KEY = 'badminton-sounds';
  const GROUP_OF = {
    pop: 'ui', tap: 'ui', toggleOn: 'ui', toggleOff: 'ui', sweep: 'ui', crumple: 'ui', shutter: 'ui', error: 'ui', send: 'ui',
    whistle: 'match', whistleShort: 'match', whistleDouble: 'match', point: 'match', undo: 'match',
    ding: 'notif', cheer: 'notif', love: 'notif',
  };
  const DEFAULTS = { on: true, ui: true, match: true, notif: true };

  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let lastPlayAt = 0;
  let lastName = '';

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
    // zgniecenie i wrzucenie do kosza: trzaski papieru + głuche „bum”
    crumple: () => {
      for (let i = 0; i < 9; i++) {
        noise({ t: i * 0.028 + Math.random() * 0.012, dur: 0.035, peak: 0.28 + Math.random() * 0.15, filter: 'highpass', f0: 1600 + Math.random() * 2500, q: 0.7, attack: 0.002 });
      }
      tone({ type: 'sine', f0: 140, f1: 60, t: 0.3, dur: 0.16, peak: 0.35, attack: 0.004 });
      noise({ t: 0.3, dur: 0.08, peak: 0.12, filter: 'lowpass', f0: 600, q: 0.7 });
    },
    // migawka aparatu: „klik-klak”
    shutter: () => {
      noise({ dur: 0.03, peak: 0.45, filter: 'highpass', f0: 2500, q: 0.8, attack: 0.001 });
      tone({ type: 'square', f0: 1800, f1: 900, dur: 0.02, peak: 0.06, attack: 0.001 });
      noise({ t: 0.075, dur: 0.045, peak: 0.35, filter: 'bandpass', f0: 1400, q: 1.2, attack: 0.001 });
    },
    error: () => { tone({ type: 'triangle', f0: 330, f1: 250, dur: 0.12, peak: 0.2 }); tone({ type: 'triangle', f0: 250, f1: 200, t: 0.11, dur: 0.16, peak: 0.18 }); },
    send: () => { tone({ f0: 600, f1: 1200, dur: 0.12, peak: 0.16 }); noise({ dur: 0.14, peak: 0.08, filter: 'bandpass', f0: 1500, f1: 5000, q: 1 }); },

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
  function play(name, { force = false } = {}) {
    const fn = SOUNDS[name];
    if (!fn) return false;
    if (!force) {
      if (!settings.on || !settings[GROUP_OF[name]]) return false;
      if (document.visibilityState === 'hidden') return false;
    }
    const now = performance.now();
    if (name === 'pop' && now - lastPlayAt < 120) return false;
    if (name === lastName && now - lastPlayAt < 60) return false;
    const c = ensureCtx();
    if (!c) return false;
    if (c.state === 'suspended') c.resume().catch(() => {});
    lastPlayAt = now;
    lastName = name;
    try { fn(); } catch (_) { return false; }
    return true;
  }

  window.BadmintonSounds = {
    play,
    getSettings: () => ({ ...settings }),
    setSettings: saveSettings,
    anyOn,
    groupOf: name => GROUP_OF[name],
  };
})();
