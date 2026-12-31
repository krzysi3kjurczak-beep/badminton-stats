/**
 * Chmura Supabase — logowanie, profil użytkownika (app_state) i wspólna liga (league_state).
 * Wymaga: config.js + biblioteka @supabase/supabase-js (CDN w index.html).
 */
(function () {
  /* ===== v445: tryb testowy =====
     Prawdziwa liga to wiersz „default”. W trybie testowym (wiersz „mode”) wszyscy pracują na kopii „test”,
     a dane na telefonie mają osobne miejsce (klucze z końcówką „:test-…”), więc prawdziwe czekają nietknięte.
     Zmiana trybu = przeładowanie strony. Baza (supabase/test_mode.sql) sama pilnuje, żeby nic nie pomylić. */
  const MODE_KEY = 'badminton-test-mode';
  const MODE_ROW = 'mode';
  const MODE_CHECK_MS = 2 * 60 * 1000;
  function readMode() {
    try { return JSON.parse(localStorage.getItem(MODE_KEY) || 'null') || {}; } catch (_) { return {}; }
  }
  const bootMode = readMode();
  const testMode = bootMode.on && bootMode.id ? bootMode : null;
  let modeCheckedAt = 0;
  let modeSwitching = false;

  /** Klucz pamięci telefonu dla bieżącego trybu. */
  function modeKey(key, mode = testMode) {
    return mode?.on ? `${key}:${mode.id}` : key;
  }

  function dropTestStorage(keepId = null) {
    try {
      Object.keys(localStorage)
        .filter(k => /:test-\d+(:|$)/.test(k) && !(keepId && k.includes(`:${keepId}`)))
        .forEach(k => localStorage.removeItem(k));
    } catch (_) {}
  }
  dropTestStorage(testMode?.id);
  window.BadmintonTestMode = testMode;
  window.badmintonModeKey = modeKey;

  function switchMode(next) {
    if (modeSwitching) return true;
    // bezpiecznik: gdyby coś przełączało w kółko, strona nie przeładowuje się bez końca
    let jumps = [];
    try { jumps = JSON.parse(sessionStorage.getItem('badminton-mode-jumps') || '[]').filter(t => Date.now() - t < 60000); } catch (_) {}
    if (jumps.length >= 3) return false;
    modeSwitching = true;
    try {
      sessionStorage.setItem('badminton-mode-jumps', JSON.stringify([...jumps, Date.now()]));
      dropTestStorage(next.on ? next.id : null);
      if (next.on) {
        const real = localStorage.getItem('badminton-app-state');
        if (real) {
          try { localStorage.setItem(modeKey('badminton-app-state', next), real); } catch (_) {
            // pełna pamięć: wystarczy sesja, liga przyjdzie z chmury
            localStorage.setItem(modeKey('badminton-app-state', next), JSON.stringify({ stateVersion: JSON.parse(real).stateVersion, userSession: JSON.parse(real).userSession }));
          }
        }
      }
      localStorage.setItem(MODE_KEY, JSON.stringify(next));
    } catch (_) {}
    window.location.reload();
    return true;
  }

  /** Czy tryb w chmurze jest inny niż na telefonie (wtedy przełącza). Bez zmian kosztuje kilkadziesiąt bajtów. */
  async function checkMode({ force = false } = {}) {
    if (modeSwitching) return true;
    if (!force && Date.now() - modeCheckedAt < MODE_CHECK_MS) return false;
    if (!isConfigured() || !getClient() || !navigator.onLine) return false;
    modeCheckedAt = Date.now();
    try {
      const head = await getClient().from('league_state').select('updated_at').eq('league_id', MODE_ROW).maybeSingle();
      if (head.error) return false;
      if (!head.data) return testMode ? switchMode({ on: false }) : false;
      if (head.data.updated_at === readMode().updatedAt) return false;
      const { data, error } = await getClient().from('league_state').select('payload, updated_at').eq('league_id', MODE_ROW).maybeSingle();
      if (error || !data?.payload) return false;
      return applyModeRow(data);
    } catch (_) {
      return false;
    }
  }

  function applyModeRow(row) {
    const p = row?.payload;
    if (!p || typeof p !== 'object') return false;
    const next = p.on && p.id ? { on: true, id: p.id, startedAt: p.startedAt, base: p.base || {}, updatedAt: row.updated_at } : { on: false, updatedAt: row.updated_at };
    if ((next.on ? next.id : null) !== (testMode?.id || null)) return switchMode(next);
    try { localStorage.setItem(MODE_KEY, JSON.stringify(next)); } catch (_) {}
    return false;
  }

  /** Baza odrzuciła zapis, bo tryb się zmienił — sprawdź go od razu. */
  function noteModeError(err) {
    if (/TEST_MODE/.test(err?.message || '')) void checkMode({ force: true });
  }

  /** buildSeed: zmyśleni zawodnicy i ich mecze, policzeni już po wysłaniu ostatnich zmian (numery nie mogą się pokryć). */
  async function startTestMode(buildSeed) {
    await setTestMode('test_mode_start', () => ({ p_seed: buildSeed?.() || {} }));
  }

  async function endTestMode() {
    await setTestMode('test_mode_end');
  }

  async function setTestMode(fn, getArgs) {
    if (!currentUser) throw new Error('Brak sesji');
    if (!navigator.onLine) throw new Error('Brak internetu');
    clearTimeout(pushTimer);
    try { await flushPush(); } catch (_) { throw new Error('Nie udało się zapisać ostatnich zmian. Spróbuj za chwilę'); }
    if (fn === 'test_mode_start' && hasUnsentChanges()) throw new Error('Zapisuję jeszcze ostatnie zmiany. Spróbuj za chwilę');
    const { error } = await getClient().rpc(fn, getArgs?.());
    if (error) {
      if (/SEED_TAKEN/.test(error.message)) throw new Error('Ktoś właśnie coś dodał. Spróbuj jeszcze raz');
      if (/Not allowed/i.test(error.message)) throw new Error('Może to zrobić tylko admin');
      if (error.code === 'PGRST202' || /could not find|does not exist/i.test(error.message)) throw new Error('Brakuje funkcji w Supabase (test_mode.sql)');
      throw error;
    }
    modeCheckedAt = 0;
    await checkMode({ force: true });
  }

  const SYNC_META_KEY = modeKey('badminton-sync-meta');
  const PUSH_DEBOUNCE_MS = 1200;
  const DEFAULT_LEAGUE_ID = 'default';

  let client = null;
  let hooks = null;
  let pushTimer = null;
  let currentUser = null;
  let syncStatus = 'idle';
  let leagueChannel = null;
  let applyingRemoteLeague = false;

  /**
   * v318 — oszczędzanie transferu (egress) bez spowalniania synchronizacji:
   * - leagueRowCache: ostatnia znana wersja wiersza league_state (z pobrania, Realtime lub własnego pusha).
   *   pullFromLeague() najpierw pyta tylko o updated_at; pełny payload (~600 kB) pobiera tylko gdy się zmienił.
   * - lastSyncedLeagueFp: odcisk ligi bez tykających pól zegarów. Cichy push co 4 s (pushLeagueQuiet)
   *   pomija wysyłkę, gdy lokalnie nic się nie zmieniło poza zegarem (każde urządzenie liczy zegar samo).
   */
  let leagueRowCache = null;
  /**
   * v509: transfer. `cloudBase` = dokładnie to, co ostatnio oddała baza, razem ze skrótami części ligi (nigdy nasze własne zmiany).
   * Funkcja league_delta porównuje skróty i oddaje tylko części, które są inne, więc po punkcie idzie ok. 2 kB zamiast całej ligi.
   * Zapisana w pamięci urządzenia: start aplikacji też nie pobiera wszystkiego od nowa. Na żywo przychodzi tylko sygnał z league_pulse.
   */
  let cloudBase; // undefined = jeszcze nie czytane z pamięci
  let deltaOk = null; // false = baza bez league_delta: jak dawniej, cała liga
  let pulseAtMs = 0;
  let catchUpAgain = false;
  let leagueLive = false;
  let lastPollAt = 0;
  let baseTimer = null;
  let lastSyncedLeagueFp = null;
  /**
   * v409 — każde urządzenie dochodzi do tego samego stanu:
   * - UNSENT_KEY: na urządzeniu są zmiany, których chmura jeszcze nie potwierdziła (przetrwa zamknięcie aplikacji),
   * - retryTimer: nieudana wysyłka ponawia się sama (5 s → 60 s), także po powrocie zasięgu,
   * - processedUpdatedAtMs: wersja ligi już wczytana na to urządzenie; co POLL_MS sprawdzamy tylko updated_at.
   */
  const UNSENT_KEY = modeKey('badminton-league-unsent');
  const BACKUP_KEY = modeKey('badminton-league-backup');
  const RETRY_MIN_MS = 5000;
  const RETRY_MAX_MS = 60000;
  const POLL_MS = 30000;
  let mutationSeq = 0;
  let retryTimer = null;
  let retryDelay = RETRY_MIN_MS;
  let pollTimer = null;
  let catchUpRunning = false;
  let processedUpdatedAtMs = 0;
  let spectatorReplaced = false;
  const VOLATILE_LEAGUE_KEYS = new Set(['elapsedSec', 'lastTickAt', 'serveSec', 'serveTickAt']);

  function cloneJson(value) {
    if (value == null) return value;
    if (typeof structuredClone === 'function') return structuredClone(value);
    return JSON.parse(JSON.stringify(value));
  }

  function rememberLeagueRow(row) {
    if (!row?.payload) return;
    leagueRowCache = {
      updatedAtMs: parseCloudTime(row.updated_at),
      updated_at: row.updated_at,
      payload: cloneJson(row.payload),
    };
  }

  function leagueFingerprint(league) {
    if (!league) return null;
    try {
      return JSON.stringify(league, (k, v) => (VOLATILE_LEAGUE_KEYS.has(k) ? undefined : v));
    } catch (_) {
      return null;
    }
  }

  /** Czy lokalna liga nie ma zmian niewysłanych do chmury (pomijając zegary). */
  function isLocalLeagueClean() {
    return lastSyncedLeagueFp !== null && leagueFingerprint(getLeagueState()) === lastSyncedLeagueFp;
  }

  function markLeagueSynced(league) {
    lastSyncedLeagueFp = leagueFingerprint(league || getLeagueState());
  }

  function hasUnsentChanges() {
    try { return localStorage.getItem(UNSENT_KEY) === '1'; } catch (_) { return false; }
  }

  function markUnsent() {
    mutationSeq++;
    try { localStorage.setItem(UNSENT_KEY, '1'); } catch (_) {}
  }

  /** Czyści znacznik tylko, gdy w trakcie wysyłki nic nowego nie doszło. */
  function markSent(seq) {
    clearTimeout(retryTimer);
    retryTimer = null;
    retryDelay = RETRY_MIN_MS;
    if (seq !== mutationSeq) return;
    try { localStorage.setItem(UNSENT_KEY, '0'); } catch (_) {}
  }

  function scheduleRetry() {
    if (retryTimer) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (!navigator.onLine) {
        scheduleRetry();
        return;
      }
      if (currentUser) flushPush().catch(() => {});
      else pushRefereeGuestMatch().catch(() => {});
    }, retryDelay);
    retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
  }

  /** Kibic niczego nie tworzy — u niego zawsze obowiązuje stan z chmury. */
  function isReadOnlyDevice() {
    return !currentUser && !!hooks?.isReadOnly?.() && !hasUnsentChanges();
  }

  function cfg() {
    return window.APP_CONFIG || {};
  }

  function leagueId() {
    return testMode ? 'test' : cfg().leagueId || DEFAULT_LEAGUE_ID;
  }

  function isConfigured() {
    const c = cfg();
    if (!c.supabaseUrl || !c.supabaseAnonKey) return false;
    if (c.supabaseUrl.includes('TWOJ-PROJEKT') || c.supabaseAnonKey.includes('TWOJ-ANON')) return false;
    return c.supabaseUrl.includes('supabase.co');
  }

  function isReady() {
    return isConfigured() && !!getClient();
  }

  function getClient() {
    if (!isConfigured()) return null;
    if (!window.supabase?.createClient) return null;
    if (!client) {
      client = window.supabase.createClient(cfg().supabaseUrl, cfg().supabaseAnonKey);
    }
    return client;
  }

  function syncMetaStorageKey() {
    return currentUser?.id ? `${SYNC_META_KEY}:${currentUser.id}` : SYNC_META_KEY;
  }

  function getSyncMeta() {
    try {
      const key = syncMetaStorageKey();
      let raw = localStorage.getItem(key);
      if (!raw && currentUser?.id) {
        raw = localStorage.getItem(SYNC_META_KEY);
        if (raw) localStorage.setItem(key, raw);
      }
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function setSyncMeta(patch) {
    const key = syncMetaStorageKey();
    const next = { ...getSyncMeta(), ...patch };
    localStorage.setItem(key, JSON.stringify(next));
  }

  function setStatus(status, detail) {
    syncStatus = status;
    if (hooks?.onStatusChange) hooks.onStatusChange(status, detail);
  }

  function authRedirectUrl() {
    return window.location.origin + window.location.pathname;
  }

  function isPasswordRecoveryUrl() {
    const hash = window.location.hash || '';
    return hash.includes('type=recovery') || hash.includes('type%3Drecovery');
  }

  function parseCloudTime(iso) {
    return iso ? Date.parse(iso) : 0;
  }

  /** Chmura ma więcej danych niż lokalnie (np. samotny zawodnik bez meczów po błędnym syncu). */
  function cloudLeagueShouldWin(localLeague, cloudPayload) {
    if (isEmptyLeaguePayload(cloudPayload)) return null;
    if (isEmptyLeaguePayload(localLeague)) return { merge: false };
    const lm = localLeague.matches?.length || 0;
    const cm = cloudPayload.matches?.length || 0;
    const lp = localLeague.players?.length || 0;
    const cp = cloudPayload.players?.length || 0;
    const lt = localLeague.teams?.length || 0;
    const ct = cloudPayload.teams?.length || 0;
    if (cm > 0 && lm === 0) return { merge: false };
    if (lm === 0 && (cp > lp || ct > lt)) return { merge: false };
    if (cm > lm || cp > lp || ct > lt) return { merge: true };
    return null;
  }

  const TOMBSTONE_KINDS = ['matches', 'players', 'teams'];

  /** v328: czy chmura zna usunięcia, których to urządzenie jeszcze nie ma. */
  function hasUnseenCloudTombstones(localPayload, cloudPayload) {
    const cloudTs = cloudPayload?.tombstones || {};
    const localTs = localPayload?.tombstones || {};
    return TOMBSTONE_KINDS.some(kind => Object.keys(cloudTs[kind] || {})
      .some(id => (Number(cloudTs[kind][id]) || 0) > 0 && !localTs[kind]?.[id]));
  }

  /** v328: suma usunięć z obu stron (usunięcie jest trwałe — wygrywa nowszy znacznik). */
  function mergeTombstoneMaps(a, b) {
    const out = {};
    TOMBSTONE_KINDS.forEach(kind => {
      out[kind] = {};
      [a?.[kind] || {}, b?.[kind] || {}].forEach(src => {
        Object.entries(src).forEach(([id, ts]) => {
          const t = Number(ts) || 0;
          if (t > 0) out[kind][id] = Math.max(out[kind][id] || 0, t);
        });
      });
    });
    return out;
  }

  /** v328: lokalna liga po odjęciu tego, co chmura już usunęła. */
  function withoutCloudDeleted(localPayload, cloudPayload) {
    if (!localPayload) return localPayload;
    return withoutLocallyDeleted(localPayload, { tombstones: cloudPayload?.tombstones || {} });
  }

  const entityStamp = x => Number(x?.updatedAt) || 0;

  /** v409: czy `source` ma mecz, zawodnika lub drużynę, których `target` nie ma (z pominięciem usuniętych). */
  function hasEntitiesMissingIn(target, source, { orNewer = false, kinds = TOMBSTONE_KINDS } = {}) {
    return kinds.some(kind => {
      const have = new Map((target?.[kind] || []).map(x => [String(x.id), entityStamp(x)]));
      const deleted = target?.tombstones?.[kind] || {};
      return (source?.[kind] || []).some(x => {
        const id = String(x.id);
        if (deleted[id]) return false;
        return !have.has(id) || (orNewer && entityStamp(x) > have.get(id));
      });
    });
  }

  /** Nie nadpisuj lokalnych zmian starszym stanem z chmury (merge=false kasuje mecze spoza payloadu). */
  function resolveLeagueApplyMode(cloudReset, localReset, cloudUpdatedAt, leagueLocalUpdatedAt, localLeague, cloudPayload) {
    if (cloudReset > localReset && !isEmptyLeaguePayload(cloudPayload)) return { apply: true, merge: false };
    // v455: zmiany zrobione bez internetu na starym stanie meczu ustępują chmurze (scalanie: cloudWins)
    if (!isEmptyLeaguePayload(cloudPayload) && hooks?.hasStaleEdits?.(cloudPayload)) return { apply: true, merge: true };
    // v328: usunięcia z chmury zawsze trafiają na urządzenie (inaczej stara kopia „bogatsza” wskrzeszała usunięte mecze)
    const unseenDeletes = hasUnseenCloudTombstones(localLeague, cloudPayload);
    // v409: „bogatsza” kopia nie zwalnia z pobrania — mogła powstać dawno i nie znać nowych meczów z chmury
    if (!isEmptyLeaguePayload(cloudPayload) && hasEntitiesMissingIn(localLeague, cloudPayload, { orNewer: true })) {
      return { apply: true, merge: !isEmptyLeaguePayload(localLeague) };
    }
    if (!unseenDeletes && localLeagueRicherThanCloud(localLeague, cloudPayload)) {
      return { apply: false, merge: false };
    }
    const cloudWins = cloudLeagueShouldWin(withoutCloudDeleted(localLeague, cloudPayload), cloudPayload);
    if (cloudWins) return { apply: true, merge: cloudWins.merge };
    if (cloudReset > localReset) return { apply: true, merge: false };
    if (unseenDeletes) return { apply: true, merge: true };
    if (cloudUpdatedAt > leagueLocalUpdatedAt) return { apply: true, merge: true };
    return { apply: false, merge: false };
  }

  function isEmptyLeaguePayload(payload) {
    if (!payload || typeof payload !== 'object') return true;
    return !(payload.matches?.length > 0 || payload.players?.length > 0 || payload.teams?.length > 0);
  }

  /** Im wyżej, tym „bogatsza” liga — do wykrywania regresji przy pushu. */
  function leagueRichness(payload) {
    if (!payload || typeof payload !== 'object') return 0;
    return (payload.matches?.length || 0) * 10000
      + (payload.players?.length || 0) * 100
      + (payload.teams?.length || 0);
  }

  function countAuthLinkedPlayers(payload) {
    return (payload?.players || []).filter(p => p && !p.isGuest && p.authUserId).length;
  }

  /**
   * v317: chmura „widziana” po odjęciu encji, które lokalnie mają tombstone.
   * Bez tego każde usunięcie zawodnika/meczu/drużyny wyglądało jak regresja i push był blokowany
   * (usunięty wracał po odświeżeniu).
   */
  function withoutLocallyDeleted(cloudPayload, localPayload) {
    const ts = localPayload?.tombstones || {};
    const alive = (items, kind) => {
      const map = ts[kind] || {};
      return (items || []).filter(x => !(x && (map[String(x.id)] || map[x.id])));
    };
    return {
      ...cloudPayload,
      players: alive(cloudPayload.players, 'players'),
      teams: alive(cloudPayload.teams, 'teams'),
      matches: alive(cloudPayload.matches, 'matches'),
    };
  }

  function isLeagueRegression(localPayload, cloudPayloadRaw) {
    if (!cloudPayloadRaw || isEmptyLeaguePayload(cloudPayloadRaw)) return false;
    const cloudPayload = withoutLocallyDeleted(cloudPayloadRaw, localPayload);
    const lm = localPayload?.matches?.length || 0;
    const cm = cloudPayload.matches?.length || 0;
    const lt = localPayload?.teams?.length || 0;
    const ct = cloudPayload.teams?.length || 0;
    if (lm < cm || lt < ct) return true;
    const localAuth = countAuthLinkedPlayers(localPayload);
    const cloudAuth = countAuthLinkedPlayers(cloudPayload);
    if (localAuth > cloudAuth) return false;
    return leagueRichness(localPayload) < leagueRichness(cloudPayload);
  }

  function localLeagueRicherThanCloud(localLeague, cloudPayload) {
    return leagueRichness(localLeague) > leagueRichness(cloudPayload);
  }

  function extractLeagueFromPayload(payload) {
    if (!payload || typeof payload !== 'object') return null;
    return {
      stateVersion: payload.stateVersion || 1,
      leagueResetAt: payload.leagueResetAt || 0,
      players: payload.players || [],
      teams: payload.teams || [],
      matches: payload.matches || [],
      tombstones: payload.tombstones || { matches: {}, players: {}, teams: {} },
    };
  }

  function extractUserFromPayload(payload) {
    if (!payload?.userSession) return null;
    return {
      stateVersion: payload.stateVersion || 1,
      userSession: payload.userSession,
    };
  }

  function getLeagueState() {
    if (hooks?.getLeagueState) return hooks.getLeagueState();
    const full = hooks?.getState?.();
    return extractLeagueFromPayload(full);
  }

  function getUserState() {
    if (hooks?.getUserState) return hooks.getUserState();
    const full = hooks?.getState?.();
    return extractUserFromPayload(full) || { stateVersion: 1, userSession: full?.userSession || {} };
  }

  /** Zapis niezależny od kolejności pól (baza oddaje je w swojej kolejności), bez tykających zegarów. */
  function canon(v) {
    if (Array.isArray(v)) return `[${v.map(x => canon(x === undefined ? null : x)).join()}]`;
    if (v && typeof v === 'object') {
      return `{${Object.keys(v).filter(k => v[k] !== undefined && !VOLATILE_LEAGUE_KEYS.has(k)).sort().map(k => `${JSON.stringify(k)}:${canon(v[k])}`).join()}}`;
    }
    return JSON.stringify(v ?? null);
  }
  let lastUserPrint = '';

  /** Czy to samo jest już w chmurze (kolejność pól i meczów nie ma znaczenia). Kończy przy pierwszej różnicy. */
  function cloudHasAll(league, cloudPayload) {
    if (isLocalLeagueClean()) return true;
    if (!league || !cloudPayload) return false;
    const equal = (x, y) => x === y || JSON.stringify(x) === JSON.stringify(y) || canon(x) === canon(y);
    const cloud = new Map((cloudPayload.matches || []).map(m => [String(m?.id), m]));
    if ((league.matches || []).length !== cloud.size || !league.matches.every(m => cloud.has(String(m?.id)) && equal(m, cloud.get(String(m?.id))))) return false;
    const keys = new Set([...Object.keys(league), ...Object.keys(cloudPayload)]);
    keys.delete('matches');
    keys.delete('testId'); // znacznik trybu testowego, dopisywany przy zapisie
    for (const k of keys) if (!equal(league[k], cloudPayload[k])) return false;
    markLeagueSynced(league);
    return true;
  }

  async function pullFromCloud(userId) {
    const sb = getClient();
    const { data, error } = await sb
      .from('app_state')
      .select('payload, updated_at')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;
    rememberCloudPin(data);
    lastUserPrint = data?.payload ? `${userId}|${canon(data.payload)}` : '';
    return data;
  }

  /** v350: PIN z chmury — undefined = jeszcze nie sprawdzony, null = brak. Pusty PIN urządzenia nigdy go nie nadpisuje. */
  let cloudPin;
  function rememberCloudPin(row) {
    const s = row?.payload?.userSession;
    cloudPin = s?.pinHash && s?.pinKey ? { pinHash: s.pinHash, pinKey: s.pinKey } : null;
  }

  function forgetPin() {
    cloudPin = null;
  }

  function readCloudBase() {
    if (cloudBase === undefined) {
      try { cloudBase = JSON.parse(localStorage.getItem(modeKey('badminton-cloud-base')) || 'null'); } catch (_) { cloudBase = null; }
      if (!cloudBase?.payload || !cloudBase.k || !cloudBase.m || cloudBase.league !== leagueId()) cloudBase = null;
    }
    return cloudBase;
  }
  function saveCloudBase() {
    if (baseTimer) return;
    baseTimer = setTimeout(() => {
      baseTimer = null;
      try { localStorage.setItem(modeKey('badminton-cloud-base'), JSON.stringify(cloudBase)); } catch (_) { try { localStorage.removeItem(modeKey('badminton-cloud-base')); } catch (_) {} }
    }, 3000);
  }

  /** Składa ligę z tego, co już mamy, i z części, które się zmieniły. null = coś się nie zgadza, trzeba pobrać całość. */
  function applyDelta(base, d) {
    const old = new Map((base?.payload?.matches || []).map(m => [String(m?.id), m]));
    const fresh = new Map(d.m.map(m => [String(m?.id), m]));
    const ids = d.ids.map(String);
    if (new Set(ids).size !== ids.length) return null;
    const payload = {}, k = {}, m = {};
    for (const key of d.keys) {
      if (key in d.kt) { payload[key] = d.k[key]; k[key] = d.kt[key]; }
      else if (base && key in base.payload && base.k[key]) { payload[key] = base.payload[key]; k[key] = base.k[key]; }
      else return null;
    }
    payload.matches = [];
    for (const id of ids) {
      const x = fresh.get(id) || old.get(id), tag = d.mt[id] || base?.m[id];
      if (!x || !tag) return null;
      payload.matches.push(x);
      m[id] = tag;
    }
    return { league: leagueId(), payload, updated_at: d.updated_at, k, m };
  }

  /** undefined = funkcji nie ma albo się nie udało (wtedy zwykłe pobranie), null = nie ma ligi. */
  async function pullLeagueDelta() {
    if (deltaOk === false) return undefined;
    const base = readCloudBase();
    const { data, error } = await getClient().rpc('league_delta', { p_league: leagueId(), p_tags: base ? { k: base.k, m: base.m } : {} });
    if (error) {
      if (/PGRST202|42883|404|not find|does not exist/i.test(`${error.code} ${error.message}`)) {
        deltaOk = false;
        if (leagueChannel) { unsubscribeLeague(); subscribeLeagueUpdates(); }
      }
      return undefined;
    }
    if (!data) return null;
    if (!Array.isArray(data.ids) || !Array.isArray(data.keys) || !Array.isArray(data.m) || !data.k || !data.kt || !data.mt) return undefined;
    deltaOk = true;
    const next = applyDelta(base, data);
    if (!next) { cloudBase = null; return undefined; }
    cloudBase = next;
    saveCloudBase();
    return { payload: cloneJson(next.payload), updated_at: next.updated_at };
  }

  async function pullFromLeagueFull() {
    const sb = getClient();
    const delta = await pullLeagueDelta();
    if (delta !== undefined) {
      rememberLeagueRow(delta);
      return delta;
    }
    const { data, error } = await sb
      .from('league_state')
      .select('payload, updated_at')
      .eq('league_id', leagueId())
      .maybeSingle();
    if (error) throw error;
    rememberLeagueRow(data);
    return data;
  }

  /** Najpierw tylko updated_at (kilkadziesiąt bajtów); pełny payload tylko gdy chmura się zmieniła. */
  let headAt = 0; // kiedy ostatnio baza potwierdziła, że mamy najnowszą wersję
  async function pullFromLeague({ recent = false } = {}) {
    // v535: przy starcie kilka kroków pyta o to samo w jednej chwili, wystarczy jedno zapytanie
    if (recent && leagueRowCache && Date.now() - headAt < 2000 && pulseAtMs <= leagueRowCache.updatedAtMs) {
      return { payload: cloneJson(leagueRowCache.payload), updated_at: leagueRowCache.updated_at };
    }
    if (leagueRowCache && pulseAtMs <= leagueRowCache.updatedAtMs) { // sygnał z bazy mówi, że jest nowsza: od razu pobieramy
      const sb = getClient();
      const { data, error } = await sb
        .from('league_state')
        .select('updated_at')
        .eq('league_id', leagueId())
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      if (parseCloudTime(data.updated_at) === leagueRowCache.updatedAtMs) {
        headAt = Date.now();
        return { payload: cloneJson(leagueRowCache.payload), updated_at: leagueRowCache.updated_at };
      }
    }
    const row = await pullFromLeagueFull();
    if (row?.payload) headAt = Date.now();
    return row;
  }

  async function pushToCloud(userId, payload) {
    // ustawienia konta sprzed testu też mają zostać bez zmian; konto założone w teście zapisuje się normalnie
    if (testMode && !hooks?.isTestAccount?.()) return null;
    const sb = getClient();
    if (payload?.userSession && !payload.userSession.pinHash) {
      if (cloudPin === undefined) await pullFromCloud(userId);
      if (cloudPin && cloudPin.pinKey === userId) {
        hooks?.adoptCloudPin?.(cloudPin);
        payload = { ...payload, userSession: { ...payload.userSession, ...cloudPin } };
      }
    }
    const print = `${userId}|${canon(payload)}`;
    if (print === lastUserPrint) return null; // v535: ustawienia konta bez zmian, nie ma czego wysyłać
    const updatedAt = new Date().toISOString();
    const { error } = await sb.from('app_state').upsert({
      user_id: userId,
      payload,
      updated_at: updatedAt,
    });
    if (error) throw error;
    setSyncMeta({
      lastUserPushedAt: Date.now(),
      userCloudUpdatedAt: updatedAt,
    });
    rememberCloudPin({ payload });
    lastUserPrint = print;
    return updatedAt;
  }

  async function pushToLeague(payload, opts = {}) {
    const sb = getClient();
    const existing = opts.row !== undefined ? opts.row : await pullFromLeague(); // row = pobrana i dołączona przed chwilą
    const cloudPayload = existing?.payload;

    // v328: nigdy nie gub usunięć zapisanych już w chmurze (bezpiecznik dla każdej ścieżki zapisu)
    if (payload && cloudPayload?.tombstones) {
      const tombstones = mergeTombstoneMaps(payload.tombstones, cloudPayload.tombstones);
      payload = withoutLocallyDeleted({ ...payload, tombstones }, { tombstones });
    }

    if (!opts.force && cloudPayload && isLeagueRegression(payload, cloudPayload)) {
      console.warn('Blocked regression league push — chmura ma więcej danych niż lokalnie');
      return existing?.updated_at || null;
    }

    if (!opts.allowEmpty && isEmptyLeaguePayload(payload)) {
      if (cloudPayload && !isEmptyLeaguePayload(cloudPayload)) {
        console.warn('Blocked empty league push over non-empty cloud');
        return existing.updated_at;
      }
    }
    if (testMode) payload = { ...payload, testId: testMode.id };
    const updatedAt = new Date().toISOString();
    const { error } = await sb.from('league_state').upsert({
      league_id: leagueId(),
      payload,
      updated_at: updatedAt,
    });
    if (error) { noteModeError(error); throw error; }
    rememberLeagueRow({ payload, updated_at: updatedAt });
    headAt = Date.now();
    markLeagueSynced(payload);
    processedUpdatedAtMs = parseCloudTime(updatedAt);
    setSyncMeta({
      lastLeaguePushedAt: Date.now(),
      leagueCloudUpdatedAt: updatedAt,
      leagueLocalUpdatedAt: Date.now(),
    });
    return updatedAt;
  }

  /** v455: kanał na żywo bez zapisu w bazie (obecność tabletu z ekranem meczu, głośność). */
  function openLiveChannel(name, config) {
    const sb = isConfigured() ? getClient() : null;
    return sb ? sb.channel(name, { config }) : null;
  }
  function closeLiveChannel(channel) {
    try { getClient()?.removeChannel(channel); } catch (_) {}
  }

  /** v456: ekran bez konta zaczyna następną grę w serii (funkcja w bazie sprawdza kod z linku). */
  async function screenNextMatch(args) {
    const sb = getClient();
    if (!sb) throw new Error('offline');
    const { data, error } = await sb.rpc('screen_next_match', args);
    if (error) throw error;
    return data;
  }

  function cachedMatch(id) {
    const m = leagueRowCache?.payload?.matches?.find(x => Number(x.id) === Number(id));
    return m ? cloneJson(m) : null;
  }
  function cachedMatchAt(id) {
    return leagueRowCache?.payload?.matches?.find(x => Number(x.id) === Number(id))?.updatedAt || 0;
  }
  /** Zmiana, która i tak jest już w drodze do bazy z innego urządzenia: nie wysyłamy jej drugi raz. */
  function keepClean(change) {
    const clean = isLocalLeagueClean();
    change();
    if (clean) markLeagueSynced();
  }
  /** v455: ktoś zapisał ligę w tej samej chwili bez naszego punktu → wyślij go jeszcze raz. */
  let lostTimer = null, lostEdits = false; // lostEdits: chmurze czegoś brakuje, więc wysyłamy bez pytania, czy coś się zmieniło
  function guardOwnEdits() {
    if (lostTimer) return;
    lostTimer = setTimeout(() => {
      lostTimer = null;
      if (!leagueRowCache || !hooks?.hasLostEdits?.(leagueRowCache.payload)) return;
      if (currentUser) { lastSyncedLeagueFp = null; lostEdits = true; markUnsent(); flushPush().catch(() => {}); } else void pushRefereeGuestMatch();
      guardOwnEdits();
    }, 2000);
  }

  function unsubscribeLeague() {
    const sb = getClient();
    if (leagueChannel && sb) {
      sb.removeChannel(leagueChannel);
    }
    leagueChannel = null;
    leagueLive = false;
  }

  function subscribeLeagueUpdates() {
    if (!hooks?.applyLeagueState) return;
    const sb = getClient();
    if (!sb || leagueChannel) return;

    const channel = sb
      .channel(`league-state-${leagueId()}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: deltaOk === false ? 'league_state' : 'league_pulse',
        filter: `league_id=in.(${leagueId()},${MODE_ROW})`,
      }, payload => {
        const row = payload.new;
        if (row?.league_id === MODE_ROW) {
          if (!row.payload) { if (row.updated_at !== readMode().updatedAt) void checkMode({ force: true }); return; }
          applyModeRow(row);
          return;
        }
        if (row?.league_id && row.league_id !== leagueId()) return;
        if (!row?.payload) {
          // zbyt duży wiersz przychodzi bez treści — pobierz go zwykłym zapytaniem
          if (payload.eventType === 'DELETE') return;
          const at = parseCloudTime(row?.updated_at);
          if (at && leagueRowCache && at === leagueRowCache.updatedAtMs && at === processedUpdatedAtMs) return; // to nasz własny zapis
          if (at) pulseAtMs = Math.max(pulseAtMs, at);
          void catchUp();
          return;
        }
        rememberLeagueRow(row);
        guardOwnEdits();
        if (isReadOnlyDevice()) {
          applySpectatorRow(row);
          return;
        }
        processedUpdatedAtMs = parseCloudTime(row.updated_at);
        const meta = getSyncMeta();
        if (row.updated_at && row.updated_at === meta.leagueCloudUpdatedAt) return;
        applyingRemoteLeague = true;
        try {
          const localLeague = getLeagueState();
          const wasClean = lastSyncedLeagueFp !== null && leagueFingerprint(localLeague) === lastSyncedLeagueFp;
          const cloudReset = row.payload.leagueResetAt || 0;
          const localReset = localLeague.leagueResetAt || 0;
          const cloudUpdatedAt = parseCloudTime(row.updated_at);
          const leagueLocalUpdatedAt = meta.leagueLocalUpdatedAt || meta.localUpdatedAt || 0;
          const { apply, merge } = resolveLeagueApplyMode(
            cloudReset, localReset, cloudUpdatedAt, leagueLocalUpdatedAt, localLeague, row.payload,
          );
          if (!apply) return;
          hooks.applyLeagueState(row.payload, { merge });
          if (wasClean) markLeagueSynced();
          setSyncMeta({
            leagueCloudUpdatedAt: row.updated_at,
            lastLeaguePulledAt: Date.now(),
            leagueLocalUpdatedAt: Math.max(leagueLocalUpdatedAt, cloudUpdatedAt || Date.now()),
          });
          if (hooks.onLeagueStateApplied) hooks.onLeagueStateApplied();
          else if (hooks.onStateApplied) hooks.onStateApplied();
        } finally {
          applyingRemoteLeague = false;
          healCloud(row.payload);
        }
      })
      .subscribe(status => {
        // po (ponownym) połączeniu nadrób to, co przyszło w przerwie
        if (leagueChannel === channel || !leagueChannel) leagueLive = status === 'SUBSCRIBED';
        if (status === 'SUBSCRIBED') void catchUp();
        else if (status === 'CLOSED' && leagueChannel === channel) leagueChannel = null;
      });
    leagueChannel = channel;
  }

  /**
   * v409: chmura zgubiła mecz, który to urządzenie ma (np. równoczesny zapis z dwóch telefonów) → dopisz.
   * v410: tylko mecze (zawodnicy i drużyny mogą zniknąć przez scalenie gościa bez wpisu o usunięciu —
   * stary telefon by ich wskrzeszał) i najwyżej raz na HEAL_MIN_MS, żeby dwa urządzenia nie dosyłały sobie w kółko.
   */
  const HEAL_MIN_MS = 5 * 60 * 1000;
  let lastHealAt = 0;
  function healCloud(cloudPayload) {
    if (!currentUser || !cloudPayload || isEmptyLeaguePayload(cloudPayload)) return;
    if (Date.now() - lastHealAt < HEAL_MIN_MS) return;
    const local = getLeagueState();
    const target = { ...cloudPayload, tombstones: mergeTombstoneMaps(local?.tombstones, cloudPayload.tombstones) };
    if (!hasEntitiesMissingIn(target, local, { kinds: ['matches'] })) return;
    lastHealAt = Date.now();
    lostEdits = true;
    markUnsent();
    schedulePush();
  }

  /** v409: kibic dostaje dokładnie stan z chmury — przy pierwszym wczytaniu i gdy ma coś, czego chmura nie zna. */
  function applySpectatorRow(row) {
    const local = getLeagueState();
    const extras = !isEmptyLeaguePayload(local) && hasEntitiesMissingIn(row.payload, local);
    const merge = spectatorReplaced && !extras;
    if (extras) {
      try { localStorage.setItem(BACKUP_KEY, JSON.stringify({ at: Date.now(), league: local })); } catch (_) {}
    }
    applyingRemoteLeague = true;
    try {
      hooks.applyLeagueState(row.payload, { merge, cloudSync: true });
      spectatorReplaced = true;
      processedUpdatedAtMs = parseCloudTime(row.updated_at);
      markLeagueSynced();
      setSyncMeta({
        leagueCloudUpdatedAt: row.updated_at,
        lastLeaguePulledAt: Date.now(),
        leagueLocalUpdatedAt: processedUpdatedAtMs,
      });
    } finally {
      applyingRemoteLeague = false;
    }
    if (hooks.onLeagueStateApplied) hooks.onLeagueStateApplied();
    return true;
  }

  /**
   * v409: doprowadza urządzenie do zgodności z chmurą — wysyła zaległe zmiany, potem pobiera nowsze.
   * Działa też bez logowania (kibic). Bez zmian w chmurze kosztuje jedno małe zapytanie o updated_at.
   */
  /** again: zastosuj stan z bazy także wtedy, gdy już raz przyszedł (tablet cofnął swoje robocze zmiany). */
  /** v532: czeka na stan z chmury pobrany od teraz. Tuż po odblokowaniu telefonu `catchUp` potrafi od razu wrócić z niczym
      (trwa już inne pobieranie albo sieć jeszcze nie wstała), a wtedy telefon działał na danych sprzed godzin. */
  let freshAt = 0;
  async function ensureFresh(ms = 12000) {
    const from = Date.now();
    while (freshAt < from) {
      if (Date.now() - from > ms) return false;
      await catchUp();
      if (freshAt < from) await new Promise(r => setTimeout(r, 400));
    }
    return true;
  }
  async function catchUp({ again = false } = {}) {
    if (catchUpRunning) catchUpAgain = true; // sygnał w trakcie pobierania: sprawdzamy jeszcze raz zaraz po nim
    if (catchUpRunning || applyingRemoteLeague || !hooks?.applyLeagueState || !isConfigured() || !navigator.onLine) return false;
    if (!getClient()) return false;
    catchUpRunning = true;
    const startedAt = Date.now();
    try {
      if (await checkMode()) return false;
      subscribeLeagueUpdates();
      if (currentUser && hasUnsentChanges()) {
        await flushPush();
        freshAt = startedAt;
        return true;
      }
      const row = await pullFromLeague();
      if (row?.payload) guardOwnEdits();
      let applied = false;
      if (row?.payload && (parseCloudTime(row.updated_at) !== processedUpdatedAtMs || again || (isReadOnlyDevice() && !spectatorReplaced))) {
        if (isReadOnlyDevice()) {
          applied = applySpectatorRow(row);
        } else {
          applyingRemoteLeague = true;
          try {
            applied = applyLeagueRowFromCloud(row, getLeagueState(), getSyncMeta());
          } finally {
            applyingRemoteLeague = false;
          }
          processedUpdatedAtMs = parseCloudTime(row.updated_at);
          healCloud(row.payload);
        }
      }
      if (row?.payload) freshAt = startedAt;
      if (currentUser && (syncStatus === 'error' || syncStatus === 'offline')) setStatus('synced');
      return applied;
    } catch (_) {
      return false;
    } finally {
      catchUpRunning = false;
      if (catchUpAgain) { catchUpAgain = false; setTimeout(() => void catchUp(), 60); }
    }
  }

  function startAutoSync() {
    if (pollTimer) return;
    void catchUp();
    pollTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden' && !window.BadmintonPilot?.awake()) return;
      if (leagueLive && Date.now() - lastPollAt < 4 * POLL_MS) return; // połączenie na żywo działa, sprawdzamy rzadziej
      lastPollAt = Date.now();
      void catchUp();
    }, POLL_MS);
  }

  function subscribeLeagueRealtime() {
    if (!currentUser) return;
    unsubscribeLeague();
    subscribeLeagueUpdates();
  }

  function subscribeSpectatorLeague() {
    unsubscribeLeague();
    subscribeLeagueUpdates();
  }

  function applyLeagueRowFromCloud(leagueRow, localLeague, meta) {
    if (!leagueRow?.payload || !hooks?.applyLeagueState) return false;
    const cloudPayload = leagueRow.payload;
    const cloudUpdatedAt = parseCloudTime(leagueRow.updated_at);
    const leagueLocalUpdatedAt = meta.leagueLocalUpdatedAt || meta.localUpdatedAt || 0;
    const cloudReset = cloudPayload.leagueResetAt || 0;
    const localReset = localLeague.leagueResetAt || 0;
    const lm = localLeague.matches?.length || 0;
    const cm = cloudPayload.matches?.length || 0;
    const wasClean = lastSyncedLeagueFp !== null && leagueFingerprint(localLeague) === lastSyncedLeagueFp;
    if (cm > 0 && lm === 0) {
      hooks.applyLeagueState(cloudPayload, { merge: false, cloudSync: true });
      markLeagueSynced();
      setSyncMeta({
        leagueCloudUpdatedAt: leagueRow.updated_at,
        lastLeaguePulledAt: Date.now(),
        leagueLocalUpdatedAt: Math.max(leagueLocalUpdatedAt, cloudUpdatedAt || Date.now()),
      });
      if (hooks.onLeagueStateApplied) hooks.onLeagueStateApplied();
      return true;
    }
    const { apply, merge } = resolveLeagueApplyMode(
      cloudReset, localReset, cloudUpdatedAt, leagueLocalUpdatedAt, localLeague, cloudPayload,
    );
    if (!apply) return false;
    hooks.applyLeagueState(cloudPayload, { merge, cloudSync: true });
    if (wasClean || !merge) markLeagueSynced();
    setSyncMeta({
      leagueCloudUpdatedAt: leagueRow.updated_at,
      lastLeaguePulledAt: Date.now(),
      leagueLocalUpdatedAt: Math.max(leagueLocalUpdatedAt, cloudUpdatedAt || Date.now()),
    });
    if (hooks.onLeagueStateApplied) hooks.onLeagueStateApplied();
    return true;
  }

  async function syncLeagueData(userRow) {
    if (!hooks?.applyLeagueState) return;
    const meta = getSyncMeta();
    const localLeague = getLeagueState();
    const leagueRow = await pullFromLeague({ recent: true });

    if (!leagueRow?.payload) {
      if (!isEmptyLeaguePayload(localLeague)) {
        await pushToLeague(localLeague);
        hooks.applyLeagueState(localLeague, { merge: false });
      }
      return;
    }

    const cloudPayload = leagueRow.payload;
    const cloudUpdatedAt = parseCloudTime(leagueRow.updated_at);
    const leagueLocalUpdatedAt = meta.leagueLocalUpdatedAt || meta.localUpdatedAt || 0;

    if (applyLeagueRowFromCloud(leagueRow, localLeague, meta)) return;

    if (leagueLocalUpdatedAt > cloudUpdatedAt && !isEmptyLeaguePayload(localLeague)
      && !cloudLeagueShouldWin(localLeague, cloudPayload)
      && !isLeagueRegression(localLeague, cloudPayload)
      && !cloudHasAll(localLeague, cloudPayload)) {
      await pushToLeague(localLeague, { row: leagueRow });
    }
  }

  /** Przywróć chmurę z bogatszego localStorage (np. admin po przypadkowym nadpisaniu). */
  async function tryRestoreLeagueFromLocalBeforeSync() {
    if (!hooks?.getLeagueState || !currentUser) return false;
    const leagueRow = await pullFromLeague({ recent: true });
    const cloudScore = leagueRichness(leagueRow?.payload);
    const score = leagueRichness(getLeagueState());
    if (score <= cloudScore || score < 200) return false;
    // v409: najpierw dołącz wszystko z chmury — dawniej stara kopia zastępowała ją w całości (ginęły nowe mecze)
    if (leagueRow?.payload) await mergeLeagueFromCloud();
    const localLeague = getLeagueState();
    if (leagueRichness(localLeague) <= cloudScore) return false;
    await pushToLeague(localLeague);
    if (hooks.onLeagueStateApplied) hooks.onLeagueStateApplied();
    return true;
  }

  async function syncUserData(user, cloudRow) {
    if (!hooks?.applyUserState) return;
    const meta = getSyncMeta();
    const userLocalUpdatedAt = meta.userLocalUpdatedAt || meta.localUpdatedAt || 0;
    const localUser = getUserState();

    if (!cloudRow?.payload || !cloudRow.payload.userSession) {
      await pushToCloud(user.id, localUser);
      return;
    }

    const cloudUpdatedAt = parseCloudTime(cloudRow.updated_at);
    const cloudUser = extractUserFromPayload(cloudRow.payload);

    if (cloudUpdatedAt > userLocalUpdatedAt && cloudUser) {
      hooks.applyUserState(cloudUser);
      setSyncMeta({
        userCloudUpdatedAt: cloudRow.updated_at,
        lastUserPulledAt: Date.now(),
        userLocalUpdatedAt: cloudUpdatedAt,
      });
    } else if (userLocalUpdatedAt >= cloudUpdatedAt) {
      await pushToCloud(user.id, localUser);
    }

    const legacyAvatar = cloudRow.payload?.userSession?.avatarUrl;
    if (legacyAvatar && hooks.restoreCloudProfileAvatar) {
      hooks.restoreCloudProfileAvatar(legacyAvatar);
    }

    // Jednorazowa migracja: dane ligi z app_state → league_state (syncLeagueData też to robi)
    if (!isEmptyLeaguePayload(cloudRow.payload) && hooks.applyLeagueState) {
      const leagueRow = await pullFromLeague();
      if (!leagueRow?.payload || isEmptyLeaguePayload(leagueRow.payload)) {
        const legacy = extractLeagueFromPayload(cloudRow.payload);
        if (!isEmptyLeaguePayload(legacy) && !isLeagueRegression(legacy, leagueRow?.payload)) {
          await pushToLeague(legacy);
        }
      }
    }
  }

  /** v445: konto usunięte przez admina, a telefon pamięta jeszcze stare logowanie — bez tego zawodnik wracał do ligi. */
  function isDeletedAccountError(error) {
    return !!error && (error.code === 'user_not_found' || /sub claim in jwt does not exist/i.test(error.message || ''));
  }

  async function forgetDeletedAccount() {
    currentUser = null;
    try { await getClient().auth.signOut({ scope: 'local' }); } catch (_) {}
  }

  let syncedUserId = null;
  async function syncAfterLogin() {
    if (!hooks?.getState && !hooks?.getLeagueState) return;
    const sb = getClient();
    const { data, error } = await sb.auth.getUser();
    const user = data?.user;
    if (!user) {
      if (isDeletedAccountError(error)) await forgetDeletedAccount();
      return;
    }

    currentUser = user;
    setStatus('syncing');

    try {
      const userRow = await pullFromCloud(user.id);
      const restored = await tryRestoreLeagueFromLocalBeforeSync();
      if (restored && hooks.onLeagueRestored) hooks.onLeagueRestored();
      await syncLeagueData(userRow);
      await syncUserData(user, userRow);
      subscribeLeagueRealtime();
      syncedUserId = user.id;
      setStatus('synced');
    } catch (err) {
      if (!navigator.onLine) setStatus('offline');
      else setStatus('error', err.message || 'Błąd synchronizacji');
    }
  }

  async function init(appHooks) {
    hooks = appHooks;
    if (!isConfigured()) {
      setStatus('unconfigured');
      return { configured: false, session: null };
    }

    const sb = getClient();
    if (!sb) {
      setStatus('error', 'Brak biblioteki Supabase');
      return { configured: false, session: null, error: 'sdk' };
    }

    // zły tryb = zaraz przeładowanie; wolny internet nie może przez to zatrzymać startu
    const switching = await Promise.race([checkMode({ force: true }), new Promise(r => setTimeout(() => r(false), 2500))]);
    if (switching) return new Promise(() => {});

    const recoveryLanding = isPasswordRecoveryUrl();
    const { data: { session }, error } = await sb.auth.getSession();
    if (window.location.hash.includes('access_token') || window.location.search.includes('code=')) {
      window.history.replaceState({}, document.title, authRedirectUrl());
    }
    if (recoveryLanding && session?.user && hooks?.onPasswordRecovery) {
      hooks.onPasswordRecovery(session.user);
    }
    if (error) {
      setStatus('error', error.message);
      return { configured: true, session: null, error: error.message };
    }

    currentUser = session?.user || null;

    sb.auth.onAuthStateChange(async (event, sess) => {
      currentUser = sess?.user || null;
      if (event === 'PASSWORD_RECOVERY' && sess?.user) {
        if (hooks?.onPasswordRecovery) hooks.onPasswordRecovery(sess.user);
        return;
      }
      if (event === 'SIGNED_IN' && sess?.user) {
        // v535: biblioteka zgłasza to też przy każdym powrocie do karty. Zalogowany już zawodnik nie loguje się od nowa,
        // nowości pobiera catchUp po odsłonięciu aplikacji.
        if (syncedUserId === sess.user.id && hooks?.isSignedInAs?.(sess.user)) return;
        await syncAfterLogin();
        if (hooks?.onAuthChange) hooks.onAuthChange(sess.user, true);
      }
      if (event === 'SIGNED_OUT') {
        syncedUserId = null;
        unsubscribeLeague();
        setStatus('idle');
        if (hooks?.onAuthChange) hooks.onAuthChange(null, false);
      }
    });

    if (session?.user) {
      if (hooks?.skipInitialSync?.()) {
        currentUser = session.user;
        setStatus('idle');
      } else {
        await syncAfterLogin();
        if (!currentUser) return { configured: true, session: null };
      }
    }

    return { configured: true, session };
  }

  async function signInWithGoogle({ selectAccount = false } = {}) {
    const sb = getClient();
    if (!sb) throw new Error('Synchronizacja nie jest skonfigurowana');
    const options = { redirectTo: authRedirectUrl() };
    if (selectAccount) options.queryParams = { prompt: 'select_account' };
    const { error } = await sb.auth.signInWithOAuth({
      provider: 'google',
      options,
    });
    if (error) throw error;
  }

  async function signUpWithEmail(email, password) {
    const sb = getClient();
    if (!sb) throw new Error('Synchronizacja nie jest skonfigurowana');
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const { data, error } = await sb.auth.signUp({
      email: normalizedEmail,
      password,
    });
    if (error) throw error;
    if (data.session) {
      currentUser = data.user;
      await syncAfterLogin();
    }
    return data;
  }

  async function signInWithEmail(email, password) {
    const sb = getClient();
    if (!sb) throw new Error('Synchronizacja nie jest skonfigurowana');
    const { data, error } = await sb.auth.signInWithPassword({
      email: String(email || '').trim().toLowerCase(),
      password,
    });
    if (error) throw error;
    currentUser = data.user;
    await syncAfterLogin();
    return data;
  }

  async function signOut() {
    const sb = getClient();
    unsubscribeLeague();
    if (sb) await sb.auth.signOut();
    currentUser = null;
    setStatus('idle');
  }

  async function verifyPassword(email, password) {
    const sb = getClient();
    if (!sb) throw new Error('Synchronizacja nie jest skonfigurowana');
    const { error } = await sb.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) throw error;
    const { data: { user } } = await sb.auth.getUser();
    currentUser = user;
  }

  async function requestPasswordReset(email) {
    const sb = getClient();
    if (!sb) throw new Error('Synchronizacja nie jest skonfigurowana');
    const { error } = await sb.auth.resetPasswordForEmail(
      String(email || '').trim().toLowerCase(),
      { redirectTo: authRedirectUrl() },
    );
    if (error) throw error;
  }

  async function updatePassword(newPassword) {
    const sb = getClient();
    if (!sb) throw new Error('Synchronizacja nie jest skonfigurowana');
    const { error } = await sb.auth.updateUser({ password: newPassword });
    if (error) throw error;
  }

  async function deleteAccount() {
    const sb = getClient();
    if (!sb) throw new Error('Synchronizacja nie jest skonfigurowana');
    const { error } = await sb.rpc('delete_account');
    if (error) throw error;
    unsubscribeLeague();
    await sb.auth.signOut();
    currentUser = null;
    setStatus('idle');
  }

  /*
   * v319 — zdjęcia (avatary) w Supabase Storage zamiast data URL w JSON ligi.
   * Nazwa pliku = SHA-256 zawartości → to samo zdjęcie to zawsze ten sam plik (bez duplikatów),
   * plik nigdy się nie zmienia → telefon może go trzymać w pamięci podręcznej na zawsze.
   */
  const AVATAR_BUCKET = 'avatars';

  function dataUrlToBlob(dataUrl) {
    const comma = dataUrl.indexOf(',');
    const head = dataUrl.slice(0, comma);
    const mime = (head.match(/^data:([^;,]+)/) || [])[1] || 'image/jpeg';
    const bin = atob(dataUrl.slice(comma + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  async function sha256Hex(blob) {
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  /** Wysyła zdjęcie (data URL) do magazynu i zwraca publiczny URL. Rzuca błąd, gdy się nie uda. */
  async function uploadAvatarDataUrl(dataUrl) {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return dataUrl;
    const sb = getClient();
    if (!sb || !currentUser) throw new Error('Brak sesji — zdjęcie zostaje lokalnie');
    const blob = dataUrlToBlob(dataUrl);
    const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
    const path = `${(await sha256Hex(blob)).slice(0, 40)}.${ext}`;
    const { error } = await sb.storage.from(AVATAR_BUCKET).upload(path, blob, {
      contentType: blob.type,
      cacheControl: '31536000',
      upsert: false,
    });
    const alreadyThere = error && (String(error.statusCode) === '409' || /exist|duplicate/i.test(error.message || ''));
    if (error && !alreadyThere) throw error;
    const url = sb.storage.from(AVATAR_BUCKET).getPublicUrl(path)?.data?.publicUrl;
    if (!url) throw new Error('Brak adresu zdjęcia');
    // Podmieniamy dane dopiero, gdy zdjęcie naprawdę jest dostępne pod adresem.
    const check = await fetch(url, { method: 'HEAD', cache: 'no-store' });
    if (!check.ok) throw new Error(`Zdjęcie niedostępne (${check.status})`);
    return url;
  }

  /** Admin: usuwa konto logowania innego użytkownika (RPC admin_delete_user, v316). */
  /** v437: uwagi do miejsca (kody) — osobna tabela czytana tylko po zalogowaniu; jedno zapytanie na miejsce. */
  async function getVenueNotes(placeId) {
    const sb = getClient();
    if (!sb || !currentUser) return '';
    const { data, error } = await sb.from('venue_notes').select('notes').eq('place_id', placeId).maybeSingle();
    if (error) throw error;
    return data?.notes || '';
  }

  async function saveVenueNotes(placeId, notes) {
    const sb = getClient();
    if (!sb || !currentUser) throw new Error('Brak sesji');
    if (testMode) return; // w teście uwagi zostają tylko na telefonie
    const { error } = await sb.from('venue_notes').upsert({ place_id: placeId, notes });
    if (error) throw error;
  }

  /** v526: prywatne archiwum powiadomień, tylko zmiany od ostatniego razu. */
  async function pullNotifArchive(since) {
    const sb = getClient();
    if (!sb || !currentUser) return null;
    let q = sb.from('notif_archive').select('nid, data, gone, changed_at').eq('user_id', currentUser.id).order('changed_at').limit(1000);
    q = since ? q.gt('changed_at', since) : q.eq('gone', false);
    const { data, error } = await q;
    if (error) throw error;
    return data;
  }

  async function pushNotifArchive(rows) {
    const sb = getClient();
    if (!sb || !currentUser) throw new Error('Brak sesji');
    const { error } = await sb.from('notif_archive').upsert(rows, { onConflict: 'user_id,nid' });
    if (error) throw error;
  }

  async function adminDeleteUser(targetUserId) {
    const sb = getClient();
    if (!sb) throw new Error('Synchronizacja nie jest skonfigurowana');
    const { error } = await sb.rpc('admin_delete_user', { target_user_id: targetUserId });
    if (error) throw error;
  }

  function getAuthProvider() {
    if (!currentUser) return null;
    const identities = currentUser.identities || [];
    if (identities.some(i => i.provider === 'google')) return 'google';
    if (identities.some(i => i.provider === 'email')) return 'email';
    return currentUser.app_metadata?.provider || 'email';
  }

  async function manualSync() {
    await syncAfterLogin();
    const status = getStatus();
    if (status !== 'error' && status !== 'offline' && navigator.onLine) {
      await flushPush();
    }
    return getStatus();
  }

  async function forcePushState(opts = {}) {
    if (!hooks?.getState && !hooks?.getLeagueState) return;
    const sb = getClient();
    if (!sb) throw new Error('Synchronizacja nie jest skonfigurowana');
    const { data: { user } } = await sb.auth.getUser();
    if (!user) throw new Error('Brak aktywnej sesji');
    currentUser = user;
    setStatus('syncing');
    try {
      await pushToLeague(getLeagueState(), { allowEmpty: !!opts.allowEmpty, force: !!opts.force });
      await pushToCloud(user.id, getUserState());
      setSyncMeta({
        userLocalUpdatedAt: Date.now(),
        leagueLocalUpdatedAt: Date.now(),
        localUpdatedAt: Date.now(),
      });
      setStatus('synced');
    } catch (err) {
      setStatus('error', err.message || 'Błąd zapisu');
      throw err;
    }
  }

  function schedulePush() {
    if (!currentUser) return;
    if (!hooks?.getState && !hooks?.getLeagueState) return;
    if (!navigator.onLine) {
      setStatus('offline');
      scheduleRetry();
      return;
    }
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      flushPush().catch(() => {});
    }, PUSH_DEBOUNCE_MS);
  }

  async function syncLeagueForSpectator() {
    if (!hooks?.applyLeagueState) return false;
    if (!isConfigured()) return false;
    const leagueRow = await pullFromLeague();
    if (!leagueRow?.payload) return false;
    applyingRemoteLeague = true;
    try {
      const meta = getSyncMeta();
      const localLeague = getLeagueState();
      return applyLeagueRowFromCloud(leagueRow, localLeague, meta);
    } finally {
      applyingRemoteLeague = false;
    }
  }

  async function mergeLeagueRow({ recent = false } = {}) {
    const leagueRow = await pullFromLeague({ recent });
    if (!leagueRow?.payload) return { merged: false, row: leagueRow };
    applyingRemoteLeague = true;
    try {
      return { merged: applyLeagueRowFromCloud(leagueRow, getLeagueState(), getSyncMeta()), row: leagueRow };
    } finally {
      applyingRemoteLeague = false;
    }
  }

  async function mergeLeagueFromCloud(opts) {
    if (!hooks?.applyLeagueState) return false;
    return (await mergeLeagueRow(opts)).merged;
  }

  /** v535: pobierz, dołącz i zapisz za jednym sprawdzeniem wersji (dawniej trzy). Bez zmian nic nie wysyła. */
  async function mergeAndPushLeague({ force = false } = {}) {
    const { merged, row } = hooks?.applyLeagueState ? await mergeLeagueRow() : { merged: false, row: await pullFromLeague() };
    const league = getLeagueState();
    const must = force || lostEdits;
    lostEdits = false;
    if (!must && cloudHasAll(league, row?.payload)) return merged;
    if (force || !isLeagueRegression(league, row?.payload)) {
      try { await pushToLeague(league, { force, row }); } catch (err) { lostEdits = must; throw err; }
    }
    return merged;
  }

  async function refreshLeagueFromCloud() {
    if (!currentUser || !hooks?.applyLeagueState) return false;
    const merged = await mergeLeagueFromCloud({ recent: true });
    if (merged) {
      if (hooks.onLeagueStateApplied) hooks.onLeagueStateApplied();
      else if (hooks.onStateApplied) hooks.onStateApplied();
    }
    return merged;
  }

  /** v535: jeden zapis naraz. Prośby w trakcie łączą się w jeden następny, który zabiera już wszystkie zmiany. */
  let flushing = null, flushNext = null;
  function flushPush(opts = {}) {
    if (!flushing) return startFlush(opts);
    if (flushNext) flushNext.force = flushNext.force || !!opts.force;
    else {
      const next = { force: !!opts.force };
      next.done = flushing.catch(() => {}).then(() => { flushNext = null; return flushPush({ force: next.force }); });
      flushNext = next;
    }
    return flushNext.done;
  }
  function startFlush(opts) {
    flushing = runFlush(opts).finally(() => { flushing = null; });
    return flushing;
  }

  async function runFlush(opts = {}) {
    if (!currentUser) return;
    if (applyingRemoteLeague) {
      scheduleRetry();
      return;
    }
    if (!hooks?.getState && !hooks?.getLeagueState) return;
    if (!navigator.onLine) {
      setStatus('offline');
      scheduleRetry();
      return;
    }
    clearTimeout(pushTimer); // ten zapis i tak zabiera to, co czekało
    setStatus('syncing');
    const seq = mutationSeq;
    try {
      const merged = await mergeAndPushLeague({ force: !!opts.force });
      await pushToCloud(currentUser.id, getUserState());
      markSent(seq);
      setStatus('synced');
      if (merged && hooks.onLeagueStateApplied) hooks.onLeagueStateApplied();
    } catch (err) {
      setStatus('error', err.message || 'Błąd zapisu');
      scheduleRetry();
      throw err;
    }
  }

  function touchLocalSave({ mutation = true, scope = 'all' } = {}) {
    const now = Date.now();
    const patch = { localUpdatedAt: now };
    if (mutation) {
      if (scope === 'all' || scope === 'user') patch.userLocalUpdatedAt = now;
      if (scope === 'all' || scope === 'league') patch.leagueLocalUpdatedAt = now;
    }
    if (mutation && currentUser) markUnsent();
    setSyncMeta(patch);
  }

  async function pushLeagueQuiet() {
    if (!currentUser || applyingRemoteLeague) return;
    if (!hooks?.getLeagueState && !hooks?.getState) return;
    if (!navigator.onLine) return;
    if (flushing) return;
    if (isLocalLeagueClean()) { if (!leagueLive) await catchUp(); return; } // z połączeniem na żywo nowości przychodzą same, nie trzeba o nie pytać co 4 s
    try { await mergeAndPushLeague(); } catch (_) {}
  }

  /** v361: sędzia-gość bez konta zapisuje tylko swój mecz (funkcja w bazie sprawdza kod z linku). */
  async function pushRefereeGuestMatch() {
    const sb = getClient();
    if (!sb || !hooks?.getRefereeGuestPush) return;
    if (!navigator.onLine) {
      setStatus('offline');
      scheduleRetry();
      return;
    }
    setStatus('syncing');
    try {
      await mergeLeagueFromCloud();
      const ref = hooks.getRefereeGuestPush();
      if (!ref) {
        setStatus('synced');
        return;
      }
      const { data, error } = await sb.rpc('referee_save_match', {
        p_match: ref.match,
        p_token: ref.token,
        p_notifications: ref.notifications || [],
      });
      if (error) throw error;
      hooks.onRefereeGuestPushed?.(ref);
      setSyncMeta({ lastLeaguePushedAt: Date.now(), leagueCloudUpdatedAt: data || null });
      markSent(mutationSeq);
      setStatus('synced');
    } catch (err) {
      setStatus('error', err.message || 'Błąd zapisu meczu');
      scheduleRetry();
    }
  }

  async function getAccessToken() {
    const sb = getClient();
    if (!sb || !currentUser) return null;
    try {
      const { data } = await sb.auth.getSession();
      return data?.session?.access_token || null;
    } catch (_) {
      return null;
    }
  }

  async function flushLeaguePush(opts = {}) {
    if (!hooks?.getLeagueState && !hooks?.getState) return;
    if (!isConfigured() || applyingRemoteLeague) return;
    // v361: bez konta nie wysyłamy całej ligi (baza i tak by odrzuciła)
    if (!currentUser) {
      await pushRefereeGuestMatch();
      return;
    }
    if (!navigator.onLine) {
      setStatus('offline');
      return;
    }
    setStatus('syncing');
    try {
      const merged = await mergeAndPushLeague({ force: !!opts.force });
      setStatus('synced');
      if (merged && hooks.onLeagueStateApplied) hooks.onLeagueStateApplied();
    } catch (err) {
      setStatus('error', err.message || 'Błąd zapisu ligi');
    }
  }

  function scheduleLeaguePush() {
    if (!hooks?.getLeagueState && !hooks?.getState) return;
    if (!isConfigured()) return;
    if (!navigator.onLine) {
      setStatus('offline');
      return;
    }
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      flushLeaguePush().catch(() => {});
    }, PUSH_DEBOUNCE_MS);
  }

  function getUser() {
    return currentUser;
  }

  function getStatus() {
    return syncStatus;
  }

  function statusLabel() {
    switch (syncStatus) {
      case 'synced': return 'Liga zsynchronizowana';
      case 'syncing': return 'Synchronizacja ligi…';
      case 'offline': return 'Offline — zapis lokalny';
      case 'error': return 'Błąd synchronizacji';
      case 'unconfigured': return 'Chmura nie skonfigurowana';
      default: return '';
    }
  }

  window.BadmintonCloud = {
    init,
    isConfigured,
    isReady,
    signInWithGoogle,
    signUpWithEmail,
    signInWithEmail,
    signOut,
    verifyPassword,
    requestPasswordReset,
    updatePassword,
    deleteAccount,
    adminDeleteUser,
    startTestMode,
    endTestMode,
    getVenueNotes,
    saveVenueNotes,
    pullNotifArchive,
    pushNotifArchive,
    uploadAvatarDataUrl,
    getAuthProvider,
    manualSync,
    forcePushState,
    syncLeagueForSpectator,
    subscribeSpectatorLeague,
    openLiveChannel,
    closeLiveChannel,
    cachedMatch,
    screenNextMatch,
    cachedMatchAt,
    keepClean,
    refreshLeagueFromCloud,
    catchUp,
    ensureFresh,
    startAutoSync,
    tryRestoreLeagueFromLocal: tryRestoreLeagueFromLocalBeforeSync,
    schedulePush,
    flushPush,
    flushLeaguePush,
    getAccessToken,
    touchLocalSave,
    forgetPin,
    pushLeagueQuiet,
    scheduleLeaguePush,
    getUser,
    getStatus,
    statusLabel,
  };
})();
