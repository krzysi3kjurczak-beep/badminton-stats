const APP_NAME = 'Badminton App';
const LOGO_MARK = 'icons/logo-mark.png';
const LOGO_HERO = 'icons/logo-hero.png';

/** v378: jedno duże logo na starcie; znika płynnie zamiast mignięcia. */
function dismissBootCover() {
  const el = document.getElementById('boot-cover');
  if (!el || el.hidden || el.classList.contains('boot-cover--out')) return;
  el.classList.add('boot-cover--out');
  setTimeout(() => { el.hidden = true; }, 240);
}

const STORAGE_KEY = 'badminton-app-state';
const INSTALL_DISMISS_KEY = 'badminton-install-dismissed';
const BIOMETRIC_STORE_KEY = 'badminton-biometric';
const UI_STATE_KEY = 'badminton-ui-state';
const PENDING_CLAIM_KEY = 'badminton-pending-claim';
const PENDING_JOIN_KEY = 'badminton-pending-join';
const ROLE_SESSION_KEY = 'badminton-app-role';
const WATCH_SESSION_KEY = 'badminton-watch-session';
const PENDING_WATCH_KEY = 'badminton-pending-watch';
const REFEREE_SESSION_KEY = 'badminton-referee-session';
const PENDING_REFEREE_KEY = 'badminton-pending-referee';
const REFEREE_NAME_PENDING_KEY = 'badminton-referee-name-pending';
const PENDING_PLAN_KEY = 'badminton-pending-plan';

// v354: zaproszenie zapisane też w localStorage (14 dni) — zainstalowana aplikacja na Androidzie
// dzieli pamięć z Chrome, więc po instalacji nadal wie, kto i do czego zaprosił.
const INVITE_STORE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
function inviteStoreSet(key, value) {
  try { sessionStorage.setItem(key, value); } catch (_) {}
  try { localStorage.setItem(key, JSON.stringify({ v: value, at: Date.now() })); } catch (_) {}
}
function inviteStoreGet(key) {
  try {
    const s = sessionStorage.getItem(key);
    if (s) return s;
  } catch (_) {}
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const box = JSON.parse(raw);
    if (!box?.v || !box.at || Date.now() - box.at > INVITE_STORE_TTL_MS) {
      localStorage.removeItem(key);
      return null;
    }
    try { sessionStorage.setItem(key, box.v); } catch (_) {}
    return box.v;
  } catch (_) {
    return null;
  }
}
function inviteStoreRemove(key) {
  try { sessionStorage.removeItem(key); } catch (_) {}
  try { localStorage.removeItem(key); } catch (_) {}
}
const PENDING_MATCH_KEY = 'badminton-pending-match';
const GOOGLE_RELINK_KEY = 'badminton-pending-google-relink';
const STATE_VERSION = 27;
const AVATAR_MAX_PX = 256;

const SUBTITLES = {
  stats: 'Statystyki',
  matches: 'Mecze',
  players: 'Zawodnicy i drużyny',
  profile: 'Profil',
  'stats-global': 'Statystyki globalne',
  'stats-players': 'Rankingi',
  'stats-h2h': 'Konfrontacja',
  'match-detail': 'Mecz',
  'add-set': 'Nowy set',
  'new-match': 'Nowy mecz',
  planning: 'Zaplanowane gry',
  'planning-detail': 'Zaplanowana gra',
  'new-planning': 'Zaplanuj grę',
  login: 'Logowanie',
  welcome: 'Witaj',
  player: 'Zawodnik',
  team: 'Drużyna',
};

const APP_ADMIN_EMAILS = ['krzysi3k.jurczak@gmail.com'];

const PLAN_VENUES = [
  {
    id: 'csr-gdansk',
    name: 'Centrum Sportów Rakietowych Gdańsk',
    mapsQuery: 'Centrum Sportów Rakietowych Gdańsk',
  },
  {
    id: 'kbwg',
    name: 'Klub Badmintona w Garnizonie',
    mapsQuery: 'Klub Badmintona w Garnizonie',
  },
  {
    id: 'sport-park-przymorze',
    name: 'Sport Park Przymorze',
    mapsQuery: 'Sport Park Przymorze',
  },
];
const MAX_PLAN_COURT_LEN = 24;
const MAX_PLAN_NOTES_LEN = 300;
/** v365: plan znika z listy dopiero 5 h po godzinie startu — wcześniej trzeba móc z niego rozpocząć mecz. */
const PLAN_ARCHIVE_GRACE_MS = 5 * 60 * 60 * 1000;

function getAuthEmail() {
  return userSession.authEmail
    || (typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser()?.email : null)
    || null;
}

function isAppAdmin() {
  const email = getAuthEmail()?.toLowerCase();
  return !!email && APP_ADMIN_EMAILS.some(a => a.toLowerCase() === email);
}

function hasAuthAccount() {
  return userSession.loggedIn && !!getAuthEmail();
}

function matchPermissionsActive() {
  return typeof BadmintonCloud !== 'undefined' && BadmintonCloud.isConfigured();
}

function isMatchParticipant(m) {
  const pid = userSession.playerId;
  if (pid == null || !m) return false;
  return getMatchPlayerIds(m).includes(pid);
}

function canCreateMatch() {
  if (isSpectatorMode() || isMatchSpectatorMode() || isMatchRefereeMode()) return false;
  if (!matchPermissionsActive()) return true;
  return hasAuthAccount();
}

/** v334: kto założył mecz (zalogowany zawodnik) — ma pełne prawa, także po zakończeniu (poprawki). */
function isMatchCreator(m) {
  const pid = userSession.playerId;
  if (pid == null || !m || m.createdByPlayerId == null) return false;
  return hasAuthAccount() && Number(m.createdByPlayerId) === Number(pid);
}

/** v340: usuwanie meczu — tylko admin i twórca meczu (uczestnicy mogą poprawiać, nie usuwać). */
function canDeleteMatch(m) {
  if (!m) return false;
  if (isSpectatorReadOnly() || isMatchRefereeMode(m)) return false;
  if (!matchPermissionsActive()) return true;
  if (isAppAdmin()) return true;
  return isMatchCreator(m);
}

function requireMatchDelete(m) {
  if (!canDeleteMatch(m)) {
    showToast('Mecz może usunąć tylko admin albo osoba, która go założyła', 'warn');
    return false;
  }
  return true;
}

function canEditMatch(m) {
  if (!m) return false;
  if (isSpectatorReadOnly()) return false;
  if (isMatchRefereeMode(m)) return false;
  if (!matchPermissionsActive()) return true;
  if (isAppAdmin()) return true;
  if (!hasAuthAccount()) return false;
  return isMatchParticipant(m) || isMatchCreator(m);
}

function isAssignedReferee(m) {
  return !!(m && userSession.playerId != null && m.refereePlayerId === userSession.playerId);
}

function hasActiveReferee(m) {
  if (!m || m.status !== 'active') return false;
  return !!(m.refereePlayerId || m.refereeGuest);
}

function isRefereeLinkSessionForMatch(matchId) {
  return getRefereeSession()?.matchId === matchId;
}

function getAssignedRefereeMatchId() {
  const m = matches.find(x => isAssignedReferee(x) && isMatchActive(x) && !isMatchEditMode(x));
  return m?.id ?? null;
}

function hasRefereeLinkForMatch(match) {
  if (!match || !isRefereeLinkSessionForMatch(match.id)) return false;
  if (match.refereePlayerId) {
    return userSession.playerId != null && userSession.playerId === match.refereePlayerId;
  }
  if (match.refereeGuest) return isRefereeLinkSessionForMatch(match.id);
  return true;
}

function getRefereeSession() {
  try {
    const raw = sessionStorage.getItem(REFEREE_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function setRefereeSession(data) {
  try {
    sessionStorage.setItem(REFEREE_SESSION_KEY, JSON.stringify(data));
  } catch (_) {}
}

function clearRefereeSession() {
  try {
    sessionStorage.removeItem(REFEREE_SESSION_KEY);
  } catch (_) {}
}

function isRefereeLinkSession() {
  return !!getRefereeSession()?.matchId;
}

function getRefereeTargetMatchId() {
  if (pendingRefereeMatchId) return pendingRefereeMatchId;
  try {
    const namePending = sessionStorage.getItem(REFEREE_NAME_PENDING_KEY);
    if (namePending) {
      const id = parseInt(namePending, 10);
      if (!isNaN(id)) return id;
    }
    const pending = sessionStorage.getItem(PENDING_REFEREE_KEY);
    if (pending) {
      const id = parseInt(pending, 10);
      if (!isNaN(id)) return id;
    }
  } catch (_) {}
  const sessionId = getRefereeSession()?.matchId;
  if (sessionId) return sessionId;
  return getAssignedRefereeMatchId();
}

function isRefereeFlowActive() {
  if (hasRefereeNamePending()) return true;
  const id = getRefereeTargetMatchId();
  if (!id) return false;
  const session = getRefereeSession();
  if (session?.matchId === id) {
    const m = matches.find(x => x.id === id);
    if (!m) return true;
    if (!isMatchActive(m) || isMatchEditMode(m)) return false;
    return hasRefereeLinkForMatch(m);
  }
  const m = matches.find(x => x.id === id);
  if (!m) return false;
  return isMatchActive(m) && !isMatchEditMode(m) && isAssignedReferee(m);
}

function reconcileRefereeSession() {
  const session = getRefereeSession();
  if (!session?.matchId) return;
  const m = matches.find(x => x.id === session.matchId);
  if (!m) return;
  if (m.refereeRevokedAt && (session.joinedAt || 0) < m.refereeRevokedAt && !hasActiveReferee(m)) {
    clearRefereeSession();
    if (openMatchId === session.matchId) {
      setPlayOpen = false;
      servePickerMatchId = null;
    }
    showToast('Sędziowanie zostało odebrane', 'info');
    return;
  }
  if (m.refereePlayerId && userSession.playerId != null && m.refereePlayerId !== userSession.playerId) {
    clearRefereeSession();
    if (openMatchId === session.matchId) {
      openMatchId = null;
      setPlayOpen = false;
      servePickerMatchId = null;
      matchInfoOpen = false;
    }
    return;
  }
  if (m.status === 'finished') {
    const matchId = session.matchId;
    clearRefereeSession();
    setPlayOpen = false;
    servePickerMatchId = null;
    if (!openMatchId) openMatchId = matchId;
    matchInfoOpen = true;
    return;
  }
  if (!isMatchActive(m) || isMatchEditMode(m)) {
    clearRefereeSession();
    if (openMatchId === session.matchId) {
      openMatchId = null;
      setPlayOpen = false;
      servePickerMatchId = null;
      matchInfoOpen = false;
    }
    return;
  }
  if (m.refereeGuest && !isRefereeLinkSessionForMatch(m.id)) {
    clearRefereeSession();
    if (openMatchId === session.matchId) {
      openMatchId = null;
      setPlayOpen = false;
      servePickerMatchId = null;
      matchInfoOpen = false;
    }
  }
}

function isMatchRefereeMode(m) {
  const id = m?.id ?? openMatchId ?? getRefereeTargetMatchId();
  if (!id) return false;
  const match = m ?? matches.find(x => x.id === id);
  if (!match) return false;
  if (hasRefereeLinkForMatch(match)) return true;
  return isAssignedReferee(match);
}

function canRefereeControlMatch(m) {
  if (!m || isMatchEditMode(m) || !isMatchActive(m)) return false;
  return isMatchRefereeMode(m);
}

function canRefereeScore(m) {
  if (!canRefereeControlMatch(m)) return false;
  if (hasActiveLiveSet(m) || isServeDuelActive(m)) return true;
  if (isMatchLiveActive(m)) return true;
  if (isMatchArchive(m)) return true;
  return false;
}

function canScoreMatch(m) {
  return canEditMatch(m) || canRefereeScore(m);
}

function requireMatchScore(m) {
  if (!canScoreMatch(m)) {
    showToast('Brak uprawnień do wpisywania punktów', 'warn');
    return false;
  }
  return true;
}

function canEditSetScores(m) {
  if (!canEditMatch(m)) return false;
  return m.status === 'active' || reopenMatchEdit;
}

function shouldShowArchiveSetOverlay(m) {
  if (!setPlayOpen || !m) return false;
  if (editSetN != null) return canEditSetScores(m) || canRefereeControlMatch(m);
  const editable = canEditMatch(m);
  const referee = canRefereeControlMatch(m);
  const archive = isMatchArchive(m);
  const active = isMatchActive(m);
  return !setDetailN && (editable || referee) && ((archive && active) || reopenMatchEdit);
}

function requireMatchEdit(m) {
  if (!canEditMatch(m)) {
    showToast('Tylko uczestnicy meczu mogą to zmieniać', 'warn');
    return false;
  }
  return true;
}

function canControlLiveMatch(m) {
  return canEditMatch(m) || canRefereeControlMatch(m);
}

function requireLiveMatchControl(m) {
  if (!canControlLiveMatch(m)) {
    showToast('Brak uprawnień do tej akcji', 'warn');
    return false;
  }
  return true;
}

function isRefereeUiLocked(m) {
  const matchId = m?.id ?? openMatchId ?? getRefereeTargetMatchId();
  const match = m ?? matches.find(x => x.id === matchId);
  if (!match || !isMatchRefereeMode(match)) return false;
  return isMatchActive(match) && !isMatchEditMode(match);
}

let players = [];
let teams = [];
let matches = [];
let plannedSessions = [];
let planNotifications = [];
let pushSubscriptions = {};
let signupInvites = [];
let leagueTombstones = { matches: {}, players: {}, teams: {} };
let leagueResetAt = 0;
let userSession = { playerId: null, avatarUrl: null, notifications: false, loggedIn: false, authEmail: null, pinHash: null, pinKey: null, notificationPrefs: null };
let authBootstrapPending = typeof BadmintonCloud !== 'undefined' && BadmintonCloud.isConfigured();
let profileAuthMode = 'login';
let profileAuthError = '';
let profileAuthNotice = '';
let profileAuthShowPassword = false;
let forgotPasswordOpen = false;
let forgotPasswordError = '';
let forgotPasswordNotice = '';
let passwordRecoveryOpen = false;
let passwordRecoveryError = '';
let authFormHandling = false;
let authWantsProfile = false;
let cloudSyncDetail = '';
let syncManualActive = false;
let deleteAccountOpen = false;
let deleteAccountError = '';
let resetStatsOpen = false;
let adminPanelUnlocked = false;
let adminUnlockOpen = false;
let adminUnlockError = '';
let resetStatsError = '';
let suppressAutoPlayerBootstrap = false;
let changeGoogleOpen = false;
let changeGoogleError = '';
let securityPinFlow = null; // v355: null | 'change-current' | 'change-new' | 'forgot' — osobne okno
let pinChangeVerified = false;
let lastProfileRenderKey = null;
function profileRenderKey(html) {
  return String(html)
    .replace(/<div class="profile-sync-wrap"[\s\S]*?<\/button>/, '')
    .replace(/<img [^>]*class="[^"]*avatar[^"]*"[^>]*>/g, m => m.replace(/\?[^"]*"/, '"'));
}
const OPEN_PROFILE_AFTER_LOGIN_KEY = 'badminton-open-profile-after-login';
let notifManageOpen = null; // null = domyślnie: rozwinięte, gdy powiadomienia na telefon są włączone
let loginSettingsError = '';
let pinSetupOpen = false;
let pinSetupError = '';
let deleteTeamOpen = false;
let deleteTeamId = null;
let deleteTeamError = '';
let deletePlayerOpen = false;
let deletePlayerId = null;
let deletePlayerError = '';
let googleRelinkInProgress = false;
let installHiddenThisProfileVisit = false;
let openPlayerId = null;
let openTeamId = null;
let playersRosterTab = 'players';
let matchesRosterTab = 'matches';
let openPlannedSessionId = null;
let newPlannedOpen = false;
let newPlannedDraft = null;
let planEditOpen = false;
let planEditDraft = null;
let planAssignPicker = null;
let adminArchiveOpen = false;
let planInviteMenuSessionId = null;
let planCalendarMenuSessionId = null;
let planInAppInviteSessionId = null;
let planInAppInviteSelected = [];
let leagueInAppInviteOpen = false;
let leagueInAppInviteSelected = [];
let planReminderTimer = null;
let inviteShareOpen = false;
let inviteSharePayload = null;
/** 'guest' | 'signup' | null — dedykowany flow po ?claim= / ?join= */
let inviteAuthMode = null;
let inviteSharePreviewUrl = null;
let watchNamePromptOpen = false;
let pendingWatchMatchId = null;
let refereeNamePromptOpen = false;
let pendingRefereeMatchId = null;
let rolePickerOpen = false;
let addGuestOpen = false;
let playersFabMenuOpen = false;
let newTeamOpen = false;
let newTeamDraft = null;

let currentTab = 'matches';
let statsSubView = null;
/** v372: rankingi — zawodnicy | drużyny; który wariant kolumny widać w pionie. */
let rankingEntityView = 'players';
let rankingColShare = false;
let rankingColPoints = false;
let h2hPlayerA = null;
let h2hPlayerB = null;
let h2hTeamA = null;
let h2hTeamB = null;
let h2hEntityView = 'players';
let h2hPickerOpen = null;
let statsFormatView = 'combined';
/** v325: null = bieżący sezon (rok), 'all' = wszystkie sezony, liczba = wybrany rok. */
let statsSeason = null;
let h2hFormatView = 'combined';
const DEFAULT_MATCH_FILTERS = {
  dateFrom: '',
  dateTo: '',
  participantIds: [],
  winnerIds: [],
  drawsOnly: false,
  // v330
  format: 'all', // all | singles | doubles
  result: 'all', // all | won | lost | draw (historia zawodnika)
  partnerIds: [],
  opponentIds: [],
};
let matchFilters = normalizeMatchFilters(); // własne tablice — kopia płytka psuła wartości domyślne

function normalizeFilterPlayerIds(arr) {
  return (arr || [])
    .map(id => (typeof id === 'number' ? id : parseInt(id, 10)))
    .filter(id => !Number.isNaN(id));
}

function normalizeMatchFilters(raw = {}) {
  const f = { ...DEFAULT_MATCH_FILTERS, ...raw };
  let participantIds;
  if (Array.isArray(f.participantIds)) participantIds = normalizeFilterPlayerIds(f.participantIds);
  else if (f.participantId != null) participantIds = normalizeFilterPlayerIds([f.participantId]);
  else participantIds = [];
  let winnerIds;
  if (Array.isArray(f.winnerIds)) winnerIds = normalizeFilterPlayerIds(f.winnerIds);
  else if (f.winnerId != null) winnerIds = normalizeFilterPlayerIds([f.winnerId]);
  else winnerIds = [];
  return {
    dateFrom: f.dateFrom || '',
    dateTo: f.dateTo || '',
    participantIds: [...participantIds],
    winnerIds: [...winnerIds],
    drawsOnly: !!f.drawsOnly,
    format: ['singles', 'doubles'].includes(f.format) ? f.format : 'all',
    result: ['won', 'lost', 'draw'].includes(f.result) ? f.result : 'all',
    partnerIds: normalizeFilterPlayerIds(f.partnerIds),
    opponentIds: normalizeFilterPlayerIds(f.opponentIds),
  };
}

/** v330: wspólne warunki nowych pól filtra. */
function matchPassesFormatFilter(m, format) {
  if (format === 'singles') return !isDoublesMatch(m);
  if (format === 'doubles') return isDoublesMatch(m);
  return true;
}

function matchPassesPlayerFilters(m, playerId, f) {
  const side = playerSideInMatch(playerId, m);
  if (!side) return false;
  const own = (side === 'A' ? m.teamA : m.teamB) || [];
  const opp = (side === 'A' ? m.teamB : m.teamA) || [];
  if (f.partnerIds.length && !filterPlayerIdsOverlap(f.partnerIds, own.filter(id => Number(id) !== Number(playerId)))) return false;
  if (f.opponentIds.length && !filterPlayerIdsOverlap(f.opponentIds, opp)) return false;
  if (f.result !== 'all') {
    const em = ensureMatchResultFields(m);
    if (em.status !== 'finished') return false;
    if (f.result === 'draw') return em.result === 'draw';
    if (em.result === 'draw') return false;
    const won = !!getWinningTeamIds(em)?.some(id => Number(id) === Number(playerId));
    return f.result === 'won' ? won : !won;
  }
  return true;
}

/** v330: daty filtra nie mogą wychodzić poza wybrany sezon. */
function clampFiltersToSeason(f) {
  const season = getActiveStatsSeason();
  if (season === 'all' || !f) return;
  const from = `${season}-01-01`;
  const to = `${season}-12-31`;
  if (f.dateFrom && (f.dateFrom < from || f.dateFrom > to)) f.dateFrom = '';
  if (f.dateTo && (f.dateTo < from || f.dateTo > to)) f.dateTo = '';
}

/** v344: kalendarz w filtrach (zamiast systemowego). Jeden otwarty naraz: { key: 'matches' | historyKey, field, month }. */
let filterCalendar = null;

function getFilterCalendarBounds() {
  const today = todayIso();
  const season = getActiveStatsSeason();
  if (season === 'all') {
    const first = matches.reduce((min, m) => (m.date && m.date < min ? m.date : min), today);
    return { min: `${first.slice(0, 7)}-01`, max: today, note: 'Wcześniej nie było jeszcze żadnych meczów.', season: null };
  }
  const end = `${season}-12-31`;
  return { min: `${season}-01-01`, max: end < today ? end : today, note: `Tu zaczyna się sezon ${season}.`, season };
}

function getFilterCalendarFilters(key) {
  return key === 'matches' ? matchFilters : getEntityHistoryState(key).filters;
}

function refreshFilterCalendarOwner(key, refreshList = false) {
  if (key === 'matches') updateMatchFiltersDOM({ refreshList });
  else updateEntityHistoryDOM(key);
}

function renderFilterDates(key) {
  const f = getFilterCalendarFilters(key);
  const cal = filterCalendar?.key === key ? filterCalendar : null;
  const btn = (field, label) => {
    const on = cal?.field === field;
    return `
        <div class="match-filters__field match-filters__field--date">
          <span class="match-filters__label">${label}</span>
          <button type="button" class="match-filters__date-btn${on ? ' match-filters__date-btn--open' : ''}${f[field] ? '' : ' match-filters__date-btn--empty'}" data-action="toggle-filter-calendar" data-key="${key}" data-field="${field}" aria-expanded="${on ? 'true' : 'false'}">${f[field] ? formatDate(f[field], { weekday: false }) : 'dowolnie'}</button>
        </div>`;
  };
  return `
      <div class="match-filters__dates">${btn('dateFrom', 'Od')}${btn('dateTo', 'Do')}</div>
      ${cal ? renderFilterCalendar(cal, f[cal.field]) : ''}`;
}

function renderFilterCalendar(cal, value) {
  const { min, max, note, season } = getFilterCalendarBounds();
  const canPrev = cal.month > min.slice(0, 7);
  const canNext = canGoCalendarNext(cal.month, max);
  const hint = !canPrev ? note : (!canNext && season && season !== currentSeasonYear() ? `Tu kończy się sezon ${season}.` : '');
  return `
      <div class="date-calendar date-calendar--filter">
        <div class="date-calendar__head">
          <button type="button" class="date-calendar__nav${canPrev ? '' : ' date-calendar__nav--off'}" data-action="filter-calendar-month" data-delta="-1" aria-label="Poprzedni miesiąc">‹</button>
          <span class="date-calendar__title">${calendarMonthLabel(cal.month)}</span>
          <button type="button" class="date-calendar__nav${canNext ? '' : ' date-calendar__nav--off'}" data-action="filter-calendar-month" data-delta="1" aria-label="Następny miesiąc">›</button>
        </div>
        <div class="date-calendar__grid">${renderCalendarDays(cal.month, value, { action: 'filter-calendar-day', minIso: min })}</div>
        ${hint ? `<p class="date-calendar__note">${hint}</p>` : ''}
        ${value ? '<button type="button" class="date-calendar__clear" data-action="filter-calendar-clear">Usuń datę</button>' : ''}
      </div>`;
}

function handleFilterCalendarClick(target) {
  const toggle = target.closest('[data-action="toggle-filter-calendar"]');
  if (toggle) {
    const { key, field } = toggle.dataset;
    const same = filterCalendar?.key === key && filterCalendar.field === field;
    const { min, max } = getFilterCalendarBounds();
    const start = getFilterCalendarFilters(key)[field] || max;
    filterCalendar = same ? null : { key, field, month: (start < min ? min : start > max ? max : start).slice(0, 7) };
    refreshFilterCalendarOwner(key);
    return true;
  }
  const cal = filterCalendar;
  if (!cal) return false;
  const nav = target.closest('[data-action="filter-calendar-month"]');
  if (nav) {
    const { min, max } = getFilterCalendarBounds();
    const next = shiftCalendarMonth(cal.month, Number(nav.dataset.delta));
    if (next >= min.slice(0, 7) && next <= max.slice(0, 7)) cal.month = next;
    refreshFilterCalendarOwner(cal.key);
    return true;
  }
  const day = target.closest('[data-action="filter-calendar-day"]');
  const clear = target.closest('[data-action="filter-calendar-clear"]');
  if (day || clear) {
    if (day && day.dataset.date > todayIso()) {
      alertFutureDate();
      return true;
    }
    const f = getFilterCalendarFilters(cal.key);
    f[cal.field] = clear ? '' : day.dataset.date;
    if (f.dateFrom && f.dateTo && f.dateFrom > f.dateTo) [f.dateFrom, f.dateTo] = [f.dateTo, f.dateFrom];
    filterCalendar = null;
    refreshFilterCalendarOwner(cal.key, true);
    return true;
  }
  return false;
}

function filterPlayerIdsOverlap(filterIds, matchIds) {
  if (!filterIds.length) return true;
  const set = new Set((matchIds || []).map(id => Number(id)));
  return filterIds.some(id => set.has(Number(id)));
}

function filterPlayerIdSelected(selectedIds, playerId) {
  const n = Number(playerId);
  return selectedIds.some(id => Number(id) === n);
}

function toggleMatchFilterPlayerIn(filters, role, playerId) {
  const id = typeof playerId === 'number' ? playerId : parseInt(playerId, 10);
  if (Number.isNaN(id)) return;
  const key = { participant: 'participantIds', winner: 'winnerIds', partner: 'partnerIds', opponent: 'opponentIds' }[role];
  if (!key) return;
  const ids = filters[key];
  const idx = ids.findIndex(x => Number(x) === id);
  if (idx >= 0) ids.splice(idx, 1);
  else ids.push(id);
  if (role === 'winner' && ids.length) filters.drawsOnly = false;
}

function renderMatchFilterTriggerContent(selectedIds) {
  const picked = selectedIds.map(id => getPlayer(id)).filter(Boolean);
  if (!picked.length) return '<span class="dropdown-picker__placeholder">Wszyscy</span>';
  const faces = picked.slice(0, 4).map(p => renderAvatarHtml(p.displayName, getPlayerAvatarUrl(p.id), 'avatar-xs')).join('');
  const text = picked.length <= 2
    ? picked.map(p => escAttr(p.displayName)).join(', ')
    : `${picked.length} ${plCountLabel(picked.length, { one: 'osoba', few: 'osoby', many: 'osób' })}`;
  return `<span class="match-filters__faces">${faces}</span><span class="dropdown-picker__label">${text}</span>`;
}

let matchFiltersOpen = false;
let profileOpen = false;
let notifCenterOpen = false;
let notifListSelectMode = false;
let notifListSelectedIds = new Set();
const notifFloatShownIds = new Set();
let notifFloatTimer = null;
let openMatchId = null;
let refereeSyncPending = false;
let matchView = 'detail';
let matchInfoOpen = false;
let newMatchOpen = false;
let newMatchDraft = null;
let teamAvatarSide = null;
let teamAvatarEditId = null;
let matchTeamEditSide = null;
let matchTeamSaveToRoster = false;
let matchTeamAvatarSide = null;
let rosterRotationOpen = false;
let rosterRotationDraft = null;
let rosterRotationSourceMatchId = null;
let matchSeriesExpanded = new Set();
/** v332: serie rozwinięte domyślnie (jedyna seria w dniu), które użytkownik zwinął ręcznie */
let matchSeriesCollapsed = new Set();
/** v326: ręczne rozwinięcia/zwinięcia dni na liście meczów (data ISO → true/false) i rozwinięte stare sezony. */
let matchDayOpenOverrides = new Map();
let matchSeasonExpanded = new Set();
let matchListSelectMode = false;
let matchListSelectedIds = new Set();
let planListSelectMode = false;
let planListSelectedIds = new Set();
let setPlayOpen = false;
let editSetN = null;
let setDetailN = null;
let pendingRemoteMatchUi = null;
let leagueUiApplyTimer = null;
let setTimerInterval = null;
let longPressTimer = null;
let suppressNextClick = false;
let matchClockInterval = null;
let liveLeagueSyncInterval = null;
let reopenMatchEdit = false;
let matchEditSnapshot = null;
let servePickerMatchId = null;
let servePickerPhase = null;
let servePickerChosenSide = null;
let servePickerConfirmTimer = null;
let serveExpandFinalizeTimer = null;
let serveDrawRunning = false; // v322: trwa animacja losowania serwującego
const timelineBarFilters = { warmup: true, serve: true };
let timelineTipPinned = false;
let timelineTipActiveSeg = null;
let timelineTipScrollRaf = null;
const SERVE_CONFIRM_MS = 1000;
const SERVE_EXPAND_MS = 1200;
let liveSettlingUntil = 0;
let pendingConfirm = null;
let wakeLockRef = null;
let ctxTarget = null;
let deferredInstallPrompt = null;

const CALENDAR_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>`;
const CLOCK_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`;
/* v367: menu statystyk — ikony pełne, dwa odcienie jednego koloru */
const STATS_GLOBAL_ICON = `<svg width="28" height="28" viewBox="0 0 28 28" fill="currentColor" aria-hidden="true"><rect x="3" y="16" width="5.5" height="9" rx="1.6" opacity=".4"/><rect x="11.25" y="12.5" width="5.5" height="12.5" rx="1.6" opacity=".7"/><rect x="19.5" y="9" width="5.5" height="16" rx="1.6"/><path d="M4 10.5l6.5-4 4.5 2L21.5 3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const STATS_RANKING_ICON = `<svg width="28" height="28" viewBox="0 0 28 28" fill="currentColor" aria-hidden="true"><path d="M14 2l1.7 3.5 3.8.5-2.8 2.7.7 3.8L14 10.7l-3.4 1.8.7-3.8L8.5 6l3.8-.5z"/><path d="M10 15.5a1.5 1.5 0 011.5-1.5h5a1.5 1.5 0 011.5 1.5V25h-8z"/><path d="M2.5 19.5A1.5 1.5 0 014 18h4.5v7H4a1.5 1.5 0 01-1.5-1.5z" opacity=".6"/><path d="M19.5 21H24a1.5 1.5 0 011.5 1.5v1A1.5 1.5 0 0124 25h-4.5z" opacity=".4"/></svg>`;
const STATS_H2H_ICON = `<svg width="28" height="28" viewBox="0 0 28 28" fill="currentColor" aria-hidden="true"><circle cx="7" cy="9" r="3.8"/><path d="M1.5 22c0-4 2.3-7 5.5-7s5.5 3 5.5 7a1 1 0 01-1 1h-9a1 1 0 01-1-1z"/><g opacity=".45"><circle cx="21" cy="9" r="3.8"/><path d="M15.5 22c0-4 2.3-7 5.5-7s5.5 3 5.5 7a1 1 0 01-1 1h-9a1 1 0 01-1-1z"/></g><path d="M15.3 3l-3 5.5h3.2L12.7 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
/* v367: ikony kalendarzy przy „Dodaj do kalendarza” */
const GOOGLE_CALENDAR_ICON = `<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path d="M4.5 2H21v5H7v14H2V4.5A2.5 2.5 0 014.5 2z" fill="#4285f4"/><path d="M21 2h2.5A2.5 2.5 0 0126 4.5V7h-5z" fill="#1967d2"/><path d="M21 7h5v14h-5z" fill="#fbbc04"/><path d="M7 21h14v5H7z" fill="#34a853"/><path d="M2 21h5v5H4.5A2.5 2.5 0 012 23.5z" fill="#188038"/><path d="M21 21h5l-5 5z" fill="#ea4335"/><path d="M7 7h14v14H7z" fill="#fff"/><text x="14" y="18" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" font-weight="700" fill="#4285f4">31</text></svg>`;
/** Kartka jak w kalendarzu iPhone'a — z dniem tej gry. */
function renderIosCalendarIcon(date) {
  const day = ['ndz', 'pon', 'wt', 'śr', 'czw', 'pt', 'sob'][date.getDay()];
  return `<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><rect x="1" y="1" width="26" height="26" rx="6.5" fill="#fff"/><text x="14" y="9.5" text-anchor="middle" font-family="-apple-system, Arial, sans-serif" font-size="7" font-weight="700" fill="#ff3b30">${day.toUpperCase()}</text><text x="14" y="23.5" text-anchor="middle" font-family="-apple-system, Arial, sans-serif" font-size="15" font-weight="400" fill="#1c1c1e">${date.getDate()}</text></svg>`;
}
const PLACE_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M12 2a8 8 0 00-8 8c0 5.2 5.3 10 7.3 11.7a1 1 0 001.4 0C14.7 20 20 15.2 20 10a8 8 0 00-8-8zm0 11a3 3 0 110-6 3 3 0 010 6z"/></svg>`;
const COURT_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2.5" width="14" height="19" rx="1"/><path d="M5 12h14M5 7.5h14M5 16.5h14M12 2.5v5M12 16.5v5"/></svg>`;
const NOTE_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3h10l4 4v14H5z"/><path d="M9 11h6M9 15h6"/></svg>`;
const HEART_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.5S3 15.2 3 9.2A4.7 4.7 0 0112 7a4.7 4.7 0 019 2.2c0 6-9 11.3-9 11.3z"/></svg>`;
const INVITE_PLUS_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/></svg>`;
const PLAN_OVERLAY_CLOSE = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`;
const HOME_ICON = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>`;
const DICE_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="16" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="8" cy="16" r="1.2" fill="currentColor" stroke="none"/><circle cx="16" cy="16" r="1.2" fill="currentColor" stroke="none"/></svg>`;
const TEAM_NAME_CLEAR_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`;
const BIOMETRIC_ICON = '<span class="biometric-icon" aria-hidden="true"><img src="icons/biometric-fingerprint.png" width="48" height="48" alt=""></span>';
const PICKER_CHEVRON = '<svg class="dropdown-picker__chevron-svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
const FILTER_ICON = '<svg class="match-filters-toggle__icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>';
const DANGER_WORD_DELETE = 'USUŃ';
const DANGER_WORD_RESET = 'WYCZYŚĆ';

const MAX_PLAYER_TEAM_NAME_LEN = 27;

function clampPlayerOrTeamName(raw) {
  return String(raw ?? '').trim().slice(0, MAX_PLAYER_TEAM_NAME_LEN);
}

function sanitizePlayerOrTeamNameInput(raw) {
  return String(raw ?? '').slice(0, MAX_PLAYER_TEAM_NAME_LEN);
}

function playerOrTeamNameError(raw, emptyMsg = 'Podaj nazwę') {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return emptyMsg;
  if (trimmed.length > MAX_PLAYER_TEAM_NAME_LEN) return `Maksymalnie ${MAX_PLAYER_TEAM_NAME_LEN} znaków`;
  return null;
}

function normalizeStoredNames() {
  players.forEach(p => {
    if (p.displayName) p.displayName = clampPlayerOrTeamName(p.displayName);
  });
  teams.forEach(t => {
    if (t.name) t.name = clampPlayerOrTeamName(t.name);
  });
  matches.forEach(m => {
    if (m.teamMeta?.A?.name) m.teamMeta.A.name = clampPlayerOrTeamName(m.teamMeta.A.name);
    if (m.teamMeta?.B?.name) m.teamMeta.B.name = clampPlayerOrTeamName(m.teamMeta.B.name);
    if (m.tempGuests) {
      Object.keys(m.tempGuests).forEach(k => {
        m.tempGuests[k] = clampPlayerOrTeamName(m.tempGuests[k]);
      });
    }
  });
}

const RANDOM_TEAM_NAMES = [
  'Gwardia Narciarzy', 'Ekipa Eskimosów', 'Gorzelnicy', 'Szalone Wiewiórki', 'Łotrzykowie z Podwórka',
  'Cebulowa Liga', 'Mistrzowie Kuchenki', 'Nocni Maruderzy', 'Kapitanowie Chaosu', 'Zespół z Piwnicy',
  'Wataha Niedźwiedzi', 'Bracia od Herbaty', 'Szybcy jak Ślimak', 'Drużyna Pomyłek', 'Kosmiczni Ogrodnicy',
  'Wojownicy Klawiatury', 'Bandyci od Kanapek', 'Legenda Podłogi', 'Szczęśliwe Kopyta', 'Złodzieje Snów',
  'Ekipa Bez Planu', 'Mocni w Głowie', 'Pogromcy Lodówki', 'Stoicyczni Optymiści', 'Władcy Przypadku',
  'Nieustraszeni Kanapowicze', 'Komando Konfitury', 'Zawodowi Amatorzy', 'Dzielni Niezdarni', 'Fabryka Charakteru',
  'Podróżnicy w Czasie', 'Mistrzowie Niedzieli', 'Ekipa Trzech Problemów', 'Szaleni Naukowcy', 'Grono Podejrzanych',
];

const PAUSE_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>`;
const PLAY_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>`;
const HEADER_USER_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>`;
const BELL_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 01-3.46 0"/></svg>`;

const content = document.getElementById('content');
const pageSubtitle = document.getElementById('page-subtitle');
const headerAvatar = document.getElementById('header-avatar');
const notifCenterBtn = document.getElementById('notif-center-btn');
const notifCenterBadge = document.getElementById('notif-center-badge');
const profileBtn = document.getElementById('profile-btn');
const avatarInput = document.getElementById('avatar-input');
const teamAvatarInput = document.getElementById('team-avatar-input');
const fab = document.getElementById('fab');

const SERVE_PICKER_KEY = 'badminton-serve-picker-match';

function normalizeMatch(m) {
  const created = m.createdAt || Date.parse((m.date || todayIso()) + 'T12:00:00') || 0;
  return {
    sets: [],
    status: 'finished',
    scoreA: 0,
    scoreB: 0,
    ...m,
    sets: Array.isArray(m.sets) ? m.sets : [],
    status: m.status || 'finished',
    updatedAt: m.updatedAt || created || 0,
  };
}

function touchMatchUpdated(m) {
  if (m) m.updatedAt = Date.now();
}

function touchPlayerUpdated(p) {
  if (p) p.updatedAt = Date.now();
}

function touchTeamUpdated(t) {
  if (t) t.updatedAt = Date.now();
}

function emptyLeagueTombstones() {
  return { matches: {}, players: {}, teams: {} };
}

function normalizeLeagueTombstones(raw) {
  const base = emptyLeagueTombstones();
  if (!raw || typeof raw !== 'object') return base;
  for (const kind of ['matches', 'players', 'teams']) {
    const src = raw[kind];
    if (!src || typeof src !== 'object') continue;
    for (const [id, ts] of Object.entries(src)) {
      const t = Number(ts) || 0;
      if (t > 0) base[kind][id] = Math.max(base[kind][id] || 0, t);
    }
  }
  return base;
}

function mergeLeagueTombstones(local, remote) {
  const a = normalizeLeagueTombstones(local);
  const b = normalizeLeagueTombstones(remote);
  const out = emptyLeagueTombstones();
  for (const kind of ['matches', 'players', 'teams']) {
    const keys = new Set([...Object.keys(a[kind]), ...Object.keys(b[kind])]);
    for (const id of keys) {
      const ts = Math.max(a[kind][id] || 0, b[kind][id] || 0);
      if (ts > 0) out[kind][id] = ts;
    }
  }
  return out;
}

function recordLeagueTombstone(kind, id) {
  if (!leagueTombstones[kind]) leagueTombstones[kind] = {};
  const key = String(id);
  leagueTombstones[kind][key] = Math.max(leagueTombstones[kind][key] || 0, Date.now());
}

function isLeagueEntityDeleted(kind, id) {
  const ts = leagueTombstones[kind] || {};
  return !!(ts[String(id)] || ts[id]);
}

function filterEntitiesByTombstones(items, kind, idKey = 'id') {
  return (items || []).filter(x => !isLeagueEntityDeleted(kind, x[idKey]));
}

function filterEntitiesByTombstoneMap(items, kind, tombstoneMap, idKey = 'id') {
  const ts = tombstoneMap?.[kind] || {};
  return (items || []).filter(x => {
    const id = x[idKey];
    return !(ts[String(id)] || ts[id]);
  });
}

function applyLeagueTombstones() {
  matches = filterEntitiesByTombstones(matches, 'matches');
  players = filterEntitiesByTombstones(players, 'players');
  teams = filterEntitiesByTombstones(teams, 'teams');
}

function mergeEntityByUpdatedAt(local, remote, idKey) {
  const map = new Map(local.map(x => [x[idKey], x]));
  for (const r of remote) {
    const l = map.get(r[idKey]);
    if (!l) {
      map.set(r[idKey], r);
      continue;
    }
    const rT = r.updatedAt || 0;
    const lT = l.updatedAt || 0;
    map.set(r[idKey], rT >= lT ? r : l);
  }
  return [...map.values()];
}

function mergePlayerByUpdatedAt(local, remote) {
  if (!local) return remote;
  if (!remote) return local;
  const lClaimed = !local.isGuest && local.authUserId;
  const rClaimed = !remote.isGuest && remote.authUserId;
  if (lClaimed && remote.isGuest) {
    return { ...local, updatedAt: Math.max(local.updatedAt || 0, remote.updatedAt || 0) };
  }
  if (rClaimed && local.isGuest) {
    return { ...remote, updatedAt: Math.max(local.updatedAt || 0, remote.updatedAt || 0) };
  }
  const rT = remote.updatedAt || 0;
  const lT = local.updatedAt || 0;
  return rT >= lT ? remote : local;
}

function mergePlayersByUpdatedAt(local, remote) {
  const map = new Map(local.map(x => [x.id, x]));
  for (const r of remote) {
    map.set(r.id, mergePlayerByUpdatedAt(map.get(r.id), r));
  }
  return [...map.values()];
}

function hasActiveLiveSet(m) {
  if (!m?.liveSet) return false;
  return !(m.sets || []).some(s => s.n === m.liveSet.n && s.status === 'finished');
}

function ensureLiveSetRow(m) {
  if (!m?.liveSet || !hasActiveLiveSet(m)) return m;
  const n = m.liveSet.n;
  const sets = [...(m.sets || [])];
  const idx = sets.findIndex(s => s.n === n);
  const row = {
    n,
    scoreA: m.liveSet.scoreA ?? 0,
    scoreB: m.liveSet.scoreB ?? 0,
    status: 'live',
  };
  if (idx < 0) return { ...m, sets: [...sets, row] };
  if (sets[idx].status === 'finished') return m;
  if (sets[idx].status === 'live' && sets[idx].scoreA === row.scoreA && sets[idx].scoreB === row.scoreB) return m;
  const next = [...sets];
  next[idx] = { ...next[idx], ...row, status: 'live' };
  return { ...m, sets: next };
}

function repairSetRows(m) {
  if (!m?.sets?.length) return m;
  const liveN = hasActiveLiveSet(m) ? m.liveSet.n : null;
  let changed = false;
  const sets = m.sets.map(s => {
    if (liveN != null && s.n === liveN) return s;
    if (s.status === 'live') {
      changed = true;
      const { status, ...rest } = s;
      return { ...rest, status: 'finished' };
    }
    if (!s.status) {
      changed = true;
      return { ...s, status: 'finished' };
    }
    return s;
  });
  return changed ? { ...m, sets } : m;
}

function persistScrubbedMatch(m) {
  if (!m) return m;
  const fixed = scrubGhostLiveSet(m);
  const mi = matches.findIndex(x => x.id === m.id);
  if (mi >= 0 && matches[mi] !== fixed) matches[mi] = fixed;
  return fixed;
}

function scrubGhostLiveSet(m) {
  if (!m) return m;
  m = ensureLiveSetRow(m);
  m = repairSetRows(m);
  if (!hasActiveLiveSet(m) && m.liveSet) {
    m = { ...m };
    delete m.liveSet;
  }
  if (m.status === 'active' || m.status === 'finished') recalcMatchScores(m);
  return m;
}

function beginLiveSettling(ms = 4000) {
  liveSettlingUntil = Date.now() + ms;
}

function isLiveSettling() {
  return Date.now() < liveSettlingUntil;
}

function ensureMatchResultFields(m) {
  if (!m || m.status !== 'finished' || m.result) return m;
  const copy = { ...m };
  recalcMatchScores(copy);
  if (copy.scoreA === copy.scoreB) {
    copy.result = 'draw';
    copy.winnerId = null;
  } else {
    copy.result = 'win';
    const team = getWinningTeamIds(copy);
    copy.winnerId = team ? team[0] : null;
  }
  return copy;
}

function mergeActiveLiveSetScores(local, remote) {
  if (!hasActiveLiveSet(local) || !hasActiveLiveSet(remote)) return null;
  if (local.liveSet.n !== remote.liveSet.n) return null;
  const lT = local.updatedAt || 0;
  const rT = remote.updatedAt || 0;
  if (rT > lT) return remote.liveSet;
  if (lT > rT) return local.liveSet;
  return remote.liveSet;
}

function applyMergedLiveSet(match, liveSet) {
  const m = { ...match, liveSet: { ...match.liveSet, ...liveSet } };
  m.sets = (m.sets || []).map(s => {
    if (s.n !== liveSet.n) return s;
    return { ...s, scoreA: liveSet.scoreA, scoreB: liveSet.scoreB, status: s.status === 'finished' ? 'finished' : 'live' };
  });
  return m;
}

/**
 * v318: czas w milisekundach (z ułamkiem sekundy). Wcześniej merge i tyknięcia zaokrąglały w dół
 * i ustawiały punkt odniesienia na „teraz”, gubiąc do ~1 s przy każdym merge — telefony rozjeżdżały się.
 */
function clockElapsedMs(elapsedSec, tickAt, running) {
  let ms = (elapsedSec || 0) * 1000;
  if (running && tickAt) ms += Math.max(0, Date.now() - tickAt);
  return ms;
}

function matchClockElapsedMs(m) {
  if (!m?.matchClock || isManualArchiveMatch(m)) return 0;
  const mc = m.matchClock;
  return clockElapsedMs(mc.elapsedSec, mc.lastTickAt, mc.status === 'running');
}

function liveSetElapsedMs(m) {
  if (!m?.liveSet) return 0;
  return clockElapsedMs(m.liveSet.elapsedSec, m.liveSet.lastTickAt, m.liveSet.status === 'running');
}

function serveDuelElapsedMs(m) {
  if (!m?.serveDuel) return 0;
  return clockElapsedMs(m.serveDuel.serveSec, m.serveDuel.serveTickAt, true);
}

/** Rozbija ms na pełne sekundy + punkt odniesienia zachowujący ułamek. */
function splitClockMs(ms, now, running) {
  const sec = Math.floor(ms / 1000);
  return { sec, tickAt: running ? now - (ms - sec * 1000) : null };
}

function mergeMatchTimings(local, remote, result) {
  if (!result || result.status !== 'active') return result;
  const l = local || {};
  const r = remote || {};
  const now = Date.now();
  const out = { ...result };

  const maxMcMs = Math.max(matchClockElapsedMs(l), matchClockElapsedMs(r), matchClockElapsedMs(out));
  const mcBase = out.matchClock || l.matchClock || r.matchClock;
  if (mcBase) {
    const status = mcBase.status || 'idle';
    const mc = splitClockMs(maxMcMs, now, status === 'running');
    out.matchClock = {
      ...mcBase,
      elapsedSec: mc.sec,
      status,
      lastTickAt: mc.tickAt,
      startedAt: mcBase.startedAt || l.matchClock?.startedAt || r.matchClock?.startedAt || null,
    };
  }

  if (out.liveSet && hasActiveLiveSet(out)) {
    const ln = l.liveSet;
    const rn = r.liveSet;
    const sameSet = (!ln || ln.n === out.liveSet.n) && (!rn || rn.n === out.liveSet.n);
    if (sameSet) {
      const maxPlayMs = Math.max(
        ln?.n === out.liveSet.n ? liveSetElapsedMs(l) : 0,
        rn?.n === out.liveSet.n ? liveSetElapsedMs(r) : 0,
        liveSetElapsedMs(out),
      );
      const maxServe = Math.max(ln?.serveSec || 0, rn?.serveSec || 0, out.liveSet.serveSec || 0);
      const status = out.liveSet.status;
      const ls = splitClockMs(maxPlayMs, now, status === 'running');
      out.liveSet = {
        ...out.liveSet,
        serveSec: maxServe,
        elapsedSec: ls.sec,
        status,
        lastTickAt: ls.tickAt,
      };
    }
  }

  if (out.serveDuel) {
    const sd = splitClockMs(Math.max(serveDuelElapsedMs(l), serveDuelElapsedMs(r), serveDuelElapsedMs(out)), now, true);
    out.serveDuel = { ...out.serveDuel, serveSec: sd.sec, serveTickAt: sd.tickAt };
  }

  const maxRest = Math.max(getTimingRest(l), getTimingRest(r), getTimingRest(out));
  const timingBase = out.matchTiming || l.matchTiming || r.matchTiming;
  if (timingBase) {
    const phase = getTimingPhase(out);
    const timing = { ...timingBase };
    const lPeriods = l.matchTiming?.breakPeriods || [];
    const rPeriods = r.matchTiming?.breakPeriods || [];
    const lPSum = lPeriods.reduce((a, b) => a + b, 0);
    const rPSum = rPeriods.reduce((a, b) => a + b, 0);
    if (rPSum > lPSum) timing.breakPeriods = [...rPeriods];
    else if (lPSum > rPSum) timing.breakPeriods = [...lPeriods];

    if (isRestPhase(phase)) {
      const storedRest = Math.max(l.matchTiming?.restSec || 0, r.matchTiming?.restSec || 0, timing.restSec || 0);
      const phaseNeeded = Math.max(0, maxRest - storedRest);
      timing.restSec = storedRest;
      timing.phaseStartedAt = now - phaseNeeded * 1000;
    } else {
      timing.restSec = maxRest;
    }
    out.matchTiming = timing;
  }

  if (!hasMatchClockStarted(out)) {
    const maxWarm = Math.max(getPreMatchElapsed(l), getPreMatchElapsed(r), getPreMatchElapsed(out));
    if (maxWarm > 0) {
      const started = now - maxWarm * 1000;
      out.warmupStartedAt = started;
      if (out.matchTiming?.phase === 'warmup') {
        out.matchTiming = { ...out.matchTiming, phaseStartedAt: started };
      }
    }
  }

  if (getTimingPhase(out) === 'inter_break' && out.matchTiming) {
    const maxBreak = Math.max(getInterBreakElapsed(l), getInterBreakElapsed(r), getInterBreakElapsed(out));
    if (maxBreak > 0) {
      out.matchTiming = { ...out.matchTiming, phaseStartedAt: now - maxBreak * 1000 };
    }
  }

  if (out.sets?.length) {
    out.sets = out.sets.map(s => {
      if (s.status !== 'finished') return s;
      const ls = (l.sets || []).find(x => x.n === s.n && x.status === 'finished');
      const rs = (r.sets || []).find(x => x.n === s.n && x.status === 'finished');
      const maxDur = Math.max(s.durationSec || 0, ls?.durationSec || 0, rs?.durationSec || 0);
      return maxDur > (s.durationSec || 0) ? { ...s, durationSec: maxDur } : s;
    });
  }

  return out;
}

function finalizeMergedMatch(local, remote, result) {
  const lT = local?.updatedAt || 0;
  const rT = remote?.updatedAt || 0;
  let merged = mergeMatchTimings(local || {}, remote || {}, result);
  merged.updatedAt = Math.max(lT, rT, merged.updatedAt || 0);
  return scrubGhostLiveSet(ensureMatchResultFields(merged));
}

function isSetFinishedInMatch(m, setN) {
  return (m.sets || []).some(s => s.n === setN && s.status === 'finished');
}

function mergeMatchByUpdatedAt(local, remote) {
  if (!local) return finalizeMergedMatch(null, remote, remote);
  if (!remote) return finalizeMergedMatch(local, null, local);
  const lT = local.updatedAt || 0;
  const rT = remote.updatedAt || 0;

  if (local.status === 'finished' && remote.status === 'active') {
    return finalizeMergedMatch(local, remote, { ...local, updatedAt: Math.max(lT, rT) });
  }
  if (remote.status === 'finished' && local.status === 'active') {
    return finalizeMergedMatch(local, remote, { ...remote, updatedAt: Math.max(lT, rT) });
  }

  if (!hasActiveLiveSet(local) && hasActiveLiveSet(remote)) {
    const rn = remote.liveSet.n;
    if (isSetFinishedInMatch(local, rn)) {
      const merged = { ...local, updatedAt: Math.max(lT, rT) };
      delete merged.liveSet;
      return finalizeMergedMatch(local, remote, merged);
    }
  }
  if (hasActiveLiveSet(local) && !hasActiveLiveSet(remote)) {
    const ln = local.liveSet.n;
    if (isSetFinishedInMatch(remote, ln) && rT > lT) {
      return finalizeMergedMatch(local, remote, remote);
    }
  }

  if (hasActiveLiveSet(local) && !hasActiveLiveSet(remote) && !remote?.serveDuel && lT >= rT) {
    return finalizeMergedMatch(local, remote, local);
  }

  const remoteCanceledLive = hasActiveLiveSet(local) && !hasActiveLiveSet(remote) && !remote?.serveDuel;
  const remoteCanceledServe = isServeDuelActive(local) && !remote?.serveDuel && !hasActiveLiveSet(remote);
  if ((remoteCanceledLive || remoteCanceledServe) && rT > lT) {
    return finalizeMergedMatch(local, remote, { ...remote, updatedAt: Math.max(lT, rT) });
  }

  const openProtected = local.id === openMatchId && (
    servePickerPhase || isLiveSettling() || (isServeDuelActive(local) && servePickerMatchId === local.id)
    || (setPlayOpen && hasActiveLiveSet(local))
  );
  if (openProtected && lT >= rT - 1000 && !(remoteCanceledLive || remoteCanceledServe)) {
    return finalizeMergedMatch(local, remote, { ...local, updatedAt: Math.max(lT, rT) });
  }

  let result = lT >= rT ? local : remote;
  const mergedLiveSet = mergeActiveLiveSetScores(local, remote);
  if (mergedLiveSet) {
    result = applyMergedLiveSet(result, mergedLiveSet);
  }
  return finalizeMergedMatch(local, remote, result);
}

function mergeMatchesByUpdatedAt(local, remote) {
  const map = new Map(local.map(x => [x.id, x]));
  for (const r of remote) {
    const l = map.get(r.id);
    map.set(r.id, l ? mergeMatchByUpdatedAt(l, r) : r);
  }
  return [...map.values()];
}

function mergePushSubscriptions(local, remote) {
  const out = { ...(local || {}) };
  Object.entries(remote || {}).forEach(([pid, entry]) => {
    if (!entry?.subscription?.endpoint && !entry?.endpoint) return;
    const prev = out[pid];
    if (!prev || (entry.updatedAt || 0) >= (prev.updatedAt || 0)) out[pid] = entry;
  });
  return out;
}

function mergeSignupInvites(local, remote) {
  const map = new Map();
  [...local, ...remote].forEach(inv => {
    if (!inv?.token) return;
    const prev = map.get(inv.token);
    if (!prev || (inv.createdAt || 0) >= (prev.createdAt || 0)) map.set(inv.token, inv);
  });
  const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
  return [...map.values()].filter(inv => (inv.createdAt || 0) > cutoff).slice(-80);
}

/** v375: przeczytane, jeśli ostatnio oznaczono jako przeczytane (a nie z powrotem jako nowe). */
function isNotifRead(n) {
  return !!n?.readAt && n.readAt >= (n.unreadAt || 0);
}

function mergePlanNotifications(local, remote) {
  const map = new Map();
  [...local, ...remote].forEach(n => {
    if (!n?.id) return;
    const prev = map.get(n.id);
    if (!prev) {
      map.set(n.id, n);
      return;
    }
    // v375: przeczytane / nieprzeczytane / usunięte — wygrywa późniejszy znacznik z obu stron
    const latest = k => Math.max(n[k] || 0, prev[k] || 0) || null;
    const marks = { readAt: latest('readAt'), unreadAt: latest('unreadAt'), deletedAt: latest('deletedAt'), heartAt: latest('heartAt'), reactedAt: latest('reactedAt'), reactClosedAt: latest('reactClosedAt') };
    // v382: reakcja (serduszko / oklaski) z tej strony, która zareagowała
    const reaction = (n.reactedAt || 0) >= (prev.reactedAt || 0) ? (n.reaction || prev.reaction) : (prev.reaction || n.reaction);
    if (reaction) marks.reaction = reaction;
    const pushRelayedAt = n.pushRelayedAt || prev.pushRelayedAt || undefined;
    const merged = (n.createdAt || 0) >= (prev.createdAt || 0) ? { ...n, ...marks } : { ...prev, ...marks };
    if (pushRelayedAt) merged.pushRelayedAt = pushRelayedAt;
    map.set(n.id, merged);
  });
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  return [...map.values()].filter(n => (n.createdAt || 0) > cutoff).slice(-200);
}

/** v362: e-mail konta nie trafia do wspólnych danych ligi (czytelnych także bez logowania). */
function stripPlayerPrivateFields(p) {
  if (!p || typeof p !== 'object' || !('authEmail' in p)) return p;
  const { authEmail, ...rest } = p;
  return rest;
}

function applyLeagueState(data, opts = {}) {
  if (!data) return;
  if (Array.isArray(data.players)) data = { ...data, players: data.players.map(stripPlayerPrivateFields) };
  const remoteReset = data.leagueResetAt || 0;
  const forceReplace = remoteReset > leagueResetAt;
  if (forceReplace) leagueResetAt = remoteReset;
  const useMerge = !!opts.merge && !forceReplace;
  const ver = data.stateVersion || 0;
  const syncSnap = useMerge ? captureMatchSyncSnapshot() : null;
  const preMatchIds = useMerge ? new Set(matches.map(m => m.id)) : null;
  const preRotationNextIds = useMerge
    ? new Map(matches.filter(m => m.rosterRotationNextMatchId).map(m => [m.id, m.rosterRotationNextMatchId]))
    : null;

  if (useMerge) {
    const cloudTombstones = normalizeLeagueTombstones(data.tombstones);
    leagueTombstones = mergeLeagueTombstones(leagueTombstones, data.tombstones);
    const remoteFilter = opts.cloudSync
      ? (items, kind) => filterEntitiesByTombstoneMap(items, kind, cloudTombstones)
      : (items, kind) => filterEntitiesByTombstones(items, kind);
    const remotePlayers = remoteFilter(Array.isArray(data.players) ? data.players : [], 'players');
    const remoteTeams = remoteFilter(data.teams || [], 'teams');
    const remoteMatches = remoteFilter(data.matches || [], 'matches')
      .map(m => repairStaleLiveMatchState(normalizeMatch(m)));
    players = mergePlayersByUpdatedAt(players, remotePlayers);
    teams = mergeEntityByUpdatedAt(teams, remoteTeams, 'id');
    matches = mergeMatchesByUpdatedAt(
      matches.map(m => repairStaleLiveMatchState(normalizeMatch(m))),
      remoteMatches,
    );
    signupInvites = mergeSignupInvites(signupInvites, data.signupInvites || []);
    planNotifications = mergePlanNotifications(planNotifications || [], Array.isArray(data.planNotifications) ? data.planNotifications : []);
    pushSubscriptions = mergePushSubscriptions(pushSubscriptions || {}, data.pushSubscriptions || {});
    plannedSessions = mergePlannedSessions(plannedSessions || [], Array.isArray(data.plannedSessions) ? data.plannedSessions : []);
    plannedSessions.forEach(normalizePlannedSession);
  } else {
    leagueTombstones = normalizeLeagueTombstones(data.tombstones);
    players = filterEntitiesByTombstones(Array.isArray(data.players) ? data.players : [], 'players');
    teams = filterEntitiesByTombstones(data.teams || [], 'teams');
    matches = filterEntitiesByTombstones(data.matches || [], 'matches')
      .map(m => repairStaleLiveMatchState(normalizeMatch(m)));
    signupInvites = Array.isArray(data.signupInvites) ? data.signupInvites : [];
    planNotifications = Array.isArray(data.planNotifications) ? data.planNotifications : [];
    pushSubscriptions = data.pushSubscriptions && typeof data.pushSubscriptions === 'object' ? data.pushSubscriptions : {};
    plannedSessions = Array.isArray(data.plannedSessions) ? data.plannedSessions : [];
    plannedSessions.forEach(normalizePlannedSession);
  }

  applyLeagueTombstones();

  repairFailedGuestClaimMerges();

  matches.forEach(m => resolveMatchGuests(m));
  processIncomingPlanNotifications();
  schedulePlanReminderChecks();
  if (preMatchIds) processRotationLeagueSync(preMatchIds, preRotationNextIds);

  if (ver < 9) {
    players = players.map(p => ({ ...p, isGuest: p.isGuest ?? false }));
    matches = matches.map(m => ({
      ...normalizeMatch(m),
      teamMeta: m.teamMeta || undefined,
      isArchive: m.isArchive ?? (m.date < todayIso()),
      tempGuests: m.tempGuests || undefined,
      liveSet: m.liveSet || undefined,
      createdAt: m.createdAt || Date.parse(m.date + 'T12:00:00') || Date.now(),
      matchClock: m.matchClock || undefined,
      firstSetStartedAt: m.firstSetStartedAt || undefined,
      warmupStartedAt: m.warmupStartedAt || undefined,
    }));
  }

  if (ver < 15) {
    matches = matches.map(m => {
      if (m.status !== 'active') return m;
      if (!hasFinishedSets(m) && !m.firstSetStartedAt && m.matchClock?.status === 'running') {
        const now = Date.now();
        return {
          ...m,
          matchClock: { elapsedSec: 0, status: 'idle', lastTickAt: null, startedAt: null },
          warmupStartedAt: m.warmupStartedAt || m.matchTiming?.phaseStartedAt || m.createdAt || now,
          matchTiming: {
            restSec: 0,
            breakPeriods: [],
            phase: 'warmup',
            phaseStartedAt: m.matchTiming?.phaseStartedAt || now,
          },
        };
      }
      if (hasFinishedSets(m) && !m.firstSetStartedAt && m.matchClock) {
        return { ...m, firstSetStartedAt: m.matchClock.startedAt || m.createdAt || Date.now() };
      }
      return m;
    });
  }

  if (ver < 17) {
    matches = matches.map(m => ({
      ...m,
      refereePlayerId: m.refereePlayerId ?? null,
      refereeRequestPlayerId: m.refereeRequestPlayerId ?? null,
    }));
  }

  if (ver < 18) {
    matches = matches.map(m => ({
      ...m,
      refereeGuest: m.refereeGuest ?? false,
    }));
  }

  if (ver < 19) {
    matches = matches.map(m => ({
      ...m,
      refereeGuestName: m.refereeGuestName ?? null,
    }));
  }

  if (ver < 20) {
    matches = matches.map(m => {
      if (m.status !== 'finished') return m;
      let refereeRecord = m.refereeRecord ?? null;
      if (!refereeRecord?.displayName && (m.refereePlayerId || m.refereeGuest)) {
        const displayName = m.refereePlayerId
          ? (players.find(p => p.id === m.refereePlayerId)?.displayName || 'Sędzia')
          : (m.refereeGuestName?.trim() || 'gość');
        if (displayName) {
          refereeRecord = {
            playerId: m.refereePlayerId ?? null,
            guestName: m.refereeGuest ? (m.refereeGuestName?.trim() || 'gość') : null,
            displayName,
          };
        }
      }
      if (!refereeRecord) return m;
      return {
        ...m,
        refereeRecord,
        refereePlayerId: null,
        refereeGuest: false,
        refereeGuestName: null,
        refereeRequestPlayerId: null,
      };
    });
  }

  players = players.map(p => ({ ...p, isGuest: p.isGuest ?? !p.authUserId }));

  if (ver < 11) {
    players = players.filter(p => p.isGuest && !p.authUserId);
    teams = [];
    matches = [];
  }

  dedupePlayers();
  scrubStaleGuestProvisional();
  normalizeStoredNames();
  mergeDuplicateTeamsByName();
  mergeDuplicateTeamsByRoster();
  relinkOrphanTeamMetas();
  matches = matches.map(m => scrubGhostLiveSet(repairStaleLiveMatchState(m)));

  if (syncSnap) {
    pendingRemoteMatchUi = reconcileRemoteMatchView(syncSnap, matches.find(x => x.id === openMatchId));
  }

  const cloudUser = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser() : null;
  if (cloudUser) {
    const linked = findPlayerByAuthUserId(cloudUser.id);
    if (linked) userSession.playerId = linked.id;
  }
  syncUserSessionAvatarFromPlayer();
}

function migrateLegacySessionAvatar(session) {
  if (!session?.playerId || !session.avatarUrl) return;
  const p = getPlayer(session.playerId);
  if (p && !p.avatarUrl) setPlayerAvatarUrl(session.playerId, session.avatarUrl);
}

function applyUserState(data) {
  if (!data?.userSession) return;
  const cloudUser = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser() : null;
  const authLoggedIn = userSession.loggedIn || !!cloudUser;
  const authEmail = userSession.authEmail || cloudUser?.email || data.userSession.authEmail || null;
  const { avatarUrl: _ignoredAvatar, ...cloudUserSession } = data.userSession;
  const localPinHash = userSession.pinHash || null;
  const localPinKey = userSession.pinKey || null;

  userSession = {
    playerId: null,
    avatarUrl: null,
    notifications: false,
    loggedIn: false,
    authEmail: null,
    pinHash: null,
    pinKey: null,
    ...userSession,
    ...cloudUserSession,
  };

  if (!cloudUserSession.pinHash && localPinHash && localPinKey) {
    userSession.pinHash = localPinHash;
    userSession.pinKey = localPinKey;
  }

  userSession.loggedIn = authLoggedIn;
  userSession.authEmail = authEmail;
  userSession.notificationPrefs = normalizeNotificationPrefs(userSession.notificationPrefs);

  if (cloudUser) {
    const linked = findPlayerByAuthUserId(cloudUser.id);
    if (linked) userSession.playerId = linked.id;
  }
  syncUserSessionAvatarFromPlayer();
  reconcilePinKey(cloudUser?.id);
}

function applyPersistedState(data) {
  if (data.leagueResetAt) leagueResetAt = Math.max(leagueResetAt, data.leagueResetAt);
  applyLeagueState(data);
  migrateLegacySessionAvatar(data.userSession);
  applyUserState(data);

  const ver = data.stateVersion || 0;
  if (ver < 11 && userSession.playerId && !players.some(p => p.id === userSession.playerId)) {
    userSession.playerId = null;
    userSession.avatarUrl = null;
  }
  syncUserSessionAvatarFromPlayer();
}

function exportLeagueState() {
  return {
    stateVersion: STATE_VERSION,
    leagueResetAt,
    players: filterEntitiesByTombstones(players, 'players').map(stripPlayerPrivateFields),
    teams: filterEntitiesByTombstones(teams, 'teams'),
    matches: filterEntitiesByTombstones(matches, 'matches'),
    plannedSessions,
    planNotifications,
    pushSubscriptions,
    tombstones: leagueTombstones,
    signupInvites,
  };
}

async function persistLeagueDeletion() {
  saveState({ skipCloudPush: true });
  if (typeof BadmintonCloud === 'undefined' || !BadmintonCloud.isConfigured()) {
    return;
  }
  if (!BadmintonCloud.getUser()) {
    if (isRefereeLeaguePushActive()) await BadmintonCloud.flushLeaguePush().catch(() => {});
    return;
  }
  try {
    await BadmintonCloud.flushPush();
  } catch (_) {
    showToast('Usunięto lokalnie — ponawiam synchronizację ligi…', 'warn');
    BadmintonCloud.schedulePush();
  }
}

function exportUserState() {
  return {
    stateVersion: STATE_VERSION,
    userSession: {
      playerId: userSession.playerId,
      notifications: userSession.notifications,
      notificationPrefs: normalizeNotificationPrefs(userSession.notificationPrefs),
      loggedIn: userSession.loggedIn,
      authEmail: userSession.authEmail,
      pinHash: userSession.pinHash || null,
      pinKey: userSession.pinKey || null,
      tourDoneAt: userSession.tourDoneAt || null,
    },
  };
}

function exportPersistedState() {
  return {
    stateVersion: STATE_VERSION,
    leagueResetAt,
    players,
    teams,
    matches,
    plannedSessions,
    planNotifications,
    pushSubscriptions,
    signupInvites,
    tombstones: leagueTombstones,
    userSession: {
      playerId: userSession.playerId,
      avatarUrl: userSession.avatarUrl,
      notifications: userSession.notifications,
      notificationPrefs: normalizeNotificationPrefs(userSession.notificationPrefs),
      loggedIn: userSession.loggedIn,
      authEmail: userSession.authEmail,
      pinHash: userSession.pinHash || null,
      pinKey: userSession.pinKey || null,
      tourDoneAt: userSession.tourDoneAt || null,
    },
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      let needsSave = !data.stateVersion || data.stateVersion < STATE_VERSION;
      const staleActive = (data.matches || []).some(m =>
        m.status === 'active' && (m.result === 'win' || m.result === 'draw') && (m.sets || []).some(s => s.status === 'finished')
      );
      applyPersistedState(data);
      if (autoArchivePastPlannedSessions()) needsSave = true;
      if (needsSave || staleActive) saveState();
    } else {
      players = [];
      teams = [];
      matches = [];
      plannedSessions = [];
      planNotifications = [];
    }
  } catch (err) {
    // v350: błąd wczytywania nie kasuje już danych — liga wróci z chmury, a sesja z PIN-em zostaje
    console.error('loadState failed', err);
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')?.userSession;
      if (saved) userSession = { ...userSession, ...saved };
    } catch (_) {}
    players = [];
    teams = [];
    matches = [];
  }
  restoreUiState();
  reconcileRefereeSession();
  syncRefereeClaimFromState();
  restoreServePickerSession();
}

function restoreServePickerSession() {
  try {
    const raw = sessionStorage.getItem(SERVE_PICKER_KEY);
    if (!raw) return;
    const id = parseInt(raw, 10);
    const m = matches.find(x => x.id === id);
    if (m && isServeDuelActive(m) && isServeDuelStarter(m)) servePickerMatchId = id;
    else sessionStorage.removeItem(SERVE_PICKER_KEY);
  } catch (_) {}
}

function saveUiState() {
  try {
    sessionStorage.setItem(UI_STATE_KEY, JSON.stringify({
      currentTab,
      statsSubView,
      rankingEntityView,
      openPlayerId: currentTab === 'players' ? openPlayerId : null,
      openTeamId: currentTab === 'players' ? openTeamId : null,
      playersRosterTab: currentTab === 'players' ? playersRosterTab : 'players',
      matchesRosterTab: currentTab === 'matches' ? matchesRosterTab : 'matches',
      openPlannedSessionId: currentTab === 'matches' ? openPlannedSessionId : null,
      profileOpen,
      openMatchId: currentTab === 'matches' ? openMatchId : null,
      reopenMatchEdit: reopenMatchEdit && openMatchId != null,
      matchFilters: currentTab === 'matches' ? normalizeMatchFilters(matchFilters) : { ...DEFAULT_MATCH_FILTERS },
    }));
  } catch (_) {}
}

function restoreUiState() {
  try {
    const refereeSession = getRefereeSession();
    if (refereeSession?.matchId) {
      currentTab = 'matches';
      openMatchId = refereeSession.matchId;
      profileOpen = false;
      enforceSpectatorTabAccess();
      return;
    }
    const raw = sessionStorage.getItem(UI_STATE_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (data.currentTab) currentTab = data.currentTab;
    if (data.statsSubView) statsSubView = data.statsSubView;
    if (data.rankingEntityView === 'teams') rankingEntityView = 'teams';
    if (data.openPlayerId && currentTab === 'players') openPlayerId = data.openPlayerId;
    else openPlayerId = null;
    if (data.openTeamId && currentTab === 'players') openTeamId = data.openTeamId;
    else openTeamId = null;
    if (data.playersRosterTab && currentTab === 'players') playersRosterTab = data.playersRosterTab;
    if (data.matchesRosterTab && currentTab === 'matches') matchesRosterTab = data.matchesRosterTab;
    if (data.openPlannedSessionId && currentTab === 'matches') openPlannedSessionId = data.openPlannedSessionId;
    else if (currentTab === 'matches') openPlannedSessionId = null;
    if (isRefereeFlowActive()) {
      const rid = getRefereeTargetMatchId();
      if (rid) {
        currentTab = 'matches';
        openMatchId = rid;
        profileOpen = false;
      }
    } else {
      if (typeof data.profileOpen === 'boolean' && !isWatchFlowActive()) profileOpen = data.profileOpen;
      if (data.currentTab === 'matches' && data.openMatchId && !isWatchFlowActive()) {
        openMatchId = data.openMatchId;
        reopenMatchEdit = !!data.reopenMatchEdit;
      }
    }
    if (data.matchFilters && typeof data.matchFilters === 'object') {
      matchFilters = normalizeMatchFilters(data.matchFilters);
    }
    matchFiltersOpen = false;
    enforceSpectatorTabAccess();
  } catch (_) {}
}

function syncBottomNav() {
  const spectator = isSpectatorMode();
  const matchSpectator = isMatchSpectatorMode();
  const refereeLocked = isRefereeUiLocked();
  document.querySelectorAll('.bottom-nav__item').forEach(b => {
    const tab = b.dataset.tab;
    const hide = refereeLocked;
    b.hidden = hide;
    // v358: w profilu żadna zakładka nie jest aktywna — każda wyprowadza z profilu
    b.classList.toggle('bottom-nav__item--active', !hide && !profileOpen && tab === currentTab);
  });
  document.getElementById('app')?.classList.toggle('app--spectator', spectator);
  document.getElementById('app')?.classList.toggle('app--match-spectator', matchSpectator);
  document.getElementById('app')?.classList.toggle('app--referee', refereeLocked);
  // v391: w trybie sędziego zamiast zakładek — niebieski kafelek „Tryb sędziego”
  const nav = document.querySelector('.bottom-nav');
  let tile = nav?.querySelector('.bottom-nav__referee');
  if (nav && refereeLocked && !tile) {
    nav.insertAdjacentHTML('beforeend', `<div class="bottom-nav__referee" role="status">${WHISTLE_ICON}<span>Tryb sędziego</span></div>`);
  } else if (tile && !refereeLocked) {
    tile.remove();
  }
}

function getSessionRole() {
  try {
    return sessionStorage.getItem(ROLE_SESSION_KEY);
  } catch (_) {
    return null;
  }
}

function setSessionRole(role) {
  try {
    if (role) sessionStorage.setItem(ROLE_SESSION_KEY, role);
    else sessionStorage.removeItem(ROLE_SESSION_KEY);
  } catch (_) {}
}

function clearSessionRole() {
  setSessionRole(null);
}

function isSpectatorMode() {
  return getSessionRole() === 'spectator' && !userSession.loggedIn;
}

function isSpectatorReadOnly() {
  return isSpectatorMode();
}

function rejectSpectatorRosterEdit() {
  if (!isSpectatorReadOnly()) return false;
  showToast('Tryb kibica — tylko podgląd', 'warn');
  return true;
}

function getWatchSession() {
  try {
    const raw = sessionStorage.getItem(WATCH_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function setWatchSession(data) {
  try {
    sessionStorage.setItem(WATCH_SESSION_KEY, JSON.stringify(data));
  } catch (_) {}
}

function isMatchSpectatorMode() {
  return isSpectatorMode() && !!getWatchSession();
}

function isWatchFlowActive() {
  if (pendingWatchMatchId || watchNamePromptOpen || getWatchSession()) return true;
  try {
    return !!sessionStorage.getItem(PENDING_WATCH_KEY);
  } catch (_) {
    return false;
  }
}

function primeWatchEntry(matchId) {
  if (userSession.loggedIn) {
    currentTab = 'matches';
    openMatchId = matchId;
    matchView = 'detail';
    rolePickerOpen = false;
    return;
  }
  setSessionRole('spectator');
  setWatchSession({ matchId, name: null, joinedAt: Date.now() });
  pendingWatchMatchId = null;
  watchNamePromptOpen = false;
  currentTab = 'matches';
  openMatchId = matchId;
  matchView = 'detail';
  profileOpen = false;
  rolePickerOpen = false;
}

function openRolePicker() {
  rolePickerOpen = true;
  profileOpen = false;
  render();
}

function returnSpectatorToWatchMatch() {
  const watchId = getWatchTargetMatchId();
  rolePickerOpen = false;
  profileOpen = false;
  if (!watchId) {
    render();
    return;
  }
  currentTab = 'matches';
  openPlayerId = null;
  openTeamId = null;
  openMatch(watchId);
}

function getWatchTargetMatchId() {
  return pendingWatchMatchId || getWatchSession()?.matchId || null;
}

async function ensureWatchLeagueSync() {
  if (!isWatchFlowActive()) return false;
  if (typeof BadmintonCloud === 'undefined' || !BadmintonCloud.isConfigured()) return false;
  try {
    const ok = await BadmintonCloud.syncLeagueForSpectator();
    BadmintonCloud.subscribeSpectatorLeague?.();
    return ok;
  } catch (err) {
    console.warn('spectator league sync failed', err);
    return false;
  }
}

async function ensureRefereeLeagueSync() {
  const targetId = getRefereeTargetMatchId() || getRefereeSession()?.matchId;
  if (!targetId) return false;
  if (typeof BadmintonCloud === 'undefined' || !BadmintonCloud.isConfigured()) return false;
  try {
    const ok = await BadmintonCloud.syncLeagueForSpectator();
    BadmintonCloud.subscribeSpectatorLeague?.();
    return ok;
  } catch (err) {
    console.warn('referee league sync failed', err);
    return false;
  }
}

function handleWatchLeagueSync() {
  if (!isWatchFlowActive()) return;
  const targetId = getWatchTargetMatchId();
  if (!targetId) return;
  const m = matches.find(x => x.id === targetId);
  if (!m) return;
  if (getWatchSession()) {
    if (openMatchId === targetId) softUpdateMatchDetail(m, pendingRemoteMatchUi || {});
  }
}

const REFEREE_LINK_TOKEN_KEY = 'badminton-referee-link-token';

function newRefereeToken() {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 16);
}

/** v360: link sędziowski z tajnym kodem — sam numer meczu dało się zgadnąć. */
function ensureRefereeToken(m) {
  if (m.refereeToken) return m.refereeToken;
  m.refereeToken = newRefereeToken();
  touchMatchUpdated(m);
  saveState({ immediatePush: true });
  return m.refereeToken;
}

function getRefereeMatchUrl(m) {
  return `${getAppShareUrl()}?referee=${m.id}&rt=${ensureRefereeToken(m)}`;
}

function getRefereeLinkToken(matchId) {
  try {
    const raw = JSON.parse(sessionStorage.getItem(REFEREE_LINK_TOKEN_KEY) || 'null');
    return raw && Number(raw.matchId) === Number(matchId) ? raw.token : null;
  } catch (_) {
    return null;
  }
}

function getRefereeGuestPushPayload() {
  const matchId = getRefereeSession()?.matchId;
  if (!matchId) return null;
  const m = matches.find(x => x.id === matchId);
  const token = getRefereeLinkToken(matchId);
  if (!m || !token || m.refereePlayerId) return null;
  const notifications = planNotifications
    .filter(n => Number(n.matchId) === Number(matchId))
    .slice(-40);
  return { match: m, token, notifications };
}

function buildRefereeInvitePayload(m) {
  const metaA = getTeamMeta(m, 'A');
  const metaB = getTeamMeta(m, 'B');
  const nameA = formatTeam(m.teamA, metaA, m);
  const nameB = formatTeam(m.teamB, metaB, m);
  const who = getCurrentPlayer()?.displayName;
  return {
    kind: 'referee',
    matchId: m.id,
    title: `Sędziuj: ${nameA} vs ${nameB}`,
    text: `${who ? `${who} prosi Cię o sędziowanie` : 'Prośba o sędziowanie'} 🏸 ${nameA} vs ${nameB}. Otwórz link i licz punkty na żywo:`,
    url: getRefereeMatchUrl(m),
    bannerTag: 'Sędziowanie na żywo',
    bannerHeadline: `${nameA} vs ${nameB}`,
    bannerSub: 'Kliknij link i sędziuj mecz',
  };
}

function parseRefereeFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const matchId = parseInt(params.get('referee') || '', 10);
  if (!matchId || isNaN(matchId)) return;
  try {
    sessionStorage.setItem(REFEREE_LINK_TOKEN_KEY, JSON.stringify({ matchId, token: params.get('rt') || '' }));
    sessionStorage.setItem(PENDING_REFEREE_KEY, String(matchId));
    sessionStorage.setItem(REFEREE_NAME_PENDING_KEY, String(matchId));
  } catch (_) {}
  window.history.replaceState({}, document.title, window.location.pathname);
}

function clearRefereeNamePending() {
  refereeNamePromptOpen = false;
  pendingRefereeMatchId = null;
  try {
    sessionStorage.removeItem(PENDING_REFEREE_KEY);
    sessionStorage.removeItem(REFEREE_NAME_PENDING_KEY);
  } catch (_) {}
}

function hasRefereeNamePending() {
  if (refereeNamePromptOpen || pendingRefereeMatchId) return true;
  try {
    return !!sessionStorage.getItem(REFEREE_NAME_PENDING_KEY);
  } catch (_) {
    return false;
  }
}

function primeRefereeEntry(matchId, extras = {}) {
  const prev = getRefereeSession();
  setRefereeSession({
    matchId,
    joinedAt: Date.now(),
    claimedGuest: prev?.matchId === matchId ? prev.claimedGuest : undefined,
    ...extras,
  });
  currentTab = 'matches';
  openMatchId = matchId;
  matchView = 'detail';
  profileOpen = false;
  rolePickerOpen = false;
  if (!userSession.loggedIn && !getSessionRole()) setSessionRole('spectator');
  markRefereeSyncPending();
}

function resolvePendingRefereeOnBoot() {
  let raw;
  try {
    raw = sessionStorage.getItem(REFEREE_NAME_PENDING_KEY) || sessionStorage.getItem(PENDING_REFEREE_KEY);
  } catch (_) {}
  if (!raw) return;
  const matchId = parseInt(raw, 10);
  if (isNaN(matchId)) {
    clearRefereeNamePending();
    return;
  }
  if (userSession.loggedIn && userSession.playerId) {
    clearRefereeNamePending();
    primeRefereeEntry(matchId);
    return;
  }
  const session = getRefereeSession();
  if (session?.matchId === matchId && session?.displayName?.trim()) {
    clearRefereeNamePending();
    primeRefereeEntry(matchId);
    return;
  }
  pendingRefereeMatchId = matchId;
  refereeNamePromptOpen = true;
  rolePickerOpen = false;
  currentTab = 'matches';
  profileOpen = false;
  openMatchId = null;
}

function tryClaimRefereeRole(m) {
  if (!m || !isRefereeLinkSessionForMatch(m.id)) return { ok: false, reason: 'nosession' };
  if (m.status === 'finished' || !isMatchActive(m) || isMatchEditMode(m)) {
    return { ok: false, reason: 'finished' };
  }
  if (m.refereeToken && getRefereeLinkToken(m.id) !== m.refereeToken) {
    return { ok: false, reason: 'badtoken' };
  }

  if (userSession.loggedIn && userSession.playerId) {
    if (m.refereePlayerId && m.refereePlayerId !== userSession.playerId) {
      return { ok: false, reason: 'taken' };
    }
    if (m.refereeGuest && !isRefereeLinkSessionForMatch(m.id)) {
      return { ok: false, reason: 'taken' };
    }
    if (isMatchParticipant(m)) return { ok: false, reason: 'participant' };
    const changed = m.refereeGuest || !m.refereePlayerId;
    if (!m.refereeGuest && !m.refereePlayerId) breakLivePointLog(m);
    m.refereePlayerId = userSession.playerId;
    m.refereeGuest = false;
    m.refereeGuestName = null;
    m.refereeRequestPlayerId = null;
    m.refereeRequestAt = null;
    if (changed) {
      touchMatchUpdated(m);
      saveState({ immediatePush: true });
    }
    return { ok: true, upgraded: changed };
  }

  if (m.refereePlayerId) return { ok: false, reason: 'taken' };
  if (m.refereeGuest) {
    const session = getRefereeSession();
    if (session?.matchId === m.id) {
      if (!session.claimedGuest) {
        setRefereeSession({ ...session, claimedGuest: true, joinedAt: session.joinedAt || Date.now() });
      }
      return { ok: true };
    }
    return { ok: false, reason: 'taken' };
  }
  breakLivePointLog(m);
  m.refereeGuest = true;
  m.refereeRequestPlayerId = null;
  m.refereeRequestAt = null;
  const session = getRefereeSession();
  const guestName = session?.displayName?.trim();
  if (guestName) m.refereeGuestName = guestName;
  touchMatchUpdated(m);
  saveState({ immediatePush: true });
  setRefereeSession({
    matchId: m.id,
    joinedAt: Date.now(),
    claimedGuest: true,
    displayName: session?.displayName,
  });
  return { ok: true, guest: true };
}

function upgradeRefereeAccountOnLogin() {
  const session = getRefereeSession();
  if (!session?.matchId || !userSession.playerId) return;
  const m = matches.find(x => x.id === session.matchId);
  if (!m || !isMatchActive(m) || isMatchEditMode(m)) return;
  if (m.refereePlayerId && m.refereePlayerId !== userSession.playerId) return;
  const changed = m.refereeGuest || !m.refereePlayerId;
  if (!changed) return;
  m.refereePlayerId = userSession.playerId;
  m.refereeGuest = false;
  m.refereeGuestName = null;
  m.refereeRequestPlayerId = null;
  touchMatchUpdated(m);
  saveState({ immediatePush: true });
  setRefereeSession({
    matchId: session.matchId,
    joinedAt: session.joinedAt || Date.now(),
    claimedGuest: session.claimedGuest,
  });
  const name = getPlayer(userSession.playerId)?.displayName || 'Ty';
  showToast(`Zalogowano — sędziujesz jako ${name}`, 'ok');
}

function dismissInvalidRefereeEntry(reason, matchId) {
  if (reason === 'finished') {
    showToast('Ten mecz jest już zakończony — link sędziowski wygasł', 'warn');
  } else if (reason === 'taken') {
    showToast('Ten mecz ma już innego sędziego', 'warn');
  } else if (reason === 'badtoken') {
    showToast('Ten link sędziowski jest nieaktualny — poproś o nowy', 'warn');
  } else if (reason === 'participant') {
    showToast('Grasz w tym meczu — nie możesz go sędziować', 'warn');
  }
  const mid = matchId ?? openMatchId;
  clearRefereeSession();
  clearRefereeSyncPending();
  if (openMatchId === mid) {
    openMatchId = null;
    setPlayOpen = false;
    servePickerMatchId = null;
    matchInfoOpen = false;
  }
  render();
}

function syncRefereeClaimFromState() {
  if (typeof BadmintonCloud !== 'undefined' && BadmintonCloud.isConfigured()) return;
  applyRefereeClaimFromState();
}

function applyRefereeClaimFromState() {
  const session = getRefereeSession();
  if (!session?.matchId) return;
  const m = matches.find(x => x.id === session.matchId);
  if (!m) return;
  const claim = tryClaimRefereeRole(m);
  if (!claim.ok && claim.reason !== 'nosession') {
    dismissInvalidRefereeEntry(claim.reason, session.matchId);
  }
}

function markRefereeSyncPending() {
  const targetId = getRefereeSession()?.matchId || getRefereeTargetMatchId();
  if (!targetId || matches.some(x => x.id === targetId)) {
    refereeSyncPending = false;
    return;
  }
  refereeSyncPending = !!getRefereeSession()?.matchId
    && typeof BadmintonCloud !== 'undefined' && BadmintonCloud.isConfigured();
}

function clearRefereeSyncPending() {
  refereeSyncPending = false;
}

async function shareRefereeInvite(m) {
  await shareTextInvite(buildRefereeInvitePayload(m), { copiedToast: 'Skopiowano link sędziowski' });
}

function ensureRefereeLiveUi(m) {
  if (!isMatchRefereeMode(m) || openMatchId !== m.id) return false;
  let changed = false;
  if (isServeDuelActive(m)) {
    if (servePickerMatchId !== m.id) {
      servePickerMatchId = m.id;
      try { sessionStorage.setItem(SERVE_PICKER_KEY, String(m.id)); } catch (_) {}
      changed = true;
    }
    return changed;
  }
  if (m.liveSet && isMatchActive(m) && !reopenMatchEdit && !isMatchEditMode(m)) {
    if (!setPlayOpen) {
      setPlayOpen = true;
      changed = true;
    }
  }
  return changed;
}

function handleRefereeLeagueSync() {
  const targetId = getRefereeSession()?.matchId || getRefereeTargetMatchId();
  if (!targetId) {
    clearRefereeSyncPending();
    return;
  }
  const m = matches.find(x => x.id === targetId);
  if (!m) return;

  if (isRefereeLinkSessionForMatch(targetId)) {
    const claim = tryClaimRefereeRole(m);
    if (!claim.ok) {
      dismissInvalidRefereeEntry(claim.reason, targetId);
      return;
    }
  } else if (!isMatchRefereeMode(m) && !isAssignedReferee(m)) {
    clearRefereeSyncPending();
    return;
  }

  currentTab = 'matches';
  const wasOnTarget = openMatchId === targetId && document.querySelector('.match-page');
  openMatchId = targetId;
  matchView = 'detail';
  profileOpen = false;
  ensureRefereeLiveUi(m);
  clearRefereeSyncPending();
  if (!wasOnTarget) {
    render();
    return;
  }
}

/** v390: zmiana sędziego w trakcie seta — wynik zostaje, ale zapis punkt po punkcie tego seta przestaje się liczyć. */
function breakLivePointLog(m) {
  if (!m?.liveSet) return;
  if ((m.liveSet.scoreA || 0) + (m.liveSet.scoreB || 0) === 0) return;
  const row = m.sets?.find(s => s.n === m.liveSet.n);
  if (row) row.pbpBad = true;
}

const REFEREE_REQUEST_TTL_MS = 5 * 60 * 1000;

function hasFreshRefereeRequest(m) {
  return !!(m?.refereeRequestPlayerId && (Date.now() - (m.refereeRequestAt || 0)) < REFEREE_REQUEST_TTL_MS);
}

/** v390: decyduje każdy grający w meczu i admin — kto pierwszy, ten decyduje (okno znika u pozostałych). */
function canDecideRefereeRequest(m) {
  if (!m || !hasAuthAccount() || isMatchRefereeMode(m)) return false;
  if (m.refereeRequestPlayerId === userSession.playerId) return false;
  return isMatchParticipant(m) || isAppAdmin();
}

async function decideRefereeRequest(matchId, requesterId, ok) {
  closeRefereeAskPopup();
  refereeAskBusy = true;
  try {
    if (typeof BadmintonCloud !== 'undefined' && BadmintonCloud.isConfigured() && BadmintonCloud.getUser()) {
      await Promise.race([
        BadmintonCloud.refreshLeagueFromCloud?.().catch(() => {}),
        new Promise(r => setTimeout(r, 3000)),
      ]);
    }
  } finally {
    refereeAskBusy = false;
  }
  const m = matches.find(x => x.id === matchId);
  if (!m || Number(m.refereeRequestPlayerId) !== Number(requesterId) || !hasFreshRefereeRequest(m)) {
    showToast('Ktoś już odpowiedział na tę prośbę', 'info');
    render();
    return;
  }
  if (ok && (hasActiveReferee(m) || !isMatchLiveActive(m) || isMatchEditMode(m))) {
    m.refereeRequestPlayerId = null;
    m.refereeRequestAt = null;
    touchMatchUpdated(m);
    saveState({ immediatePush: true });
    showToast('Mecz ma już sędziego albo się skończył', 'warn');
    render();
    return;
  }
  if (ok) {
    breakLivePointLog(m);
    m.refereePlayerId = requesterId;
    m.refereeGuest = false;
    m.refereeGuestName = null;
  }
  m.refereeRequestPlayerId = null;
  m.refereeRequestAt = null;
  m.refereeRequestDecision = { playerId: requesterId, ok: !!ok, byPlayerId: userSession.playerId, at: Date.now() };
  touchMatchUpdated(m);
  saveState({ immediatePush: true });
  const name = getPlayer(requesterId)?.displayName || 'Zawodnik';
  showToast(ok ? `${name} sędziuje ten mecz` : 'Prośba odrzucona', ok ? 'success' : 'info');
  render();
}

/** v390: „Sędziuj mecz” wysyła prośbę — zgoda w wyskakującym oknie u grających i admina. */
function requestRefereeRole(m) {
  if (!m || !userSession.loggedIn || !hasAuthAccount()) return;
  if (isMatchParticipant(m) || isMatchRefereeMode(m)) return;
  if (!isMatchLiveActive(m) || isMatchEditMode(m)) return;
  if (hasActiveReferee(m)) {
    showToast('Ten mecz ma już sędziego', 'warn');
    return;
  }
  if (hasFreshRefereeRequest(m) && m.refereeRequestPlayerId !== userSession.playerId) {
    showToast('Ktoś inny już prosi o sędziowanie tego meczu', 'warn');
    return;
  }
  m.refereeRequestPlayerId = userSession.playerId;
  m.refereeRequestAt = Date.now();
  touchMatchUpdated(m);
  saveState({ immediatePush: true });
  showToast('Prośba wysłana — czekasz na zgodę grających', 'info');
  render();
}

function cancelRefereeRequest(m) {
  if (!m || m.refereeRequestPlayerId !== userSession.playerId) return;
  m.refereeRequestPlayerId = null;
  m.refereeRequestAt = null;
  touchMatchUpdated(m);
  saveState({ immediatePush: true });
  render();
}

function renderRefereeRequestBanner(m) {
  if (hasActiveReferee(m) || !hasFreshRefereeRequest(m)) return '';
  if (m.refereeRequestPlayerId === userSession.playerId) {
    return `
      <div class="referee-request-banner referee-request-banner--pending">
        <p class="referee-request-banner__text">Czekasz na zgodę grających w tym meczu…</p>
        <button class="btn btn--outline btn--sm" data-action="cancel-referee-request" type="button">Anuluj prośbę</button>
      </div>`;
  }
  return '';
}

let refereeAskBusy = false;
let refereeAskKey = '';

function findRefereeAskMatch() {
  if (refereeAskBusy || !userSession.loggedIn) return null;
  return matches.find(m => isMatchActive(m) && !isMatchEditMode(m) && !hasActiveReferee(m)
    && hasFreshRefereeRequest(m) && canDecideRefereeRequest(m)) || null;
}

function closeRefereeAskPopup() {
  refereeAskKey = '';
  document.getElementById('referee-ask')?.remove();
}

/** v390: okno prośby o sędziowanie — pokazuje się na każdym ekranie, znika, gdy ktoś inny zdecydował. */
function syncRefereeAskPopup() {
  const m = findRefereeAskMatch();
  if (!m) {
    if (refereeAskKey) closeRefereeAskPopup();
    return;
  }
  const key = `${m.id}:${m.refereeRequestPlayerId}:${m.refereeRequestAt || 0}`;
  if (key === refereeAskKey && document.getElementById('referee-ask')) return;
  document.getElementById('referee-ask')?.remove();
  refereeAskKey = key;
  const name = getPlayer(m.refereeRequestPlayerId)?.displayName || 'Zawodnik';
  const nameA = formatTeam(m.teamA, getTeamMeta(m, 'A'), m);
  const nameB = formatTeam(m.teamB, getTeamMeta(m, 'B'), m);
  const el = document.createElement('div');
  el.id = 'referee-ask';
  el.className = 'app-confirm referee-ask';
  el.innerHTML = `
    <div class="app-confirm__backdrop" aria-hidden="true"></div>
    <div class="app-confirm__panel referee-ask__panel" role="alertdialog" aria-modal="true" aria-labelledby="referee-ask-title">
      <span class="referee-ask__icon">${WHISTLE_ICON}</span>
      <h3 class="app-confirm__title" id="referee-ask-title">${escAttr(name)} chce sędziować</h3>
      <p class="app-confirm__message">${escAttr(nameA)} vs ${escAttr(nameB)}</p>
      <p class="referee-ask__hint">Decyduje pierwsza odpowiedź — u pozostałych okno zniknie.</p>
      <div class="app-confirm__actions">
        <button class="btn btn--outline btn--full" data-action="referee-ask-no" data-match="${m.id}" data-req="${m.refereeRequestPlayerId}" type="button">Odrzuć</button>
        <button class="btn btn--primary btn--full" data-action="referee-ask-yes" data-match="${m.id}" data-req="${m.refereeRequestPlayerId}" type="button">Zgoda</button>
      </div>
    </div>`;
  (document.getElementById('app') || document.body).appendChild(el);
}

function refereeDecisionSeen(at) {
  try {
    const seen = JSON.parse(localStorage.getItem('badminton-ref-decisions') || '[]');
    if (seen.includes(at)) return true;
    seen.push(at);
    localStorage.setItem('badminton-ref-decisions', JSON.stringify(seen.slice(-20)));
  } catch (_) {}
  return false;
}

/** v390: proszący dowiaduje się o decyzji od razu (bez centrum powiadomień). */
function checkRefereeRequestOutcome() {
  if (!userSession.loggedIn || userSession.playerId == null) return;
  for (const m of matches) {
    const d = m.refereeRequestDecision;
    if (!d || Number(d.playerId) !== Number(userSession.playerId)) continue;
    if (Date.now() - (d.at || 0) > 10 * 60 * 1000) continue;
    if (refereeDecisionSeen(d.at)) continue;
    if (d.ok && isAssignedReferee(m) && isMatchActive(m)) {
      showToast('Zgoda — sędziujesz ten mecz', 'success');
      primeRefereeEntry(m.id);
      ensureRefereeLiveUi(m);
      render();
    } else if (!d.ok) {
      showToast('Prośba o sędziowanie została odrzucona', 'warn');
    }
  }
}

/** v390: sędzia sam rezygnuje — wynik zostaje, mecz ogląda dalej jako kibic. */
async function resignRefereeRole(m) {
  if (!m || !isMatchRefereeMode(m) || !isMatchActive(m)) return;
  const guest = !m.refereePlayerId && m.refereeGuest;
  breakLivePointLog(m);
  m.refereePlayerId = null;
  m.refereeGuest = false;
  m.refereeGuestName = null;
  m.refereeRequestPlayerId = null;
  m.refereeRequestAt = null;
  touchMatchUpdated(m);
  saveState({ immediatePush: true });
  if (guest && typeof BadmintonCloud !== 'undefined' && BadmintonCloud.isConfigured()) {
    await BadmintonCloud.flushLeaguePush?.().catch(() => {});
  }
  clearRefereeSession();
  clearRefereeSyncPending();
  setPlayOpen = false;
  servePickerMatchId = null;
  showToast('Zrezygnowano z sędziowania', 'info');
  render();
}

function getWatchMatchUrl(matchId) {
  return `${getAppShareUrl()}?watch=${matchId}`;
}

function buildWatchInvitePayload(m) {
  const metaA = getTeamMeta(m, 'A');
  const metaB = getTeamMeta(m, 'B');
  const nameA = formatTeam(m.teamA, metaA, m);
  const nameB = formatTeam(m.teamB, metaB, m);
  return {
    kind: 'watch',
    matchId: m.id,
    title: `Kibicuj: ${nameA} vs ${nameB}`,
    text: `${getCurrentPlayer()?.displayName ? `${getCurrentPlayer().displayName} zaprasza Cię do kibicowania` : 'Kibicuj na żywo'} 🏸 ${nameA} vs ${nameB} — wynik punkt po punkcie:`,
    url: getWatchMatchUrl(m.id),
    bannerTag: 'Kibicowanie na żywo',
    bannerHeadline: `${nameA} vs ${nameB}`,
    bannerSub: 'Kliknij link i kibicuj',
  };
}

function parseWatchFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const matchId = parseInt(params.get('watch') || '', 10);
  if (!matchId || isNaN(matchId)) return;
  try {
    sessionStorage.setItem(PENDING_WATCH_KEY, String(matchId));
  } catch (_) {}
  window.history.replaceState({}, document.title, window.location.pathname);
}

function resolvePendingWatchOnBoot() {
  const raw = sessionStorage.getItem(PENDING_WATCH_KEY);
  if (raw) {
    sessionStorage.removeItem(PENDING_WATCH_KEY);
    const matchId = parseInt(raw, 10);
    if (!isNaN(matchId)) {
      primeWatchEntry(matchId);
      return;
    }
  }
  const session = getWatchSession();
  if (!session?.matchId || userSession.loggedIn) return;
  setSessionRole('spectator');
  currentTab = 'matches';
  openMatchId = session.matchId;
}

async function confirmRefereeEntry(name) {
  const matchId = pendingRefereeMatchId || getRefereeTargetMatchId();
  if (!matchId) return;
  const trimmed = String(name || '').trim().slice(0, 40);
  if (!trimmed) {
    showToast('Podaj imię lub nick sędziego', 'warn');
    return;
  }
  let m = matches.find(x => x.id === matchId);
  if (!m) {
    await ensureRefereeLeagueSync();
    m = matches.find(x => x.id === matchId);
  }
  if (!m) {
    showToast('Nie udało się wczytać meczu — sprawdź połączenie', 'warn');
    return;
  }
  if (m.status !== 'active') {
    clearRefereeNamePending();
    showToast('Ten mecz już się zakończył', 'warn');
    render();
    return;
  }
  rolePickerOpen = false;
  primeRefereeEntry(matchId, { displayName: trimmed });
  const claim = tryClaimRefereeRole(m);
  if (!claim.ok) {
    dismissInvalidRefereeEntry(claim.reason, matchId);
    return;
  }
  m.refereeGuestName = trimmed;
  touchMatchUpdated(m);
  clearRefereeNamePending();
  clearRefereeSyncPending();
  saveState({ immediatePush: true });
  currentTab = 'matches';
  openMatchId = matchId;
  matchView = 'detail';
  matchInfoOpen = false;
  editSetN = null;
  setDetailN = null;
  setPlayOpen = false;
  ensureRefereeLiveUi(m);
  if (isMatchLiveActive(m) && !reopenMatchEdit) ensureLiveMatchTickers();
  if (m.liveSet?.status === 'running') ensureSetTimerRunning(m);
  render();
}

async function confirmWatchEntry(name) {
  const matchId = pendingWatchMatchId || getWatchTargetMatchId();
  if (!matchId) return;
  let m = matches.find(x => x.id === matchId);
  if (!m) {
    await ensureWatchLeagueSync();
    m = matches.find(x => x.id === matchId);
  }
  if (!m) {
    showToast('Nie udało się wczytać meczu — sprawdź połączenie', 'warn');
    return;
  }
  if (m.status !== 'active') {
    watchNamePromptOpen = false;
    pendingWatchMatchId = null;
    showToast('Ten mecz już się zakończył', 'warn');
    render();
    return;
  }
  watchNamePromptOpen = false;
  pendingWatchMatchId = null;
  rolePickerOpen = false;
  const trimmed = String(name || '').trim().slice(0, 40);
  setSessionRole('spectator');
  setWatchSession({ matchId, name: trimmed || null, joinedAt: Date.now() });
  currentTab = 'matches';
  statsSubView = null;
  profileOpen = false;
  openMatch(matchId);
}

function needsWelcomeScreen() {
  if (userSession.loggedIn) return false;
  if (hasRefereeNamePending()) return false;
  if (isWatchFlowActive() || isRefereeFlowActive()) return false;
  if (isGuestClaimFlowActive()) return false;
  return !getSessionRole();
}

function shouldShowPlayerAuthChrome() {
  if (authBootstrapPending) return false;
  if (passwordRecoveryOpen) return true;
  if (userSession.loggedIn) return false;
  if (hasRefereeNamePending()) return false;
  if (isWatchFlowActive() || isRefereeFlowActive() || rolePickerOpen) return false;
  return getSessionRole() === 'player';
}

function ensureSessionRoleForLoggedInUser() {
  if (userSession.loggedIn) setSessionRole('player');
}

function reconcilePinKey(authUserId = null) {
  // PIN nigdy nie jest kasowany „po cichu” przy starcie/synchronizacji — tylko gdy
  // należy ewidentnie do innego konta. Hash liczony jest z pinKey, więc klucz zostaje.
  if (!userSession.pinHash) {
    userSession.pinKey = null;
    return;
  }
  if (!userSession.pinKey) {
    userSession.pinHash = null;
    return;
  }

  const cloudId = authUserId
    || (typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser()?.id : null)
    || null;

  if (!userSession.pinKey.startsWith('local:')) {
    if (cloudId && userSession.pinKey !== cloudId) {
      userSession.pinHash = null;
      userSession.pinKey = null;
    }
    return;
  }

  if (cloudId) return;
  const localKey = userSession.playerId != null ? `local:${userSession.playerId}` : null;
  if (localKey && userSession.pinKey !== localKey && !userSession.loggedIn) {
    userSession.pinHash = null;
    userSession.pinKey = null;
  }
}

function enforceSpectatorTabAccess() {
  reconcileRefereeSession();
  if (isRefereeUiLocked()) {
    if (currentTab !== 'matches') currentTab = 'matches';
    const rid = getRefereeTargetMatchId();
    if (rid && !openMatchId) openMatchId = rid;
    openTeamId = null;
    profileOpen = false;
    newMatchOpen = false;
    openPlayerId = null;
  }
}

function parseClaimFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const playerId = parseInt(params.get('claim') || '', 10);
  const token = params.get('t') || '';
  if (playerId && token) {
    inviteStoreSet(PENDING_CLAIM_KEY, JSON.stringify({ playerId, token, name: (params.get('n') || '').slice(0, 40) }));
    inviteAuthMode = 'guest';
    profileAuthMode = 'register';
    setSessionRole('player');
    window.history.replaceState({}, document.title, window.location.pathname);
  }
}

function isGuestClaimFlowActive() {
  return inviteAuthMode === 'guest' && !!getPendingGuestClaim();
}

function ensureGuestClaimAuthRoute() {
  const claim = getPendingGuestClaim();
  if (!claim) return;
  if (userSession.loggedIn && userSession.playerId) {
    const guest = getPlayer(claim.playerId);
    if (guest && !guest.isGuest && userSession.playerId === claim.playerId) {
      inviteStoreRemove(PENDING_CLAIM_KEY);
      if (inviteAuthMode === 'guest') inviteAuthMode = null;
      return;
    }
    const user = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser?.() : null;
    if (user?.id && tryApplyGuestClaim(user)) {
      saveState({ immediatePush: true, forceLeaguePush: true });
      return;
    }
  }
  inviteAuthMode = 'guest';
  profileAuthMode = 'register';
  if (getSessionRole() !== 'player') setSessionRole('player');
}

function parseJoinFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const token = params.get('join') || '';
  if (token) {
    inviteStoreSet(PENDING_JOIN_KEY, JSON.stringify({ token, by: (params.get('od') || '').slice(0, 40) }));
    inviteAuthMode = 'signup';
    profileAuthMode = 'register';
    window.history.replaceState({}, document.title, window.location.pathname);
  }
}

function parsePlanFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const token = params.get('plan') || '';
  if (!token) return;
  const session = findPlannedSessionByToken(token);
  if (session && userSession.loggedIn && hasAuthAccount()) {
    currentTab = 'matches';
    matchesRosterTab = 'planning';
    openMatchId = null;
    openPlannedSessionId = session.id;
    joinPlanFromLink(session);
    saveState({ immediatePush: true });
    inviteAuthMode = null;
    window.history.replaceState({}, document.title, window.location.pathname);
    return;
  }
  inviteStoreSet(PENDING_PLAN_KEY, JSON.stringify({ token }));
  inviteAuthMode = 'plan';
  profileAuthMode = 'register';
  window.history.replaceState({}, document.title, window.location.pathname);
}

function parseMatchFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const matchId = parseInt(params.get('match') || '', 10);
  if (!matchId || Number.isNaN(matchId)) return;
  if (userSession.loggedIn) {
    currentTab = 'matches';
    matchesRosterTab = 'matches';
    openMatchId = matchId;
    openPlannedSessionId = null;
    saveState({ skipCloudPush: true });
    window.history.replaceState({}, document.title, window.location.pathname);
    return;
  }
  try {
    sessionStorage.setItem(PENDING_MATCH_KEY, String(matchId));
  } catch (_) {}
  window.history.replaceState({}, document.title, window.location.pathname);
}

function resolvePendingMatchOnBoot() {
  const raw = sessionStorage.getItem(PENDING_MATCH_KEY);
  if (!raw || !userSession.loggedIn) return;
  sessionStorage.removeItem(PENDING_MATCH_KEY);
  const matchId = parseInt(raw, 10);
  if (Number.isNaN(matchId)) return;
  currentTab = 'matches';
  matchesRosterTab = 'matches';
  openMatchId = matchId;
  openPlannedSessionId = null;
}

function getPendingPlanInvite() {
  try {
    const raw = inviteStoreGet(PENDING_PLAN_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function getPlanInviteUrl(token) {
  if (!token) return '';
  return `${getAppShareUrl()}?plan=${encodeURIComponent(token)}`;
}

function buildPlanInvitePayload(session) {
  const organizer = session?.createdByPlayerId ? getPlayer(session.createdByPlayerId) : null;
  const organizerName = organizer?.displayName || 'Organizator';
  const when = formatPlanWhen(session);
  const venue = getPlanVenueName(session.placeId);
  const fmt = session.defaultFormat === 'doubles' ? 'debel' : 'singiel';
  const court = session.court ? ` · kort ${session.court}` : '';
  return {
    kind: 'plan',
    planToken: session.token,
    title: `Zaproszenie do gry — ${APP_NAME}`,
    text: `${organizerName} zaprasza do gry (${when}, ${venue}, ${fmt}). Otwórz link i dołącz.`,
    url: getPlanInviteUrl(session.token),
    bannerTag: 'Zaproszenie do gry',
    bannerHeadline: when,
    bannerSub: `${venue} · ${fmt}${court}`,
  };
}

function touchPlannedSessionUpdated(s) {
  if (s) s.updatedAt = Date.now();
}

function getPlannedSession(id) {
  const nid = Number(id);
  const session = plannedSessions.find(s => Number(s.id) === nid) || null;
  if (!session || session.status === 'deleted' || session.status === 'cancelled') return null;
  return session;
}

function findPlannedSessionByToken(token) {
  return plannedSessions.find(s => s.token === token) || null;
}

function getPlanVenue(placeId) {
  return PLAN_VENUES.find(v => v.id === placeId) || null;
}

function getPlanVenueName(placeId) {
  return getPlanVenue(placeId)?.name || 'Miejsce';
}

function getPlanVenueMapsUrl(placeId) {
  const venue = getPlanVenue(placeId);
  if (!venue) return null;
  const query = encodeURIComponent(venue.mapsQuery || venue.name);
  return `https://www.google.com/maps/search/?api=1&query=${query}`;
}

async function openPlanVenueMaps(placeId) {
  const url = getPlanVenueMapsUrl(placeId);
  if (!url) return;
  window.open(url, '_blank', 'noopener,noreferrer');
}

function planPlayerIdEq(a, b) {
  if (a == null || b == null) return false;
  return Number(a) === Number(b);
}

function planPlayerIdInList(list, playerId) {
  return (list || []).some(id => planPlayerIdEq(id, playerId));
}

/**
 * v365: plan to jedna lista osób (bez kortów i stron A/B). `roster[id] = { t, s }`:
 * s = 'in' zapisany, 'no' nie może, 'out' wypisany; t = kiedy. `pool` = zapisani w kolejności dołączenia.
 */
function normalizePlannedSession(session) {
  if (!session) return session;
  session.defaultFormat = session.defaultFormat === 'doubles' ? 'doubles' : 'singles';
  const roster = {};
  Object.entries(session.roster || {}).forEach(([id, r]) => {
    if (Number(id) && r?.t && r.s) roster[id] = r;
  });
  // stare plany i starsze wersje aplikacji: osoby z kortów i z puli
  const hadRoster = Object.keys(roster).length > 0;
  const base = (hadRoster ? session.updatedAt : session.createdAt) || Date.parse(session.scheduledAt) || 1;
  const legacy = [...(session.slots || []).flatMap(slot => [...(slot.teamA || []), ...(slot.teamB || [])]), ...(session.pool || [])];
  legacy.map(Number).filter(Boolean).forEach((id, i) => {
    if (!roster[id]) roster[id] = { t: base + i, s: 'in' };
  });
  (session.slots || []).forEach(slot => {
    if (slot.startedMatchId && !session.startedMatchId) session.startedMatchId = slot.startedMatchId;
    const label = String(slot.label || '').trim();
    if (!session.court && label && !/^kort( \d+)?$/i.test(label)) session.court = cleanPlanCourt(label);
  });
  session.roster = roster;
  session.pool = Object.entries(roster)
    .filter(([, r]) => r.s === 'in')
    .sort((a, b) => a[1].t - b[1].t)
    .map(([id]) => Number(id));
  session.slots = [];
  session.courtCount = 1;
  return session;
}

/** Nowsza wersja planu wygrywa, ale zapisy osób łączymy — dwie osoby mogą dołączyć w tej samej chwili. */
function mergePlannedSessions(local, remote) {
  const map = new Map(local.map(s => [s.id, s]));
  remote.forEach(r => {
    const l = map.get(r.id);
    if (!l) { map.set(r.id, r); return; }
    const newer = (r.updatedAt || 0) >= (l.updatedAt || 0) ? r : l;
    const roster = { ...(l.roster || {}) };
    Object.entries(r.roster || {}).forEach(([id, x]) => {
      if (!roster[id] || (x?.t || 0) >= (roster[id].t || 0)) roster[id] = x;
    });
    const merged = { ...newer, roster };
    if (l.status === 'deleted' || r.status === 'deleted') merged.status = 'deleted';
    map.set(r.id, merged);
  });
  return [...map.values()];
}

function setPlanRoster(session, playerId, status) {
  const id = Number(playerId);
  if (!session || !id) return false;
  normalizePlannedSession(session);
  // rosnący czas = kolejność zapisów, także gdy organizator doda kilka osób naraz
  const last = Math.max(0, ...Object.values(session.roster).map(x => x.t));
  session.roster[id] = { t: Math.max(Date.now(), last + 1), s: status };
  normalizePlannedSession(session);
  touchPlannedSessionUpdated(session);
  return true;
}

function planNeededCount(session) {
  return session?.defaultFormat === 'doubles' ? 4 : 2;
}

function isPlanOpen(session) {
  return session?.status === 'open' || session?.status === 'started';
}

function autoArchivePastPlannedSessions() {
  const now = Date.now();
  let changed = false;
  plannedSessions.forEach(s => {
    normalizePlannedSession(s);
    if (s.status !== 'open' && s.status !== 'started') return;
    const t = Date.parse(s.scheduledAt);
    if (t && t + PLAN_ARCHIVE_GRACE_MS < now) {
      s.status = 'archived';
      touchPlannedSessionUpdated(s);
      changed = true;
    }
  });
  return changed;
}

function nextPlannedSessionId() {
  return plannedSessions.reduce((max, s) => Math.max(max, s.id || 0), 0) + 1;
}

function formatPlanWhen(session) {
  if (!session?.scheduledAt) return 'Termin do ustalenia';
  const d = new Date(session.scheduledAt);
  if (Number.isNaN(d.getTime())) return 'Termin do ustalenia';
  return d.toLocaleString('pl-PL', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function isPlannedSessionOrganizer(session) {
  return !!(session && userSession.playerId != null && Number(session.createdByPlayerId) === Number(userSession.playerId));
}

function canManagePlannedSession(session) {
  return isPlannedSessionOrganizer(session) || isAppAdmin();
}

function isPlayerInPlannedSession(session, playerId) {
  return !!session && playerId != null && planPlayerIdInList(session.pool, playerId);
}

/** Dołączyć można zawsze — ponad skład jako rezerwa (na hali i tak wszyscy się zmieniają). */
function tryJoinPlannedSession(session, playerId) {
  if (!session || playerId == null || !hasAuthAccount() || !isPlanOpen(session)) return false;
  if (isPlayerInPlannedSession(session, playerId)) return true;
  setPlanRoster(session, playerId, 'in');
  notifyOrganizerPlanJoin(session, playerId);
  return true;
}

function joinPlanFromLink(session) {
  if (isPlayerInPlannedSession(session, userSession.playerId)) return;
  if (!tryJoinPlannedSession(session, userSession.playerId)) {
    showToast('Ta gra już się odbyła', 'warn');
    return;
  }
  saveState({ immediatePush: true });
  showToast('Dołączono do gry', 'success');
}

/** v365: „Rozpocznij mecz” z planu → zwykły formularz nowego meczu z gotową listą osób. */
async function startMatchFromPlan(session) {
  if (!session || !canStartPlanMatch(session)) return;
  if (!canCreateMatch()) {
    showToast('Mecz może rozpocząć tylko zalogowany zawodnik z kontem', 'warn');
    return;
  }
  const need = planNeededCount(session);
  const have = session.pool.length;
  if (have < need) {
    const ok = await showAppConfirm({
      title: 'Rozpocząć z niepełnym składem?',
      message: `Zapisanych: ${have} z ${need}. Brakujące osoby, także gości, dodasz w następnym kroku.`,
      confirmLabel: 'Dalej',
    });
    if (!ok) return;
  }
  const draft = newMatchDefault();
  draft.fromPlanId = session.id;
  draft.type = session.defaultFormat;
  draft.presentIds = [...session.pool];
  if (draft.type === 'doubles') {
    applyDoublesTeamDefaults(draft);
    draft.presentOpen = true;
  } else {
    const busy = getLiveBusyPlayerIds();
    const free = session.pool.filter(id => !busy.has(id));
    draft.slots.a1 = free[0] || null;
    draft.slots.b1 = free[1] || null;
  }
  closePlanOverlays();
  openPlannedSessionId = null;
  planEditOpen = false;
  planEditDraft = null;
  currentTab = 'matches';
  matchesRosterTab = 'matches';
  newMatchDraft = draft;
  newMatchOpen = true;
  render();
  window.scrollTo(0, 0);
}

function canStartPlanMatch(session) {
  return isPlanOpen(session) && hasAuthAccount()
    && (canManagePlannedSession(session) || isPlayerInPlannedSession(session, userSession.playerId));
}

/** Zanim zapiszemy mecz: termin i miejsce z planu, a w planie odnośnik do meczu. */
function linkMatchToPlan(match, planId) {
  const session = getPlannedSession(planId);
  if (!session || match.isArchive) return null;
  match.planMeta = { planId: session.id, scheduledAt: session.scheduledAt, placeId: session.placeId };
  if (session.court) match.planMeta.court = session.court;
  session.startedMatchId = match.id;
  session.status = 'started';
  touchPlannedSessionUpdated(session);
  return session;
}

/** Ktoś wpisze „Kort 4” — zapisujemy samo „4”, słowo „kort” dodaje widok. */
function cleanPlanCourt(raw) {
  return String(raw || '').trim().replace(/^kort(\s+(nr|numer))?\s+/i, '').slice(0, MAX_PLAN_COURT_LEN);
}

function savePlanField(sessionId, field, raw) {
  const session = getPlannedSession(sessionId);
  if (!session || !canManagePlannedSession(session) || !['court', 'notes'].includes(field)) return;
  const value = field === 'court' ? cleanPlanCourt(raw) : String(raw || '').trim().slice(0, MAX_PLAN_NOTES_LEN);
  if (value === (session[field] || '')) return;
  session[field] = value;
  touchPlannedSessionUpdated(session);
  saveState({ immediatePush: true });
  if (value) notifyPlanInfo(session, field);
  showToast('Zapisano', 'success');
}

function newPlannedSessionDefault() {
  const tomorrow = new Date(`${todayIso()}T12:00:00`);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return {
    date: dateToLocalIso(tomorrow),
    time: '18:00',
    placeId: PLAN_VENUES[0].id,
    format: 'doubles',
    notes: '',
    dateError: '',
    timeError: '',
  };
}

function syncNewPlannedDraftFromDom() {
  if (!newPlannedDraft) return;
  const dateEl = document.getElementById('new-plan-date');
  const timeEl = document.getElementById('new-plan-time');
  const placeEl = document.getElementById('new-plan-place');
  const notesEl = document.getElementById('new-plan-notes');
  if (dateEl) newPlannedDraft.date = dateEl.value;
  if (timeEl) newPlannedDraft.time = timeEl.value;
  if (placeEl) newPlannedDraft.placeId = placeEl.value;
  if (notesEl) newPlannedDraft.notes = notesEl.value;
}

function createPlannedSessionFromDraft() {
  if (!hasAuthAccount()) {
    showToast('Planowanie wymaga konta — zaloguj się', 'warn');
    return;
  }
  syncNewPlannedDraftFromDom();
  const draft = newPlannedDraft;
  if (!draft?.date) {
    draft.dateError = 'Wybierz datę';
    render();
    return;
  }
  if (!draft.time) {
    draft.timeError = 'Podaj godzinę';
    render();
    return;
  }
  const scheduledAt = new Date(`${draft.date}T${draft.time}:00`);
  if (Number.isNaN(scheduledAt.getTime())) {
    draft.timeError = 'Nieprawidłowa godzina';
    render();
    return;
  }
  if (scheduledAt.getTime() < Date.now() - 60000) {
    draft.dateError = 'Termin musi być w przyszłości';
    render();
    return;
  }
  draft.dateError = '';
  draft.timeError = '';
  const format = draft.format === 'doubles' ? 'doubles' : 'singles';
  const now = Date.now();
  const session = {
    id: nextPlannedSessionId(),
    token: crypto.randomUUID(),
    createdByPlayerId: userSession.playerId,
    scheduledAt: scheduledAt.toISOString(),
    placeId: draft.placeId || PLAN_VENUES[0].id,
    defaultFormat: format,
    court: '',
    notes: String(draft.notes || '').trim().slice(0, MAX_PLAN_NOTES_LEN),
    status: 'open',
    roster: { [userSession.playerId]: { t: now, s: 'in' } },
    createdAt: now,
    updatedAt: now,
  };
  normalizePlannedSession(session);
  plannedSessions.unshift(session);
  newPlannedOpen = false;
  newPlannedDraft = null;
  openPlannedSessionId = session.id;
  saveState();
  // v365: każdy z kontem od razu dostaje zaproszenie
  const sent = sendPlanInAppInvites(session, players.filter(p => !p.isGuest).map(p => p.id));
  render();
  showToast(sent ? `Gra zaplanowana — zaproszenia: ${sent}` : 'Gra zaplanowana', 'success');
}

function archivePlannedSession(session) {
  if (!canManagePlannedSession(session)) return false;
  session.status = 'archived';
  touchPlannedSessionUpdated(session);
  saveState();
  return true;
}

function deletePlannedSession(session) {
  if (!canManagePlannedSession(session)) return false;
  // odwołanie ma sens tylko dla gry, która dopiero miała się odbyć
  if (session.status === 'open' && Date.parse(session.scheduledAt) > Date.now()) notifyPlanCancelled(session, userSession.playerId);
  session.status = 'deleted';
  touchPlannedSessionUpdated(session);
  saveState();
  return true;
}

function getActivePlanningSessions() {
  autoArchivePastPlannedSessions();
  return plannedSessions
    .filter(s => s.status === 'open' || s.status === 'started')
    .sort((a, b) => (Date.parse(a.scheduledAt) || 0) - (Date.parse(b.scheduledAt) || 0));
}

function getArchivedPlanningSessions() {
  autoArchivePastPlannedSessions();
  return plannedSessions
    .filter(s => s.status === 'archived')
    .sort((a, b) => (Date.parse(b.scheduledAt) || 0) - (Date.parse(a.scheduledAt) || 0));
}

function isPlanningSessionVisible(session) {
  return session && session.status !== 'deleted' && session.status !== 'cancelled';
}

function plannedSessionEditDefault(session) {
  const d = new Date(session.scheduledAt);
  const pad = n => String(n).padStart(2, '0');
  return {
    date: Number.isNaN(d.getTime()) ? todayIso() : dateToLocalIso(d),
    time: Number.isNaN(d.getTime()) ? '18:00' : `${pad(d.getHours())}:${pad(d.getMinutes())}`,
    placeId: session.placeId || PLAN_VENUES[0].id,
    format: session.defaultFormat === 'doubles' ? 'doubles' : 'singles',
    dateError: '',
    timeError: '',
  };
}

function syncPlanEditDraftFromDom() {
  if (!planEditDraft) return;
  const dateEl = document.getElementById('plan-edit-date');
  const timeEl = document.getElementById('plan-edit-time');
  const placeEl = document.getElementById('plan-edit-place');
  if (dateEl) planEditDraft.date = dateEl.value;
  if (timeEl) planEditDraft.time = timeEl.value;
  if (placeEl) planEditDraft.placeId = placeEl.value;
}

function savePlannedSessionEdit(sessionId) {
  const session = getPlannedSession(sessionId);
  if (!session || !canManagePlannedSession(session) || !isPlanOpen(session)) return;
  const prevWhen = session.scheduledAt;
  const prevPlace = session.placeId;
  syncPlanEditDraftFromDom();
  const draft = planEditDraft;
  if (!draft?.date) {
    draft.dateError = 'Wybierz datę';
    render();
    return;
  }
  if (!draft.time) {
    draft.timeError = 'Podaj godzinę';
    render();
    return;
  }
  const scheduledAt = new Date(`${draft.date}T${draft.time}:00`);
  if (Number.isNaN(scheduledAt.getTime())) {
    draft.timeError = 'Nieprawidłowa godzina';
    render();
    return;
  }
  draft.dateError = '';
  draft.timeError = '';
  const format = draft.format === 'doubles' ? 'doubles' : 'singles';
  session.scheduledAt = scheduledAt.toISOString();
  session.placeId = draft.placeId || PLAN_VENUES[0].id;
  session.defaultFormat = format;
  touchPlannedSessionUpdated(session);
  planEditOpen = false;
  planEditDraft = null;
  if (prevWhen !== session.scheduledAt || prevPlace !== session.placeId) {
    notifyPlanUpdated(session, userSession.playerId);
  }
  saveState();
  render();
  showToast('Zapisano zmiany planowania', 'success');
}

function updateNewPlannedFormatDOM() {
  const draft = newPlannedDraft;
  if (!draft) return;
  const isDoubles = draft.format === 'doubles';
  document.querySelectorAll('[data-action="set-plan-format"]').forEach(btn => {
    const active = btn.dataset.format === (isDoubles ? 'doubles' : 'singles');
    btn.classList.toggle('new-match__type-btn--active', active);
  });
}

function updatePlanEditFormatDOM() {
  const draft = planEditDraft;
  if (!draft) return;
  const isDoubles = draft.format === 'doubles';
  document.querySelectorAll('[data-action="set-plan-edit-format"]').forEach(btn => {
    const active = btn.dataset.format === (isDoubles ? 'doubles' : 'singles');
    btn.classList.toggle('new-match__type-btn--active', active);
  });
}

function getPlanSessionParticipantIds(session) {
  return (session?.pool || []).map(Number);
}

function getNotifiablePlayerIds(rawIds) {
  return (rawIds || []).filter(pid => {
    const p = getPlayer(pid);
    return p && !p.isGuest;
  });
}

function findOpenNotifDup({ type, playerId, sessionId, matchId, dedupeKey }) {
  return planNotifications.some(n =>
    !isNotifRead(n)
    && planPlayerIdEq(n.playerId, playerId)
    && n.type === type
    && (dedupeKey != null
      ? n.dedupeKey === dedupeKey
      : ((sessionId == null || Number(n.sessionId) === Number(sessionId))
        && (matchId == null || Number(n.matchId) === Number(matchId)))),
  );
}

/** v384: kategorie — gry (plany + zaproszenia), przypomnienia (v385), mecze (wyniki + sędziowanie), postępy, bliscy. */
const NOTIFICATION_PREF_GROUPS = [
  { key: 'games', label: 'Gry i zaproszenia', desc: 'Zaproszenia, zapisy, zmiany terminu i odwołania' },
  { key: 'reminders', label: 'Przypomnienia o grach', desc: 'Dzień i 2 godziny przed zaplanowaną grą' },
  { key: 'matches', label: 'Mecze', desc: 'Wyniki Twoich meczów i sędziowanie' },
  { key: 'progress', label: 'Osiągnięcia i ranking', desc: 'Nowe odznaki i awans w rankingu' },
];

/** „Bliscy” widzi ktoś, kogo inny zawodnik wybrał na odbiorcę, albo kto sam wysyła powiadomienia osobiste. */
function getVisibleNotificationPrefGroups() {
  return NOTIFICATION_PREF_GROUPS;
}

const NOTIFICATION_TYPE_CATEGORIES = {
  join: 'games',
  invite: 'games',
  league_invite: 'games',
  plan_updated: 'games',
  plan_cancelled: 'games',
  plan_started: 'games',
  plan_assigned: 'games',
  plan_leave: 'games',
  plan_decline: 'games',
  plan_info: 'games',
  plan_reminder_24h: 'reminders',
  plan_reminder_2h: 'reminders',
  match_finished_won: 'matches',
  match_finished_lost: 'matches',
  match_finished_draw: 'matches',
  referee_assigned: 'matches',
  win_streak: 'progress',
  achievement: 'progress',
  rank_up: 'progress',
  referee_request: 'referee',
  referee_approved: 'referee',
  referee_rejected: 'referee',
};

function defaultNotificationPrefs() {
  return { games: true, reminders: true, matches: true, progress: true, personal: true, referee: true, push: true };
}

function normalizeNotificationPrefs(raw) {
  const out = defaultNotificationPrefs();
  if (!raw || typeof raw !== 'object') return out;
  // stare klucze (do v383): zaproszenia + plany → gry, osiągnięcia → postępy
  if (typeof raw.games === 'boolean') out.games = raw.games;
  else if (raw.invites === false && raw.plans === false) out.games = false;
  // v385: przypomnienia osobno; dawniej wyłączały się razem z „Zaplanowanymi meczami”
  if (typeof raw.reminders === 'boolean') out.reminders = raw.reminders;
  else if (raw.plans === false || out.games === false) out.reminders = false;
  if (typeof raw.progress === 'boolean') out.progress = raw.progress;
  else if (raw.achievements === false) out.progress = false;
  if (typeof raw.matches === 'boolean') out.matches = raw.matches;
  if (typeof raw.personal === 'boolean') out.personal = raw.personal;
  out.referee = true;
  if (typeof raw.push === 'boolean') out.push = raw.push;
  // starsze wersje aplikacji czytają dawne klucze
  out.invites = out.games;
  out.plans = out.games;
  out.achievements = out.progress;
  return out;
}

function syncNotificationPrefsToPlayer() {
  const p = getCurrentPlayer();
  if (!p) return;
  p.notificationPrefs = { ...normalizeNotificationPrefs(userSession.notificationPrefs) };
  touchPlayerUpdated(p);
}

function getNotificationPrefsForPlayer(playerId) {
  if (planPlayerIdEq(playerId, userSession.playerId)) {
    return normalizeNotificationPrefs(userSession.notificationPrefs);
  }
  const p = getPlayer(playerId);
  return normalizeNotificationPrefs(p?.notificationPrefs);
}

function isNotificationCategoryEnabled(type, prefs) {
  // v393: powiadomień od bliskich nie da się wyłączyć — o tym decyduje osoba, która je wysyła
  if (isPersonalNotifType(type)) return true;
  const cat = NOTIFICATION_TYPE_CATEGORIES[type] || 'games';
  if (cat === 'referee') return true;
  return prefs[cat] !== false;
}

function shouldDeliverNotificationToPlayer(type, playerId) {
  return isNotificationCategoryEnabled(type, getNotificationPrefsForPlayer(playerId));
}

function buildNotifPushData(notif) {
  const data = {
    notifId: notif.id,
    notifType: notif.type,
    tag: `league-notif-${notif.id}`,
  };
  // v375: aplikacja sama wie, dokąd prowadzi powiadomienie (mecz, set, plan, osiągnięcie)
  const open = `${getAppShareUrl()}?notif=${notif.id}`;
  if (notif.token) {
    data.kind = 'plan';
    data.planToken = notif.token;
    data.url = open;
  } else if (notif.matchId) {
    data.kind = 'match';
    data.matchId = notif.matchId;
    data.url = `${open}&match=${notif.matchId}`;
  } else if (notif.joinToken) {
    data.kind = 'join';
    data.url = getSignupInviteUrl(notif.joinToken);
  } else {
    data.kind = 'app';
    data.url = open;
  }
  return data;
}

function queueLeagueNotification({ playerIds, type, sessionId, matchId, token, joinToken, fromPlayerId, joinPlayerId, dedupeKey, meta, silent = false }) {
  const targetIds = getNotifiablePlayerIds(playerIds);
  if (!targetIds.length) return 0;
  const created = [];
  targetIds.forEach(pid => {
    if (!shouldDeliverNotificationToPlayer(type, pid)) return;
    const playerDedupe = dedupeKey != null ? `${dedupeKey}-${pid}` : null;
    if (findOpenNotifDup({ type, playerId: pid, sessionId, matchId, dedupeKey: playerDedupe })) return;
    const notif = {
      id: nextPlanNotificationId(),
      type,
      playerId: pid,
      sessionId: sessionId ?? null,
      matchId: matchId ?? null,
      token: token ?? null,
      joinToken: joinToken ?? null,
      fromPlayerId: fromPlayerId ?? null,
      joinPlayerId: joinPlayerId ?? null,
      dedupeKey: playerDedupe,
      meta: meta || null,
      createdAt: Date.now(),
    };
    // v363: bez konta (sędzia-gość) push wyśle pierwszy zalogowany telefon, który zobaczy powiadomienie
    if (!canSendWebPushHere()) notif.pushPending = true;
    planNotifications.push(notif);
    created.push(notif);
  });
  if (!created.length) return 0;
  saveState({ immediatePush: true });
  created.forEach(notif => {
    const copy = getPlanNotificationCopy(notif);
    if (silent) return;
    if (!notif.pushPending) void dispatchPlanPush([notif.playerId], {
      title: copy.title,
      body: copy.body,
      data: buildNotifPushData(notif),
    });
    if (planPlayerIdEq(notif.playerId, userSession.playerId)
      && shouldDeliverNotificationToPlayer(notif.type, notif.playerId)) {
      void showLocalPlanPush(notif);
      showNotifFloatingBanner(notif);
    }
  });
  return created.length;
}

function notifyPlanUpdated(session, organizerId) {
  const participants = getNotifiablePlayerIds(getPlanSessionParticipantIds(session))
    .filter(pid => !planPlayerIdEq(pid, organizerId));
  queueLeagueNotification({
    playerIds: participants,
    type: 'plan_updated',
    sessionId: session.id,
    token: session.token,
    fromPlayerId: organizerId,
    dedupeKey: `plan-upd-${session.id}-${session.updatedAt || Date.now()}`,
  });
}

function notifyPlanCancelled(session, organizerId) {
  const participants = getNotifiablePlayerIds(getPlanSessionParticipantIds(session))
    .filter(pid => !planPlayerIdEq(pid, organizerId));
  queueLeagueNotification({
    playerIds: participants,
    type: 'plan_cancelled',
    sessionId: session.id,
    token: session.token,
    fromPlayerId: organizerId,
    dedupeKey: `plan-cancel-${session.id}`,
    meta: {
      when: formatPlanWhen(session),
      venue: getPlanVenueName(session.placeId),
    },
  });
}

function notifyPlanMatchStarted(session, matchId, organizerId) {
  const participants = getNotifiablePlayerIds(getPlanSessionParticipantIds(session))
    .filter(pid => !planPlayerIdEq(pid, organizerId));
  queueLeagueNotification({
    playerIds: participants,
    type: 'plan_started',
    sessionId: session.id,
    token: session.token,
    matchId,
    fromPlayerId: organizerId,
    dedupeKey: `plan-start-${session.id}-${matchId}`,
  });
}

function notifyPlanAssigned(session, playerId, organizerId) {
  queueLeagueNotification({
    playerIds: [playerId],
    type: 'plan_assigned',
    sessionId: session.id,
    token: session.token,
    fromPlayerId: organizerId,
    dedupeKey: `plan-assign-${session.id}-${playerId}-${Date.now()}`,
  });
}

function notifyPlanInfo(session, field) {
  queueLeagueNotification({
    playerIds: getPlanSessionParticipantIds(session).filter(pid => !planPlayerIdEq(pid, userSession.playerId)),
    type: 'plan_info',
    sessionId: session.id,
    token: session.token,
    fromPlayerId: userSession.playerId,
    dedupeKey: `plan-info-${session.id}-${field}`,
    meta: { field },
  });
}

function notifyPlanDeclined(session, playerId) {
  if (planPlayerIdEq(playerId, session.createdByPlayerId)) return;
  queueLeagueNotification({
    playerIds: [session.createdByPlayerId],
    type: 'plan_decline',
    sessionId: session.id,
    token: session.token,
    joinPlayerId: playerId,
    fromPlayerId: playerId,
    dedupeKey: `plan-decline-${session.id}-${playerId}`,
  });
}

function notifyPlanPlayerLeft(session, leavePlayerId) {
  const organizerId = session.createdByPlayerId;
  if (organizerId == null || planPlayerIdEq(leavePlayerId, organizerId)) return;
  queueLeagueNotification({
    playerIds: [organizerId],
    type: 'plan_leave',
    sessionId: session.id,
    token: session.token,
    joinPlayerId: leavePlayerId,
    fromPlayerId: leavePlayerId,
    dedupeKey: `plan-leave-${session.id}-${leavePlayerId}`,
  });
}

/**
 * v365: powiadomienia osobiste. Ustawienie siedzi na zawodniku (`personalNotify: { on, toPlayerId }`),
 * bo set może kończyć telefon innej osoby. Dostaje je tylko wskazana osoba i tylko, gdy sama nie bierze udziału w meczu.
 */
/** v378: kilka bliskich osób (`toPlayerIds`); `toPlayerId` zostaje dla starszych wersji aplikacji. */
function getPersonalRecipients(cfg) {
  const ids = Array.isArray(cfg?.toPlayerIds) ? cfg.toPlayerIds : (cfg?.toPlayerId ? [cfg.toPlayerId] : []);
  return [...new Set(ids.map(Number).filter(id => id && getPlayer(id)))];
}

function isPersonalNotifType(type) {
  return typeof type === 'string' && type.startsWith('personal_');
}

function forEachPersonalWatch(m, cb) {
  if (!m || isMatchArchive(m)) return;
  const inMatch = getMatchPlayerIds(m).map(Number);
  inMatch.forEach(pid => {
    const cfg = getPlayer(pid)?.personalNotify;
    if (!cfg?.on) return;
    const side = m.teamA.some(id => planPlayerIdEq(id, pid)) ? 'A' : 'B';
    getPersonalRecipients(cfg).forEach(to => {
      if (inMatch.includes(to) || planPlayerIdEq(m.refereePlayerId, to)) return;
      cb(pid, to, side);
    });
  });
}

function queuePersonal(m, type, pid, to, key, meta = {}) {
  const dedupeKey = `pers-${key}-${m.id}-${pid}`;
  // także przeczytane: cofnięty i powtórzony set nie wysyła drugi raz
  if (planNotifications.some(n => n.dedupeKey === `${dedupeKey}-${to}`)) return;
  queueLeagueNotification({
    playerIds: [to],
    type,
    matchId: m.id,
    fromPlayerId: pid,
    dedupeKey,
    meta: { ...meta, v: Math.floor(Math.random() * 60) },
  });
}

function notifyPersonalStart(m) {
  if (m.status !== 'active') return;
  forEachPersonalWatch(m, (pid, to) => {
    // tylko pierwszy mecz dnia
    if (matches.some(x => x.id !== m.id && x.date === m.date && getMatchPlayerIds(x).some(id => planPlayerIdEq(id, pid)))) return;
    queuePersonal(m, 'personal_start', pid, to, 'start');
  });
}

/** v383: powiadomienia osobiste po każdym secie wyłączone (za dużo) — zostaje podsumowanie po meczu. */
function notifyMatchSetFinished() {}

function notifyPersonalMatchFinished(m) {
  forEachPersonalWatch(m, (pid, to, side) => {
    const own = side === 'A' ? m.scoreA : m.scoreB;
    const other = side === 'A' ? m.scoreB : m.scoreA;
    const type = own > other ? 'personal_match_won' : own < other ? 'personal_match_lost' : 'personal_match_draw';
    queuePersonal(m, type, pid, to, 'match', { score: `${own}:${other}`, ...describePersonalMatch(m, pid, side, own > other) });
  });
}

/** v383: przebieg meczu do tekstu powiadomienia — pewnie / na styk / odrobione straty / seria. */
function describePersonalMatch(m, pid, side, won) {
  const sets = (m.sets || []).filter(s => s.status === 'finished' && s.scoreA !== s.scoreB)
    .map(s => ({ own: side === 'A' ? s.scoreA : s.scoreB, other: side === 'A' ? s.scoreB : s.scoreA }));
  const wonSets = sets.filter(s => s.own > s.other);
  const lostSets = sets.filter(s => s.own < s.other);
  const margins = sets.map(s => Math.abs(s.own - s.other));
  const avg = margins.length ? margins.reduce((a, b) => a + b, 0) / margins.length : 0;
  const tight = sets.some(s => Math.abs(s.own - s.other) <= 2);
  let k = 'plain';
  if (won) {
    if (sets[0] && sets[0].own < sets[0].other) k = 'comeback';
    else if (!lostSets.length && avg >= 8) k = 'crush';
    else if (!lostSets.length) k = 'sweep';
    else if (tight || lostSets.length >= wonSets.length - 1) k = 'close';
  } else if (sets.length) {
    if (sets[0] && sets[0].own > sets[0].other) k = 'led';
    else if (tight) k = 'close';
    else if (!wonSets.length && avg >= 8) k = 'heavy';
  }
  // seria wygranych z tym meczem (albo przerwana seria przy porażce)
  const history = matches
    .filter(x => x.status === 'finished' && x.result === 'win' && getMatchPlayerIds(x).some(id => planPlayerIdEq(id, pid)))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const start = history.findIndex(x => Number(x.id) === Number(m.id));
  let streak = 0;
  for (const x of history.slice(start + 1)) {
    if (!getWinningTeamIds(x)?.some(id => planPlayerIdEq(id, pid))) break;
    streak += 1;
  }
  const prevLost = history[start + 1] && !getWinningTeamIds(history[start + 1])?.some(id => planPlayerIdEq(id, pid));
  return { k, streak: won ? streak + 1 : streak, finally: won && !!prevLost };
}

/** v366: „Skończyłem na dziś” — tylko przy ostatnim zakończonym meczu dnia i gdy odbiorca w nim nie grał. */
function getPersonalDoneState(m) {
  const me = getCurrentPlayer();
  const cfg = me?.personalNotify;
  if (!cfg?.on || m.status !== 'finished' || isMatchArchive(m)) return null;
  // v380: z każdego zakończonego meczu dnia, ale raz na dzień; po kolejnych meczach — „jednak grałem dalej”
  const today = localIsoDate();
  if (m.date !== today) return null;
  const plays = x => getMatchPlayerIds(x).some(id => planPlayerIdEq(id, me.id));
  if (!plays(m)) return null;
  const day = matches.filter(x => plays(x) && x.date === today);
  if (day.some(x => x.status !== 'finished')) return null;
  const tos = getPersonalRecipients(cfg).filter(id => !day.some(x => getMatchPlayerIds(x).some(p => planPlayerIdEq(p, id)))).map(getPlayer);
  if (!tos.length) return null;
  const lastSent = planNotifications
    .filter(n => (n.type === 'personal_done' || n.type === 'personal_more') && planPlayerIdEq(n.fromPlayerId, me.id) && n.meta?.date === today)
    .reduce((t, n) => Math.max(t, n.createdAt || 0), 0);
  const fresh = lastSent ? day.filter(x => (x.createdAt || 0) > lastSent) : day;
  if (!fresh.length) return null;
  const tally = list => {
    const won = list.filter(x => x.result === 'win' && getWinningTeamIds(x)?.some(id => planPlayerIdEq(id, me.id))).length;
    const lost = list.filter(x => x.result === 'win').length - won;
    return { won, lost, drawn: list.length - won - lost };
  };
  return { me, tos, more: !!lastSent, count: fresh.length, ...tally(fresh), lastId: Math.max(...fresh.map(x => Number(x.id))) };
}

function localIsoDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function joinPolishList(names) {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} i ${names[names.length - 1]}` : (names[0] || '');
}

function renderPersonalDoneButton(m) {
  const s = getPersonalDoneState(m);
  if (!s) return '';
  // v381: krótko — jedna osoba z imienia, kilka = „bliskich”
  const label = s.tos.length === 1 ? `Powiadom: ${escAttr(s.tos[0].displayName)}` : 'Powiadom bliskich';
  return `<button class="personal-done" data-action="personal-done" data-match-id="${m.id}" type="button">${HEART_ICON}<span>${label}</span></button>`;
}

document.addEventListener('click', e => {
  const btn = e.target.closest?.('[data-action="personal-done"]');
  if (!btn) return;
  const m = matches.find(x => Number(x.id) === Number(btn.dataset.matchId));
  const s = m && getPersonalDoneState(m);
  if (!s) return;
  const type = s.more ? 'personal_more' : 'personal_done';
  const meta = { won: s.won, lost: s.lost, drawn: s.drawn, count: s.count, date: localIsoDate() };
  s.tos.forEach(to => queuePersonal(m, type, s.me.id, to.id, `${type}-${s.lastId}`, meta));
  // potwierdzenie w centrum powiadomień wysyłającego (bez pusha)
  queueLeagueNotification({
    playerIds: [s.me.id], type: 'personal_sent', matchId: m.id, fromPlayerId: s.me.id, silent: true,
    dedupeKey: `pers-sent-${type}-${s.lastId}`, meta: { to: s.tos.map(p => p.id), more: s.more },
  });
  showToast('Wysłano', 'success');
  render();
});

/** v382: reakcje bliskiej osoby (serduszko albo oklaski, jedna) na każde powiadomienie osobiste. */
const PERSONAL_REACTIONS = {
  heart: { emoji: '❤️', label: 'Serduszko', toast: 'Wysłano serduszko ❤️' },
  clap: { emoji: '👏', label: 'Brawa', toast: 'Wysłano brawa 👏' },
  sad: { emoji: '😢', label: 'Smutno mi', toast: 'Wysłano 😢' },
  hug: { emoji: '🤗', label: 'Trzymaj się', toast: 'Wysłano „trzymaj się” 🤗' },
};
const NEGATIVE_PERSONAL_TYPES = ['personal_match_lost', 'personal_set_lost'];

function getReactionKinds(type) {
  return NEGATIVE_PERSONAL_TYPES.includes(type) ? ['sad', 'hug'] : ['heart', 'clap'];
}

/** Reakcje widać tylko przy pierwszym obejrzeniu: centrum otwarte z nowym powiadomieniem (do zamknięcia) albo push. */
let notifReactWindow = null;

function syncNotifReactWindow() {
  if (notifCenterOpen && !notifReactWindow) {
    notifReactWindow = new Set(planNotifications.filter(n => canReactNotif(n) && !isNotifRead(n)).map(n => Number(n.id)));
  } else if (!notifCenterOpen && notifReactWindow) {
    const now = Date.now();
    planNotifications.forEach(n => {
      if (!notifReactWindow.has(Number(n.id)) || n.reactClosedAt) return;
      n.reactClosedAt = now;
      if (!isNotifRead(n)) n.readAt = now;
    });
    notifReactWindow = null;
    saveState();
  }
}

function canReactNotif(n) {
  return !!n && isPersonalNotifType(n.type) && !['personal_heart', 'personal_sent', 'personal_reaction'].includes(n.type)
    && planPlayerIdEq(n.playerId, userSession.playerId) && !!n.fromPlayerId && !n.reactClosedAt;
}

function getNotifReaction(n) {
  return n?.reaction || (n?.heartAt ? 'heart' : null);
}

function sendPersonalReaction(notifId, kind = 'heart') {
  const n = planNotifications.find(x => Number(x.id) === Number(notifId));
  if (!PERSONAL_REACTIONS[kind] || !canReactNotif(n) || getNotifReaction(n) || !getReactionKinds(n.type).includes(kind)) return false;
  n.reaction = kind;
  n.reactedAt = Date.now();
  n.reactClosedAt = n.reactedAt;
  if (!isNotifRead(n)) n.readAt = n.reactedAt;
  queueLeagueNotification({
    playerIds: [n.fromPlayerId], type: 'personal_reaction', matchId: n.matchId, fromPlayerId: userSession.playerId,
    dedupeKey: `pers-react-${n.id}`, meta: { r: kind, src: n.type, v: Math.floor(Math.random() * 60) },
  });
  showToast(PERSONAL_REACTIONS[kind].toast, 'success');
  return true;
}

function renderNotifReactions(n) {
  const chosen = getNotifReaction(n);
  if (chosen) return `<span class="notif-reacts"><span class="notif-react notif-react--sent" aria-label="Wysłano">${chosen === 'heart' ? HEART_ICON : `<span class="notif-react__emoji">${PERSONAL_REACTIONS[chosen].emoji}</span>`}</span></span>`;
  if (!notifReactWindow?.has(Number(n.id)) || !canReactNotif(n)) return '';
  const btn = kind => `<span class="notif-react notif-react--${kind}" role="button" tabindex="0" data-action="notif-react" data-react="${kind}" data-notif-id="${n.id}" aria-label="${PERSONAL_REACTIONS[kind].label}">${kind === 'heart' ? HEART_ICON : `<span class="notif-react__emoji" aria-hidden="true">${PERSONAL_REACTIONS[kind].emoji}</span>`}</span>`;
  return `<span class="notif-reacts">${getReactionKinds(n.type).map(btn).join('')}</span>`;
}

/** v384: teksty z formą żeńską — [on|ona] wybierane po imieniu nadawcy. */
const PERSONAL_MATCH_STORY = {
  personal_match_won: {
    crush: ['{N} [rozbił|rozbiła] rywala {s}. Zero litości!', '{N} [zdominował|zdominowała] mecz {s}. Pokaz siły!'],
    sweep: ['{N} [wygrał|wygrała] pewnie {s}, bez straty seta.', 'Czysto i pewnie: {N} [wygrał|wygrała] {s}.'],
    close: ['{N} [wygrał|wygrała] na styk {s}. Ale były emocje!', 'Nerwówka do końca, ale {N} [wygrał|wygrała] {s}!'],
    comeback: ['{N} [przegrywał|przegrywała], ale się nie [poddał|poddała] i [wygrał|wygrała] {s}! Co za powrót.', 'Pierwszy set nie wyszedł, ale {N} [odwrócił|odwróciła] mecz i [wygrał|wygrała] {s}!'],
  },
  personal_match_lost: {
    close: ['{N} [przegrał|przegrała] {s}, ale zabrakło naprawdę niewiele.', 'Było blisko! {N} [przegrał|przegrała] {s} po zaciętej walce.'],
    heavy: ['{N} [przegrał|przegrała] {s}. Rywal był dziś za mocny. Przyda się przytulas.', 'Dziś nie poszło: {N} [przegrał|przegrała] {s}. Głowa do góry!'],
    led: ['{N} [prowadził|prowadziła], ale [przegrał|przegrała] {s}. Szkoda!', 'Dobry początek, gorszy koniec: {N} [przegrał|przegrała] {s}.'],
  },
};

/** v386: krótki wstęp do powiadomienia zawodnika o własnym meczu (wynik dopisywany po nim). */
const OWN_MATCH_STORY = {
  match_finished_won: {
    crush: ['Zero litości!', 'Rywal nie miał szans.'],
    sweep: ['Pewna wygrana bez straty seta.', 'Czysto i pewnie.'],
    close: ['Wygrana na styk. Ale były emocje!', 'Nerwówka do końca, ale wygrana!'],
    comeback: ['Odrobiona strata i wygrana!', 'Pierwszy set nie wyszedł, a jednak wygrana!'],
  },
  match_finished_lost: {
    close: ['Zabrakło naprawdę niewiele.', 'Było blisko!'],
    heavy: ['Rywal był dziś za mocny.', 'Dziś nie poszło. Głowa do góry!'],
    led: ['Było prowadzenie, ale nie udało się utrzymać.', 'Dobry początek, gorszy koniec.'],
  },
};

const PERSONAL_TEXTS = {
  personal_done: { title: '🏠 {N} [skończył|skończyła] grać', texts: ['{N} [skończył|skończyła] grać i wraca do domu. {b}'] },
  personal_start: { title: '🏸 {N} zaczyna grać', texts: ['{N} [wyszedł|wyszła] na kort. Trzymaj kciuki!', '{N} właśnie zaczyna mecz. Dobra energia mile widziana.'] },
  personal_set_won: { title: '😊 Set wygrany!', texts: ['{N} [wygrał|wygrała] {n}. set {s}.'] },
  personal_set_lost: { title: '😕 Set przegrany', texts: ['{N} [przegrał|przegrała] {n}. set {s}.'] },
  personal_match_won: { title: '🏆 {N} [wygrał|wygrała] mecz!', texts: ['{N} [wygrał|wygrała] mecz {s} i jest z siebie [dumny|dumna].', 'Mecz wygrany {s}! {N} wróci w świetnym humorze.', '{N} [wygrał|wygrała] {s}. Można gratulować!'] },
  personal_match_lost: { title: '😢 {N} [przegrał|przegrała] mecz', texts: ['{N} jest [smutny|smutna], bo [przegrał|przegrała] mecz {s}.', '{N} [przegrał|przegrała] mecz {s}. Przyda się przytulas.', '{N} [przegrał|przegrała] {s}, ale [walczył|walczyła] do końca.'] },
  personal_match_draw: { title: '🤝 Remis', texts: ['{N} [zremisował|zremisowała] {s}.'] },
  personal_achievement: { title: '🎖️ {N} ma nowe osiągnięcie', texts: ['{N} [zdobył|zdobyła]: {a}. [Pochwal go|Pochwal ją]!'] },
  personal_more: { title: '🏸 {N} jednak [grał|grała] dalej', texts: ['{N} nie [mógł|mogła] się powstrzymać i [zagrał|zagrała] jeszcze {c}. {b} [Prawdziwy zapaleniec|Prawdziwa zapalona zawodniczka]!', 'Jeszcze {c}! {N} ma niespożytą energię. {b}', '{N} [dorzucił|dorzuciła] jeszcze {c}. {b} Teraz już naprawdę wraca.'] },
  personal_heart: { title: '❤️ {N} przesyła serduszko', texts: ['{N} przesyła Ci serduszko.'] },
  personal_sent: { title: '💌 Powiadomienie wysłane', texts: ['{T} {wie}, że {k}.'] },
};

const PERSONAL_REACTION_TEXTS = {
  heart: ['❤️ {N} przesyła serduszko', ['{N} przesyła Ci serduszko.', '{N} kibicuje Ci z daleka ❤️', 'Serduszko od: {N}. Ktoś jest z Ciebie dumny.']],
  clap: ['👏 {N} bije brawo', ['{N} bije Ci brawo!', '{N} klaszcze z daleka. Brawo!', 'Brawa od: {N}. Tak trzymaj!']],
  sad: ['😢 {N} smuci się z Tobą', ['{N} smuci się razem z Tobą.', '{N} też jest smutno. Następnym razem będzie lepiej.']],
  hug: ['🤗 {N}: trzymaj się!', ['{N} mówi: trzymaj się! Następny mecz będzie Twój.', '{N} przesyła przytulasa. Głowa do góry!']],
};

function personalDayBalance({ won = 0, lost = 0, drawn = 0, more = false }) {
  const parts = [
    won && `${won} ${plCountLabel(won, { one: 'wygrany mecz', few: 'wygrane mecze', many: 'wygranych meczów' })}`,
    lost && `${lost} ${plCountLabel(lost, { one: 'przegrany', few: 'przegrane', many: 'przegranych' })}`,
    drawn && `${drawn} ${plCountLabel(drawn, { one: 'remis', few: 'remisy', many: 'remisów' })}`,
  ].filter(Boolean);
  return parts.length ? `${more ? 'Bilans' : 'Dziś'}: ${parts.join(', ')}.` : '';
}

function getPersonalNotificationCopy(n) {
  const def = PERSONAL_TEXTS[n.type] || PERSONAL_TEXTS.personal_start;
  const meta = n.meta || {};
  const a = meta.achId ? getAchievement(meta.achId) : null;
  const name = getPlayerName(n.fromPlayerId);
  const female = isLikelyFemaleName(name);
  const fill = t => t
    .replace(/\[([^\]|]*)\|([^\]]*)\]/g, (_, he, she) => (female ? she : he))
    .replaceAll('{N}', name)
    .replace('{n}', meta.n ?? '')
    .replace('{s}', meta.score || '')
    .replace('{b}', personalDayBalance({ ...meta, more: n.type === 'personal_more' }))
    .replace('{c}', meta.count > 1 ? `${meta.count} ${plCountLabel(meta.count, { one: 'mecz', few: 'mecze', many: 'meczów' })}` : 'jeden mecz')
    .replace('{T}', joinPolishList((meta.to || []).map(id => getPlayerName(id))))
    .replace('{wie}', (meta.to || []).length > 1 ? 'wiedzą' : 'wie')
    .replace('{k}', meta.more ? `${female ? 'grałaś' : 'grałeś'} jeszcze dalej` : 'na dziś koniec gry')
    .replace('{a}', a ? `${a.icon} ${a.title}` : 'nową odznakę');
  if (n.type === 'personal_reaction') {
    const [title, pool] = PERSONAL_REACTION_TEXTS[meta.r] || PERSONAL_REACTION_TEXTS.heart;
    const body = fill(pool[(meta.v || 0) % pool.length]);
    return { title: fill(title), body, bannerHtml: escAttr(body) };
  }
  const story = PERSONAL_MATCH_STORY[n.type]?.[meta.k];
  let text = n.type === 'personal_match_won' && meta.finally && (!meta.k || meta.k === 'plain')
    ? '{N} wreszcie [wygrał|wygrała]! Mecz {s}.'
    : story ? story[(meta.v || 0) % story.length] : def.texts[(meta.v || 0) % def.texts.length];
  if (n.type === 'personal_match_won' && meta.streak >= 2) text += ` To już ${meta.streak}. wygrana z rzędu! 🔥`;
  if (n.type === 'personal_match_lost' && meta.streak >= 3) text += ` Koniec serii ${meta.streak} wygranych.`;
  const body = fill(text);
  return { title: fill(def.title), body, bannerHtml: escAttr(body) };
}

/** Pierwsze uruchomienie u admina: włączone, odbiorca Julia. */
function ensurePersonalNotifyDefault() {
  const me = getCurrentPlayer();
  if (!me || !isAppAdmin() || me.personalNotify) return;
  const julia = players.find(p => !p.isGuest && p.id !== me.id && p.displayName.trim().toLowerCase() === 'julia');
  if (!julia) return;
  me.personalNotify = { on: true, toPlayerId: julia.id, toPlayerIds: [julia.id] };
  touchPlayerUpdated(me);
  saveState();
}

function setPersonalNotify(patch) {
  const me = getCurrentPlayer();
  if (!me || !hasAuthAccount()) return;
  const next = { on: false, ...(me.personalNotify || {}), ...patch };
  const ids = getPersonalRecipients(next);
  me.personalNotify = { ...next, toPlayerIds: ids, toPlayerId: ids[0] ?? null };
  touchPlayerUpdated(me);
  saveState({ immediatePush: true });
  updateProfileNotificationsCardDOM();
}

function renderPersonalNotifySection() {
  const me = getCurrentPlayer();
  if (!me || !hasAuthAccount()) return '';
  const cfg = me.personalNotify || {};
  const chosen = getPersonalRecipients(cfg).map(getPlayer);
  const tile = p => `<button type="button" class="personal-notify__tile personal-notify__tile--on" data-action="personal-open-picker">
            ${renderAvatarHtml(p.displayName, getPlayerAvatarUrl(p.id), 'avatar-sm')}<span>${escAttr(p.displayName)}</span>
          </button>`;
  const add = chosen.length
    ? `<button type="button" class="personal-notify__tile personal-notify__tile--add" data-action="personal-open-picker" aria-haspopup="dialog">
            <span class="personal-notify__icon" aria-hidden="true">${PERSONAL_USER_ICON}</span><span>Zmień</span>
          </button>`
    : `<button type="button" class="personal-notify__tile personal-notify__tile--add personal-notify__tile--empty" data-action="personal-open-picker" aria-haspopup="dialog">
            <span class="personal-notify__icon" aria-hidden="true">+</span><span>Dodaj</span>
          </button>`;
  return `
        <div class="profile-card personal-notify${cfg.on ? ' personal-notify--on' : ''}">
          <div class="security-row">
            <span class="security-row__icon">${HEART_ICON}</span>
            <span class="security-row__text">
              <span class="security-row__title">Powiadomienia osobiste</span>
              <span class="security-row__sub security-row__sub--wrap">Bliskie osoby wiedzą, jak Ci idzie, gdy nie grają z Tobą</span>
            </span>
            ${renderUiSwitch({ on: !!cfg.on, action: 'toggle-personal-notify', label: 'Powiadomienia osobiste' })}
          </div>
          ${cfg.on ? `
          <p class="personal-notify__label">${chosen.length ? 'Powiadomienia dostają' : 'Kto ma dostawać powiadomienia?'}</p>
          <div class="personal-notify__grid">${chosen.map(tile).join('')}${add}</div>
          <button type="button" class="personal-notify__share" data-action="personal-share-app">Tej osoby nie ma na liście? Wyślij jej <span class="personal-notify__link">link</span> do aplikacji</button>` : ''}
        </div>`;
}

let personalPickerOpen = false;

const PERSONAL_USER_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>';

function mountPersonalPicker() {
  if (!personalPickerOpen) { mountPickDialog(''); return; }
  const me = getCurrentPlayer();
  const ids = getPersonalRecipients(me?.personalNotify);
  const list = players.filter(p => !p.isGuest && p.authUserId && p.id !== me?.id).sort((a, b) => a.displayName.localeCompare(b.displayName, 'pl'));
  mountPickDialog(renderPickDialog({
    title: 'Kto ma dostawać powiadomienia?',
    sections: [{ title: '', tiles: list.map(p => renderPickTile({
      id: p.id, attr: 'data-personal-pick', avatar: renderAvatarHtml(p.displayName, getPlayerAvatarUrl(p.id), 'avatar-sm'), name: p.displayName,
      active: ids.includes(Number(p.id)), check: true,
    })) }],
    closeAction: 'personal-close-picker',
    emptyText: 'Nikt poza Tobą nie ma jeszcze konta.',
    cls: ' pick-dialog--personal',
    footer: `<div class="pick-dialog__foot"><button type="button" class="btn btn--primary" data-action="personal-close-picker">Gotowe${ids.length ? ` (${ids.length})` : ''}</button></div>`,
  }));
}

document.addEventListener('click', e => {
  if (e.target.closest?.('[data-action="toggle-personal-notify"]')) {
    const on = !getCurrentPlayer()?.personalNotify?.on;
    setPersonalNotify({ on });
    // v379: po włączeniu od razu wybór osób
    if (on) { personalPickerOpen = true; mountPersonalPicker(); }
    return;
  }
  if (e.target.closest?.('[data-action="personal-open-picker"]')) {
    personalPickerOpen = true;
    mountPersonalPicker();
    return;
  }
  if (e.target.closest?.('[data-action="personal-close-picker"]')) {
    personalPickerOpen = false;
    mountPersonalPicker();
    // nikt nie wybrany = powiadomienia osobiste wyłączone (dopiero po zamknięciu okna)
    if (!getPersonalRecipients(getCurrentPlayer()?.personalNotify).length && getCurrentPlayer()?.personalNotify?.on) {
      setPersonalNotify({ on: false });
      showToast('Nikogo nie wybrano — powiadomienia osobiste wyłączone', 'info');
    }
    return;
  }
  const pick = e.target.closest?.('[data-personal-pick]');
  if (pick) {
    const id = Number(pick.dataset.personalPick);
    const ids = getPersonalRecipients(getCurrentPlayer()?.personalNotify);
    setPersonalNotify({ toPlayerIds: ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id] });
    const list = document.querySelector('.pick-dialog .plan-picker__list');
    const top = list?.scrollTop || 0;
    mountPersonalPicker();
    const next = document.querySelector('.pick-dialog .plan-picker__list');
    if (next) next.scrollTop = top;
    return;
  }
  if (e.target.closest?.('[data-action="personal-share-app"]')) void sharePersonalAppLink();
});

/** Ktoś bez konta: link do aplikacji, w której można obserwować mecze bez logowania. */
async function sharePersonalAppLink() {
  const url = getAppShareUrl();
  const text = `${getCurrentPlayer()?.displayName || 'Zapraszam'} — zobacz, jak mi idzie w badmintonie. Otwórz aplikację i wybierz „Obserwuj”. Gdy założysz konto, będę mógł wysyłać Ci powiadomienia.`;
  try {
    if (navigator.share) { await navigator.share({ title: 'Badminton App', text, url }); return; }
    await navigator.clipboard.writeText(`${text}\n${url}`);
    showToast('Skopiowano link do aplikacji', 'success');
  } catch (err) {
    if (err?.name !== 'AbortError') showToast('Nie udało się udostępnić linku', 'warn');
  }
}

function notifyMatchFinished(m) {
  if (!m || m.status !== 'finished') return;
  notifyPersonalMatchFinished(m);
  const winners = getWinningTeamIds(m);
  const meta = { scoreLine: `${m.scoreA}:${m.scoreB}` };
  getNotifiablePlayerIds(getMatchPlayerIds(m)).forEach(pid => {
    let type = 'match_finished_lost';
    if (m.result === 'draw') type = 'match_finished_draw';
    else if (winners?.some(id => planPlayerIdEq(id, pid))) type = 'match_finished_won';
    const side = m.teamA.some(id => planPlayerIdEq(id, pid)) ? 'A' : 'B';
    queueLeagueNotification({
      playerIds: [pid],
      type,
      matchId: m.id,
      dedupeKey: `match-finish-${m.id}`,
      // v386: przebieg meczu (pewnie / na styk / odrobione straty / seria) także w powiadomieniu zawodnika
      meta: { ...meta, ...describePersonalMatch(m, pid, side, type === 'match_finished_won'), v: Math.floor(Math.random() * 60) },
    });
  });
}

// ===== v359: osiągnięcia =====
const ACHIEVEMENTS = [
  { id: 'first_match', icon: '🏸', title: 'Pierwszy mecz', desc: 'Rozegraj pierwszy mecz' },
  { id: 'first_win', icon: '🏆', title: 'Pierwsza wygrana', desc: 'Wygraj pierwszy mecz' },
  { id: 'first_doubles', icon: '👥', title: 'Pierwszy debel', desc: 'Zagraj pierwszy mecz w deblu' },
  { id: 'matches_10', icon: '🎯', title: '10 meczów', desc: 'Rozegraj 10 meczów' },
  { id: 'matches_25', icon: '⭐', title: '25 meczów', desc: 'Rozegraj 25 meczów' },
  { id: 'matches_50', icon: '💪', title: '50 meczów', desc: 'Rozegraj 50 meczów' },
  { id: 'matches_100', icon: '💯', title: '100 meczów', desc: 'Rozegraj 100 meczów' },
  { id: 'streak_3', icon: '🔥', title: 'Seria 3', desc: '3 wygrane mecze z rzędu' },
  { id: 'streak_5', icon: '⚡', title: 'Seria 5', desc: '5 wygranych meczów z rzędu' },
  { id: 'streak_10', icon: '🚀', title: 'Seria 10', desc: '10 wygranych meczów z rzędu' },
  { id: 'sets_50', icon: '🪶', title: '50 setów', desc: 'Wygraj 50 setów' },
  { id: 'sets_100', icon: '👑', title: '100 setów', desc: 'Wygraj 100 setów' },
  { id: 'deuce_win', icon: '🧊', title: 'Zimna krew', desc: 'Wygraj set na przewagi' },
  { id: 'comeback', icon: '🔄', title: 'Powrót', desc: 'Wygraj mecz po przegranym pierwszym secie' },
  { id: 'clean_sweep', icon: '🧹', title: 'Bez straty seta', desc: 'Wygraj mecz bez przegranego seta' },
  { id: 'rank_1', icon: '🥇', title: 'Lider', desc: 'Bądź 1. w rankingu wszystkich sezonów' },
  { id: 'partner_10', icon: '🤝', title: 'Wierny partner', desc: '10 debli z tą samą osobą' },
  { id: 'weeks_4', icon: '📅', title: 'Regularny', desc: 'Graj 4 tygodnie z rzędu' },
  { id: 'pt_streak_7', icon: '🌪️', title: 'Seria 7 punktów', desc: '7 punktów z rzędu w secie (liczonym na żywo)' },
  { id: 'comeback_5', icon: '🧗', title: 'Pogoń', desc: 'Wygraj set po 5 pkt straty (liczony na żywo)' },
  { id: 'big_win', icon: '💥', title: 'Nokaut', desc: 'Wygraj set różnicą 10 punktów' },
];

const TEAM_ACHIEVEMENTS = [
  { id: 'first_match', icon: '🏸', title: 'Pierwszy wspólny mecz', desc: 'Zagrajcie pierwszy mecz razem' },
  { id: 'first_win', icon: '🏆', title: 'Pierwsza wspólna wygrana', desc: 'Wygrajcie pierwszy mecz' },
  { id: 'matches_10', icon: '🎯', title: '10 meczów', desc: 'Zagrajcie razem 10 meczów' },
  { id: 'matches_25', icon: '⭐', title: '25 meczów', desc: 'Zagrajcie razem 25 meczów' },
  { id: 'matches_50', icon: '💪', title: '50 meczów', desc: 'Zagrajcie razem 50 meczów' },
  { id: 'streak_3', icon: '🔥', title: 'Seria 3', desc: '3 wygrane mecze z rzędu' },
  { id: 'streak_5', icon: '⚡', title: 'Seria 5', desc: '5 wygranych meczów z rzędu' },
  { id: 'streak_10', icon: '🚀', title: 'Seria 10', desc: '10 wygranych meczów z rzędu' },
  { id: 'sets_50', icon: '🪶', title: '50 setów', desc: 'Wygrajcie 50 setów' },
  { id: 'sets_100', icon: '👑', title: '100 setów', desc: 'Wygrajcie 100 setów' },
  { id: 'deuce_win', icon: '🧊', title: 'Zimna krew', desc: 'Wygrajcie set na przewagi' },
  { id: 'comeback', icon: '🔄', title: 'Powrót', desc: 'Wygrajcie mecz po przegranym pierwszym secie' },
  { id: 'clean_sweep', icon: '🧹', title: 'Bez straty seta', desc: 'Wygrajcie mecz bez przegranego seta' },
  { id: 'big_win', icon: '💥', title: 'Nokaut', desc: 'Wygrajcie set różnicą 10 punktów' },
  { id: 'rivals_5', icon: '🛡️', title: 'Pogromcy', desc: 'Pokonajcie 5 różnych par' },
  { id: 'weeks_4', icon: '📅', title: 'Zgrana para', desc: 'Grajcie razem 4 tygodnie z rzędu' },
  { id: 'pt_streak_7', icon: '🌪️', title: 'Seria 7 punktów', desc: '7 punktów z rzędu w secie (liczonym na żywo)' },
  { id: 'comeback_5', icon: '🧗', title: 'Pogoń', desc: 'Wygrajcie set po 5 pkt straty (liczony na żywo)' },
];

function achievementWeekIndex(ts) {
  const d = new Date(ts);
  const day = (d.getDay() + 6) % 7;
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day);
  return Math.round(monday.getTime() / (7 * 86400000));
}

function isPlayerRankLeader(playerId, pool) {
  const sorted = sortPlayersForRanking(
    players
      .map(p => ({ p, stats: computePlayerStats(p.id, pool) }))
      .filter(x => playerHasVisibleStats(x.stats)),
    'combined',
  );
  const me = sorted.find(x => x.p.id === playerId);
  return !!me && me.rank === 1 && (pickParticipantStatsBucket(me.stats, 'combined').setsWon || 0) > 0;
}

/** v361: wspólny silnik osiągnięć — sideOf(m) zwraca 'A' | 'B' | null (zawodnik albo drużyna). */
function computeSideAchievements(pool, sideOf, { playerId = null } = {}) {
  const got = new Set();
  const finished = pool
    .filter(m => m.status === 'finished' && sideOf(m))
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  if (!finished.length) return got;
  got.add('first_match');
  let wins = 0;
  let setsWon = 0;
  let streak = 0;
  let bestStreak = 0;
  let doubles = 0;
  const partners = {};
  const beaten = new Set();
  const weeks = new Set();
  finished.forEach(m => {
    const side = sideOf(m);
    const res = ensureMatchResultFields(m).result;
    const won = res !== 'draw' && (side === 'A' ? m.scoreA > m.scoreB : m.scoreB > m.scoreA);
    if (won) { wins += 1; streak += 1; } else streak = 0;
    bestStreak = Math.max(bestStreak, streak);
    if (won) beaten.add([...(side === 'A' ? m.teamB : m.teamA)].sort((x, y) => x - y).join('-'));
    if (isDoublesMatch(m)) {
      doubles += 1;
      if (playerId != null) {
        (side === 'A' ? m.teamA : m.teamB).forEach(id => {
          if (id !== playerId) partners[id] = (partners[id] || 0) + 1;
        });
      }
    }
    if (m.createdAt) weeks.add(achievementWeekIndex(m.createdAt));
    const sets = (m.sets || []).filter(x => x.status === 'finished').sort((a, b) => (a.n || 0) - (b.n || 0));
    let lost = 0;
    sets.forEach((x, i) => {
      const mine = side === 'A' ? x.scoreA : x.scoreB;
      const opp = side === 'A' ? x.scoreB : x.scoreA;
      if (mine > opp) {
        setsWon += 1;
        if (isSetOnAdvantage(x.scoreA, x.scoreB, getMatchSetPoints(m))) got.add('deuce_win');
        if (mine - opp >= 10) got.add('big_win');
      } else if (mine < opp) {
        lost += 1;
        if (i === 0 && won) got.add('comeback');
      }
      const r = analyzeSetLog(m, x, side);
      if (r) {
        if (r.streak >= 7) got.add('pt_streak_7');
        if (r.comeback >= 5) got.add('comeback_5');
      }
    });
    if (won && sets.length >= 2 && lost === 0) got.add('clean_sweep');
  });
  const n = finished.length;
  if (wins >= 1) got.add('first_win');
  if (doubles >= 1) got.add('first_doubles');
  [10, 25, 50, 100].forEach(k => { if (n >= k) got.add(`matches_${k}`); });
  [3, 5, 10].forEach(k => { if (bestStreak >= k) got.add(`streak_${k}`); });
  if (setsWon >= 50) got.add('sets_50');
  if (setsWon >= 100) got.add('sets_100');
  if (Object.values(partners).some(c => c >= 10)) got.add('partner_10');
  if (beaten.size >= 5) got.add('rivals_5');
  const wk = [...weeks].sort((a, b) => a - b);
  let run = 0;
  wk.forEach((w, i) => { run = i && w === wk[i - 1] + 1 ? run + 1 : 1; if (run >= 4) got.add('weeks_4'); });
  return got;
}

/** Zbiór id zdobytych osiągnięć zawodnika (z całej historii lub z podanej puli meczów). */
function computePlayerAchievements(playerId, pool = matches) {
  const got = computeSideAchievements(pool, m => playerSideInMatch(playerId, m), { playerId });
  if (got.size && isPlayerRankLeader(playerId, pool)) got.add('rank_1');
  ['rivals_5'].forEach(id => got.delete(id));
  return got;
}

function computeTeamAchievements(teamId, pool = matches) {
  const got = computeSideAchievements(pool, m => teamSideInMatch(teamId, m));
  const allowed = new Set(TEAM_ACHIEVEMENTS.map(a => a.id));
  [...got].forEach(id => { if (!allowed.has(id)) got.delete(id); });
  return got;
}

const ACHIEVEMENTS_PER_PAGE = 6;

/** v364: strony przesuwane w bok (3 × 2), zdobyte na początku; kropki = liczba stron. */
function renderAchievementsCard(list, got) {
  if (!got.size) return '';
  const sorted = [...list.filter(a => got.has(a.id)), ...list.filter(a => !got.has(a.id))];
  const pages = [];
  for (let i = 0; i < sorted.length; i += ACHIEVEMENTS_PER_PAGE) pages.push(sorted.slice(i, i + ACHIEVEMENTS_PER_PAGE));
  const tile = a => `<div class="achievement${got.has(a.id) ? ' achievement--on' : ''}" data-ach-id="${a.id}">
            <span class="achievement__icon" aria-hidden="true">${a.icon}</span>
            <span class="achievement__title">${escAttr(a.title)}</span>
            <span class="achievement__desc">${escAttr(a.desc)}</span>
          </div>`;
  return `
    <div class="profile-card achievements-card">
      <h3 class="profile-card__title">Osiągnięcia <span class="achievements-card__count">${got.size} / ${list.length}</span></h3>
      <div class="achievements-pages" tabindex="0" aria-label="Osiągnięcia, przesuń w bok">
        ${pages.map(p => `<div class="achievements-page">${p.map(tile).join('')}</div>`).join('')}
      </div>
      ${pages.length > 1 ? `<div class="achievements-dots" aria-hidden="true">${pages.map((_, i) => `<button class="achievements-dot${i ? '' : ' achievements-dot--on'}" data-ach-page="${i}" type="button" tabindex="-1"></button>`).join('')}</div>` : ''}
    </div>`;
}

document.addEventListener('scroll', e => {
  const el = e.target;
  if (!el?.classList?.contains('achievements-pages') || !el.clientWidth) return;
  const page = Math.round(el.scrollLeft / el.clientWidth);
  el.parentElement.querySelectorAll('.achievements-dot').forEach((d, i) => d.classList.toggle('achievements-dot--on', i === page));
}, { capture: true, passive: true });
document.addEventListener('click', e => {
  const dot = e.target.closest?.('[data-ach-page]');
  if (!dot) return;
  const el = dot.closest('.achievements-card')?.querySelector('.achievements-pages');
  el?.scrollTo({ left: Number(dot.dataset.achPage) * el.clientWidth, behavior: 'smooth' });
});

function renderTeamAchievementsCard(teamId) {
  return renderAchievementsCard(TEAM_ACHIEVEMENTS, computeTeamAchievements(teamId));
}

function getAchievement(id, team = false) {
  return (team ? TEAM_ACHIEVEMENTS : ACHIEVEMENTS).find(a => a.id === id) || null;
}

/** Po zakończeniu meczu: nowe odznaki dla uczestników (porównanie z historią bez tego meczu). */
function notifyAchievements(m) {
  if (!m || m.status !== 'finished') return;
  const before = matches.filter(x => x.id !== m.id);
  getNotifiablePlayerIds(getMatchPlayerIds(m)).forEach(pid => {
    const prev = computePlayerAchievements(pid, before);
    const now = computePlayerAchievements(pid, matches);
    ACHIEVEMENTS.filter(a => now.has(a.id) && !prev.has(a.id)).forEach(a => {
      queueLeagueNotification({
        playerIds: [pid],
        type: 'achievement',
        matchId: m.id,
        dedupeKey: `ach-${a.id}`,
        meta: { achId: a.id },
      });
    });
  });
  forEachPersonalWatch(m, (pid, to) => {
    const prev = computePlayerAchievements(pid, before);
    const now = computePlayerAchievements(pid, matches);
    ACHIEVEMENTS.filter(a => now.has(a.id) && !prev.has(a.id))
      .forEach(a => queuePersonal(m, 'personal_achievement', pid, to, `ach-${a.id}`, { achId: a.id }));
  });
  // v361: osiągnięcia drużyn → obaj członkowie
  teams.forEach(team => {
    if (!teamSideInMatch(team.id, m)) return;
    const prev = computeTeamAchievements(team.id, before);
    const now = computeTeamAchievements(team.id, matches);
    TEAM_ACHIEVEMENTS.filter(a => now.has(a.id) && !prev.has(a.id)).forEach(a => {
      queueLeagueNotification({
        playerIds: getNotifiablePlayerIds(team.playerIds),
        type: 'achievement',
        matchId: m.id,
        dedupeKey: `ach-team-${team.id}-${a.id}`,
        meta: { achId: a.id, teamId: team.id },
      });
    });
  });
}

/** v384: awans w rankingu sezonu (łącznie) po meczu — tylko dla zawodnika, bez bliskich. */
function notifyRankChanges(m) {
  if (!m || m.status !== 'finished' || isMatchArchive(m)) return;
  const season = matchSeasonYear(m);
  const pool = matches.filter(x => matchSeasonYear(x) === season);
  const before = getPlayerRanking(pool.filter(x => x.id !== m.id), 'combined');
  const after = getPlayerRanking(pool, 'combined');
  getNotifiablePlayerIds(getMatchPlayerIds(m)).forEach(pid => {
    const was = before.find(x => planPlayerIdEq(x.p.id, pid))?.rank;
    const now = after.find(x => planPlayerIdEq(x.p.id, pid))?.rank;
    if (!was || !now || now >= was) return;
    queueLeagueNotification({
      playerIds: [pid],
      type: 'rank_up',
      matchId: m.id,
      dedupeKey: `rank-${m.id}`,
      meta: { from: was, to: now, of: after.length, season },
    });
  });
}

function renderPlayerAchievementsCard(playerId) {
  return renderAchievementsCard(ACHIEVEMENTS, computePlayerAchievements(playerId));
}

function notifyRefereeAssigned(m) {
  const refId = m.refereePlayerId;
  if (!refId) return;
  const targets = getNotifiablePlayerIds(getMatchPlayerIds(m))
    .filter(pid => !planPlayerIdEq(pid, refId));
  queueLeagueNotification({
    playerIds: targets,
    type: 'referee_assigned',
    matchId: m.id,
    fromPlayerId: refId,
    dedupeKey: `ref-set-${m.id}-${refId}`,
  });
}

function notifyRefereeApproved(m, requesterId) {
  if (!requesterId) return;
  queueLeagueNotification({
    playerIds: [requesterId],
    type: 'referee_approved',
    matchId: m.id,
    dedupeKey: `ref-ok-${m.id}`,
  });
}

function notifyRefereeRejected(m, requesterId) {
  if (!requesterId) return;
  queueLeagueNotification({
    playerIds: [requesterId],
    type: 'referee_rejected',
    matchId: m.id,
    dedupeKey: `ref-no-${m.id}`,
  });
}

function processPlanReminders() {
  if (!hasAuthAccount()) return;
  const now = Date.now();
  let changed = false;
  plannedSessions.forEach(session => {
    if (!isPlanningSessionVisible(session) || (session.status !== 'open' && session.status !== 'started')) return;
    const at = Date.parse(session.scheduledAt);
    if (!at || at < now) return;
    session.reminderSent = session.reminderSent || { '24h': [], '2h': [] };
    const participants = getNotifiablePlayerIds(getPlanSessionParticipantIds(session));
    const windows = [
      { key: '24h', type: 'plan_reminder_24h', ms: 24 * 60 * 60 * 1000, tolerance: 30 * 60 * 1000 },
      { key: '2h', type: 'plan_reminder_2h', ms: 2 * 60 * 60 * 1000, tolerance: 15 * 60 * 1000 },
    ];
    windows.forEach(w => {
      const delta = at - now;
      if (delta > w.ms + w.tolerance || delta < w.ms - w.tolerance) return;
      const pending = participants.filter(pid =>
        !session.reminderSent[w.key].some(x => planPlayerIdEq(x, pid)),
      );
      if (!pending.length) return;
      pending.forEach(pid => session.reminderSent[w.key].push(Number(pid)));
      changed = true;
      queueLeagueNotification({
        playerIds: pending,
        type: w.type,
        sessionId: session.id,
        token: session.token,
        fromPlayerId: session.createdByPlayerId,
        dedupeKey: `plan-${w.key}-${session.id}`,
      });
    });
  });
  if (changed) saveState({ immediatePush: true });
}

function schedulePlanReminderChecks() {
  if (planReminderTimer) return;
  processPlanReminders();
  planReminderTimer = setInterval(processPlanReminders, 60 * 1000);
  setTimeout(ensurePersonalNotifyDefault, 8000);
}

/** v370: wynik od strony odbiorcy i z kim grał, np. „3:1 · rywal: Milan”. */
function getMatchResultLine(n) {
  const m = matches.find(x => Number(x.id) === Number(n.matchId));
  const inA = m?.teamA.some(id => planPlayerIdEq(id, n.playerId));
  if (!m || (!inA && !m.teamB.some(id => planPlayerIdEq(id, n.playerId)))) {
    // mecz usunięty z ligi: strony nie znamy, ale wiemy, kto wygrał
    const pts = String(n.meta?.scoreLine || '').split(':').map(Number);
    if (pts.length !== 2 || pts.some(Number.isNaN)) return n.meta?.scoreLine || '';
    pts.sort((a, b) => (n.type === 'match_finished_lost' ? a - b : b - a));
    return pts.join(':');
  }
  const rivals = inA ? m.teamB : m.teamA;
  const score = inA ? `${m.scoreA}:${m.scoreB}` : `${m.scoreB}:${m.scoreA}`;
  return `${score} · ${rivals.length > 1 ? 'rywale' : 'rywal'}: ${rivals.map(id => getPlayerName(id, m)).join(' i ')}`;
}

function getPlanNotificationCopy(n) {
  const session = findPlannedSessionByToken(n.token) || getPlannedSession(n.sessionId);
  const when = session ? formatPlanWhen(session) : (n.meta?.when || '');
  const venue = session ? getPlanVenueName(session.placeId) : (n.meta?.venue || '');
  const fromName = getPlayerName(n.fromPlayerId);
  const joinName = getPlayerName(n.joinPlayerId || n.fromPlayerId);
  const venueSuffix = venue ? ` · ${venue}` : '';
  const whenSuffix = when ? ` · ${when}` : '';

  if (n.type === 'join') {
    return {
      title: 'Dołączenie do gry',
      body: `${joinName} dołączył/a do gry${whenSuffix}${venueSuffix}`,
      bannerHtml: `<strong>${escAttr(joinName)}</strong> dołączył/a do gry · ${escAttr(when)} · ${escAttr(venue)}`,
    };
  }
  if (n.type === 'plan_reminder_24h') {
    return {
      title: 'Przypomnienie o grze',
      body: `Za 24 godziny: ${when}${venueSuffix}`,
      bannerHtml: `Za <strong>24 godziny</strong> gra · ${escAttr(when)} · ${escAttr(venue)}`,
    };
  }
  if (n.type === 'plan_reminder_2h') {
    return {
      title: 'Przypomnienie o grze',
      body: `Za 2 godziny: ${when}${venueSuffix}`,
      bannerHtml: `Za <strong>2 godziny</strong> gra · ${escAttr(when)} · ${escAttr(venue)}`,
    };
  }
  if (n.type === 'plan_updated') {
    return {
      title: 'Zmiana terminu lub miejsca',
      body: `${fromName} zmienił/a termin lub miejsce gry${whenSuffix}${venueSuffix}`,
      bannerHtml: `<strong>${escAttr(fromName)}</strong> zmienił/a termin lub miejsce · ${escAttr(when)} · ${escAttr(venue)}`,
    };
  }
  if (n.type === 'plan_cancelled') {
    return {
      title: 'Gra odwołana',
      body: `${fromName} odwołał/a zaplanowaną grę`,
      bannerHtml: `<strong>${escAttr(fromName)}</strong> odwołał/a zaplanowaną grę`,
    };
  }
  if (n.type === 'plan_started') {
    return {
      title: 'Mecz rozpoczęty',
      body: `${fromName} rozpoczął/a mecz z planowanej gry`,
      bannerHtml: `<strong>${escAttr(fromName)}</strong> rozpoczął/a mecz z planowanej gry`,
    };
  }
  if (n.type === 'plan_leave') {
    return {
      title: 'Opuścił zaplanowaną grę',
      body: `${joinName} opuścił/a grę${whenSuffix}`,
      bannerHtml: `<strong>${escAttr(joinName)}</strong> opuścił/a zaplanowaną grę · ${escAttr(when)}`,
    };
  }
  if (n.type === 'plan_assigned') {
    return {
      title: 'Jesteś w składzie',
      body: `${fromName} dodał/a Cię do gry${whenSuffix}${venueSuffix}`,
      bannerHtml: `<strong>${escAttr(fromName)}</strong> dodał/a Cię do gry · ${escAttr(when)}`,
    };
  }
  if (n.type === 'plan_decline') {
    return {
      title: 'Ktoś nie może',
      body: `${joinName} nie może zagrać${whenSuffix}`,
      bannerHtml: `<strong>${escAttr(joinName)}</strong> nie może zagrać · ${escAttr(when)}`,
    };
  }
  if (n.type === 'plan_info') {
    const isCourt = n.meta?.field === 'court';
    const value = (isCourt ? session?.court : session?.notes) || '';
    return {
      title: isCourt ? `Kort ${value}`.trim() : 'Informacja o grze',
      body: isCourt ? `Gramy na korcie ${value}${whenSuffix}${venueSuffix}` : `${value}${whenSuffix}`,
      bannerHtml: isCourt ? `Kort <strong>${escAttr(value)}</strong> · ${escAttr(when)} · ${escAttr(venue)}` : `${escAttr(value)} · ${escAttr(when)}`,
    };
  }
  if (isPersonalNotifType(n.type)) return getPersonalNotificationCopy(n);
  if (n.type === 'match_set_won') {
    const setN = n.meta?.setN ?? '';
    const setScore = n.meta?.setScore ?? '';
    return {
      title: 'Set wygrany',
      body: `Set ${setN}: ${setScore} — wygrałeś/aś set!`,
      bannerHtml: `Set <strong>${escAttr(setN)}</strong> (${escAttr(setScore)}) — <strong>wygrany</strong>`,
    };
  }
  if (n.type === 'match_set_lost') {
    const setN = n.meta?.setN ?? '';
    const setScore = n.meta?.setScore ?? '';
    return {
      title: 'Set przegrany',
      body: `Set ${setN}: ${setScore} — przegrany set`,
      bannerHtml: `Set <strong>${escAttr(setN)}</strong> (${escAttr(setScore)}) — przegrany`,
    };
  }
  if (n.type === 'match_finished_won' || n.type === 'match_finished_lost') {
    const line = getMatchResultLine(n);
    const won = n.type === 'match_finished_won';
    const story = OWN_MATCH_STORY[n.type]?.[n.meta?.k];
    let lead = story ? story[(n.meta?.v || 0) % story.length] : (won ? 'Gratulacje!' : '');
    if (won && n.meta?.finally && (!n.meta?.k || n.meta.k === 'plain')) lead = 'Wreszcie wygrana!';
    let tail = '';
    if (won && n.meta?.streak >= 2) tail = `. To już ${n.meta.streak}. wygrana z rzędu! 🔥`;
    if (!won && n.meta?.streak >= 3) tail = `. Koniec serii ${n.meta.streak} wygranych.`;
    const title = won ? (n.meta?.k === 'comeback' ? 'Co za powrót!' : n.meta?.k === 'crush' ? 'Pokaz siły!' : 'Mecz wygrany!') : 'Mecz przegrany';
    const body = `${lead ? `${lead} ` : ''}${line}${tail}`;
    return { title, body, bannerHtml: `${lead ? `<strong>${escAttr(lead)}</strong> ` : ''}${escAttr(line)}${escAttr(tail)}` };
  }
  if (n.type === 'match_finished_draw') {
    const line = getMatchResultLine(n);
    return { title: 'Remis', body: line, bannerHtml: escAttr(line) };
  }
  if (n.type === 'achievement') {
    const team = n.meta?.teamId ? getTeam(n.meta.teamId) : null;
    const a = getAchievement(n.meta?.achId, !!n.meta?.teamId);
    const teamName = team ? getTeamDisplayLines(team).title : '';
    return {
      title: team ? 'Osiągnięcie drużyny!' : 'Nowe osiągnięcie!',
      body: a ? `${teamName ? `${teamName}: ` : ''}${a.icon} ${a.title} — ${a.desc}` : 'Zdobyto nową odznakę',
      bannerHtml: a ? `${teamName ? `${escAttr(teamName)}: ` : ''}${a.icon} <strong>${escAttr(a.title)}</strong> — ${escAttr(a.desc)}` : 'Nowa odznaka!',
    };
  }
  if (n.type === 'rank_up') {
    const { from, to, season } = n.meta || {};
    const title = to === 1 ? '👑 Prowadzisz w rankingu!' : '📈 Awans w rankingu';
    const body = `Jesteś teraz na ${to}. miejscu (wcześniej ${from}.) · sezon ${season}`;
    return { title, body, bannerHtml: `Jesteś teraz na <strong>${escAttr(to)}. miejscu</strong> (wcześniej ${escAttr(from)}.)` };
  }
  if (n.type === 'win_streak') {
    const streak = n.meta?.streak || 5;
    return {
      title: 'Seria zwycięstw!',
      body: `${streak} wygranych z rzędu — tak trzymaj!`,
      bannerHtml: `<strong>${streak}</strong> wygranych z rzędu — gratulacje!`,
    };
  }
  if (n.type === 'referee_request') {
    return {
      title: 'Prośba o sędziowanie',
      body: `${fromName} chce sędziować mecz`,
      bannerHtml: `<strong>${escAttr(fromName)}</strong> chce sędziować mecz`,
    };
  }
  if (n.type === 'referee_assigned') {
    return {
      title: 'Sędzia meczu',
      body: `${fromName} sędziuje Twój mecz`,
      bannerHtml: `<strong>${escAttr(fromName)}</strong> sędziuje Twój mecz`,
    };
  }
  if (n.type === 'referee_approved') {
    return {
      title: 'Sędziowanie zaakceptowane',
      body: 'Uczestnicy zaakceptowali Twoją prośbę o sędziowanie',
      bannerHtml: 'Prośba o <strong>sędziowanie zaakceptowana</strong>',
    };
  }
  if (n.type === 'referee_rejected') {
    return {
      title: 'Sędziowanie odrzucone',
      body: 'Prośba o sędziowanie została odrzucona',
      bannerHtml: 'Prośba o <strong>sędziowanie odrzucona</strong>',
    };
  }
  if (n.type === 'league_invite') {
    return {
      title: 'Zaproszenie do ligi',
      body: `${fromName} zaprasza do ligi`,
      bannerHtml: `<strong>${escAttr(fromName)}</strong> zaprasza do ligi`,
    };
  }
  return {
    title: 'Zaproszenie do gry',
    body: `${fromName} zaprasza do gry${whenSuffix}${venueSuffix}`,
    bannerHtml: `<strong>${escAttr(fromName)}</strong> zaprasza do gry · ${escAttr(when)} · ${escAttr(venue)}`,
  };
}

async function dispatchPlanPush(playerIds, payload) {
  if (!playerIds?.length || typeof BadmintonPush === 'undefined') return { sent: 0 };
  if (typeof BadmintonCloud !== 'undefined' && BadmintonCloud.flushLeaguePush) {
    await BadmintonCloud.flushLeaguePush().catch(() => {});
    await new Promise(r => setTimeout(r, 400));
  }
  return BadmintonPush.sendWebPush(playerIds, payload);
}

function isPushDeliveryOn() {
  return !!userSession.notifications && normalizeNotificationPrefs(userSession.notificationPrefs).push !== false;
}

async function showLocalPlanPush(notif) {
  if (!userSession.notifications || !userSession.loggedIn) return;
  if (!isPushDeliveryOn()) return;
  if (!shouldDeliverNotificationToPlayer(notif.type, notif.playerId)) return;
  if (notif.type === 'personal_sent') return; // tylko w centrum, bez dźwięku na telefonie
  if (typeof BadmintonPush === 'undefined') return;
  if (Notification.permission !== 'granted') return;
  if (BadmintonPush.wasShown(notif.id)) return;
  const copy = getPlanNotificationCopy(notif);
  await BadmintonPush.showViaServiceWorker(copy.title, copy.body, buildNotifPushData(notif));
}

function canSendWebPushHere() {
  return typeof BadmintonCloud !== 'undefined' && BadmintonCloud.isConfigured() && !!BadmintonCloud.getUser();
}

const PUSH_RELAY_MAX_AGE_MS = 15 * 60 * 1000;
let pushRelayTimer = null;

/** v363: przekazanie na telefon powiadomień zapisanych przez sędziego-gościa (bez konta nie może wysłać push). */
function relayPendingGuestPushes() {
  if (!canSendWebPushHere()) return;
  const now = Date.now();
  if (!planNotifications.some(n => n.pushPending && !n.pushRelayedAt && now - (n.createdAt || 0) < PUSH_RELAY_MAX_AGE_MS)) return;
  clearTimeout(pushRelayTimer);
  // losowe opóźnienie — mniejsza szansa, że dwa telefony wyślą to samo (telefon i tak scala po tagu)
  pushRelayTimer = setTimeout(() => {
    const t = Date.now();
    let changed = false;
    planNotifications.forEach(n => {
      if (!n.pushPending || n.pushRelayedAt) return;
      n.pushRelayedAt = t;
      changed = true;
      if (t - (n.createdAt || 0) >= PUSH_RELAY_MAX_AGE_MS) return;
      if (isNotifRead(n) || n.deletedAt) return;
      const copy = getPlanNotificationCopy(n);
      void BadmintonPush?.sendWebPush?.([n.playerId], {
        title: copy.title,
        body: copy.body,
        data: buildNotifPushData(n),
      });
    });
    if (changed) saveState({ immediatePush: true });
  }, 400 + Math.floor(Math.random() * 2500));
}

function processIncomingPlanNotifications() {
  relayPendingGuestPushes();
  const pid = userSession.playerId;
  if (pid == null) return; // v357: w aplikacji zawsze — przełącznik dotyczy tylko telefonu
  const now = Date.now();
  planNotifications
    .filter(n => planPlayerIdEq(n.playerId, pid) && !isNotifRead(n) && !n.deletedAt)
    .filter(n => shouldDeliverNotificationToPlayer(n.type, pid))
    .forEach(n => {
      void showLocalPlanPush(n);
      if (now - (n.createdAt || 0) < 90000) showNotifFloatingBanner(n);
    });
  updateHeaderNotifBtn();
}

function registerPushSubscriptionToLeague(subscription) {
  const pid = userSession.playerId;
  if (pid == null || !subscription?.endpoint) return;
  pushSubscriptions[String(pid)] = { subscription, updatedAt: Date.now() };
}

function removePushSubscriptionFromLeague() {
  const pid = userSession.playerId;
  if (pid == null) return;
  delete pushSubscriptions[String(pid)];
}

async function refreshPushSubscriptionIfEnabled() {
  if (!userSession.notifications || !hasAuthAccount()) return;
  if (!isPushDeliveryOn()) return;
  if (typeof BadmintonPush === 'undefined' || !BadmintonPush.isSupported()) return;
  if (Notification.permission !== 'granted') return;
  const sub = await BadmintonPush.subscribePush();
  if (sub) registerPushSubscriptionToLeague(sub);
}

async function enableAppNotifications() {
  if (typeof BadmintonPush === 'undefined' || !BadmintonPush.isSupported()) {
    showToast('Powiadomienia nie są obsługiwane w tej przeglądarce', 'warn');
    return false;
  }
  const perm = await BadmintonPush.requestPermission();
  if (perm !== 'granted') {
    showToast('Brak uprawnień do powiadomień — włącz je w ustawieniach telefonu', 'warn');
    return false;
  }
  const sub = (window.APP_CONFIG?.vapidPublicKey)
    ? await BadmintonPush.subscribePush({ force: true })
    : null;
  if (window.APP_CONFIG?.vapidPublicKey && !sub) {
    showToast('Nie udało się włączyć powiadomień push', 'warn');
    return false;
  }
  if (sub) registerPushSubscriptionToLeague(sub);
  userSession.notifications = true;
  userSession.notificationPrefs = normalizeNotificationPrefs(userSession.notificationPrefs);
  syncNotificationPrefsToPlayer();
  saveState({ immediatePush: true });
  showToast('Powiadomienia włączone', 'success');
  return true;
}

/** v356: powiadomienia tylko w aplikacji — bez zgody systemu i bez push. */
function enableInAppNotificationsOnly() {
  userSession.notifications = true;
  userSession.notificationPrefs = { ...normalizeNotificationPrefs(userSession.notificationPrefs), push: false };
  syncNotificationPrefsToPlayer();
  saveState({ immediatePush: true });
}

async function setPushDelivery(on) {
  const prefs = normalizeNotificationPrefs(userSession.notificationPrefs);
  if (on) {
    const allOn = Object.fromEntries(NOTIFICATION_PREF_GROUPS.map(g => [g.key, true]));
    userSession.notificationPrefs = { ...prefs, ...allOn, push: true };
    notifManageOpen = null;
    const ok = await enableAppNotifications();
    if (!ok) {
      userSession.notificationPrefs = { ...normalizeNotificationPrefs(userSession.notificationPrefs), push: false };
      syncNotificationPrefsToPlayer();
      saveState();
    }
    return ok;
  }
  userSession.notificationPrefs = { ...prefs, push: false };
  if (typeof BadmintonPush !== 'undefined') await BadmintonPush.unsubscribePush().catch(() => {});
  removePushSubscriptionFromLeague();
  syncNotificationPrefsToPlayer();
  saveState({ immediatePush: true });
  showToast('Tylko w aplikacji', 'info');
  return true;
}

async function disableAppNotifications() {
  userSession.notifications = false;
  notifManageOpen = null;
  if (typeof BadmintonPush !== 'undefined') {
    await BadmintonPush.unsubscribePush().catch(() => {});
  }
  removePushSubscriptionFromLeague();
  saveState();
}

function notifyOrganizerPlanJoin(session, joinPlayerId) {
  const organizerId = session.createdByPlayerId;
  if (organizerId == null || planPlayerIdEq(joinPlayerId, organizerId)) return;
  queueLeagueNotification({
    playerIds: [organizerId],
    type: 'join',
    sessionId: session.id,
    token: session.token,
    fromPlayerId: joinPlayerId,
    joinPlayerId,
    dedupeKey: `plan-join-${session.id}-${joinPlayerId}`,
  });
}

function nextPlanNotificationId() {
  return planNotifications.reduce((max, n) => Math.max(max, n.id || 0), 0) + 1;
}

function getUnreadPlanNotifications() {
  const pid = userSession.playerId;
  if (pid == null) return [];
  return planNotifications
    .filter(n => planPlayerIdEq(n.playerId, pid) && !isNotifRead(n))
    .filter(isPlanNotificationVisible)
    .filter(n => shouldDeliverNotificationToPlayer(n.type, pid))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

function isPlanNotificationVisible(n) {
  if (!n || n.deletedAt) return false;
  if (n.type === 'match_set_won' || n.type === 'match_set_lost') return false;
  if (n.type !== 'league_invite' && !n.matchId) {
    const session = findPlannedSessionByToken(n.token) || getPlannedSession(n.sessionId);
    if (session && (session.status === 'deleted' || session.status === 'cancelled') && n.type !== 'plan_cancelled') return false;
  }
  return true;
}

function getPlanNotificationsForInbox() {
  const pid = userSession.playerId;
  if (pid == null) return [];
  return planNotifications
    .filter(n => planPlayerIdEq(n.playerId, pid))
    .filter(isPlanNotificationVisible)
    .filter(n => shouldDeliverNotificationToPlayer(n.type, pid))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, 80);
}

function getPlanNotificationIcon(type) {
  if (type === 'invite' || type === 'league_invite') return INVITE_PLUS_ICON;
  if (type === 'join' || type === 'plan_assigned' || type === 'plan_leave' || type === 'plan_decline') return HEADER_USER_ICON;
  if (type === 'plan_info') return NOTE_ICON;
  if (isPersonalNotifType(type)) return HEART_ICON;
  if (type === 'plan_reminder_24h' || type === 'plan_reminder_2h') return CLOCK_ICON;
  if (type === 'plan_updated') return EDIT_ICON;
  if (type === 'plan_cancelled') return TRASH_ICON;
  if (type === 'plan_started') {
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12h8M12 8v8"/></svg>';
  }
  if (type === 'rank_up') {
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>';
  }
  if (type === 'match_finished_won' || type === 'win_streak' || type === 'achievement') {
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 01-10 0V4zM5 5H3v1a3 3 0 003 3M19 5h2v1a3 3 0 01-3 3"/></svg>';
  }
  if (type === 'match_finished_lost' || type === 'match_finished_draw') {
    return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14M12 5l7 7-7 7"/></svg>';
  }
  if (type === 'referee_request' || type === 'referee_assigned' || type === 'referee_approved' || type === 'referee_rejected') {
    return WHISTLE_ICON;
  }
  return BELL_ICON;
}

const GOLD_NOTIF_TYPES = ['match_finished_won', 'achievement', 'win_streak', 'rank_up'];

function formatNotifRelativeTime(ts) {
  if (!ts) return '';
  const diff = Date.now() - ts;
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'teraz';
  if (min < 60) return `${min} min temu`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} godz. temu`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'wczoraj';
  if (d < 7) return `${d} dni temu`;
  return formatDate(new Date(ts).toISOString().slice(0, 10));
}

function markAllPlanNotificationsRead() {
  setPlanNotificationsRead(getUnreadPlanNotifications().map(n => n.id), true);
}

/** v375: oznacz wybrane jako przeczytane albo z powrotem jako nowe. */
function setPlanNotificationsRead(ids, read) {
  const pid = userSession.playerId;
  if (pid == null || !ids.length) return;
  const idSet = new Set(ids.map(Number));
  const now = Date.now();
  let changed = false;
  planNotifications.forEach(n => {
    if (!planPlayerIdEq(n.playerId, pid) || !idSet.has(Number(n.id)) || isNotifRead(n) === read) return;
    if (read) n.readAt = now;
    else n.unreadAt = now;
    changed = true;
  });
  if (changed) saveState({ immediatePush: true });
}

function closeNotifCenter() {
  notifCenterOpen = false;
  exitNotifListSelectMode();
}

function enterNotifListSelectMode(notifId) {
  notifListSelectMode = true;
  notifListSelectedIds = new Set(notifId == null ? [] : [Number(notifId)]);
  if (navigator.vibrate) navigator.vibrate(12);
}

function exitNotifListSelectMode() {
  notifListSelectMode = false;
  notifListSelectedIds.clear();
}

function toggleNotifListSelection(notifId) {
  const id = Number(notifId);
  if (notifListSelectedIds.has(id)) notifListSelectedIds.delete(id);
  else notifListSelectedIds.add(id);
}

function selectAllNotifListItems() {
  notifListSelectedIds = new Set(getPlanNotificationsForInbox().map(n => Number(n.id)));
}

function areAllNotifListItemsSelected() {
  const items = getPlanNotificationsForInbox();
  if (!items.length) return true;
  return items.every(n => notifListSelectedIds.has(Number(n.id)));
}

function refreshNotifCenterUi() {
  mountNotifCenterPanel();
  updateHeaderNotifBtn();
}

function deletePlanNotificationsByIds(ids) {
  const pid = userSession.playerId;
  if (pid == null) return;
  const idSet = new Set(ids.map(id => Number(id)));
  const now = Date.now();
  let changed = false;
  // v375: znacznik zamiast wycięcia — inaczej powiadomienie wracało z chmury przy scaleniu
  planNotifications.forEach(n => {
    if (!planPlayerIdEq(n.playerId, pid) || !idSet.has(Number(n.id)) || n.deletedAt) return;
    n.deletedAt = now;
    changed = true;
  });
  if (!changed) return;
  saveState({ immediatePush: true });
  exitNotifListSelectMode();
}

function dismissNotifFloat() {
  clearTimeout(notifFloatTimer);
  notifFloatTimer = null;
  const el = document.getElementById('notif-float');
  if (!el) return;
  el.classList.remove('notif-float--visible');
  setTimeout(() => el.remove(), 280);
}

function showNotifFloatingBanner(notif) {
  if (!notif || !isPlanNotificationVisible(notif)) return;
  if (notifFloatShownIds.has(notif.id)) return;
  notifFloatShownIds.add(notif.id);
  const copy = getPlanNotificationCopy(notif);
  dismissNotifFloat();
  const el = document.createElement('button');
  el.id = 'notif-float';
  el.type = 'button';
  el.className = `notif-float${GOLD_NOTIF_TYPES.includes(notif.type) ? ' notif-float--gold' : ''}`;
  el.dataset.action = 'open-notif-float';
  el.dataset.notifId = String(notif.id);
  el.innerHTML = `
    <span class="notif-float__icon notif-center__item-icon notif-center__item-icon--${escAttr(notif.type)}">${getPlanNotificationIcon(notif.type)}</span>
    <span class="notif-float__body">
      <span class="notif-float__title">${escAttr(copy.title)}</span>
      <span class="notif-float__text">${copy.bannerHtml}</span>
    </span>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('notif-float--visible'));
  notifFloatTimer = setTimeout(dismissNotifFloat, 4000);
}

/** v375: koperta — zamknięta (nowe) / otwarta (przeczytane); klapka obraca się przy kliknięciu. */
function renderEnvelopeIcon(open) {
  return `<svg class="env-icon${open ? ' env-icon--open' : ''}" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="9" width="18" height="11" rx="2"/><path class="env-icon__flap" d="M3.6 9.6L12 15.2l8.4-5.6"/></svg>`;
}

const CHECK_SMALL_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>';

const NOTIF_SELECT_ICON = '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><path d="M8 12.5l3 3 5-6"/></svg>';

function renderNotifTool(action, icon, label, { disabled = false, cls = '' } = {}) {
  return `<button type="button" class="notif-tool${cls}" data-action="${action}"${disabled ? ' disabled' : ''}>${icon}<span>${label}</span></button>`;
}

/** v396: bez kółek — zaznaczone mają zieloną obwódkę; „Zaznacz wszystkie” jako zwykły przycisk. */
function renderSelectAllBar(action, all, count) {
  return `
      <div class="notif-select-bar select-bar--plain" role="toolbar">
        <span class="select-bar__count">${count} ${plCountLabel(count, { one: 'zaznaczone', few: 'zaznaczone', many: 'zaznaczonych' })}</span>
        <button type="button" class="select-bar__all" data-action="${action}" aria-pressed="${all ? 'true' : 'false'}">${all ? 'Odznacz wszystkie' : 'Zaznacz wszystkie'}</button>
      </div>`;
}

const SELECT_CANCEL_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

function renderNotifListSelectBar() {
  const items = getPlanNotificationsForInbox();
  const all = items.length && items.every(x => notifListSelectedIds.has(Number(x.id)));
  return renderSelectAllBar('notif-list-select-all', all, notifListSelectedIds.size);
}

/** v384: akcje zaznaczenia na dole — przyciski jak przy zaznaczaniu meczów i planów. */
function renderNotifListSelectActions() {
  const items = getPlanNotificationsForInbox();
  const n = notifListSelectedIds.size;
  const picked = items.filter(x => notifListSelectedIds.has(Number(x.id)));
  const toRead = picked.some(x => !isNotifRead(x));
  const readAction = toRead || !picked.length ? 'notif-list-mark-read' : 'notif-list-mark-unread';
  return `
      <div class="notif-select-actions" role="toolbar" aria-label="Akcje dla zaznaczonych">
        <div class="shot-tools">
          ${renderNotifTool('notif-list-select-cancel', SELECT_CANCEL_ICON, 'Anuluj', { cls: ' notif-tool--muted' })}
          ${renderNotifTool(readAction, renderEnvelopeIcon(readAction !== 'notif-list-mark-read'), readAction === 'notif-list-mark-read' ? 'Przeczytane' : 'Nieprzeczytane', { disabled: !n })}
          ${renderNotifTool('notif-list-select-delete', TRASH_ICON.replace('width="18" height="18"', 'width="22" height="22"'), 'Usuń', { disabled: !n, cls: ' notif-tool--danger' })}
        </div>
      </div>`;
}

function renderNotifCenterPanel() {
  const items = getPlanNotificationsForInbox();
  const unread = getUnreadPlanNotifications().length;
  const listHtml = items.length
    ? items.map(n => {
      const copy = getPlanNotificationCopy(n);
      const read = isNotifRead(n);
      const selected = notifListSelectMode && notifListSelectedIds.has(Number(n.id));
      const personal = isPersonalNotifType(n.type);
      const gold = GOLD_NOTIF_TYPES.includes(n.type);
      return `<button type="button" class="notif-center__item${read ? ' notif-center__item--read' : ''}${personal ? ' notif-center__item--personal' : ''}${gold ? ' notif-center__item--gold' : ''}${selected ? ' notif-center__item--selected' : ''}${notifListSelectMode ? ' notif-center__item--selectable' : ''}" data-action="${notifListSelectMode ? 'toggle-notif-select' : 'open-plan-notification'}" data-notif-id="${n.id}">
        <span class="notif-center__item-icon notif-center__item-icon--${escAttr(n.type)}">${getPlanNotificationIcon(n.type)}</span>
        <span class="notif-center__item-body">
          <span class="notif-center__item-title">${escAttr(copy.title)}</span>
          <span class="notif-center__item-text">${copy.bannerHtml}</span>
          <span class="notif-center__item-time">${formatNotifRelativeTime(n.createdAt)}</span>
        </span>
        ${!notifListSelectMode && isPersonalNotifType(n.type) && planPlayerIdEq(n.playerId, userSession.playerId) ? renderNotifReactions(n) : ''}
        ${read || notifListSelectMode ? '' : '<span class="notif-center__dot" aria-label="Nowe"></span>'}
      </button>`;
    }).join('')
    : '<p class="match-detail__empty notif-center__empty">Brak powiadomień</p>';
  const bar = !items.length ? '' : notifListSelectMode ? renderNotifListSelectBar() : `
      <div class="notif-center-panel__bar">
        <span class="notif-center-panel__count">${unread ? `${unread} ${plCountLabel(unread, { one: 'nowe', few: 'nowe', many: 'nowych' })}` : 'Wszystkie przeczytane'}</span>
        <div class="notif-select-bar__tools">
          ${renderNotifTool('mark-all-notifications-read', renderEnvelopeIcon(false), 'Przeczytane', { disabled: !unread })}
          ${renderNotifTool('notif-list-clear', TRASH_ICON, 'Wyczyść', { cls: ' notif-tool--danger' })}
        </div>
      </div>`;
  return `
    <div class="notif-center-backdrop" data-action="close-notif-center"></div>
    <div class="notif-center-panel${notifListSelectMode ? ' notif-center-panel--select-mode' : ''}" role="dialog" aria-label="Powiadomienia">
      <div class="notif-center-panel__head">
        <h2 class="notif-center-panel__title">Powiadomienia</h2>
        <div class="notif-center-panel__actions">
          ${notifListSelectMode ? '' : '<button type="button" class="icon-btn" data-action="close-notif-center" aria-label="Zamknij"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>'}
        </div>
      </div>
      ${bar}
      <div class="notif-center-panel__list">${listHtml}</div>
      ${notifListSelectMode && items.length ? renderNotifListSelectActions() : ''}
    </div>`;
}

/** Koperta rusza klapką, potem akcja (jak kłódka w panelu admina). */
function runEnvelopeAction(btn, fn) {
  const icon = btn.querySelector('.env-icon');
  if (!icon) { fn(); return; }
  btn.disabled = true;
  icon.classList.toggle('env-icon--open');
  setTimeout(fn, 280);
}

function handleNotifUiClick(e) {
  const react = e.target.closest('[data-action="notif-react"]');
  if (react) {
    e.stopPropagation();
    if (sendPersonalReaction(react.dataset.notifId, react.dataset.react)) refreshNotifCenterUi();
    return;
  }
  if (e.target.closest('[data-action="open-notif-float"]')) {
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    const btn = e.target.closest('[data-action="open-notif-float"]');
    const id = parseInt(btn.dataset.notifId, 10);
    dismissNotifFloat();
    if (!isNaN(id)) openPlanNotification(id);
    return;
  }

  if (e.target.closest('[data-action="close-notif-center"]')) {
    closeNotifCenter();
    refreshNotifCenterUi();
    return;
  }

  if (!notifCenterOpen) return;

  if (e.target.closest('[data-action="notif-list-select-cancel"]')) {
    exitNotifListSelectMode();
    refreshNotifCenterUi();
    return;
  }

  if (e.target.closest('[data-action="notif-list-select-all"]')) {
    if (areAllNotifListItemsSelected()) notifListSelectedIds.clear();
    else selectAllNotifListItems();
    refreshNotifCenterUi();
    return;
  }

  if (e.target.closest('[data-action="notif-list-select-start"]')) {
    enterNotifListSelectMode(null);
    refreshNotifCenterUi();
    return;
  }

  // „Wyczyść” = zaznacz wszystkie; usunięcie dopiero koszem, żeby nie skasować przez pomyłkę
  if (e.target.closest('[data-action="notif-list-clear"]')) {
    enterNotifListSelectMode(null);
    selectAllNotifListItems();
    refreshNotifCenterUi();
    return;
  }

  const readBtn = e.target.closest('[data-action="notif-list-mark-read"], [data-action="notif-list-mark-unread"]');
  if (readBtn) {
    if (readBtn.disabled) return;
    const read = readBtn.dataset.action === 'notif-list-mark-read';
    runEnvelopeAction(readBtn, () => {
      setPlanNotificationsRead([...notifListSelectedIds], read);
      exitNotifListSelectMode();
      refreshNotifCenterUi();
    });
    return;
  }

  if (e.target.closest('[data-action="notif-list-select-delete"]')) {
    if (!notifListSelectedIds.size) return;
    const n = notifListSelectedIds.size;
    deletePlanNotificationsByIds([...notifListSelectedIds]);
    showToast(`Usunięto ${n} ${plCountLabel(n, { one: 'powiadomienie', few: 'powiadomienia', many: 'powiadomień' })}`, 'success');
    refreshNotifCenterUi();
    return;
  }

  if (e.target.closest('[data-action="toggle-notif-select"]')) {
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    const id = parseInt(e.target.closest('[data-action="toggle-notif-select"]').dataset.notifId, 10);
    if (!isNaN(id)) {
      toggleNotifListSelection(id);
      refreshNotifCenterUi();
    }
    return;
  }

  const markAll = e.target.closest('[data-action="mark-all-notifications-read"]');
  if (markAll) {
    if (markAll.disabled) return;
    runEnvelopeAction(markAll, () => {
      markAllPlanNotificationsRead();
      refreshNotifCenterUi();
    });
    return;
  }

  if (e.target.closest('[data-action="open-plan-notification"]')) {
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    const id = parseInt(e.target.closest('[data-action="open-plan-notification"]').dataset.notifId, 10);
    if (!isNaN(id)) openPlanNotification(id);
  }
}

function mountNotifCenterPanel() {
  syncNotifReactWindow();
  const existing = document.getElementById('notif-center-root');
  if (!notifCenterOpen) {
    existing?.remove();
    return;
  }
  const listScrollTop = existing?.querySelector('.notif-center-panel__list')?.scrollTop ?? 0;
  if (existing) {
    existing.innerHTML = renderNotifCenterPanel();
    const listEl = existing.querySelector('.notif-center-panel__list');
    if (listEl) listEl.scrollTop = listScrollTop;
    return;
  }
  const root = document.createElement('div');
  root.id = 'notif-center-root';
  root.className = 'notif-center-root';
  root.innerHTML = renderNotifCenterPanel();
  document.getElementById('app')?.appendChild(root);
}

function updateHeaderNotifBtn() {
  updateShotBtn();
  if (!notifCenterBtn) return;
  const show = userSession.loggedIn && hasAuthAccount() && !isSpectatorReadOnly()
    && !(needsWelcomeScreen() && !rolePickerOpen && !isWatchFlowActive());
  notifCenterBtn.hidden = !show;
  if (!show) {
    closeNotifCenter();
    document.getElementById('notif-center-root')?.remove();
    return;
  }
  notifCenterBtn.classList.toggle('top-bar__notif-btn--active', notifCenterOpen);
  const unread = getUnreadPlanNotifications().length;
  if (notifCenterBadge) {
    if (unread > 0) {
      notifCenterBadge.hidden = false;
      notifCenterBadge.textContent = unread > 99 ? '99+' : String(unread);
    } else {
      notifCenterBadge.hidden = true;
    }
  }
}

function getPlanInAppInviteCandidates(session) {
  if (!session) return [];
  return players
    .filter(p => !p.isGuest)
    .filter(p => !planPlayerIdEq(p.id, session.createdByPlayerId))
    .filter(p => !planPlayerIdEq(p.id, userSession.playerId))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'pl'));
}

function sendPlanInAppInvites(session, playerIds) {
  if (!session || !canManagePlannedSession(session)) return 0;
  const fromId = userSession.playerId;
  const invited = [];
  playerIds.forEach(rawId => {
    const pid = Number(rawId);
    if (Number.isNaN(pid) || planPlayerIdEq(pid, fromId)) return;
    const p = getPlayer(pid);
    if (!p || p.isGuest) return;
    const dup = planNotifications.some(n =>
      !isNotifRead(n) && planPlayerIdEq(n.playerId, pid) && Number(n.sessionId) === Number(session.id) && n.type === 'invite',
    );
    if (dup) return;
    invited.push(pid);
  });
  if (!invited.length) return 0;
  return queueLeagueNotification({
    playerIds: invited,
    type: 'invite',
    sessionId: session.id,
    token: session.token,
    fromPlayerId: fromId,
    dedupeKey: `plan-invite-${session.id}`,
  });
}

function getLeagueInAppInviteCandidates() {
  return players
    .filter(p => !p.isGuest)
    .filter(p => !planPlayerIdEq(p.id, userSession.playerId))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'pl'));
}

function sendLeagueInAppInvites(playerIds) {
  if (!hasAuthAccount()) return 0;
  const fromId = userSession.playerId;
  const token = createSignupInvite();
  const invited = [];
  playerIds.forEach(rawId => {
    const pid = Number(rawId);
    if (Number.isNaN(pid) || planPlayerIdEq(pid, fromId)) return;
    const p = getPlayer(pid);
    if (!p || p.isGuest) return;
    const dup = planNotifications.some(n =>
      !isNotifRead(n) && planPlayerIdEq(n.playerId, pid) && n.type === 'league_invite' && n.joinToken === token,
    );
    if (dup) return;
    invited.push(pid);
  });
  if (!invited.length) return 0;
  return queueLeagueNotification({
    playerIds: invited,
    type: 'league_invite',
    joinToken: token,
    fromPlayerId: fromId,
    dedupeKey: `league-invite-${token}`,
  });
}

let pendingNotifScroll = null;

/** v384: przewiń do miejsca z powiadomienia i podświetl je (konkretna odznaka albo miejsce w rankingu). */
function focusNotifTarget({ sel, achId }) {
  const card = document.querySelector(sel);
  if (!card) return;
  let el = card;
  const tile = achId ? card.querySelector(`[data-ach-id="${achId}"]`) : null;
  if (tile) {
    const pages = card.querySelector('.achievements-pages');
    const page = tile.closest('.achievements-page');
    if (pages && page) pages.scrollLeft = [...pages.children].indexOf(page) * pages.clientWidth;
    el = tile;
  }
  card.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.add('notif-focus');
  setTimeout(() => el.classList.remove('notif-focus'), 3200);
}

function openPlanNotification(notifId) {
  const n = planNotifications.find(x => Number(x.id) === Number(notifId));
  if (!n || n.deletedAt) return false;
  if (!isNotifRead(n)) n.readAt = Date.now();
  if (canReactNotif(n)) n.reactClosedAt = Date.now();
  notifCenterOpen = false;
  profileOpen = false;
  setPlayOpen = false;
  setDetailN = null;
  exitNotifListSelectMode();
  planInviteMenuSessionId = null;
  planInAppInviteSessionId = null;
  planInAppInviteSelected = [];
  leagueInAppInviteOpen = false;
  leagueInAppInviteSelected = [];

  if (n.type === 'league_invite' && n.joinToken) {
    inviteStoreSet(PENDING_JOIN_KEY, JSON.stringify({ token: n.joinToken }));
    inviteAuthMode = 'signup';
    profileAuthMode = 'register';
    currentTab = hasAuthAccount() ? 'profile' : 'welcome';
    openMatchId = null;
    openPlannedSessionId = null;
  } else if (n.type === 'achievement' || n.type === 'personal_achievement') {
    // v375: osiągnięcie → profil zawodnika (albo drużyny) przewinięty do odznak
    const team = n.meta?.teamId ? getTeam(n.meta.teamId) : null;
    currentTab = 'players';
    openMatchId = null;
    openPlannedSessionId = null;
    playersRosterTab = team ? 'teams' : 'players';
    openTeamId = team ? team.id : null;
    openPlayerId = team ? null : Number(n.type === 'personal_achievement' ? n.fromPlayerId : n.playerId);
    pendingNotifScroll = { sel: '.achievements-card', achId: n.meta?.achId };
  } else if (n.type === 'rank_up') {
    currentTab = 'players';
    openMatchId = null;
    openPlannedSessionId = null;
    playersRosterTab = 'players';
    openTeamId = null;
    openPlayerId = Number(n.playerId);
    if (n.meta?.season) statsSeason = Number(n.meta.season) === currentSeasonYear() ? null : Number(n.meta.season);
    pendingNotifScroll = { sel: '#rank-card' };
  } else if (n.matchId) {
    currentTab = 'matches';
    matchesRosterTab = 'matches';
    openMatchId = n.matchId;
    openPlannedSessionId = null;
    const m = matches.find(x => Number(x.id) === Number(n.matchId));
    if (!m) showToast('Ten mecz został usunięty', 'info');
    // set wygrany / przegrany → od razu ten set
    const setN = Number(n.meta?.n);
    if (m && /^personal_set_/.test(n.type) && m.sets?.some(s => s.n === setN && s.status === 'finished')) openFinishedSetDetail(setN, m);
  } else {
    currentTab = 'matches';
    matchesRosterTab = 'planning';
    openMatchId = null;
    const session = findPlannedSessionByToken(n.token) || getPlannedSession(n.sessionId);
    openPlannedSessionId = session && isPlanOpen(session) ? session.id : null;
    if (session && !isPlanOpen(session)) showToast('Ta gra już się odbyła', 'info');
  }
  saveState();
  render();
  if (pendingNotifScroll) {
    const target = pendingNotifScroll;
    pendingNotifScroll = null;
    setTimeout(() => focusNotifTarget(target), 250);
  }
  return true;
}

/** v375: push na telefonie → `?notif=ID` (albo wiadomość z service workera). Czekamy, aż powiadomienie przyjdzie z chmury. */
const PENDING_NOTIF_KEY = 'badminton-pending-notif';

function parseNotifFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const id = parseInt(params.get('notif') || '', 10);
  if (!id) return;
  const react = params.get('react') || (params.get('heart') === '1' ? 'heart' : '');
  if (react) {
    try { sessionStorage.setItem(PENDING_HEART_KEY, `${id}:${react}`); } catch (_) {}
  }
  try { sessionStorage.setItem(PENDING_NOTIF_KEY, JSON.stringify({ id, at: Date.now() })); } catch (_) {}
  const url = new URL(window.location.href);
  url.searchParams.delete('notif');
  url.searchParams.delete('heart');
  url.searchParams.delete('react');
  window.history.replaceState({}, document.title, url.pathname + url.search);
}

const PENDING_HEART_KEY = 'badminton-pending-heart';

function resolvePendingHeart() {
  const [rawId, kind = 'heart'] = String(sessionStorage.getItem(PENDING_HEART_KEY) || '').split(':');
  const id = Number(rawId || 0);
  if (!id || !userSession.loggedIn || userSession.playerId == null) return;
  if (!planNotifications.some(x => Number(x.id) === id)) return;
  sessionStorage.removeItem(PENDING_HEART_KEY);
  if (!sendPersonalReaction(id, kind)) showToast('Reakcja na to powiadomienie została już wysłana albo minęła', 'info');
  render();
}

function resolvePendingNotifOpen() {
  resolvePendingHeart();
  let p = null;
  try { p = JSON.parse(sessionStorage.getItem(PENDING_NOTIF_KEY) || 'null'); } catch (_) {}
  if (!p) return;
  if (Date.now() - p.at > 60000) { sessionStorage.removeItem(PENDING_NOTIF_KEY); return; }
  if (!userSession.loggedIn || userSession.playerId == null) return;
  if (openPlanNotification(p.id)) sessionStorage.removeItem(PENDING_NOTIF_KEY);
}

navigator.serviceWorker?.addEventListener('message', e => {
  if ((e.data?.type === 'heart-notif' || e.data?.type === 'react-notif') && e.data.notifId) {
    try { sessionStorage.setItem(PENDING_HEART_KEY, `${e.data.notifId}:${e.data.react || 'heart'}`); } catch (_) {}
    resolvePendingHeart();
    return;
  }
  if (e.data?.type !== 'open-notif' || !e.data.notifId) return;
  try { sessionStorage.setItem(PENDING_NOTIF_KEY, JSON.stringify({ id: Number(e.data.notifId), at: Date.now() })); } catch (_) {}
  resolvePendingNotifOpen();
});

function resolvePendingPlanAfterAuth() {
  const pending = getPendingPlanInvite();
  if (!pending?.token || !hasAuthAccount()) return false;
  const session = findPlannedSessionByToken(pending.token);
  inviteStoreRemove(PENDING_PLAN_KEY);
  if (inviteAuthMode === 'plan') inviteAuthMode = null;
  if (!session || session.status === 'cancelled' || session.status === 'deleted') {
    showToast('Nie znaleziono planowanego spotkania', 'warn');
    return false;
  }
  currentTab = 'matches';
  matchesRosterTab = 'planning';
  openMatchId = null;
  openPlannedSessionId = session.id;
  joinPlanFromLink(session);
  saveState();
  return true;
}

function resolvePendingPlanOnBoot() {
  const pending = getPendingPlanInvite();
  if (!pending?.token || !userSession.loggedIn || !hasAuthAccount()) return;
  resolvePendingPlanAfterAuth();
}

function softUpdatePlanningList() {
  const activeList = document.querySelector('.matches-page .plan-list--active');
  if (!activeList || matchesRosterTab !== 'planning' || openPlannedSessionId) return false;
  activeList.innerHTML = renderPlanningListHtml();
  return true;
}

function softUpdatePlannedSessionDetail(sessionId) {
  if (planEditOpen || planAssignPicker || planInAppInviteSessionId || leagueInAppInviteOpen) return false;
  const session = getPlannedSession(sessionId);
  const el = document.querySelector('.plan-detail');
  if (!session || !el || Number(openPlannedSessionId) !== Number(sessionId)) return false;
  // v365: nie przerywaj wpisywania numeru kortu / informacji
  if (document.activeElement?.dataset?.planField && el.contains(document.activeElement)) return true;
  el.outerHTML = renderPlannedSessionDetail(session);
  return true;
}

function renderMatchesRosterTabs() {
  return `
    <div class="roster-tabs" role="tablist">
      <button class="roster-tabs__btn${matchesRosterTab === 'matches' ? ' roster-tabs__btn--active' : ''}" data-action="matches-roster-tab" data-roster-tab="matches" type="button" role="tab" aria-selected="${matchesRosterTab === 'matches' ? 'true' : 'false'}">Mecze</button>
      <button class="roster-tabs__btn${matchesRosterTab === 'planning' ? ' roster-tabs__btn--active' : ''}" data-action="matches-roster-tab" data-roster-tab="planning" type="button" role="tab" aria-selected="${matchesRosterTab === 'planning' ? 'true' : 'false'}">Zaplanowane</button>
    </div>`;
}

function renderPlanField({ id, label, type, value, icon, error = '' }) {
  return `
    <label class="profile-card__label" for="${id}">${label}</label>
    <div class="plan-field">
      <span class="plan-field__icon" aria-hidden="true">${icon}</span>
      <input class="plan-field__input" type="${type}" id="${id}" value="${escAttr(value)}">
    </div>
    ${error ? `<p class="new-match__error">${escAttr(error)}</p>` : ''}`;
}

/** v345: data w planowaniu — nasz kalendarz; przeszłość wyszarzona, bez cofania przed bieżący miesiąc. */
function renderPlanDateField({ id, label, value, error = '', openMonth = '' }) {
  const today = todayIso();
  const minMonth = today.slice(0, 7);
  return `
    <div class="plan-date" data-plan-date="${id}" data-label="${escAttr(label)}">
      <p class="profile-card__label">${label}</p>
      <div class="date-picker-field">
        <button class="date-picker-field__combo" type="button" data-plan-cal="toggle" aria-label="Wybierz datę" aria-expanded="${openMonth ? 'true' : 'false'}">
          <span class="date-picker-field__combo-icon">${CALENDAR_ICON}</span>
          <span class="date-picker-field__combo-text">${value ? formatDate(value) : 'Wybierz datę'}</span>
        </button>
        <input type="hidden" id="${id}" value="${escAttr(value)}">
        ${openMonth ? `
        <div class="date-calendar" data-month="${openMonth}">
          <div class="date-calendar__head">
            <button type="button" class="date-calendar__nav${openMonth > minMonth ? '' : ' date-calendar__nav--off'}" data-plan-cal="-1" aria-label="Poprzedni miesiąc">‹</button>
            <span class="date-calendar__title">${calendarMonthLabel(openMonth)}</span>
            <button type="button" class="date-calendar__nav" data-plan-cal="1" aria-label="Następny miesiąc">›</button>
          </div>
          <div class="date-calendar__grid">${renderCalendarDays(openMonth, value, { action: 'pick-plan-day', minIso: today, allowFuture: true })}</div>
        </div>` : ''}
      </div>
      ${error ? `<p class="new-match__error">${escAttr(error)}</p>` : ''}
    </div>`;
}

document.addEventListener('click', e => {
  const btn = e.target.closest('[data-plan-date] [data-plan-cal], [data-plan-date] [data-action="pick-plan-day"]');
  if (!btn || btn.disabled) return;
  const root = btn.closest('[data-plan-date]');
  const minMonth = todayIso().slice(0, 7);
  const month = root.querySelector('.date-calendar')?.dataset.month || '';
  let value = root.querySelector('input').value;
  let openMonth = '';
  if (btn.dataset.date) {
    if (btn.dataset.date < todayIso()) return;
    value = btn.dataset.date;
  } else if (btn.dataset.planCal === 'toggle') {
    if (!month) openMonth = value.slice(0, 7) > minMonth ? value.slice(0, 7) : minMonth;
  } else {
    const next = shiftCalendarMonth(month, Number(btn.dataset.planCal));
    openMonth = next < minMonth ? minMonth : next;
  }
  root.outerHTML = renderPlanDateField({ id: root.dataset.planDate, label: root.dataset.label, value, openMonth });
  syncNewPlannedDraftFromDom();
  syncPlanEditDraftFromDom();
});

function renderPlanSelectField({ id, label, value, optionsHtml, icon = null }) {
  const iconHtml = icon ? `<span class="plan-field__icon" aria-hidden="true">${icon}</span>` : '';
  return `
    <label class="profile-card__label" for="${id}">${label}</label>
    <div class="plan-field plan-field--select${icon ? '' : ' plan-field--select-plain'}">
      ${iconHtml}
      <select class="plan-field__input plan-field__input--select" id="${id}">${optionsHtml}</select>
    </div>`;
}

function renderPlanNotesField(id, value) {
  return `
    <label class="profile-card__label" for="${id}">Dodatkowe informacje <span class="plan-optional">(opcjonalnie)</span></label>
    <div class="plan-field plan-field--area">
      <span class="plan-field__icon" aria-hidden="true">${NOTE_ICON}</span>
      <textarea class="plan-field__input" id="${id}" rows="2" maxlength="${MAX_PLAN_NOTES_LEN}" placeholder="Np. wejście od podwórka">${escAttr(value || '')}</textarea>
    </div>`;
}

function renderPlanFormatToggle(draft, actionName) {
  const isDoubles = draft.format === 'doubles';
  return `
    <p class="profile-card__label">Format</p>
    <div class="new-match__type-toggle" id="${actionName}-format-toggle">
      <button class="new-match__type-btn${!isDoubles ? ' new-match__type-btn--active' : ''}" data-action="${actionName}" data-format="singles" type="button">Singiel</button>
      <button class="new-match__type-btn${isDoubles ? ' new-match__type-btn--active' : ''}" data-action="${actionName}" data-format="doubles" type="button">Debel</button>
    </div>`;
}

function renderPlanVenueOptions(selectedId) {
  return PLAN_VENUES.map(v =>
    `<option value="${escAttr(v.id)}"${selectedId === v.id ? ' selected' : ''}>${escAttr(v.name)}</option>`
  ).join('');
}

function closePlanOverlays() {
  planInAppInviteSessionId = null;
  planInAppInviteSelected = [];
  leagueInAppInviteOpen = false;
  leagueInAppInviteSelected = [];
  planAssignPicker = null;
  planInviteMenuSessionId = null;
  planCalendarMenuSessionId = null;
  const root = document.getElementById('plan-overlay-root');
  if (root) {
    root.innerHTML = '';
    root.hidden = true;
  }
}

function handlePlanOverlayClick(e) {
  if (e.target.closest('[data-action="close-league-inapp-invite"]')) {
    closePlanOverlays();
    render();
    return true;
  }

  if (e.target.closest('[data-action="close-plan-inapp-invite"]')) {
    closePlanOverlays();
    render();
    return true;
  }

  if (e.target.closest('[data-action="plan-close-picker"]')) {
    planAssignPicker = null;
    mountPlanOverlays();
    return true;
  }

  if (e.target.closest('[data-action="toggle-plan-inapp-invite-player"]')) {
    const btn = e.target.closest('[data-action="toggle-plan-inapp-invite-player"]');
    const playerId = parseInt(btn.dataset.playerId, 10);
    if (isNaN(playerId)) return true;
    const idx = planInAppInviteSelected.findIndex(id => Number(id) === playerId);
    if (idx >= 0) planInAppInviteSelected.splice(idx, 1);
    else planInAppInviteSelected.push(playerId);
    mountPlanOverlays();
    return true;
  }

  if (e.target.closest('[data-action="toggle-league-inapp-invite-player"]')) {
    const btn = e.target.closest('[data-action="toggle-league-inapp-invite-player"]');
    const playerId = parseInt(btn.dataset.playerId, 10);
    if (isNaN(playerId)) return true;
    const idx = leagueInAppInviteSelected.findIndex(id => Number(id) === playerId);
    if (idx >= 0) leagueInAppInviteSelected.splice(idx, 1);
    else leagueInAppInviteSelected.push(playerId);
    mountPlanOverlays();
    return true;
  }

  if (e.target.closest('[data-action="send-league-inapp-invite"]')) {
    if (!leagueInAppInviteSelected.length) return true;
    const sent = sendLeagueInAppInvites(leagueInAppInviteSelected);
    closePlanOverlays();
    showToast(sent ? `Wysłano ${sent} zaproszeń do ligi` : 'Brak nowych zaproszeń', sent ? 'success' : 'info');
    render();
    return true;
  }

  if (e.target.closest('[data-action="send-plan-inapp-invite"]')) {
    const btn = e.target.closest('[data-action="send-plan-inapp-invite"]');
    const id = parseInt(btn.dataset.sessionId, 10);
    const session = getPlannedSession(id);
    if (!session || !planInAppInviteSelected.length) return true;
    const sent = sendPlanInAppInvites(session, planInAppInviteSelected);
    closePlanOverlays();
    showToast(sent ? `Wysłano ${sent} zaproszeń` : 'Brak nowych zaproszeń', sent ? 'success' : 'info');
    render();
    return true;
  }

  if (e.target.closest('[data-action="plan-toggle-player"]')) {
    const id = parseInt(e.target.closest('[data-action="plan-toggle-player"]').dataset.playerId, 10);
    if (!planAssignPicker || isNaN(id)) return true;
    const sel = planAssignPicker.selected;
    const i = sel.indexOf(id);
    if (i >= 0) sel.splice(i, 1);
    else sel.push(id);
    const list = document.querySelector('#plan-overlay-root .plan-picker__list');
    const top = list?.scrollTop || 0;
    mountPlanOverlays();
    const next = document.querySelector('#plan-overlay-root .plan-picker__list');
    if (next) next.scrollTop = top;
    return true;
  }

  if (e.target.closest('[data-action="plan-save-players"]')) {
    const session = getPlannedSession(planAssignPicker?.sessionId);
    const selected = planAssignPicker?.selected || [];
    const initial = planAssignPicker?.initial || [];
    planAssignPicker = null;
    if (session && canManagePlannedSession(session)) {
      // tylko to, co organizator zmienił w oknie — ktoś mógł w tym czasie dołączyć sam
      const added = selected.filter(id => !initial.includes(id) && !isPlayerInPlannedSession(session, id));
      const removed = initial.filter(id => !selected.includes(id) && isPlayerInPlannedSession(session, id));
      added.forEach(id => setPlanRoster(session, id, 'in'));
      removed.forEach(id => setPlanRoster(session, id, 'out'));
      if (added.length || removed.length) saveState({ immediatePush: true });
      added.filter(id => !planPlayerIdEq(id, userSession.playerId)).forEach(id => notifyPlanAssigned(session, id, userSession.playerId));
    }
    mountPlanOverlays();
    render();
    return true;
  }

  return false;
}

function initPlanOverlayHandlers() {
  if (initPlanOverlayHandlers.done) return;
  initPlanOverlayHandlers.done = true;
  document.addEventListener('click', e => {
    const root = document.getElementById('plan-overlay-root');
    if (!root || root.hidden || !root.contains(e.target)) return;
    if (handlePlanOverlayClick(e)) e.stopPropagation();
  }, true);
}

function ensurePlanOverlayHost() {
  let root = document.getElementById('plan-overlay-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'plan-overlay-root';
    root.hidden = true;
    document.body.appendChild(root);
  } else if (root.parentElement !== document.body) {
    document.body.appendChild(root);
  }
  return root;
}

function renderMatchPlanMeta(m) {
  const meta = m.planMeta;
  if (!meta?.scheduledAt || !meta?.placeId) return '';
  const when = formatPlanWhen({ scheduledAt: meta.scheduledAt });
  const venue = getPlanVenueName(meta.placeId);
  if (!venue) return '';
  return `
    <div class="match-detail__plan-meta">
      <p class="match-detail__plan-when">${escAttr(when)}</p>
      <button type="button" class="match-detail__plan-place" data-action="match-open-plan-maps" data-place-id="${escAttr(meta.placeId)}">
        <span class="match-detail__plan-place-icon" aria-hidden="true">${PLACE_ICON}</span>
        <span>${escAttr(venue)}${meta.court ? ` · kort&nbsp;${escAttr(meta.court)}` : ''}</span>
      </button>
    </div>`;
}

function renderPlanAssignPicker(session) {
  const selected = new Set(planAssignPicker.selected);
  const cands = getPresentPickerCandidates({ presentIds: planAssignPicker.selected });
  const tile = p => {
    const on = selected.has(p.id);
    return `<button type="button" class="pick-tile pick-tile--check${on ? ' pick-tile--active' : ''}" data-action="plan-toggle-player" data-player-id="${p.id}" aria-pressed="${on ? 'true' : 'false'}">
        ${renderAvatarHtml(p.displayName, getPlayerAvatarUrl(p.id), 'avatar-sm')}
        ${on ? '<span class="pick-tile__check" aria-hidden="true">✓</span>' : ''}
        <span class="pick-tile__name">${escAttr(p.displayName)}</span>
      </button>`;
  };
  const grid = (title, list) => (list.length ? `<div class="pick-grid__section">${title}</div><div class="pick-grid">${list.map(tile).join('')}</div>` : '');
  return `
    <div class="plan-picker plan-picker--center">
      <button type="button" class="plan-picker__backdrop" data-action="plan-close-picker" aria-label="Zamknij"></button>
      <div class="plan-picker__panel plan-picker__panel--dialog plan-overlay-glass">
        <button class="match-info-glass__close" data-action="plan-close-picker" type="button" aria-label="Zamknij">${PLAN_OVERLAY_CLOSE}</button>
        <div class="plan-picker__head"><strong>Kto gra?</strong></div>
        <div class="plan-picker__list plan-picker__list--scroll">
          ${grid('Zawodnicy', cands.filter(p => !p.isGuest))}
          ${grid('Goście', cands.filter(p => p.isGuest))}
        </div>
        <button class="btn btn--primary btn--full plan-picker__send" data-action="plan-save-players" type="button">Zapisz (${selected.size})</button>
      </div>
    </div>`;
}

function renderPlanInAppInvitePicker(session) {
  if (!planInAppInviteSessionId || Number(planInAppInviteSessionId) !== Number(session.id)) return '';
  const candidates = getPlanInAppInviteCandidates(session);
  const selected = new Set(planInAppInviteSelected.map(id => Number(id)));
  const options = candidates.length
    ? candidates.map(p => {
      const on = selected.has(Number(p.id));
      return `<button type="button" class="plan-picker__option plan-picker__option--check${on ? ' plan-picker__option--checked' : ''}" data-action="toggle-plan-inapp-invite-player" data-player-id="${p.id}" aria-pressed="${on ? 'true' : 'false'}">
        <span class="plan-picker__check" aria-hidden="true">${on ? '✓' : ''}</span>
        ${renderAvatarHtml(p.displayName, getPlayerAvatarUrl(p.id), 'avatar-xs')}${escAttr(p.displayName)}
      </button>`;
    }).join('')
    : '<p class="match-detail__empty">Brak zawodników z kontem w lidze</p>';
  return `
    <div class="plan-picker plan-picker--center">
      <button type="button" class="plan-picker__backdrop" data-action="close-plan-inapp-invite" aria-label="Zamknij"></button>
      <div class="plan-picker__panel plan-picker__panel--dialog plan-overlay-glass">
        <button class="match-info-glass__close" data-action="close-plan-inapp-invite" type="button" aria-label="Zamknij">${PLAN_OVERLAY_CLOSE}</button>
        <div class="plan-picker__head">
          <strong>Zaproś w aplikacji</strong>
        </div>
        <p class="plan-picker__hint">Wybrani zawodnicy dostaną powiadomienie w aplikacji.</p>
        <div class="plan-picker__list plan-picker__list--scroll">${options}</div>
        <button class="btn btn--primary btn--full plan-picker__send" data-action="send-plan-inapp-invite" data-session-id="${session.id}"${selected.size ? '' : ' disabled'}>Wyślij zaproszenia (${selected.size})</button>
      </div>
    </div>`;
}

function renderLeagueInAppInviteOverlay() {
  if (!leagueInAppInviteOpen) return '';
  const candidates = getLeagueInAppInviteCandidates();
  const selected = new Set(leagueInAppInviteSelected.map(id => Number(id)));
  const options = candidates.length
    ? candidates.map(p => {
      const on = selected.has(Number(p.id));
      return `<button type="button" class="plan-picker__option plan-picker__option--check${on ? ' plan-picker__option--checked' : ''}" data-action="toggle-league-inapp-invite-player" data-player-id="${p.id}" aria-pressed="${on ? 'true' : 'false'}">
        <span class="plan-picker__check" aria-hidden="true">${on ? '✓' : ''}</span>
        ${renderAvatarHtml(p.displayName, getPlayerAvatarUrl(p.id), 'avatar-xs')}${escAttr(p.displayName)}
      </button>`;
    }).join('')
    : '<p class="match-detail__empty">Brak zawodników z kontem w lidze</p>';
  return `
    <div class="plan-picker plan-picker--center">
      <button type="button" class="plan-picker__backdrop" data-action="close-league-inapp-invite" aria-label="Zamknij"></button>
      <div class="plan-picker__panel plan-picker__panel--dialog plan-overlay-glass">
        <button class="match-info-glass__close" data-action="close-league-inapp-invite" type="button" aria-label="Zamknij">${PLAN_OVERLAY_CLOSE}</button>
        <div class="plan-picker__head">
          <strong>Zaproś do ligi</strong>
        </div>
        <p class="plan-picker__hint">Wybrani zawodnicy dostaną powiadomienie w aplikacji.</p>
        <div class="plan-picker__list plan-picker__list--scroll">${options}</div>
        <button class="btn btn--primary btn--full plan-picker__send" data-action="send-league-inapp-invite"${selected.size ? '' : ' disabled'}>Wyślij zaproszenia (${selected.size})</button>
      </div>
    </div>`;
}

function renderPlanInAppInviteOverlay() {
  if (!planInAppInviteSessionId) return '';
  const session = getPlannedSession(planInAppInviteSessionId);
  if (!session) return '';
  return renderPlanInAppInvitePicker(session);
}

function renderPlanAssignOverlay() {
  if (!planAssignPicker) return '';
  const session = getPlannedSession(planAssignPicker.sessionId);
  if (!session) return '';
  return renderPlanAssignPicker(session);
}

function mountPlanOverlays() {
  const root = ensurePlanOverlayHost();
  if (!planInAppInviteSessionId && !planAssignPicker && !leagueInAppInviteOpen) {
    root.innerHTML = '';
    root.hidden = true;
    return;
  }
  root.hidden = false;
  root.innerHTML = renderLeagueInAppInviteOverlay() + renderPlanInAppInviteOverlay() + renderPlanAssignOverlay();
}

function renderPlanInviteSection(session) {
  if (!canManagePlannedSession(session) || (session.status !== 'open' && session.status !== 'started')) return '';
  const menuOpen = Number(planInviteMenuSessionId) === Number(session.id);
  return `
    <div class="plan-invite-wrap">
      <button type="button" class="btn btn--secondary btn--full plan-detail__invite" data-action="toggle-plan-invite-menu" data-session-id="${session.id}" aria-expanded="${menuOpen ? 'true' : 'false'}">
        <span class="plan-detail__invite-icon" aria-hidden="true">${INVITE_PLUS_ICON}</span>
        <span>Zaproś do gry</span>
      </button>
      ${menuOpen ? `
        <div class="plan-invite-menu" role="menu">
          <button type="button" class="plan-invite-menu__btn" data-action="open-plan-inapp-invite" data-session-id="${session.id}" role="menuitem">Przypomnij w aplikacji</button>
          <button type="button" class="plan-invite-menu__btn" data-action="share-plan-invite-link" data-session-id="${session.id}" role="menuitem">Wyślij link</button>
        </div>` : ''}
    </div>`;
}

const PLAN_EVENT_MS = 2 * 60 * 60 * 1000;

/** v366: do kalendarza — organizator, admin i zapisani, dopóki gra się nie zaczęła. */
function canAddPlanToCalendar(session) {
  return hasAuthAccount() && session?.status === 'open' && Date.parse(session.scheduledAt) > Date.now()
    && (canManagePlannedSession(session) || isPlayerInPlannedSession(session, userSession.playerId));
}

function getPlanCalendarEvent(session) {
  const start = new Date(session.scheduledAt);
  const need = planNeededCount(session);
  const names = ids => ids.map(id => getPlayerName(id)).join(', ');
  const main = session.pool.slice(0, need);
  const reserve = session.pool.slice(need);
  return {
    title: `Badminton (${session.defaultFormat === 'doubles' ? 'debel' : 'singiel'})`,
    start,
    end: new Date(start.getTime() + PLAN_EVENT_MS),
    location: [getPlanVenue(session.placeId)?.mapsQuery || getPlanVenueName(session.placeId), session.court ? `kort ${session.court}` : ''].filter(Boolean).join(', '),
    details: [
      main.length ? `Grają: ${names(main)}` : '',
      reserve.length ? `Rezerwa: ${names(reserve)}` : '',
      session.court ? `Kort: ${session.court}` : '',
    ].filter(Boolean).join('\n'),
  };
}

function calendarUtc(d) {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function getPlanGoogleCalendarUrl(session) {
  const ev = getPlanCalendarEvent(session);
  const q = new URLSearchParams({
    action: 'TEMPLATE', text: ev.title, dates: `${calendarUtc(ev.start)}/${calendarUtc(ev.end)}`, location: ev.location, details: ev.details,
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}

function buildPlanIcs(session) {
  const ev = getPlanCalendarEvent(session);
  const esc = s => String(s).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
  // linie w pliku .ics mają limit 75 bajtów
  const fold = line => {
    const chars = Array.from(line);
    const out = [];
    while (chars.length) out.push(chars.splice(0, 36).join(''));
    return out.join('\r\n ');
  };
  return `${[
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Badminton App//PL', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:plan-${session.token || session.id}@badminton-app`,
    `DTSTAMP:${calendarUtc(new Date())}`,
    `DTSTART:${calendarUtc(ev.start)}`,
    `DTEND:${calendarUtc(ev.end)}`,
    `SUMMARY:${esc(ev.title)}`,
    `LOCATION:${esc(ev.location)}`,
    `DESCRIPTION:${esc(ev.details)}`,
    // v376: przypomnienia — dzień i 2 godziny przed grą
    ...[['P1D', 'Jutro badminton'], ['PT2H', 'Za 2 godziny badminton']].flatMap(([t, txt]) => [
      'BEGIN:VALARM', 'ACTION:DISPLAY', `TRIGGER:-${t}`, `DESCRIPTION:${esc(txt)}`, 'END:VALARM',
    ]),
    'END:VEVENT', 'END:VCALENDAR',
  ].map(fold).join('\r\n')}\r\n`;
}

function openPlanIcs(session) {
  const url = URL.createObjectURL(new Blob([buildPlanIcs(session)], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  // iPhone sam pokazuje okno „Dodaj do kalendarza”, gdy plik jest otwierany, a nie pobierany
  if (!/iPad|iPhone|iPod/i.test(navigator.userAgent)) a.download = 'badminton.ics';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function renderPlanCalendarSection(session) {
  if (!canAddPlanToCalendar(session)) return '';
  const open = Number(planCalendarMenuSessionId) === Number(session.id);
  const google = `<button type="button" class="plan-invite-menu__btn" data-plan-calendar="google" data-session-id="${session.id}" role="menuitem">${GOOGLE_CALENDAR_ICON}<span>Kalendarz Google</span></button>`;
  const ics = `<button type="button" class="plan-invite-menu__btn" data-plan-calendar="ics" data-session-id="${session.id}" role="menuitem">${renderIosCalendarIcon(new Date(session.scheduledAt))}<span>Kalendarz iPhone lub inny</span></button>`;
  return `
    <div class="plan-invite-wrap">
      <button type="button" class="btn btn--secondary btn--full plan-detail__invite" data-plan-calendar="menu" data-session-id="${session.id}" aria-expanded="${open ? 'true' : 'false'}">
        <span class="plan-detail__invite-icon" aria-hidden="true">${CALENDAR_ICON}</span>
        <span>Dodaj do kalendarza</span>
      </button>
      ${open ? `<div class="plan-invite-menu" role="menu">${/iPad|iPhone|iPod/i.test(navigator.userAgent) ? ics + google : google + ics}</div>` : ''}
    </div>`;
}

document.addEventListener('click', e => {
  const btn = e.target.closest?.('[data-plan-calendar]');
  if (!btn) return;
  const session = getPlannedSession(btn.dataset.sessionId);
  if (!session || !canAddPlanToCalendar(session)) return;
  const kind = btn.dataset.planCalendar;
  if (kind === 'menu') {
    planCalendarMenuSessionId = Number(planCalendarMenuSessionId) === Number(session.id) ? null : session.id;
  } else {
    planCalendarMenuSessionId = null;
    if (kind === 'google') window.open(getPlanGoogleCalendarUrl(session), '_blank', 'noopener,noreferrer');
    else openPlanIcs(session);
  }
  render();
});

function mountPlanNotificationBanners() {
  document.querySelector('.plan-notif-stack')?.remove();
}

function renderPlanJoinSection(session) {
  const pid = userSession.playerId;
  if (!hasAuthAccount() || !isPlanOpen(session) || isPlayerInPlannedSession(session, pid)) return '';
  const full = session.pool.length >= planNeededCount(session);
  const declined = session.roster?.[pid]?.s === 'no';
  return `
    <div class="plan-join">
      <button type="button" class="btn btn--primary plan-join__yes" data-action="plan-join" data-session-id="${session.id}">${renderShuttleIcon(20, 'shuttle-icon shuttle-icon--on-primary')}<span>${full ? 'Dołącz jako rezerwa' : 'Dołącz do gry'}</span></button>
      ${declined ? '' : `<button type="button" class="btn btn--outline plan-join__no" data-action="plan-decline" data-session-id="${session.id}">Nie mogę</button>`}
    </div>`;
}

function renderPlanStartSection(session) {
  const m = session.startedMatchId ? matches.find(x => Number(x.id) === Number(session.startedMatchId)) : null;
  const open = m ? `<button type="button" class="btn btn--primary btn--full" data-action="open-match-from-plan" data-match-id="${m.id}">Otwórz mecz</button>` : '';
  const start = canStartPlanMatch(session)
    ? `<button type="button" class="btn ${m ? 'btn--secondary' : 'btn--primary'} btn--full" data-action="plan-start-match" data-session-id="${session.id}">${m ? 'Rozpocznij kolejny mecz' : 'Rozpocznij mecz'}</button>`
    : '';
  return open || start ? `<div class="plan-actions">${open}${start}</div>` : '';
}

function renderPlanManageActions(session) {
  if (!canManagePlannedSession(session) || !isPlanOpen(session)) return '';
  const own = adminOnlyClass(isPlannedSessionOrganizer(session));
  return `
    <div class="plan-manage-actions">
      <button class="plan-manage-actions__btn plan-manage-actions__btn--edit${own}" data-action="open-plan-edit" data-session-id="${session.id}" type="button">${EDIT_ICON}<span>Edytuj</span></button>
      <button class="plan-manage-actions__btn plan-manage-actions__btn--archive${own}" data-action="plan-archive-session" data-session-id="${session.id}" type="button">${ARCHIVE_ICON}<span>Archiwizuj</span></button>
      <button class="plan-manage-actions__btn plan-manage-actions__btn--danger${own}" data-action="plan-delete-session" data-session-id="${session.id}" type="button">${TRASH_ICON}<span>Usuń</span></button>
    </div>`;
}

function renderPlanCtxActions(sessionId) {
  const session = getPlannedSession(sessionId);
  if (!session || !canManagePlannedSession(session)) return '';
  const editBtn = isPlanOpen(session)
    ? `<button class="ctx-actions__btn" data-action="ctx-plan-edit" data-session-id="${sessionId}" type="button" aria-label="Edytuj">${EDIT_ICON}</button>`
    : '';
  const archiveBtn = session.status !== 'archived'
    ? `<button class="ctx-actions__btn" data-action="ctx-plan-archive" data-session-id="${sessionId}" type="button" aria-label="Archiwizuj">${ARCHIVE_ICON}</button>`
    : '';
  return `
    <div class="ctx-actions ctx-actions--plan">
      ${editBtn}
      ${archiveBtn}
      <button class="ctx-actions__btn ctx-actions__btn--danger${adminOnlyClass(isPlannedSessionOrganizer(session))}" data-action="ctx-plan-delete" data-session-id="${sessionId}" type="button" aria-label="Usuń">${TRASH_ICON}</button>
    </div>`;
}

function findPlannedSessionRaw(id) {
  return plannedSessions.find(s => Number(s.id) === Number(id)) || null;
}

function promptDeletePlannedSession(session) {
  if (!session || !canManagePlannedSession(session)) return;
  pendingConfirm = {
    title: 'Usunąć planowanie?',
    message: 'Plan zniknie z listy. Rozpoczęte mecze pozostaną w historii.',
    confirmLabel: 'Usuń',
    danger: true,
    resolve: ok => {
      if (ok && deletePlannedSession(session)) {
        if (Number(openPlannedSessionId) === Number(session.id)) {
          openPlannedSessionId = null;
          planEditOpen = false;
          planEditDraft = null;
          planAssignPicker = null;
        }
        ctxTarget = null;
        showToast('Usunięto planowanie', 'info');
      }
      render();
    },
  };
  mountAppConfirmOverlay();
}

function planDateParts(session) {
  const d = new Date(session.scheduledAt);
  if (Number.isNaN(d.getTime())) return { time: '–', day: 'Termin do ustalenia', rel: '' };
  const iso = dateToLocalIso(d);
  const diff = Math.round((Date.parse(`${iso}T12:00:00`) - Date.parse(`${todayIso()}T12:00:00`)) / 86400000);
  const rel = diff === 0 ? 'dziś' : diff === 1 ? 'jutro' : diff > 1 ? `za ${diff} dni` : '';
  const pad = n => String(n).padStart(2, '0');
  return { time: `${pad(d.getHours())}:${pad(d.getMinutes())}`, day: formatDate(iso), rel };
}

function renderPlanPeople(session) {
  const need = planNeededCount(session);
  const canManage = canManagePlannedSession(session) && isPlanOpen(session);
  const tile = pid => `<div class="pick-tile plan-person${planPlayerIdEq(pid, userSession.playerId) ? ' plan-person--me' : ''}">${renderAvatarHtml(getPlayerName(pid), getPlayerAvatarUrl(pid), 'avatar-sm')}<span class="pick-tile__name">${escAttr(getPlayerName(pid))}</span></div>`;
  const free = canManage
    ? `<button type="button" class="pick-tile pick-tile--add" data-action="plan-edit-players" data-session-id="${session.id}"><span class="pick-tile__plus">+</span><span class="pick-tile__name">Dodaj</span></button>`
    : '<div class="pick-tile pick-tile--add plan-person--free"><span class="pick-tile__plus">?</span><span class="pick-tile__name">Wolne</span></div>';
  const main = session.pool.slice(0, need);
  const reserve = session.pool.slice(need);
  const declined = Object.entries(session.roster || {}).filter(([id, r]) => r.s === 'no' && getPlayer(Number(id))).map(([id]) => escAttr(getPlayerName(Number(id))));
  return `
    <section class="profile-card plan-people">
      <div class="plan-people__head">
        <h3 class="profile-card__title">Skład <span class="plan-people__count${main.length >= need ? ' plan-people__count--ok' : ''}">${main.length} / ${need}</span></h3>
        ${canManage ? `<button type="button" class="security-row__btn" data-action="plan-edit-players" data-session-id="${session.id}">Zmień</button>` : ''}
      </div>
      <div class="plan-people__grid">${main.map(tile).join('')}${free.repeat(Math.max(0, need - main.length))}</div>
      ${reserve.length ? `
      <p class="pick-grid__section plan-people__reserve">Rezerwa</p>
      <div class="plan-people__grid">${reserve.map(tile).join('')}</div>` : ''}
      ${declined.length ? `<p class="plan-people__no">Nie mogą: ${declined.join(', ')}</p>` : ''}
    </section>`;
}

/** Kort i informacje: organizator wpisuje na miejscu, reszta czyta. */
function renderPlanInfoRows(session) {
  const canManage = canManagePlannedSession(session) && isPlanOpen(session);
  const venueName = escAttr(getPlanVenueName(session.placeId));
  const place = getPlanVenue(session.placeId)
    ? `<button type="button" class="plan-row plan-row--link" data-action="plan-open-maps" data-place-id="${escAttr(session.placeId)}">
        <span class="plan-row__icon">${PLACE_ICON}</span><span class="plan-row__text">${venueName}</span><span class="plan-row__go">Mapa</span>
      </button>`
    : `<div class="plan-row"><span class="plan-row__icon">${PLACE_ICON}</span><span class="plan-row__text">${venueName}</span></div>`;
  const court = canManage
    ? `<label class="plan-row"><span class="plan-row__icon">${COURT_ICON}</span><span>Kort</span><input class="plan-row__input" type="text" data-plan-field="court" data-session-id="${session.id}" value="${escAttr(session.court || '')}" maxlength="${MAX_PLAN_COURT_LEN}" placeholder="Wpisz numer po rezerwacji" aria-label="Numer kortu" autocomplete="off" enterkeyhint="done"></label>`
    : `<div class="plan-row"><span class="plan-row__icon">${COURT_ICON}</span><span class="plan-row__text${session.court ? '' : ' plan-row__text--muted'}">${session.court ? `Kort ${escAttr(session.court)}` : 'Numer kortu jeszcze nieznany'}</span></div>`;
  const notes = canManage
    ? `<label class="plan-row plan-row--area"><span class="plan-row__icon">${NOTE_ICON}</span><textarea class="plan-row__input" rows="2" data-plan-field="notes" data-session-id="${session.id}" maxlength="${MAX_PLAN_NOTES_LEN}" placeholder="Dodatkowe informacje, np. wejście od podwórka" aria-label="Dodatkowe informacje">${escAttr(session.notes || '')}</textarea></label>`
    : session.notes && hasAuthAccount()
      ? `<div class="plan-row plan-row--area"><span class="plan-row__icon">${NOTE_ICON}</span><span class="plan-row__text plan-row__text--notes">${escAttr(session.notes)}</span></div>` : '';
  return place + court + notes;
}

function renderPlannedSessionDetail(session) {
  normalizePlannedSession(session);
  const when = planDateParts(session);
  const canLeave = hasAuthAccount() && isPlanOpen(session) && isPlayerInPlannedSession(session, userSession.playerId)
    && !isPlannedSessionOrganizer(session);
  return `
    <div class="plan-detail${planEditOpen ? ' plan-detail--edit-open' : ''}">
      <div class="back-bar"><button class="back-btn" data-action="plan-back" type="button"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 6l-6 6 6 6"/></svg>Zaplanowane</button></div>
      <section class="profile-card plan-hero">
        <div class="plan-hero__top">
          <span class="plan-hero__time">${when.time}</span>
          <span class="plan-hero__day"><strong>${escAttr(when.day)}</strong><span>${[when.rel, session.defaultFormat === 'doubles' ? 'debel' : 'singiel'].filter(Boolean).join(' · ')}</span></span>
        </div>
        ${renderPlanInfoRows(session)}
        <p class="plan-hero__by">Organizuje ${escAttr(getPlayerName(session.createdByPlayerId) || 'organizator')}</p>
      </section>
      ${renderPlanJoinSection(session)}
      ${renderPlanPeople(session)}
      ${renderPlanStartSection(session)}
      ${renderPlanCalendarSection(session)}
      ${renderPlanInviteSection(session)}
      ${canLeave ? `<button type="button" class="btn btn--outline btn--full" data-action="plan-leave" data-session-id="${session.id}">Wypisz się</button>` : ''}
      ${renderPlanManageActions(session)}
      ${planEditOpen ? renderPlanEditForm(session) : ''}
    </div>`;
}

function renderPlannedSessionCard(session) {
  const when = planDateParts(session);
  const need = planNeededCount(session);
  const extra = Math.max(0, session.pool.length - need);
  const mine = isPlayerInPlannedSession(session, userSession.playerId);
  const selectable = planListSelectMode && canManagePlannedSession(session);
  const selected = selectable && planListSelectedIds.has(session.id);
  const ctxOpen = !planListSelectMode && ctxTarget?.type === 'plan' && Number(ctxTarget.id) === Number(session.id);
  const selectMark = selectable
    ? `<span class="plan-card__select-mark${selected ? ' plan-card__select-mark--on' : ''}" aria-hidden="true">${selected ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>' : ''}</span>`
    : '';
  return `
    <div class="plan-card${mine ? ' plan-card--mine' : ''}${selectable ? ' plan-card--selectable' : ''}${selected ? ' plan-card--selected' : ''}${ctxOpen ? ' plan-card--ctx' : ''}" data-action="open-planned-session" data-session-id="${session.id}" role="button" tabindex="0">
      ${selectMark}
      ${ctxOpen ? renderPlanCtxActions(session.id) : ''}
      <div class="plan-card__head">
        <span class="plan-card__time">${when.time}</span>
        <span class="plan-card__day"><strong>${escAttr(when.day)}</strong>${when.rel ? `<span>${when.rel}</span>` : ''}</span>
        ${session.startedMatchId ? '<span class="plan-card__tag">Rozpoczęty</span>' : mine ? '<span class="plan-card__tag">Grasz</span>' : ''}
      </div>
      <span class="plan-card__place">${PLACE_ICON}<span>${escAttr(getPlanVenueName(session.placeId))}${session.court ? ` · kort&nbsp;${escAttr(session.court)}` : ''}</span></span>
      <div class="plan-card__foot">
        <span class="plan-card__faces">${session.pool.slice(0, 6).map(id => renderAvatarHtml(getPlayerName(id), getPlayerAvatarUrl(id), 'avatar-xs')).join('')}</span>
        <span class="plan-card__count">${session.defaultFormat === 'doubles' ? 'Debel' : 'Singiel'} · ${Math.min(session.pool.length, need)} / ${need}${extra ? ` + ${extra} rez.` : ''}</span>
      </div>
    </div>`;
}

function renderPlanningListHtml() {
  const active = getActivePlanningSessions();
  return active.length
    ? active.map(renderPlannedSessionCard).join('')
    : '<p class="match-detail__empty">Brak zaplanowanych gier. Dotknij +, aby utworzyć pierwszą.</p>';
}

function renderPlanningList() {
  const hint = matchPermissionsActive() && !hasAuthAccount()
    ? '<p class="matches-page__league-hint">Planowanie wymaga konta — zaloguj się, aby tworzyć i dołączać</p>'
    : '';
  return `${hint}<div class="plan-list plan-list--active">${renderPlanningListHtml()}</div>`;
}

function renderNewPlannedForm() {
  const draft = newPlannedDraft || newPlannedSessionDefault();
  return `
    <div class="new-match-layer">
      <div class="new-match-layer__scroll">
        <div class="form-picker-scroll-pad form-picker-scroll-pad--top" aria-hidden="true"></div>
        <div class="new-match-glass" id="new-plan-glass">
          <button class="match-info-glass__close" data-action="close-new-planned" type="button" aria-label="Zamknij">${CLOSE_ICON}</button>
          <h2 class="new-match__title">Zaplanuj grę</h2>

          ${renderPlanDateField({ id: 'new-plan-date', label: 'Data', value: draft.date, error: draft.dateError })}
          ${renderPlanField({ id: 'new-plan-time', label: 'Godzina', type: 'time', value: draft.time, icon: CLOCK_ICON, error: draft.timeError })}
          ${renderPlanSelectField({ id: 'new-plan-place', label: 'Miejsce', value: draft.placeId, optionsHtml: renderPlanVenueOptions(draft.placeId), icon: PLACE_ICON })}
          ${renderPlanFormatToggle(draft, 'set-plan-format')}
          ${renderPlanNotesField('new-plan-notes', draft.notes)}

          <button class="btn btn--primary btn--full new-match__submit" data-action="create-planned-session" type="button">Zaplanuj</button>
        </div>
        <div class="form-picker-scroll-pad form-picker-scroll-pad--bottom" aria-hidden="true"></div>
      </div>
    </div>`;
}

function renderPlanEditForm(session) {
  const draft = planEditDraft || plannedSessionEditDefault(session);
  return `
    <div class="new-match-layer plan-edit-layer">
      <div class="new-match-layer__scroll">
        <div class="form-picker-scroll-pad form-picker-scroll-pad--top" aria-hidden="true"></div>
        <div class="new-match-glass${isAdminOnlyPlanEdit(session) ? ' admin-edit-box' : ''}" id="plan-edit-glass">
          <button class="match-info-glass__close" data-action="close-plan-edit" type="button" aria-label="Zamknij">${CLOSE_ICON}</button>
          ${isAdminOnlyPlanEdit(session) ? ADMIN_EDIT_TAG : ''}
          <h2 class="new-match__title">Edytuj planowanie</h2>

          ${renderPlanDateField({ id: 'plan-edit-date', label: 'Data', value: draft.date, error: draft.dateError })}
          ${renderPlanField({ id: 'plan-edit-time', label: 'Godzina', type: 'time', value: draft.time, icon: CLOCK_ICON, error: draft.timeError })}
          ${renderPlanSelectField({ id: 'plan-edit-place', label: 'Miejsce', value: draft.placeId, optionsHtml: renderPlanVenueOptions(draft.placeId), icon: PLACE_ICON })}
          ${renderPlanFormatToggle(draft, 'set-plan-edit-format')}

          <button class="btn btn--primary btn--full new-match__submit" data-action="save-plan-edit" data-session-id="${session.id}" type="button">Zapisz</button>
        </div>
        <div class="form-picker-scroll-pad form-picker-scroll-pad--bottom" aria-hidden="true"></div>
      </div>
    </div>`;
}

function renderPlanningPage(tabs) {
  return `
    <div class="matches-page${newPlannedOpen ? ' matches-page--form-open' : ''}${planListSelectMode ? ' matches-page--select-mode' : ''}">
      ${tabs}
      <div class="matches-page__main">
        ${renderPlanningList()}
      </div>
      ${planListSelectMode ? renderPlanListSelectBar() : ''}
      ${newPlannedOpen ? renderNewPlannedForm() : ''}
    </div>`;
}

function getPendingJoinInvite() {
  try {
    const raw = inviteStoreGet(PENDING_JOIN_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function getPendingGuestClaim() {
  try {
    const raw = inviteStoreGet(PENDING_CLAIM_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function isGuestClaimTokenValid(guest, claimToken) {
  if (!guest?.isGuest || !claimToken) return false;
  const stored = guest.pendingClaim?.token;
  if (!stored) return true;
  return stored === claimToken;
}

function isAuthUserIdFormat(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || '').trim());
}

function findClaimableGuestForUser(user) {
  if (!user?.id) return null;
  const claim = getPendingGuestClaim();
  if (claim?.playerId) {
    const preferred = getPlayer(claim.playerId);
    if (preferred?.isGuest && !preferred.authUserId) {
      if (!claim.token || isGuestClaimTokenValid(preferred, claim.token)) return preferred;
    }
  }
  const email = (user.email || '').trim().toLowerCase();
  const defaultName = defaultNameFromAuthUser(user);
  const metaName = user.user_metadata?.full_name || user.user_metadata?.name || '';
  const guests = players.filter(p => p.isGuest && !p.authUserId);
  if (email) {
    const byEmail = guests.find(p => p.pendingClaim?.email?.toLowerCase() === email);
    if (byEmail) return byEmail;
  }
  const withStats = guests.filter(p => {
    const stats = computePlayerStats(p.id).combined;
    return stats.matchesPlayed > 0
      && (namesSimilarForGuestClaim(p.displayName, defaultName)
        || namesSimilarForGuestClaim(p.displayName, metaName));
  });
  if (withStats.length === 1) return withStats[0];
  if (withStats.length > 1 && claim?.playerId) {
    return withStats.find(p => p.id === claim.playerId) || withStats[0];
  }
  return guests.find(p =>
    namesSimilarForGuestClaim(p.displayName, defaultName)
    || namesSimilarForGuestClaim(p.displayName, metaName),
  ) || null;
}

function claimGuestForAuthUser(user, guest) {
  if (!user?.id || !guest?.isGuest) return false;
  const duplicate = findPlayerByAuthUserId(user.id);
  if (duplicate && duplicate.id !== guest.id) {
    mergeGuestClaimFromDuplicate(guest.id, duplicate.id);
  } else {
    players.forEach(p => {
      if (p.id !== guest.id && p.authUserId === user.id) p.authUserId = null;
    });
    guest.isGuest = false;
    guest.authUserId = user.id;
    delete guest.pendingClaim;
    touchPlayerUpdated(guest);
    dedupePlayers();
  }
  userSession.playerId = guest.id;
  userSession.loggedIn = true;
  userSession.authEmail = user.email || userSession.authEmail;
  if (user.email) syncPlayerAuthEmail(guest, user.email);
  syncUserSessionAvatarFromPlayer();
  inviteAuthMode = null;
  inviteStoreRemove(PENDING_CLAIM_KEY);
  return true;
}

function adminForceLinkGuestPlayer(guestId, authUserId, authEmail = null) {
  if (!isAppAdmin()) return { ok: false, error: 'Brak uprawnień administratora' };
  const guest = getPlayer(guestId);
  if (!guest?.isGuest) return { ok: false, error: 'Ten zawodnik nie jest gościem' };
  const uid = String(authUserId || '').trim();
  if (!isAuthUserIdFormat(uid)) return { ok: false, error: 'Podaj poprawny UUID z Supabase Authentication' };
  const existing = findPlayerByAuthUserId(uid);
  if (existing && existing.id !== guestId) {
    if (!mergeGuestClaimFromDuplicate(guestId, existing.id)) {
      return { ok: false, error: 'Nie udało się scalić z istniejącym profilem' };
    }
    if (authEmail) syncPlayerAuthEmail(guest, authEmail);
    saveState({ immediatePush: true, forceLeaguePush: true });
    return { ok: true, merged: true, player: guest };
  }
  players.forEach(p => {
    if (p.id !== guestId && p.authUserId === uid) p.authUserId = null;
  });
  guest.isGuest = false;
  guest.authUserId = uid;
  if (authEmail) syncPlayerAuthEmail(guest, authEmail.trim());
  delete guest.pendingClaim;
  touchPlayerUpdated(guest);
  dedupePlayers();
  saveState({ immediatePush: true, forceLeaguePush: true });
  return { ok: true, player: guest };
}

function reassignPlayerIdEverywhere(fromId, toId) {
  const from = Number(fromId);
  const to = Number(toId);
  if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) return;
  matches = matches.map(m => {
    const next = {
      ...normalizeMatch(m),
      teamA: (m.teamA || []).map(id => Number(id) === from ? to : id),
      teamB: (m.teamB || []).map(id => Number(id) === from ? to : id),
    };
    if (m.createdGuestIds?.length) {
      next.createdGuestIds = [...new Set(m.createdGuestIds.map(id => Number(id) === from ? to : id))];
    }
    if (Number(m.refereePlayerId) === from) next.refereePlayerId = to;
    if (Number(m.refereeRequestPlayerId) === from) next.refereeRequestPlayerId = to;
    if (Number(m.createdByPlayerId) === from) next.createdByPlayerId = to;
    if (Array.isArray(m.presentIds)) next.presentIds = [...new Set(m.presentIds.map(id => Number(id) === from ? to : id))];
    return next;
  }).filter(m => m.teamA.length > 0 && m.teamB.length > 0);
  teams = teams.map(t => ({
    ...t,
    playerIds: (t.playerIds || []).map(id => Number(id) === from ? to : id),
  })).filter(t => new Set(t.playerIds).size >= 2);
  // v339: po scaleniu konta z gościem ta sama para może mieć dwie drużyny — scal w jedną (więcej meczów wygrywa)
  const byPair = new Map();
  [...teams].sort((a, b) => (countTeamMatchRefs(b.id) - countTeamMatchRefs(a.id)) || (a.id - b.id)).forEach(t => {
    const key = [...t.playerIds].map(Number).sort((x, y) => x - y).join('-');
    const kept = byPair.get(key);
    if (kept) mergeTeamInto(kept.id, t.id);
    else byPair.set(key, t);
  });
  (plannedSessions || []).forEach(session => {
    normalizePlannedSession(session);
    if (session.roster?.[from]) {
      if (session.roster[to]?.s !== 'in') session.roster[to] = session.roster[from];
      session.roster[from] = { t: Date.now(), s: 'out' };
      normalizePlannedSession(session);
    }
    if (Number(session.createdByPlayerId) === from) session.createdByPlayerId = to;
  });
  signupInvites = (signupInvites || []).map(inv =>
    Number(inv.invitedByPlayerId) === from ? { ...inv, invitedByPlayerId: to } : inv,
  );
  if (Number(userSession.playerId) === from) userSession.playerId = to;
}

function mergeGuestClaimFromDuplicate(guestId, duplicateId) {
  const guest = getPlayer(guestId);
  const dup = getPlayer(duplicateId);
  if (!guest?.isGuest || !dup || guestId === duplicateId) return false;
  guest.isGuest = false;
  if (dup.authUserId) guest.authUserId = dup.authUserId;
  if (dup.authEmail && !guest.authEmail) guest.authEmail = dup.authEmail;
  if (!guest.avatarUrl && dup.avatarUrl) guest.avatarUrl = dup.avatarUrl;
  delete guest.pendingClaim;
  touchPlayerUpdated(guest);
  reassignPlayerIdEverywhere(duplicateId, guestId);
  recordLeagueTombstone('players', duplicateId);
  players = players.filter(p => p.id !== duplicateId);
  if (userSession.playerId === duplicateId) userSession.playerId = guestId;
  dedupePlayers();
  return true;
}

function namesSimilarForGuestClaim(a, b) {
  const na = String(a || '').trim().toLowerCase().replace(/[^a-z0-9ąćęłńóśźż]/gi, '');
  const nb = String(b || '').trim().toLowerCase().replace(/[^a-z0-9ąćęłńóśźż]/gi, '');
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 4 && nb.length >= 4 && na.slice(0, 4) === nb.slice(0, 4)) return true;
  return false;
}

function repairFailedGuestClaimMerges() {
  let changed = false;
  for (const guest of [...players.filter(p => p.isGuest)]) {
    const guestStats = computePlayerStats(guest.id).combined;
    const hasGuestData = guestStats.matchesPlayed > 0 || guest.pendingClaim?.token;
    if (!hasGuestData) continue;
    const key = guest.displayName.trim().toLowerCase();
    const dup = players.find(p => {
      if (p.id === guest.id || p.isGuest || !p.authUserId) return false;
      const dupKey = p.displayName.trim().toLowerCase();
      if (dupKey !== key && !namesSimilarForGuestClaim(key, dupKey)) return false;
      return computePlayerStats(p.id).combined.matchesPlayed === 0;
    });
    if (dup && mergeGuestClaimFromDuplicate(guest.id, dup.id)) changed = true;
  }
  return changed;
}

function tryApplyGuestClaim(user) {
  if (!user?.id) return false;
  const claim = getPendingGuestClaim();
  let guest = claim ? getPlayer(claim.playerId) : null;
  if (guest?.isGuest && claim?.token && !isGuestClaimTokenValid(guest, claim.token)) {
    guest = null;
  }
  if (!guest?.isGuest) guest = findClaimableGuestForUser(user);
  if (!guest?.isGuest) return false;
  if (guest.pendingClaim?.email
    && user.email
    && guest.pendingClaim.email.toLowerCase() !== user.email.toLowerCase()) {
    return false;
  }
  return claimGuestForAuthUser(user, guest);
}

/** Avatar zawsze po ID zawodnika w lidze — niezależny od konta Google / email. */
function getPlayerAvatarUrl(playerId) {
  if (playerId == null) return null;
  return getPlayer(playerId)?.avatarUrl || null;
}

function setPlayerAvatarUrl(playerId, avatarUrl) {
  const p = getPlayer(playerId);
  if (!p) return false;
  const next = avatarUrl || null;
  if ((p.avatarUrl || null) === next) return false;
  if (next) p.avatarUrl = next;
  else delete p.avatarUrl;
  touchPlayerUpdated(p);
  if (playerId === userSession.playerId) syncUserSessionAvatarFromPlayer();
  return true;
}

function syncUserSessionAvatarFromPlayer() {
  const p = getCurrentPlayer();
  userSession.avatarUrl = p?.avatarUrl || null;
}

/** Zmiana avatara w profilu — zapis na rekordzie zawodnika (playerId). */
function setUserAvatar(avatarUrl) {
  if (userSession.playerId == null) return;
  setPlayerAvatarUrl(userSession.playerId, avatarUrl || null);
}

function migrateLocalAvatarToLeague() {
  migrateLegacySessionAvatar(userSession);
  syncUserSessionAvatarFromPlayer();
  if (!userSession.playerId) return;
  const p = getPlayer(userSession.playerId);
  if (p?.avatarUrl) saveState();
}

function restoreCloudProfileAvatar(avatarUrl) {
  if (!avatarUrl) return;
  migrateLegacySessionAvatar({ playerId: userSession.playerId, avatarUrl });
  if (userSession.playerId) {
    const p = getPlayer(userSession.playerId);
    if (p && !p.avatarUrl) setPlayerAvatarUrl(userSession.playerId, avatarUrl);
  }
  syncUserSessionAvatarFromPlayer();
}

async function ensureLeagueHydratedFromCloud() {
  if (matches.length > 0) return true;
  if (typeof BadmintonCloud === 'undefined' || !BadmintonCloud.isConfigured()) return false;
  try {
    let ok = await BadmintonCloud.syncLeagueForSpectator?.();
    if (!ok) ok = await BadmintonCloud.refreshLeagueFromCloud?.();
    if (ok) {
      const cloudUser = BadmintonCloud.getUser?.();
      if (cloudUser) ensurePlayerForAuthUser(cloudUser);
      migrateLocalAvatarToLeague();
      applyLeagueStateUiFromCloud();
    }
    return !!ok;
  } catch (err) {
    console.warn('ensureLeagueHydratedFromCloud failed', err);
    return false;
  }
}

function reconcileCloudAuthSession(cloudSessionUser) {
  const cloudConfigured = typeof BadmintonCloud !== 'undefined' && BadmintonCloud.isConfigured();
  if (!cloudConfigured) return;
  if (cloudSessionUser) {
    if (!userSession.loggedIn) userSession.loggedIn = true;
    if (!userSession.authEmail && cloudSessionUser.email) userSession.authEmail = cloudSessionUser.email;
    return;
  }
  if (userSession.loggedIn) {
    userSession.loggedIn = false;
    userSession.playerId = null;
    userSession.authEmail = null;
    saveState({ skipCloudPush: true, cloudScope: 'user' });
  }
}

function isRefereeLeaguePushActive() {
  return isRefereeLinkSession() || isRefereeFlowActive() || isMatchRefereeMode();
}

function shouldDeferLeagueCloudPush() {
  return matches.length === 0 && players.length <= 1;
}

function saveState(opts = {}) {
  syncUserSessionAvatarFromPlayer();
  dedupePlayers();
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    stateVersion: STATE_VERSION,
    leagueResetAt,
    players,
    teams,
    matches,
    plannedSessions,
    planNotifications,
    pushSubscriptions,
    signupInvites,
    tombstones: leagueTombstones,
    userSession,
  }));
  if (opts.skipCloudPush) return;
  if (typeof BadmintonCloud !== 'undefined') {
    BadmintonCloud.touchLocalSave({
      mutation: true,
      scope: opts.cloudScope || (shouldDeferLeagueCloudPush() ? 'user' : 'all'),
    });
    if (BadmintonCloud.getUser()) {
      const pushOpts = opts.forceLeaguePush ? { force: true } : {};
      if (opts.immediatePush) BadmintonCloud.flushPush(pushOpts).catch(() => {});
      else BadmintonCloud.schedulePush();
    } else if (isRefereeLeaguePushActive()) {
      const pushOpts = opts.forceLeaguePush ? { force: true } : {};
      if (opts.immediatePush) BadmintonCloud.flushLeaguePush(pushOpts).catch(() => {});
      else BadmintonCloud.scheduleLeaguePush();
    }
  }
}

function getPlayer(id) {
  if (id == null) return null;
  const nid = Number(id);
  return players.find(p => Number(p.id) === nid) || null;
}

function maxTombstoneId(kind) {
  const ts = leagueTombstones[kind] || {};
  return Object.keys(ts).reduce((max, key) => {
    const n = parseInt(key, 10);
    return Number.isNaN(n) ? max : Math.max(max, n);
  }, 0);
}

function nextEntityId(items, kind) {
  const fromItems = (items || []).reduce((max, x) => Math.max(max, x.id || 0), 0);
  return Math.max(fromItems, maxTombstoneId(kind)) + 1;
}

function nextPlayerId() {
  return nextEntityId(players, 'players');
}

function nextTeamId() {
  return nextEntityId(teams, 'teams');
}

function nextMatchId() {
  return nextEntityId(matches, 'matches');
}

function getTeam(id) {
  return teams.find(t => t.id === id);
}

function isMatchRosterComplete(m) {
  if (!m) return false;
  const a = (m.teamA || []).filter(id => id != null);
  const b = (m.teamB || []).filter(id => id != null);
  if (!a.length || !b.length) return false;
  const isDoubles = a.length > 1 || b.length > 1;
  return isDoubles ? (a.length >= 2 && b.length >= 2) : true;
}

function isMatchPlayableLive(m) {
  return isMatchLiveActive(m) && !isMatchEditMode(m) && isMatchRosterComplete(m);
}

function getLiveBusyPlayerIds() {
  const ids = new Set();
  matches.filter(isMatchPlayableLive).forEach(m => {
    getMatchPlayerIds(m).forEach(id => {
      if (id != null) ids.add(id);
    });
  });
  return ids;
}

function isDraftToday(draft) {
  return (draft?.date || todayIso()) === todayIso();
}

function getDraftBusyPlayerIds(draft) {
  if (!isDraftToday(draft)) return new Set();
  const ids = getLiveBusyPlayerIds();
  // v331: przy zmianie składów mecz źródłowy kończy się dopiero po „Rozpocznij mecz” — jego gracze nie są „w grze”
  const src = draft?.rotationSourceId != null ? matches.find(x => x.id === draft.rotationSourceId) : null;
  if (src) getMatchPlayerIds(src).forEach(id => ids.delete(id));
  return ids;
}

function getOpposingSlotPlayerIds(draft, side) {
  const otherSlots = side === 'A'
    ? (draft.type === 'doubles' ? ['b1', 'b2'] : ['b1'])
    : (draft.type === 'doubles' ? ['a1', 'a2'] : ['a1']);
  return otherSlots.map(s => draft.slots[s]).filter(id => id != null);
}

function teamHasPlayerConflict(draft, team, side) {
  const currentId = side === 'A' ? draft.teamIdA : draft.teamIdB;
  if (team.id === currentId) return false;
  const opposing = getOpposingSlotPlayerIds(draft, side);
  if (!opposing.length) return false;
  return team.playerIds.some(id => opposing.includes(id));
}

function getTeamUnavailableReason(draft, team, side) {
  const teamId = side === 'A' ? draft.teamIdA : draft.teamIdB;
  const busyIds = getDraftBusyPlayerIds(draft);
  if (isTeamBusy(team, busyIds) && team.id !== teamId) return 'busy';
  if (teamHasPlayerConflict(draft, team, side)) return 'conflict';
  return null;
}

function isTeamBusy(team, busyIds) {
  return team.playerIds.some(id => busyIds.has(id));
}

function pickRandomTeamName(excludeTeamId = null) {
  const pool = RANDOM_TEAM_NAMES.filter(n =>
    n.length <= MAX_PLAYER_TEAM_NAME_LEN && !isTeamNameTaken(n, excludeTeamId)
  );
  if (pool.length) return pool[Math.floor(Math.random() * pool.length)];
  let i = teams.length + 1;
  while (isTeamNameTaken(`Drużyna ${i}`, excludeTeamId)) i += 1;
  return clampPlayerOrTeamName(`Drużyna ${i}`);
}

function formatTeamLabel(playerIds, draft = null) {
  return clampPlayerOrTeamName(playerIds.map(id => getPlayerNameForDraft(id, draft)).join(' & '));
}

function getPlayerNameForDraft(id, draft = null, m = null) {
  if (id < 0 && draft?.pendingGuests) {
    const slot = Object.entries(draft.slots || {}).find(([, v]) => v === id)?.[0];
    if (slot && draft.pendingGuests[slot]) return draft.pendingGuests[slot];
  }
  return getPlayerName(id, m);
}

function teamNameFieldShowsClear(value, autoLabel = '') {
  const v = String(value ?? '').trim();
  if (!v) return false;
  if (autoLabel && v.toLowerCase() === String(autoLabel).trim().toLowerCase()) return false;
  return true;
}

function updateTeamNameFieldChrome(input) {
  if (!input) return;
  const wrap = input.closest('.team-name-field');
  if (!wrap) return;
  const clearBtn = wrap.querySelector('.team-name-field__clear');
  if (!clearBtn) return;
  const autoLabel = input.dataset.autoLabel || '';
  clearBtn.classList.toggle('team-name-field__clear--hidden', !teamNameFieldShowsClear(input.value, autoLabel));
}

function syncAllTeamNameFieldChrome() {
  document.querySelectorAll('.team-name-field__input').forEach(updateTeamNameFieldChrome);
}

function renderTeamNameField({
  inputId = '',
  inputAttrs = '',
  value = '',
  placeholder = '',
  autoLabel = '',
  diceAction,
  diceAttrs = '',
  clearAction,
  clearAttrs = '',
}) {
  const showClear = teamNameFieldShowsClear(value, autoLabel);
  const autoAttr = autoLabel ? ` data-auto-label="${escAttr(autoLabel)}"` : '';
  return `
    <div class="team-name-field">
      <input class="profile-card__input team-name-field__input"${inputId ? ` id="${inputId}"` : ''} type="text" placeholder="${escAttr(placeholder)}" value="${escAttr(value)}" maxlength="${MAX_PLAYER_TEAM_NAME_LEN}"${autoAttr} ${inputAttrs}>
      <button class="team-name-field__clear${showClear ? '' : ' team-name-field__clear--hidden'}" data-action="${clearAction}" ${clearAttrs} type="button" aria-label="Wyczyść nazwę">${TEAM_NAME_CLEAR_ICON}</button>
      <button class="team-name-field__dice" data-action="${diceAction}" ${diceAttrs} type="button" aria-label="Losuj nazwę drużyny">${DICE_ICON}</button>
    </div>`;
}

function getTeamDisplayLines(team, draft = null) {
  const playersLabel = formatTeamLabel(team.playerIds, draft);
  const name = team.name?.trim() || '';
  const isAutoName = !name || name.toLowerCase() === playersLabel.toLowerCase();
  if (isAutoName) return { title: playersLabel, subtitle: null };
  return { title: name, subtitle: playersLabel };
}

function sortTeamsForPicker(list, draft, side) {
  const avail = [];
  const busy = [];
  list.forEach(t => {
    const reason = getTeamUnavailableReason(draft, t, side);
    if (reason === 'busy') busy.push(t);
    else avail.push(t);
  });
  const byTitle = (a, b) => getTeamDisplayLines(a, draft).title.localeCompare(getTeamDisplayLines(b, draft).title, 'pl');
  avail.sort(byTitle);
  busy.sort(byTitle);
  return [...avail, ...busy];
}

function getPlayerSlotDisplay(draft, slot) {
  const id = draft.slots[slot];
  if (!id) return null;
  const p = getPlayer(id);
  if (!p) {
    if (draft.pendingGuests?.[slot]) return { name: draft.pendingGuests[slot], meta: 'gość' };
    return { name: '?' };
  }
  if (p.isGuest) return { name: p.displayName, meta: 'gość' };
  return { name: p.displayName };
}

/* ---------- v336: wybór z kafelków (zdjęcia) zamiast listy rozwijanej ---------- */

function renderPickerTilePlayer(p, { action, slot, busy = false, active = false }) {
  return `<button type="button" class="pick-tile${active ? ' pick-tile--active' : ''}${busy ? ' pick-tile--busy' : ''}" ${busy ? 'disabled' : `data-action="${action}" data-slot="${slot}" data-player-id="${p.id}"`}>
      ${renderAvatarHtml(p.displayName, getPlayerAvatarUrl(p.id), 'avatar-sm')}
      <span class="pick-tile__name">${escAttr(p.displayName)}</span>
      ${busy ? '<span class="pick-tile__meta"><span class="pick-tile__dot"></span>w grze</span>' : ''}
    </button>`;
}

/** Drużyna = zaokrąglony kwadrat (zawodnik = kółko): zdjęcie drużyny albo dwa mini-zdjęcia graczy w kwadracie. */
function renderTeamTileAvatar(t) {
  if (t.avatarUrl) return renderAvatarHtml(t.name || 'Drużyna', t.avatarUrl, 'avatar-sm', { shape: AVATAR_SHAPE_TEAM, border: 'accent' });
  const faces = (t.playerIds || []).slice(0, 2).map(id => {
    const p = getPlayer(id);
    return renderAvatarHtml(p?.displayName || '?', getPlayerAvatarUrl(id), 'avatar-xs', { border: 'none' });
  }).join('');
  return `<span class="team-tile-avatar">${faces}</span>`;
}

function renderPickerTileTeam(t, draft, side, { busy = false, active = false }) {
  const title = getTeamDisplayLines(t, draft).title;
  return `<button type="button" class="pick-tile pick-tile--team${active ? ' pick-tile--active' : ''}${busy ? ' pick-tile--busy' : ''}" ${busy ? 'disabled' : `data-action="pick-existing-team" data-side="${side}" data-team-id="${t.id}"`}>
      ${renderTeamTileAvatar(t)}
      <span class="pick-tile__name">${escAttr(title)}</span>
      ${busy ? '<span class="pick-tile__meta"><span class="pick-tile__dot"></span>w grze</span>' : ''}
    </button>`;
}

/** v344: debel — zakładki zamiast długiej listy; naraz widać tylko jedną grupę. */
function renderTabbedTilePicker({ draft, slot, side, presentList, regs, guests, tile, present }) {
  const teamId = side === 'A' ? draft.teamIdA : draft.teamIdB;
  const teamList = sortTeamsForPicker(teams, draft, side)
    .filter(t => getTeamUnavailableReason(draft, t, side) !== 'conflict');
  const teamTile = t => renderPickerTileTeam(t, draft, side, {
    busy: getTeamUnavailableReason(draft, t, side) === 'busy',
    active: t.id === teamId,
  });
  // najpierw drużyny, w których obie osoby są na hali; reszta dopiero na życzenie
  const here = teamList.filter(t => t.playerIds.every(id => present.has(Number(id))));
  const away = teamList.filter(t => !here.includes(t));
  const tabs = [
    { id: 'present', label: 'Na hali', n: presentList.length },
    { id: 'teams', label: 'Drużyny', n: teamList.length },
    { id: 'regs', label: presentList.length ? 'Pozostali' : 'Zawodnicy', n: regs.length },
    { id: 'guests', label: 'Goście', n: 1 },
  ].filter(t => t.n);
  const active = tabs.some(t => t.id === draft.pickTab) ? draft.pickTab : tabs[0].id;
  let body;
  if (active === 'teams') {
    const showAll = draft.pickAllTeams || !here.length;
    body = `<div class="pick-grid pick-grid--teams">${(showAll ? [...here, ...away] : here).map(teamTile).join('')}</div>
      ${!showAll && away.length ? `<button type="button" class="pick-tabs__more" data-action="pick-all-teams">Pokaż też drużyny spoza hali (${away.length})</button>` : ''}`;
  } else {
    const list = active === 'present' ? presentList : active === 'regs' ? regs : guests;
    const add = active === 'guests'
      ? `<button type="button" class="pick-tile pick-tile--add" data-action="pick-new-guest" data-slot="${slot}"><span class="pick-tile__plus">+</span><span class="pick-tile__name">Nowy gość</span></button>`
      : '';
    body = `<div class="pick-grid">${list.map(tile).join('')}${add}</div>`;
  }
  return `
    <div class="pick-tabs" role="tablist">${tabs.map(t => `<button type="button" class="pick-tabs__btn${t.id === active ? ' pick-tabs__btn--active' : ''}" data-action="pick-tab" data-tab="${t.id}" role="tab" aria-selected="${t.id === active ? 'true' : 'false'}">${t.label}</button>`).join('')}</div>
    <div class="pick-tabs__body">${body}</div>`;
}

function renderTilePickerGrid(draft, slot) {
  const selected = draft.slots[slot];
  const excluded = getExcludedPlayerIds(draft, slot);
  const busyIds = getDraftBusyPlayerIds(draft);
  // v364: „Na hali” tylko w deblu; zaznaczenia zostają w szkicu na powrót do debla
  const present = new Set(draft.type === 'doubles' ? normalizePresentIds(draft.presentIds) : []);
  const byName = (a, b) => a.displayName.localeCompare(b.displayName, 'pl');
  const visible = players.filter(p => !excluded.includes(p.id) || p.id === selected);
  const isBusy = p => busyIds.has(p.id) && p.id !== selected;
  const busyLast = list => [...list.filter(p => !isBusy(p)), ...list.filter(isBusy)];
  const presentList = busyLast(visible.filter(p => present.has(p.id)).sort(byName));
  const regs = busyLast(visible.filter(p => !present.has(p.id) && !p.isGuest).sort(byName));
  const guests = busyLast(visible.filter(p => !present.has(p.id) && p.isGuest).sort(byName));
  const tile = p => renderPickerTilePlayer(p, { action: 'pick-player', slot, busy: isBusy(p), active: p.id === selected });
  const side = draftSlotSide(slot);
  const isDoublesSlot = draft.type === 'doubles' && (side === 'A' || side === 'B') && !newTeamOpen;
  if (isDoublesSlot) return renderTabbedTilePicker({ draft, slot, side, presentList, regs, guests, tile, present });
  let html = '';
  if (presentList.length) html += `<div class="pick-grid__section">Na hali</div><div class="pick-grid">${presentList.map(tile).join('')}</div>`;
  if (regs.length) html += `<div class="pick-grid__section">${presentList.length ? 'Pozostali zawodnicy' : 'Zawodnicy'}</div><div class="pick-grid">${regs.map(tile).join('')}</div>`;
  if (guests.length) html += `<div class="pick-grid__section">Goście</div><div class="pick-grid">${guests.map(tile).join('')}</div>`;
  html += `<div class="pick-grid pick-grid--add"><button type="button" class="pick-tile pick-tile--add" data-action="pick-new-guest" data-slot="${slot}"><span class="pick-tile__plus">+</span><span class="pick-tile__name">Nowy gość</span></button></div>`;
  return html;
}

// v343: „poszedł / poszła” zgadywane z imienia (brak płci w danych): imię na -a = kobieta, z wyjątkami
const MALE_NAMES_ENDING_A = new Set(['kuba', 'barnaba', 'kosma', 'bonawentura', 'jarema', 'zawisza', 'sasza', 'misza', 'nikita', 'luca', 'andrea', 'jonasza', 'kostka']);
function isLikelyFemaleName(name) {
  const first = String(name || '').trim().split(/[\s._-]+/)[0].toLowerCase().replace(/[^a-ząćęłńóśźż]/g, '');
  return first.length > 1 && first.endsWith('a') && !MALE_NAMES_ENDING_A.has(first);
}

function guessPolishLeftVerb(name) {
  return isLikelyFemaleName(name) ? 'poszła' : 'poszedł';
}

function renderSlotTileButton(draft, slot, extraCls = '') {
  const pid = draft.slots[slot];
  const p = pid ? getPlayer(pid) : null;
  const display = getPlayerSlotDisplay(draft, slot);
  const open = draft.openPlayerPickerSlot === slot;
  // v342: miejsce zwolnione przez odznaczenie z hali — żółte wyróżnienie z podpisem
  const leftId = !display && draft.leftSlots ? draft.leftSlots[slot] : null;
  const leftName = leftId ? getPlayerName(leftId) : '';
  return `<button type="button" class="slot-tile${display ? ' slot-tile--filled' : ''}${open ? ' slot-tile--open' : ''}${leftName ? ' slot-tile--left' : ''}${extraCls}" data-action="toggle-player-picker" data-slot="${slot}" aria-expanded="${open ? 'true' : 'false'}">
      ${p ? renderAvatarHtml(p.displayName, getPlayerAvatarUrl(p.id), 'avatar-sm') : '<span class="slot-tile__empty-avatar"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></span>'}
      <span class="slot-tile__name">${display ? escAttr(display.name) : 'Wybierz'}</span>
      ${display?.meta ? `<span class="slot-tile__meta">${display.meta}</span>` : ''}
      ${leftName ? `<span class="slot-tile__meta slot-tile__left-note">${escAttr(leftName)} ${guessPolishLeftVerb(leftName)}</span>` : ''}
    </button>`;
}

function renderPlayerPickerDropdown(draft, slot) {
  const open = draft.openPlayerPickerSlot === slot;
  return `
    <div class="dropdown-picker tile-picker${open ? ' tile-picker--open' : ''}" data-player-picker="${slot}">
      ${renderSlotTileButton(draft, slot)}
      ${open ? `<div class="tile-picker__panel">${renderTilePickerGrid(draft, slot)}</div>` : ''}
    </div>`;
}

function samePlayerSet(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  const sa = [...a].sort((x, y) => x - y);
  const sb = [...b].sort((x, y) => x - y);
  return sa.every((id, i) => id === sb[i]);
}

function findTeamByPlayerIds(playerIds) {
  return teams.find(t => samePlayerSet(t.playerIds, playerIds));
}

function registerTeam(name, avatarUrl, playerIds) {
  if (!playerIds?.length || playerIds.some(id => !id || id < 0)) return null;
  const byPlayers = findTeamByPlayerIds(playerIds);
  if (byPlayers) {
    if (avatarUrl && !byPlayers.avatarUrl) byPlayers.avatarUrl = avatarUrl;
    return byPlayers.id;
  }
  const trimmed = name.trim() || formatTeamLabel(playerIds);
  const clamped = clampPlayerOrTeamName(trimmed);
  const byName = teams.find(t => t.name.trim().toLowerCase() === clamped.toLowerCase());
  if (byName && samePlayerSet(byName.playerIds, playerIds)) {
    if (avatarUrl && !byName.avatarUrl) byName.avatarUrl = avatarUrl;
    return byName.id;
  }
  let finalName = clamped;
  if (isTeamNameTaken(finalName)) {
    if (name.trim()) return null;
    // automatyczna nazwa (imiona) zajęta przez inną parę → „Imię & Imię 2”
    for (let n = 2; n < 100 && isTeamNameTaken(finalName); n += 1) {
      const suffix = ` ${n}`;
      finalName = clampPlayerOrTeamName(clamped.slice(0, MAX_PLAYER_TEAM_NAME_LEN - suffix.length) + suffix);
    }
    if (isTeamNameTaken(finalName)) return null;
  }
  const id = nextTeamId();
  teams.push({ id, name: finalName, avatarUrl: avatarUrl || null, playerIds: [...playerIds] });
  return id;
}

function saveTeamFromDraft(draft, side, playerIds) {
  if (!playerIds?.length || playerIds.some(id => !id || id < 0)) return null;
  const mode = side === 'A' ? draft.teamModeA : draft.teamModeB;
  const meta = side === 'A' ? draft.teamMetaA : draft.teamMetaB;
  if (mode === 'existing') {
    const id = side === 'A' ? draft.teamIdA : draft.teamIdB;
    if (id) {
      const t = getTeam(id);
      if (t && meta.avatarUrl) t.avatarUrl = meta.avatarUrl;
      return id;
    }
  }
  const existing = findTeamByPlayerIds(playerIds);
  if (existing) {
    if (meta.avatarUrl && !existing.avatarUrl) existing.avatarUrl = meta.avatarUrl;
    return existing.id;
  }
  // v339: każda para w deblu zapisuje się jako drużyna (także z gośćmi) — bez przełącznika „Zapisz drużynę”
  return registerTeam(meta.name, meta.avatarUrl, playerIds);
}

function applyExistingTeamToDraft(draft, side, teamId) {
  const team = getTeam(teamId);
  if (!team) return;
  const slots = side === 'A' ? ['a1', 'a2'] : ['b1', 'b2'];
  draft.slots[slots[0]] = team.playerIds[0];
  draft.slots[slots[1]] = team.playerIds[1];
  const meta = { name: team.name, avatarUrl: team.avatarUrl };
  if (side === 'A') {
    draft.teamIdA = teamId;
    draft.teamMetaA = { ...meta };
    draft.teamModeA = 'existing';
  } else {
    draft.teamIdB = teamId;
    draft.teamMetaB = { ...meta };
    draft.teamModeB = 'existing';
  }
}

function draftSlotSide(slot) {
  if (!slot) return null;
  if (slot.startsWith('a')) return 'A';
  if (slot.startsWith('b')) return 'B';
  return null;
}

function validateDraftTeamsBeforeCreate(draft, teamA, teamB) {
  for (const entry of [
    { side: 'A', ids: teamA, mode: draft.teamModeA, save: draft.saveTeamA, meta: draft.teamMetaA },
    { side: 'B', ids: teamB, mode: draft.teamModeB, save: draft.saveTeamB, meta: draft.teamMetaB },
  ]) {
    if (entry.mode !== 'create') continue;
    const rawName = entry.meta.name.trim() || formatTeamLabel(entry.ids, draft);
    const err = teamNameError(rawName);
    if (err) return `Drużyna ${entry.side}: ${err}`;
  }
  return null;
}

function isNameTaken(name, excludeId = null) {
  const norm = name.trim().toLowerCase();
  if (!norm) return false;
  return players.some(p => p.id !== excludeId && p.displayName.trim().toLowerCase() === norm);
}

function isTeamNameTaken(name, excludeTeamId = null) {
  const norm = clampPlayerOrTeamName(name).trim().toLowerCase();
  if (!norm) return false;
  return teams.some(t => t.id !== excludeTeamId && t.name.trim().toLowerCase() === norm);
}

function normalizeTeamNameKey(name) {
  return clampPlayerOrTeamName(name).toLowerCase();
}

function countTeamMatchRefs(teamId) {
  let n = 0;
  matches.forEach(m => {
    if (m.teamMeta?.A?.teamId === teamId) n += 1;
    if (m.teamMeta?.B?.teamId === teamId) n += 1;
  });
  return n;
}

function mergeTeamInto(canonicalId, duplicateId) {
  if (canonicalId === duplicateId) return false;
  const canonical = getTeam(canonicalId);
  const duplicate = getTeam(duplicateId);
  if (!canonical || !duplicate) return false;
  if (!canonical.avatarUrl && duplicate.avatarUrl) canonical.avatarUrl = duplicate.avatarUrl;
  const canonicalKey = normalizeTeamNameKey(canonical.name);
  matches.forEach(m => {
    let touched = false;
    for (const side of ['A', 'B']) {
      const meta = m.teamMeta?.[side];
      if (!meta) continue;
      const ids = side === 'A' ? m.teamA : m.teamB;
      if (meta.teamId === duplicateId) {
        meta.teamId = canonicalId;
        meta.name = canonical.name;
        if (!meta.avatarUrl && canonical.avatarUrl) meta.avatarUrl = canonical.avatarUrl;
        touched = true;
        continue;
      }
      if (!meta.teamId && ids.length >= 2 && normalizeTeamNameKey(meta.name) === canonicalKey
        && samePlayerSet(ids, canonical.playerIds)) {
        meta.teamId = canonicalId;
        meta.name = canonical.name;
        if (!meta.avatarUrl && canonical.avatarUrl) meta.avatarUrl = canonical.avatarUrl;
        touched = true;
      }
    }
    if (touched) touchMatchUpdated(m);
  });
  recordLeagueTombstone('teams', duplicateId);
  teams = teams.filter(t => t.id !== duplicateId);
  touchTeamUpdated(canonical);
  return true;
}

function mergeDuplicateTeamsByName() {
  const groups = new Map();
  teams.forEach(t => {
    const key = normalizeTeamNameKey(t.name);
    if (!key) return;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  });
  let changed = false;
  groups.forEach(group => {
    if (group.length < 2) return;
    group.sort((a, b) => {
      const refDiff = countTeamMatchRefs(b.id) - countTeamMatchRefs(a.id);
      if (refDiff) return refDiff;
      return a.id - b.id;
    });
    const canonical = group[0];
    for (let i = 1; i < group.length; i += 1) {
      if (mergeTeamInto(canonical.id, group[i].id)) changed = true;
    }
  });
  return changed;
}

function mergeDuplicateTeamsByRoster() {
  const groups = new Map();
  teams.forEach(t => {
    const key = [...t.playerIds].sort((a, b) => a - b).join(',');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  });
  let changed = false;
  groups.forEach(group => {
    if (group.length < 2) return;
    group.sort((a, b) => {
      const refDiff = countTeamMatchRefs(b.id) - countTeamMatchRefs(a.id);
      if (refDiff) return refDiff;
      return a.id - b.id;
    });
    const canonical = group[0];
    for (let i = 1; i < group.length; i += 1) {
      if (mergeTeamInto(canonical.id, group[i].id)) changed = true;
    }
  });
  return changed;
}

function relinkOrphanTeamMetas() {
  let changed = false;
  matches.forEach(m => {
    for (const side of ['A', 'B']) {
      const meta = m.teamMeta?.[side];
      if (!meta) continue;
      const ids = side === 'A' ? m.teamA : m.teamB;
      if (ids.length < 2) continue;
      const byRoster = findTeamByPlayerIds(ids);
      if (byRoster && meta.teamId !== byRoster.id) {
        meta.teamId = byRoster.id;
        meta.name = byRoster.name;
        if (!meta.avatarUrl && byRoster.avatarUrl) meta.avatarUrl = byRoster.avatarUrl;
        touchMatchUpdated(m);
        changed = true;
        continue;
      }
      if (meta.teamId || !byRoster) continue;
      meta.teamId = byRoster.id;
      meta.name = byRoster.name;
      if (!meta.avatarUrl && byRoster.avatarUrl) meta.avatarUrl = byRoster.avatarUrl;
      touchMatchUpdated(m);
      changed = true;
    }
  });
  return changed;
}

function teamNameError(raw, excludeTeamId = null, emptyMsg = 'Podaj nazwę drużyny') {
  const err = playerOrTeamNameError(raw, emptyMsg);
  if (err) return err;
  if (isTeamNameTaken(clampPlayerOrTeamName(raw), excludeTeamId)) return 'Drużyna o tej nazwie już istnieje';
  return null;
}

/** v344: „dziś” według czasu z internetu (nagłówek Date serwera), w lokalnej strefie telefonu. */
var serverClockOffsetMs = 0; // var: todayIso() bywa wołane przy starcie, zanim kod tu dojdzie

function dateToLocalIso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function todayIso() {
  return dateToLocalIso(new Date(Date.now() + serverClockOffsetMs));
}

async function syncServerClock() {
  try {
    const t0 = Date.now();
    const res = await fetch(`./manifest.json?clock=${t0}`, { method: 'HEAD', cache: 'no-store' });
    const header = res.headers.get('date');
    const server = header ? Date.parse(header) : NaN;
    if (!Number.isFinite(server)) return;
    const offset = server - (t0 + Date.now()) / 2;
    // drobne różnice (sekundy) pomijamy; liczy się zły dzień w telefonie
    serverClockOffsetMs = Math.abs(offset) > 60000 ? offset : 0;
  } catch { /* offline — zostaje zegar telefonu */ }
}

syncServerClock();
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncServerClock(); });

function yesterdayIso() {
  const d = new Date(`${todayIso()}T12:00:00`);
  d.setDate(d.getDate() - 1);
  return dateToLocalIso(d);
}

function isMatchArchive(m) {
  return m.isArchive === true || m.date < todayIso();
}

function matchHasStoredTiming(m) {
  if ((m.matchClock?.elapsedSec || 0) > 0) return true;
  if ((m.sets || []).some(s => s.status === 'finished' && (s.durationSec || 0) > 0)) return true;
  if ((m.matchTiming?.restSec || 0) > 0) return true;
  if ((m.matchTiming?.breakPeriods || []).some(p => (p || 0) > 0)) return true;
  if (m.warmupStartedAt && m.firstSetStartedAt) return true;
  return false;
}

function isManualArchiveMatch(m) {
  return isMatchArchive(m) && !matchHasStoredTiming(m);
}

function isMatchLiveActive(m) {
  return m.status === 'active' && !isMatchArchive(m);
}

/** v349: kolejna gra serii (po zmianie składów) — bez rozgrzewki. */
function isSeriesFollowUp(m) {
  return m?.rotationFromMatchId != null;
}

function isServeDuelActive(m) {
  return !!m?.serveDuel;
}

function isServeDuelStarter(m) {
  if (!m?.serveDuel) return false;
  if (canRefereeScore(m)) return true;
  const starterId = m.serveDuel.startedByPlayerId;
  if (starterId == null) return false;
  return userSession.playerId === starterId;
}

function canShowServePicker(m) {
  if (!isServeDuelActive(m) || !isServeDuelStarter(m)) return false;
  return servePickerMatchId === m.id || !!servePickerPhase;
}

function migrateServePendingMatch(m) {
  if (!m?.liveSet || m.liveSet.status !== 'serve_pending') return m;
  const n = m.liveSet.n;
  m.serveDuel = {
    startedAt: Date.now(),
    serveSec: m.liveSet.serveSec || 0,
    serveTickAt: Date.now(),
  };
  delete m.liveSet;
  m.sets = (m.sets || []).filter(s => !(s.status === 'live' && s.n === n));
  return m;
}

function getTimingPhase(m) {
  if (!isMatchLiveActive(m) || isMatchEditMode(m)) return null;
  if (isServeDuelActive(m)) return 'serve_duel';
  if (m.liveSet?.status === 'running') return 'live';
  if (m.liveSet?.status === 'paused') return 'set_pause';
  if (!hasFinishedSets(m)) return 'warmup';
  return 'inter_break';
}

function getMatchPhase(m) {
  const phase = getTimingPhase(m);
  if (phase === 'inter_break') return 'break';
  if (phase === 'set_pause') return 'live';
  return phase;
}

function hasMatchClockStarted(m) {
  return !!m.firstSetStartedAt;
}

function getPhaseElapsed(m) {
  const started = m.matchTiming?.phaseStartedAt;
  if (!started) return 0;
  return Math.floor((Date.now() - started) / 1000);
}

function getPreMatchElapsed(m) {
  if (hasMatchClockStarted(m)) return 0;
  if (m.warmupStartedAt) return Math.floor((Date.now() - m.warmupStartedAt) / 1000);
  return getPhaseElapsed(m);
}

function getInterBreakElapsed(m) {
  if (getTimingPhase(m) !== 'inter_break') return 0;
  return getPhaseElapsed(m);
}

function shouldShowPreMatchSubClock(m) {
  return isMatchLiveActive(m) && !isMatchEditMode(m) && !hasMatchClockStarted(m) && !isSeriesFollowUp(m);
}

function shouldShowBreakSubClock(m) {
  return isMatchLiveActive(m) && !isMatchEditMode(m) && getTimingPhase(m) === 'inter_break';
}

function resetMatchToWarmup(m) {
  m.matchClock = { elapsedSec: 0, status: 'idle', lastTickAt: null, startedAt: null };
  delete m.firstSetStartedAt;
  delete m.serveDuel;
  const now = Date.now();
  m.warmupStartedAt = now;
  m.matchTiming = { restSec: 0, breakPeriods: [], phase: 'warmup', phaseStartedAt: now };
}

function needsServePicker(m) {
  return !hasFinishedSets(m) && !isMatchArchive(m) && !reopenMatchEdit;
}

function isRestPhase(phase) {
  return phase === 'set_pause' || phase === 'inter_break' || phase === 'break';
}

function ensureMatchTiming(m) {
  if (!m.matchTiming) {
    m.matchTiming = {
      restSec: 0,
      breakPeriods: [],
      phase: getTimingPhase(m) || 'warmup',
      phaseStartedAt: Date.now(),
    };
  }
  if (!m.matchTiming.breakPeriods) m.matchTiming.breakPeriods = [];
  if (m.matchTiming.phase === 'break') {
    m.matchTiming.phase = getTimingPhase(m) || 'warmup';
  }
  return m.matchTiming;
}

function syncMatchPhase(m, opts = {}) {
  if (!isMatchLiveActive(m)) return;
  const timing = ensureMatchTiming(m);
  const phase = getTimingPhase(m);
  const now = Date.now();
  if (timing.phase === phase) return;
  const delta = Math.floor((now - (timing.phaseStartedAt || now)) / 1000);
  if (isRestPhase(timing.phase) && delta > 0) {
    timing.restSec = (timing.restSec || 0) + delta;
    if (timing.phase === 'inter_break') timing.breakPeriods.push(delta);
  }
  timing.phase = phase;
  timing.phaseStartedAt = now;
  saveState({ skipCloudPush: opts.silent === true });
}

function shouldFreezeMatchTiming(m) {
  return !isMatchLiveActive(m) || reopenMatchEdit;
}

function getTimingRest(m) {
  if (!m.matchTiming) return 0;
  let rest = m.matchTiming.restSec || 0;
  if (isRestPhase(getTimingPhase(m))) {
    rest += Math.floor((Date.now() - (m.matchTiming.phaseStartedAt || Date.now())) / 1000);
  }
  return rest;
}

function getAvgBreakDuration(m) {
  const periods = m.matchTiming?.breakPeriods || [];
  if (!periods.length) return 0;
  return Math.round(periods.reduce((s, x) => s + x, 0) / periods.length);
}

function hasFinishedSets(m) {
  return (m.sets || []).some(s => s.status === 'finished');
}

function isMatchEditMode(m) {
  return reopenMatchEdit && openMatchId === m.id;
}

/** Mecz zakończony, który został błędnie zostawiony jako active (np. po edycji + odświeżeniu). */
function repairStaleLiveMatchState(m) {
  m = migrateServePendingMatch(m);
  if (m.status !== 'active') return m;
  const liveRunning = m.liveSet && (m.liveSet.status === 'running' || m.liveSet.status === 'paused');
  if (liveRunning) return m;
  if (m.matchClock?.status === 'running') return m;
  if ((m.result === 'win' || m.result === 'draw') && hasFinishedSets(m)) {
    const fixed = { ...m, status: 'finished' };
    delete fixed.liveSet;
    return fixed;
  }
  if (hasFinishedSets(m) && !m.liveSet && m.matchClock?.status === 'stopped') {
    return { ...m, status: 'finished' };
  }
  return m;
}

function canCommitLiveSetForMatchEnd(m) {
  if (!m.liveSet) return false;
  const ls = m.liveSet;
  if (ls.scoreA === ls.scoreB) return false;
  if (ls.scoreA === 0 && ls.scoreB === 0) return false;
  return true;
}

function canEndMatch(m) {
  return hasFinishedSets(m) || canCommitLiveSetForMatchEnd(m);
}

function prepareMatchEnd(m) {
  m = matches.find(x => x.id === m.id) || m;
  if (!m.liveSet) return true;
  syncScoresFromSetForm(m);
  if (!canCommitLiveSetForMatchEnd(m)) {
    appAlert('Najpierw zakończ lub zapisz trwający set', 'warn');
    return false;
  }
  if (!commitLiveSet(m, true, { skipSettling: true })) return false;
  setPlayOpen = false;
  return true;
}

function canPickExistingTeam(draft, side) {
  if (!teams.length) return false;
  if (teams.length === 1) {
    const otherId = side === 'A' ? draft.teamIdB : draft.teamIdA;
    if (otherId) return false;
  }
  return true;
}

function applyDoublesTeamDefaults(draft) {
  const hasTeams = teams.length > 0;
  draft.teamModeA = hasTeams ? 'existing' : 'create';
  draft.teamModeB = hasTeams ? 'existing' : 'create';
  draft.teamIdA = null;
  draft.teamIdB = null;
  draft.teamMetaA = { name: '', avatarUrl: null };
  draft.teamMetaB = { name: '', avatarUrl: null };
  draft.slots = { a1: null, a2: null, b1: null, b2: null };
}

function clearConflictingOtherTeam(draft, side) {
  const otherSide = side === 'A' ? 'B' : 'A';
  const otherTeamId = otherSide === 'A' ? draft.teamIdA : draft.teamIdB;
  if (!otherTeamId) return;
  const otherTeam = getTeam(otherTeamId);
  const pickedId = side === 'A' ? draft.teamIdA : draft.teamIdB;
  const pickedTeam = getTeam(pickedId);
  if (!otherTeam || !pickedTeam) return;
  if (!otherTeam.playerIds.some(id => pickedTeam.playerIds.includes(id))) return;
  if (otherSide === 'A') {
    draft.teamIdA = null;
    draft.slots.a1 = null;
    draft.slots.a2 = null;
    draft.teamMetaA = { name: '', avatarUrl: null };
  } else {
    draft.teamIdB = null;
    draft.slots.b1 = null;
    draft.slots.b2 = null;
    draft.teamMetaB = { name: '', avatarUrl: null };
  }
}

/*
 * v322 — system punktacji seta.
 * 15 (BWF od 4.01.2027): do 15, od 14:14 przewaga 2 pkt, przy 20:20 decyduje kolejny punkt (max 21:20).
 * 21 (dawny): do 21, od 20:20 przewaga 2 pkt, max 30.
 * Mecz pamięta system w `m.setPoints`; stare mecze bez tego pola — wykrywane z wyników.
 */
const DEFAULT_SET_POINTS = 15;

function inferSetPointsFromSets(m) {
  for (const s of m?.sets || []) {
    if (s.status === 'live') continue;
    const max = Math.max(s.scoreA || 0, s.scoreB || 0);
    const min = Math.min(s.scoreA || 0, s.scoreB || 0);
    // 21:20 jest możliwe tylko w systemie do 15; wynik 21+ z przewagą 2 lub więcej → do 21
    if (max >= 22 || (max === 21 && min <= 19)) return 21;
  }
  return null;
}

function getMatchSetPoints(m) {
  if (m?.setPoints === 15 || m?.setPoints === 21) return m.setPoints;
  return inferSetPointsFromSets(m) || DEFAULT_SET_POINTS;
}

function getSetPointsCap(target) {
  return target === 21 ? 30 : 21;
}

function isSetComplete(scoreA, scoreB, target = DEFAULT_SET_POINTS) {
  const max = Math.max(scoreA, scoreB);
  const min = Math.min(scoreA, scoreB);
  const margin = max - min;
  if (max >= getSetPointsCap(target)) return true;
  return max >= target && margin >= 2;
}

function recalcMatchScores(m) {
  const sets = (m.sets || []).filter(s => s.status !== 'live');
  m.scoreA = sets.filter(s => s.scoreA > s.scoreB).length;
  m.scoreB = sets.filter(s => s.scoreB > s.scoreA).length;
}

function recalcMatchResult(m) {
  if (m.status !== 'finished') return;
  recalcMatchScores(m);
  if (m.scoreA === m.scoreB) {
    m.result = 'draw';
    m.winnerId = null;
  } else {
    m.result = 'win';
    const team = getWinningTeamIds(m);
    m.winnerId = team ? team[0] : null;
  }
}

function resolveMatchGuests(m) {
  if (!m.tempGuests || !Object.keys(m.tempGuests).length) return;
  const map = {};
  Object.entries(m.tempGuests).forEach(([tempId, name]) => {
    const trimmed = clampPlayerOrTeamName(name);
    if (!trimmed) return;
    let id;
    const existing = players.find(p => p.displayName.trim().toLowerCase() === trimmed.toLowerCase());
    if (existing) {
      id = existing.id;
    } else {
      id = nextPlayerId();
      players.push({
        id,
        displayName: trimmed,
        isGuest: true,
        ...(userSession.playerId ? { createdByPlayerId: userSession.playerId } : {}),
      });
    }
    map[parseInt(tempId, 10)] = id;
  });
  const replace = ids => ids.map(id => map[id] ?? id);
  m.teamA = replace(m.teamA);
  m.teamB = replace(m.teamB);
  delete m.tempGuests;
}

function getMatchPlayerIds(m) {
  return [...m.teamA, ...m.teamB];
}

function isGuestOnlyInMatch(guestId, matchId) {
  const p = getPlayer(guestId);
  if (!p?.isGuest) return false;
  return !matches.some(m => m.id !== matchId && getMatchPlayerIds(m).includes(guestId));
}

function guestHasEstablishedHistory(guestId, exceptMatchId = null) {
  return matches.some(m => {
    if (exceptMatchId != null && m.id === exceptMatchId) return false;
    if (!getMatchPlayerIds(m).includes(guestId)) return false;
    if (m.status === 'finished') return true;
    return (m.sets || []).some(s => s.status === 'finished');
  });
}

function scrubStaleGuestProvisional() {
  players.forEach(p => {
    if (!p?.isGuest || !p.guestProvisional) return;
    if (guestHasEstablishedHistory(p.id)) delete p.guestProvisional;
  });
}

function getRemovableCreatedGuests(m) {
  return (m.createdGuestIds || []).filter(id => {
    const p = getPlayer(id);
    if (!p?.isGuest || !isGuestOnlyInMatch(id, m.id)) return false;
    if (guestHasEstablishedHistory(id, m.id)) return false;
    if (p.spawnedInMatchId != null && p.spawnedInMatchId !== m.id) return false;
    return true;
  });
}

function removeOrphanGuestPlayer(guestId, matchId) {
  const p = getPlayer(guestId);
  if (!p?.isGuest || !isGuestOnlyInMatch(guestId, matchId)) return false;
  recordLeagueTombstone('players', guestId);
  players = players.filter(x => x.id !== guestId);
  teams = teams.map(t => ({
    ...t,
    playerIds: (t.playerIds || []).filter(id => id !== guestId),
  })).filter(t => t.playerIds.length >= 2);
  return true;
}

function cleanupGuestsForMatch(m) {
  if (m.status !== 'active') return;
  getRemovableCreatedGuests(m).forEach(id => removeOrphanGuestPlayer(id, m.id));
}

function clearMatchClockTicker() {
  if (matchClockInterval) {
    clearInterval(matchClockInterval);
    matchClockInterval = null;
  }
}

function ensureMatchClock(m) {
  if (!m.matchClock) m.matchClock = { elapsedSec: 0, status: 'idle', lastTickAt: null, startedAt: null };
  return m.matchClock;
}

function getMatchClockElapsed(m) {
  if (!m.matchClock || isManualArchiveMatch(m)) return 0;
  if (m.status === 'finished' || reopenMatchEdit) return m.matchClock.elapsedSec || 0;
  let sec = m.matchClock.elapsedSec || 0;
  if (m.matchClock.status === 'running' && m.matchClock.lastTickAt) {
    sec += Math.floor((Date.now() - m.matchClock.lastTickAt) / 1000);
  }
  return sec;
}

function tickMatchClock(m) {
  if (!m.matchClock || m.matchClock.status !== 'running') return;
  const now = Date.now();
  if (!m.matchClock.lastTickAt) {
    m.matchClock.lastTickAt = now;
    saveState({ skipCloudPush: true });
    return;
  }
  const delta = Math.floor((now - m.matchClock.lastTickAt) / 1000);
  if (delta > 0) {
    m.matchClock.elapsedSec += delta;
    m.matchClock.lastTickAt += delta * 1000; // v318: zachowaj ułamek sekundy (bez dryfu między telefonami)
    saveState({ skipCloudPush: true });
  }
}

function tickAllLiveMatches() {
  matches.forEach(m => {
    if (!isMatchLiveActive(m) || reopenMatchEdit) return;
    if (m.matchClock?.status === 'running') {
      tickMatchClock(m);
      syncMatchPhase(m);
    } else {
      syncMatchPhase(m, { silent: true });
    }
    if (m.liveSet?.status === 'running') tickLiveSet(m);
  });
  const openM = openMatchId ? matches.find(x => x.id === openMatchId) : null;
  if (openM && isMatchLiveActive(openM) && !reopenMatchEdit) {
    updateLiveTimingDOM(openM);
    if (setPlayOpen && openM.liveSet?.status === 'running') updateSetPlayClock(openM);
  }
}

function hasRunningLiveMatches() {
  return matches.some(m => {
    if (!isMatchLiveActive(m) || reopenMatchEdit) return false;
    if (m.matchClock?.status === 'running') return true;
    if (!hasMatchClockStarted(m)) return true;
    if (getTimingPhase(m) === 'inter_break') return true;
    const ls = m.liveSet;
    return !!(ls && ls.status === 'running');
  });
}

function clearLiveLeagueSync() {
  if (liveLeagueSyncInterval) {
    clearInterval(liveLeagueSyncInterval);
    liveLeagueSyncInterval = null;
  }
}

function ensureLiveLeagueSync() {
  if (typeof BadmintonCloud === 'undefined' || !BadmintonCloud.getUser()) {
    clearLiveLeagueSync();
    return;
  }
  if (!hasRunningLiveMatches()) {
    clearLiveLeagueSync();
    return;
  }
  if (liveLeagueSyncInterval) return;
  liveLeagueSyncInterval = setInterval(() => {
    if (!hasRunningLiveMatches()) {
      clearLiveLeagueSync();
      return;
    }
    if (BadmintonCloud.getUser()) BadmintonCloud.pushLeagueQuiet();
  }, 4000);
}

function startMatchClockTicker() {
  if (!hasRunningLiveMatches()) {
    clearMatchClockTicker();
    clearLiveLeagueSync();
    return;
  }
  ensureLiveLeagueSync();
  if (!matchClockInterval) {
    matchClockInterval = setInterval(() => {
      if (!hasRunningLiveMatches()) {
        clearMatchClockTicker();
        return;
      }
      tickAllLiveMatches();
    }, 1000);
  }
  tickAllLiveMatches();
}

function ensureMatchClockRunning(m) {
  if (!isMatchLiveActive(m) || reopenMatchEdit) return;
  if (!hasMatchClockStarted(m)) return;
  const mc = ensureMatchClock(m);
  if (mc.status === 'stopped') return;
  const now = Date.now();
  if (mc.status !== 'running') {
    mc.status = 'running';
    mc.lastTickAt = now;
    saveState();
  } else if (!mc.lastTickAt) {
    mc.lastTickAt = now;
    saveState();
  }
  startMatchClockTicker();
}

function ensureLiveMatchTickers() {
  let needsTicker = false;
  matches.forEach(m => {
    if (!isMatchLiveActive(m) || reopenMatchEdit) return;
    needsTicker = true;
    if (hasMatchClockStarted(m)) ensureMatchClockRunning(m);
    if (m.liveSet?.status === 'running') ensureSetTimerRunning(m);
    else if (isServeDuelActive(m)) ensureLivePhaseTimer(m);
  });
  if (needsTicker) startMatchClockTicker();
}

function startMatchClock(m) {
  const mc = ensureMatchClock(m);
  if (!mc.startedAt) mc.startedAt = Date.now();
  mc.status = 'running';
  mc.lastTickAt = Date.now();
  saveState();
  startMatchClockTicker();
}

function stopMatchClock(m) {
  const mc = m.matchClock;
  if (!mc) return;
  syncMatchPhase(m);
  if (mc.status === 'running') {
    mc.elapsedSec = getMatchClockElapsed(m);
    mc.status = 'stopped';
    mc.lastTickAt = null;
  }
  if (!hasRunningLiveMatches()) clearMatchClockTicker();
  saveState();
}

function updateMatchClockDOM(m) {
  const clockWrap = document.querySelector('.match-board__clock--display');
  const wrap = document.querySelector('.match-hero__subclocks') || clockWrap;
  clockWrap?.classList.toggle('match-board__clock--frozen', matchClockFrozen(m));
  if (wrap) {
    const showWarmup = shouldShowPreMatchSubClock(m);
    const showBreak = shouldShowBreakSubClock(m);
    let warmupEl = document.getElementById('match-warmup-clock');
    let breakEl = document.getElementById('match-break-clock');
    if (showWarmup && !warmupEl) {
      wrap.insertAdjacentHTML('beforeend', `<span class="match-board__clock-sub match-board__clock-sub--warmup" id="match-warmup-clock">${formatSportClock(getPreMatchElapsed(m))}</span>`);
    } else if (!showWarmup) warmupEl?.remove();
    if (showBreak && !breakEl) {
      wrap.insertAdjacentHTML('beforeend', `<span class="match-board__clock-sub match-board__clock-sub--break" id="match-break-clock">${formatSportClock(getInterBreakElapsed(m))}</span>`);
    } else if (!showBreak) breakEl?.remove();
  }
  const el = document.getElementById('match-clock-display');
  if (el) el.textContent = formatSportClock(getMatchClockElapsed(m));
  const warmupEl = document.getElementById('match-warmup-clock');
  if (warmupEl) warmupEl.textContent = formatSportClock(getPreMatchElapsed(m));
  const breakEl = document.getElementById('match-break-clock');
  if (breakEl) breakEl.textContent = formatSportClock(getInterBreakElapsed(m));
  updateSetRowLiveTimes(m);
  if (openMatchId === m.id && m.liveSet) updateLiveScoresDOM(m);
}

function updateSetRowLiveTimes(m) {
  if (!m?.liveSet || m.liveSet.status !== 'running') return;
  const sec = getLiveSetElapsed(m) + (m.liveSet.serveSec || 0);
  const text = formatSportClock(sec);
  document.querySelectorAll('.set-row--live .set-row__live-time').forEach(el => {
    el.textContent = text;
  });
}

function getActiveSetPlayRoot() {
  return document.querySelector('.set-play-glass')
    || document.querySelector('.serve-expand-shell--live');
}

function updateLiveScoresDOM(m) {
  if (!m?.liveSet) return;
  const ls = m.liveSet;
  const root = getActiveSetPlayRoot();
  const a = root?.querySelector('#set-score-a') ?? document.getElementById('set-score-a');
  const b = root?.querySelector('#set-score-b') ?? document.getElementById('set-score-b');
  if (a && document.activeElement !== a) a.value = ls.scoreA ?? 0;
  if (b && document.activeElement !== b) b.value = ls.scoreB ?? 0;
  document.querySelectorAll('[data-hero-pts]').forEach(el => {
    el.textContent = (el.dataset.heroPts === 'A' ? ls.scoreA : ls.scoreB) ?? 0;
    el.classList.remove('match-hero__pts--off');
  });
  document.querySelectorAll(`.set-row--live[data-set-n="${ls.n}"]`).forEach(row => {
    const ptsA = row.querySelector('.set-row__score-side--a .set-row__pts');
    const ptsB = row.querySelector('.set-row__score-side--b .set-row__pts');
    const draw = ls.scoreA === ls.scoreB;
    if (ptsA) {
      ptsA.textContent = ls.scoreA ?? 0;
      ptsA.className = `set-row__pts ${draw ? 'set-row__pts--draw' : (ls.scoreA > ls.scoreB ? 'set-row__pts--win' : 'set-row__pts--lose')}`;
    }
    if (ptsB) {
      ptsB.textContent = ls.scoreB ?? 0;
      ptsB.className = `set-row__pts ${draw ? 'set-row__pts--draw' : (ls.scoreB > ls.scoreA ? 'set-row__pts--win' : 'set-row__pts--lose')}`;
    }
  });
}

function updateLiveTimingDOM(m) {
  if (openMatchId !== m.id) return;
  updateMatchClockDOM(m);
  updateSetPlayClock(m);
  if (!matchInfoOpen || shouldFreezeMatchTiming(m)) return;
  const timing = computeTimingStats(m);
  const map = {
    'info-stat-total': timing.total,
    'info-stat-play': timing.play,
    'info-stat-rest': timing.rest,
  };
  Object.entries(map).forEach(([id, sec]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = formatSportClock(sec);
  });
  const avgBreakEl = document.getElementById('info-stat-avg-break');
  if (avgBreakEl) {
    const avg = getAvgBreakDuration(m);
    avgBreakEl.textContent = avg ? formatSportClock(avg) : '—';
  }
}

function setsPlayDuration(m) {
  return (m.sets || [])
    .filter(s => s.status === 'finished' && (s.durationSec || 0) > 0)
    .reduce((sum, s) => sum + s.durationSec, 0);
}

/** v322: walka o serwis zniesiona — czas wyboru serwującego nie jest już liczony osobno. */
function getServeDuelElapsed() {
  return 0;
}

function getLivePlayDuration(m) {
  let play = setsPlayDuration(m);
  if (m.serveDuel) play += getServeDuelElapsed(m);
  else if (m.liveSet?.status === 'running' || m.liveSet?.status === 'paused') play += getLiveSetElapsed(m);
  return play;
}

function computeTimingStats(m) {
  if (isMatchLiveActive(m) && !reopenMatchEdit) syncMatchPhase(m, { silent: true });
  const total = getMatchClockElapsed(m);
  if (shouldFreezeMatchTiming(m)) {
    let play = setsPlayDuration(m);
    if (m.serveDuel) play += m.serveDuel.serveSec || 0;
    const rest = m.matchTiming?.restSec || 0;
    return { total, play, rest };
  }
  const play = getLivePlayDuration(m);
  const rest = getTimingRest(m);
  return { total, play, rest };
}

function getPlayerLiveMatch(playerId) {
  if (playerId == null) return null;
  return matches.find(m => isMatchPlayableLive(m) && getMatchPlayerIds(m).includes(playerId)) || null;
}

function teamSideInMatch(teamId, m) {
  const team = getTeam(teamId);
  if (!team || !m) return null;
  for (const side of ['A', 'B']) {
    const meta = getTeamMeta(m, side);
    if (meta?.teamId === teamId) return side;
    const ids = side === 'A' ? m.teamA : m.teamB;
    if (ids?.length > 1 && samePlayerSet(ids, team.playerIds)) return side;
  }
  return null;
}

function getTeamLiveMatch(teamId) {
  if (teamId == null) return null;
  return matches.find(m => isMatchPlayableLive(m) && teamSideInMatch(teamId, m)) || null;
}

function canEditTeam(team) {
  if (!team || isSpectatorReadOnly()) return false;
  if (isAppAdmin()) return true;
  if (!userSession.playerId) return false;
  return team.playerIds.includes(userSession.playerId);
}

function canDeleteTeam(team) {
  if (!team || isSpectatorReadOnly()) return false;
  return isAppAdmin();
}

function canEditMatchTeamSide(m, side) {
  if (!m || (side !== 'A' && side !== 'B')) return false;
  if (isSpectatorReadOnly()) return false;
  const ids = side === 'A' ? m.teamA : m.teamB;
  if (!ids || ids.length < 2) return false;
  if (isAppAdmin()) return true;
  if (!userSession.playerId) return false;
  if (!matchPermissionsActive()) return ids.includes(userSession.playerId);
  const meta = m.teamMeta?.[side];
  if (meta?.teamId) {
    const team = getTeam(meta.teamId);
    if (team) return canEditTeam(team);
  }
  return ids.includes(userSession.playerId);
}

function requireMatchTeamEdit(m, side) {
  if (canEditMatchTeamSide(m, side)) return true;
  showToast('Tylko członkowie drużyny lub admin mogą edytować drużynę', 'warn');
  return false;
}

function canDeletePlayer(player) {
  if (!player || isSpectatorReadOnly()) return false;
  if (player.id === userSession.playerId) return false;
  if (isAppAdmin()) return true;
  if (player.isGuest && userSession.playerId && player.createdByPlayerId === userSession.playerId) return true;
  return false;
}

/** v359: akcja dostępna tylko dzięki uprawnieniom admina → fioletowa klasa. */
function adminOnlyClass(hasOwnRight, cls = 'admin-only') {
  return isAppAdmin() && !hasOwnRight ? ` ${cls}` : '';
}

/** v363: edycja możliwa wyłącznie dzięki uprawnieniom admina → fioletowa ramka. */
function isAdminOnlyMatchEdit(m) {
  if (!m || !isAppAdmin() || !matchPermissionsActive()) return false;
  return !(hasAuthAccount() && (isMatchParticipant(m) || isMatchCreator(m)));
}

function isAdminOnlyTeamEdit(team) {
  if (!team || !isAppAdmin()) return false;
  return !(userSession.playerId && team.playerIds.includes(userSession.playerId));
}

function isAdminOnlyMatchTeamEdit(m, side) {
  if (!m || !isAppAdmin()) return false;
  const meta = m.teamMeta?.[side];
  const team = meta?.teamId ? getTeam(meta.teamId) : null;
  if (team) return isAdminOnlyTeamEdit(team);
  const ids = side === 'A' ? m.teamA : m.teamB;
  return !(userSession.playerId && (ids || []).includes(userSession.playerId));
}

function isAdminOnlyPlanEdit(session) {
  return !!session && isAppAdmin() && !isPlannedSessionOrganizer(session);
}

const ADMIN_EDIT_TAG = '<div class="admin-edit-tag">Edycja admina</div>';

function canShareGuestInvite(player) {
  return !!player?.isGuest && isAppAdmin();
}

function formatGuestClaimShareHint(player) {
  const sharedAt = player.pendingClaim?.lastSharedAt;
  if (!sharedAt) return '';
  const via = SHARE_VIA_LABELS[player.pendingClaim.lastSharedVia] || 'udostępniono';
  return `Ostatnio ${via} · ${formatInviteWhen(sharedAt)}`;
}

function renderGuestClaimAdminCard(player) {
  if (!canShareGuestInvite(player)) return '';
  ensureGuestClaimToken(player);
  const shareHint = formatGuestClaimShareHint(player);
  const accounts = players
    .filter(p => p.authUserId && !p.isGuest && p.id !== player.id)
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'pl'));
  const repairBlock = accounts.length ? `
      <details class="player-detail__guest-repair">
        <summary class="player-detail__guest-repair-summary">Ma już konto? Połącz</summary>
        <p class="profile-card__desc">Gdy ${escAttr(player.displayName)} założył(a) konto bez linku: wybierz to konto, a mecze gościa przejdą na nie.</p>
        <select class="profile-card__input" data-guest-merge-select data-player-id="${player.id}" aria-label="Konto zawodnika">
          <option value="">Wybierz zawodnika…</option>
          ${accounts.map(p => `<option value="${p.id}">${escAttr(p.displayName)}</option>`).join('')}
        </select>
        <button class="btn btn--secondary btn--full" data-action="admin-merge-guest" data-player-id="${player.id}" type="button">Połącz z tym kontem</button>
      </details>` : '';
  return `
    <div class="profile-card player-detail__guest-actions admin-card">
      <h3 class="profile-card__title">Gość → pełne konto</h3>
      <p class="profile-card__desc">Po założeniu konta <strong>${escAttr(player.displayName)}</strong> przejmie ten profil ze wszystkimi meczami.</p>
      ${shareHint ? `<p class="player-detail__claim-hint">${escAttr(shareHint)}</p>` : ''}
      <button class="btn btn--primary btn--full" data-action="share-guest-invite" data-player-id="${player.id}" type="button">Wyślij link do przejęcia konta</button>
      <button class="btn btn--secondary btn--full" data-action="copy-guest-claim-link" data-player-id="${player.id}" type="button">Kopiuj link</button>
      ${repairBlock}
    </div>`;
}

function computeTeamWins() {
  const wins = {};
  teams.forEach(t => { wins[t.id] = 0; });
  matches.forEach(m => {
    if (m.status !== 'finished') return;
    const winSide = m.scoreA > m.scoreB ? 'A' : m.scoreB > m.scoreA ? 'B' : null;
    if (!winSide) return;
    teams.forEach(t => {
      if (teamSideInMatch(t.id, m) === winSide) wins[t.id]++;
    });
  });
  return wins;
}

// ===== v361: punkt po punkcie =====
/** Ważny zapis tylko gdy: set liczony plusami od 0:0, zgodny z wynikiem i bez „dojeżdżania” szybkim klikaniem. */
function getSetPointLog(m, s) {
  if (!s || s.status !== 'finished' || typeof s.pts !== 'string' || !Array.isArray(s.ptt)) return null;
  if (isManualArchiveMatch(m)) return null;
  const pts = s.pts;
  const n = pts.length;
  if (n < 6 || n !== (s.scoreA || 0) + (s.scoreB || 0) || s.ptt.length !== n) return null;
  let a = 0;
  for (const ch of pts) if (ch === 'A') a += 1;
  if (a !== s.scoreA || n - a !== s.scoreB) return null;
  let fast = 0;
  for (let i = 0; i < n; i += 1) {
    const diff = s.ptt[i] - (i ? s.ptt[i - 1] : 0);
    if (diff < 15) fast += 1; // < 1,5 s
  }
  const avgSec = s.ptt[n - 1] / 10 / n;
  if (avgSec < 3 || fast / n > 0.35) return null;
  return { pts, ptt: s.ptt };
}

function analyzeSetLog(m, s, side) {
  const log = getSetPointLog(m, s);
  if (!log) return null;
  const target = getMatchSetPoints(m);
  let a = 0;
  let b = 0;
  let server = getSetFirstServer(m, s) || null;
  const r = {
    points: log.pts.length, streak: 0, deficit: 0, servePlayed: 0, serveWon: 0, recvPlayed: 0, recvWon: 0,
    setPoints: 0, setPointsSaved: 0, won: false, comeback: 0, bigWin: 0,
  };
  let run = 0;
  for (const ch of log.pts) {
    const mineNext = side === 'A' ? [a + 1, b] : [a, b + 1];
    const oppNext = side === 'A' ? [a, b + 1] : [a + 1, b];
    if (isSetComplete(mineNext[0], mineNext[1], target)) r.setPoints += 1;
    if (isSetComplete(oppNext[0], oppNext[1], target) && ch === side) r.setPointsSaved += 1;
    if (server) {
      if (server === side) { r.servePlayed += 1; if (ch === side) r.serveWon += 1; }
      else { r.recvPlayed += 1; if (ch === side) r.recvWon += 1; }
    }
    if (ch === 'A') a += 1; else b += 1;
    server = ch;
    run = ch === side ? run + 1 : 0;
    r.streak = Math.max(r.streak, run);
    const mine = side === 'A' ? a : b;
    const opp = side === 'A' ? b : a;
    r.deficit = Math.max(r.deficit, opp - mine);
  }
  const mine = side === 'A' ? a : b;
  const opp = side === 'A' ? b : a;
  r.won = mine > opp;
  r.comeback = r.won ? r.deficit : 0;
  r.bigWin = r.won ? mine - opp : 0;
  r.playSec = getSetPlayDurationSec(m, s) || 0;
  return r;
}

function hasPointLog(m) {
  return (m.sets || []).some(s => getSetPointLog(m, s));
}

/** Zbiorczo dla strony meczu — do panelu statystyk meczu. */
function computeMatchPbpSide(m, side) {
  const raw = createParticipantStatsShell();
  accumulatePbpForSide(raw, m, side);
  return finalizeParticipantStats(raw);
}

function accumulatePbpForSide(raw, m, side) {
  (m.sets || []).forEach(s => {
    const r = analyzeSetLog(m, s, side);
    if (!r) return;
    raw.pbpSets += 1;
    raw.pbpPoints += r.points;
    raw.pbpPlaySec += r.playSec;
    raw.pbpBestStreak = Math.max(raw.pbpBestStreak, r.streak);
    raw.pbpBestComeback = Math.max(raw.pbpBestComeback, r.comeback);
    raw.pbpServePlayed += r.servePlayed;
    raw.pbpServeWon += r.serveWon;
    raw.pbpRecvPlayed += r.recvPlayed;
    raw.pbpRecvWon += r.recvWon;
    raw.pbpSetPoints += r.setPoints;
    raw.pbpSetPointsSaved += r.setPointsSaved;
  });
}

const COMEBACK_MIN = 3; // mniejsza strata to zwykła wymiana punktów

function pbpStatRows(st, team = false) {
  if (!st?.pbpSets) return [];
  const rows = [
    ['Najdłuższa seria punktów', st.pbpBestStreak],
  ];
  if (st.pbpBestComeback >= COMEBACK_MIN) rows.push(['Odrobiona strata', `${st.pbpBestComeback} pkt`]);
  if (st.pbpServeRate != null) rows.push(['Punkty przy swoim serwisie', `${st.pbpServeRate}%`]);
  if (st.pbpRecvRate != null) rows.push([team ? 'Punkty przy serwisie rywali' : 'Punkty przy serwisie rywala', `${st.pbpRecvRate}%`]);
  rows.push(['Lotki setowe', st.pbpSetPoints]);
  rows.push(['Obronione lotki setowe', st.pbpSetPointsSaved]);
  if (st.pbpAvgPointSec) rows.push(['Średni czas punktu', `${st.pbpAvgPointSec} s`]);
  return rows;
}

function pbpSectionNote(nSets) {
  return `Z ${nSets} ${nSets === 1 ? 'seta liczonego' : 'setów liczonych'} na żywo`;
}

function renderMatchPbpBlock(m) {
  if (!hasPointLog(m)) return '';
  const a = computeMatchPbpSide(m, 'A');
  const b = computeMatchPbpSide(m, 'B');
  const team = isDoublesMatch(m);
  const rowsA = pbpStatRows(a, team);
  const rowsB = pbpStatRows(b, team);
  const AVG = 'Średni czas punktu';
  const labels = [...new Set([...rowsA, ...rowsB].map(r => r[0]))].filter(l => l !== AVG);
  const val = (rows, l) => rows.find(r => r[0] === l)?.[1] ?? '—';
  const avg = val(rowsA, AVG);
  return `
        <div class="info-divider"></div>
        <p class="section-label">Punkt po punkcie</p>
        <p class="info-note">${pbpSectionNote(a.pbpSets)}</p>
        <div class="info-stats">
          ${labels.map(l => renderInfoStatRow(l, val(rowsA, l), val(rowsB, l), null, 'match-side')).join('')}
        </div>
        ${avg !== '—' ? `<div class="info-match-rows"><div class="info-match-row info-match-row--help">
          <span class="info-match-row__label">${AVG}${renderStatHelp('pbp-avg-match', STAT_HELP_TEXTS[AVG], AVG)}</span>
          <strong class="info-match-row__val">${avg}</strong></div></div>` : ''}`;
}

function renderSetPbpRows(m, set) {
  const a = analyzeSetLog(m, set, 'A');
  const b = analyzeSetLog(m, set, 'B');
  if (!a || !b) return '';
  return `<div class="info-stats set-detail__bars">
    ${renderInfoStatRow('Najdłuższa seria punktów', a.streak, b.streak)}
    ${Math.max(a.comeback, b.comeback) >= COMEBACK_MIN ? renderInfoStatRow('Odrobiona strata', a.comeback ? `${a.comeback} pkt` : '—', b.comeback ? `${b.comeback} pkt` : '—', null, 'match-side') : ''}
    ${renderInfoStatRow('Lotki setowe', a.setPoints, b.setPoints)}
    ${renderInfoStatRow('Obronione lotki setowe', a.setPointsSaved, b.setPointsSaved)}
  </div>
  ${a.playSec ? `<div class="info-match-rows"><div class="info-match-row"><span>Średni czas punktu</span><strong class="info-match-row__val">${Math.round(a.playSec / a.points)} s</strong></div></div>` : ''}`;
}

function createParticipantStatsShell() {
  return {
    matchesPlayed: 0,
    matchesWon: 0,
    matchesDrawn: 0,
    setsPlayed: 0,
    setsWon: 0,
    totalPoints: 0,
    pointsAgainst: 0,
    totalPlaySec: 0,
    marginSets: 0,
    marginSum: 0,
    marginCount: 0,
    maxMargin: 0,
    serveWins: 0,
    serveWinsNoShuttle: 0,
    pbpSets: 0,
    pbpPoints: 0,
    pbpPlaySec: 0,
    pbpBestStreak: 0,
    pbpBestComeback: 0,
    pbpServePlayed: 0,
    pbpServeWon: 0,
    pbpRecvPlayed: 0,
    pbpRecvWon: 0,
    pbpSetPoints: 0,
    pbpSetPointsSaved: 0,
  };
}

function finalizeParticipantStats(raw) {
  const s = { ...raw };
  s.avgPointsPerSet = s.setsPlayed > 0
    ? Math.round((s.totalPoints / s.setsPlayed) * 10) / 10
    : 0;
  s.matchWinRate = s.matchesPlayed > 0 ? Math.round((s.matchesWon / s.matchesPlayed) * 100) : null;
  s.setWinRate = s.setsPlayed > 0 ? Math.round((s.setsWon / s.setsPlayed) * 100) : null;
  // v325: % zdobytych punktów — porównywalne między setami do 15 i do 21
  const pointsAll = s.totalPoints + (s.pointsAgainst || 0);
  s.pointWinRate = pointsAll > 0 ? Math.round((s.totalPoints / pointsAll) * 100) : null;
  s.avgMargin = s.marginCount > 0 ? Math.round((s.marginSum / s.marginCount) * 10) / 10 : null;
  const playMin = s.totalPlaySec / 60;
  s.tempo = playMin > 0 ? Math.round((s.totalPoints / playMin) * 10) / 10 : 0;
  s.pbpServeRate = s.pbpServePlayed > 0 ? Math.round((s.pbpServeWon / s.pbpServePlayed) * 100) : null;
  s.pbpRecvRate = s.pbpRecvPlayed > 0 ? Math.round((s.pbpRecvWon / s.pbpRecvPlayed) * 100) : null;
  s.pbpAvgPointSec = s.pbpPoints > 0 && s.pbpPlaySec > 0 ? Math.round(s.pbpPlaySec / s.pbpPoints) : null;
  return s;
}

function emptyParticipantStats() {
  return finalizeParticipantStats(createParticipantStatsShell());
}

function pickParticipantStatsBucket(fullStats, formatView = 'combined') {
  if (!fullStats) return emptyParticipantStats();
  if (fullStats.matchesPlayed != null) return fullStats;
  if (formatView === 'singles') return fullStats.singles || emptyParticipantStats();
  if (formatView === 'doubles') return fullStats.doubles || emptyParticipantStats();
  return fullStats.combined || emptyParticipantStats();
}

function accumulateParticipantStatsForPlayer(rawBuckets, m, side, playerId) {
  const isD = isDoublesMatch(m);
  accumulateMatchForSide(rawBuckets.combined, m, side, { participantId: playerId });
  accumulateMatchForSide(isD ? rawBuckets.doubles : rawBuckets.singles, m, side, { participantId: playerId });
}

function finalizeParticipantStatsBuckets(rawBuckets) {
  return {
    singles: finalizeParticipantStats(rawBuckets.singles),
    doubles: finalizeParticipantStats(rawBuckets.doubles),
    combined: finalizeParticipantStats(rawBuckets.combined),
  };
}

function createParticipantStatsBuckets() {
  return {
    singles: createParticipantStatsShell(),
    doubles: createParticipantStatsShell(),
    combined: createParticipantStatsShell(),
  };
}

function accumulateMatchForSide(raw, m, side, { participantId, isTeam = false } = {}) {
  const sets = (m.sets || []).filter(s => s.status === 'finished');
  accumulatePbpForSide(raw, m, side);
  if (m.status === 'finished') raw.matchesPlayed++;
  sets.forEach(s => {
    raw.setsPlayed++;
    const pts = side === 'A' ? s.scoreA : s.scoreB;
    const opp = side === 'A' ? s.scoreB : s.scoreA;
    raw.totalPoints += pts;
    raw.pointsAgainst += opp;
    if (pts > opp) {
      raw.setsWon++;
      const diff = pts - opp;
      raw.maxMargin = Math.max(raw.maxMargin, diff);
      raw.marginSum += diff;
      raw.marginCount++;
      if (isSetOnAdvantage(s.scoreA, s.scoreB, getMatchSetPoints(m))) raw.marginSets++;
    }
    if ((s.durationSec || 0) > 0) raw.totalPlaySec += s.durationSec;
    const server = getSetFirstServer(m, s);
    if (server === side && pts > opp) raw.serveWins++;
    else if (server && server !== side && pts > opp) raw.serveWinsNoShuttle++;
  });
  if (m.status === 'finished') {
    if (ensureMatchResultFields(m).result === 'draw') raw.matchesDrawn++;
    if (isTeam) {
      const winSide = m.scoreA > m.scoreB ? 'A' : m.scoreB > m.scoreA ? 'B' : null;
      if (winSide === side) raw.matchesWon++;
    } else if (participantId) {
      const winTeam = getWinningTeamIds(m);
      if (winTeam?.includes(participantId)) raw.matchesWon++;
    }
  }
}

function computeTeamStats(teamId, pool = matches) {
  const raw = createParticipantStatsShell();
  pool.forEach(m => {
    const side = teamSideInMatch(teamId, m);
    if (!side) return;
    accumulateMatchForSide(raw, m, side, { isTeam: true });
  });
  return finalizeParticipantStats(raw);
}

function renderCtxActions(type, matchId, setN = null) {
  const m = matches.find(x => x.id === matchId);
  if (!m || !canEditMatch(m)) return '';
  if (type === 'set' && m.status === 'finished' && !reopenMatchEdit) return '';
  const canEdit = type === 'match'
    ? m.status === 'finished'
    : (m.status === 'active' || reopenMatchEdit);
  const canDelete = type === 'match'
    ? (m.status === 'finished' || isMatchLiveActive(m)) && canDeleteMatch(m)
    : (m.status === 'active' || reopenMatchEdit);
  return `
    <div class="ctx-actions">
      ${canEdit ? `<button class="ctx-actions__btn" data-action="ctx-edit" data-ctx-type="${type}" data-match-id="${matchId}"${setN ? ` data-set-n="${setN}"` : ''} type="button" aria-label="Edytuj">${EDIT_ICON}</button>` : ''}
      ${canDelete ? `<button class="ctx-actions__btn ctx-actions__btn--danger${type === 'match' ? adminOnlyClass(!matchPermissionsActive() || isMatchCreator(m)) : ''}" data-action="ctx-delete" data-ctx-type="${type}" data-match-id="${matchId}"${setN ? ` data-set-n="${setN}"` : ''} type="button" aria-label="Usuń">${TRASH_ICON}</button>` : ''}
    </div>`;
}

function renderSeriesCtxActions(seriesId) {
  if (!canManageMatchSeries(seriesId)) return '';
  return `
    <div class="ctx-actions ctx-actions--series">
      <button class="ctx-actions__btn ctx-actions__btn--danger" data-action="ctx-delete-series" data-series-id="${seriesId}" type="button" aria-label="Usuń serię">${TRASH_ICON}</button>
    </div>`;
}

function clearSetTimer() {
  if (setTimerInterval) {
    clearInterval(setTimerInterval);
    setTimerInterval = null;
  }
}

/** v322: czas wyboru serwującego liczy się jako rozgrzewka — odświeżamy tylko zegar na ekranie. */
function tickServeDuel(m) {
  if (matchInfoOpen) updateLiveTimingDOM(m);
}

function ensureLivePhaseTimer(m) {
  const needsTimer = isServeDuelActive(m) || m?.liveSet?.status === 'running';
  if (!needsTimer) return;
  if (setTimerInterval) return;
  const matchId = m.id;
  setTimerInterval = setInterval(() => {
    const match = matches.find(x => x.id === matchId);
    if (!match) {
      clearSetTimer();
      return;
    }
    if (isServeDuelActive(match)) tickServeDuel(match);
    else if (match.liveSet?.status === 'running') tickLiveSet(match);
    else clearSetTimer();
  }, 1000);
}

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) {
      wakeLockRef = await navigator.wakeLock.request('screen');
    }
  } catch (_) { /* brak wsparcia lub odrzucone */ }
}

function releaseWakeLock() {
  wakeLockRef?.release?.();
  wakeLockRef = null;
}

function getLiveSetElapsed(m) {
  if (!m.liveSet) return 0;
  let sec = m.liveSet.elapsedSec || 0;
  if (m.liveSet.status === 'running' && m.liveSet.lastTickAt) {
    sec += Math.floor((Date.now() - m.liveSet.lastTickAt) / 1000);
  }
  return sec;
}

function tickLiveSet(m) {
  if (!m.liveSet || m.liveSet.status !== 'running') return;
  const now = Date.now();
  const delta = Math.floor((now - (m.liveSet.lastTickAt || now)) / 1000);
  if (delta > 0) {
    m.liveSet.elapsedSec = (m.liveSet.elapsedSec || 0) + delta;
    m.liveSet.lastTickAt += delta * 1000; // v318: bez gubienia ułamków
    saveState({ skipCloudPush: true });
    updateSetPlayClock(m);
    if (matchInfoOpen) updateLiveTimingDOM(m);
  }
}

function ensureSetTimerRunning(m) {
  if (!m?.liveSet) return;
  if (m.liveSet.status === 'running') ensureLivePhaseTimer(m);
  else if (isServeDuelActive(m)) ensureLivePhaseTimer(m);
}

function startSetTimer(m, opts = {}) {
  clearSetTimer();
  if (!m.liveSet) return;
  if (!m.firstSetStartedAt) {
    m.firstSetStartedAt = Date.now();
    startMatchClock(m);
  }
  m.liveSet.status = 'running';
  m.liveSet.lastTickAt = Date.now();
  syncMatchPhase(m);
  touchMatchUpdated(m);
  if (!opts.silent) saveState({ immediatePush: true });
  ensureLivePhaseTimer(m);
}

function pauseLiveSet(m) {
  if (!m.liveSet) return;
  if (m.liveSet.status === 'running') {
    m.liveSet.elapsedSec = getLiveSetElapsed(m);
    m.liveSet.status = 'paused';
    m.liveSet.lastTickAt = null;
    clearSetTimer();
    syncMatchPhase(m);
    touchMatchUpdated(m);
    saveState({ immediatePush: true });
  }
}

function resumeLiveSet(m) {
  if (!m.liveSet || m.liveSet.status !== 'paused') return;
  m.liveSet.status = 'running';
  m.liveSet.lastTickAt = Date.now();
  syncMatchPhase(m);
  touchMatchUpdated(m);
  saveState({ immediatePush: true });
  ensureLivePhaseTimer(m);
}

function updateSetPlayClock(m) {
  const el = document.getElementById('set-play-clock');
  if (el) el.textContent = formatSportClock(getLiveSetElapsed(m));
}

function renderLiveBadge(small = false, { matchLevel = false } = {}) {
  const label = matchLevel ? 'W trakcie seta' : 'W trakcie';
  return `<span class="live-badge${small ? ' live-badge--sm' : ''}"><span class="live-dot"></span> ${label}</span>`;
}

function renderBreakBadge(small = false) {
  return `<span class="live-badge live-badge--break${small ? ' live-badge--sm' : ''}"><span class="live-dot live-dot--break"></span> Przerwa</span>`;
}

function renderFinishedBadge(small = false) {
  return `<span class="match-status-badge match-status-badge--finished${small ? ' match-status-badge--sm' : ''}">Zakończony</span>`;
}

function renderWarmupBadge(small = false, label = 'Rozgrzewka') {
  return `<span class="live-badge live-badge--warmup${small ? ' live-badge--sm' : ''}"><span class="live-dot live-dot--warmup"></span> ${label}</span>`;
}

function renderMatchStatusBadge(m, small = false) {
  if (!isMatchLiveActive(m) || isMatchEditMode(m)) return '';
  const phase = getMatchPhase(m);
  if (phase === 'break') return renderBreakBadge(small);
  if ((phase === 'warmup' || phase === 'serve_duel') && isSeriesFollowUp(m)) return renderWarmupBadge(small, 'Kolejna gra');
  if (phase === 'warmup') return renderWarmupBadge(small);
  if (phase === 'serve_duel') return renderWarmupBadge(small); // v322: wybór serwisu = jeszcze przed setem
  if (phase === 'live') {
    if (m.liveSet?.status === 'paused') {
      return `<span class="live-badge live-badge--break${small ? ' live-badge--sm' : ''}"><span class="live-dot live-dot--break"></span> Pauza w secie</span>`;
    }
    return renderLiveBadge(small, { matchLevel: true });
  }
  return '';
}

/** v340: faza do kolorowania karty wyniku. */
function getMatchHeroPhase(m) {
  if (isMatchEditMode(m)) return 'edit';
  if (m.status === 'finished') return 'finished';
  if (!isMatchLiveActive(m)) return 'idle';
  const phase = getMatchPhase(m);
  if (phase === 'live' && m.liveSet?.status === 'paused') return 'paused';
  if (phase === 'serve_duel') return 'warmup';
  return phase || 'idle';
}

function renderEntityLiveLink(m, { profile = false } = {}) {
  if (!m || !isMatchPlayableLive(m)) return '';
  const chevron = profile
    ? '<svg class="ingame-chip__chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>'
    : '';
  const cls = profile ? 'ingame-chip ingame-chip--profile' : 'ingame-chip ingame-chip--card';
  return `<span class="${cls}" data-action="open-live-match" data-match-id="${m.id}" role="button" tabindex="0" aria-label="Przejdź do meczu"><span class="live-dot"></span> W GRZE${chevron}</span>`;
}

function createGuestPlayer(name, { provisional = false } = {}) {
  const err = playerOrTeamNameError(name, 'Podaj nazwę gościa');
  if (err) return { ok: false, error: err };
  const trimmed = clampPlayerOrTeamName(name);
  if (isNameTaken(trimmed)) return { ok: false, error: 'Ta nazwa jest już zajęta' };
  const id = nextPlayerId();
  players.push({
    id,
    displayName: trimmed,
    isGuest: true,
    ...(provisional ? { guestProvisional: true } : {}),
    ...(userSession.playerId ? { createdByPlayerId: userSession.playerId } : {}),
  });
  touchPlayerUpdated(players[players.length - 1]);
  saveState({ immediatePush: true });
  return { ok: true, id, name: trimmed, player: getPlayer(id) };
}

function findOrCreateGuestPlayer(name) {
  const err = playerOrTeamNameError(name, 'Podaj nazwę gościa');
  if (err) return { ok: false, error: err };
  const trimmed = clampPlayerOrTeamName(name);
  const existing = players.find(p => p.isGuest && p.displayName.trim().toLowerCase() === trimmed.toLowerCase());
  if (existing) {
    if (existing.guestProvisional) delete existing.guestProvisional;
    return { ok: true, player: existing, created: false };
  }
  const created = createGuestPlayer(trimmed, { provisional: true });
  if (!created.ok) return created;
  return { ok: true, player: created.player, created: true };
}

function trackProvisionalDraftGuest(draft, guestId) {
  if (!draft || guestId == null) return;
  const p = getPlayer(guestId);
  if (!p?.isGuest) return;
  if (!draft.provisionalGuestIds) draft.provisionalGuestIds = [];
  if (!draft.provisionalGuestIds.includes(guestId)) draft.provisionalGuestIds.push(guestId);
  p.guestProvisional = true;
}

function untrackProvisionalDraftGuest(draft, guestId) {
  if (!draft || guestId == null) return;
  if (draft.provisionalGuestIds) {
    draft.provisionalGuestIds = draft.provisionalGuestIds.filter(id => id !== guestId);
  }
  const p = getPlayer(guestId);
  if (p?.guestProvisional && !draft.provisionalGuestIds?.includes(guestId)) {
    delete p.guestProvisional;
  }
}

function commitDraftGuests(draft, playerIds) {
  (playerIds || []).forEach(id => {
    const p = getPlayer(id);
    if (p?.guestProvisional) delete p.guestProvisional;
  });
  draft?.provisionalGuestIds?.forEach(id => {
    const p = getPlayer(id);
    if (p?.guestProvisional) delete p.guestProvisional;
  });
  if (draft) draft.provisionalGuestIds = [];
}

function cleanupProvisionalGuests(guestIds) {
  (guestIds || []).forEach(id => {
    const p = getPlayer(id);
    if (!p?.isGuest || !p.guestProvisional) return;
    if (matches.some(m => getMatchPlayerIds(m).includes(id))) return;
    if (teams.some(t => (t.playerIds || []).includes(id))) return;
    players = players.filter(x => x.id !== id);
  });
}

function isDoublesMatch(m) {
  return (m?.teamA?.length || 0) > 1 || (m?.teamB?.length || 0) > 1;
}

function canUseRosterRotation(m) {
  if (!m || !hasAuthAccount()) return false;
  if (isAppAdmin()) return true;
  if (isMatchParticipant(m) || isMatchCreator(m)) return true;
  const refId = m.refereeRecord?.playerId ?? m.refereePlayerId;
  return refId != null && userSession.playerId != null && refId === userSession.playerId;
}

function canOpenRosterRotation(m) {
  if (!m || reopenMatchEdit || !isDoublesMatch(m)) return false;
  if (m.rosterRotationNextMatchId) return false;
  if (Number(openMatchId) !== Number(m.id)) return false;
  if (!isMatchActive(m)) return false;
  if (!canEndMatch(m)) return false;
  if (!canUseRosterRotation(m)) return false;
  return canEditMatch(m) || canRefereeControlMatch(m);
}

function closeRosterRotationForm(doRender = true) {
  rosterRotationOpen = false;
  rosterRotationDraft = null;
  rosterRotationSourceMatchId = null;
  if (doRender) render();
}

/** v331: okno zmiany składów startuje z obecnymi parami (zmieniasz tylko to, co trzeba). */
function applyPairToDraftSide(draft, side, ids, metaName = '') {
  const slots = side === 'A' ? ['a1', 'a2'] : ['b1', 'b2'];
  const team = ids?.length === 2 ? findTeamByPlayerIds(ids) : null;
  if (team) {
    applyExistingTeamToDraft(draft, side, team.id);
    return;
  }
  draft.slots[slots[0]] = ids?.[0] ?? null;
  draft.slots[slots[1]] = ids?.[1] ?? null;
  if (side === 'A') {
    draft.teamModeA = 'create';
    draft.teamIdA = null;
    draft.teamMetaA = { name: metaName || '', avatarUrl: null };
    draft.saveTeamA = true;
  } else {
    draft.teamModeB = 'create';
    draft.teamIdB = null;
    draft.teamMetaB = { name: metaName || '', avatarUrl: null };
    draft.saveTeamB = true;
  }
}

function rosterRotationDraftFromMatch(m) {
  const draft = newMatchDefault();
  draft.type = 'doubles';
  draft.date = m.date;
  draft.rotationSourceId = m.id;
  applyDoublesTeamDefaults(draft);
  const autoName = (ids, meta) => {
    const name = meta?.name?.trim() || '';
    return name && name !== formatTeamLabel(ids) ? name : '';
  };
  // v341: zmiana składów zaczyna od pustych miejsc — najpierw „Kto jest na hali?”, potem Losuj / Ułóż ręcznie
  void autoName;
  draft.presentIds = getSeriesPresentIds(m);
  return draft;
}

function getDoublesMatchDraft() {
  if (rosterRotationOpen && rosterRotationDraft) return rosterRotationDraft;
  if (newMatchOpen && newMatchDraft) return newMatchDraft;
  return null;
}

function syncActiveMatchDraftFromDom() {
  const draft = getDoublesMatchDraft();
  if (!draft) return;
  const nameA = document.querySelector('[data-new-match-field="team-a-name"]');
  const nameB = document.querySelector('[data-new-match-field="team-b-name"]');
  if (nameA) draft.teamMetaA.name = sanitizePlayerOrTeamNameInput(nameA.value);
  if (nameB) draft.teamMetaB.name = sanitizePlayerOrTeamNameInput(nameB.value);
  if (!rosterRotationOpen) syncNewMatchDraftFromDom();
}

function refreshMatchFormPlayersDOM() {
  if (newTeamOpen) {
    updateNewTeamFormDOM();
    return;
  }
  if (rosterRotationOpen && rosterRotationDraft) {
    const el = document.getElementById('roster-rotation-players');
    if (el) {
      el.innerHTML = renderNewMatchPlayersSection(rosterRotationDraft);
      syncMatchSubmitVisibility();
      syncFormPickerScrollPads(document.getElementById('roster-rotation-glass'));
    } else {
      render();
    }
    return;
  }
  updateNewMatchPlayersDOM();
}

function renderRosterRotationBtn(m, extraCls = '') {
  if (!canOpenRosterRotation(m)) return '';
  return `<button class="btn btn--rotation btn--full match-actions__rotation${extraCls}" data-action="open-roster-rotation" data-match-id="${m.id}" type="button">Zmień składy</button>`;
}

function beginRosterRotationFromMatch(m) {
  rosterRotationSourceMatchId = m.id;
  rosterRotationDraft = rosterRotationDraftFromMatch(m);
  rosterRotationOpen = true;
}

function openRosterRotationForMatch(m) {
  if (!m || !canOpenRosterRotation(m)) {
    showToast('Nie można zmienić składów', 'warn');
    return false;
  }
  // v331: tylko otwiera okno — mecz kończy się i łączy w serię dopiero po „Rozpocznij mecz”.
  if (!requireLiveMatchControl(m) || !canEndMatch(m)) {
    showToast('Nie można zmienić składów', 'warn');
    return false;
  }
  if (hasActiveLiveSet(m)) {
    appAlert('Najpierw zakończ lub zapisz trwający set', 'warn');
    return false;
  }
  if (!hasFinishedSets(m)) {
    appAlert('Rozegraj co najmniej jeden set przed zmianą składów', 'warn');
    return false;
  }
  setPlayOpen = false;
  setDetailN = null;
  editSetN = null;
  beginRosterRotationFromMatch(m);
  render();
  return true;
}

function renderRosterRotationForm(m) {
  const draft = rosterRotationDraft;
  if (!draft || Number(rosterRotationSourceMatchId) !== Number(m.id)) return '';
  return `
    <div class="new-match-layer roster-rotation-layer overlay-layer">
      <div class="new-match-layer__scroll">
        <div class="new-match-glass" id="roster-rotation-glass">
          <button class="match-info-glass__close" data-action="close-roster-rotation" type="button" aria-label="Zamknij">${CLOSE_ICON}</button>
          <h2 class="new-match__title">Zmiana składów</h2>
          <div id="roster-rotation-players">${renderNewMatchPlayersSection(draft)}</div>
          <button class="btn btn--primary btn--full new-match__submit" id="roster-rotation-submit" data-action="create-roster-rotation" type="button"${draftSubmitAttrs(draft)}>Gramy!</button>
        </div>
      </div>
    </div>`;
}

function isRosterRotationFormOpen() {
  return rosterRotationOpen
    && rosterRotationDraft
    && rosterRotationSourceMatchId != null
    && Number(rosterRotationSourceMatchId) === Number(openMatchId);
}

function ensureRosterRotationOverlay() {
  if (!isRosterRotationFormOpen()) return;
  if (document.querySelector('.roster-rotation-layer')) return;
  syncActiveMatchDraftFromDom();
  const m = matches.find(x => x.id === rosterRotationSourceMatchId);
  if (!m) return;
  const page = document.querySelector('.match-page');
  if (!page) {
    render();
    return;
  }
  const html = renderRosterRotationForm(m);
  if (!html) return;
  page.insertAdjacentHTML('beforeend', html);
  syncFormPickerScrollPads(document.getElementById('roster-rotation-glass'));
  syncMatchPageChrome();
}

function processRotationLeagueSync(preMatchIds, preRotationNextIds) {
  matches.forEach(m => {
    if (!m.rosterRotationNextMatchId) return;
    const prevNext = preRotationNextIds?.get(m.id);
    if (prevNext != null && Number(prevNext) === Number(m.rosterRotationNextMatchId)) return;
    if (rosterRotationOpen && Number(rosterRotationSourceMatchId) === Number(m.id)) {
      rosterRotationOpen = false;
      rosterRotationDraft = null;
      rosterRotationSourceMatchId = null;
    }
  });
  const pid = userSession.playerId;
  if (pid == null || !hasAuthAccount()) return;
  for (const m of matches) {
    if (m.status !== 'active' || !m.rotationFromMatchId) continue;
    if (preMatchIds.has(m.id)) continue;
    if (!getMatchPlayerIds(m).includes(pid)) continue;
    closeRosterRotationForm(false);
    openMatch(m.id);
    showToast('Nowy mecz — zmiana składów', 'info');
    return;
  }
}

function createMatchFromRotationDraft() {
  if (!canCreateMatch()) {
    showToast('Nowy mecz może dodać tylko zalogowany zawodnik z kontem', 'warn');
    return;
  }
  const sourceId = rosterRotationSourceMatchId;
  const source = matches.find(x => x.id === sourceId);
  if (!source || !rosterRotationOpen || !rosterRotationDraft) return;
  if (source.rosterRotationNextMatchId) {
    closeRosterRotationForm(false);
    openMatch(source.rosterRotationNextMatchId);
    showToast('Ktoś już rozpoczął nowy mecz', 'info');
    return;
  }
  syncActiveMatchDraftFromDom();
  const draft = rosterRotationDraft;
  if (!draft) return;
  const teamA = [draft.slots.a1, draft.slots.a2];
  const teamB = [draft.slots.b1, draft.slots.b2];
  if (teamA.some(id => !id) || teamB.some(id => !id)) {
    appAlert('Skład jest niepełny — uzupełnij wszystkie miejsca w drużynach.', 'warn', 'Niepełny skład');
    return;
  }
  const allIds = [...teamA, ...teamB];
  if (new Set(allIds).size !== allIds.length) {
    appAlert('Ten sam zawodnik nie może grać w obu drużynach');
    return;
  }
  for (const id of allIds) {
    if (!getPlayer(id)) {
      appAlert('Nieprawidłowy zawodnik — wybierz ponownie');
      return;
    }
  }
  const busyIds = getDraftBusyPlayerIds(draft);
  const busyPick = allIds.find(id => busyIds.has(id));
  if (busyPick) {
    appAlert(`${getPlayerName(busyPick)} jest w grze w innym meczu`, 'warn');
    return;
  }
  if (draft.teamModeA === 'existing' && !draft.teamIdA) {
    appAlert('Wybierz drużynę A');
    return;
  }
  if (draft.teamModeB === 'existing' && !draft.teamIdB) {
    appAlert('Wybierz drużynę B');
    return;
  }
  const teamAObj = draft.teamIdA ? getTeam(draft.teamIdA) : null;
  const teamBObj = draft.teamIdB ? getTeam(draft.teamIdB) : null;
  if (teamAObj && teamBObj && teamAObj.playerIds.some(id => teamBObj.playerIds.includes(id))) {
    appAlert('Zawodnik nie może grać przeciwko sobie — wybierz inne drużyny');
    return;
  }
  const teamNameErr = validateDraftTeamsBeforeCreate(draft, teamA, teamB);
  if (teamNameErr) {
    appAlert(teamNameErr);
    return;
  }
  if (isMatchActive(source)) {
    if (!prepareMatchEnd(source)) return;
    const live = matches.find(x => x.id === source.id);
    if (!live || !hasFinishedSets(live)) {
      appAlert('Rozegraj co najmniej jeden set przed zmianą składów', 'warn');
      return;
    }
    if (!finalizeMatch(live)) return;
  }
  const seriesId = ensureMatchSeriesStarted(source);
  const nextId = nextMatchId();
  const match = {
    id: nextId,
    date: source.date,
    presentIds: normalizePresentIds(draft.presentIds, [...teamA, ...teamB]),
    teamA: [...teamA],
    teamB: [...teamB],
    scoreA: 0,
    scoreB: 0,
    sets: [],
    status: 'active',
    result: null,
    winnerId: null,
    isArchive: false,
    createdAt: Date.now(),
    rotationFromMatchId: source.id,
    rotationSessionId: seriesId,
    createdByPlayerId: userSession.playerId ?? null,
    matchClock: { elapsedSec: 0, status: 'idle', lastTickAt: null, startedAt: null },
    warmupStartedAt: Date.now(),
    matchTiming: { restSec: 0, breakPeriods: [], phase: 'warmup', phaseStartedAt: Date.now() },
    setPoints: DEFAULT_SET_POINTS,
  };
  resolveMatchGuests(match);
  match.teamMeta = {};
  const metaA = draft.teamMetaA;
  const metaB = draft.teamMetaB;
  const teamIdA = saveTeamFromDraft(draft, 'A', match.teamA);
  const teamIdB = saveTeamFromDraft(draft, 'B', match.teamB);
  match.teamMeta.A = {
    name: clampPlayerOrTeamName((teamIdA ? getTeam(teamIdA)?.name : null) || metaA.name.trim() || formatTeamLabel(match.teamA)),
    avatarUrl: (teamIdA ? getTeam(teamIdA)?.avatarUrl : null) || metaA.avatarUrl || null,
    teamId: teamIdA || undefined,
  };
  match.teamMeta.B = {
    name: clampPlayerOrTeamName((teamIdB ? getTeam(teamIdB)?.name : null) || metaB.name.trim() || formatTeamLabel(match.teamB)),
    avatarUrl: (teamIdB ? getTeam(teamIdB)?.avatarUrl : null) || metaB.avatarUrl || null,
    teamId: teamIdB || undefined,
  };
  const refId = source.refereeRecord?.playerId;
  const rotationPlayerIds = getMatchPlayerIds(match);
  if (refId != null && rotationPlayerIds.includes(refId)) {
    if (getRefereeSession()?.matchId === source.id) clearRefereeSession();
  } else if (refId != null && userSession.playerId === refId) {
    match.refereePlayerId = refId;
  }
  source.rosterRotationNextMatchId = nextId;
  touchMatchUpdated(match);
  touchMatchUpdated(source);
  matches.unshift(match);
  matchSeriesExpanded.add(seriesId);
  closeRosterRotationForm(false);
  if (matchFilters.drawsOnly) matchFilters.drawsOnly = false;
  if (matchFilters.winnerIds.length) matchFilters.winnerIds = [];
  saveState({ immediatePush: true });
  if (match.refereePlayerId === userSession.playerId) {
    primeRefereeEntry(match.id);
  }
  openMatch(nextId);
  // v349: seria gra dalej — od razu wybór serwisu i pierwszy set
  if (!isMatchRefereeMode(match)) {
    startServeDuel(match);
    render();
  }
}

function newMatchDefault() {
  const today = todayIso();
  return {
    date: today,
    type: 'singles',
    slots: { a1: null, a2: null, b1: null, b2: null },
    pendingGuests: {},
    provisionalGuestIds: [],
    teamModeA: 'create',
    teamModeB: 'create',
    teamIdA: null,
    teamIdB: null,
    teamMetaA: { name: '', avatarUrl: null },
    teamMetaB: { name: '', avatarUrl: null },
    saveTeamA: false,
    saveTeamB: false,
    guestSlot: null,
    guestName: '',
    guestError: '',
    dateError: '',
    calendarOpen: false,
    calendarMonth: today.slice(0, 7),
    openTeamPickerSide: null,
    openPlayerPickerSlot: null,
  };
}

function getCalendarMonth(draft) {
  return draft.calendarMonth || draft.date?.slice(0, 7) || todayIso().slice(0, 7);
}

/** v344: wspólny kalendarz (nowy mecz + filtry). Granice miesięcy: min/max jako daty ISO. */
function calendarMonthKey(year, month) {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function shiftCalendarMonth(monthKey, delta) {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return calendarMonthKey(d.getFullYear(), d.getMonth() + 1);
}

function calendarMonthLabel(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' });
}

function canGoCalendarNext(monthKey, maxIso = todayIso()) {
  return monthKey < maxIso.slice(0, 7);
}

function alertFutureDate() {
  appAlert('Mecz w przyszłości? Wybierz poprawną datę.', 'info', 'Serio?');
}

function setMatchDraftDate(draft, iso) {
  const today = todayIso();
  draft.date = iso > today ? today : iso;
  draft.calendarMonth = draft.date.slice(0, 7);
  if (draft.date > today) {
    draft.dateError = 'Nie można dodać meczu w przyszłości';
  } else {
    draft.dateError = '';
  }
}

function renderCalendarDays(monthKey, selectedIso, { action = 'pick-calendar-day', minIso = '', allowFuture = false } = {}) {
  const [year, month] = monthKey.split('-').map(Number);
  const today = todayIso();
  const startPad = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month, 0).getDate();
  let html = '';
  ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'].forEach(d => {
    html += `<span class="date-calendar__wd">${d}</span>`;
  });
  for (let i = 0; i < startPad; i++) html += '<span class="date-calendar__pad"></span>';
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const future = !allowFuture && iso > today;
    const disabled = !!minIso && iso < minIso;
    const selected = iso === selectedIso;
    const isToday = iso === today;
    html += `<button type="button" class="date-calendar__day${selected ? ' date-calendar__day--selected' : ''}${isToday ? ' date-calendar__day--today' : ''}${future ? ' date-calendar__day--future' : ''}" data-action="${action}" data-date="${iso}"${isToday ? ` aria-label="${d}, dzisiaj"` : ''}${disabled ? ' disabled' : ''}>${d}</button>`;
  }
  return html;
}

function renderDatePickerSection(draft) {
  const date = draft.date || todayIso();
  const isArchive = date < todayIso();
  const isToday = date === todayIso();
  const monthKey = getCalendarMonth(draft);
  const canNext = canGoCalendarNext(monthKey);

  return `
    <label class="profile-card__label">Data meczu</label>
    <div class="date-picker-field">
      <button class="date-picker-field__combo" type="button" data-action="toggle-date-picker" aria-label="Wybierz datę" aria-expanded="${draft.calendarOpen ? 'true' : 'false'}">
        <span class="date-picker-field__combo-icon">${CALENDAR_ICON}</span>
        <span class="date-picker-field__combo-text" id="new-match-date-display">${formatDateLong(date)}</span>
      </button>
      <input type="hidden" id="new-match-date-value" data-new-match-field="date" value="${date}">
      <div class="date-calendar${draft.calendarOpen ? '' : ' date-calendar--hidden'}" id="new-match-calendar">
        <div class="date-calendar__head">
          <button type="button" class="date-calendar__nav" data-action="calendar-prev-month" aria-label="Poprzedni miesiąc">‹</button>
          <span class="date-calendar__title" id="new-match-calendar-title">${calendarMonthLabel(monthKey)}</span>
          <div class="date-calendar__head-actions">
            <button type="button" class="date-calendar__today" data-action="reset-match-date" aria-label="Ustaw dziś"${isToday || !draft.calendarOpen ? ' hidden' : ''} id="new-match-date-today">${HOME_ICON}</button>
            <button type="button" class="date-calendar__nav${canNext ? '' : ' date-calendar__nav--off'}" data-action="calendar-next-month" aria-label="Następny miesiąc">›</button>
          </div>
        </div>
        <div class="date-calendar__grid" id="new-match-calendar-grid">${renderCalendarDays(monthKey, date)}</div>
      </div>
    </div>
    <div id="new-match-archive-note"${isArchive ? '' : ' hidden'}>
      <p class="new-match__archive-note">Mecz archiwalny — bez czasu na żywo, tylko wyniki setów.</p>
    </div>
    <p class="new-match__error" id="new-match-date-error"${draft.dateError ? '' : ' hidden'}>${draft.dateError || ''}</p>`;
}

function refreshCalendarDOM(draft) {
  const monthKey = getCalendarMonth(draft);
  const title = document.getElementById('new-match-calendar-title');
  const grid = document.getElementById('new-match-calendar-grid');
  const nextBtn = document.querySelector('[data-action="calendar-next-month"]');
  if (title) title.textContent = calendarMonthLabel(monthKey);
  if (grid) grid.innerHTML = renderCalendarDays(monthKey, draft.date);
  if (nextBtn) nextBtn.classList.toggle('date-calendar__nav--off', !canGoCalendarNext(monthKey));
}

function updateNewMatchDateUI() {
  const draft = newMatchDraft;
  if (!draft) return;
  const date = draft.date || todayIso();
  const isToday = date === todayIso();
  const display = document.getElementById('new-match-date-display');
  const hidden = document.getElementById('new-match-date-value');
  const todayBtn = document.getElementById('new-match-date-today');
  const archiveNote = document.getElementById('new-match-archive-note');
  const dateError = document.getElementById('new-match-date-error');
  const submitBtn = document.getElementById('new-match-submit');
  const toggleBtn = document.querySelector('[data-action="toggle-date-picker"]');
  const calendar = document.getElementById('new-match-calendar');
  if (display) display.textContent = formatDateLong(date);
  if (hidden) hidden.value = date;
  if (todayBtn) {
    todayBtn.hidden = !draft.calendarOpen || isToday;
  }
  if (archiveNote) archiveNote.hidden = date >= todayIso();
  if (dateError) {
    dateError.hidden = !draft.dateError;
    dateError.textContent = draft.dateError || '';
  }
  if (submitBtn) {
    submitBtn.textContent = date < todayIso() ? 'Dodaj mecz archiwalny' : 'Rozpocznij mecz';
  }
  if (toggleBtn) toggleBtn.setAttribute('aria-expanded', draft.calendarOpen ? 'true' : 'false');
  if (calendar) calendar.classList.toggle('date-calendar--hidden', !draft.calendarOpen);
  if (draft.calendarOpen) refreshCalendarDOM(draft);
}

/* ---------- v331: „Kto jest na hali” + „Losuj składy” (debel) ---------- */

function normalizePresentIds(ids, mustInclude = []) {
  const out = [];
  [...(ids || []), ...(mustInclude || [])].forEach(id => {
    const n = Number(id);
    if (!Number.isFinite(n) || n <= 0 || out.includes(n) || !getPlayer(n)) return;
    out.push(n);
  });
  return out;
}

function getSeriesMatches(m) {
  if (!m) return [];
  const sid = m.rotationSessionId;
  if (sid == null) return [m];
  return matches.filter(x => x.rotationSessionId === sid || x.id === m.id);
}

function getSeriesPresentIds(m) {
  const series = getSeriesMatches(m);
  const ids = [];
  series.forEach(x => {
    (x.presentIds || []).forEach(id => ids.push(id));
    getMatchPlayerIds(x).forEach(id => ids.push(id));
  });
  return normalizePresentIds(ids, getMatchPlayerIds(m));
}

/** Mecze, z których liczymy „kto ile grał” i „kto z kim grał”: seria źródłowa albo mecze z dnia formularza. */
function getLineupHistoryMatches(draft) {
  const src = draft?.rotationSourceId != null ? matches.find(x => x.id === draft.rotationSourceId) : null;
  if (src) return getSeriesMatches(src);
  const day = draft?.date || todayIso();
  return matches.filter(x => x.date === day && isDoublesMatch(x));
}

function pairKey(a, b) {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

function getLineupHistory(draft) {
  const games = new Map();
  const partners = new Map();
  getLineupHistoryMatches(draft).forEach(m => {
    getMatchPlayerIds(m).forEach(id => games.set(id, (games.get(id) || 0) + 1));
    [m.teamA, m.teamB].forEach(team => {
      if (team?.length === 2) {
        const k = pairKey(team[0], team[1]);
        partners.set(k, (partners.get(k) || 0) + 1);
      }
    });
  });
  const src = draft?.rotationSourceId != null ? matches.find(x => x.id === draft.rotationSourceId) : null;
  const lastPairs = src ? [src.teamA, src.teamB].filter(t => t?.length === 2).map(t => pairKey(t[0], t[1])) : [];
  return { games, partners, lastPairs };
}

function shuffleList(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function getDrawPool(draft) {
  const busy = getDraftBusyPlayerIds(draft);
  return normalizePresentIds(draft?.presentIds).filter(id => !busy.has(id));
}

/** Sprawiedliwe losowanie: grają ci, którzy grali najmniej; pary — te, które grały ze sobą najrzadziej, bez powtórki ostatniej pary. */
function computeFairDoublesLineup(draft) {
  const pool = getDrawPool(draft);
  if (pool.length < 4) return null;
  const { games, partners, lastPairs } = getLineupHistory(draft);
  const chosen = shuffleList(pool)
    .sort((a, b) => (games.get(a) || 0) - (games.get(b) || 0))
    .slice(0, 4);
  const [p, q, r, t] = chosen;
  const options = shuffleList([
    [[p, q], [r, t]],
    [[p, r], [q, t]],
    [[p, t], [q, r]],
  ]);
  const score = pair => (partners.get(pairKey(pair[0], pair[1])) || 0) + (lastPairs.includes(pairKey(pair[0], pair[1])) ? 10 : 0);
  options.sort((x, y) => (score(x[0]) + score(x[1])) - (score(y[0]) + score(y[1])));
  const best = options[0];
  return Math.random() < 0.5 ? best : [best[1], best[0]];
}

function randomDoublesLineup(draft) {
  const pool = shuffleList(getDrawPool(draft));
  if (pool.length < 4) return null;
  return [[pool[0], pool[1]], [pool[2], pool[3]]];
}

function applyLineupToDraft(draft, lineup) {
  if (!draft || !lineup) return;
  draft.openTeamPickerSide = null;
  draft.openPlayerPickerSlot = null;
  applyPairToDraftSide(draft, 'A', lineup[0]);
  applyPairToDraftSide(draft, 'B', lineup[1]);
}

let lineupDrawTimer = null;

function runDoublesLineupDraw() {
  const draft = getDoublesMatchDraft();
  if (!draft || draft.lineupDrawing) return;
  const final = computeFairDoublesLineup(draft);
  if (!final) {
    appAlert('Zaznacz co najmniej 4 osoby, które są na hali i nie grają w innym meczu.', 'warn');
    return;
  }
  draft.lineupDrawing = true;
  draft.lineupOpen = true;
  refreshMatchFormPlayersDOM();
  scrollFormToEl('.team-card');
  const frames = 9 + Math.floor(Math.random() * 3);
  let i = 0;
  const step = () => {
    if (getDoublesMatchDraft() !== draft) {
      draft.lineupDrawing = false;
      return;
    }
    i += 1;
    if (i >= frames) {
      draft.lineupDrawing = false;
      applyLineupToDraft(draft, final);
      refreshMatchFormPlayersDOM();
      showToast('Wylosowano składy', 'success');
      return;
    }
    applyLineupToDraft(draft, randomDoublesLineup(draft));
    refreshMatchFormPlayersDOM();
    lineupDrawTimer = setTimeout(step, 55 + i * 11);
  };
  clearTimeout(lineupDrawTimer);
  step();
}

function getPresentPickerCandidates(draft) {
  const present = new Set(normalizePresentIds(draft.presentIds));
  // goście: zaznaczeni albo grający w ostatnich 90 dniach (stali bywalcy bez konta)
  const day = draft?.date || todayIso();
  const since = new Date(`${day}T12:00:00`);
  since.setDate(since.getDate() - 90);
  const sinceIso = since.toISOString().slice(0, 10);
  const recent = new Set();
  matches.filter(x => String(x.date || '') >= sinceIso).forEach(x => getMatchPlayerIds(x).forEach(id => recent.add(id)));
  const byName = (a, b) => a.displayName.localeCompare(b.displayName, 'pl');
  const regs = players.filter(p => !p.isGuest).sort(byName);
  const guests = players.filter(p => p.isGuest && (present.has(p.id) || recent.has(p.id))).sort(byName);
  return [...regs, ...guests];
}

/** v336: najpierw „Kto jest na hali?” (kafelki, min. 4 osoby, nowy gość), dopiero potem „Losuj składy”. */
function renderPresentPicker(draft) {
  if (draft.type !== 'doubles') return '';
  const isRotation = draft.rotationSourceId != null;
  const open = isRotation || !!draft.presentOpen;
  const present = new Set(normalizePresentIds(draft.presentIds));
  const busy = getDraftBusyPlayerIds(draft);
  const pool = getDrawPool(draft);
  if (!open) {
    return `
    <div class="present-picker__open-row">
      <button class="present-picker__open btn btn--primary btn--full" data-action="toggle-present-picker" type="button">Kto jest na hali?</button>
      <button class="present-picker__help" data-action="present-help" type="button" aria-label="Jak to działa">?</button>
    </div>`;
  }
  const cands = getPresentPickerCandidates(draft);
  const busyLast = list => [...list.filter(p => !busy.has(p.id)), ...list.filter(p => busy.has(p.id))];
  const regs = busyLast(cands.filter(p => !p.isGuest));
  const guests = busyLast(cands.filter(p => p.isGuest));
  const tile = p => {
    const isBusy = busy.has(p.id);
    const on = present.has(p.id) && !isBusy;
    return `<button type="button" class="pick-tile pick-tile--check${on ? ' pick-tile--active' : ''}${isBusy ? ' pick-tile--busy' : ''}" data-action="toggle-present-player" data-player-id="${p.id}"${isBusy ? ' disabled' : ''} aria-pressed="${on ? 'true' : 'false'}">
        ${renderAvatarHtml(p.displayName, getPlayerAvatarUrl(p.id), 'avatar-sm')}
        ${on ? '<span class="pick-tile__check" aria-hidden="true">✓</span>' : ''}
        <span class="pick-tile__name">${escAttr(p.displayName)}</span>
        ${isBusy ? '<span class="pick-tile__meta"><span class="pick-tile__dot"></span>w grze</span>' : ''}
      </button>`;
  };
  const addTile = draft.presentGuestOpen
    ? `<div class="pick-tile pick-tile--add pick-tile--input">
        <input class="profile-card__input" type="text" data-present-guest-input placeholder="Imię gościa" value="${escAttr(draft.presentGuestName || '')}" maxlength="${MAX_PLAYER_TEAM_NAME_LEN}" autocomplete="off">
      </div>`
    : `<button type="button" class="pick-tile pick-tile--add" data-action="present-add-guest"><span class="pick-tile__plus">+</span><span class="pick-tile__name">Nowy gość</span></button>`;
  const enough = pool.length >= 4;
  return `
    <div class="present-picker">
      <div class="present-picker__head">
        <span class="present-picker__title">Kto jest na hali? <button class="present-picker__help" data-action="present-help" type="button" aria-label="Jak to działa">?</button></span>
        <span class="present-picker__count${enough ? ' present-picker__count--ok' : ''}">${pool.length} ${plCountLabel(pool.length, { one: 'osoba', few: 'osoby', many: 'osób' })}</span>
      </div>
      ${regs.length ? `<div class="pick-grid__section">Zawodnicy</div><div class="pick-grid">${regs.map(tile).join('')}</div>` : ''}
      <div class="pick-grid__section">Goście</div>
      <div class="pick-grid">${guests.map(tile).join('')}${addTile}</div>
      ${draft.presentGuestError ? `<p class="new-match__error">${escAttr(draft.presentGuestError)}</p>` : ''}
      ${enough
        ? `<div class="present-picker__actions">
             <button class="btn btn--primary present-picker__draw" data-action="draw-doubles-lineup" type="button"${draft.lineupDrawing ? ' disabled' : ''}>${DICE_ICON} Losuj składy</button>
             <button class="btn btn--rotation present-picker__manual" data-action="present-manual" type="button">Ułóż ręcznie</button>
           </div>`
        : `<p class="present-picker__hint">Zaznacz co najmniej 4 osoby.</p>`}
    </div>`;
}

function confirmPresentGuest() {
  const draft = getDoublesMatchDraft();
  if (!draft || !draft.presentGuestOpen) return;
  const name = (draft.presentGuestName || '').trim();
  if (!name) {
    draft.presentGuestOpen = false;
    draft.presentGuestError = '';
    refreshMatchFormPlayersDOM();
    return;
  }
  const res = findOrCreateGuestPlayer(name);
  if (!res.ok) {
    draft.presentGuestError = res.error || 'Nie udało się dodać gościa';
    refreshMatchFormPlayersDOM();
    return;
  }
  if (res.created) trackProvisionalDraftGuest(draft, res.player.id);
  draft.presentIds = normalizePresentIds([...(draft.presentIds || []), res.player.id]);
  draft.presentGuestOpen = false;
  draft.presentGuestName = '';
  draft.presentGuestError = '';
  refreshMatchFormPlayersDOM();
}

/** Debel: składy (i przycisk startu) dopiero po „Losuj składy” / „Ułóż ręcznie”. */
function draftShowsLineup(draft) {
  return draft.type !== 'doubles' || !!draft.lineupOpen || Object.values(draft.slots || {}).some(Boolean);
}

/** v364: „Rozpocznij mecz” działa dopiero z pełnym składem. */
function draftLineupReady(draft) {
  const need = draft.type === 'doubles' ? ['a1', 'a2', 'b1', 'b2'] : ['a1', 'b1'];
  return !draft.lineupDrawing && need.every(s => draft.slots?.[s]);
}

function draftSubmitAttrs(draft) {
  return `${draftShowsLineup(draft) ? '' : ' hidden'}${draftLineupReady(draft) ? '' : ' disabled'}`;
}

function syncMatchSubmitVisibility() {
  const nm = document.getElementById('new-match-submit');
  if (nm && newMatchDraft) {
    nm.hidden = !draftShowsLineup(newMatchDraft);
    nm.disabled = !draftLineupReady(newMatchDraft);
  }
  const rr = document.getElementById('roster-rotation-submit');
  if (rr && rosterRotationDraft) {
    rr.hidden = !draftShowsLineup(rosterRotationDraft);
    rr.disabled = !draftLineupReady(rosterRotationDraft);
  }
}

/** v349: kto z obecnych na hali siada — widoczne, gdy cały skład jest ustawiony. */
function renderLineupRest(draft) {
  if (draft.lineupDrawing) return '';
  const playing = Object.values(draft.slots || {}).map(Number);
  if (playing.length < 4 || playing.some(id => !id)) return '';
  const rest = getDrawPool(draft).filter(id => !playing.includes(id));
  if (!rest.length) return '';
  return `
    <div class="lineup-rest" role="status">
      <span class="lineup-rest__label">${rest.length > 1 ? 'Odpoczywają' : 'Odpoczywa'}:</span>
      ${rest.map(id => `<span class="lineup-rest__who">${renderAvatarHtml(getPlayerName(id), getPlayerAvatarUrl(id), 'avatar-xs')}<strong>${escAttr(getPlayerName(id))}</strong></span>`).join('')}
    </div>`;
}

function renderNewMatchPlayersSection(draft) {
  const isDoubles = draft.type === 'doubles';
  if (isDoubles) {
    const showTeams = draftShowsLineup(draft);
    return `${renderPresentPicker(draft)}${showTeams ? `${renderDoublesTeamBlock(draft, 'A', 'Drużyna A')}${renderDoublesTeamBlock(draft, 'B', 'Drużyna B')}${renderLineupRest(draft)}` : ''}`;
  }
  const openSlot = ['a1', 'b1'].includes(draft.openPlayerPickerSlot) ? draft.openPlayerPickerSlot : null;
  const guestSlot = ['a1', 'b1'].includes(draft.guestSlot) ? draft.guestSlot : null;
  const tile = (slot, label) => `<div class="singles-slot"><span class="profile-card__label">${label}</span>${guestSlot === slot
    ? `<div class="slot-tile slot-tile--guest"><input class="profile-card__input dropdown-picker__guest-input" type="text" data-new-match-guest-slot="${slot}" placeholder="Imię gościa" value="${escAttr(draft.guestName || '')}" maxlength="${MAX_PLAYER_TEAM_NAME_LEN}" autocomplete="off">${draft.guestError ? `<p class="new-match__error">${escAttr(draft.guestError)}</p>` : ''}</div>`
    : renderSlotTileButton(draft, slot)}</div>`;
  return `
    <div class="dropdown-picker tile-picker singles-picker" data-player-picker="singles">
      <div class="team-card__slot-row">${tile('a1', 'Zawodnik A')}<span class="singles-picker__vs">vs</span>${tile('b1', 'Zawodnik B')}</div>
      ${openSlot ? `<div class="tile-picker__panel">${renderTilePickerGrid(draft, openSlot)}</div>` : ''}
    </div>`;
}

function updateNewMatchTypeUI() {
  const draft = newMatchDraft;
  if (!draft) return;
  document.querySelectorAll('[data-action="set-match-type"]').forEach(btn => {
    btn.classList.toggle('new-match__type-btn--active', btn.dataset.type === draft.type);
  });
  const playersEl = document.getElementById('new-match-players');
  if (playersEl) playersEl.innerHTML = renderNewMatchPlayersSection(draft);
  syncMatchSubmitVisibility();
}

function updateNewMatchPlayersDOM() {
  const playersEl = document.getElementById('new-match-players');
  if (playersEl && newMatchDraft) {
    const guestSlot = newMatchDraft.guestSlot;
    const openSlot = newMatchDraft.openPlayerPickerSlot;
    playersEl.innerHTML = renderNewMatchPlayersSection(newMatchDraft);
    syncMatchSubmitVisibility();
    if (guestSlot) {
      const input = playersEl.querySelector(`[data-new-match-guest-slot="${guestSlot}"]`);
      if (input) input.focus();
    }
    ensureNewMatchPickerVisible();
  }
}

function syncFormPickerScrollPads(glass) {
  const scrollEl = glass?.closest('.new-match-layer__scroll');
  if (!scrollEl || !glass) return;

  const topPad = scrollEl.querySelector('.form-picker-scroll-pad--top');
  const bottomPad = scrollEl.querySelector('.form-picker-scroll-pad--bottom');

  requestAnimationFrame(() => {
    if (topPad) {
      topPad.style.height = '0px';
      topPad.style.marginBottom = '0px';
    }
    if (bottomPad) {
      bottomPad.style.height = '0px';
      bottomPad.style.marginTop = '0px';
    }

    const picker = glass.querySelector('.dropdown-picker--open');
    if (!picker) return;
    const menu = picker.querySelector('.dropdown-picker__menu');
    if (!menu) return;

    requestAnimationFrame(() => {
      const padding = 16;
      const opensUp = picker.classList.contains('dropdown-picker--flip');
      const scrollRect = scrollEl.getBoundingClientRect();
      const menuRect = menu.getBoundingClientRect();

      if (opensUp) {
        const overflow = scrollRect.top + padding - menuRect.top;
        if (topPad && overflow > 0) {
          const h = Math.ceil(overflow);
          topPad.style.height = `${h}px`;
          topPad.style.marginBottom = `-${h}px`;
        }
      } else {
        const overflow = menuRect.bottom - scrollRect.bottom + padding;
        if (bottomPad && overflow > 0) {
          const h = Math.ceil(overflow);
          bottomPad.style.height = `${h}px`;
          bottomPad.style.marginTop = `-${h}px`;
        }
      }

      requestAnimationFrame(() => {
        const scrollRect2 = scrollEl.getBoundingClientRect();
        const menuRect2 = menu.getBoundingClientRect();
        if (opensUp && menuRect2.top < scrollRect2.top + padding) {
          scrollEl.scrollTop -= scrollRect2.top + padding - menuRect2.top;
        } else if (!opensUp && menuRect2.bottom > scrollRect2.bottom - padding) {
          scrollEl.scrollTop += menuRect2.bottom - scrollRect2.bottom + padding;
        }
      });
    });
  });
}

/** v337: przewiń okno formularza (nowy mecz / zmiana składów / nowa drużyna) tak, by element był u góry. */
function scrollFormToEl(selectorOrEl, { offset = 12, smooth = true } = {}) {
  setTimeout(() => {
    const el = typeof selectorOrEl === 'string' ? document.querySelector(selectorOrEl) : selectorOrEl;
    if (!el) return;
    const sc = el.closest('.new-match-layer__scroll');
    if (sc) {
      const top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - offset;
      sc.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' });
    } else {
      el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
    }
  }, 30);
}

function scrollFormToSlot(slot) {
  const btn = document.querySelector(`[data-action="toggle-player-picker"][data-slot="${slot}"]`);
  const box = btn?.closest('.team-card') || btn?.closest('.tile-picker') || btn;
  if (box) scrollFormToEl(box);
}

function ensureNewMatchPickerVisible() {
  syncFormPickerScrollPads(document.getElementById('new-match-glass'));
}

function closeOpenPickers() {
  if (closeTeamFormPickers()) return true;
  if (!newMatchDraft) return false;
  if (!newMatchDraft.openTeamPickerSide && !newMatchDraft.openPlayerPickerSlot) return false;
  newMatchDraft.openTeamPickerSide = null;
  newMatchDraft.openPlayerPickerSlot = null;
  updateNewMatchPlayersDOM();
  return true;
}

function getExcludedPlayerIds(draft, currentSlot) {
  const ids = [];
  Object.entries(draft.slots).forEach(([slot, id]) => {
    if (slot !== currentSlot && id) ids.push(id);
  });
  return ids;
}

function getTeamMeta(m, side) {
  const meta = m.teamMeta?.[side];
  if (!meta) return null;
  if (meta.teamId) {
    const t = getTeam(meta.teamId);
    if (t) {
      return {
        name: meta.name || t.name,
        avatarUrl: meta.avatarUrl || t.avatarUrl,
        teamId: meta.teamId,
      };
    }
  }
  return meta;
}

function getPlayerName(id, m = null) {
  if (id < 0 && m?.tempGuests) {
    return m.tempGuests[id] || m.tempGuests[String(id)] || 'Gość';
  }
  return getPlayer(id)?.displayName ?? '?';
}

function formatTeam(ids, meta, m = null) {
  if (meta?.name?.trim()) return meta.name.trim();
  return ids.map(id => getPlayerName(id, m)).join(' & ');
}

function matchNameLengthClass(name) {
  const len = String(name || '').trim().length;
  if (len > 32) return 'match-board__names--xlong';
  if (len > 24) return 'match-board__names--long';
  if (len > 16) return 'match-board__names--medium';
  return '';
}

function fitSetPlaySideNames() {
  document.querySelectorAll('.set-play__side-name').forEach(el => {
    el.style.fontSize = '';
    let size = parseFloat(getComputedStyle(el).fontSize) || 14;
    const min = 9;
    let guard = 0;
    while (guard < 24 && size > min && (el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2)) {
      size -= 0.5;
      el.style.fontSize = `${size}px`;
      guard += 1;
    }
  });
}

function fitMatchBoardNames() {
  document.querySelectorAll('.match-board--lg .match-board__names, .match-board--card .match-board__names, .set-detail-face .match-board__names').forEach(el => {
    el.style.fontSize = '';
    let size = parseFloat(getComputedStyle(el).fontSize) || 16;
    const min = 10;
    let guard = 0;
    while (guard < 24 && size > min && (el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2)) {
      size -= 1;
      el.style.fontSize = `${size}px`;
      guard += 1;
    }
  });
}

function isDesktopLikeDevice() {
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches && window.innerWidth >= 900;
}

function isTouchOrientationDevice() {
  if (isDesktopLikeDevice()) return false;
  if (window.matchMedia('(hover: none) and (pointer: coarse)').matches) return true;
  if (navigator.maxTouchPoints > 0 && Math.min(window.innerWidth, window.innerHeight) <= 1024) return true;
  return false;
}

function isLandscapeViewport() {
  if (window.screen?.orientation?.type) {
    return window.screen.orientation.type.startsWith('landscape');
  }
  if (window.matchMedia('(orientation: landscape)').matches) return true;
  return window.innerWidth > window.innerHeight;
}

function syncOrientationLayout() {
  const app = document.getElementById('app');
  if (!app) return;
  const touchLandscape = isTouchOrientationDevice() && isLandscapeViewport();
  const matchOpen = openMatchId != null && currentTab === 'matches';
  const setOpen = matchOpen && setPlayOpen;
  app.classList.toggle('app--match-landscape', touchLandscape && matchOpen && !setOpen);
  app.classList.toggle('app--set-landscape', touchLandscape && setOpen);
}

let orientationFitTimer = null;
function scheduleMatchFaceFit() {
  syncOrientationLayout();
  clearTimeout(orientationFitTimer);
  orientationFitTimer = setTimeout(() => {
    requestAnimationFrame(() => {
      fitMatchBoardNames();
      fitSetPlaySideNames();
      syncOrientationLayout();
    });
  }, 80);
}

function bindOrientationListeners() {
  window.addEventListener('orientationchange', scheduleMatchFaceFit);
  window.addEventListener('resize', scheduleMatchFaceFit);
  try {
    window.screen?.orientation?.addEventListener('change', scheduleMatchFaceFit);
  } catch (_) {}
  const mq = window.matchMedia('(orientation: landscape)');
  if (mq.addEventListener) mq.addEventListener('change', scheduleMatchFaceFit);
  else if (mq.addListener) mq.addListener(scheduleMatchFaceFit);
}

function getCurrentPlayer() {
  return userSession.playerId != null ? getPlayer(userSession.playerId) : null;
}

function findPlayerByAuthUserId(authUserId) {
  return players.find(p => p.authUserId === authUserId);
}

function dedupePlayers() {
  const idRemap = new Map();
  const kept = [];
  const authSeen = new Map();
  const guestSeen = new Map();
  const sorted = [...players].sort((a, b) => a.id - b.id);

  for (const p of sorted) {
    if (p.authUserId) {
      if (authSeen.has(p.authUserId)) {
        idRemap.set(p.id, authSeen.get(p.authUserId));
        continue;
      }
      authSeen.set(p.authUserId, p.id);
      kept.push({ ...p, isGuest: false });
      continue;
    }
    if (p.isGuest) {
      const key = p.displayName.trim().toLowerCase();
      if (guestSeen.has(key)) {
        idRemap.set(p.id, guestSeen.get(key));
        continue;
      }
      guestSeen.set(key, p.id);
      kept.push(p);
      continue;
    }
    const key = `__reg__:${p.displayName.trim().toLowerCase()}`;
    if (guestSeen.has(key)) {
      idRemap.set(p.id, guestSeen.get(key));
      continue;
    }
    guestSeen.set(key, p.id);
    kept.push(p);
  }

  players = kept;

  if (!idRemap.size) return;

  const remap = id => idRemap.get(id) ?? id;
  matches = matches.map(m => {
    const next = {
      ...normalizeMatch(m),
      teamA: (m.teamA || []).map(remap),
      teamB: (m.teamB || []).map(remap),
    };
    if (m.createdGuestIds?.length) {
      next.createdGuestIds = [...new Set(m.createdGuestIds.map(remap))]
        .filter(id => getPlayer(id)?.isGuest);
    }
    return next;
  }).filter(m => m.teamA.length > 0 && m.teamB.length > 0);
  teams = teams.map(t => ({
    ...t,
    playerIds: (t.playerIds || []).map(remap),
  })).filter(t => t.playerIds.length >= 2);
  if (userSession.playerId != null && idRemap.has(userSession.playerId)) {
    userSession.playerId = idRemap.get(userSession.playerId);
  }
}

function removePlayerFromData(playerId) {
  recordLeagueTombstone('players', playerId);
  players = players.filter(p => p.id !== playerId);
  matches.forEach(m => {
    m.teamA = (m.teamA || []).filter(id => id !== playerId);
    m.teamB = (m.teamB || []).filter(id => id !== playerId);
  });
  matches = matches.filter(m => {
    const keep = m.teamA.length > 0 && m.teamB.length > 0;
    // v317: mecz znikający razem z zawodnikiem też dostaje tombstone — inaczej wraca z chmury.
    if (!keep) recordLeagueTombstone('matches', m.id);
    return keep;
  });
  teams = teams.map(t => ({
    ...t,
    playerIds: (t.playerIds || []).filter(id => id !== playerId),
  })).filter(t => {
    if (t.playerIds.length >= 2) return true;
    recordLeagueTombstone('teams', t.id);
    return false;
  });
}

function deletePlayerById(playerId) {
  if (playerId === userSession.playerId) {
    return { ok: false, error: 'Własne konto usuń w profilu użytkownika' };
  }
  if (getPlayerLiveMatch(playerId)) {
    return { ok: false, error: 'Nie można usunąć zawodnika biorącego udział w trwającym meczu' };
  }
  const p = getPlayer(playerId);
  if (!p) return { ok: false, error: 'Nie znaleziono zawodnika' };
  removePlayerFromData(playerId);
  return { ok: true };
}

function deleteTeamById(teamId) {
  const team = getTeam(teamId);
  if (!team) return { ok: false, error: 'Nie znaleziono drużyny' };
  recordLeagueTombstone('teams', teamId);
  teams = teams.filter(t => t.id !== teamId);
  matches.forEach(m => {
    if (m.teamMeta?.A?.teamId === teamId) delete m.teamMeta.A.teamId;
    if (m.teamMeta?.B?.teamId === teamId) delete m.teamMeta.B.teamId;
  });
  return { ok: true };
}

function defaultNameFromAuthUser(user) {
  const meta = user.user_metadata || {};
  if (meta.full_name) {
    const part = String(meta.full_name).trim().split(/\s+/)[0];
    if (part) return clampPlayerOrTeamName(part);
  }
  if (meta.name) return clampPlayerOrTeamName(meta.name);
  if (user.email) {
    const local = user.email.split('@')[0];
    if (local) return clampPlayerOrTeamName(local);
  }
  return 'Zawodnik';
}

function ensurePlayerForAuthUser(user, { allowGuestClaim = false } = {}) {
  if (!user?.id) return { player: null, isNew: false, claimApplied: false, claimPending: false };
  const claimApplied = allowGuestClaim ? tryApplyGuestClaim(user) : false;
  let player = findPlayerByAuthUserId(user.id);
  if (claimApplied) {
    player = findPlayerByAuthUserId(user.id) || getPlayer(userSession.playerId);
    reconcilePinKey(user.id);
    syncUserSessionAvatarFromPlayer();
    return { player, isNew: false, claimApplied: true, claimPending: false };
  }
  let pendingClaim = getPendingGuestClaim();
  const isNew = !player;
  if (!player) {
    if (pendingClaim) {
      const claimGuest = getPlayer(pendingClaim.playerId);
      if (!claimGuest) {
        userSession.loggedIn = true;
        userSession.authEmail = user.email || null;
        userSession.playerId = null;
        reconcilePinKey(user.id);
        syncUserSessionAvatarFromPlayer();
        return { player: null, isNew: false, claimApplied: false, claimPending: true };
      }
      if (claimGuest.isGuest && isGuestClaimTokenValid(claimGuest, pendingClaim.token)) {
        userSession.loggedIn = true;
        userSession.authEmail = user.email || null;
        userSession.playerId = null;
        reconcilePinKey(user.id);
        syncUserSessionAvatarFromPlayer();
        return { player: null, isNew: false, claimApplied: false, claimPending: true };
      }
      inviteStoreRemove(PENDING_CLAIM_KEY);
      if (inviteAuthMode === 'guest') inviteAuthMode = null;
      pendingClaim = null;
    }
    const defaultName = defaultNameFromAuthUser(user);
    const nameKey = defaultName.trim().toLowerCase();
    const guest = findClaimableGuestForUser(user)
      || players.find(p => p.isGuest && p.displayName.trim().toLowerCase() === nameKey);
    const orphan = players.find(p => !p.authUserId && !p.isGuest && p.displayName.trim().toLowerCase() === nameKey);
    if (guest) {
      guest.isGuest = false;
      guest.authUserId = user.id;
      player = guest;
    } else if (orphan) {
      orphan.authUserId = user.id;
      orphan.isGuest = false;
      player = orphan;
    } else {
      const id = nextPlayerId();
      player = {
        id,
        displayName: defaultName,
        isGuest: false,
        authUserId: user.id,
      };
      players.push(player);
    }
  }
  dedupePlayers();
  player = findPlayerByAuthUserId(user.id) || player;
  userSession.playerId = player.id;
  userSession.loggedIn = true;
  userSession.authEmail = user.email || null;
  if (user.email) syncPlayerAuthEmail(player, user.email);
  reconcilePinKey(user.id);
  const avatar = user.user_metadata?.avatar_url || user.user_metadata?.picture;
  if (!player.avatarUrl && avatar) setPlayerAvatarUrl(player.id, avatar);
  syncUserSessionAvatarFromPlayer();
  return { player, isNew, claimApplied, claimPending: false };
}

function tryRetryGuestClaimAfterLeagueSync() {
  const user = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser() : null;
  if (!user?.id || !userSession.loggedIn) return false;
  const claim = getPendingGuestClaim();
  const linked = findPlayerByAuthUserId(user.id);
  const claimGuest = claim ? getPlayer(claim.playerId) : null;
  if (linked && claimGuest?.isGuest && linked.id !== claimGuest.id
    && (!claim.token || isGuestClaimTokenValid(claimGuest, claim.token))) {
    mergeGuestClaimFromDuplicate(claimGuest.id, linked.id);
    userSession.playerId = claimGuest.id;
    userSession.loggedIn = true;
    inviteAuthMode = null;
    inviteStoreRemove(PENDING_CLAIM_KEY);
    reconcilePinKey(user.id);
    syncUserSessionAvatarFromPlayer();
    saveState({ immediatePush: true, forceLeaguePush: true });
    showToast(
      `Połączono konto z profilem gościa „${claimGuest.displayName}” — mecze i statystyki są Twoje`,
      'success',
    );
    requestProfilePanel();
    render();
    return true;
  }
  if (linked && !linked.isGuest && computePlayerStats(linked.id).combined.matchesPlayed === 0) {
    const statsGuest = players.find(p =>
      p.isGuest
      && p.id !== linked.id
      && namesSimilarForGuestClaim(p.displayName, linked.displayName)
      && computePlayerStats(p.id).combined.matchesPlayed > 0,
    );
    if (statsGuest && mergeGuestClaimFromDuplicate(statsGuest.id, linked.id)) {
      userSession.playerId = statsGuest.id;
      reconcilePinKey(user.id);
      syncUserSessionAvatarFromPlayer();
      saveState({ immediatePush: true, forceLeaguePush: true });
      showToast(
        `Połączono konto z profilem gościa „${statsGuest.displayName}” — mecze i statystyki są Twoje`,
        'success',
      );
      requestProfilePanel();
      render();
      return true;
    }
  }
  if (!claim && !linked) {
    const guest = findClaimableGuestForUser(user);
    if (guest && claimGuestForAuthUser(user, guest)) {
      reconcilePinKey(user.id);
      syncUserSessionAvatarFromPlayer();
      saveState({ immediatePush: true, forceLeaguePush: true });
      showToast(
        `Przejęto profil gościa „${guest.displayName}” — mecze i statystyki są Twoje`,
        'success',
      );
      requestProfilePanel();
      render();
      return true;
    }
  }
  if (!tryApplyGuestClaim(user)) return false;
  reconcilePinKey(user.id);
  syncUserSessionAvatarFromPlayer();
  saveState({ immediatePush: true, forceLeaguePush: true });
  const claimed = getCurrentPlayer();
  showToast(
    `Przejęto profil gościa „${claimed?.displayName || 'gościa'}” — mecze i statystyki są Twoje`,
    'success',
  );
  requestProfilePanel();
  render();
  return true;
}

function publishLinkedPlayerToCloudIfNeeded(user) {
  if (!user?.id) return false;
  const player = findPlayerByAuthUserId(user.id);
  if (!player || player.isGuest) return false;
  saveState({ immediatePush: true, forceLeaguePush: true });
  return true;
}

function readPendingGoogleRelink() {
  try {
    const raw = sessionStorage.getItem(GOOGLE_RELINK_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data?.playerId || Date.now() - (data.at || 0) > 15 * 60 * 1000) {
      sessionStorage.removeItem(GOOGLE_RELINK_KEY);
      return null;
    }
    return data;
  } catch (_) {
    sessionStorage.removeItem(GOOGLE_RELINK_KEY);
    return null;
  }
}

function isGoogleRelinkPending() {
  return googleRelinkInProgress || !!readPendingGoogleRelink();
}

function applyPendingGoogleRelink(user) {
  const pending = readPendingGoogleRelink();
  if (!pending || !user?.id) return false;

  const player = getPlayer(pending.playerId);
  if (!player) {
    sessionStorage.removeItem(GOOGLE_RELINK_KEY);
    return false;
  }

  players.forEach(p => {
    if (p.id !== player.id && p.authUserId === user.id) p.authUserId = null;
  });

  if (pending.oldAuthUserId && pending.oldAuthUserId !== user.id) {
    const store = getBiometricStore();
    if (store[pending.oldAuthUserId]) {
      store[user.id] = store[pending.oldAuthUserId];
      delete store[pending.oldAuthUserId];
      localStorage.setItem(BIOMETRIC_STORE_KEY, JSON.stringify(store));
    }
  }

  player.authUserId = user.id;
  player.isGuest = false;
  dedupePlayers();
  userSession.playerId = player.id;
  userSession.loggedIn = true;
  userSession.authEmail = user.email || null;
  syncUserSessionAvatarFromPlayer();

  sessionStorage.removeItem(GOOGLE_RELINK_KEY);
  googleRelinkInProgress = false;
  return true;
}

async function finishAuthSession(user, { openProfile = false, initialPin = null } = {}) {
  // v355: po świadomym zalogowaniu zawsze profil — PIN, powiadomienia, zdjęcie
  let loginJustNow = false;
  try {
    loginJustNow = sessionStorage.getItem(OPEN_PROFILE_AFTER_LOGIN_KEY) === '1';
    sessionStorage.removeItem(OPEN_PROFILE_AFTER_LOGIN_KEY);
  } catch (_) {}
  if (typeof BadmintonCloud !== 'undefined' && BadmintonCloud.refreshLeagueFromCloud) {
    await BadmintonCloud.refreshLeagueFromCloud().catch(() => {});
  }
  if (applyPendingGoogleRelink(user)) {
    await BadmintonCloud.forcePushState();
    requestProfilePanel();
    saveState();
    render();
    showToast('Konto Google zostało zmienione', 'success');
    return;
  }
  const { player, isNew, claimApplied, claimPending } = ensurePlayerForAuthUser(user, { allowGuestClaim: true });
  if (!player && !claimPending) return;
  setSessionRole('player');
  suppressAutoPlayerBootstrap = false;
  reconcilePinKey(user.id);
  if (claimPending) {
    if (initialPin) await setUserPin(initialPin);
    if (tryRetryGuestClaimAfterLeagueSync()) return;
    saveState();
    render();
    return;
  }
  if (getPendingJoinInvite()) inviteStoreRemove(PENDING_JOIN_KEY);
  if (resolvePendingPlanAfterAuth()) {
    saveState();
    render();
    return;
  }
  if (claimApplied) {
    showToast(`Przejęto profil gościa „${player.displayName}” — mecze i statystyki są Twoje`, 'success');
    requestProfilePanel();
  } else if (openProfile || isNew || authWantsProfile || needsPinSetup() || loginJustNow) {
    requestProfilePanel();
  }
  if (initialPin) {
    await setUserPin(initialPin);
    pinSetupOpen = false;
  } else if (needsPinSetup()) {
    pinSetupOpen = true;
  } else {
    pinSetupOpen = false;
  }
  const linkedPlayer = findPlayerByAuthUserId(user.id);
  saveState({
    immediatePush: true,
    forceLeaguePush: claimApplied || (!!linkedPlayer && !linkedPlayer.isGuest),
  });
  upgradeRefereeAccountOnLogin();
  render();
}

function requestProfilePanel() {
  authWantsProfile = true;
  profileOpen = true;
}

async function completeEmailRegistration(email, password, pin) {
  const data = await BadmintonCloud.signUpWithEmail(email, password);
  if (data.session?.user) {
    await finishAuthSession(data.user, { openProfile: true, initialPin: pin });
    showToast('Konto utworzone — witaj w lidze!', 'success');
    return;
  }
  if (data.user?.identities?.length === 0) {
    profileAuthError = 'Ten adres e-mail jest już zarejestrowany. Zaloguj się lub użyj resetu hasła.';
    render();
    return;
  }
  try {
    const signInData = await BadmintonCloud.signInWithEmail(email, password);
    await finishAuthSession(signInData.user, { openProfile: true, initialPin: pin });
    showToast('Konto utworzone — witaj w lidze!', 'success');
  } catch (signInErr) {
    profileAuthError = formatAuthError(signInErr);
    if (String(signInErr?.message || '').toLowerCase().includes('confirm')) {
      profileAuthNotice = 'Sprawdź skrzynkę (także spam) i kliknij link potwierdzający. Potem zaloguj się tutaj.';
    }
    render();
  }
}

function normalizeAuthEmail(raw) {
  return String(raw || '').trim().toLowerCase();
}

function syncPlayerAuthEmail(player, _email) {
  // v362: nie zapisujemy e-maila w lidze — własny e-mail jest w userSession (prywatna tabela konta)
  if (player && 'authEmail' in player) {
    delete player.authEmail;
    touchPlayerUpdated(player);
  }
}

function findPlayerByRegisteredEmail(email) {
  const norm = normalizeAuthEmail(email);
  if (!norm) return null;
  return players.find(p => {
    if (normalizeAuthEmail(p.authEmail) === norm) return true;
    if (normalizeAuthEmail(p.pendingClaim?.email) === norm) return true;
    return false;
  }) || null;
}

function openForgotPasswordModal() {
  forgotPasswordOpen = true;
  forgotPasswordError = '';
  forgotPasswordNotice = '';
  render();
}

function closeForgotPasswordModal() {
  if (!forgotPasswordOpen) return;
  forgotPasswordOpen = false;
  forgotPasswordError = '';
  forgotPasswordNotice = '';
  mountForgotPasswordOverlay();
}

async function submitForgotPasswordForm() {
  forgotPasswordError = '';
  forgotPasswordNotice = '';
  const email = normalizeAuthEmail(document.getElementById('forgot-password-email')?.value || '');
  if (!email) {
    forgotPasswordError = 'Podaj adres e-mail';
    mountForgotPasswordOverlay();
    return;
  }
  if (!isValidAuthEmail(email)) {
    forgotPasswordError = 'Podaj poprawny adres e-mail';
    mountForgotPasswordOverlay();
    return;
  }
  // v353: bez sprawdzania listy zawodników na telefonie — mogła być pusta i odmawiać bez powodu
  try {
    await BadmintonCloud.requestPasswordReset(email);
    forgotPasswordNotice = 'Jeśli to konto istnieje, link jest już w skrzynce (sprawdź też spam).';
  } catch (err) {
    forgotPasswordError = formatAuthError(err);
  }
  mountForgotPasswordOverlay();
}

function beginPasswordRecovery(user) {
  passwordRecoveryOpen = true;
  passwordRecoveryError = '';
  profileAuthShowPassword = false;
  rolePickerOpen = false;
  profileOpen = false;
  forgotPasswordOpen = false;
  forgotPasswordError = '';
  forgotPasswordNotice = '';
  if (user?.email) syncPlayerAuthEmail(findPlayerByRegisteredEmail(user.email), user.email);
  setSessionRole('player');
  render();
}

async function completePasswordRecovery(password) {
  await BadmintonCloud.updatePassword(password);
  passwordRecoveryOpen = false;
  passwordRecoveryError = '';
  profileAuthShowPassword = false;
  const user = BadmintonCloud.getUser();
  if (user) await finishAuthSession(user, { openProfile: true });
  showToast('Hasło zostało zmienione', 'success');
}

function isValidAuthEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function formatAuthError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  if (msg.includes('invalid login credentials') || msg.includes('invalid credentials')) {
    return 'Nieprawidłowy e-mail lub hasło.';
  }
  if (msg.includes('user already registered') || msg.includes('already been registered')) {
    return 'Ten e-mail jest już zarejestrowany — przełącz się na „Zaloguj się”.';
  }
  if (msg.includes('email not confirmed') || msg.includes('not confirmed')) {
    return 'Konto czeka na potwierdzenie — kliknij link w mailu od nas (sprawdź też spam).';
  }
  if (msg.includes('password') && (msg.includes('least') || msg.includes('short') || msg.includes('6'))) {
    return 'Hasło musi mieć co najmniej 6 znaków.';
  }
  if (msg.includes('valid email') || msg.includes('validate email') || msg.includes('invalid email')) {
    return 'Podaj poprawny adres e-mail.';
  }
  if (msg.includes('rate limit') || msg.includes('too many') || msg.includes('over_email_send_rate_limit')) {
    return 'Za dużo prób — odczekaj chwilę i spróbuj ponownie.';
  }
  if (msg.includes('signup is disabled')) {
    return 'Rejestracja e-mailem jest chwilowo wyłączona. Zaloguj się przez Google.';
  }
  return err?.message || 'Błąd logowania';
}

function generateAuthPassword(len = 14) {
  const chars = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%&*';
  const bytes = new Uint32Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, n => chars[n % chars.length]).join('');
}

function authPasswordToggleIcon() {
  return profileAuthShowPassword ? AUTH_ICON_EYE : AUTH_ICON_EYE_OFF;
}

function renamePlayer(id, newName) {
  const err = playerOrTeamNameError(newName, 'Podaj imię');
  if (err) return { ok: false, error: err };
  const trimmed = clampPlayerOrTeamName(newName);
  if (isNameTaken(trimmed, id)) return { ok: false, error: 'Ta nazwa jest już zajęta' };
  const player = getPlayer(id);
  if (!player) return { ok: false, error: 'Nie znaleziono zawodnika' };
  player.displayName = trimmed;
  saveState();
  return { ok: true };
}

/** v344: jedna postać daty w całej aplikacji: „16 grudnia, środa” (rok tylko, gdy inny niż bieżący). */
function formatDate(iso, { weekday = true } = {}) {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return 'bez daty';
  const opts = { day: 'numeric', month: 'long' };
  if (d.getFullYear() !== Number(todayIso().slice(0, 4))) opts.year = 'numeric';
  const day = d.toLocaleDateString('pl-PL', opts);
  return weekday ? `${day}, ${d.toLocaleDateString('pl-PL', { weekday: 'long' })}` : day;
}

function initials(name) {
  return name.slice(0, 2).toUpperCase();
}

const AVATAR_SHAPE_CIRCLE = 'circle';
const AVATAR_SHAPE_TEAM = 'team';

function avatarShapeClass(shape) {
  return shape === AVATAR_SHAPE_TEAM ? 'avatar-shape--team' : 'avatar-shape--circle';
}

function avatarBorderClass(border) {
  if (border === 'side-a' || border === 'side-b') return `avatar-border--${border}`; // v377: kolor strony meczu
  return border === 'plain' ? 'avatar-border--plain' : 'avatar-border--accent';
}

function renderAvatarHtml(name, avatarUrl, sizeClass, opts = {}) {
  const shape = opts.shape || AVATAR_SHAPE_CIRCLE;
  const border = opts.border || 'accent';
  const shapeCls = avatarShapeClass(shape);
  const borderCls = avatarBorderClass(border);
  if (avatarUrl) {
    return `<span class="avatar-frame ${sizeClass} ${shapeCls} ${borderCls}"><img class="avatar-frame__img" src="${avatarUrl}" alt=""></span>`;
  }
  return `<span class="${sizeClass} avatar--initials ${shapeCls} ${borderCls}">${initials(name)}</span>`;
}

function renderMatchPlayerLink(playerId, innerHtml, className = '') {
  return `<button type="button" class="match-player-link ${className}" data-action="open-match-player" data-player-id="${playerId}">${innerHtml}</button>`;
}

function renderPlayerAvatars(ids, sizeClass = 'avatar-sm', opts = {}) {
  const border = opts.border ?? 'accent';
  const m = opts.match ?? null;
  const linkPlayers = !!opts.linkPlayers;
  const items = ids.map((id, i) => {
    const p = getPlayer(id);
    if (!p) return '';
    const z = ids.length - i;
    const displayName = m ? getPlayerName(id, m) : p.displayName;
    const avatar = renderAvatarHtml(displayName, getPlayerAvatarUrl(id), sizeClass, { shape: AVATAR_SHAPE_CIRCLE, border });
    const inner = linkPlayers ? renderMatchPlayerLink(id, avatar) : avatar;
    return `<span class="match-card__avatar-slot" style="z-index:${z}">${inner}</span>`;
  }).filter(Boolean);
  if (!items.length) return '';
  const overlap = items.length > 1 ? ' match-card__avatars--overlap' : '';
  return `<div class="match-card__avatars${overlap}">${items.join('')}</div>`;
}

function renderTeamDedicatedAvatar(name, avatarUrl, sizeClass, opts = {}) {
  const border = opts.border ?? 'accent';
  const inner = renderAvatarHtml(name, avatarUrl, sizeClass, { shape: AVATAR_SHAPE_TEAM, border });
  return `<div class="match-card__avatars match-card__avatars--team-photo"><span class="match-card__avatar-slot">${inner}</span></div>`;
}

function renderTeamEntityAvatar(team, sizeClass = 'avatar-sm', opts = {}) {
  if (!team) return '';
  const border = opts.border ?? 'accent';
  if (team.avatarUrl) {
    return renderTeamDedicatedAvatar(team.name, team.avatarUrl, sizeClass, { border });
  }
  return renderPlayerAvatars(team.playerIds, sizeClass, { border });
}

function renderSideAvatars(m, side, sizeClass = 'avatar-sm', opts = {}) {
  const border = opts.border ?? (side === 'A' ? 'side-a' : 'side-b');
  const linkPlayers = !!opts.linkPlayers;
  const ids = side === 'A' ? m.teamA : m.teamB;
  if (ids.length === 1) {
    const id = ids[0];
    const inner = renderAvatarHtml(getPlayerName(id, m), getPlayerAvatarUrl(id), sizeClass, { shape: AVATAR_SHAPE_CIRCLE, border });
    const avatarInner = linkPlayers ? renderMatchPlayerLink(id, inner) : inner;
    return `<div class="match-card__avatars"><span class="match-card__avatar-slot">${avatarInner}</span></div>`;
  }
  const meta = getTeamMeta(m, side);
  if (meta?.avatarUrl) {
    const label = meta.name || formatTeam(ids, meta, m);
    return renderTeamDedicatedAvatar(label, meta.avatarUrl, sizeClass, { border });
  }
  return renderPlayerAvatars(ids, sizeClass, { border, match: m, linkPlayers });
}

// ===== v356: okna od dołu nad klawiaturą telefonu =====
function updateKeyboardInset() {
  const vv = window.visualViewport;
  if (!vv) return;
  const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
  document.documentElement.style.setProperty('--kb-inset', `${inset > 60 ? inset : 0}px`);
}
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', updateKeyboardInset);
  window.visualViewport.addEventListener('scroll', updateKeyboardInset);
}
function focusSheetField(el) {
  if (!el) return;
  el.focus({ preventScroll: true });
  setTimeout(() => el.scrollIntoView({ block: 'center', behavior: 'smooth' }), 320);
}
document.addEventListener('focusin', e => {
  const el = e.target;
  if (!el?.matches?.('.confirm-sheet input, .confirm-sheet textarea')) return;
  setTimeout(() => {
    updateKeyboardInset();
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, 320);
});

// ===== v356: kadrowanie zdjęcia (przesuń, przybliż) w osobnym oknie =====
function openAvatarCropper(file) {
  return new Promise((resolve, reject) => {
    const srcUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => { URL.revokeObjectURL(srcUrl); reject(new Error('Nie udało się wczytać zdjęcia')); };
    img.onload = () => {
      const root = document.createElement('div');
      root.className = 'crop-sheet';
      root.innerHTML = `
        <div class="crop-sheet__panel" role="dialog" aria-modal="true" aria-label="Ustaw zdjęcie">
          <h3 class="crop-sheet__title">Ustaw zdjęcie</h3>
          <div class="crop-stage"><img class="crop-stage__img" alt="" draggable="false"><span class="crop-stage__mask"></span></div>
          <input class="crop-sheet__zoom" type="range" min="1" max="4" step="0.01" value="1" aria-label="Przybliżenie">
          <div class="crop-sheet__actions">
            <button class="btn btn--outline" data-crop="cancel" type="button">Anuluj</button>
            <button class="btn btn--primary" data-crop="ok" type="button">Gotowe</button>
          </div>
        </div>`;
      document.body.appendChild(root);
      const stage = root.querySelector('.crop-stage');
      const view = root.querySelector('.crop-stage__img');
      const zoomEl = root.querySelector('.crop-sheet__zoom');
      view.src = srcUrl;
      const W = img.naturalWidth;
      const H = img.naturalHeight;
      const S = stage.clientWidth || 300;
      const base = Math.max(S / W, S / H);
      let zoom = 1;
      let x = (S - W * base) / 2;
      let y = (S - H * base) / 2;
      const scale = () => base * zoom;
      const clamp = () => {
        const sc = scale();
        x = Math.min(0, Math.max(S - W * sc, x));
        y = Math.min(0, Math.max(S - H * sc, y));
      };
      const draw = () => {
        clamp();
        view.style.width = `${W}px`;
        view.style.height = `${H}px`;
        view.style.transform = `translate(${x}px, ${y}px) scale(${scale()})`;
        zoomEl.value = String(zoom);
      };
      const zoomAt = (newZoom, cx, cy) => {
        const old = scale();
        zoom = Math.min(4, Math.max(1, newZoom));
        const k = scale() / old;
        x = cx - (cx - x) * k;
        y = cy - (cy - y) * k;
        draw();
      };
      draw();
      const pts = new Map();
      let lastDist = 0;
      let lastMid = null;
      const local = e => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
      stage.addEventListener('pointerdown', e => {
        stage.setPointerCapture?.(e.pointerId);
        pts.set(e.pointerId, local(e));
        lastDist = 0;
        lastMid = null;
      });
      stage.addEventListener('pointermove', e => {
        if (!pts.has(e.pointerId)) return;
        const prev = pts.get(e.pointerId);
        const cur = local(e);
        pts.set(e.pointerId, cur);
        if (pts.size === 1) {
          x += cur.x - prev.x;
          y += cur.y - prev.y;
          draw();
        } else if (pts.size >= 2) {
          const [a, b] = [...pts.values()];
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          if (lastDist && lastMid) {
            x += mid.x - lastMid.x;
            y += mid.y - lastMid.y;
            zoomAt(zoom * (dist / lastDist), mid.x, mid.y);
          }
          lastDist = dist;
          lastMid = mid;
        }
      });
      const up = e => { pts.delete(e.pointerId); lastDist = 0; lastMid = null; };
      stage.addEventListener('pointerup', up);
      stage.addEventListener('pointercancel', up);
      stage.addEventListener('wheel', e => {
        e.preventDefault();
        const p = local(e);
        zoomAt(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08), p.x, p.y);
      }, { passive: false });
      zoomEl.addEventListener('input', () => zoomAt(parseFloat(zoomEl.value) || 1, S / 2, S / 2));
      const finish = result => {
        URL.revokeObjectURL(srcUrl);
        document.removeEventListener('keydown', onKey);
        root.remove();
        resolve(result);
      };
      const onKey = e => { if (e.key === 'Escape') finish(null); };
      document.addEventListener('keydown', onKey);
      root.addEventListener('click', e => {
        const btn = e.target.closest('[data-crop]');
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();
        if (btn.dataset.crop === 'cancel') { finish(null); return; }
        const out = AVATAR_MAX_PX;
        const canvas = document.createElement('canvas');
        canvas.width = out;
        canvas.height = out;
        const sc = scale();
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, -x / sc, -y / sc, S / sc, S / sc, 0, 0, out, out);
        finish(canvas.toDataURL('image/jpeg', 0.88));
      });
    };
    img.src = srcUrl;
  });
}

async function prepareAvatarFromFile(file) {
  document.activeElement?.blur?.();
  const dataUrl = await openAvatarCropper(file);
  if (!dataUrl) return null;
  return storeAvatarInCloud(dataUrl);
}

async function storeAvatarInCloud(dataUrl) {
  if (typeof BadmintonCloud === 'undefined' || !BadmintonCloud.getUser?.() || !BadmintonCloud.uploadAvatarDataUrl) {
    return dataUrl;
  }
  try {
    return await BadmintonCloud.uploadAvatarDataUrl(dataUrl);
  } catch (err) {
    console.warn('[avatar upload]', err);
    return dataUrl;
  }
}

const isInlineAvatar = url => typeof url === 'string' && url.startsWith('data:image/');
let avatarMigrationRunning = false;
let avatarMigrationTimer = null;

function scheduleAvatarMigration(delayMs = 4000) {
  clearTimeout(avatarMigrationTimer);
  avatarMigrationTimer = setTimeout(() => {
    migrateInlineAvatarsToStorage().catch(err => console.warn('[avatar migration]', err));
  }, delayMs);
}

/** Jednorazowo przenosi zdjęcia zapisane w danych ligi (data URL) do magazynu i podmienia je na adresy. */
async function migrateInlineAvatarsToStorage() {
  if (avatarMigrationRunning) return;
  if (typeof BadmintonCloud === 'undefined' || !BadmintonCloud.getUser?.() || !BadmintonCloud.uploadAvatarDataUrl) return;
  if (!navigator.onLine) return;
  const unique = new Set();
  players.forEach(p => { if (isInlineAvatar(p.avatarUrl)) unique.add(p.avatarUrl); });
  teams.forEach(t => { if (isInlineAvatar(t.avatarUrl)) unique.add(t.avatarUrl); });
  matches.forEach(m => {
    if (m.status === 'active') return; // trwający mecz zostawiamy w spokoju (merge live)
    ['A', 'B'].forEach(side => { if (isInlineAvatar(m.teamMeta?.[side]?.avatarUrl)) unique.add(m.teamMeta[side].avatarUrl); });
  });
  if (!unique.size) return;
  avatarMigrationRunning = true;
  try {
    const uploaded = new Map();
    for (const dataUrl of unique) {
      try {
        uploaded.set(dataUrl, await BadmintonCloud.uploadAvatarDataUrl(dataUrl));
      } catch (err) {
        console.warn('[avatar migration] upload failed', err);
      }
    }
    if (!uploaded.size) return;
    // Ponowny przegląd — stan mógł się zmienić w trakcie wysyłania (sync z chmury).
    let changed = false;
    players.forEach(p => {
      const url = uploaded.get(p.avatarUrl);
      if (url) { p.avatarUrl = url; touchPlayerUpdated(p); changed = true; }
    });
    teams.forEach(t => {
      const url = uploaded.get(t.avatarUrl);
      if (url) { t.avatarUrl = url; touchTeamUpdated(t); changed = true; }
    });
    matches.forEach(m => {
      if (m.status === 'active') return;
      let matchChanged = false;
      ['A', 'B'].forEach(side => {
        const meta = m.teamMeta?.[side];
        const url = meta && uploaded.get(meta.avatarUrl);
        if (url) { meta.avatarUrl = url; matchChanged = true; }
      });
      if (matchChanged) { touchMatchUpdated(m); changed = true; }
    });
    if (changed) {
      syncUserSessionAvatarFromPlayer();
      saveState();
      updateHeaderAvatar();
      scheduleLeagueStateUiApply();
      console.info(`[avatar migration] przeniesiono ${uploaded.size} zdjęć do magazynu`);
    }
  } finally {
    avatarMigrationRunning = false;
  }
}

function updateHeaderAvatar() {
  const hideProfileBtn = (needsWelcomeScreen() && !rolePickerOpen && !isWatchFlowActive())
    || (shouldShowPlayerAuthChrome() && !profileOpen);
  if (profileBtn) {
    profileBtn.hidden = hideProfileBtn;
    profileBtn.classList.remove('top-bar__join-btn');
    profileBtn.classList.toggle('top-bar__avatar-btn--disabled', isRefereeUiLocked());
    profileBtn.disabled = isRefereeUiLocked();
    if (!userSession.loggedIn) {
      profileBtn.setAttribute('aria-label', 'Konto i wybór roli');
      profileBtn.classList.add('top-bar__avatar-btn--login');
    } else {
      profileBtn.setAttribute('aria-label', 'Panel użytkownika');
      profileBtn.classList.remove('top-bar__avatar-btn--login');
    }
  }
  if (!userSession.loggedIn) {
    if (hideProfileBtn) return;
    headerAvatar.innerHTML = `<span class="top-bar__avatar top-bar__avatar--login">${HEADER_USER_ICON}</span>`;
    return;
  }
  const player = getCurrentPlayer();
  if (!player) {
    headerAvatar.innerHTML = `<span class="avatar-sm avatar--guest">?</span>`;
    return;
  }
  headerAvatar.innerHTML = renderAvatarHtml(player.displayName, getPlayerAvatarUrl(player.id), 'avatar-sm');
}

// v325: sezony = lata kalendarzowe (zmienna statsSeason zadeklarowana przy statsFormatView).
function currentSeasonYear() {
  return new Date().getFullYear();
}

function matchSeasonYear(m) {
  const y = parseInt(String(m?.date || '').slice(0, 4), 10);
  if (y > 1990 && y < 3000) return y;
  const ts = Number(m?.createdAt || m?.id);
  return ts > 1e11 ? new Date(ts).getFullYear() : currentSeasonYear();
}

function getActiveStatsSeason() {
  if (statsSeason === 'all') return 'all';
  const n = Number(statsSeason);
  return Number.isFinite(n) && n > 0 ? n : currentSeasonYear();
}

function getSeasonYears() {
  const years = new Set([currentSeasonYear()]);
  matches.forEach(m => years.add(matchSeasonYear(m)));
  return [...years].sort((a, b) => b - a);
}

function getStatsSeasonMatches() {
  const season = getActiveStatsSeason();
  return season === 'all' ? matches : matches.filter(m => matchSeasonYear(m) === season);
}

function isAllSeasonsView() {
  return getActiveStatsSeason() === 'all';
}

function statsSeasonLabel() {
  const season = getActiveStatsSeason();
  return season === 'all' ? 'Wszystkie sezony' : `Sezon ${season}`;
}

/** „ w sezonie 2026” / „” — do komunikatów o braku danych. */
function statsSeasonSuffix() {
  const season = getActiveStatsSeason();
  return season === 'all' ? '' : ` w sezonie ${season}`;
}

/** v327: każdy widok startuje od bieżącego sezonu — wybór sezonu kasowany przy zmianie ekranu. */
let seasonViewKey = null;

function syncSeasonToView() {
  const key = [currentTab, matchesRosterTab, statsSubView, openPlayerId, openTeamId].join('|');
  if (seasonViewKey !== null && key !== seasonViewKey) statsSeason = null;
  seasonViewKey = key;
}

/** Przełączenie sezonu bez przebudowy całej strony — podmieniamy tylko dane zależne od sezonu. */
function applyStatsSeasonChange() {
  document.querySelectorAll('.season-select').forEach(el => {
    el.outerHTML = renderSeasonBar({ field: el.classList.contains('season-select--field') });
  });
  const scrollTop = content?.scrollTop ?? 0;
  let done = false;
  if (currentTab === 'matches' && document.querySelector('.matches-page .match-list')) {
    if (matchFiltersOpen) updateMatchFiltersDOM({ refreshList: true });
    else softUpdateMatchList();
    done = true;
  } else if (openTeamId && document.getElementById('team-detail-stats')) {
    document.getElementById('team-detail-stats').outerHTML = renderTeamDetailStatsCard(openTeamId);
    restoreStatsPage();
    refreshRankCard();
    done = true;
  } else {
    done = refreshStatsFormatUi();
  }
  if (!done) {
    render();
  } else {
    document.querySelectorAll('[data-entity-history]').forEach(el => updateEntityHistoryDOM(el.dataset.entityHistory));
  }
  if (content) content.scrollTop = scrollTop;
}

/** v373: sezon jako małe menu (jeden wybór) zamiast rzędu przycisków. */
function renderSeasonBar({ field = false } = {}) {
  const active = String(getActiveStatsSeason());
  const opts = [...getSeasonYears().map(y => ({ id: String(y), label: String(y) })), { id: 'all', label: 'Wszystkie sezony' }];
  const current = opts.find(o => o.id === active) || opts[0];
  return `
    <div class="season-select${field ? ' season-select--field' : ''}">
      <button type="button" class="season-select__btn" data-action="toggle-season-menu" aria-haspopup="listbox" aria-expanded="false">
        ${field ? '' : '<span class="season-select__label">Sezon</span>'}<span class="season-select__value">${current.id === 'all' ? 'Wszystkie' : current.label}</span>${PICKER_CHEVRON}
      </button>
      <div class="season-select__menu" role="listbox" aria-label="Sezon">
        ${opts.map(o => `<button type="button" class="season-select__opt${o.id === active ? ' season-select__opt--on' : ''}" data-action="set-stats-season" data-season="${o.id}" role="option" aria-selected="${o.id === active}">${o.label}</button>`).join('')}
      </div>
    </div>`;
}

/** v373: jeden rząd — przełącznik Łącznie / Singiel / Debel i menu sezonu. */
function renderStatsControls({ format = true } = {}) {
  return `
    <div class="stats-controls${format ? '' : ' stats-controls--season'}" id="stats-controls">
      ${format ? renderStatsFormatToggle(statsFormatView) : ''}
      ${renderSeasonBar()}
    </div>`;
}

function closeSeasonMenus(except = null) {
  document.querySelectorAll('.season-select--open').forEach(el => {
    if (el === except) return;
    el.classList.remove('season-select--open');
    el.querySelector('.season-select__btn')?.setAttribute('aria-expanded', 'false');
  });
}

document.addEventListener('click', e => {
  const btn = e.target.closest?.('[data-action="toggle-season-menu"]');
  const box = btn?.closest('.season-select');
  closeSeasonMenus(box);
  if (!box) return;
  const open = box.classList.toggle('season-select--open');
  btn.setAttribute('aria-expanded', open ? 'true' : 'false');
}, true);

function computeWins() {
  const wins = {};
  players.forEach(p => { wins[p.id] = 0; });
  matches.forEach(m => {
    if (m.status !== 'finished' || m.result !== 'win') return;
    const winSide = m.scoreA > m.scoreB ? 'A' : m.scoreB > m.scoreA ? 'B' : null;
    if (!winSide) return;
    const team = winSide === 'A' ? m.teamA : m.teamB;
    (team || []).forEach(id => { wins[id] = (wins[id] || 0) + 1; });
  });
  return wins;
}

function playerSideInMatch(playerId, m) {
  if (m.teamA?.includes(playerId)) return 'A';
  if (m.teamB?.includes(playerId)) return 'B';
  return null;
}

/** pool: domyślnie wszystkie mecze (logika kont/gości); widoki statystyk podają mecze sezonu. */
function computePlayerStats(playerId, pool = matches) {
  const raw = createParticipantStatsBuckets();
  pool.forEach(m => {
    const side = playerSideInMatch(playerId, m);
    if (!side) return;
    accumulateParticipantStatsForPlayer(raw, m, side, playerId);
  });
  return finalizeParticipantStatsBuckets(raw);
}

function createGlobalStatsBucket() {
  return {
    matches: 0,
    finishedMatches: 0,
    activeMatches: 0,
    draws: 0,
    totalSets: 0,
    totalPoints: 0,
    totalPlaySec: 0,
    totalRestSec: 0,
    deuceSets: 0,
  };
}

function finalizeGlobalStatsBucket(b) {
  const avgPointsPerSet = b.totalSets > 0 ? (b.totalPoints / b.totalSets).toFixed(1) : '0.0';
  const avgSetDurationSec = b.totalSets > 0 ? Math.round(b.totalPlaySec / b.totalSets) : 0;
  const playMin = b.totalPlaySec / 60;
  const tempo = playMin > 0 ? (b.totalPoints / playMin).toFixed(1) : '0.0';
  return { ...b, avgPointsPerSet, avgSetDurationSec, tempo };
}

function accumulateGlobalForMatch(bucket, m) {
  bucket.matches++;
  if (m.status === 'active') bucket.activeMatches++;
  if (m.status === 'finished') bucket.finishedMatches++;
  if (m.result === 'draw') bucket.draws++;
  const sets = (m.sets || []).filter(s => s.status !== 'live');
  bucket.totalSets += sets.length;
  sets.forEach(s => {
    bucket.totalPoints += s.scoreA + s.scoreB;
    if (isSetOnAdvantage(s.scoreA, s.scoreB, getMatchSetPoints(m))) bucket.deuceSets++;
  });
  if (!isManualArchiveMatch(m)) {
    const timing = computeTimingStats(m);
    bucket.totalPlaySec += timing.play;
    bucket.totalRestSec += timing.rest;
  }
}

function pickGlobalStatsBucket(g, formatView = 'combined') {
  if (!g) return finalizeGlobalStatsBucket(createGlobalStatsBucket());
  if (formatView === 'singles') return g.singles;
  if (formatView === 'doubles') return g.doubles;
  return g.combined;
}

function computeGlobalStats(pool = getStatsSeasonMatches()) {
  const singles = createGlobalStatsBucket();
  const doubles = createGlobalStatsBucket();
  const combined = createGlobalStatsBucket();
  const playerIds = new Set();
  pool.forEach(m => {
    (m.teamA || []).forEach(id => playerIds.add(id));
    (m.teamB || []).forEach(id => playerIds.add(id));
    const isD = isDoublesMatch(m);
    accumulateGlobalForMatch(combined, m);
    accumulateGlobalForMatch(isD ? doubles : singles, m);
  });
  return {
    totalMatches: pool.length,
    playersActive: playerIds.size,
    singles: finalizeGlobalStatsBucket(singles),
    doubles: finalizeGlobalStatsBucket(doubles),
    combined: finalizeGlobalStatsBucket(combined),
  };
}

function playersOpposedInMatch(idA, idB, m) {
  const sideA = playerSideInMatch(idA, m);
  const sideB = playerSideInMatch(idB, m);
  return sideA && sideB && sideA !== sideB;
}

function computeH2HStats(idA, idB, pool = getStatsSeasonMatches()) {
  if (!idA || !idB || idA === idB) return null;
  const raw = {
    matches: [],
    singles: { a: createParticipantStatsShell(), b: createParticipantStatsShell() },
    doubles: { a: createParticipantStatsShell(), b: createParticipantStatsShell() },
    combined: { a: createParticipantStatsShell(), b: createParticipantStatsShell() },
  };
  pool.forEach(m => {
    if (!playersOpposedInMatch(idA, idB, m)) return;
    raw.matches.push(m);
    const sideA = playerSideInMatch(idA, m);
    const sideB = sideA === 'A' ? 'B' : 'A';
    const isD = isDoublesMatch(m);
    accumulateMatchForSide(raw.combined.a, m, sideA, { participantId: idA });
    accumulateMatchForSide(raw.combined.b, m, sideB, { participantId: idB });
    const fmt = isD ? raw.doubles : raw.singles;
    accumulateMatchForSide(fmt.a, m, sideA, { participantId: idA });
    accumulateMatchForSide(fmt.b, m, sideB, { participantId: idB });
  });
  ['singles', 'doubles', 'combined'].forEach(key => {
    raw[key].a = finalizeParticipantStats(raw[key].a);
    raw[key].b = finalizeParticipantStats(raw[key].b);
  });
  return raw;
}

function resetH2HView() {
  h2hPlayerA = null;
  h2hPlayerB = null;
  h2hTeamA = null;
  h2hTeamB = null;
  h2hEntityView = 'players';
  h2hPickerOpen = null;
  h2hFormatView = 'combined';
  mountH2HPicker();
}

function clearH2HSelection() {
  if (h2hEntityView === 'teams') {
    h2hTeamA = null;
    h2hTeamB = null;
  } else {
    h2hPlayerA = null;
    h2hPlayerB = null;
  }
  h2hPickerOpen = null;
}

function h2hHasSelection() {
  return h2hEntityView === 'teams'
    ? !!(h2hTeamA || h2hTeamB)
    : !!(h2hPlayerA || h2hPlayerB);
}

function pickH2HStatsBucket(h2h, formatView = 'combined') {
  if (!h2h) return null;
  if (formatView === 'singles') return h2h.singles;
  if (formatView === 'doubles') return h2h.doubles;
  return h2h.combined;
}

function teamsOpposedInMatch(idA, idB, m) {
  const sideA = teamSideInMatch(idA, m);
  const sideB = teamSideInMatch(idB, m);
  return sideA && sideB && sideA !== sideB;
}

function computeTeamH2HStats(idA, idB, pool = getStatsSeasonMatches()) {
  if (!idA || !idB || idA === idB) return null;
  const raw = {
    matches: [],
    a: createParticipantStatsShell(),
    b: createParticipantStatsShell(),
  };
  pool.forEach(m => {
    if (!isDoublesMatch(m)) return;
    if (!teamsOpposedInMatch(idA, idB, m)) return;
    raw.matches.push(m);
    const sideA = teamSideInMatch(idA, m);
    const sideB = sideA === 'A' ? 'B' : 'A';
    accumulateMatchForSide(raw.a, m, sideA, { isTeam: true });
    accumulateMatchForSide(raw.b, m, sideB, { isTeam: true });
  });
  raw.a = finalizeParticipantStats(raw.a);
  raw.b = finalizeParticipantStats(raw.b);
  return raw;
}

function filterMatchesByStatsFormat(matchList, formatView = 'combined') {
  if (!matchList?.length || formatView === 'combined') return matchList || [];
  return matchList.filter(m => (formatView === 'doubles' ? isDoublesMatch(m) : !isDoublesMatch(m)));
}

function getGuestClaimUrl(player) {
  if (!player?.pendingClaim?.token) return '';
  return `${getAppShareUrl()}?claim=${player.id}&t=${encodeURIComponent(player.pendingClaim.token)}&n=${encodeURIComponent(player.displayName || '')}`;
}

function getSignupInviteUrl(token) {
  if (!token) return '';
  const inv = resolveSignupInvite(token);
  const by = (inv?.invitedByPlayerId ? getPlayer(inv.invitedByPlayerId) : getCurrentPlayer())?.displayName || '';
  return `${getAppShareUrl()}?join=${encodeURIComponent(token)}${by ? `&od=${encodeURIComponent(by)}` : ''}`;
}

function resolveSignupInvite(token) {
  return signupInvites.find(i => i.token === token) || null;
}

function createSignupInvite() {
  const token = crypto.randomUUID();
  signupInvites.push({
    token,
    invitedByPlayerId: userSession.playerId || null,
    createdAt: Date.now(),
  });
  signupInvites = mergeSignupInvites(signupInvites, []);
  saveState();
  return token;
}

function ensureGuestClaimToken(player) {
  if (!player?.isGuest) return false;
  const created = !player.pendingClaim?.token;
  if (created) {
    player.pendingClaim = {
      token: crypto.randomUUID(),
      createdAt: Date.now(),
    };
    touchPlayerUpdated(player);
  }
  saveState({ immediatePush: created });
  return true;
}

function playerHasVisibleStats(stats) {
  if (stats?.combined) {
    return playerHasVisibleStats(stats.combined)
      || playerHasVisibleStats(stats.singles)
      || playerHasVisibleStats(stats.doubles);
  }
  return stats.matchesPlayed > 0 || stats.setsPlayed > 0 || stats.totalPlaySec > 0;
}

const SHARE_VIA_LABELS = {
  native: 'udostępniono',
  whatsapp: 'WhatsApp',
  messenger: 'Messenger',
  instagram: 'Instagram',
  sms: 'SMS',
  email: 'e-mail',
  copy: 'skopiowano link',
};

function formatInviteWhen(ts) {
  const diff = Date.now() - ts;
  if (diff < 45000) return 'przed chwilą';
  if (diff < 3600000) return `${Math.max(1, Math.floor(diff / 60000))} min temu`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} godz. temu`;
  return new Date(ts).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
}

function buildGuestInvitePayload(player) {
  const inviter = getCurrentPlayer();
  const inviterName = inviter?.displayName || 'Zawodnik z ligi';
  const stats = computePlayerStats(player.id);
  const combined = stats.combined;
  const statsPart = playerHasVisibleStats(stats)
    ? ` Czeka tu Twój profil „${player.displayName}” — ${combined.matchesPlayed} ${combined.matchesPlayed === 1 ? 'mecz' : 'meczów'} ze statystykami.`
    : ` Czeka tu Twój profil „${player.displayName}”.`;
  return {
    kind: 'guest',
    guestPlayerId: player.id,
    guestName: player.displayName,
    title: `${inviterName} zaprasza — ${APP_NAME}`,
    text: `${inviterName} zaprasza Cię do ${APP_NAME} 🏸${statsPart} Przejmij go przez link:`,
    url: getGuestClaimUrl(player),
    bannerTag: 'Gość → pełne konto',
    bannerHeadline: player.displayName,
    bannerSub: 'Przejmij mecze i statystyki po rejestracji',
  };
}

function buildSignupInvitePayload(token) {
  const inv = resolveSignupInvite(token);
  const inviter = inv?.invitedByPlayerId ? getPlayer(inv.invitedByPlayerId) : null;
  const inviterName = inviter?.displayName || 'Zawodnik z ligi';
  return {
    kind: 'signup',
    signupToken: token,
    inviterName,
    title: `${inviterName} zaprasza do ${APP_NAME}`,
    text: `${inviterName} zaprasza Cię do wspólnej gry w badmintona 🏸 W ${APP_NAME} zapisujemy mecze i statystyki. Dołącz przez link:`,
    url: getSignupInviteUrl(token),
    bannerTag: 'Zaproszenie do ligi',
    bannerHeadline: `${inviterName} zaprasza!`,
    bannerSub: 'Dołącz do wspólnej ligi badmintonowej',
  };
}

function getInviteBannerMeta(payload) {
  if (!payload) {
    return { tag: 'Zaproszenie do ligi', headline: APP_NAME, sub: 'Mecze i statystyki w jednym miejscu' };
  }
  return {
    tag: payload.bannerTag || (payload.kind === 'guest' ? 'Gość → pełne konto' : 'Zaproszenie do ligi'),
    headline: payload.bannerHeadline || payload.guestName || payload.inviterName || APP_NAME,
    sub: payload.bannerSub || '',
  };
}

function renderInviteBannerCard(payload) {
  const meta = getInviteBannerMeta(payload);
  return `
    <div class="invite-banner-card">
      <div class="invite-banner-card__inner">
        <img class="invite-banner-card__logo" src="${LOGO_MARK}" width="44" height="44" alt="">
        <div class="invite-banner-card__text">
          <span class="invite-banner-card__app">${APP_NAME}</span>
          <span class="invite-banner-card__tag">${escAttr(meta.tag)}</span>
          <span class="invite-banner-card__rule" aria-hidden="true"></span>
          ${meta.headline ? `<span class="invite-banner-card__headline">${escAttr(meta.headline)}</span>` : ''}
          ${meta.sub ? `<span class="invite-banner-card__sub">${escAttr(meta.sub)}</span>` : ''}
        </div>
        <img class="invite-banner-card__hero" src="${LOGO_HERO}" width="72" height="72" alt="">
      </div>
    </div>`;
}

function assetUrl(path) {
  return new URL(path, window.location.href).href;
}

function loadShareImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Nie udało się wczytać: ${src}`));
    img.src = src;
  });
}

function canvasRoundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function wrapCanvasLines(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines = [];
  let line = words[0];
  for (let i = 1; i < words.length; i++) {
    const test = `${line} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) line = test;
    else {
      lines.push(line);
      line = words[i];
    }
  }
  lines.push(line);
  return lines;
}

async function generateInviteShareImage(payload) {
  const meta = getInviteBannerMeta(payload);
  const W = 600;
  const H = 320;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#1a3d32');
  grad.addColorStop(0.55, '#0f2820');
  grad.addColorStop(1, '#0a1a14');
  ctx.fillStyle = grad;
  canvasRoundRect(ctx, 0, 0, W, H, 22);
  ctx.fill();
  ctx.strokeStyle = 'rgba(61, 214, 140, 0.28)';
  ctx.lineWidth = 2;
  ctx.stroke();
  const [logo] = await Promise.all([
    loadShareImage(assetUrl(LOGO_MARK)),
  ]);
  ctx.drawImage(logo, 28, 36, 72, 72);
  ctx.fillStyle = '#f0faf5';
  ctx.font = 'bold 28px system-ui, Segoe UI, sans-serif';
  ctx.fillText(APP_NAME, 118, 58);
  ctx.fillStyle = '#8ec5b0';
  ctx.font = '500 17px system-ui, Segoe UI, sans-serif';
  ctx.fillText(meta.tag, 118, 84);
  ctx.fillStyle = '#3dd68c';
  ctx.fillRect(118, 94, 64, 3);
  ctx.fillStyle = '#f0faf5';
  ctx.font = 'bold 22px system-ui, Segoe UI, sans-serif';
  const headLines = wrapCanvasLines(ctx, meta.headline, 300);
  headLines.slice(0, 2).forEach((line, i) => ctx.fillText(line, 118, 124 + i * 28));
  if (meta.sub) {
    ctx.fillStyle = '#a8c4b8';
    ctx.font = '500 15px system-ui, Segoe UI, sans-serif';
    const subLines = wrapCanvasLines(ctx, meta.sub, 300);
    subLines.slice(0, 2).forEach((line, i) => ctx.fillText(line, 118, 178 + i * 22));
  }
  const heroW = 96;
  const heroH = 96;
  ctx.drawImage(logo, W - heroW - 24, 32, heroW, heroH);
  const url = payload?.url || '';
  if (url && payload?.kind !== 'watch') {
    ctx.fillStyle = 'rgba(168, 196, 184, 0.9)';
    ctx.font = '500 12px system-ui, Segoe UI, sans-serif';
    ctx.fillText('Kliknij link:', 28, H - 44);
    ctx.fillStyle = 'rgba(61, 214, 140, 0.95)';
    ctx.font = '500 13px system-ui, Segoe UI, sans-serif';
    const urlLines = wrapCanvasLines(ctx, url, W - 56);
    urlLines.slice(0, 2).forEach((line, i) => ctx.fillText(line, 28, H - 28 + i * 16));
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('Błąd generowania obrazu'))), 'image/png', 0.92);
  });
}

async function getInviteShareFile(payload) {
  if (!payload._imageBlob) payload._imageBlob = await generateInviteShareImage(payload);
  return new File([payload._imageBlob], 'badminton-zaproszenie.png', { type: 'image/png' });
}

function inviteShareBody(payload) {
  return `${payload.text}\n${payload.url}`;
}

function isTextOnlyInvitePayload(payload) {
  return payload?.kind === 'guest' || payload?.kind === 'signup';
}

async function shareTextInvite(payload, { copiedToast = 'Skopiowano link zaproszenia' } = {}) {
  const body = inviteShareBody(payload);
  try {
    if (navigator.share) {
      await navigator.share({ title: payload.title, text: body });
      markInviteShared(payload, 'native');
      return true;
    }
    await navigator.clipboard.writeText(body);
    markInviteShared(payload, 'copy');
    showToast(copiedToast, 'ok');
    return true;
  } catch (err) {
    if (err?.name === 'AbortError') return false;
    try {
      await navigator.clipboard.writeText(body);
      markInviteShared(payload, 'copy');
      showToast(copiedToast, 'ok');
      return true;
    } catch (_) {
      showToast('Nie udało się udostępnić linku', 'warn');
      return false;
    }
  }
}

async function shareSignupInvite(token) {
  return shareTextInvite(buildSignupInvitePayload(token));
}

async function shareGuestInvite(player) {
  ensureGuestClaimToken(player);
  return shareTextInvite(buildGuestInvitePayload(player), { copiedToast: 'Skopiowano link do przejęcia konta' });
}

async function copyInviteImageOnly(payload) {
  try {
    const file = await getInviteShareFile(payload);
    if (navigator.clipboard?.write && window.ClipboardItem) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': file })]);
      return true;
    }
  } catch (_) {}
  return false;
}

async function downloadInviteImageFile(payload) {
  const file = await getInviteShareFile(payload);
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function getInviteLandingContext() {
  const claim = getPendingGuestClaim();
  if (claim) {
    const guest = getPlayer(claim.playerId);
    if (!guest) {
      return {
        kind: 'guest',
        name: claim.name || 'Gość',
        statsLine: null,
        bannerTag: 'Gość → pełne konto',
        bannerHeadline: 'Profil gościa',
        bannerSub: 'Załadujemy dane ligi — załóż konto poniżej',
      };
    }
    if (guest?.isGuest) {
      const stats = computePlayerStats(guest.id);
      const combined = stats.combined;
      return {
        kind: 'guest',
        name: guest.displayName,
        statsLine: playerHasVisibleStats(stats)
          ? `${combined.matchesPlayed} meczów · ${combined.setsWon} wygranych setów w lidze`
          : null,
        bannerTag: 'Gość → pełne konto',
        bannerHeadline: guest.displayName,
        bannerSub: 'Profil gościa stanie się Twoim kontem',
      };
    }
  }
  const join = getPendingJoinInvite();
  if (join?.token) {
    const inv = resolveSignupInvite(join.token);
    const inviter = inv?.invitedByPlayerId ? getPlayer(inv.invitedByPlayerId) : null;
    const inviterName = inviter?.displayName || join.by || '';
    return {
      kind: 'signup',
      inviterName,
      bannerTag: 'Zaproszenie do ligi',
      bannerHeadline: `${inviterName || 'Ktoś'} zaprasza!`,
      bannerSub: 'Dołącz do wspólnej ligi badmintonowej',
    };
  }
  const plan = getPendingPlanInvite();
  if (plan?.token) {
    const session = findPlannedSessionByToken(plan.token);
    const organizer = session?.createdByPlayerId ? getPlayer(session.createdByPlayerId) : null;
    const organizerName = organizer?.displayName || 'Organizator';
    return {
      kind: 'plan',
      organizerName,
      bannerTag: 'Zaproszenie do gry',
      bannerHeadline: session ? formatPlanWhen(session) : 'Gra badmintona',
      bannerSub: session ? `${getPlanVenueName(session.placeId)} — zaloguj się, aby dołączyć` : 'Zaloguj się, aby dołączyć',
    };
  }
  return null;
}

async function shareWatchInvite(m) {
  const payload = buildWatchInvitePayload(m);
  const body = inviteShareBody(payload);
  try {
    if (navigator.share) {
      await dispatchInviteShare('native', payload);
    } else {
      await navigator.clipboard.writeText(body);
    }
  } catch (err) {
    if (err?.name === 'AbortError') return;
    try {
      await navigator.clipboard.writeText(body);
    } catch (_) {
      showToast('Nie udało się udostępnić linku', 'warn');
    }
  }
}

function markInviteShared(payload, via) {
  const now = Date.now();
  if (payload.kind === 'guest') {
    const p = getPlayer(payload.guestPlayerId);
    if (p?.pendingClaim) {
      p.pendingClaim.lastSharedAt = now;
      p.pendingClaim.lastSharedVia = via;
      touchPlayerUpdated(p);
    }
  } else if (payload.kind === 'signup' && payload.signupToken) {
    const inv = resolveSignupInvite(payload.signupToken);
    if (inv) {
      inv.lastSharedAt = now;
      inv.lastSharedVia = via;
    }
  }
  saveState();
}

function shareInviteFeedback(via, extras = {}) {
  if (via === 'copy') {
    return extras.imageCopied
      ? 'Skopiowano link i grafikę — wklej w wiadomości'
      : 'Skopiowano link do zaproszenia';
  }
  if (via === 'email') {
    return extras.downloaded
      ? 'E-mail z linkiem + grafika pobrana — dołącz PNG do wiadomości'
      : 'Otwarto klienta e-mail z linkiem';
  }
  if (via === 'whatsapp') {
    return extras.imageCopied
      ? 'WhatsApp: wiadomość z linkiem + grafika w schowku — wklej obraz i wyślij'
      : 'WhatsApp: wiadomość z linkiem gotowa — wyślij';
  }
  if (via === 'messenger') {
    return extras.imageCopied
      ? 'Messenger: link w schowku + grafika — wklej tekst, dołącz obraz i wyślij'
      : 'Messenger: link skopiowany — wklej w wiadomości i wyślij';
  }
  if (via === 'instagram') return 'Instagram: link i grafika w schowku — wklej w DM';
  if (via === 'sms') return 'SMS z klikalnym linkiem — wyślij wiadomość';
  if (via === 'native') return 'Udostępniono zaproszenie z linkiem';
  return 'Zaproszenie gotowe do wysłania';
}

async function dispatchInviteShare(via, payload) {
  const body = inviteShareBody(payload);

  if (via === 'native') {
    if (!navigator.share) return false;
    try {
      const shareData = (payload.kind === 'watch' || payload.kind === 'referee')
        ? { title: payload.title, text: body }
        : { title: payload.title, text: body, url: payload.url };
      if (payload.kind === 'watch' || payload.kind === 'referee' || isTextOnlyInvitePayload(payload)) {
        await navigator.share(shareData);
        return true;
      }
      const file = await getInviteShareFile(payload);
      if (navigator.canShare?.({ ...shareData, files: [file] })) {
        await navigator.share({ ...shareData, files: [file] });
      } else {
        await navigator.share(shareData);
      }
      return true;
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      return false;
    }
  }

  if (via === 'whatsapp') {
    const imageCopied = payload.kind === 'watch' ? false : await copyInviteImageOnly(payload);
    window.open(`https://wa.me/?text=${encodeURIComponent(body)}`, '_blank', 'noopener');
    return { imageCopied };
  }

  if (via === 'messenger') {
    if (payload.kind === 'watch' || payload.kind === 'referee') {
      const link = encodeURIComponent(payload.url);
      const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
      if (isMobile) {
        window.location.href = `fb-messenger://share?link=${link}`;
      } else {
        window.open(`https://www.facebook.com/dialog/send?link=${link}&display=popup&redirect_uri=${encodeURIComponent(getAppShareUrl())}`, '_blank', 'noopener,noreferrer');
      }
      return true;
    }
    const imageCopied = await copyInviteImageOnly(payload);
    try { await navigator.clipboard.writeText(body); } catch (_) {}
    const link = encodeURIComponent(payload.url);
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    if (isMobile) {
      window.location.href = `fb-messenger://share?link=${link}`;
    } else {
      window.open(`https://www.facebook.com/dialog/send?link=${link}&display=popup&redirect_uri=${encodeURIComponent(getAppShareUrl())}`, '_blank', 'noopener,noreferrer');
    }
    return { imageCopied, textCopied: true };
  }

  if (via === 'instagram') {
    const imageCopied = await copyInviteImageOnly(payload);
    try { await navigator.clipboard.writeText(body); } catch (_) {}
    const ig = window.open('instagram://direct-inbox', '_blank');
    if (!ig) window.open('https://www.instagram.com/direct/inbox/', '_blank', 'noopener');
    return { imageCopied, textCopied: true };
  }

  if (via === 'sms') {
    const sep = /iPhone|iPad|iPod/i.test(navigator.userAgent || '') ? '&' : '?';
    window.location.href = `sms:${sep}body=${encodeURIComponent(body)}`;
    return true;
  }

  if (via === 'email') {
    await downloadInviteImageFile(payload);
    window.location.href = `mailto:?subject=${encodeURIComponent(payload.title)}&body=${encodeURIComponent(body)}`;
    return { downloaded: true };
  }

  if (via === 'copy') {
    if (payload.kind === 'watch' || payload.kind === 'referee' || isTextOnlyInvitePayload(payload)) {
      await navigator.clipboard.writeText(body);
      return { imageCopied: false };
    }
    try {
      const file = await getInviteShareFile(payload);
      if (navigator.clipboard?.write && window.ClipboardItem) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'image/png': file,
            'text/plain': new Blob([body], { type: 'text/plain' }),
          }),
        ]);
        return { imageCopied: true };
      }
    } catch (_) {}
    await navigator.clipboard.writeText(body);
    return { imageCopied: false };
  }

  return false;
}

function setSubtitle(key) {
  pageSubtitle.textContent = SUBTITLES[key] || SUBTITLES.stats;
}

function profileSubtitleKey() {
  return userSession.loggedIn ? 'profile' : 'login';
}

function formatDateLong(iso) {
  return formatDate(iso);
}

function formatDuration(totalSec) {
  if (!totalSec) return '—';
  const h = Math.floor(totalSec / 3600);
  const m = Math.round((totalSec % 3600) / 60);
  if (h > 0) return `${h} h ${m} min`;
  return `${m} min`;
}

function matchClockVisible(m) {
  if (isManualArchiveMatch(m)) return false;
  return isMatchLiveActive(m) || m.status === 'finished' || reopenMatchEdit;
}

function matchClockFrozen(m) {
  if (m.status === 'finished' || reopenMatchEdit) return true;
  return !hasMatchClockStarted(m);
}

function formatSportClock(totalSec) {
  if (!totalSec) return '00:00';
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = Math.floor(totalSec % 60);
  const pad = n => String(n).padStart(2, '0');
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}

function computeWarmupSec(m) {
  if (isManualArchiveMatch(m) || isSeriesFollowUp(m)) return 0;
  if (m.warmupStartedAt && m.firstSetStartedAt) {
    return Math.max(0, Math.floor((m.firstSetStartedAt - m.warmupStartedAt) / 1000));
  }
  if (!hasMatchClockStarted(m)) {
    let w = getPreMatchElapsed(m);
    if (isServeDuelActive(m)) w = Math.max(0, w - getServeDuelElapsed(m));
    return w;
  }
  return 0;
}

/** v322: statystyka walki o serwis usunięta (także w starych meczach — czas wliczony w set 1). */
function computeServeDuelSec() {
  return 0;
}

/** v376: czas do tempa — bez wyboru serwującego na starcie 1. seta (tak samo jak tempo seta). */
function computeTempoPlaySec(m) {
  const serve = (m.sets || []).filter(s => s.status === 'finished' && s.n === 1 && (s.durationSec || 0) > 0)
    .reduce((sum, s) => sum + Math.min(s.serveSec || 0, s.durationSec), 0);
  return Math.max(0, computeRallyPlaySec(m) - serve);
}

function computeRallyPlaySec(m) {
  if (isManualArchiveMatch(m)) return 0;
  let sec = setsPlayDuration(m);
  if (m.liveSet) sec += getLiveSetElapsed(m);
  return sec;
}

function buildMatchTimelineSegments(m) {
  if (isManualArchiveMatch(m)) return { segments: [], total: 0, playSec: 0, restSec: 0, playPct: 0, restPct: 0 };

  const segments = [];
  const warmup = computeWarmupSec(m);
  if (warmup > 0) segments.push({ kind: 'warmup', sec: warmup, label: 'Rozgrzewka' });

  const serve = computeServeDuelSec(m);
  const serveCounted = serve > 0;
  if (serveCounted) segments.push({ kind: 'serve', sec: serve, label: 'Walka o serwis' });

  const finished = (m.sets || []).filter(s => s.status === 'finished').sort((a, b) => a.n - b.n);
  finished.forEach((s, i) => {
    let dur = s.durationSec || 0;
    if (s.n === 1 && serveCounted) dur = Math.max(0, dur - serve);
    if (dur > 0) segments.push({ kind: 'play', sec: dur, label: `Set ${s.n}` });
    const br = m.matchTiming?.breakPeriods?.[i];
    if (br > 0) segments.push({ kind: 'rest', sec: br, label: 'Przerwa' });
  });

  if (m.liveSet) {
    const liveSec = getLiveSetElapsed(m);
    if (liveSec > 0) segments.push({ kind: 'play', sec: liveSec, label: `Set ${m.liveSet.n}` });
  }

  if (isMatchLiveActive(m) && !isMatchEditMode(m) && getTimingPhase(m) === 'inter_break') {
    const br = getInterBreakElapsed(m);
    if (br > 0) segments.push({ kind: 'rest', sec: br, label: 'Przerwa' });
  }

  let total = getMatchClockElapsed(m);
  let segSum = segments.reduce((s, x) => s + x.sec, 0);
  if (total < segSum) total = segSum;
  if (total <= 0) total = Math.max(segSum, 1);

  const gap = total - segSum;
  if (gap > 0) {
    if (segments.length && segments[0].kind === 'warmup') segments[0].sec += gap;
    else if (isSeriesFollowUp(m)) segments.unshift({ kind: 'rest', sec: gap, label: 'Przerwa' });
    else segments.unshift({ kind: 'warmup', sec: gap, label: 'Rozgrzewka' });
  }

  const playSec = segments.filter(x => x.kind === 'play').reduce((s, x) => s + x.sec, 0);
  const restSec = segments.filter(x => x.kind === 'rest').reduce((s, x) => s + x.sec, 0);
  const playPct = total > 0 ? Math.round((playSec / total) * 100) : 0;
  const restPct = total > 0 ? Math.round((restSec / total) * 100) : 0;

  return { segments, total, playSec, restSec, playPct, restPct };
}

const STAT_HELP_TEXTS = {
  'Najdłuższa seria punktów': 'Najwięcej punktów zdobytych z rzędu w jednym secie.',
  'Odrobiona strata': 'Największa strata punktów w secie, który mimo to udało się wygrać.',
  'Punkty przy swoim serwisie': 'Jaki procent wymian wygrano, gdy serwowała ta strona.',
  'Punkty przy serwisie rywala': 'Jaki procent wymian wygrano, gdy serwował rywal.',
  'Punkty przy serwisie rywali': 'Jaki procent wymian wygrano, gdy serwowali rywale.',
  'Lotki setowe': 'Ile razy brakowało jednego punktu do wygrania seta.',
  'Obronione lotki setowe': 'Ile razy rywalowi brakowało jednego punktu do seta, a ten punkt zdobyła ta strona.',
  'Średni czas punktu': 'Ile średnio trwa jedna wymiana razem z chwilą do następnego serwisu.',
  'Skuteczność meczów': 'Jaki procent meczów wygrano. Np. 6 z 10 to 60%.',
  'Skuteczność setów': 'Jaki procent setów wygrano. Np. 9 z 15 to 60%.',
  'Tempo (pkt/min)': 'Ile punktów pada średnio w minucie gry, bez przerw. Więcej = szybsza gra.',
  'Sety na przewagi': 'Sety, w których był remis tuż przed końcem (np. 14:14) i trzeba było wygrać dwoma punktami.',
  'Wygrane na przewagi': 'Sety wygrane po grze na przewagi, np. 17:15.',
  'Sety wygrane z pierwszym serwisem': 'Wygrane sety, w których ta strona serwowała jako pierwsza.',
  'Sety wygrane bez pierwszego serwisu': 'Wygrane sety, w których pierwszy serwował rywal.',
  'Przewaga': 'Różnica punktów w tym secie.',
};

function statHelpSlug(label) {
  return label.toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function getStatHelp(label, scope = 'stats') {
  const text = STAT_HELP_TEXTS[label];
  if (!text) return null;
  return { id: `${scope}-${statHelpSlug(label)}`, text, title: label };
}

function renderStatHelp(helpId, text, title = '') {
  // v343: znak zapytania otwiera okno (jak „Kto jest na hali?”), zamiast dymka pod spodem
  return `
    <span class="stat-help">
      <button type="button" class="stat-help__btn" data-action="toggle-stat-help" data-help-id="${helpId}" data-help-title="${escAttr(title)}" data-help-text="${escAttr(text)}" aria-label="Wyjaśnienie statystyki">?</button>
    </span>`;
}

function getFilteredTimelineSegments(segments) {
  return segments.filter(s => {
    if (s.kind === 'warmup' && !timelineBarFilters.warmup) return false;
    if (s.kind === 'serve' && !timelineBarFilters.serve) return false;
    return true;
  });
}

function isTimelineHoverMode() {
  return window.matchMedia('(hover: hover)').matches;
}

function isTimelineBarVisible(seg) {
  const wrap = seg.closest('.match-timeline-wrap');
  const scrollBody = seg.closest('.match-info-glass__body');
  if (!wrap || !scrollBody) return true;
  const barRect = wrap.getBoundingClientRect();
  const bodyRect = scrollBody.getBoundingClientRect();
  return barRect.bottom > bodyRect.top && barRect.top < bodyRect.bottom;
}

function positionTimelineSegmentTip(seg, tip) {
  if (!document.contains(seg) || !isTimelineBarVisible(seg)) {
    hideTimelineSegmentTip();
    return;
  }

  const glass = seg.closest('.match-info-glass');
  if (glass && tip.parentElement !== glass) glass.appendChild(tip);

  const segRect = seg.getBoundingClientRect();
  const pad = 12;
  const gap = 8;
  const arrowSize = 7;
  const glassRect = glass?.getBoundingClientRect() || {
    left: pad,
    right: window.innerWidth - pad,
    top: pad,
    bottom: window.innerHeight - pad,
  };

  const tipRect = tip.getBoundingClientRect();
  const halfW = tipRect.width / 2;
  const segCenterX = segRect.left + segRect.width / 2;

  let tipCenterX = segCenterX;
  const minX = Math.max(pad + halfW, glassRect.left + pad + halfW);
  const maxX = Math.min(window.innerWidth - pad - halfW, glassRect.right - pad - halfW);
  tipCenterX = Math.max(minX, Math.min(maxX, tipCenterX));

  let tipTop = segRect.top - tipRect.height - gap - arrowSize;
  if (tipTop < glassRect.top + pad) tipTop = glassRect.top + pad;

  tip.style.position = 'absolute';
  tip.style.left = `${tipCenterX - glassRect.left}px`;
  tip.style.top = `${tipTop - glassRect.top}px`;
  tip.style.transform = 'translateX(-50%)';
  tip.style.setProperty('--timeline-tip-arrow-x', `${segCenterX - tipCenterX}px`);
}

function hideTimelineSegmentTip() {
  const tip = document.getElementById('match-timeline-tip');
  timelineTipActiveSeg = null;
  if (!tip) return;
  const wrap = document.querySelector('.match-timeline-wrap');
  if (wrap && tip.parentElement !== wrap) wrap.appendChild(tip);
  tip.hidden = true;
  timelineTipPinned = false;
  delete tip.dataset.activeKey;
}

function syncTimelineSegmentTip() {
  const tip = document.getElementById('match-timeline-tip');
  if (!tip || tip.hidden || !timelineTipActiveSeg) return;
  positionTimelineSegmentTip(timelineTipActiveSeg, tip);
}

function handleTimelineTipScroll() {
  if (timelineTipScrollRaf) return;
  timelineTipScrollRaf = requestAnimationFrame(() => {
    timelineTipScrollRaf = null;
    syncTimelineSegmentTip();
  });
}

function showTimelineSegmentTip(seg) {
  const tip = document.getElementById('match-timeline-tip');
  if (!tip) return;
  timelineTipActiveSeg = seg;
  const kind = seg.dataset.timelineKind;
  const label = seg.dataset.timelineLabel;
  const sec = parseInt(seg.dataset.timelineSec, 10) || 0;
  const labelEl = tip.querySelector('.match-timeline__tip-label');
  const timeEl = tip.querySelector('.match-timeline__tip-time');
  labelEl.textContent = label;
  labelEl.className = `match-timeline__tip-label match-timeline__tip-label--${kind}`;
  timeEl.textContent = formatSportClock(sec);
  timeEl.className = `match-timeline__tip-time match-timeline__tip-time--${kind}`;
  tip.hidden = false;
  tip.style.visibility = 'hidden';
  positionTimelineSegmentTip(seg, tip);
  requestAnimationFrame(() => {
    positionTimelineSegmentTip(seg, tip);
    tip.style.visibility = '';
  });
}

function paintMatchTimelineBar(segments) {
  const filtered = getFilteredTimelineSegments(segments);
  const visibleTotal = filtered.reduce((s, x) => s + x.sec, 0);
  if (!visibleTotal) {
    return '<span class="match-timeline__seg match-timeline__seg--play match-timeline__seg--empty" style="width:100%;opacity:0.2"></span>';
  }
  return filtered.map(s => {
    const pct = (s.sec / visibleTotal) * 100;
    if (pct <= 0) return '';
    const clock = formatSportClock(s.sec);
    return `<button type="button" class="match-timeline__seg match-timeline__seg--${s.kind}" style="width:${pct.toFixed(2)}%"
      data-action="timeline-seg-info"
      data-timeline-kind="${s.kind}"
      data-timeline-label="${escAttr(s.label)}"
      data-timeline-sec="${s.sec}"
      aria-label="${escAttr(s.label)} ${escAttr(clock)}"></button>`;
  }).join('');
}

function refreshMatchTimelineBar() {
  const m = matches.find(x => x.id === openMatchId);
  if (!m) return;
  const tl = buildMatchTimelineSegments(m);
  const bar = document.querySelector('.match-timeline');
  hideTimelineSegmentTip();
  if (bar && tl.segments.length) bar.innerHTML = paintMatchTimelineBar(tl.segments);
}

function renderMatchTimeline(m) {
  const tl = buildMatchTimelineSegments(m);
  if (!tl.segments.length) return '';
  const bar = paintMatchTimelineBar(tl.segments);
  const warmupChecked = timelineBarFilters.warmup ? ' checked' : '';
  return `
    <div class="match-timeline-block">
      <p class="section-label">Oś czasu meczu</p>
      <div class="match-timeline-wrap">
        <div class="match-timeline" role="img" aria-label="Oś czasu meczu">${bar}</div>
        <div class="match-timeline__tip" id="match-timeline-tip" hidden>
          <span class="match-timeline__tip-label"></span>
          <span class="match-timeline__tip-time"></span>
        </div>
      </div>
      <p class="match-timeline__summary">Gra ${tl.playPct}% · Przerwy ${tl.restPct}%</p>
      <button type="button" class="match-timeline__legend-toggle" data-action="toggle-timeline-legend">Legenda kolorów</button>
      <div class="match-timeline__legend" id="match-timeline-legend" hidden>
        ${isSeriesFollowUp(m) ? '' : `<label class="match-timeline__legend-item match-timeline__legend-item--check">
          <input type="checkbox" class="match-timeline__filter-cb" data-action="timeline-filter" data-timeline-kind="warmup"${warmupChecked}>
          <i class="match-timeline__swatch match-timeline__swatch--warmup"></i>Rozgrzewka
        </label>`}
        <span class="match-timeline__legend-item"><i class="match-timeline__swatch match-timeline__swatch--play"></i>Gra</span>
        <span class="match-timeline__legend-item"><i class="match-timeline__swatch match-timeline__swatch--rest"></i>Przerwy między setami</span>
      </div>
    </div>`;
}

/** Set rozstrzygnięty na przewagi (od 14:14 w systemie do 15, od 20:20 w systemie do 21). */
function isSetOnAdvantage(scoreA, scoreB, target = DEFAULT_SET_POINTS) {
  const min = Math.min(scoreA, scoreB);
  return min >= target - 1;
}

function computeFirstServeOutcomes(m) {
  const sets = (m.sets || []).filter(s => s.status !== 'live' && s.scoreA !== s.scoreB);
  const out = {
    a: { winsWithShuttle: 0, winsNoShuttle: 0 },
    b: { winsWithShuttle: 0, winsNoShuttle: 0 },
  };
  sets.forEach(s => {
    const server = getSetFirstServer(m, s);
    if (!server) return;
    const winner = s.scoreA > s.scoreB ? 'A' : 'B';
    const won = server === winner;
    if (server === 'A') {
      if (won) out.a.winsWithShuttle++;
      else out.b.winsNoShuttle++;
    } else {
      if (won) out.b.winsWithShuttle++;
      else out.a.winsNoShuttle++;
    }
  });
  return out;
}

function computeSideStats(m) {
  const sets = (m.sets || []).filter(s => s.status !== 'live');
  const n = sets.length || 1;
  const stats = {
    a: { points: 0, marginSets: 0, maxMargin: 0, marginSum: 0, marginCount: 0 },
    b: { points: 0, marginSets: 0, maxMargin: 0, marginSum: 0, marginCount: 0 },
  };
  sets.forEach(s => {
    stats.a.points += s.scoreA;
    stats.b.points += s.scoreB;
    const diff = Math.abs(s.scoreA - s.scoreB);
    if (s.scoreA > s.scoreB) {
      if (isSetOnAdvantage(s.scoreA, s.scoreB, getMatchSetPoints(m))) stats.a.marginSets++;
      stats.a.maxMargin = Math.max(stats.a.maxMargin, diff);
      stats.a.marginSum += diff;
      stats.a.marginCount++;
    } else if (s.scoreB > s.scoreA) {
      if (isSetOnAdvantage(s.scoreA, s.scoreB, getMatchSetPoints(m))) stats.b.marginSets++;
      stats.b.maxMargin = Math.max(stats.b.maxMargin, diff);
      stats.b.marginSum += diff;
      stats.b.marginCount++;
    }
  });
  stats.a.avgPts = n ? (stats.a.points / n).toFixed(1) : '0';
  stats.b.avgPts = n ? (stats.b.points / n).toFixed(1) : '0';
  stats.a.avgMargin = stats.a.marginCount ? (stats.a.marginSum / stats.a.marginCount).toFixed(1) : null;
  stats.b.avgMargin = stats.b.marginCount ? (stats.b.marginSum / stats.b.marginCount).toFixed(1) : null;
  const playSec = computeTempoPlaySec(m);
  const playMin = playSec / 60;
  stats.a.tempo = playMin > 0 ? (stats.a.points / playMin).toFixed(1) : '0.0';
  stats.b.tempo = playMin > 0 ? (stats.b.points / playMin).toFixed(1) : '0.0';
  const serve = computeFirstServeOutcomes(m);
  stats.a.serveWins = serve.a.winsWithShuttle;
  stats.a.serveWinsNoShuttle = serve.a.winsNoShuttle;
  stats.b.serveWins = serve.b.winsWithShuttle;
  stats.b.serveWinsNoShuttle = serve.b.winsNoShuttle;
  return stats;
}

function computeMatchStats(m) {
  const sets = (m.sets || []).filter(s => s.status !== 'live');
  const n = sets.length;
  const timing = computeTimingStats(m);
  const skipTiming = isManualArchiveMatch(m);
  const totalDur = skipTiming ? 0 : timing.total;
  const playDur = skipTiming ? 0 : timing.play;
  const restDur = skipTiming ? 0 : timing.rest;
  const avgDur = n ? Math.round(playDur / n) : 0;
  const avgBreakDur = getAvgBreakDuration(m);
  const finishedSets = sets;
  const avgPtsPerSet = finishedSets.length
    ? ((finishedSets.reduce((s, x) => s + x.scoreA + x.scoreB, 0)) / finishedSets.length).toFixed(1)
    : '0';
  const deuceSets = finishedSets.filter(s => isSetOnAdvantage(s.scoreA, s.scoreB, getMatchSetPoints(m))).length;
  const longestSet = skipTiming ? null : finishedSets.reduce((best, s) => ((s.durationSec || 0) > (best?.durationSec || 0) ? s : best), null);
  const shortestSet = skipTiming ? null : finishedSets.filter(s => (s.durationSec || 0) > 0).reduce((best, s) => {
    if (!best || (s.durationSec || 0) < (best.durationSec || 0)) return s;
    return best;
  }, null);
  const highestMarginSet = !finishedSets.length ? null : finishedSets.reduce((best, s) => {
    const margin = Math.abs(s.scoreA - s.scoreB);
    if (!best || margin > Math.abs(best.scoreA - best.scoreB)) return s;
    return best;
  }, null);
  const totalPoints = finishedSets.reduce((sum, s) => sum + s.scoreA + s.scoreB, 0);
  const rallySec = computeTempoPlaySec(m) || playDur;
  const tempo = rallySec > 0 ? (totalPoints / (rallySec / 60)).toFixed(1) : '0.0';
  return {
    totalDur, playDur, restDur, avgDur, avgBreakDur, avgPtsPerSet, deuceSets, longestSet, shortestSet, highestMarginSet, tempo,
    setCount: finishedSets.length,
  };
}

function getSetPlayDurationSec(m, set) {
  if (isManualArchiveMatch(m)) return null;
  const dur = getSetDisplayDuration(m, set);
  if (dur == null || dur <= 0) return null;
  if (set.n === 1 && (set.serveSec || 0) > 0) return Math.max(0, dur - set.serveSec);
  return dur;
}

function computeFinishedSetExtremes(m) {
  const finished = (m.sets || []).filter(s => s.status !== 'live' && s.scoreA !== s.scoreB);
  if (!finished.length) return null;
  const withDur = finished.filter(s => (getSetDisplayDuration(m, s) || 0) > 0);
  const durs = withDur.map(s => getSetDisplayDuration(m, s) || 0);
  const maxDur = durs.length ? Math.max(...durs) : 0;
  const minDur = durs.length ? Math.min(...durs) : 0;
  const maxMargin = Math.max(...finished.map(s => Math.abs(s.scoreA - s.scoreB)));
  return { maxDur, minDur, maxMargin };
}

function getSetHighlightLabels(m, set) {
  if (isManualArchiveMatch(m)) return [];
  const ex = computeFinishedSetExtremes(m);
  if (!ex) return [];
  const labels = [];
  const dur = getSetDisplayDuration(m, set) || 0;
  const margin = Math.abs(set.scoreA - set.scoreB);
  if (ex.maxDur > 0 && dur === ex.maxDur) labels.push('Najdłuższy set w meczu');
  if (ex.minDur > 0 && dur === ex.minDur && ex.maxDur !== ex.minDur) labels.push('Najkrótszy set w meczu');
  if (ex.maxMargin > 0 && margin === ex.maxMargin) labels.push('Najwyższa przewaga w meczu');
  return labels;
}

function formatSetMarginLabel(set) {
  const margin = Math.abs(set.scoreA - set.scoreB);
  return `Set ${set.n} · ${set.scoreA}:${set.scoreB} · przewaga ${margin}`;
}

function isUserMatchWin(m) {
  if (m.status !== 'finished' || m.result !== 'win') return false;
  const team = getWinningTeamIds(m);
  return team && userSession.playerId && team.includes(userSession.playerId);
}

function winnerLabelText(m) {
  return (m.teamA?.length > 1 || m.teamB?.length > 1) ? 'Zwycięzcy' : 'Zwycięzca';
}

function renderTeamAvatarsForMatch(m, side, sizeClass = 'avatar-sm', { editable = false, linkPlayers = false } = {}) {
  const inner = renderSideAvatars(m, side, sizeClass, { linkPlayers });
  if (!editable) return inner;
  return `
    <div class="team-avatar-edit-wrap">
      ${inner}
      <button class="team-avatar-edit" data-action="edit-match-team" data-side="${side}" type="button" aria-label="Edytuj drużynę">${EDIT_ICON}</button>
    </div>`;
}

function ensureMatchTeamMeta(m, side) {
  if (!m.teamMeta) m.teamMeta = {};
  if (!m.teamMeta[side]) m.teamMeta[side] = { name: '', avatarUrl: null };
  return m.teamMeta[side];
}

function saveMatchTeamEdit(m, side) {
  if (!canEditMatchTeamSide(m, side)) return;
  const input = document.getElementById('match-team-name');
  const raw = input?.value?.trim() ?? '';
  const ids = side === 'A' ? m.teamA : m.teamB;
  const autoLabel = ids.map(id => getPlayerName(id, m)).join(' & ');
  const meta = ensureMatchTeamMeta(m, side);
  let name = '';
  if (raw) {
    const err = teamNameError(raw, meta.teamId, 'Podaj nazwę drużyny');
    if (err) {
      appAlert(err);
      return;
    }
    const clamped = clampPlayerOrTeamName(raw);
    name = clamped.toLowerCase() === autoLabel.toLowerCase() ? '' : clamped;
  }
  meta.name = name;
  const saveRoster = true;
  if (meta.teamId) {
    const t = getTeam(meta.teamId);
    if (t) {
      const nextName = name || clampPlayerOrTeamName(autoLabel);
      const nameErr = teamNameError(nextName, meta.teamId);
      if (nameErr) {
        appAlert(nameErr);
        return;
      }
      t.name = nextName;
      if (meta.avatarUrl) t.avatarUrl = meta.avatarUrl;
      touchTeamUpdated(t);
    }
  } else if (saveRoster && ids.length >= 2) {
    const rosterName = name || clampPlayerOrTeamName(autoLabel);
    const nameErr = teamNameError(rosterName);
    if (nameErr) {
      appAlert(nameErr);
      return;
    }
    const teamId = registerTeam(rosterName, meta.avatarUrl, ids);
    if (!teamId && !findTeamByPlayerIds(ids)) {
      appAlert('Drużyna o tej nazwie już istnieje');
      return;
    }
    if (teamId) {
      meta.teamId = teamId;
      const t = getTeam(teamId);
      if (t) {
        if (name) t.name = name;
        if (meta.avatarUrl) t.avatarUrl = meta.avatarUrl;
        touchTeamUpdated(t);
      }
      showToast('Drużyna zapisana w lidze', 'success');
    }
  }
  matchTeamSaveToRoster = false;
  touchMatchUpdated(m);
  saveState();
  matchTeamEditSide = null;
  render();
}

function renderMatchTeamEditSaveTeamRow(m, side, meta) {
  const ids = side === 'A' ? m.teamA : m.teamB;
  if (ids.length < 2) return '';
  if (meta.teamId) return '';
  return '<p class="team-card__new-label">Po zapisaniu drużyna trafi na listę drużyn.</p>';
}

function renderMatchTeamEditAvatarRow(m, side) {
  const meta = ensureMatchTeamMeta(m, side);
  const ids = side === 'A' ? m.teamA : m.teamB;
  const label = meta.name || formatTeam(ids, meta, m);
  const avatarInner = meta.avatarUrl
    ? renderTeamDedicatedAvatar(label, meta.avatarUrl, 'avatar-md')
    : renderSideAvatars(m, side, 'avatar-md');
  return `
    <div class="team-edit-sheet__avatar-row">
      <div class="profile-avatar-stack">
        <button class="profile-panel__avatar-wrap" data-action="match-team-avatar" data-side="${side}" type="button">
          ${avatarInner}
          <span class="profile-panel__camera">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z"/><circle cx="12" cy="13" r="4"/></svg>
          </span>
        </button>
        ${meta.avatarUrl ? `
          <button class="profile-avatar-remove" data-action="remove-match-team-avatar" data-side="${side}" type="button" aria-label="Usuń zdjęcie">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
          </button>
        ` : ''}
      </div>
    </div>`;
}

function updateMatchTeamEditAvatarDOM(m, side) {
  if (matchTeamEditSide !== side) return;
  const row = document.querySelector('.team-edit-sheet__avatar-row');
  if (!row) return;
  row.outerHTML = renderMatchTeamEditAvatarRow(m, side);
  refreshMatchFaceAvatars(m);
}

function renderMatchTeamEditPanel(m, side) {
  const meta = ensureMatchTeamMeta(m, side);
  const ids = side === 'A' ? m.teamA : m.teamB;
  return `
    <div class="team-edit-sheet">
      <button class="team-edit-sheet__backdrop" data-action="close-team-edit" type="button" aria-label="Zamknij"></button>
      <div class="team-edit-sheet__panel${isAdminOnlyMatchTeamEdit(m, side) ? ' admin-edit-box' : ''}">
        ${isAdminOnlyMatchTeamEdit(m, side) ? ADMIN_EDIT_TAG : ''}
        <div class="team-edit-sheet__head">
          <h3 class="team-edit-sheet__title">Drużyna ${side}</h3>
          <button class="icon-btn" data-action="close-team-edit" type="button" aria-label="Zamknij">${CLOSE_ICON}</button>
        </div>
        ${renderMatchTeamEditAvatarRow(m, side)}
        <label class="profile-card__label" for="match-team-name">Nazwa drużyny</label>
        ${renderTeamNameField({
          inputId: 'match-team-name',
          value: meta.name || formatTeam(ids, meta, m),
          autoLabel: ids.map(id => getPlayerName(id, m)).join(' & '),
          diceAction: 'random-match-team-name',
          diceAttrs: `data-side="${side}"`,
          clearAction: 'clear-match-team-name',
          clearAttrs: `data-side="${side}"`,
        })}
        ${renderMatchTeamEditSaveTeamRow(m, side, meta)}
        <button class="btn btn--primary btn--full team-edit-sheet__save" data-action="save-match-team" data-side="${side}" type="button">Zapisz</button>
      </div>
    </div>`;
}

function renderSetPlaySide(m, side, { inputId, plusAction, value, readonly = false } = {}) {
  const meta = getTeamMeta(m, side);
  const ids = side === 'A' ? m.teamA : m.teamB;
  const name = formatTeam(ids, meta, m);
  const score = value !== undefined ? value : (side === 'A' ? m.liveSet?.scoreA : m.liveSet?.scoreB);
  const isServer = m.liveSet?.firstServer === side;
  const scoreReadonly = readonly;
  const plusBtn = plusAction && !scoreReadonly
    ? `<button class="set-play__pt-btn set-play__pt-btn--sm" data-action="${plusAction}" type="button" aria-label="Dodaj punkt — ${name}">+</button>`
    : '';
  const readOnlyAttr = scoreReadonly ? ' readonly tabindex="-1"' : '';
  const shuttle = isServer
    ? `<span class="set-play__serve-mark">${renderShuttleIcon(22, 'shuttle-icon set-play__shuttle')}</span>`
    : '';
  return `
    <div class="set-play__side set-play__side--${side.toLowerCase()}${isServer ? ' set-play__side--server' : ''}">
      <div class="set-play__side-head">
        <div class="set-play__avatar-row">
          <div class="set-play__avatar-wrap">
            ${renderSideAvatars(m, side)}
            ${shuttle}
          </div>
        </div>
        <span class="set-play__side-name">${name}</span>
      </div>
      <div class="set-play__score-row">
        <label class="set-play__field${scoreReadonly ? ' set-play__field--readonly' : ''}">
          <input class="set-play__input${scoreReadonly ? ' set-play__input--readonly' : ''}" id="${inputId}" type="number" min="0" max="${getSetPointsCap(getMatchSetPoints(m))}" value="${score ?? ''}" placeholder="0" inputmode="numeric" aria-label="Punkty — ${name}"${readOnlyAttr}>
          ${scoreReadonly ? '' : SET_SCORE_PEN}
        </label>
        ${plusBtn}
      </div>
    </div>`;
}

/** v392: ołówek przy wyniku — widać, że liczbę można też wpisać (nie tylko dodawać plusem). */
const SET_SCORE_PEN = '<span class="set-play__field-pen" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg></span>';

// v344: złoty medal zamiast pucharu (puchar sugerował wygranie całej ligi)
const MEDAL_ICON = `<svg class="winner-trophy" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 1.5h4.8l3.4 6.6-3.9 2z" fill="#4a90e2"/><path d="M19 1.5h-4.8l-3.4 6.6 3.9 2z" fill="#e2574c"/><circle cx="12" cy="15.5" r="7" fill="#f5c842"/><circle cx="12" cy="15.5" r="5.1" fill="none" stroke="#b8860b" stroke-width="1"/><path d="M12.9 18.6h-1.6v-4.5l-1.3.5v-1.3l2.6-1h.3z" fill="#7a5600"/></svg>`;

/** v391: gwizdek jako ikona liniowa — jak pozostałe ikony aplikacji (wcześniej obrazek PNG). */
const WHISTLE_ICON = '<svg class="whistle-svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="14" r="6"/><path d="M9 8h12v4h-6.3"/><circle cx="9" cy="14" r="1.6"/><path d="M5.2 9.4L3 7.2"/></svg>';

const CLOSE_ICON = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>`;

const BACK_ICON = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>`;

const EDIT_ICON = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`;

const FINISH_FLAG_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 21V3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M5 4h14v10H5z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path fill="currentColor" d="M5 4h3.5v2.5H5zM12 4h3.5v2.5H12zM8.5 6.5H12V9H8.5zM15.5 6.5H19V9h-3.5zM5 9h3.5v2.5H5zM12 9h3.5v2.5H12zM8.5 11.5H12V14H8.5zM15.5 11.5H19V14h-3.5z"/></svg>`;
const TRASH_ICON = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>`;
const ARCHIVE_ICON = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="4" width="19" height="5" rx="1"/><path d="M4.5 9v10a1 1 0 001 1h13a1 1 0 001-1V9M10 13h4"/></svg>`;
const CANCEL_SET_ICON = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 10h7a4 4 0 014 4v0a4 4 0 01-4 4H5"/><path d="M7 6L3 10l4 4"/></svg>`;
function renderShuttleIcon(size = 16, className = 'shuttle-icon') {
  return `<img class="${className}" src="icons/shuttlecock.png" width="${size}" height="${size}" alt="" aria-hidden="true" decoding="async">`;
}

function isSetLive(m, setN) {
  if (m.liveSet?.n === setN) return true;
  return (m.sets || []).some(s => s.n === setN && s.status === 'live');
}

function isMatchActive(m) {
  return m.status === 'active';
}

function getWinningTeamIds(m) {
  if (m.scoreA > m.scoreB) return m.teamA;
  if (m.scoreB > m.scoreA) return m.teamB;
  return null;
}

function getWinnerLabel(m) {
  if (m.result === 'draw') return 'Remis';
  const team = getWinningTeamIds(m);
  if (!team) return '—';
  const side = m.scoreA > m.scoreB ? 'A' : 'B';
  return formatTeam(team, getTeamMeta(m, side), m);
}

function totalPoints(m) {
  const sets = m.sets || [];
  return {
    a: sets.reduce((s, x) => s + x.scoreA, 0),
    b: sets.reduce((s, x) => s + x.scoreB, 0),
  };
}

function renderScore(scoreA, scoreB, live = false, sizeClass = '') {
  const draw = scoreA === scoreB;
  let clsA, clsB;
  if (live) {
    clsA = clsB = 'match-card__score-part--live';
  } else if (draw) {
    clsA = clsB = 'match-card__score-part--draw';
  } else {
    clsA = scoreA > scoreB ? 'match-card__score-part--win' : 'match-card__score-part--lose';
    clsB = scoreB > scoreA ? 'match-card__score-part--win' : 'match-card__score-part--lose';
  }
  const sz = sizeClass ? ` ${sizeClass}` : '';
  return `<span class="match-card__score-part ${clsA}${sz}">${scoreA}</span><span class="match-card__score-sep">:</span><span class="match-card__score-part ${clsB}${sz}">${scoreB}</span>`;
}

function renderMatchFace(m, { large = false, card = false, showClock = true, editableTeams = false, hideAvatars = false, linkPlayers = false } = {}) {
  const live = isMatchLiveActive(m) && !isMatchEditMode(m);
  const phase = live ? getMatchPhase(m) : null;
  const avSize = 'avatar-sm';
  const avOptsA = { editable: editableTeams && canEditMatchTeamSide(m, 'A'), linkPlayers };
  const avOptsB = { editable: editableTeams && canEditMatchTeamSide(m, 'B'), linkPlayers };
  const boardCls = `${large ? 'match-board match-board--lg' : card ? 'match-board match-board--card' : 'match-board'}${hideAvatars ? ' match-board--names-only' : ''}${m.teamA.length < 2 ? ' match-board--singles' : ''}`;
  const metaA = getTeamMeta(m, 'A');
  const metaB = getTeamMeta(m, 'B');
  const nameA = formatTeam(m.teamA, metaA, m);
  const nameB = formatTeam(m.teamB, metaB, m);
  const hasTeamName = !!(metaA?.name?.trim() || metaB?.name?.trim());
  const namesBase = large
    ? `match-board__names match-board__names--lg${hasTeamName ? ' match-board__names--team' : ''}`
    : card ? `match-board__names match-board__names--card${hasTeamName ? ' match-board__names--team' : ''}` : 'match-board__names';
  const namesClsA = `${namesBase} ${matchNameLengthClass(nameA)}`.trim();
  const namesClsB = `${namesBase} ${matchNameLengthClass(nameB)}`.trim();
  const scoreCls = large ? 'match-board__score match-board__score--xl'
    : card ? 'match-board__score match-board__score--card' : 'match-board__score';
  const showClockRow = showClock && large && matchClockVisible(m);
  const frozen = matchClockFrozen(m);
  const clockCls = `match-board__clock match-board__clock--display${frozen ? ' match-board__clock--frozen' : ''}`;
  const showWarmupSub = shouldShowPreMatchSubClock(m);
  const showBreakSub = shouldShowBreakSubClock(m);
  const nameHtmlA = linkPlayers && m.teamA.length === 1
    ? renderMatchPlayerLink(m.teamA[0], nameA, 'match-player-link--name')
    : nameA;
  const nameHtmlB = linkPlayers && m.teamB.length === 1
    ? renderMatchPlayerLink(m.teamB[0], nameB, 'match-player-link--name')
    : nameB;

  return `
    <div class="${boardCls}">
      <div class="match-board__row">
        <div class="match-board__side match-board__side--a">
          <div class="match-board__side-inner">
            ${hideAvatars ? '' : renderTeamAvatarsForMatch(m, 'A', avSize, avOptsA)}
            <div class="${namesClsA}">${nameHtmlA}</div>
          </div>
        </div>
        <div class="${scoreCls}">${renderScore(m.scoreA, m.scoreB, phase === 'live')}</div>
        <div class="match-board__side match-board__side--b">
          <div class="match-board__side-inner">
            <div class="${namesClsB}">${nameHtmlB}</div>
            ${hideAvatars ? '' : renderTeamAvatarsForMatch(m, 'B', avSize, avOptsB)}
          </div>
        </div>
      </div>
      ${showClockRow ? `
        <div class="${clockCls}">
          <span class="match-board__clock-time" id="match-clock-display">${formatSportClock(getMatchClockElapsed(m))}</span>
          ${showWarmupSub ? `<span class="match-board__clock-sub match-board__clock-sub--warmup" id="match-warmup-clock">${formatSportClock(getPreMatchElapsed(m))}</span>` : ''}
          ${showBreakSub ? `<span class="match-board__clock-sub match-board__clock-sub--break" id="match-break-clock">${formatSportClock(getInterBreakElapsed(m))}</span>` : ''}
        </div>` : ''}
    </div>
  `;
}

/**
 * v340: karta wyniku w widoku meczu.
 * Pion: status (z małym zegarem w kolorze statusu) → duży zegar gry → dwa wiersze drużyn z wynikiem.
 * Poziom: te same wiersze obok siebie (CSS), duży zegar i punkty.
 */
function renderMatchHero(m, { editableTeams = false, linkPlayers = false } = {}) {
  const live = isMatchLiveActive(m) && !isMatchEditMode(m);
  const finished = m.status === 'finished' && !isMatchEditMode(m);
  const heroPhase = getMatchHeroPhase(m);
  const ls = live && hasActiveLiveSet(m) && m.liveSet ? m.liveSet : null;
  const showClock = matchClockVisible(m);
  const frozen = matchClockFrozen(m);
  const winSide = finished && m.scoreA !== m.scoreB ? (m.scoreA > m.scoreB ? 'A' : 'B') : null;
  const statusHtml = finished
    ? renderFinishedBadge(true)
    : (live ? renderMatchStatusBadge(m, true) : '');
  const subClocks = `${shouldShowPreMatchSubClock(m) ? `<span class="match-board__clock-sub match-board__clock-sub--warmup" id="match-warmup-clock">${formatSportClock(getPreMatchElapsed(m))}</span>` : ''}${shouldShowBreakSubClock(m) ? `<span class="match-board__clock-sub match-board__clock-sub--break" id="match-break-clock">${formatSportClock(getInterBreakElapsed(m))}</span>` : ''}`;
  const row = side => {
    const ids = side === 'A' ? m.teamA : m.teamB;
    const meta = getTeamMeta(m, side);
    const name = formatTeam(ids, meta, m);
    const nameHtml = linkPlayers && ids.length === 1
      ? renderMatchPlayerLink(ids[0], name, 'match-player-link--name')
      : escAttr(name);
    const canEditSide = editableTeams && ids.length > 1 && canEditMatchTeamSide(m, side);
    const sets = side === 'A' ? m.scoreA : m.scoreB;
    const pts = ls ? (side === 'A' ? ls.scoreA : ls.scoreB) : '';
    const cls = winSide === side ? ' match-hero__row--win' : (winSide ? ' match-hero__row--lose' : '');
    return `
      <div class="match-board__side match-board__side--${side.toLowerCase()} match-hero__row${cls}">
        <div class="match-hero__who">
          ${renderSideAvatars(m, side, 'avatar-sm', { linkPlayers })}
          <span class="match-hero__name">${nameHtml}${canEditSide ? `<button class="match-hero__edit" data-action="edit-match-team" data-side="${side}" type="button" aria-label="Edytuj drużynę">${EDIT_ICON}</button>` : ''}</span>
        </div>
        <span class="match-hero__pts${ls ? '' : ' match-hero__pts--off'}" data-hero-pts="${side}">${pts}</span>
        <span class="match-hero__sets" data-hero-sets="${side}">${sets}</span>
      </div>`;
  };
  return `
    <div class="match-board match-board--lg match-hero${m.teamA.length < 2 ? ' match-board--singles' : ''}" data-phase="${heroPhase}">
      ${statusHtml || subClocks ? `
      <div class="match-hero__status">
        <div class="match-detail__live${finished ? ' match-detail__live--finished' : ''}">${statusHtml}</div>
        <span class="match-hero__subclocks">${subClocks}</span>
      </div>` : ''}
      ${showClock ? `
      <div class="match-board__clock match-board__clock--display match-hero__clock${frozen ? ' match-board__clock--frozen' : ''}">
        <span class="match-board__clock-time" id="match-clock-display">${formatSportClock(getMatchClockElapsed(m))}</span>
      </div>` : ''}
      <div class="match-hero__teams">
        ${row('A')}
        ${row('B')}
      </div>
    </div>`;
}

function renderMatchResult(m) {
  if (isMatchLiveActive(m) && !isMatchEditMode(m)) {
    const phase = getMatchPhase(m);
    const cls = phase === 'break' ? ' match-card__result--break'
      : (phase === 'warmup' || phase === 'serve_duel') ? ' match-card__result--warmup' : '';
    return `<div class="match-card__result match-card__result--live${cls}">${renderMatchStatusBadge(m, true)}</div>`;
  }
  if (isMatchActive(m) && isMatchArchive(m)) {
    return `<div class="match-card__result match-card__result--archive">Archiwum</div>`;
  }
  if (m.result === 'draw') {
    return `<div class="match-card__result match-card__result--draw"><span class="match-card__result-label">Wynik meczu</span><span class="match-card__result-name">Remis</span></div>`;
  }
  const finishedWin = m.status === 'finished' && (m.result === 'win' || m.scoreA !== m.scoreB);
  if (finishedWin) {
    const myWin = isUserMatchWin(m);
    return `
      <div class="match-card__result match-card__result--win">
        <span class="match-card__result-label">${winnerLabelText(m)}</span>
        <span class="match-card__result-badge${myWin ? ' match-card__result-badge--gold' : ''}">
          ${myWin ? MEDAL_ICON : ''}
          <span class="match-card__result-name">${getWinnerLabel(m)}</span>
        </span>
      </div>`;
  }
  return '';
}

function renderSetRowShuttle(isLive) {
  const cls = `shuttle-icon set-row__shuttle-icon${isLive ? '' : ' shuttle-icon--muted'}`;
  return renderShuttleIcon(18, cls);
}

function getSet1FirstServer(m) {
  const finished = (m.sets || []).find(s => s.n === 1 && s.status !== 'live');
  if (finished?.firstServer) return finished.firstServer;
  if (m.liveSet?.n === 1 && m.liveSet.firstServer) return m.liveSet.firstServer;
  return null;
}

function getAlternatingFirstServer(m, setN) {
  const base = getSet1FirstServer(m);
  if (!base || !setN) return null;
  return setN % 2 === 1 ? base : (base === 'A' ? 'B' : 'A');
}

function getSetFirstServer(m, set) {
  if (set.firstServer) return set.firstServer;
  if (m.liveSet?.n === set.n && m.liveSet.firstServer) return m.liveSet.firstServer;
  return getAlternatingFirstServer(m, set.n);
}

function assignAlternatingFirstServer(m) {
  if (!m.liveSet || m.liveSet.firstServer) return;
  const alt = getAlternatingFirstServer(m, m.liveSet.n);
  if (alt) m.liveSet.firstServer = alt;
}

function getSetDisplayDuration(m, set) {
  if (typeof set.durationSec === 'number' && !Number.isNaN(set.durationSec)) return set.durationSec;
  if (isSetRowLive(m, set) && m.liveSet) {
    return getLiveSetElapsed(m) + (m.liveSet.serveSec || 0);
  }
  return null;
}

function isSetRowLive(m, set) {
  if (!hasActiveLiveSet(m) || !m.liveSet) return false;
  return m.liveSet.n === set.n;
}

function shouldShowSetDuration(m, set) {
  if (isSetRowLive(m, set)) return false;
  if (set.status === 'live') return false;
  return getSetDisplayDuration(m, set) !== null;
}

function renderSetRow(m, set) {
  const isLive = isSetRowLive(m, set);
  const scoreA = isLive && m.liveSet ? m.liveSet.scoreA : set.scoreA;
  const scoreB = isLive && m.liveSet ? m.liveSet.scoreB : set.scoreB;
  const firstServer = getSetFirstServer(m, set);
  const draw = scoreA === scoreB;
  const clsA = draw ? 'set-row__pts--draw' : (scoreA > scoreB ? 'set-row__pts--win' : 'set-row__pts--lose');
  const clsB = draw ? 'set-row__pts--draw' : (scoreB > scoreA ? 'set-row__pts--win' : 'set-row__pts--lose');
  const serve = side => (firstServer === side ? `<span class="set-row__serve">${renderSetRowShuttle(isLive)}</span>` : '');
  const showDur = shouldShowSetDuration(m, set);
  const durSec = showDur ? getSetDisplayDuration(m, set) : null;
  const canCtx = canEditSetScores(m);
  const ctxOpen = canCtx && ctxTarget?.type === 'set' && ctxTarget.matchId === m.id && ctxTarget.setN === set.n;
  // v340: kafelek — w trakcie: zielona kropka + czas seta (żółta „Pauza”, gdy set zatrzymany); po secie: czas trwania
  let subLine = '';
  if (isLive && m.liveSet) {
    const liveSec = getLiveSetElapsed(m) + (m.liveSet.serveSec || 0);
    subLine = m.liveSet.status === 'paused'
      ? `<span class="set-row__state set-row__state--paused"><span class="live-dot live-dot--break"></span>${formatSportClock(liveSec)}</span>`
      : `<span class="set-row__state"><span class="live-dot"></span><span class="set-row__live-time">${formatSportClock(liveSec)}</span></span>`;
  } else if (durSec != null) {
    subLine = `<span class="set-row__dur">${formatSportClock(durSec)}</span>`;
  }
  return `
    <div class="set-row${isLive ? ' set-row--live' : ''}${isLive && m.liveSet?.status === 'paused' ? ' set-row--paused' : ''}${ctxOpen ? ' set-row--ctx' : ''}" data-set-n="${set.n}" data-action="open-set">
      ${ctxOpen ? renderCtxActions('set', m.id, set.n) : ''}
      <div class="set-row__score-side set-row__score-side--a">
        <span class="set-row__pts ${clsA}">${scoreA}</span>${serve('A')}
      </div>
      <div class="set-row__center">
        <span class="set-row__n">Set ${set.n}</span>
        ${subLine}
      </div>
      <div class="set-row__score-side set-row__score-side--b">
        <span class="set-row__pts ${clsB}">${scoreB}</span>${serve('B')}
      </div>
    </div>
  `;
}

function resolveMatchSeriesId(m) {
  if (!m) return null;
  if (m.rotationSessionId != null) return Number(m.rotationSessionId);
  const id = Number(m.id);
  if (matches.some(x => Number(x.rotationSessionId) === id || Number(x.rotationFromMatchId) === id)) return id;
  return null;
}

function isMatchSeriesExplicit(seriesId) {
  const root = matches.find(x => Number(x.id) === Number(seriesId));
  return !!(root && Number(root.rotationSessionId) === Number(root.id));
}

function shouldGroupMatchSeries(seriesId, members) {
  if (!members?.length) return false;
  if (members.length >= 2) return true;
  return members.length === 1 && isMatchSeriesExplicit(seriesId);
}

function ensureMatchSeriesStarted(m) {
  if (!m) return null;
  if (!m.rotationSessionId) {
    m.rotationSessionId = m.id;
    touchMatchUpdated(m);
  }
  return Number(m.rotationSessionId);
}

const YESTERDAY_SERIES_MIGRATION_KEY = 'badminton-yesterday-series-v262';

function migrateYesterdayMatchesToSeries() {
  if (localStorage.getItem(YESTERDAY_SERIES_MIGRATION_KEY)) return false;
  const day = yesterdayIso();
  const dayMatches = matches.filter(m => m.date === day && m.status === 'finished');
  localStorage.setItem(YESTERDAY_SERIES_MIGRATION_KEY, '1');
  if (!dayMatches.length) return false;
  const sorted = [...dayMatches].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const seriesId = Number(sorted[0].id);
  let changed = false;
  for (const m of sorted) {
    if (Number(m.rotationSessionId) !== seriesId) {
      m.rotationSessionId = seriesId;
      touchMatchUpdated(m);
      changed = true;
    }
  }
  return changed;
}

function partitionMatchesForList(list) {
  const seriesBuckets = new Map();
  for (const m of list) {
    const sid = resolveMatchSeriesId(m);
    if (sid == null) continue;
    if (!seriesBuckets.has(sid)) seriesBuckets.set(sid, []);
    seriesBuckets.get(sid).push(m);
  }

  const renderedSeries = new Set();
  const items = [];
  for (const m of list) {
    const sid = resolveMatchSeriesId(m);
    const bucket = sid != null ? seriesBuckets.get(sid) : null;
    if (sid != null && bucket && shouldGroupMatchSeries(sid, bucket)) {
      if (renderedSeries.has(sid)) continue;
      renderedSeries.add(sid);
      const members = [...bucket].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      items.push({ type: 'series', seriesId: sid, matches: members });
      continue;
    }
    if (sid == null || !bucket || !shouldGroupMatchSeries(sid, bucket)) {
      items.push({ type: 'match', match: m });
    }
  }
  return items;
}

function getMatchSeriesMembers(seriesId) {
  const sid = Number(seriesId);
  return matches.filter(m => resolveMatchSeriesId(m) === sid);
}

function canManageMatchSeries(seriesId) {
  if (isSpectatorReadOnly() || isMatchRefereeMode()) return false;
  const members = getMatchSeriesMembers(seriesId);
  if (!members.length) return false;
  if (!matchPermissionsActive()) return true;
  if (isAppAdmin()) return true;
  if (!hasAuthAccount()) return false;
  return members.some(m => isMatchParticipant(m) || isMatchCreator(m));
}

function enterMatchListSelectMode(matchId) {
  exitPlanListSelectMode();
  matchListSelectMode = true;
  matchListSelectedIds = new Set([matchId]);
  ctxTarget = null;
  if (navigator.vibrate) navigator.vibrate(12);
}

function exitMatchListSelectMode() {
  matchListSelectMode = false;
  matchListSelectedIds.clear();
}

function toggleMatchListSelection(matchId) {
  if (matchListSelectedIds.has(matchId)) matchListSelectedIds.delete(matchId);
  else matchListSelectedIds.add(matchId);
  if (!matchListSelectedIds.size) exitMatchListSelectMode();
}

function getSelectedMatches() {
  return [...matchListSelectedIds]
    .map(id => matches.find(m => m.id === id))
    .filter(Boolean);
}

function canDeleteSelectedMatches() {
  const selected = getSelectedMatches();
  return selected.length > 0 && selected.every(m => canDeleteMatch(m));
}

function canLinkSelectedMatchesIntoSeries() {
  const selected = getSelectedMatches();
  if (selected.length < 2) return false;
  if (!selected.every(m => canEditMatch(m))) return false;
  return new Set(selected.map(m => m.date)).size === 1;
}

function linkSelectedMatchesIntoSeries() {
  const selected = getSelectedMatches();
  if (selected.length < 2) {
    showToast('Zaznacz co najmniej 2 mecze', 'warn');
    return false;
  }
  if (!canLinkSelectedMatchesIntoSeries()) {
    showToast('Seria wymaga meczów z tego samego dnia', 'warn');
    return false;
  }
  const root = [...selected].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))[0];
  const seriesId = ensureMatchSeriesStarted(root);
  selected.forEach(m => {
    if (Number(m.rotationSessionId) !== seriesId) {
      m.rotationSessionId = seriesId;
      touchMatchUpdated(m);
    }
  });
  matchSeriesExpanded.add(seriesId);
  saveState({ immediatePush: true });
  exitMatchListSelectMode();
  showToast('Połączono mecze w serię', 'success');
  render();
  return true;
}

function renderMatchListSelectBar() {
  const n = matchListSelectedIds.size;
  const canDelete = canDeleteSelectedMatches();
  const canLink = canLinkSelectedMatchesIntoSeries();
  return `
    <div class="match-list-select-bar" role="toolbar" aria-label="Zaznaczone mecze">
      <p class="match-list-select-bar__count">${n} ${plCountLabel(n, { one: 'zaznaczony', few: 'zaznaczone', many: 'zaznaczonych' })}</p>
      <div class="match-list-select-bar__actions">
        <button class="btn btn--secondary match-list-select-bar__btn" data-action="match-list-select-cancel" type="button">Anuluj</button>
        <button class="btn btn--series match-list-select-bar__btn${canLink ? '' : ' btn--disabled'}" data-action="match-list-select-link" type="button"${canLink ? '' : ' disabled'}>Połącz w serię</button>
        <button class="btn btn--danger match-list-select-bar__btn${canDelete ? '' : ' btn--disabled'}" data-action="match-list-select-delete" type="button"${canDelete ? '' : ' disabled'}>Usuń</button>
      </div>
    </div>`;
}

async function deleteMatchesByIds(ids) {
  const uniqueIds = [...new Set(ids.map(id => Number(id)).filter(Number.isFinite))];
  const ms = uniqueIds.map(id => matches.find(x => x.id === id)).filter(Boolean);
  if (!ms.length) return;
  if (!ms.every(m => canDeleteMatch(m))) {
    showToast('Mecze może usuwać tylko admin albo osoba, która je założyła', 'warn');
    return;
  }
  const title = ms.length === 1 ? 'Usunąć mecz?' : `Usunąć ${ms.length} mecze?`;
  const ok = await showAppConfirm({
    title,
    message: 'Tej operacji nie można cofnąć.',
    confirmLabel: 'Usuń',
    danger: true,
  });
  if (!ok) return;
  ms.forEach(m => cleanupGuestsForMatch(m));
  uniqueIds.forEach(id => recordLeagueTombstone('matches', id));
  matches = matches.filter(x => !uniqueIds.includes(x.id));
  await persistLeagueDeletion();
  exitMatchListSelectMode();
  ctxTarget = null;
  if (openMatchId != null && uniqueIds.includes(openMatchId)) closeMatch();
  else render();
}

async function deleteMatchSeriesById(seriesId) {
  const members = getMatchSeriesMembers(seriesId);
  if (!members.length || !canManageMatchSeries(seriesId)) return;
  const n = members.length;
  const ok = await showAppConfirm({
    title: 'Usunąć serię meczów?',
    message: `Usunąć ${n} ${plCountLabel(n, { one: 'mecz', few: 'mecze', many: 'meczy' })} z serii? Tej operacji nie można cofnąć.`,
    confirmLabel: 'Usuń serię',
    danger: true,
  });
  if (!ok) return;
  members.forEach(m => cleanupGuestsForMatch(m));
  members.forEach(m => recordLeagueTombstone('matches', m.id));
  const sid = Number(seriesId);
  matches = matches.filter(m => resolveMatchSeriesId(m) !== sid);
  matchSeriesExpanded.delete(sid);
  await persistLeagueDeletion();
  ctxTarget = null;
  if (openMatchId != null && members.some(m => m.id === openMatchId)) closeMatch();
  else render();
}

function enterPlanListSelectMode(sessionId) {
  exitMatchListSelectMode();
  planListSelectMode = true;
  planListSelectedIds = new Set([sessionId]);
  ctxTarget = null;
  if (navigator.vibrate) navigator.vibrate(12);
}

function exitPlanListSelectMode() {
  planListSelectMode = false;
  planListSelectedIds.clear();
}

function togglePlanListSelection(sessionId) {
  if (planListSelectedIds.has(sessionId)) planListSelectedIds.delete(sessionId);
  else planListSelectedIds.add(sessionId);
  if (!planListSelectedIds.size) exitPlanListSelectMode();
}

function getSelectedPlans() {
  return [...planListSelectedIds]
    .map(id => findPlannedSessionRaw(id))
    .filter(Boolean);
}

function canDeleteSelectedPlans() {
  const selected = getSelectedPlans();
  return selected.length > 0 && selected.every(s => canManagePlannedSession(s));
}

function renderPlanListSelectBar() {
  const n = planListSelectedIds.size;
  const canDelete = canDeleteSelectedPlans();
  return `
    <div class="match-list-select-bar" role="toolbar" aria-label="Zaznaczone planowania">
      <p class="match-list-select-bar__count">${n} ${plCountLabel(n, { one: 'zaznaczone', few: 'zaznaczone', many: 'zaznaczonych' })}</p>
      <div class="match-list-select-bar__actions">
        <button class="btn btn--secondary match-list-select-bar__btn" data-action="plan-list-select-cancel" type="button">Anuluj</button>
        <button class="btn btn--danger match-list-select-bar__btn${canDelete ? '' : ' btn--disabled'}" data-action="plan-list-select-delete" type="button"${canDelete ? '' : ' disabled'}>Usuń</button>
      </div>
    </div>`;
}

async function deletePlannedSessionsByIds(ids) {
  const uniqueIds = [...new Set(ids.map(id => Number(id)).filter(Number.isFinite))];
  const sessions = uniqueIds.map(id => findPlannedSessionRaw(id)).filter(Boolean);
  if (!sessions.length) return;
  if (!sessions.every(s => canManagePlannedSession(s))) {
    showToast('Brak uprawnień do usunięcia niektórych planów', 'warn');
    return;
  }
  const n = sessions.length;
  const ok = await showAppConfirm({
    title: n === 1 ? 'Usunąć planowanie?' : `Usunąć ${n} planowania?`,
    message: 'Plan zniknie z listy. Rozpoczęte mecze pozostaną w historii.',
    confirmLabel: 'Usuń',
    danger: true,
  });
  if (!ok) return;
  sessions.forEach(s => deletePlannedSession(s));
  exitPlanListSelectMode();
  ctxTarget = null;
  if (openPlannedSessionId != null && uniqueIds.includes(openPlannedSessionId)) {
    openPlannedSessionId = null;
    planEditOpen = false;
    planEditDraft = null;
    planAssignPicker = null;
  }
  showToast(n === 1 ? 'Usunięto planowanie' : `Usunięto ${n} planowania`, 'info');
  render();
}

const SERIES_STACK_ICON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/></svg>`;

function isMatchSeriesExpanded(seriesId, autoOpen = false) {
  const id = Number(seriesId);
  if (matchSeriesExpanded.has(id)) return true;
  return autoOpen && !matchSeriesCollapsed.has(id);
}

function renderMatchSeriesGroup({ seriesId, matches: members }, { inDay = false, autoOpen = false } = {}) {
  const expanded = isMatchSeriesExpanded(seriesId, autoOpen);
  const seriesCtxOpen = ctxTarget?.type === 'series' && Number(ctxTarget.seriesId) === Number(seriesId);
  const date = formatDate(members[0]?.date || todayIso());
  const n = members.length;
  const countLabel = `${n} ${plCountLabel(n, { one: 'gra', few: 'gry', many: 'gier' })}`;
  return `
    <div class="match-series${expanded ? ' match-series--expanded' : ''}${seriesCtxOpen ? ' match-series--ctx' : ''}" data-series-id="${seriesId}">
      <div class="match-series__head-row">
        ${seriesCtxOpen ? renderSeriesCtxActions(seriesId) : ''}
        <button class="match-series__head" data-action="toggle-match-series" data-series-id="${seriesId}" data-auto-open="${autoOpen ? '1' : '0'}" type="button" aria-expanded="${expanded ? 'true' : 'false'}">
          <span class="match-series__icon">${SERIES_STACK_ICON}</span>
          <span class="match-series__title">Seria</span>
          <span class="match-series__meta">${countLabel}${inDay ? '' : ` · ${date}`}</span>
          <span class="match-series__chevron" aria-hidden="true">${PICKER_CHEVRON}</span>
        </button>
      </div>
      <div class="match-series__body">
        ${members.map(m => renderMatchCard(m, { compact: true })).join('')}
      </div>
    </div>`;
}

function renderMatchItemsFlat(list, opts = {}) {
  const items = partitionMatchesForList(list);
  // v332: jedyna seria w rozwiniętym dniu rozwija się od razu razem z dniem
  const autoOpen = !!opts.inDay && items.filter(it => it.type === 'series').length === 1;
  return items.map(item => {
    if (item.type === 'series') return renderMatchSeriesGroup(item, { ...opts, autoOpen });
    return renderMatchCard(item.match, { hideDate: !!opts.inDay });
  }).join('');
}

/** v326: grupy kolejnych dni (lista jest posortowana od najnowszych). */
function groupMatchesByDay(list) {
  const days = [];
  let cur = null;
  for (const m of list) {
    const day = String(m.date || '').slice(0, 10) || 'brak';
    if (!cur || cur.day !== day) {
      cur = { day, matches: [] };
      days.push(cur);
    }
    cur.matches.push(m);
  }
  return days;
}

function formatMatchDayLabel(iso) {
  if (iso === todayIso()) return 'dzisiaj';
  if (iso === yesterdayIso()) return 'wczoraj';
  return formatDate(iso);
}

function isMatchDayOpen(day, defaultOpen) {
  return matchDayOpenOverrides.has(day) ? matchDayOpenOverrides.get(day) : defaultOpen;
}

function renderMatchDayGroup({ day, matches: dayMatches }, defaultOpen) {
  const open = isMatchDayOpen(day, defaultOpen);
  const live = dayMatches.some(isMatchPlayableLive);
  const names = [...new Set(dayMatches.flatMap(m => getMatchPlayerIds(m)))]
    .map(id => getPlayer(id)?.displayName)
    .filter(Boolean);
  const namesLabel = names.length > 4 ? `${names.slice(0, 4).join(', ')} +${names.length - 4}` : names.join(', ');
  return `
    <section class="match-day${open ? ' match-day--open' : ''}" data-match-day="${escAttr(day)}">
      <button class="match-day__head" data-action="toggle-match-day" data-day="${escAttr(day)}" type="button" aria-expanded="${open ? 'true' : 'false'}">
        <span class="match-day__date">${formatMatchDayLabel(day)}</span>
        ${live ? '<span class="match-day__live">na żywo</span>' : ''}
        <span class="match-day__meta">${!open && namesLabel ? escAttr(namesLabel) : ''}</span>
        <span class="match-day__chevron" aria-hidden="true">${PICKER_CHEVRON}</span>
      </button>
      ${open ? `<div class="match-day__body">${renderMatchItemsFlat(dayMatches, { inDay: true })}</div>` : ''}
    </section>`;
}

function renderMatchListHtml(list) {
  if (!list.length) {
    return `<p class="match-detail__empty">${hasActiveMatchFilters() ? 'Brak meczów spełniających filtry' : `Brak meczów${statsSeasonSuffix()}`}</p>`;
  }
  // Przy filtrach użytkownik czegoś szuka — pokazujemy wszystko rozwinięte, bez grup.
  if (hasActiveMatchFilters()) return renderMatchItemsFlat(list);

  // Wybrany konkretny sezon → same dni tego sezonu; „Wszystkie” → bieżący rok po dniach + starsze sezony w blokach.
  const season = getActiveStatsSeason();
  const thisYear = season === 'all' ? currentSeasonYear() : season;
  const current = [];
  const older = new Map(); // rok → mecze
  list.forEach(m => {
    const y = matchSeasonYear(m);
    if (season !== 'all' || y >= thisYear || isMatchPlayableLive(m)) current.push(m);
    else {
      if (!older.has(y)) older.set(y, []);
      older.get(y).push(m);
    }
  });

  // Bieżący sezon: najnowszy dzień (i każdy dzień z meczem na żywo) rozwinięty, starsze dni jedną linijką.
  const currentHtml = groupMatchesByDay(current).map((g, i) =>
    renderMatchDayGroup(g, i === 0 || g.matches.some(isMatchPlayableLive))).join('');

  // Poprzednie sezony: jeden zwinięty blok na rok.
  const olderHtml = [...older.entries()].sort((a, b) => b[0] - a[0]).map(([year, ms]) => {
    const open = matchSeasonExpanded.has(year);
    return `
      <section class="match-season${open ? ' match-season--open' : ''}">
        <button class="match-season__head" data-action="toggle-match-season" data-season="${year}" type="button" aria-expanded="${open ? 'true' : 'false'}">
          <span class="match-season__title">Sezon ${year}</span>
          <span class="match-season__meta">${ms.length} ${plCountLabel(ms.length, { one: 'mecz', few: 'mecze', many: 'meczów' })}</span>
          <span class="match-day__chevron" aria-hidden="true">${PICKER_CHEVRON}</span>
        </button>
        ${open ? `<div class="match-season__body">${groupMatchesByDay(ms).map(g => renderMatchDayGroup(g, false)).join('')}</div>` : ''}
      </section>`;
  }).join('');

  return currentHtml + olderHtml;
}

function renderMatchCard(m, { compact = false, hideDate = false } = {}) {
  m = ensureMatchResultFields(m);
  const myWin = isUserMatchWin(m);
  const selectable = matchListSelectMode && canEditMatch(m);
  const selected = selectable && matchListSelectedIds.has(m.id);
  const ctxOpen = !matchListSelectMode && ctxTarget?.type === 'match' && ctxTarget.id === m.id;
  const phase = isMatchLiveActive(m) ? getMatchPhase(m) : null;
  const activeCls = phase ? ' match-card--active' : '';
  const compactCls = compact ? ' match-card--compact' : '';
  const selectCls = selectable ? ' match-card--selectable' : '';
  const selectedCls = selected ? ' match-card--selected' : '';
  const selectMark = selectable
    ? `<span class="match-card__select-mark${selected ? ' match-card__select-mark--on' : ''}" aria-hidden="true">${selected ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>' : ''}</span>`
    : '';
  return `
    <div class="match-card match-card--clickable${compactCls}${myWin ? ' match-card--my-win' : (isMatchParticipant(m) ? ' match-card--mine' : '')}${activeCls}${selectCls}${selectedCls}${ctxOpen ? ' match-card--ctx' : ''}" data-match-id="${m.id}" role="button" tabindex="0">
      ${selectMark}
      ${ctxOpen ? renderCtxActions('match', m.id) : ''}
      ${compact || hideDate ? '' : `<div class="match-card__date">${formatDate(m.date)}</div>`}
      ${renderMatchFace(m, { card: true })}
      ${renderMatchResult(m)}
    </div>
  `;
}

function parseInfoStatPair(valA, valB) {
  if (/%$/.test(String(valA).trim()) || /%$/.test(String(valB).trim())) return { hasFill: false, pctA: 0, pctB: 0, pct: true };
  const numA = parseFloat(String(valA).replace(',', '.'));
  const numB = parseFloat(String(valB).replace(',', '.'));
  const validA = !Number.isNaN(numA);
  const validB = !Number.isNaN(numB);
  if (!validA && !validB) return { hasFill: false, pctA: 0, pctB: 0 };
  if (validA && !validB) return { hasFill: true, pctA: 100, pctB: 0 };
  if (!validA && validB) return { hasFill: true, pctA: 0, pctB: 100 };
  if (numA === 0 && numB === 0) return { hasFill: false, pctA: 0, pctB: 0 };
  const total = numA + numB;
  if (total <= 0) return { hasFill: false, pctA: 0, pctB: 0 };
  return { hasFill: true, pctA: (numA / total) * 100, pctB: (numB / total) * 100 };
}

function renderInfoStatRow(label, valA, valB, help = null, scope = null) {
  const helpObj = help || (scope ? getStatHelp(label, scope) : null);
  const { pctA, pctB, hasFill, pct } = parseInfoStatPair(valA, valB);
  const helpHtml = helpObj ? renderStatHelp(helpObj.id, helpObj.text, helpObj.title) : '';
  return `
    <div class="info-stat">
      <div class="info-stat__head">
        <span class="info-stat__val">${valA}</span>
        <span class="info-stat__label"><span class="info-stat__label-text">${label}</span>${helpHtml}</span>
        <span class="info-stat__val info-stat__val--right">${valB}</span>
      </div>
      ${pct ? '' : `<div class="info-stat__bar${hasFill ? '' : ' info-stat__bar--empty'}" aria-hidden="true">`}
        ${hasFill ? `
        <span class="info-stat__bar-a" style="width:${pctA.toFixed(1)}%"></span>
        <span class="info-stat__bar-b" style="width:${pctB.toFixed(1)}%"></span>` : ''}
      ${pct ? '' : '</div>'}
    </div>
  `;
}

/** v329: statystyki stron w meczu — bez dubli ze „Statystykami meczu” (tempo i średnia na set są tam). */
function renderSideStatsBlock(side, scope = 'match-side', { compact = false, team = false } = {}) {
  return `
    <div class="info-stats${compact ? ' info-stats--compact' : ''}">
      ${renderInfoStatRow('Punkty łącznie', side.a.points, side.b.points)}
      ${renderInfoStatRow('Najwyższa przewaga', side.a.maxMargin || '—', side.b.maxMargin || '—')}
      ${renderInfoStatRow('Średnia przewaga', side.a.avgMargin ?? '—', side.b.avgMargin ?? '—')}
      ${renderInfoStatRow('Wygrane na przewagi', side.a.marginSets, side.b.marginSets, null, scope)}
      ${renderInfoStatRow('Sety wygrane z pierwszym serwisem', side.a.serveWins, side.b.serveWins, null, scope)}
      ${renderInfoStatRow('Sety wygrane bez pierwszego serwisu', side.a.serveWinsNoShuttle, side.b.serveWinsNoShuttle, null, scope)}
    </div>`;
}

/** v349: jeden set — pasek punktów na minutę każdej strony (od minuty gry) + wiersze zbiorcze. */
function renderSetSummaryRows(m, set) {
  const diff = Math.abs(set.scoreA - set.scoreB);
  const playSec = getSetPlayDurationSec(m, set);
  const total = set.scoreA + set.scoreB;
  const tempo = playSec && playSec >= 60 ? (total / (playSec / 60)).toFixed(1) : null;
  const leader = set.scoreA > set.scoreB ? 'A' : (set.scoreB > set.scoreA ? 'B' : null);
  const leaderName = leader ? formatTeam(leader === 'A' ? m.teamA : m.teamB, getTeamMeta(m, leader), m) : '';
  const deuce = isSetOnAdvantage(set.scoreA, set.scoreB, getMatchSetPoints(m));
  const rows = [];
  if (leader) rows.push(`<div class="info-match-row"><span>Przewaga</span><strong class="info-match-row__val">${leaderName} +${diff}</strong></div>`);
  if (tempo) {
    rows.push(`<div class="info-match-row info-match-row--help">
            <span class="info-match-row__label">Tempo (pkt/min)${renderStatHelp(`tempo-set-${set.n}`, 'Ile punktów (obu stron razem) padało w minucie gry w tym secie.', 'Tempo (pkt/min)')}</span>
            <strong class="info-match-row__val">${tempo}</strong>
          </div>`);
  }
  if (deuce) rows.push('<div class="info-match-row"><span>Na przewagi</span><strong class="info-match-row__val">Tak</strong></div>');
  const pbp = renderSetPbpRows(m, set);
  return rows.length || pbp ? `<div class="info-match-rows">${rows.join('')}</div>${pbp}` : '';
}

function renderMatchInfoPanel(m) {
  const side = computeSideStats(m);
  const match = computeMatchStats(m);
  const showTiming = !isManualArchiveMatch(m);

  return `
    <div class="match-info-layer">
      <div class="detail-overlay-shell">
        <div class="match-info-glass match-info-glass--panel">
          <button class="match-info-glass__back-btn match-info-glass__back-btn--inset" data-action="close-match-info" type="button" aria-label="Wróć do meczu">${BACK_ICON}</button>
          <div class="match-info-glass__header set-detail-glass__header">
            <p class="set-detail-glass__title">Statystyki</p>
            <div class="match-info-glass__scoreboard">
              ${renderMatchFace(m, { large: true, showClock: false, hideAvatars: true })}
            </div>
          </div>
          <div class="match-info-glass__body">
        ${hasFinishedSets(m) ? `
        <p class="section-label">Statystyki stron</p>
        ${renderSideStatsBlock(side, 'match-side', { team: isDoublesMatch(m) })}
        ${renderMatchPbpBlock(m)}

        <div class="info-divider"></div>
` : '<p class="info-empty">Brak rozegranych setów — statystyki pojawią się po pierwszym secie.</p>'}

        <p class="section-label">Statystyki meczu</p>
        ${showTiming ? renderMatchTimeline(m) : ''}
        <div class="info-match-rows">
          ${showTiming ? `<div class="info-match-row"><span>Czas meczu</span><strong class="info-match-row__val info-match-row__val--live info-match-row__val--total" id="info-stat-total">${formatSportClock(match.totalDur)}</strong></div>` : ''}
          ${showTiming ? `<div class="info-match-row"><span>Czas gry</span><strong class="info-match-row__val info-match-row__val--live info-match-row__val--play" id="info-stat-play">${formatSportClock(match.playDur)}</strong></div>` : ''}
          ${showTiming ? `<div class="info-match-row"><span>Czas przerw</span><strong class="info-match-row__val info-match-row__val--live info-match-row__val--rest" id="info-stat-rest">${formatSportClock(match.restDur)}</strong></div>` : ''}
          ${showTiming ? `<div class="info-match-row"><span>Średni czas seta</span><strong class="info-match-row__val">${formatSportClock(match.avgDur)}</strong></div>` : ''}
          ${showTiming ? `<div class="info-match-row"><span>Średni czas przerwy</span><strong class="info-match-row__val" id="info-stat-avg-break">${match.avgBreakDur ? formatSportClock(match.avgBreakDur) : '—'}</strong></div>` : ''}
          ${hasFinishedSets(m) ? `<div class="info-match-row info-match-row--help">
            <span class="info-match-row__label">Tempo (pkt/min)${renderStatHelp('tempo-match', 'Ile punktów (obu stron razem) padało w minucie gry, bez przerw.', 'Tempo (pkt/min)')}</span>
            <strong class="info-match-row__val">${match.tempo}</strong>
          </div>
          <div class="info-match-row"><span>Średnio punktów w secie</span><strong class="info-match-row__val">${match.avgPtsPerSet}</strong></div>
          <div class="info-match-row info-match-row--help">
            <span class="info-match-row__label">Sety na przewagi${renderStatHelp('deuce-match', STAT_HELP_TEXTS['Sety na przewagi'], 'Sety na przewagi')}</span>
            <strong class="info-match-row__val">${match.deuceSets}</strong>
          </div>` : ''}
          ${match.shortestSet ? `<div class="info-match-row"><span>Najkrótszy set</span><strong class="info-match-row__val">Set ${match.shortestSet.n} · ${formatSportClock(match.shortestSet.durationSec)}</strong></div>` : ''}
          ${match.longestSet ? `<div class="info-match-row"><span>Najdłuższy set</span><strong class="info-match-row__val">Set ${match.longestSet.n} · ${formatSportClock(match.longestSet.durationSec)}</strong></div>` : ''}
          ${match.highestMarginSet ? `<div class="info-match-row"><span>Set z najwyższą przewagą</span><strong class="info-match-row__val">${formatSetMarginLabel(match.highestMarginSet)}</strong></div>` : ''}
        </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderWinnerBlock(m) {
  if (m.result === 'draw') {
    return `
      <div class="match-detail__winner">
        <span class="match-detail__winner-label">Wynik meczu</span>
        <strong class="match-detail__winner-name">Remis</strong>
      </div>`;
  }
  const myWin = isUserMatchWin(m);
  return `
    <div class="match-detail__winner${myWin ? ' match-detail__winner--gold' : ''}">
      ${myWin ? MEDAL_ICON : ''}
      <span class="match-detail__winner-label">${winnerLabelText(m)}</span>
      <strong class="match-detail__winner-name">${getWinnerLabel(m)}</strong>
    </div>`;
}

function ensureServeDuel(m, starterPlayerId = null) {
  if (!m.serveDuel) {
    m.serveDuel = {
      startedAt: Date.now(),
      serveSec: 0,
      serveTickAt: Date.now(),
      startedByPlayerId: starterPlayerId ?? userSession.playerId ?? null,
    };
    syncMatchPhase(m);
    touchMatchUpdated(m);
    saveState({ immediatePush: true });
  }
  return m.serveDuel;
}

function startServeDuel(m) {
  if (!canRefereeControlMatch(m) && !userSession.playerId) {
    showToast('Zaloguj się, aby rozpocząć set', 'warn');
    return;
  }
  ensureServeDuel(m, userSession.playerId ?? null);
  servePickerMatchId = m.id;
  sessionStorage.setItem(SERVE_PICKER_KEY, String(m.id));
  requestWakeLock();
  ensureLivePhaseTimer(m);
}

function ensureLiveSet(m, opts = {}) {
  if (m.liveSet && !hasActiveLiveSet(m)) delete m.liveSet;
  if (m.liveSet) return m.liveSet;
  const n = (m.sets?.filter(s => s.status !== 'live').length || 0) + 1;
  m.liveSet = { n, scoreA: 0, scoreB: 0, elapsedSec: 0, status: 'idle', lastTickAt: null, firstServer: null, serveSec: 0 };
  touchMatchUpdated(m);
  if (!opts.silent) saveState({ immediatePush: true });
  return m.liveSet;
}

function beginLiveSet(m) {
  ensureLiveSet(m);
  const n = m.liveSet.n;
  if (!m.sets) m.sets = [];
  if (!m.sets.find(s => s.n === n && s.status === 'live')) {
    m.sets.push({ n, scoreA: 0, scoreB: 0, status: 'live' });
    touchMatchUpdated(m);
    saveState({ immediatePush: true });
  }
  if (m.liveSet.status === 'idle') startSetTimer(m);
  else if (m.liveSet.status === 'running') ensureSetTimerRunning(m);
}

function renumberMatchSets(m) {
  const sets = m.sets || [];
  if (!sets.length) return m;
  const sorted = [...sets].sort((a, b) => a.n - b.n);
  const map = new Map(sorted.map((s, i) => [s.n, i + 1]));
  m.sets = sorted.map((s, i) => {
    const nn = i + 1;
    return s.n === nn ? s : { ...s, n: nn };
  });
  if (m.liveSet && map.has(m.liveSet.n)) {
    const nn = map.get(m.liveSet.n);
    if (m.liveSet.n !== nn) m.liveSet = { ...m.liveSet, n: nn };
  }
  if (editSetN != null && map.has(editSetN)) editSetN = map.get(editSetN);
  if (setDetailN != null && map.has(setDetailN)) setDetailN = map.get(setDetailN);
  return m;
}

function clearServePickerTransition() {
  clearTimeout(servePickerConfirmTimer);
  clearTimeout(serveExpandFinalizeTimer);
  servePickerConfirmTimer = null;
  serveExpandFinalizeTimer = null;
  servePickerPhase = null;
  servePickerChosenSide = null;
}

function buildServeExpandPreview(m) {
  const n = (m.sets?.filter(s => s.status !== 'live').length || 0) + 1;
  return {
    ...m,
    // v324: podgląd = dokładnie to, co pokaże widok na żywo (set „trwa”, z przyciskiem pauzy),
    // żeby po podmianie nic nie przeskoczyło
    liveSet: {
      n,
      scoreA: 0,
      scoreB: 0,
      elapsedSec: 0,
      status: 'running',
      lastTickAt: Date.now(),
      firstServer: servePickerChosenSide,
      serveSec: 0,
    },
  };
}

function isServePickerActive(m) {
  if (!m) return false;
  if (servePickerPhase || servePickerMatchId === m.id) return true;
  if (isServeDuelActive(m)) return true;
  return !!document.querySelector('.serve-picker-layer');
}

function patchServePickerConfirm(side) {
  const layer = document.querySelector('.serve-picker-layer');
  if (!layer) return false;
  layer.classList.add('serve-picker-layer--confirm');
  layer.querySelectorAll('.serve-picker__choice').forEach(btn => {
    const selected = btn.dataset.side === side;
    btn.disabled = true;
    btn.classList.toggle('serve-picker__choice--selected', selected);
    btn.classList.toggle('serve-picker__choice--confirm', selected);
    if (selected && !btn.querySelector('.serve-picker__shuttle-confirm')) {
      btn.querySelector('.serve-picker__shuttle-hover')?.remove();
      btn.insertAdjacentHTML('afterbegin', `<span class="serve-picker__shuttle-confirm">${renderShuttleIcon(22, 'shuttle-icon serve-picker__shuttle-confirm-icon')}</span>`);
    }
  });
  const shell = layer.querySelector('.serve-expand-shell');
  if (shell) shell.classList.add('serve-expand-shell--confirm');
  layer.querySelector('[data-action="cancel-serve-picker-backdrop"]')?.setAttribute('disabled', '');
  syncMatchPageChrome();
  return true;
}

function patchServePickerExpand(m) {
  const layer = document.querySelector('.serve-picker-layer');
  const shell = layer?.querySelector('.serve-expand-shell');
  if (!layer || !shell) return false;
  lockServeShellSize(shell); // v323: zapamiętaj rozmiar przed jakąkolwiek zmianą układu (bez skoku na starcie)
  layer.classList.remove('serve-picker-layer--confirm');
  layer.classList.add('serve-picker-layer--expand');
  layer.querySelector('[data-action="cancel-serve-picker-backdrop"]')?.remove();
  shell.classList.remove('serve-expand-shell--confirm');

  if (!shell.querySelector('.serve-expand-stage--set')) {
    const previewM = buildServeExpandPreview(m);
    const setBody = renderSetPlayOverlayBody(previewM, { readonly: !canScoreMatch(m), showTitle: true, referee: isMatchRefereeMode(m) });
    shell.insertAdjacentHTML('beforeend', `<div class="serve-expand-stage serve-expand-stage--set" aria-hidden="true">${setBody}</div>`);
  }

  runServeExpandAnimation(shell);
  syncMatchPageChrome();
  return true;
}

/*
 * v323: płynne rozwinięcie kafelka „Kto serwuje?” w widok seta — trzy kroki, bez nakładania napisów:
 * 1) wybór gaśnie, 2) okno rośnie (FLIP: zmierzony rozmiar startowy → docelowy), 3) pojawia się widok seta.
 * Wcześniej treść seta była widoczna, gdy okno jeszcze rosło, i na chwilę wychodziła na ramkę.
 */
const SERVE_FADE_OUT_MS = 200;
const SERVE_RESIZE_MS = 680;

function lockServeShellSize(shell) {
  if (shell.dataset.sizeLocked) return;
  const r = shell.getBoundingClientRect();
  shell.dataset.sizeLocked = '1';
  // bez animacji: samo „przypięcie” rozmiaru nie może niczego przesunąć
  shell.classList.add('serve-expand-shell--measuring');
  shell.style.minWidth = '0'; // inaczej flex nie pozwala zwęzić okna poniżej szerokości treści seta
  shell.style.maxWidth = 'none';
  shell.style.width = `${r.width}px`;
  shell.style.height = `${r.height}px`;
  void shell.offsetWidth;
  shell.classList.remove('serve-expand-shell--measuring');
}

/** Rozmiar, jaki okno będzie miało jako widok seta na żywo (ten sam układ co po morph). */
function measureServeShellFinalSize(shell) {
  const keep = { w: shell.style.width, h: shell.style.height, mw: shell.style.maxWidth };
  // Widok na żywo leży na zwykłej warstwie (rozciąga okno na wysokość ekranu) — mierzymy w tym samym układzie.
  const layer = shell.closest('.overlay-layer');
  const layerCls = layer ? layer.className : null;
  if (layer) {
    layer.style.transition = 'none';
    layer.classList.remove('serve-picker-layer', 'serve-picker-layer--confirm', 'serve-picker-layer--expand');
  }
  shell.classList.add('serve-expand-shell--measuring', 'serve-expand-shell--live', 'set-play-glass');
  shell.classList.remove('serve-expand-shell--compact');
  shell.style.removeProperty('width');
  shell.style.removeProperty('height');
  shell.style.removeProperty('max-width');
  const r = shell.getBoundingClientRect();
  shell.classList.remove('serve-expand-shell--live', 'set-play-glass');
  if (layer) {
    layer.className = layerCls;
    layer.style.removeProperty('transition');
  }
  shell.style.width = keep.w;
  shell.style.height = keep.h;
  shell.style.maxWidth = keep.mw;
  return { width: r.width, height: r.height };
}

function runServeExpandAnimation(shell) {
  if (shell.dataset.expandRunning) return;
  shell.dataset.expandRunning = '1';
  lockServeShellSize(shell);
  shell.classList.add('serve-expand-shell--fading');
  setTimeout(() => {
    if (!shell.isConnected) return;
    const to = measureServeShellFinalSize(shell);
    shell.classList.add('serve-expand-shell--expanded');
    void shell.offsetWidth;
    shell.classList.remove('serve-expand-shell--measuring');
    requestAnimationFrame(() => {
      shell.style.width = `${to.width}px`;
      shell.style.height = `${to.height}px`;
    });
    setTimeout(() => {
      if (shell.isConnected) shell.classList.add('serve-expand-shell--revealed');
    }, SERVE_RESIZE_MS);
  }, SERVE_FADE_OUT_MS);
}

function clearServeExpandInlineSize(shell) {
  if (!shell) return;
  // bez animacji — rozmiar docelowy i naturalny są te same, nic nie ma prawa „dojechać”
  shell.classList.add('serve-expand-shell--measuring');
  shell.style.removeProperty('width');
  shell.style.removeProperty('height');
  shell.style.removeProperty('max-width');
  shell.style.removeProperty('min-width');
  delete shell.dataset.expandRunning;
  delete shell.dataset.sizeLocked;
  shell.classList.remove('serve-expand-shell--fading', 'serve-expand-shell--revealed');
  requestAnimationFrame(() => requestAnimationFrame(() => shell.classList.remove('serve-expand-shell--measuring')));
}

function scheduleFinalizeAfterExpand(matchId, side) {
  // v323: kończymy dopiero po pełnej sekwencji (gaśnięcie → wzrost → pojawienie się seta)
  serveExpandFinalizeTimer = setTimeout(() => finalizeServeSide(matchId, side), SERVE_EXPAND_MS + 180);
}

function patchServePickerOverlay(m) {
  const page = document.querySelector('.match-page');
  if (!page) return false;
  const html = renderServePickerOverlay(m);
  const existing = page.querySelector('.serve-picker-layer');
  if (existing) existing.outerHTML = html;
  else page.insertAdjacentHTML('beforeend', html);
  syncMatchPageChrome();
  if (servePickerPhase === 'expand') {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => patchServePickerExpand(m));
    });
  }
  return true;
}

function mountSetPlayOverlayInPlace(m) {
  const page = document.querySelector('.match-page');
  if (!page) return false;
  if (document.querySelector('.serve-expand-shell:not(.serve-expand-shell--live)')) {
    return morphServePickerToLiveSetView(m);
  }
  document.querySelector('.serve-picker-layer')?.remove();
  if (page.querySelector('.set-play-glass')) return true;
  page.insertAdjacentHTML('beforeend', renderSetPlayOverlay(m));
  syncMatchPageChrome();
  ensureSetTimerRunning(m);
  updateSetPlayDOM(m);
  scheduleMatchFaceFit();
  return true;
}

function morphServePickerToLiveSetView(m) {
  const shell = document.querySelector('.serve-expand-shell');
  if (!shell || openMatchId !== m.id) return false;
  clearServeExpandInlineSize(shell);
  shell.classList.remove('serve-expand-shell--compact', 'serve-expand-shell--expanded', 'serve-expand-shell--confirm');
  shell.classList.add('serve-expand-shell--live', 'set-play-glass');
  shell.querySelector('.serve-expand-stage--picker')?.remove();
  const setStage = shell.querySelector('.serve-expand-stage--set');
  if (setStage) {
    setStage.classList.remove('serve-expand-stage', 'serve-expand-stage--set');
    setStage.removeAttribute('aria-hidden');
    const referee = isMatchRefereeMode(m);
    const readonly = !canScoreMatch(m);
    setStage.innerHTML = renderSetPlayOverlayBody(m, { readonly, showTitle: true, referee });
  }
  const layer = shell.closest('.overlay-layer');
  if (layer) layer.classList.remove('serve-picker-layer', 'serve-picker-layer--confirm', 'serve-picker-layer--expand');
  const closeBtn = shell.querySelector('.match-info-glass__close, .set-play-glass__back');
  if (!closeBtn) {
    shell.insertAdjacentHTML('afterbegin', `<button class="match-info-glass__close set-play-glass__back" data-action="close-set-play" type="button" aria-label="Wróć do meczu">${BACK_ICON}</button>`);
  } else {
    closeBtn.disabled = false;
    closeBtn.removeAttribute('aria-hidden');
    closeBtn.tabIndex = 0;
    closeBtn.dataset.action = 'close-set-play';
    closeBtn.classList.remove('set-play-glass__close--pending');
    closeBtn.classList.add('set-play-glass__back');
    closeBtn.setAttribute('aria-label', 'Wróć do meczu');
    closeBtn.innerHTML = BACK_ICON;
  }
  syncMatchAsideFromModel(m);
  updateMatchDetailLiveBadge(m);
  syncMatchPageChrome();
  ensureSetTimerRunning(m);
  updateSetPlayDOM(m);
  scheduleMatchFaceFit();
  return true;
}

function finalizeServeSide(matchId, side) {
  const m = matches.find(x => x.id === matchId);
  if (!m?.serveDuel && !servePickerPhase) return;
  beginLiveSettling(4000);
  const serveSec = getServeDuelElapsed(m);
  delete m.serveDuel;
  servePickerMatchId = null;
  sessionStorage.removeItem(SERVE_PICKER_KEY);
  releaseWakeLock();
  clearSetTimer();
  ensureLiveSet(m, { silent: true });
  m.liveSet.firstServer = side;
  m.liveSet.serveSec = serveSec;
  const n = m.liveSet.n;
  if (!m.sets) m.sets = [];
  if (!m.sets.find(s => s.n === n && s.status === 'live')) {
    m.sets.push({ n, scoreA: 0, scoreB: 0, status: 'live' });
  }
  startSetTimer(m, { silent: true });
  setPlayOpen = true;
  const hadExpandShell = !!document.querySelector('.serve-expand-shell--expanded, .serve-expand-shell:not(.serve-expand-shell--live)');
  clearServePickerTransition();
  if (openMatchId === m.id) {
    if (hadExpandShell) {
      if (!morphServePickerToLiveSetView(m)) mountSetPlayOverlayInPlace(m);
    } else {
      mountSetPlayOverlayInPlace(m);
    }
    updateMatchDetailLiveBadge(m);
    syncMatchAsideFromModel(m);
    syncMatchPageChrome();
  } else {
    render();
  }
  touchMatchUpdated(m);
  saveState({ immediatePush: true });
}

function confirmServeSide(m, side) {
  if (!m?.serveDuel || servePickerPhase) return;
  servePickerChosenSide = side;
  servePickerPhase = 'confirm';
  if (openMatchId === m.id) {
    if (!patchServePickerConfirm(side)) patchServePickerOverlay(m);
  } else {
    render();
  }
  clearTimeout(servePickerConfirmTimer);
  servePickerConfirmTimer = setTimeout(() => {
    servePickerPhase = 'expand';
    if (openMatchId === m.id) {
      if (!patchServePickerExpand(m)) patchServePickerOverlay(m);
    } else {
      render();
    }
    servePickerConfirmTimer = setTimeout(() => scheduleFinalizeAfterExpand(m.id, side), SERVE_EXPAND_MS);
  }, SERVE_CONFIRM_MS);
}

/** v322: losowanie strony serwującej — krótkie „przeskakiwanie” podświetlenia, potem zwykłe potwierdzenie. */
function drawServeSide(m) {
  if (!m?.serveDuel || servePickerPhase || serveDrawRunning) return;
  const side = Math.random() < 0.5 ? 'A' : 'B';
  const layer = document.querySelector('.serve-picker-layer');
  const choices = layer ? [...layer.querySelectorAll('.serve-picker__choice')] : [];
  if (choices.length !== 2) {
    confirmServeSide(m, side);
    return;
  }
  serveDrawRunning = true;
  layer.querySelector('.serve-picker__draw')?.setAttribute('disabled', '');
  choices.forEach(btn => btn.setAttribute('disabled', ''));
  // v323: bardzo szybkie przeskoki, losowa strona startowa i losowa liczba (ok. 2–3 s),
  // z lekkim zwolnieniem na końcu; ostatni przeskok ląduje na wylosowanej stronie.
  // Przebieg animacji nic nie zdradza — wynik i tak jest ustalony wyżej (50/50).
  const other = side === 'A' ? 'B' : 'A';
  const start = Math.random() < 0.5 ? side : other;
  let steps = 20 + Math.floor(Math.random() * 9); // 20–29 przeskoków ≈ 2,3–3 s
  // strona przy ostatnim przeskoku = start, jeśli liczba przeskoków nieparzysta
  if ((steps % 2 === 1) !== (start === side)) steps++;
  const delayFor = i => {
    const t = i / steps;
    return 45 + Math.round(t * t * t * 190); // 45 ms → ~235 ms pod koniec
  };
  let i = 0;
  const tick = () => {
    const current = i % 2 === 0 ? start : (start === 'A' ? 'B' : 'A');
    choices.forEach(btn => btn.classList.toggle('serve-picker__choice--drawing', btn.dataset.side === current));
    i++;
    if (i < steps) {
      setTimeout(tick, delayFor(i));
      return;
    }
    setTimeout(() => {
      choices.forEach(btn => btn.classList.remove('serve-picker__choice--drawing'));
      serveDrawRunning = false;
      confirmServeSide(m, side);
    }, 260);
  };
  tick();
}

function cancelServePicker(m) {
  if (!m?.serveDuel) return;
  clearServePickerTransition();
  delete m.serveDuel;
  servePickerMatchId = null;
  sessionStorage.removeItem(SERVE_PICKER_KEY);
  releaseWakeLock();
  clearSetTimer();
  syncMatchPhase(m);
  touchMatchUpdated(m);
  saveState({ immediatePush: true });
  setPlayOpen = false;
  render();
}

function commitLiveSet(m, auto = false, opts = {}) {
  m = matches.find(x => x.id === m.id) || m;
  if (!m.liveSet) return false;
  pauseLiveSet(m);
  const ls = m.liveSet;
  if (ls.scoreA === ls.scoreB) {
    appAlert('W secie nie może być remisu');
    return false;
  }
  if (ls.scoreA === 0 && ls.scoreB === 0 && !auto) {
    appAlert('Dodaj wynik seta przed zakończeniem');
    return false;
  }
  resolveMatchGuests(m);
  const playSec = getLiveSetElapsed(m) + (ls.serveSec || 0);
  const setData = {
    n: ls.n,
    scoreA: ls.scoreA,
    scoreB: ls.scoreB,
    durationSec: isMatchArchive(m) ? 0 : playSec,
    status: 'finished',
    firstServer: ls.firstServer || undefined,
  };
  if (ls.n === 1 && (ls.serveSec || 0) > 0) setData.serveSec = ls.serveSec;
  const prevRow = m.sets.find(s => s.n === ls.n);
  if (prevRow && typeof prevRow.pts === 'string' && !prevRow.pbpBad) {
    setData.pts = prevRow.pts;
    setData.ptt = prevRow.ptt;
  }
  const idx = m.sets.findIndex(s => s.n === ls.n);
  if (idx >= 0) m.sets[idx] = setData;
  else m.sets.push(setData);
  m.sets = (m.sets || []).filter(s => !(s.n === ls.n && s.status === 'live'));
  recalcMatchScores(m);
  delete m.liveSet;
  clearSetTimer();
  syncMatchPhase(m);
  ensureMatchClockRunning(m);
  touchMatchUpdated(m);
  if (!opts.skipSettling) beginLiveSettling(3000);
  saveState({ immediatePush: true });
  updateMatchBoardFromModel(m);
  updateSetListFromModel(m);
  notifyMatchSetFinished(m, setData);
  return ls.n;
}

function openFinishedSetDetail(setN, m) {
  m = m || (openMatchId ? matches.find(x => x.id === openMatchId) : null);
  if (isMatchRefereeMode(m)) {
    setPlayOpen = false;
    setDetailN = null;
    editSetN = null;
    return;
  }
  setPlayOpen = true;
  setDetailN = setN;
  editSetN = null;
}

async function finishLiveSet(m) {
  if (!m.liveSet) return;
  syncScoresFromSetForm(m);
  const ls = m.liveSet;
  if (ls.scoreA === ls.scoreB) {
    appAlert('Remis — set musi mieć zwycięzcę. Grajcie dalej!', 'info', 'Jeszcze nie koniec');
    return;
  }
  const setN = ls.n;
  if (isSetComplete(ls.scoreA, ls.scoreB, getMatchSetPoints(m))) {
    if (commitLiveSet(m, true)) {
      openFinishedSetDetail(setN, m);
      render();
    }
    return;
  }
  const ok = await showAppConfirm({
    title: 'Niepełny set',
    message: 'Wynik nie kończy seta według zasad badmintona. Zapisać niepełny set?',
    confirmLabel: 'Zapisz',
  });
  if (!ok) return;
  if (commitLiveSet(m, true)) {
    openFinishedSetDetail(setN, m);
    render();
  }
}

function syncScoresFromSetForm(m) {
  if (!m.liveSet) return;
  const root = getActiveSetPlayRoot();
  const inputA = root?.querySelector('#set-score-a') ?? document.getElementById('set-score-a');
  const inputB = root?.querySelector('#set-score-b') ?? document.getElementById('set-score-b');
  const modelA = m.liveSet.scoreA ?? 0;
  const modelB = m.liveSet.scoreB ?? 0;
  const domA = parseInt(inputA?.value, 10);
  const domB = parseInt(inputB?.value, 10);
  const aValid = !isNaN(domA) && domA >= 0;
  const bValid = !isNaN(domB) && domB >= 0;
  if (aValid && bValid) {
    // Nie nadpisuj wyniku z przycisków +/- zerami z nieaktualnego pola formularza
    if (domA + domB >= modelA + modelB) {
      m.liveSet.scoreA = domA;
      m.liveSet.scoreB = domB;
    }
  } else {
    if (aValid) m.liveSet.scoreA = domA;
    if (bValid) m.liveSet.scoreB = domB;
  }
  const row = m.sets?.find(s => s.n === m.liveSet.n);
  if (row) {
    row.scoreA = m.liveSet.scoreA;
    row.scoreB = m.liveSet.scoreB;
  }
}

function tryAutoFinishLiveSetIfComplete(m) {
  if (!m?.liveSet) return false;
  const { scoreA, scoreB } = m.liveSet;
  if (scoreA === scoreB || !isSetComplete(scoreA, scoreB, getMatchSetPoints(m))) return false;
  const setN = m.liveSet.n;
  if (!commitLiveSet(m, true)) return false;
  openFinishedSetDetail(setN, m);
  render();
  return true;
}

/** v361: kolejność punktów z przycisków +/− (pts = „ABBA…”, ptt = czas zegarem ściennym w 0,1 s od startu seta). */
function recordLivePoint(m, row, side, delta, before) {
  if (!row || row.pbpBad) return;
  if (delta > 0) {
    if (typeof row.pts !== 'string') {
      if (before.a + before.b !== 0) { row.pbpBad = true; return; }
      row.pts = '';
      row.ptt = [];
      row.pt0 = Date.now() - liveSetElapsedMs(m);
    }
    row.pts += side;
    row.ptt.push(Math.max(0, Math.round((Date.now() - row.pt0) / 100)));
  } else if (delta < 0 && typeof row.pts === 'string') {
    if (row.pts.endsWith(side)) {
      row.pts = row.pts.slice(0, -1);
      row.ptt.pop();
    } else {
      row.pbpBad = true;
    }
  }
}

function adjustLiveScore(m, side, delta) {
  if (!m.liveSet) return;
  const key = side === 'A' ? 'scoreA' : 'scoreB';
  const before = { a: m.liveSet.scoreA || 0, b: m.liveSet.scoreB || 0 };
  m.liveSet[key] = Math.max(0, (m.liveSet[key] || 0) + delta);
  const liveRow = m.sets?.find(s => s.n === m.liveSet.n);
  if (liveRow) {
    if (m.liveSet[key] !== (side === 'A' ? before.a : before.b)) recordLivePoint(m, liveRow, side, delta, before);
    liveRow.scoreA = m.liveSet.scoreA;
    liveRow.scoreB = m.liveSet.scoreB;
  }
  touchMatchUpdated(m);
  if (delta > 0 && tryAutoFinishLiveSetIfComplete(m)) return;
  saveState({ immediatePush: true });
  updateSetPlayDOM(m, { scoresOnly: true });
}

function renderSetClockControls(m, readonly = false) {
  if (readonly) return '';
  const ls = m.liveSet;
  if (!ls || ls.status === 'idle') return '';
  const paused = ls.status === 'paused';
  return `
    <div class="match-board__clock-ctl">
      ${paused
        ? `<button class="clock-ctl" data-action="resume-set-timer" type="button" aria-label="Wznów">${PLAY_ICON}</button>`
        : `<button class="clock-ctl" data-action="pause-set-timer" type="button" aria-label="Pauza">${PAUSE_ICON}</button>`}
    </div>`;
}

function updateMatchDetailLiveBadge(m) {
  const hero = document.querySelector('.match-detail__hero');
  if (!hero) return;
  const card = hero.querySelector('.match-hero');
  if (card) {
    // zmiana fazy (rozgrzewka → set → przerwa → koniec) = nowa karta: status, mały zegar i kolor w jednym miejscu
    if (card.dataset.phase !== getMatchHeroPhase(m)) {
      card.outerHTML = renderMatchHero(m, { editableTeams: canEditMatch(m) && m.teamA.length > 1, linkPlayers: isSpectatorReadOnly() && openMatchId === m.id });
    }
    return;
  }
  let el = hero.querySelector('.match-detail__live');
  const finished = m.status === 'finished' && !reopenMatchEdit;
  if (finished) {
    const html = `<div class="match-detail__live match-detail__live--finished">${renderFinishedBadge(true)}</div>`;
    if (el) {
      el.outerHTML = html;
    } else {
      const dateEl = hero.querySelector('.match-detail__date');
      if (dateEl) dateEl.insertAdjacentHTML('afterend', html);
    }
    return;
  }
  if (el && isMatchLiveActive(m) && !reopenMatchEdit) {
    el.className = 'match-detail__live';
    el.innerHTML = renderMatchStatusBadge(m, true);
  } else if (el && !isMatchLiveActive(m)) {
    el.remove();
  }
}

function updateMatchDetailWinner(m) {
  const aside = document.querySelector('.match-page__aside');
  if (!aside) return;
  const existing = aside.querySelector('.match-detail__winner');
  if (reopenMatchEdit || m.status !== 'finished') {
    existing?.remove();
    aside.querySelectorAll('.match-actions__rotation').forEach(el => {
      if (!el.closest('.match-actions')) el.remove();
    });
    return;
  }
  if (m.result !== 'win' && m.result !== 'draw') return;
  if (!existing) {
    const statsLink = aside.querySelector('.match-detail__stats-link');
    const html = renderWinnerBlock(m);
    if (statsLink) statsLink.insertAdjacentHTML('beforebegin', html);
  }
  aside.querySelectorAll('.match-actions__rotation').forEach(el => el.remove());
}

function updateMatchBoardFromModel(m) {
  const hero = document.querySelector('.match-detail__hero .match-hero');
  if (hero) {
    const live = isMatchLiveActive(m) && !isMatchEditMode(m);
    const ls = live && hasActiveLiveSet(m) && m.liveSet ? m.liveSet : null;
    const finished = m.status === 'finished' && !isMatchEditMode(m);
    const winSide = finished && m.scoreA !== m.scoreB ? (m.scoreA > m.scoreB ? 'A' : 'B') : null;
    ['A', 'B'].forEach(side => {
      const setsEl = hero.querySelector(`[data-hero-sets="${side}"]`);
      if (setsEl) setsEl.textContent = side === 'A' ? m.scoreA : m.scoreB;
      const ptsEl = hero.querySelector(`[data-hero-pts="${side}"]`);
      if (ptsEl) {
        ptsEl.textContent = ls ? (side === 'A' ? ls.scoreA : ls.scoreB) ?? 0 : '';
        ptsEl.classList.toggle('match-hero__pts--off', !ls);
      }
      const rowEl = hero.querySelector(`.match-board__side--${side.toLowerCase()}`);
      rowEl?.classList.toggle('match-hero__row--win', winSide === side);
      rowEl?.classList.toggle('match-hero__row--lose', !!winSide && winSide !== side);
    });
    hero.dataset.phase = getMatchHeroPhase(m);
    return;
  }
  const scoreEl = document.querySelector('.match-board--lg .match-board__score');
  if (!scoreEl) return;
  const live = isMatchLiveActive(m) && !isMatchEditMode(m);
  const phase = live ? getMatchPhase(m) : null;
  scoreEl.innerHTML = renderScore(m.scoreA, m.scoreB, phase === 'live');
}

function getMatchSetListRows(m) {
  m = persistScrubbedMatch(m);
  let sets = [...(m.sets || [])];
  if (m.liveSet && hasActiveLiveSet(m) && !sets.some(s => s.n === m.liveSet.n)) {
    sets.push({
      n: m.liveSet.n,
      scoreA: m.liveSet.scoreA ?? 0,
      scoreB: m.liveSet.scoreB ?? 0,
      status: 'live',
      firstServer: m.liveSet.firstServer,
    });
  }
  return sets.filter(s => s.status !== 'live' || (m.liveSet && s.n === m.liveSet.n));
}

function updateSetListFromModel(m) {
  const list = document.querySelector('.match-page .set-list');
  if (!list) return;
  m = persistScrubbedMatch(m);
  const displaySets = getMatchSetListRows(m);
  list.innerHTML = displaySets.length
    ? displaySets.map(s => renderSetRow(m, s)).join('')
    : renderEmptySetList(m);
}

function refreshMatchFaceAvatars(m) {
  const board = document.querySelector('.match-board--lg');
  if (!board) return;
  ['A', 'B'].forEach(side => {
    const sideEl = board.querySelector(`.match-board__side--${side.toLowerCase()}`);
    if (!sideEl) return;
    const avatars = sideEl.querySelector('.match-card__avatars');
    if (avatars) avatars.outerHTML = renderSideAvatars(m, side, 'avatar-sm');
  });
}

function refreshSetPlayAvatars(m) {
  document.querySelectorAll('.set-play__side').forEach(sideEl => {
    const side = sideEl.classList.contains('set-play__side--a') ? 'A' : 'B';
    const wrap = sideEl.querySelector('.set-play__avatar-wrap');
    if (!wrap) return;
    const avatars = wrap.querySelector('.match-card__avatars');
    const avHtml = renderSideAvatars(m, side, 'avatar-sm');
    if (avatars) avatars.outerHTML = avHtml;
  });
}

function softUpdatePlayerDetail(playerId) {
  const player = getPlayer(playerId);
  if (!player) {
    openPlayerId = null;
    render();
    return;
  }
  const fullStats = computePlayerStats(playerId, getStatsSeasonMatches());
  const stats = pickParticipantStatsBucket(fullStats, statsFormatView);
  const pointsLabel = statsFormatView === 'singles' ? 'Punkty w singlu'
    : statsFormatView === 'doubles' ? 'Punkty w deblu' : 'Punkty łącznie';
  const timeLabel = statsFormatView === 'singles' ? 'Czas w singlu'
    : statsFormatView === 'doubles' ? 'Czas w deblu' : 'Łączny czas gry';
  const statMap = {
    'Rozegrane mecze': stats.matchesPlayed,
    'Wygrane mecze': stats.matchesWon,
    'Rozegrane sety': stats.setsPlayed,
    'Wygrane sety': stats.setsWon,
    'Skuteczność meczów': stats.matchWinRate != null ? `${stats.matchWinRate}%` : undefined,
    'Skuteczność setów': stats.setWinRate != null ? `${stats.setWinRate}%` : undefined,
    'Punkty łącznie': stats.totalPoints,
    'Punkty w singlu': stats.totalPoints,
    'Punkty w deblu': stats.totalPoints,
    [pointsLabel]: stats.totalPoints,
    'Remisy': stats.matchesDrawn,
    'Średnio punktów w secie': stats.avgPointsPerSet,
    'Tempo (pkt/min)': stats.tempo,
    'Wygrane na przewagi': stats.marginSets,
    'Najwyższa przewaga': stats.maxMargin > 0 ? stats.maxMargin : undefined,
    'Średnia przewaga': stats.avgMargin,
    'Sety wygrane z pierwszym serwisem': stats.serveWins,
    'Sety wygrane bez pierwszego serwisu': stats.serveWinsNoShuttle,
    'Łączny czas gry': formatDuration(stats.totalPlaySec),
    'Czas w singlu': formatDuration(stats.totalPlaySec),
    'Czas w deblu': formatDuration(stats.totalPlaySec),
    [timeLabel]: formatDuration(stats.totalPlaySec),
  };
  document.querySelectorAll('.player-stat-row').forEach(row => {
    const label = row.querySelector('.player-stat-row__label-text')?.textContent
      || row.querySelector('.player-stat-row__label')?.textContent;
    const valEl = row.querySelector('.player-stat-row__value');
    if (label && valEl && statMap[label] !== undefined) valEl.textContent = statMap[label];
  });
  const nameEl = document.querySelector('.player-detail__name');
  if (nameEl) nameEl.textContent = player.displayName;
}

function renderRegisteredPlayerCard(p, wins) {
  const liveMatch = getPlayerLiveMatch(p.id);
  const avatarUrl = getPlayerAvatarUrl(p.id);
  return `
    <button class="player-card player-card--btn${p.id === userSession.playerId ? ' player-card--me' : ''}" data-action="open-player" data-player-id="${p.id}" type="button">
      ${renderAvatarHtml(p.displayName, avatarUrl, 'player-card__avatar')}
      <div class="player-card__name">${escAttr(p.displayName)}</div>
      ${formatWinsRecord(wins[p.id] || 0)}
      ${renderEntityLiveLink(liveMatch)}
    </button>`;
}

function renderGuestRosterCard(p, wins) {
  const liveMatch = getPlayerLiveMatch(p.id);
  const avatarUrl = getPlayerAvatarUrl(p.id);
  const winCount = wins[p.id] || 0;
  return `
    <button class="player-card player-card--btn player-card--guest-tile" data-action="open-player" data-player-id="${p.id}" type="button">
      ${renderAvatarHtml(p.displayName, avatarUrl, 'player-card__avatar player-card__avatar--guest')}
      <div class="player-card__name">${escAttr(p.displayName)}</div>
      ${formatWinsRecord(winCount)}
      ${liveMatch ? renderEntityLiveLink(liveMatch) : '<span class="player-card__badge">Gość</span>'}
    </button>`;
}

function renderTeamCardButton(t, teamWins) {
  const liveMatch = getTeamLiveMatch(t.id);
  const { title, subtitle } = getTeamDisplayLines(t);
  return `
    <button class="player-card player-card--btn" data-action="open-team" data-team-id="${t.id}" type="button">
      ${renderTeamEntityAvatar(t, 'player-card__avatar', { border: 'plain' })}
      <div class="player-card__name">${escAttr(title)}</div>
      ${subtitle ? `<div class="player-card__record player-card__members">${escAttr(subtitle)}</div>` : ''}
      ${formatWinsRecord(teamWins[t.id] || 0)}
      ${renderEntityLiveLink(liveMatch)}
    </button>`;
}

function softUpdateTeamsTab() {
  const teamWins = computeTeamWins();
  const grid = document.querySelector('.players-page .player-grid');
  if (!grid) return;
  grid.innerHTML = teams.length
    ? teams.map(t => renderTeamCardButton(t, teamWins)).join('')
    : '';
}

function softUpdatePlayersTab() {
  if (openTeamId || newTeamOpen) return;
  if (playersRosterTab === 'teams') {
    softUpdateTeamsTab();
    return;
  }
  const wins = computeWins();
  const registeredGrid = document.querySelector('.content > .player-grid');
  if (registeredGrid) {
    const registered = players.filter(p => !p.isGuest);
    registeredGrid.innerHTML = registered.length ? registered.map(p => renderRegisteredPlayerCard(p, wins)).join('') : '';
  }
  const guestGrid = document.querySelector('.players-guest-section .player-grid');
  if (guestGrid) {
    const guests = players.filter(p => p.isGuest);
    guestGrid.innerHTML = guests.length ? guests.map(p => renderGuestRosterCard(p, wins)).join('') : '';
  }
}

function captureMatchSyncSnapshot() {
  if (!openMatchId) return null;
  const m = matches.find(x => x.id === openMatchId);
  if (!m) return null;
  return {
    liveSetN: m.liveSet?.n ?? null,
    serveDuel: isServeDuelActive(m),
    matchStatus: m.status,
    setPlayOpen,
    setDetailN,
    editSetN,
  };
}

function reconcileRemoteMatchView(before, m) {
  if (!before || !m) return {};
  const liveSetEnded = before.liveSetN != null && !m.liveSet;
  const liveSetReplaced = before.liveSetN != null && m.liveSet && before.liveSetN !== m.liveSet.n;
  const serveDuelEndedWithSet = before.serveDuel && !isServeDuelActive(m) && !!m.liveSet;
  const serveFlowCanceled = before.serveDuel && !isServeDuelActive(m) && !m.liveSet;
  const matchFinished = before.matchStatus === 'active' && m.status === 'finished';
  const liveSetStarted = hasActiveLiveSet(m) && (
    serveDuelEndedWithSet ||
    before.liveSetN == null ||
    before.liveSetN !== m.liveSet.n
  );
  const serveDuelStarted = !before.serveDuel && isServeDuelActive(m);
  // v392: nowy set z innego telefonu otwiera widok seta u każdego, kto ma ten mecz na ekranie (także z podsumowania poprzedniego seta)
  const endedSetN = liveSetEnded && !matchFinished && before.setPlayOpen && !before.editSetN
    && (m.sets || []).some(s => s.n === before.liveSetN && s.status === 'finished') ? before.liveSetN : null;
  return {
    closeSetPlay: liveSetEnded || serveFlowCanceled || matchFinished,
    mountSetPlay: liveSetStarted && !before.editSetN && !reopenMatchEdit,
    endedSetN,
    liveSetStarted,
    serveDuelStarted,
    liveSetEnded: liveSetEnded || serveFlowCanceled || matchFinished,
    matchFinished,
  };
}

function resetOpenMatchLiveSession() {
  clearServePickerTransition();
  liveSettlingUntil = 0;
  servePickerMatchId = null;
  sessionStorage.removeItem(SERVE_PICKER_KEY);
  releaseWakeLock();
}

function isLiveSetPlayOverlayOpen(m) {
  return openMatchId === m?.id && setPlayOpen && !!m?.liveSet
    && !!document.querySelector('.match-page .set-play-glass');
}

function isScoreOnlyRemoteSync(hints = {}) {
  return !hints.liveSetStarted && !hints.liveSetEnded && !hints.serveDuelStarted
    && !hints.closeSetPlay && !hints.mountSetPlay && !hints.matchFinished;
}

function ensureLiveSetRowInList(m) {
  if (!m?.liveSet) return;
  if (document.querySelector(`.set-row--live[data-set-n="${m.liveSet.n}"]`)) return;
  updateSetListFromModel(m);
}

function minimalLiveOverlaySoftUpdate(m, remoteHints = {}) {
  if (!isLiveSetPlayOverlayOpen(m) || !isScoreOnlyRemoteSync(remoteHints)) return false;
  updateLiveScoresDOM(m);
  updateSetPlayDOM(m, { scoresOnly: true });
  updateMatchClockDOM(m);
  return true;
}

function getRefereeDisplayName(m) {
  if (m.refereePlayerId) {
    return getPlayer(m.refereePlayerId)?.displayName || 'Sędzia';
  }
  if (m.refereeGuest) return m.refereeGuestName?.trim() || 'gość';
  return '';
}

function snapshotRefereeRecord(m) {
  if (!m) return null;
  if (m.refereeRecord?.displayName) return m.refereeRecord;
  if (!m.refereePlayerId && !m.refereeGuest) return null;
  const displayName = getRefereeDisplayName(m);
  if (!displayName) return null;
  return {
    playerId: m.refereePlayerId ?? null,
    guestName: m.refereeGuest ? (m.refereeGuestName?.trim() || 'gość') : null,
    displayName,
  };
}

function getRecordedRefereeDisplayName(m) {
  if (!m) return '';
  if (m.refereeRecord?.displayName) return m.refereeRecord.displayName;
  if (m.status === 'finished' && (m.refereePlayerId || m.refereeGuest)) {
    if (m.refereePlayerId) return getPlayer(m.refereePlayerId)?.displayName || 'Sędzia';
    if (m.refereeGuest) return m.refereeGuestName?.trim() || 'gość';
  }
  return '';
}

function renderMatchRefereeChip(m) {
  if (isMatchRefereeMode(m)) {
    const me = m.refereePlayerId ? (getPlayer(m.refereePlayerId)?.displayName || '') : (getRefereeSession()?.displayName?.trim() || m.refereeGuestName?.trim() || '');
    const canResign = isMatchActive(m) && !isMatchEditMode(m);
    return `<p class="match-referee-chip">${me ? `Sędziujesz jako <strong>${escAttr(me)}</strong>` : 'Tryb sędziego'}${canResign ? ' <button class="match-referee-chip__revoke" data-action="resign-referee" type="button">Zrezygnuj</button>' : ''}</p>`;
  }
  const recorded = getRecordedRefereeDisplayName(m);
  if (m.status === 'finished' && recorded) {
    return `<p class="match-referee-chip">Sędzia: <strong>${escAttr(recorded)}</strong></p>`;
  }
  if (!hasActiveReferee(m)) return '';
  const name = getRefereeDisplayName(m);
  if (!name) return '';
  const canRevoke = canEditMatch(m) && isMatchActive(m) && (isMatchParticipant(m) || isAppAdmin());
  return `<p class="match-referee-chip">Sędzia: <strong>${escAttr(name)}</strong>${canRevoke ? ' <button class="match-referee-chip__revoke" data-action="revoke-referee" type="button">Usuń</button>' : ''}</p>`;
}

/** v334: grający (twórca, admin) mogą odebrać sędziowanie — telefon sędziego wychodzi z trybu sędziego. */
function revokeRefereeRole(m) {
  if (!m || !canEditMatch(m) || !hasActiveReferee(m)) return;
  breakLivePointLog(m);
  m.refereePlayerId = null;
  m.refereeGuest = false;
  m.refereeGuestName = null;
  m.refereeRequestPlayerId = null;
  m.refereeRevokedAt = Date.now();
  m.refereeToken = newRefereeToken();
  touchMatchUpdated(m);
  saveState({ immediatePush: true });
  showToast('Sędzia usunięty', 'info');
  render();
}

function renderMatchInviteRow(m) {
  if (isMatchRefereeMode(m)) return '';
  const active = isMatchActive(m) && !isMatchEditMode(m);
  const spectatorOnMatch = isSpectatorReadOnly() && openMatchId === m.id;
  if (!active && !hasActiveReferee(m)) return '';
  const showWatch = canEditMatch(m) || (spectatorOnMatch && active);
  const showRefereeInvite = isMatchParticipant(m) && !hasActiveReferee(m) && active;
  const canRequestRef = userSession.loggedIn && hasAuthAccount()
    && !isMatchParticipant(m) && !isMatchCreator(m) && !isMatchRefereeMode(m)
    && !hasActiveReferee(m) && isMatchLiveActive(m) && !hasFreshRefereeRequest(m);
  const showRefereeRequest = canRequestRef;
  if (!showWatch && !showRefereeInvite && !showRefereeRequest) return '';

  const solo = [showWatch, showRefereeInvite, showRefereeRequest].filter(Boolean).length === 1;

  return `
    <div class="match-invite-row${solo ? ' match-invite-row--solo' : ''}">
      ${showWatch ? `
      <button class="match-invite-row__btn match-invite-row__btn--watch" data-action="share-watch-invite" type="button">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>
        Zaproś do kibicowania
      </button>` : ''}
      ${showRefereeInvite ? `
      <button class="match-invite-row__btn match-invite-row__btn--referee" data-action="share-referee-invite" type="button">
        ${WHISTLE_ICON}
        Zaproś do sędziowania
      </button>` : ''}
      ${showRefereeRequest ? `
      <button class="match-invite-row__btn match-invite-row__btn--referee" data-action="request-referee" type="button">
        ${WHISTLE_ICON}
        Poproś o sędziowanie
      </button>` : ''}
    </div>`;
}

function renderMatchResumeBtn(m) {
  const editing = isMatchEditMode(m);
  const active = isMatchActive(m);
  const editable = canEditMatch(m);
  const referee = canRefereeControlMatch(m);
  const hasOngoingSet = hasActiveLiveSet(m);
  if (!hasOngoingSet) return '';
  if ((active || editing) && editable) {
    return `<button class="btn btn--primary btn--full match-actions__resume" data-action="resume-set-play" type="button">Wróć do seta na żywo</button>`;
  }
  if (active && referee) {
    return `<button class="btn btn--primary btn--full match-actions__resume match-actions__resume--referee" data-action="resume-set-play" type="button">Wróć do seta (sędzia)</button>`;
  }
  if (active && !editable) {
    return `<button class="btn btn--secondary btn--full match-actions__resume" data-action="resume-set-play" type="button">Oglądaj set na żywo</button>`;
  }
  return '';
}

/**
 * v322: w podsumowaniu ostatniego zakończonego seta — przycisk „Rozpocznij set N+1”,
 * żeby nie trzeba było wracać do meczu i szukać „Rozegraj set”.
 */
function canStartNextSetFromDetail(m, set) {
  if (!m || !set || set.status === 'live') return false;
  if (!isMatchActive(m) || isMatchArchive(m) || isMatchEditMode(m) || reopenMatchEdit) return false;
  if (!(canEditMatch(m) || canRefereeControlMatch(m))) return false;
  if (hasActiveLiveSet(m) || isServeDuelActive(m)) return false;
  const lastN = Math.max(0, ...(m.sets || []).filter(s => s.status !== 'live').map(s => s.n));
  return set.n === lastN;
}

function renderMatchActionsHtml(m) {
  const editing = isMatchEditMode(m);
  const active = isMatchActive(m);
  const editable = canEditMatch(m);
  const refereeCtl = canRefereeControlMatch(m);
  const refereeLive = canRefereeScore(m);
  const archive = isMatchArchive(m);
  const duelActive = isServeDuelActive(m);
  const hasOngoingSet = hasActiveLiveSet(m);
  const canPlaySet = (editable || refereeCtl) && (active || editing) && !hasOngoingSet && !duelActive;
  const duelBlocksPlay = (editable || refereeCtl) && (active || editing) && !hasOngoingSet && duelActive;
  const canEnd = (editable || refereeCtl) && canEndMatch(m);
  const nextSetN = Math.max(0, ...(m.sets || []).map(s => s.n || 0)) + 1;
  const playSetLabel = reopenMatchEdit ? 'Dodaj set' : `Rozpocznij set ${nextSetN}`;
  const endLabel = archive || editing ? 'Zapisz mecz' : 'Zakończ mecz';
  const endBtn = cls => `<button class="btn ${cls} match-actions__end${canEnd ? '' : ' btn--disabled'}" data-action="end-match" type="button"${canEnd ? '' : ' disabled'}>${archive || editing ? '' : FINISH_FLAG_ICON}<span>${endLabel}</span></button>`;
  const rotation = renderRosterRotationBtn(m);
  const pair = cls => `<div class="match-actions__pair${rotation ? '' : ' match-actions__pair--single'}">${rotation}${endBtn(cls)}</div>`;

  if ((active || editing) && editable) {
    return `
              <div class="match-actions">
                ${canPlaySet ? `<button class="btn btn--primary btn--full match-actions__main" data-action="play-set" type="button">${playSetLabel}</button>` : ''}
                ${duelBlocksPlay ? `<button class="btn btn--primary btn--full btn--disabled match-actions__main" type="button" disabled>${playSetLabel}</button>` : ''}
                ${pair('btn--end-match')}
                ${editing ? `<button class="set-play__cancel" data-action="cancel-match-edit" type="button" aria-label="Anuluj zmiany">${CANCEL_SET_ICON} Anuluj zmiany</button>` : ''}
              </div>`;
  }
  if ((active || editing) && refereeCtl && !editable) {
    return `
              <div class="match-actions match-actions--referee">
                ${canPlaySet ? `<button class="btn btn--primary btn--full match-actions__main" data-action="play-set" type="button">${playSetLabel}</button>` : ''}
                ${duelBlocksPlay ? `<button class="btn btn--primary btn--full btn--disabled match-actions__main" type="button" disabled>${playSetLabel}</button>` : ''}
                ${pair('btn--end-match')}
              </div>`;
  }
  if (active && !editable && duelActive) {
    return `
              <div class="match-actions">
                ${duelBlocksPlay ? `<button class="btn btn--primary btn--full btn--disabled" type="button" disabled>${playSetLabel}</button>` : ''}
              </div>`;
  }
  return '';
}

function syncMatchAsideFromModel(m) {
  if (openMatchId !== m.id) return;
  updateSetListFromModel(m);
  updateMatchActionsFromModel(m);
  updateMatchInviteFromModel(m);
  updateMatchRefereeChipFromModel(m);
}

function updateMatchInviteFromModel(m) {
  const aside = document.querySelector('.match-page__aside');
  if (!aside) return;
  const html = renderMatchInviteRow(m);
  const existing = aside.querySelector('.match-invite-row');
  if (!html) {
    existing?.remove();
    return;
  }
  if (existing) existing.outerHTML = html;
  else aside.insertAdjacentHTML('beforeend', html);
}

function updateMatchRefereeChipFromModel(m) {
  const hero = document.querySelector('.match-detail__hero');
  if (!hero) return;
  const html = renderMatchRefereeChip(m);
  const existing = hero.querySelector('.match-referee-chip');
  if (!html) {
    existing?.remove();
    return;
  }
  if (existing) existing.outerHTML = html;
  else {
    const anchor = hero.querySelector('.match-detail__live')
      || hero.querySelector('.match-detail__archive-tag')
      || hero.querySelector('.match-detail__date');
    if (anchor) anchor.insertAdjacentHTML('afterend', html);
  }
}

function updateMatchResumeBtn(m) {
  const aside = document.querySelector('.match-page__aside');
  if (!aside) return;
  const html = renderMatchResumeBtn(m);
  const existing = aside.querySelector('.match-actions__resume');
  if (!html) {
    existing?.remove();
    return;
  }
  if (existing) existing.outerHTML = html;
  else {
    const setList = aside.querySelector('.set-list');
    if (setList) setList.insertAdjacentHTML('afterend', html);
    else aside.insertAdjacentHTML('afterbegin', html);
  }
}

function updateMatchActionsFromModel(m) {
  updateMatchResumeBtn(m);
  const aside = document.querySelector('.match-page__aside');
  if (!aside) return;
  const html = renderMatchActionsHtml(m);
  const actions = aside.querySelector('.match-actions');
  if (!html) {
    actions?.remove();
    return;
  }
  if (actions) actions.outerHTML = html;
  else {
    const statsLink = aside.querySelector('.match-detail__stats-link');
    if (statsLink) statsLink.insertAdjacentHTML('beforebegin', html);
    else aside.insertAdjacentHTML('beforeend', html);
  }
}

function dismissAllMatchOverlays() {
  resetOpenMatchLiveSession();
  setPlayOpen = false;
  editSetN = null;
  setDetailN = null;
  clearSetTimer();
  document.querySelectorAll('.match-page .overlay-layer').forEach(el => {
    if (el.classList.contains('roster-rotation-layer')) return;
    el.remove();
  });
  syncMatchPageChrome();
  ensureRosterRotationOverlay();
}

function syncMatchPageChrome() {
  const page = document.querySelector('.match-page');
  const m = openMatchId ? matches.find(x => x.id === openMatchId) : null;
  const servePickerOpen = !!(m && canShowServePicker(m));
  const rotationOpen = rosterRotationOpen && Number(rosterRotationSourceMatchId) === Number(openMatchId);
  if (page) page.classList.toggle('match-page--info-open', !!(setPlayOpen || matchInfoOpen || servePickerOpen || rotationOpen));
  syncOrientationLayout();
  updateAppChrome();
}

function isServePickerTransitioning() {
  return !!servePickerPhase || isLiveSettling();
}

function matchDetailHasLiveOverlay() {
  return !!(document.querySelector('.match-page .set-play-glass')
    || document.querySelector('.serve-expand-shell')
    || document.querySelector('.serve-picker-layer'));
}

function shouldAvoidMatchDetailRender() {
  if (openMatchId && isServePickerTransitioning()) return true;
  if (document.querySelector('.serve-expand-shell:not(.serve-expand-shell--live)')) return true;
  return matchDetailHasLiveOverlay();
}

function softUpdateMatchDetail(m, remoteHints = {}) {
  m = persistScrubbedMatch(m);
  const transitioning = isServePickerTransitioning() && openMatchId === m.id;
  const serveActive = openMatchId === m.id && isServePickerActive(m);

  if (!transitioning && !serveActive && openMatchId === m.id && !m.liveSet && setPlayOpen && !setDetailN && !editSetN && !isRosterRotationFormOpen()) {
    dismissAllMatchOverlays();
  } else if (remoteHints.closeSetPlay && openMatchId === m.id && !isRosterRotationFormOpen()) {
    resetOpenMatchLiveSession();
    dismissAllMatchOverlays();
  }

  if (remoteHints.liveSetEnded && openMatchId === m.id && !isRosterRotationFormOpen()) {
    resetOpenMatchLiveSession();
    dismissAllMatchOverlays();
    // v392: jak na telefonie liczącym — po secie podsumowanie seta
    if (remoteHints.endedSetN != null && !isMatchRefereeMode(m) && !shouldAvoidMatchDetailRender()) {
      openFinishedSetDetail(remoteHints.endedSetN, m);
      render();
      return;
    }
    syncMatchAsideFromModel(m);
    updateMatchDetailLiveBadge(m);
    updateMatchDetailWinner(m);
    updateMatchBoardFromModel(m);
    return;
  }

  if (minimalLiveOverlaySoftUpdate(m, remoteHints)) return;

  if (remoteHints.mountSetPlay && openMatchId === m.id && hasActiveLiveSet(m) && setDetailN != null
      && !isRosterRotationFormOpen() && !isServePickerTransitioning()
      && !document.querySelector('.serve-expand-shell, .serve-picker-layer')) {
    setDetailN = null;
    editSetN = null;
    setPlayOpen = true;
    if (m.liveSet?.status === 'running') ensureSetTimerRunning(m);
    render();
    return;
  }

  if ((remoteHints.liveSetStarted || remoteHints.serveDuelStarted) && openMatchId === m.id) {
    if (remoteHints.liveSetStarted && isLiveSetPlayOverlayOpen(m)) {
      ensureLiveSetRowInList(m);
      if (m.liveSet?.status === 'running') ensureSetTimerRunning(m);
      updateSetPlayDOM(m);
      updateMatchDetailLiveBadge(m);
      return;
    }
    syncMatchAsideFromModel(m);
    updateMatchDetailLiveBadge(m);
    if (isServeDuelActive(m)) ensureLivePhaseTimer(m);
    else if (hasActiveLiveSet(m) && m.liveSet?.status === 'running') ensureSetTimerRunning(m);
    if (isMatchRefereeMode(m)) {
      const changed = ensureRefereeLiveUi(m);
      if (changed && isServeDuelActive(m) && !document.querySelector('.serve-picker-layer') && !shouldAvoidMatchDetailRender()) {
        if (!patchServePickerOverlay(m)) render();
        return;
      }
    }
  }

  if (isServeDuelActive(m) && isMatchRefereeMode(m) && servePickerMatchId === m.id
      && !servePickerPhase && !isLiveSettling() && !document.querySelector('.serve-picker-layer')
      && openMatchId === m.id && !shouldAvoidMatchDetailRender()) {
    if (!patchServePickerOverlay(m)) render();
    return;
  }

  if (m.liveSet && servePickerMatchId === m.id && !servePickerPhase && !isLiveSettling()
      && !document.querySelector('.serve-picker-layer') && !isServeDuelActive(m)) {
    servePickerMatchId = null;
    sessionStorage.removeItem(SERVE_PICKER_KEY);
    releaseWakeLock();
  }

  if (transitioning) {
    if (openMatchId === m.id) syncMatchAsideFromModel(m);
    updateMatchDetailLiveBadge(m);
    return;
  }

  updateMatchClockDOM(m);
  updateMatchDetailLiveBadge(m);
  updateMatchDetailWinner(m);
  updateMatchBoardFromModel(m);
  refreshMatchFaceAvatars(m);
  syncMatchAsideFromModel(m);

  if (setPlayOpen && !setDetailN && !editSetN && m.liveSet) {
    if (!document.querySelector('.set-play-glass') && !shouldAvoidMatchDetailRender()) {
      mountSetPlayOverlayInPlace(m);
    }
    if (m.liveSet.status === 'running') ensureSetTimerRunning(m);
    updateSetPlayDOM(m);
    refreshSetPlayAvatars(m);
  } else if (remoteHints.mountSetPlay && hasActiveLiveSet(m) && !shouldAvoidMatchDetailRender()) {
    setPlayOpen = true;
    mountSetPlayOverlayInPlace(m);
    syncMatchAsideFromModel(m);
  }

  if (matchInfoOpen) updateLiveTimingDOM(m);
  if (openMatchId === m.id && m.liveSet) updateLiveScoresDOM(m);
  if (openMatchId === m.id) updateMatchBoardFromModel(m);
  ensureRosterRotationOverlay();
}

function countActiveMatchFilters() {
  let n = 0;
  if (matchFilters.dateFrom || matchFilters.dateTo) n++;
  if (matchFilters.participantIds.length) n++;
  if (matchFilters.drawsOnly) n++;
  else if (matchFilters.winnerIds.length) n++;
  if (matchFilters.format !== 'all') n++;
  return n;
}

function hasActiveMatchFilters() {
  return countActiveMatchFilters() > 0;
}

function resetMatchFilters() {
  matchFilters = normalizeMatchFilters();
}

function matchPassesFilters(m) {
  const f = matchFilters;
  if (f.dateFrom && m.date < f.dateFrom) return false;
  if (f.dateTo && m.date > f.dateTo) return false;
  if (f.participantIds.length && !filterPlayerIdsOverlap(f.participantIds, getMatchPlayerIds(m))) return false;
  if (!matchPassesFormatFilter(m, f.format)) return false;
  if (f.drawsOnly) {
    const em = ensureMatchResultFields(m);
    return em.status === 'finished' && em.result === 'draw';
  }
  if (f.winnerIds.length && m.status !== 'active') {
    const em = ensureMatchResultFields(m);
    if (em.status !== 'finished' || em.result !== 'win') return false;
    const winners = getWinningTeamIds(em);
    if (!winners || !filterPlayerIdsOverlap(f.winnerIds, winners)) return false;
  }
  return true;
}

/** Data meczu (YYYY-MM-DD) + moment utworzenia → najnowsze na górze, niezależnie od kolejności w tablicy po merge z chmury. */
function compareMatchesNewestFirst(a, b) {
  const da = String(a?.date || '');
  const db = String(b?.date || '');
  if (da !== db) return da < db ? 1 : -1;
  const ta = a?.createdAt || a?.firstSetStartedAt || 0;
  const tb = b?.createdAt || b?.firstSetStartedAt || 0;
  if (ta !== tb) return tb - ta;
  return (b?.id || 0) - (a?.id || 0);
}

function getMatchesListForDisplay() {
  // v327: lista meczów w wybranym sezonie (mecz grywalny na żywo widać zawsze)
  const season = getActiveStatsSeason();
  const inSeason = m => season === 'all' || matchSeasonYear(m) === season || isMatchPlayableLive(m);
  const list = matches.filter(m => inSeason(m) && (!hasActiveMatchFilters() || matchPassesFilters(m)));
  return list.sort(compareMatchesNewestFirst);
}

/** v371: filtr osób — pole ze zdjęciami, wybór w oknie z kafelkami. historyKey pusty = lista meczów. */
function renderFilterPlayerField({ historyKey = '', role, label, selectedIds, disabled = false }) {
  return `
    <div class="match-filters__field">
      <span class="match-filters__label">${label}</span>
      <button type="button" class="dropdown-picker__trigger match-filters__people" data-action="filter-open-picker" data-history-key="${historyKey}" data-filter-role="${role}" data-filter-label="${escAttr(label)}" aria-haspopup="dialog"${disabled ? ' disabled' : ''}>
        <span class="dropdown-picker__value">${renderMatchFilterTriggerContent(selectedIds)}</span>
        <span class="dropdown-picker__chevron">${PICKER_CHEVRON}</span>
      </button>
    </div>`;
}

/** Otwarte okno filtra: { historyKey, role, label }. */
let filterPicker = null;

function getFilterPickerContext() {
  const { historyKey, role } = filterPicker;
  const meta = historyKey ? entityHistoryMeta[historyKey] : null;
  const filters = historyKey ? getEntityHistoryState(historyKey).filters : matchFilters;
  const ids = filters[{ participant: 'participantIds', winner: 'winnerIds', partner: 'partnerIds', opponent: 'opponentIds' }[role]];
  // uczestnik w historii drużyny i konfrontacji: ich własny skład jest zawsze zaznaczony
  const locked = role === 'participant' ? normalizeFilterPlayerIds(resolveEntityHistoryLockedIds(meta)).map(Number) : [];
  const self = role === 'partner' || role === 'opponent' ? Number(meta?.playerId) : null;
  return { filters, ids, locked, self };
}

function renderFilterPickerFooter() {
  const { ids } = getFilterPickerContext();
  return `<div class="pick-dialog__foot">
          <button type="button" class="btn btn--outline" data-action="filter-clear-picker"${ids.length ? '' : ' disabled'}>Wyczyść</button>
          <button type="button" class="btn btn--primary" data-action="filter-close-picker">Gotowe${ids.length ? ` (${ids.length})` : ''}</button>
        </div>`;
}

function mountFilterPicker() {
  if (!filterPicker) { mountPickDialog(''); return; }
  const { ids, locked, self } = getFilterPickerContext();
  mountPickDialog(renderPickDialog({
    title: filterPicker.label,
    sections: splitPlayersForTiles(players.filter(p => Number(p.id) !== self)).map(s => ({
      title: s.title,
      tiles: s.list.map(p => {
        const forced = locked.includes(Number(p.id));
        return renderPickTile({
          id: p.id, attr: 'data-filter-pick', avatar: renderAvatarHtml(p.displayName, getPlayerAvatarUrl(p.id), 'avatar-sm'), name: p.displayName,
          meta: forced ? 'zawsze' : '', active: forced || filterPlayerIdSelected(ids, p.id), check: true, disabled: forced,
        });
      }),
    })),
    closeAction: 'filter-close-picker',
    emptyText: 'Brak zawodników.',
    footer: renderFilterPickerFooter(),
  }));
}

function refreshAfterFilterPick() {
  if (filterPicker.historyKey) updateEntityHistoryDOM(filterPicker.historyKey);
  else updateMatchFiltersDOM({ refreshList: true });
}

document.addEventListener('click', e => {
  const open = e.target.closest?.('[data-action="filter-open-picker"]');
  if (open) {
    if (open.disabled) return;
    filterPicker = { historyKey: open.dataset.historyKey || '', role: open.dataset.filterRole, label: open.dataset.filterLabel };
    mountFilterPicker();
    return;
  }
  if (!filterPicker) return;
  if (e.target.closest?.('[data-action="filter-close-picker"]')) {
    filterPicker = null;
    mountFilterPicker();
    return;
  }
  if (e.target.closest?.('[data-action="filter-clear-picker"]')) {
    getFilterPickerContext().ids.length = 0;
    mountFilterPicker();
    refreshAfterFilterPick();
    return;
  }
  const tile = e.target.closest?.('[data-filter-pick]');
  if (!tile || tile.disabled) return;
  const id = parseInt(tile.dataset.filterPick, 10);
  toggleMatchFilterPlayerIn(getFilterPickerContext().filters, filterPicker.role, id);
  // tylko ten kafelek i stopka — przewinięcie i szukanie zostają
  const on = filterPlayerIdSelected(getFilterPickerContext().ids, id);
  tile.classList.toggle('pick-tile--active', on);
  tile.setAttribute('aria-pressed', on ? 'true' : 'false');
  document.querySelector('.pick-dialog__foot').outerHTML = renderFilterPickerFooter();
  refreshAfterFilterPick();
});

/** v330: sezon w panelu filtrów — ten sam stan co pasek sezonu (te same przyciski set-stats-season). */
function renderFilterSeasonField() {
  return `
    <div class="match-filters__field">
      <span class="match-filters__label">Sezon</span>
      ${renderSeasonBar({ field: true })}
    </div>`;
}

/** v330: wybór jednej opcji (Rodzaj, Wynik). */
function renderFilterSegment(label, options, activeValue, attrs) {
  return `
    <div class="match-filters__field">
      <span class="match-filters__label">${label}</span>
      <div class="stats-format-toggle stats-format-toggle--sm" style="--seg-n:${options.length}">
        ${options.map(o => {
          const on = activeValue === o.id;
          return `<button type="button" class="stats-format-toggle__btn${on ? ' stats-format-toggle__btn--active' : ''}" ${attrs} data-value="${o.id}" aria-pressed="${on ? 'true' : 'false'}">${o.label}</button>`;
        }).join('')}
      </div>
    </div>`;
}

const FILTER_FORMAT_OPTIONS = [
  { id: 'all', label: 'Wszystkie' },
  { id: 'singles', label: 'Singiel' },
  { id: 'doubles', label: 'Debel' },
];

const FILTER_RESULT_OPTIONS = [
  { id: 'all', label: 'Wszystkie' },
  { id: 'won', label: 'Wygrane' },
  { id: 'lost', label: 'Przegrane' },
  { id: 'draw', label: 'Remisy' },
];

function renderMatchFiltersPanel() {
  if (!matchFiltersOpen) return '';
  const active = countActiveMatchFilters();
  const winnerDisabled = matchFilters.drawsOnly;
  return `
    <div class="match-filters match-filters--open" id="match-filters-panel">
      ${renderFilterDates('matches')}
      ${renderFilterSegment('Rodzaj', FILTER_FORMAT_OPTIONS, matchFilters.format, 'data-action="match-filter-format"')}
      ${renderFilterPlayerField({ role: 'participant', label: 'Uczestnik', selectedIds: matchFilters.participantIds })}
      ${renderFilterPlayerField({ role: 'winner', label: 'Zwycięzca', selectedIds: matchFilters.winnerIds, disabled: winnerDisabled })}
      <label class="match-filters__draws">
        <input type="checkbox" class="match-filters__draws-cb" data-action="match-filter-draws"${matchFilters.drawsOnly ? ' checked' : ''}>
        <span>Tylko remisy</span>
      </label>
      <button type="button" class="btn btn--secondary btn--full match-filters__clear" data-action="clear-match-filters"${active ? '' : ' disabled'}>Wyczyść filtry</button>
    </div>`;
}

const entityHistoryStore = {};
const entityHistoryMeta = {};

function getEntityHistoryState(historyKey) {
  if (!entityHistoryStore[historyKey]) {
    entityHistoryStore[historyKey] = {
      listOpen: false,
      filtersOpen: false,
      filters: normalizeMatchFilters(),
    };
  }
  return entityHistoryStore[historyKey];
}

function countEntityHistoryActiveFilters(filters, lockedParticipantIds = []) {
  const locked = new Set(normalizeFilterPlayerIds(lockedParticipantIds).map(Number));
  let n = 0;
  if (filters.dateFrom || filters.dateTo) n++;
  const extraParticipants = normalizeFilterPlayerIds(filters.participantIds)
    .filter(id => !locked.has(Number(id)));
  if (extraParticipants.length) n++;
  if (filters.drawsOnly) n++;
  else if (filters.winnerIds.length) n++;
  if (filters.result !== 'all') n++;
  if (filters.partnerIds.length) n++;
  if (filters.opponentIds.length) n++;
  return n;
}

function filterEntityHistoryMatches(matchList, filters, lockedParticipantIds = [], meta = null) {
  const locked = normalizeFilterPlayerIds(lockedParticipantIds);
  return matchList.filter(m => {
    const f = filters;
    if (f.dateFrom && m.date < f.dateFrom) return false;
    if (f.dateTo && m.date > f.dateTo) return false;
    if (meta?.type !== 'player' && !matchPassesFormatFilter(m, f.format)) return false;
    if (meta?.type === 'player' && !matchPassesPlayerFilters(m, meta.playerId, f)) return false;
    const matchIds = getMatchPlayerIds(m);
    if (locked.length && !locked.every(id => matchIds.includes(Number(id)))) return false;
    const extra = normalizeFilterPlayerIds(f.participantIds).filter(id => !locked.includes(Number(id)));
    if (extra.length && !filterPlayerIdsOverlap(extra, matchIds)) return false;
    if (f.drawsOnly) {
      const em = ensureMatchResultFields(m);
      return em.status === 'finished' && em.result === 'draw';
    }
    if (f.winnerIds.length && m.status !== 'active') {
      const em = ensureMatchResultFields(m);
      if (em.status !== 'finished' || em.result !== 'win') return false;
      const winners = getWinningTeamIds(em);
      if (!winners || !filterPlayerIdsOverlap(f.winnerIds, winners)) return false;
    }
    return true;
  });
}

function resolveEntityHistoryBaseMatches(meta) {
  return resolveEntityHistoryBaseMatchesUnsorted(meta).sort(compareMatchesNewestFirst);
}

function resolveEntityHistoryBaseMatchesUnsorted(meta) {
  if (!meta) return [];
  const pool = getStatsSeasonMatches(); // v325: historia w profilu/konfrontacji = wybrany sezon
  if (meta.type === 'player') {
    // historia idzie za przełącznikiem Łącznie / Singiel / Debel nad statystykami
    return filterMatchesByStatsFormat(pool.filter(m => playerSideInMatch(meta.playerId, m)), statsFormatView);
  }
  if (meta.type === 'team') {
    return pool.filter(m => teamSideInMatch(meta.teamId, m));
  }
  if (meta.type === 'h2h-player') {
    const base = pool.filter(m => playersOpposedInMatch(meta.idA, meta.idB, m));
    return filterMatchesByStatsFormat(base, meta.formatView ?? h2hFormatView);
  }
  if (meta.type === 'h2h-team') {
    return pool.filter(m => isDoublesMatch(m) && teamsOpposedInMatch(meta.idA, meta.idB, m));
  }
  return [];
}

function resolveEntityHistoryLockedIds(meta) {
  if (!meta) return [];
  if (meta.type === 'player') return [meta.playerId];
  if (meta.type === 'team') {
    const team = getTeam(meta.teamId);
    return team?.playerIds ? [...team.playerIds] : [];
  }
  if (meta.type === 'h2h-player') return [meta.idA, meta.idB];
  if (meta.type === 'h2h-team') {
    const tA = getTeam(meta.idA);
    const tB = getTeam(meta.idB);
    return [...(tA?.playerIds || []), ...(tB?.playerIds || [])];
  }
  return [];
}

function renderEntityHistoryFiltersPanel(historyKey, lockedParticipantIds) {
  const state = getEntityHistoryState(historyKey);
  const meta = entityHistoryMeta[historyKey];
  const isPlayer = meta?.type === 'player';
  const active = countEntityHistoryActiveFilters(state.filters, lockedParticipantIds);
  const winnerDisabled = state.filters.drawsOnly;
  const segAttrs = field => `data-action="entity-history-filter-seg" data-history-key="${historyKey}" data-field="${field}"`;
  // zawodnik — Wynik, Partner, Rywal (rodzaj i sezon z paska nad statystykami); drużyna/konfrontacja — uczestnik, zwycięzca
  const extra = isPlayer ? `
      ${renderFilterSegment('Wynik', FILTER_RESULT_OPTIONS, state.filters.result, segAttrs('result'))}
      ${renderFilterPlayerField({ historyKey, role: 'partner', label: 'Partner (w deblu)', selectedIds: state.filters.partnerIds })}
      ${renderFilterPlayerField({ historyKey, role: 'opponent', label: 'Rywal', selectedIds: state.filters.opponentIds })}` : `
      ${renderFilterPlayerField({ historyKey, role: 'participant', label: 'Uczestnik', selectedIds: [...new Set([...normalizeFilterPlayerIds(lockedParticipantIds), ...normalizeFilterPlayerIds(state.filters.participantIds)])] })}
      ${renderFilterPlayerField({ historyKey, role: 'winner', label: 'Zwycięzca', selectedIds: state.filters.winnerIds, disabled: winnerDisabled })}
      <label class="match-filters__draws">
        <input type="checkbox" class="match-filters__draws-cb" data-action="entity-history-filter-draws" data-history-key="${historyKey}"${state.filters.drawsOnly ? ' checked' : ''}>
        <span>Tylko remisy</span>
      </label>`;
  return `
    <div class="match-filters match-filters--open entity-history__filters" id="entity-history-filters-${historyKey.replace(/[^a-z0-9-]/gi, '-')}">
      ${isH2HHistoryMeta(meta) ? renderFilterSeasonField() : ''}
      ${renderFilterDates(historyKey)}
      ${extra}
      <button type="button" class="btn btn--secondary btn--full match-filters__clear" data-action="clear-entity-history-filters" data-history-key="${historyKey}"${active ? '' : ' disabled'}>Wyczyść filtry</button>
    </div>`;
}

function renderEntityMatchHistorySection({ historyKey, meta, title = 'Historia meczów' }) {
  entityHistoryMeta[historyKey] = meta;
  const lockedParticipantIds = resolveEntityHistoryLockedIds(meta);
  const baseMatches = resolveEntityHistoryBaseMatches(meta);
  const state = getEntityHistoryState(historyKey);
  const filtered = filterEntityHistoryMatches(baseMatches, state.filters, lockedParticipantIds, meta);
  const active = countEntityHistoryActiveFilters(state.filters, lockedParticipantIds);
  const ownFilters = !isH2HHistoryMeta(meta); // konfrontacja ma filtry nad porównaniem
  const countLabel = active
    ? `${filtered.length} z ${baseMatches.length} meczów`
    : `${baseMatches.length} ${plCountLabel(baseMatches.length, { one: 'mecz', few: 'mecze', many: 'meczów' })}`;

  return `
    <div class="profile-card entity-history${state.listOpen ? ' entity-history--open' : ''}" data-entity-history="${historyKey}">
      <div class="entity-history__head">
        <button class="entity-history__toggle" data-action="toggle-entity-history" data-history-key="${historyKey}" type="button" aria-expanded="${state.listOpen ? 'true' : 'false'}">
          <span class="entity-history__title">${title}</span>
          <span class="entity-history__meta">${countLabel}</span>
          <span class="entity-history__chev" aria-hidden="true">${PICKER_CHEVRON}</span>
        </button>
        ${ownFilters ? renderFilterToggle({ open: state.filtersOpen, active, attrs: `data-action="toggle-entity-history-filters" data-history-key="${historyKey}"`, label: 'Filtry historii meczów' }) : ''}
      </div>
      ${ownFilters && state.filtersOpen ? renderEntityHistoryFiltersPanel(historyKey, lockedParticipantIds) : ''}
      ${state.listOpen ? `
        <div class="entity-history__body">
          ${filtered.length
    ? `<div class="match-list">${filtered.map(renderMatchCard).join('')}</div>`
    : `<p class="entity-history__empty">${baseMatches.length ? 'Brak meczów dla wybranych filtrów.' : 'Brak rozegranych meczów.'}</p>`}
        </div>` : ''}
    </div>`;
}

function isH2HHistoryMeta(meta) {
  return meta?.type === 'h2h-player' || meta?.type === 'h2h-team';
}

function updateEntityHistoryDOM(historyKey) {
  if (isH2HHistoryMeta(entityHistoryMeta[historyKey])) {
    const comp = document.getElementById('h2h-comparison');
    if (!comp) return false;
    comp.innerHTML = renderH2HComparisonBlock();
    return true;
  }
  const el = document.querySelector(`[data-entity-history="${historyKey}"]`);
  const meta = entityHistoryMeta[historyKey];
  if (!el || !meta) return false;
  const state = getEntityHistoryState(historyKey);
  const title = el.querySelector('.entity-history__title')?.textContent || undefined;
  el.outerHTML = renderEntityMatchHistorySection({ historyKey, meta, title });
  return true;
}

function renderMatchesToolbar() {
  const active = countActiveMatchFilters();
  return `
    <div class="matches-page__toolbar">
      <div class="matches-page__toolbar-row">
        ${renderSeasonBar()}
        ${renderFilterToggle({ open: matchFiltersOpen, active, attrs: 'data-action="toggle-match-filters" aria-controls="match-filters-panel"', label: 'Filtry meczów' })}
      </div>
      ${renderMatchFiltersPanel()}
    </div>`;
}

function renderFilterToggle({ open, active, attrs, label }) {
  return `<button type="button" class="match-filters-toggle${open ? ' match-filters-toggle--active' : ''}${active ? ' match-filters-toggle--filtered' : ''}" ${attrs} aria-expanded="${open ? 'true' : 'false'}" aria-label="${label}">
          ${FILTER_ICON}
          ${active ? `<span class="match-filters-toggle__badge">${active}</span>` : ''}
        </button>`;
}

function updateMatchFiltersDOM({ refreshList = false } = {}) {
  const toolbar = document.querySelector('.matches-page__toolbar');
  if (!toolbar) return false;
  toolbar.outerHTML = renderMatchesToolbar();
  if (refreshList) softUpdateMatchList();
  return true;
}

function softUpdateMatchList() {
  const list = getMatchesListForDisplay();
  const listEl = document.querySelector('.match-list');
  if (!listEl) return;
  listEl.innerHTML = renderMatchListHtml(list);
}

function applyLeagueStateUiFromCloud() {
  const repaired = repairFailedGuestClaimMerges();
  saveState(repaired ? { immediatePush: true, forceLeaguePush: true } : { skipCloudPush: true });
  handleWatchLeagueSync();
  handleRefereeLeagueSync();
  processIncomingPlanNotifications();
  syncRefereeAskPopup();
  checkRefereeRequestOutcome();
  if (tryRetryGuestClaimAfterLeagueSync()) return;
  applyLeagueStateToUI();
}

function scheduleLeagueStateUiApply() {
  clearTimeout(leagueUiApplyTimer);
  leagueUiApplyTimer = setTimeout(() => {
    leagueUiApplyTimer = null;
    applyLeagueStateUiFromCloud();
    resolvePendingNotifOpen();
  }, 48);
}

function applyLeagueStateToUI() {
  ensureLiveMatchTickers();
  updateHeaderAvatar();
  if (profileOpen) {
    updateProfileSyncBadgeDOM();
    updateHeaderNotifBtn();
    updateProfileNotificationsCardDOM();
  }
  mountPlanNotificationBanners();
  mountPlanOverlays();
  if (currentTab === 'matches') {
    if (openPlannedSessionId && !getPlannedSession(openPlannedSessionId)) {
      openPlannedSessionId = null;
      planAssignPicker = null;
      planEditOpen = false;
      planEditDraft = null;
    }
    const flowMatchId = getWatchTargetMatchId() || getRefereeTargetMatchId();
    if (openMatchId && !matches.some(m => m.id === openMatchId) && openMatchId !== flowMatchId) {
      closeMatch();
      softUpdateMatchList();
      updateAppChrome();
      return;
    }
    if (openMatchId) {
      const m = matches.find(x => x.id === openMatchId);
      if (m) {
        const hints = pendingRemoteMatchUi || {};
        pendingRemoteMatchUi = null;
        softUpdateMatchDetail(m, hints);
        updateAppChrome();
        return;
      }
    }
    if (matchesRosterTab === 'planning') {
      if (openPlannedSessionId) {
        if (!softUpdatePlannedSessionDetail(openPlannedSessionId)) render();
        else updateAppChrome();
        return;
      }
      if (!softUpdatePlanningList()) render();
      else updateAppChrome();
      return;
    }
    softUpdateMatchList();
    updateAppChrome();
    return;
  }
  if (currentTab === 'stats') {
    updateAppChrome();
    return;
  }
  if (currentTab === 'players') {
    if (openTeamId && !profileOpen) {
      if (!teams.some(t => t.id === openTeamId)) {
        openTeamId = null;
        if (playersRosterTab === 'teams') softUpdateTeamsTab();
        else softUpdatePlayersTab();
      }
      updateAppChrome();
      return;
    }
    if (openPlayerId && !profileOpen) {
      if (!players.some(p => p.id === openPlayerId)) {
        openPlayerId = null;
        softUpdatePlayersTab();
        updateAppChrome();
        return;
      }
      softUpdatePlayerDetail(openPlayerId);
      updateAppChrome();
      return;
    }
    if (!openPlayerId && !profileOpen) {
      softUpdatePlayersTab();
      updateAppChrome();
      return;
    }
  }
  if (openMatchId && shouldAvoidMatchDetailRender()) {
    const m = matches.find(x => x.id === openMatchId);
    if (m) {
      const hints = pendingRemoteMatchUi || {};
      pendingRemoteMatchUi = null;
      softUpdateMatchDetail(m, hints);
      updateAppChrome();
      return;
    }
  }
  content?.classList.add('content--remote-sync');
  requestAnimationFrame(() => {
    render();
    requestAnimationFrame(() => content?.classList.remove('content--remote-sync'));
  });
}

function updateSetPlayDOM(m, opts = {}) {
  const ls = m.liveSet;
  if (!ls) return;
  updateLiveScoresDOM(m);
  updateSetPlayClock(m);
  const clockWrap = document.querySelector('.set-play__clock-wrap');
  if (clockWrap) {
    const badge = clockWrap.querySelector('.live-badge');
    const wantBreak = ls.status === 'paused';
    const wantLive = ls.status === 'running';
    const badgeHtml = wantBreak ? renderBreakBadge(true) : wantLive ? renderLiveBadge(true) : '';
    if ((wantLive || wantBreak) && !badge) {
      clockWrap.insertAdjacentHTML('afterbegin', badgeHtml);
    } else if (badge && badgeHtml) {
      const hasBreak = badge.classList.contains('break-badge') || badge.textContent?.includes('Przerwa');
      if (wantBreak !== hasBreak) badge.outerHTML = badgeHtml;
    } else if (badge && !badgeHtml) {
      badge.remove();
    }
    const clockEl = document.getElementById('set-play-clock');
    if (clockEl) clockEl.classList.remove('set-play__clock--break');
    const ctl = clockWrap.querySelector('.match-board__clock-ctl');
    const ctlHtml = renderSetClockControls(m);
    if (ctlHtml && !ctl) {
      clockWrap.insertAdjacentHTML('beforeend', ctlHtml);
    } else if (!ctlHtml && ctl) {
      ctl.remove();
    } else if (ctl && ctlHtml) {
      const wantsPause = ls.status === 'paused';
      const hasResume = !!ctl.querySelector('[data-action="resume-set-timer"]');
      if (wantsPause !== hasResume) ctl.outerHTML = ctlHtml;
    }
  }
  const mainBtn = document.querySelector('[data-action="finish-live-set"]');
  if (mainBtn) mainBtn.hidden = false;
  syncFinishSetTieState(ls);
  if (!opts.scoresOnly) scheduleMatchFaceFit();
}

/** v344: przy remisie przycisk jest tylko przygaszony — wyjaśnienie dopiero po dotknięciu (finishLiveSet). */
function isLiveSetTie(ls) {
  return !!ls && Number(ls.scoreA) === Number(ls.scoreB);
}

function syncFinishSetTieState(ls) {
  const btn = document.querySelector('[data-action="finish-live-set"]');
  if (!btn || !ls) return;
  btn.classList.toggle('set-play__save--tie', isLiveSetTie(ls));
}

function renderServePickerChoice(m, side) {
  const meta = getTeamMeta(m, side);
  const ids = side === 'A' ? m.teamA : m.teamB;
  const name = formatTeam(ids, meta, m);
  const selected = servePickerChosenSide === side;
  const confirming = servePickerPhase === 'confirm' && selected;
  return `
    <button class="serve-picker__choice${selected ? ' serve-picker__choice--selected' : ''}${confirming ? ' serve-picker__choice--confirm' : ''}" data-action="pick-server" data-side="${side}" type="button"${servePickerPhase ? ' disabled' : ''}>
      ${confirming ? `<span class="serve-picker__shuttle-confirm">${renderShuttleIcon(22, 'shuttle-icon serve-picker__shuttle-confirm-icon')}</span>` : `<span class="serve-picker__shuttle-hover" aria-hidden="true">${renderShuttleIcon(20, 'shuttle-icon serve-picker__shuttle-hover-icon')}</span>`}
      ${renderSideAvatars(m, side, 'avatar-sm')}
      <span class="serve-picker__name">${name}</span>
    </button>`;
}

function renderServePickerOverlay(m) {
  const expanding = servePickerPhase === 'expand';
  const confirming = servePickerPhase === 'confirm';
  const closeDisabled = confirming || expanding || isRefereeUiLocked(m);
  const referee = isMatchRefereeMode(m);
  const previewM = expanding ? buildServeExpandPreview(m) : null;
  const scoreable = canScoreMatch(m);
  const setStage = expanding && previewM
    ? `<div class="serve-expand-stage serve-expand-stage--set">${renderSetPlayOverlayBody(previewM, { readonly: !scoreable, showTitle: true, referee, showRefereeTag: false })}</div>`
    : '';
  return `
    <div class="overlay-layer serve-picker-layer${confirming ? ' serve-picker-layer--confirm' : ''}${expanding ? ' serve-picker-layer--expand' : ''}${referee ? ' serve-picker-layer--referee' : ''}">
      <button class="overlay-layer__backdrop" data-action="cancel-serve-picker-backdrop" type="button" aria-label="Anuluj"${closeDisabled ? ' disabled' : ''}></button>
      <div class="overlay-glass overlay-glass--static serve-expand-shell serve-expand-shell--compact${confirming ? ' serve-expand-shell--confirm' : ''}${referee ? ' serve-expand-shell--referee' : ''}">
        <div class="serve-expand-stage serve-expand-stage--picker">
          <h3 class="serve-picker__title">Kto serwuje?</h3>
          <p class="serve-picker__hint">Wylosuj albo wybierz stronę, która zaczyna serwować w pierwszym secie.</p>
          <div class="serve-picker__choices">
            ${renderServePickerChoice(m, 'A')}
            ${renderServePickerChoice(m, 'B')}
          </div>
          <button class="btn btn--primary serve-picker__draw" data-action="draw-server" type="button"${servePickerPhase || serveDrawRunning ? ' disabled' : ''}>${DICE_ICON} Losuj</button>
        </div>
        ${setStage}
      </div>
    </div>`;
}

function renderSetPlayOverlayBody(m, { readonly = false, showTitle = true, referee = false, showRefereeTag = true } = {}) {
  const ls = m.liveSet || ensureLiveSet(m);
  const setBadge = ls.status === 'running' ? renderLiveBadge(true)
    : ls.status === 'paused' ? renderBreakBadge(true) : renderLiveBadge(true);
  const refereeMode = referee || isMatchRefereeMode(m);
  return `
        ${refereeMode && showRefereeTag ? renderMatchRefereeChip(m).replace('class="match-referee-chip"', 'class="match-referee-chip match-referee-chip--overlay"') : ''}
        ${showTitle ? `<div class="set-play__head"><p class="set-play__set-n">Set ${ls.n}${readonly ? ' · podgląd' : ''}</p></div>` : ''}

        <div class="set-play__clock-wrap">
          ${setBadge}
          <div class="set-play__clock" id="set-play-clock">${formatSportClock(getLiveSetElapsed(m))}</div>
          ${renderSetClockControls(m, readonly)}
        </div>

        <div class="set-play__live-score">
          ${renderSetPlaySide(m, 'A', { inputId: 'set-score-a', plusAction: readonly ? null : 'score-a-plus', readonly })}
          ${renderSetPlaySide(m, 'B', { inputId: 'set-score-b', plusAction: readonly ? null : 'score-b-plus', readonly })}
        </div>

        ${readonly ? '' : `
        <button class="btn btn--primary btn--full set-play__save${refereeMode ? ' btn--referee' : ''}${isLiveSetTie(ls) ? ' set-play__save--tie' : ''}" data-action="finish-live-set" type="button">Zakończ set</button>
        ${refereeMode ? '' : `<button class="set-play__cancel" data-action="delete-set" data-set-n="${ls.n}" type="button" aria-label="Anuluj set">${CANCEL_SET_ICON} Anuluj set</button>`}`}`;
}

function renderSetPlayOverlay(m) {
  const readonly = !canScoreMatch(m);
  const referee = isMatchRefereeMode(m);
  return `
    <div class="overlay-layer${referee ? ' overlay-layer--referee' : ''}">
      <div class="overlay-glass overlay-glass--static set-play-glass${referee ? ' set-play-glass--referee' : ''}">
        ${referee ? '' : `<button class="match-info-glass__close set-play-glass__back" data-action="close-set-play" type="button" aria-label="Wróć do meczu">${BACK_ICON}</button>`}
        ${renderSetPlayOverlayBody(m, { readonly, showTitle: true, referee })}
      </div>
    </div>`;
}

function renderArchiveSetDurationClock(m, set) {
  if (!set) return '';
  const durSec = getSetDisplayDuration(m, set);
  if (durSec == null) return '';
  return `
        <div class="set-play__clock-wrap set-play__clock-wrap--saved">
          <div class="set-play__clock set-play__clock--saved" aria-label="Czas seta">${formatSportClock(durSec)}</div>
        </div>`;
}

function getArchiveSetInputScores() {
  const a = parseInt(document.getElementById('archive-score-a')?.value, 10);
  const b = parseInt(document.getElementById('archive-score-b')?.value, 10);
  return { scoreA: a, scoreB: b };
}

function archiveSetScoresValid({ scoreA, scoreB }) {
  return !isNaN(scoreA) && !isNaN(scoreB) && scoreA >= 0 && scoreB >= 0 && scoreA !== scoreB;
}

function updateArchiveSetSaveButton() {
  const btn = document.querySelector('[data-action="save-archive-set"]');
  if (!btn) return;
  const overlay = btn.closest('.set-play-glass');
  const hasBaseline = overlay?.dataset.originalA != null && overlay?.dataset.originalB != null;
  const scores = getArchiveSetInputScores();
  let enabled;
  if (hasBaseline) {
    const origA = parseInt(overlay.dataset.originalA, 10);
    const origB = parseInt(overlay.dataset.originalB, 10);
    enabled = archiveSetScoresValid(scores) && (scores.scoreA !== origA || scores.scoreB !== origB);
  } else {
    enabled = archiveSetScoresValid(scores);
  }
  btn.disabled = !enabled;
  btn.classList.toggle('btn--disabled', !enabled);
}

function renderArchiveSetOverlay(m) {
  const nextN = editSetN || ((m.sets?.filter(s => s.status !== 'live').length || 0) + 1);
  const existing = editSetN ? m.sets.find(s => s.n === editSetN) : null;
  const title = existing ? `Edycja seta ${nextN}` : (reopenMatchEdit ? `Dodaj set ${nextN}` : `Set ${nextN}`);
  const saveLabel = existing ? 'Zapisz zmiany' : (reopenMatchEdit ? 'Dodaj set' : 'Zapisz set');
  const saveDisabled = existing ? true : !archiveSetScoresValid({ scoreA: NaN, scoreB: NaN });
  const fromDetail = setDetailN != null && editSetN === setDetailN;
  return `
    <div class="overlay-layer">
      <div class="overlay-glass overlay-glass--static set-play-glass"${existing ? ` data-original-a="${existing.scoreA}" data-original-b="${existing.scoreB}"` : ''}>
        <button class="match-info-glass__close set-play-glass__back" data-action="${fromDetail ? 'close-set-edit' : 'close-set-play'}" type="button" aria-label="${fromDetail ? 'Wróć do seta' : 'Zamknij'}">${fromDetail ? BACK_ICON : CLOSE_ICON}</button>
        <h2 class="new-match__title">${title}</h2>
        ${renderArchiveSetDurationClock(m, existing)}
        <div class="set-play__live-score">
          ${renderSetPlaySide(m, 'A', { inputId: 'archive-score-a', value: existing?.scoreA ?? '' })}
          ${renderSetPlaySide(m, 'B', { inputId: 'archive-score-b', value: existing?.scoreB ?? '' })}
        </div>
        <button class="btn btn--primary btn--full set-play__save${saveDisabled ? ' btn--disabled' : ''}" data-action="save-archive-set" type="button"${saveDisabled ? ' disabled' : ''}>${saveLabel}</button>
        ${existing && (m.status === 'active' || reopenMatchEdit) ? `<button class="set-play__delete" data-action="delete-set" data-set-n="${nextN}" type="button">${TRASH_ICON} Usuń set</button>` : ''}
      </div>
    </div>`;
}

function renderSetDetailOverlay(m, setN) {
  m = persistScrubbedMatch(m);
  const set = m.sets.find(s => s.n === setN);
  if (!set || set.status === 'live') return '';
  const durSec = getSetDisplayDuration(m, set);
  const firstServer = getSetFirstServer(m, set);
  const metaA = getTeamMeta(m, 'A');
  const metaB = getTeamMeta(m, 'B');
  const nameA = formatTeam(m.teamA, metaA, m);
  const nameB = formatTeam(m.teamB, metaB, m);
  const hasTeamName = !!(metaA?.name?.trim() || metaB?.name?.trim());
  const namesBase = `match-board__names match-board__names--card${hasTeamName ? ' match-board__names--team' : ''}`;
  const namesClsA = `${namesBase} ${matchNameLengthClass(nameA)}`.trim();
  const namesClsB = `${namesBase} ${matchNameLengthClass(nameB)}`.trim();
  const draw = set.scoreA === set.scoreB;
  const clsA = draw ? 'match-card__score-part--draw' : (set.scoreA > set.scoreB ? 'match-card__score-part--win' : 'match-card__score-part--lose');
  const clsB = draw ? 'match-card__score-part--draw' : (set.scoreB > set.scoreA ? 'match-card__score-part--win' : 'match-card__score-part--lose');
  const serveStack = side => {
    const mark = firstServer === side
      ? `<span class="set-play__serve-mark">${renderShuttleIcon(22, 'shuttle-icon set-play__shuttle')}</span>` : '';
    return `<div class="set-detail__avatar-stack">${renderTeamAvatarsForMatch(m, side, 'avatar-sm')}${mark}</div>`;
  };
  const setHighlights = getSetHighlightLabels(m, set);
  return `
    <div class="overlay-layer overlay-layer--set-detail">
      <div class="detail-overlay-shell">
        <div class="match-info-glass match-info-glass--panel set-detail-glass">
          <button class="match-info-glass__back-btn match-info-glass__back-btn--inset" data-action="close-set-play" type="button" aria-label="Wróć do meczu">${BACK_ICON}</button>
          <div class="match-info-glass__header set-detail-glass__header">
            <p class="set-detail-glass__title">Set ${set.n}</p>
            <div class="match-info-glass__scoreboard set-detail-face${m.teamA.length < 2 ? ' set-detail-face--singles' : ''}">
              <div class="set-detail-face__side set-detail-face__side--a">
                ${serveStack('A')}
                <div class="${namesClsA}">${nameA}</div>
              </div>
              <div class="set-detail-face__score match-board__score match-board__score--xl">
                <span class="match-card__score-part ${clsA}">${set.scoreA}</span><span class="match-card__score-sep">:</span><span class="match-card__score-part ${clsB}">${set.scoreB}</span>
              </div>
              <div class="set-detail-face__side set-detail-face__side--b">
                ${serveStack('B')}
                <div class="${namesClsB}">${nameB}</div>
              </div>
            </div>
          </div>
          <div class="match-info-glass__body set-detail-glass__body">
        ${durSec != null ? `
        <div class="set-detail__meta set-detail__meta--first">
          <span class="set-detail__meta-label">Czas seta</span>
          <span class="set-detail__meta-time">${formatSportClock(durSec)}</span>
        </div>` : ''}
        ${canStartNextSetFromDetail(m, set) ? (() => {
          const rot = isDoublesMatch(m) ? renderRosterRotationBtn(m) : '';
          return `
        <div class="set-detail__next-row${rot ? ' set-detail__next-row--two' : ''}">
          <button class="btn btn--primary btn--full set-detail__next-set" data-action="play-set" type="button">Rozpocznij set ${set.n + 1}</button>
          ${rot}
        </div>`;
        })() : ''}
        ${(() => {
          const rows = renderSetSummaryRows(m, set);
          return rows ? `<div class="set-detail__stats">${rows}</div>` : '';
        })()}
        ${setHighlights.length ? `
        <div class="set-detail__stats">
          <p class="section-label">Statystyki seta</p>
          <ul class="set-detail__highlights">
            ${setHighlights.map(label => `<li class="set-detail__highlight">${label}</li>`).join('')}
          </ul>
        </div>` : ''}
        ${canEditSetScores(m) ? `
        <div class="set-detail__actions">
          <button class="set-detail__edit" data-action="open-set-edit" data-set-n="${set.n}" type="button">${EDIT_ICON}<span>Edytuj wynik</span></button>
          <button class="set-detail__delete" data-action="delete-set" data-set-n="${set.n}" type="button">${TRASH_ICON}<span>Usuń set</span></button>
        </div>` : ''}
          </div>
        </div>
      </div>
    </div>`;
}

function saveArchiveSet(m) {
  const scoreA = parseInt(document.getElementById('archive-score-a')?.value, 10);
  const scoreB = parseInt(document.getElementById('archive-score-b')?.value, 10);
  if (isNaN(scoreA) || isNaN(scoreB) || scoreA < 0 || scoreB < 0) {
    appAlert('Podaj poprawny wynik seta');
    return;
  }
  if (scoreA === scoreB) {
    appAlert('W secie nie może być remisu');
    return;
  }
  resolveMatchGuests(m);
  if (!m.sets) m.sets = [];
  const n = editSetN || m.sets.filter(s => s.status !== 'live').length + 1;
  const existing = m.sets.find(s => s.n === n);
  const data = {
    n,
    scoreA,
    scoreB,
    durationSec: existing?.durationSec ?? 0,
    status: 'finished',
    firstServer: existing?.firstServer,
  };
  const idx = m.sets.findIndex(s => s.n === n);
  if (idx >= 0) m.sets[idx] = { ...m.sets[idx], ...data };
  else m.sets.push(data);
  recalcMatchScores(m);
  if (m.status === 'finished') recalcMatchResult(m);
  touchMatchUpdated(m);
  saveState();
  const returnToDetail = setDetailN != null && editSetN === setDetailN;
  editSetN = null;
  if (returnToDetail) {
    setPlayOpen = true;
  } else {
    setPlayOpen = false;
    setDetailN = null;
  }
  render();
}

async function deleteSetFromMatch(m, setN) {
  const pickerFlow = openMatchId === m.id && (servePickerPhase || servePickerMatchId === m.id);
  const overlayLive = setPlayOpen && !setDetailN && !editSetN;
  const live = isSetLive(m, setN) || overlayLive || pickerFlow;
  const msg = live
    ? 'Anulować ten set? Rozpoczęty set zostanie odrzucony.'
    : 'Usunąć ten set? Tej operacji nie można cofnąć.';
  const ok = await showAppConfirm({
    title: live ? 'Anulować set?' : 'Usunąć set?',
    message: msg,
    confirmLabel: live ? 'Anuluj set' : 'Usuń',
    cancelLabel: live ? 'Wróć' : undefined,
    danger: !live,
  });
  if (!ok) return;

  resetOpenMatchLiveSession();
  delete m.serveDuel;

  m.sets = (m.sets || []).filter(s => {
    if (s.n === setN) return false;
    if (live && s.status === 'live') return false;
    return true;
  });
  if (m.liveSet) {
    delete m.liveSet;
    clearSetTimer();
    syncMatchPhase(m);
  }

  renumberMatchSets(m);
  m = scrubGhostLiveSet(m);
  if (!hasFinishedSets(m) && !m.liveSet) resetMatchToWarmup(m);
  const mi = matches.findIndex(x => x.id === m.id);
  if (mi >= 0) matches[mi] = m;
  recalcMatchScores(m);
  if (m.status === 'finished') recalcMatchResult(m);
  touchMatchUpdated(m);
  saveState({ immediatePush: true });
  dismissAllMatchOverlays();
  render();
}

async function deleteMatchById(id) {
  const m = matches.find(x => x.id === id);
  if (!m || !requireMatchDelete(m)) return;
  const orphanGuests = getRemovableCreatedGuests(m);
  let msg = 'Usunąć ten mecz? Tej operacji nie można cofnąć.';
  if (m.status === 'active' && orphanGuests.length) {
    const label = orphanGuests.length === 1
      ? 'Zawodnik-gość utworzony w formularzu zostanie usunięty z listy zawodników'
      : 'Zawodnicy-goście utworzeni w formularzu zostaną usunięci z listy zawodników';
    msg += `\n\n${label}.`;
  }
  const ok = await showAppConfirm({
    title: 'Usunąć mecz?',
    message: msg,
    confirmLabel: 'Usuń',
    danger: true,
  });
  if (!ok) return;
  cleanupGuestsForMatch(m);
  recordLeagueTombstone('matches', id);
  matches = matches.filter(x => x.id !== id);
  await persistLeagueDeletion();
  if (openMatchId === id) closeMatch();
  else render();
}

/** v350: pokaż w pasku serii tę grę (wyśrodkowaną) i jej sąsiadów. */
function centerSeriesStrip() {
  const list = document.querySelector('.series-strip__list');
  const here = list?.querySelector('.series-strip__tile--here');
  if (!here) return;
  const l = list.getBoundingClientRect();
  const h = here.getBoundingClientRect();
  list.scrollLeft += h.left - l.left - (l.width - h.width) / 2;
}

/** v350: pasek serii nad tablicą — gry po kolei, bieżąca zaznaczona. */
function renderMatchSeriesStrip(m) {
  const series = [...getSeriesMatches(m)].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  if (series.length < 2) return '';
  const pos = series.findIndex(x => x.id === m.id) + 1;
  const row = (x, side) => {
    const own = side === 'A' ? x.scoreA : x.scoreB;
    const other = side === 'A' ? x.scoreB : x.scoreA;
    const name = formatTeam(side === 'A' ? x.teamA : x.teamB, getTeamMeta(x, side), x);
    return `<span class="series-strip__row${own > other ? ' series-strip__row--win' : ''}"><span class="series-strip__name">${escAttr(name)}</span><strong>${own}</strong></span>`;
  };
  const tile = (x, i) => {
    if (x.id === m.id) {
      return `<span class="series-strip__tile series-strip__tile--here" aria-current="true">Gra ${i + 1}</span>`;
    }
    const points = (x.sets || []).filter(s => s.status !== 'live').map(s => `${s.scoreA}:${s.scoreB}`).join(', ');
    return `<button class="series-strip__tile" data-action="open-series-match" data-match-id="${x.id}" type="button">
        <span class="series-strip__head"><span>Gra ${i + 1}</span><span class="series-strip__points">${isMatchLiveActive(x) ? 'trwa' : points}</span></span>
        ${row(x, 'A')}${row(x, 'B')}
      </button>`;
  };
  return `
    <div class="series-strip">
      <p class="series-strip__title"><strong>Seria</strong> · gra ${pos}${pos < series.length ? ` z ${series.length}` : ''}</p>
      <div class="series-strip__list">${series.map(tile).join('')}</div>
    </div>`;
}

function renderEmptySetList(m) {
  return isSeriesFollowUp(m) ? '' : '<p class="match-detail__empty">Brak rozegranych setów</p>';
}

function renderMatchDetailPage(rawM) {
  const m = persistScrubbedMatch(rawM);
  const editing = isMatchEditMode(m);
  const active = isMatchActive(m);
  const finished = m.status === 'finished' && !editing;
  const archive = isMatchArchive(m);
  const live = isMatchLiveActive(m) && !editing;
  const editable = canEditMatch(m);
  const refereeLocked = isRefereeUiLocked(m);
  const refereeMode = isMatchRefereeMode(m);
  const overlayOpen = setPlayOpen || matchInfoOpen || canShowServePicker(m);
  const finishedSets = getMatchSetListRows(m);
  // v351: w serii data stoi na samej górze, nad paskiem gier (cała seria to jeden dzień)
  const seriesStrip = renderMatchSeriesStrip(m);
  const dateHtml = m.planMeta?.scheduledAt && m.planMeta?.placeId ? renderMatchPlanMeta(m) : `<div class="match-detail__date">${formatDateLong(m.date)}</div>`;
  const adminFrame = editable && (editing || active) && isAdminOnlyMatchEdit(m);

  return `
    <div class="match-page${adminFrame ? ' admin-edit-frame' : ''}${overlayOpen ? ' match-page--info-open' : ''}${!editable ? ' match-page--readonly' : ''}${refereeMode ? ' match-page--referee' : ''}${refereeLocked ? ' match-page--referee-locked' : ''}">
      <div class="match-page__main">
        <div class="back-bar match-page__top">
          ${refereeLocked ? `
          <span class="back-btn back-btn--disabled" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 6l-6 6 6 6"/></svg>
            Mecze
          </span>` : `
          <button class="back-btn" data-action="close-match" type="button">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 6l-6 6 6 6"/></svg>
            Mecze
          </button>`}
          ${editable && (finished || canDeleteMatch(m)) ? `
          <div class="match-page__toolbar">
            ${finished ? `<button class="icon-btn${isAdminOnlyMatchEdit(m) ? ' admin-only' : ''}" data-action="edit-match" type="button" aria-label="Edytuj mecz">${EDIT_ICON}</button>` : ''}
            ${canDeleteMatch(m) ? `<button class="icon-btn icon-btn--danger${adminOnlyClass(!matchPermissionsActive() || isMatchCreator(m))}" data-action="delete-match" type="button" aria-label="Usuń mecz">${TRASH_ICON}</button>` : ''}
          </div>` : ''}
        </div>

        ${adminFrame ? ADMIN_EDIT_TAG : ''}
        ${renderRefereeRequestBanner(m)}
        ${!editable && !refereeMode ? '<p class="match-detail__readonly-hint">Podgląd — edycja tylko dla uczestników meczu</p>' : ''}

        ${seriesStrip ? `<div class="match-page__series-top">${dateHtml}${seriesStrip}</div>` : ''}
        <div class="match-page__body">
          <div class="match-detail__hero">
            ${seriesStrip ? '' : dateHtml}
            ${getMatchSetPoints(m) === 21 ? '<div class="match-detail__scoring">Sety do 21 (dawne zasady)</div>' : ''}
            ${archive && active ? '<div class="match-detail__archive-tag">Mecz archiwalny</div>' : ''}
            ${renderMatchRefereeChip(m)}
            ${renderMatchHero(m, { editableTeams: editable && m.teamA.length > 1, linkPlayers: isSpectatorReadOnly() && openMatchId === m.id })}
          </div>

          <div class="match-page__aside">
            <p class="section-label match-page__sets-label">Sety</p>
            <div class="set-list">${finishedSets.length ? finishedSets.map(s => renderSetRow(m, s)).join('') : renderEmptySetList(m)}</div>

            ${renderMatchResumeBtn(m)}

            ${renderMatchActionsHtml(m)}

            ${finished && !editing ? renderWinnerBlock(m) : ''}
            ${finished && !editing ? renderPersonalDoneButton(m) : ''}

            <button class="match-detail__stats-link" data-action="toggle-match-info" type="button">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-6M22 20V8"/></svg>
              <span>Szczegóły meczu</span>
            </button>

            ${renderMatchInviteRow(m)}
          </div>
        </div>
      </div>

      ${matchInfoOpen ? renderMatchInfoPanel(m) : ''}
      ${setPlayOpen && setDetailN && !editSetN ? renderSetDetailOverlay(m, setDetailN) : ''}
      ${setPlayOpen && !setDetailN && !editSetN && !archive && active && !reopenMatchEdit ? renderSetPlayOverlay(m) : ''}
      ${canShowServePicker(m) ? renderServePickerOverlay(m) : ''}
      ${shouldShowArchiveSetOverlay(m) ? renderArchiveSetOverlay(m) : ''}
      ${matchTeamEditSide ? renderMatchTeamEditPanel(m, matchTeamEditSide) : ''}
      ${rosterRotationOpen && Number(rosterRotationSourceMatchId) === Number(m.id) ? renderRosterRotationForm(m) : ''}
    </div>
  `;
}

function openMatch(id) {
  const refereeSessionId = getRefereeSession()?.matchId;
  if (refereeSessionId && refereeSessionId !== id && isRefereeLinkSession()) {
    showToast('Jesteś sędzią innego meczu — otwórz link sędziowski ponownie', 'warn');
    return;
  }
  clearMatchFormOverlays();
  if (currentTab !== 'matches') {
    currentTab = 'matches';
    openPlayerId = null;
    openTeamId = null;
    profileOpen = false;
  }
  if (Number(id) !== Number(openMatchId)) {
    rosterRotationOpen = false;
    rosterRotationDraft = null;
    rosterRotationSourceMatchId = null;
  }
  openMatchId = id;
  matchView = 'detail';
  matchInfoOpen = false;
  setPlayOpen = false;
  editSetN = null;
  setDetailN = null;
  matchTeamEditSide = null;
  ctxTarget = null;
  const m = matches.find(x => x.id === id);
  if (m && !canEditMatch(m)) reopenMatchEdit = false;
  if (isMatchSpectatorMode() || isSpectatorReadOnly()) {
    const ws = getWatchSession();
    if (ws) setWatchSession({ ...ws, matchId: id });
    else setWatchSession({ matchId: id, name: null, joinedAt: Date.now() });
  }
  if (m && (isMatchRefereeMode(m) || isRefereeLinkSessionForMatch(id))) {
    currentTab = 'matches';
    ensureRefereeLiveUi(m);
  }
  if (isMatchLiveActive(m) && !reopenMatchEdit) ensureLiveMatchTickers();
  if (m?.liveSet?.status === 'running') ensureSetTimerRunning(m);
  render();
}

function closeMatch() {
  if (isRefereeUiLocked()) return;
  const refereeId = getRefereeTargetMatchId();
  if (refereeId && openMatchId === refereeId && isRefereeLinkSession()) clearRefereeSession();
  resetMatchView();
  clearMatchFormOverlays();
  render();
}

function resetMatchView() {
  clearSetTimer();
  clearServePickerTransition();
  servePickerMatchId = null;
  openMatchId = null;
  matchView = 'detail';
  matchInfoOpen = false;
  setPlayOpen = false;
  editSetN = null;
  setDetailN = null;
  matchTeamEditSide = null;
  reopenMatchEdit = false;
  ctxTarget = null;
  rosterRotationOpen = false;
  rosterRotationDraft = null;
  rosterRotationSourceMatchId = null;
}

function clearMatchFormOverlays() {
  newMatchOpen = false;
  newMatchDraft = null;
  newPlannedOpen = false;
  newPlannedDraft = null;
  planEditOpen = false;
  planEditDraft = null;
}

function isFabChromeBlocked() {
  if (authBootstrapPending && !userSession.loggedIn) return true;
  if (refereeNamePromptOpen && !userSession.loggedIn) return true;
  if (rolePickerOpen && !userSession.loggedIn) return true;
  if (needsWelcomeScreen()) return true;
  if (shouldShowPlayerAuthChrome()) return true;
  if (profileOpen) return true;
  return false;
}

function resetTabToDefault(tab) {
  closePlanOverlays();
  exitMatchListSelectMode();
  exitPlanListSelectMode();
  ctxTarget = null;
  if (tab !== 'matches') clearMatchFormOverlays();
  if (tab === 'stats') {
    statsSubView = null;
    resetH2HView();
  }
  if (tab === 'matches') {
    resetMatchView();
    clearMatchFormOverlays();
    openPlannedSessionId = null;
    planAssignPicker = null;
  }
  if (tab === 'players') {
    openPlayerId = null;
    openTeamId = null;
    playersRosterTab = 'players';
    newTeamOpen = false;
    newTeamDraft = null;
    addGuestOpen = false;
    playersFabMenuOpen = false;
    inviteShareOpen = false;
    deletePlayerOpen = false;
    deletePlayerId = null;
    deletePlayerError = '';
  }
}

function enterMatchEditMode(m) {
  if (!requireMatchEdit(m)) return;
  if (Number(rosterRotationSourceMatchId) === Number(m.id)) closeRosterRotationForm(false);
  matchEditSnapshot = JSON.parse(JSON.stringify(m));
  stopMatchClock(m);
  if (m.liveSet) {
    delete m.liveSet;
    clearSetTimer();
    if (m.sets) m.sets = m.sets.filter(s => s.status !== 'live');
  }
  openMatchId = m.id;
  reopenMatchEdit = true;
  matchTeamEditSide = null;
  setPlayOpen = false;
  editSetN = null;
  setDetailN = null;
  saveState();
  render();
}

function cancelMatchEdit() {
  const m = matches.find(x => x.id === openMatchId);
  if (!m || !matchEditSnapshot || matchEditSnapshot.id !== m.id) return;
  const idx = matches.findIndex(x => x.id === m.id);
  if (idx >= 0) matches[idx] = repairStaleLiveMatchState(normalizeMatch(matchEditSnapshot));
  reopenMatchEdit = false;
  matchEditSnapshot = null;
  setPlayOpen = false;
  editSetN = null;
  setDetailN = null;
  saveState({ immediatePush: true });
  render();
}

function finalizeMatch(rawM) {
  const m = matches.find(x => x.id === rawM.id) || rawM;
  liveSettlingUntil = 0;
  const wasReferee = isMatchRefereeMode(m);
  const refereeSnap = snapshotRefereeRecord(m);
  resolveMatchGuests(m);
  syncMatchPhase(m);
  stopMatchClock(m);
  delete m.liveSet;
  delete m.serveDuel;
  clearSetTimer();
  m.status = 'finished';
  if (refereeSnap) m.refereeRecord = refereeSnap;
  if (getRefereeSession()?.matchId === m.id) clearRefereeSession();
  m.refereePlayerId = null;
  m.refereeGuest = false;
  m.refereeGuestName = null;
  m.refereeRequestPlayerId = null;
  recalcMatchScores(m);
  if (m.scoreA === m.scoreB) {
    m.result = 'draw';
    m.winnerId = null;
  } else {
    m.result = 'win';
    const team = getWinningTeamIds(m);
    m.winnerId = team ? team[0] : null;
  }
  reopenMatchEdit = false;
  matchEditSnapshot = null;
  setPlayOpen = false;
  servePickerMatchId = null;
  dismissAllMatchOverlays();
  if (wasReferee) {
    if (!userSession.loggedIn) setSessionRole('spectator');
    setWatchSession({
      matchId: m.id,
      name: refereeSnap?.displayName || null,
      joinedAt: Date.now(),
    });
    openMatchId = m.id;
    currentTab = 'matches';
    matchView = 'detail';
    matchInfoOpen = true;
  }
  touchMatchUpdated(m);
  notifyMatchFinished(m);
  notifyAchievements(m); // v359: serie zwycięstw są teraz osiągnięciami
  notifyRankChanges(m);
  saveState({ immediatePush: true });
  return true;
}

function plCountLabel(n, { one, few, many }) {
  const abs = Math.abs(Number(n)) || 0;
  if (abs === 1) return one;
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}

function formatWinsRecord(count) {
  const n = Math.max(0, Number(count) || 0);
  const label = plCountLabel(n, { one: 'wygrana', few: 'wygrane', many: 'wygranych' });
  return `<div class="player-card__record"><span>${n}</span> ${label}</div>`;
}

function renderStatBox(value, label) {
  const labelText = typeof label === 'function' ? label(value) : label;
  return `<div class="stat-box"><div class="stat-box__value">${value}</div><div class="stat-box__label">${labelText}</div></div>`;
}

function renderToggleBar(options, activeView, actionName, dataKey = 'statsFormat') {
  const duo = options.length === 2;
  return `
    <div class="stats-format-toggle${duo ? ' stats-format-toggle--duo' : ''}" role="tablist">
      ${options.map(o => `
        <button type="button" class="stats-format-toggle__btn${activeView === o.id ? ' stats-format-toggle__btn--active' : ''}" data-action="${actionName}" data-${dataKey}="${o.id}" role="tab" aria-selected="${activeView === o.id ? 'true' : 'false'}">${o.label}</button>
      `).join('')}
    </div>`;
}

function renderStatsFormatToggle(activeView, actionName = 'set-stats-format') {
  return renderToggleBar([
    { id: 'combined', label: 'Łącznie' },
    { id: 'singles', label: 'Singiel' },
    { id: 'doubles', label: 'Debel' },
  ], activeView, actionName, 'stats-format');
}

function renderH2HEntityToggle(activeView = h2hEntityView) {
  return renderToggleBar([
    { id: 'players', label: 'Zawodnicy' },
    { id: 'teams', label: 'Drużyny' },
  ], activeView, 'set-h2h-entity', 'h2h-entity');
}

function syncH2HEntityToggleButtons() {
  document.querySelectorAll('[data-action="set-h2h-entity"]').forEach(btn => {
    if (!btn.closest('.stats-format-toggle')) return;
    const on = btn.dataset.h2hEntity === h2hEntityView;
    btn.classList.toggle('stats-format-toggle__btn--active', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
}

function syncStatsFormatToggleButtons(activeView, actionName = 'set-stats-format') {
  document.querySelectorAll(`[data-action="${actionName}"]`).forEach(btn => {
    if (!btn.closest('.stats-format-toggle')) return;
    const on = btn.dataset.statsFormat === activeView;
    btn.classList.toggle('stats-format-toggle__btn--active', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
}

function playerDetailStatsDesc() {
  const season = statsSeasonLabel();
  if (statsFormatView === 'singles') return `${season} · mecze singlowe.`;
  if (statsFormatView === 'doubles') return `${season} · mecze deblowe.`;
  return `${season} · singiel i debel łącznie.`;
}

function renderPlayerDetailStatsBlock(playerId) {
  const stats = pickParticipantStatsBucket(computePlayerStats(playerId, getStatsSeasonMatches()), statsFormatView);
  return `
    <div class="profile-card player-detail__stats" id="player-detail-stats">
      <h3 class="profile-card__title">Statystyki</h3>
      <p class="profile-card__desc">${playerDetailStatsDesc()}</p>
      ${renderParticipantStatsRows(stats, { formatView: statsFormatView })}
    </div>`;
}

function refreshPlayerDetailStatsSection(playerId) {
  const block = document.getElementById('player-detail-stats');
  if (!block) return false;
  block.outerHTML = renderPlayerDetailStatsBlock(playerId);
  restoreStatsPage();
  refreshRankCard();
  return true;
}

/** v329: rekordy sezonu (w wybranym formacie). Każdy rekord: { label, value, sub }. */
function computeSeasonRecords(pool) {
  const finished = pool.filter(m => m.status === 'finished');
  const sideNames = m => `${formatTeam(m.teamA, getTeamMeta(m, 'A'), m)} – ${formatTeam(m.teamB, getTeamMeta(m, 'B'), m)}`;
  const setRows = [];
  finished.forEach(m => (m.sets || []).filter(s => s.status === 'finished').forEach(s => setRows.push({ m, s })));
  const records = [];

  let longestSet = null;
  setRows.forEach(r => {
    if (isManualArchiveMatch(r.m)) return;
    const d = getSetPlayDurationSec(r.m, r.s) || 0;
    if (d > 0 && (!longestSet || d > longestSet.d)) longestSet = { ...r, d };
  });
  if (longestSet) {
    records.push({
      match: longestSet.m,
      setN: longestSet.s.n,
      label: 'Najdłuższy set',
      value: formatSportClock(longestSet.d),
      sub: `${sideNames(longestSet.m)} · ${longestSet.s.scoreA}:${longestSet.s.scoreB} · ${formatDate(longestSet.m.date, { weekday: false })}`,
    });
  }

  let longestMatch = null;
  finished.forEach(m => {
    if (isManualArchiveMatch(m)) return;
    const d = computeRallyPlaySec(m);
    if (d > 0 && (!longestMatch || d > longestMatch.d)) longestMatch = { m, d };
  });
  if (longestMatch) {
    const sets = (longestMatch.m.sets || []).filter(s => s.status === 'finished').length;
    records.push({
      match: longestMatch.m,
      label: 'Najdłuższy mecz',
      value: formatDuration(longestMatch.d),
      sub: `${sideNames(longestMatch.m)} · ${sets} ${plCountLabel(sets, { one: 'set', few: 'sety', many: 'setów' })} · ${formatDate(longestMatch.m.date, { weekday: false })}`,
    });
  }

  let topDeuce = null;
  setRows.forEach(r => {
    if (!isSetOnAdvantage(r.s.scoreA, r.s.scoreB, getMatchSetPoints(r.m))) return;
    const hi = Math.max(r.s.scoreA, r.s.scoreB);
    const tot = r.s.scoreA + r.s.scoreB;
    if (!topDeuce || hi > topDeuce.hi || (hi === topDeuce.hi && tot > topDeuce.tot)) topDeuce = { ...r, hi, tot };
  });
  if (topDeuce) {
    const hi = Math.max(topDeuce.s.scoreA, topDeuce.s.scoreB);
    const lo = Math.min(topDeuce.s.scoreA, topDeuce.s.scoreB);
    records.push({
      match: topDeuce.m,
      setN: topDeuce.s.n,
      label: 'Najdłuższa walka na przewagi',
      value: `${hi}:${lo}`,
      sub: `${sideNames(topDeuce.m)} · ${formatDate(topDeuce.m.date, { weekday: false })}`,
    });
  }

  let topMargin = null;
  setRows.forEach(r => {
    const diff = Math.abs(r.s.scoreA - r.s.scoreB);
    if (diff > 0 && (!topMargin || diff > topMargin.diff)) topMargin = { ...r, diff };
  });
  if (topMargin) {
    const hi = Math.max(topMargin.s.scoreA, topMargin.s.scoreB);
    const lo = Math.min(topMargin.s.scoreA, topMargin.s.scoreB);
    records.push({
      match: topMargin.m,
      setN: topMargin.s.n,
      label: 'Najwyższa przewaga w secie',
      value: `${hi}:${lo}`,
      sub: `${sideNames(topMargin.m)} · ${formatDate(topMargin.m.date, { weekday: false })}`,
    });
  }

  // Seria wygranych setów z rzędu (zawodnik), w kolejności rozgrywania
  const chrono = [...finished].sort((a, b) => compareMatchesNewestFirst(b, a));
  const run = new Map();
  let bestRun = null;
  chrono.forEach(m => {
    (m.sets || []).filter(s => s.status === 'finished').sort((a, b) => a.n - b.n).forEach(s => {
      if (s.scoreA === s.scoreB) return;
      const winIds = s.scoreA > s.scoreB ? m.teamA : m.teamB;
      const loseIds = s.scoreA > s.scoreB ? m.teamB : m.teamA;
      (loseIds || []).forEach(id => run.set(id, []));
      (winIds || []).forEach(id => {
        const sets = [...(run.get(id) || []), { m, s }];
        run.set(id, sets);
        if (!bestRun || sets.length > bestRun.n) bestRun = { id, n: sets.length, sets };
      });
    });
  });
  if (bestRun && bestRun.n >= 2) {
    records.push({
      run: bestRun,
      label: 'Najdłuższa seria wygranych setów',
      value: `${bestRun.n}`,
      sub: getPlayerName(bestRun.id),
    });
  }
  return records;
}

/** v344: rekord rozwija się po dotknięciu (jeden naraz); dotknięcie gdzie indziej zamyka. */
let openSeasonRecord = null;

function renderSeasonRecordDetail(r) {
  if (r.run) {
    const { id, sets } = r.run;
    const byMatch = [];
    sets.forEach(({ m, s }) => {
      const last = byMatch[byMatch.length - 1];
      if (last && last.m === m) last.sets.push(s);
      else byMatch.push({ m, sets: [s] });
    });
    return `<div class="season-record__detail">${byMatch.map(({ m, sets: won }) => {
      const mine = m.teamA.some(x => Number(x) === Number(id)) ? 'A' : 'B';
      const rival = mine === 'A' ? 'B' : 'A';
      const scores = won.map(s => (mine === 'A' ? `${s.scoreA}:${s.scoreB}` : `${s.scoreB}:${s.scoreA}`)).join(', ');
      return `<div class="season-record__run"><span class="season-record__run-who">vs ${escAttr(formatTeam(rival === 'A' ? m.teamA : m.teamB, getTeamMeta(m, rival), m))}<small>${formatDate(m.date, { weekday: false })}</small></span><strong>${scores}</strong></div>`;
    }).join('')}</div>`;
  }
  const m = r.match;
  const sets = (m.sets || []).filter(s => s.status === 'finished').sort((a, b) => a.n - b.n);
  return `
    <div class="season-record__detail">
      ${renderMatchCard(m)}
      <div class="season-record__sets">
        ${sets.map(s => `<span class="season-record__set${s.n === r.setN ? ' season-record__set--on' : ''}"><small>Set ${s.n}</small>${s.scoreA}:${s.scoreB}</span>`).join('')}
      </div>
    </div>`;
}

function renderSeasonRecords(pool) {
  const records = computeSeasonRecords(pool);
  if (!records.length) return '';
  return `
    <p class="section-label">Rekordy ${isAllSeasonsView() ? 'wszech czasów' : 'sezonu'}</p>
    <div class="season-records">
      ${records.map(r => {
        const open = openSeasonRecord === r.label;
        return `
        <div class="season-record-wrap${open ? ' season-record-wrap--open' : ''}">
          <button class="season-record" type="button" data-action="toggle-season-record" data-record="${escAttr(r.label)}" aria-expanded="${open ? 'true' : 'false'}">
            <span class="season-record__text">
              <span class="season-record__label">${r.label}</span>
              <span class="season-record__sub">${escAttr(r.sub)}</span>
            </span>
            <strong class="season-record__value">${r.value}</strong>
          </button>
          ${open ? renderSeasonRecordDetail(r) : ''}
        </div>`;
      }).join('')}
    </div>`;
}

function refreshSeasonRecordsDOM() {
  const el = document.querySelector('.season-records');
  if (!el) return;
  const box = document.createElement('div');
  box.innerHTML = renderSeasonRecords(filterMatchesByStatsFormat(getStatsSeasonMatches(), statsFormatView));
  const next = box.querySelector('.season-records');
  if (next) el.replaceWith(next);
}

document.addEventListener('click', e => {
  const btn = e.target.closest('[data-action="toggle-season-record"]');
  if (btn) {
    openSeasonRecord = openSeasonRecord === btn.dataset.record ? null : btn.dataset.record;
    refreshSeasonRecordsDOM();
    if (openSeasonRecord) document.querySelector('.season-record-wrap--open')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return;
  }
  if (openSeasonRecord && !e.target.closest('.season-record-wrap--open')) {
    openSeasonRecord = null;
    refreshSeasonRecordsDOM();
  }
});

function renderStatsGlobalContent() {
  const g = computeGlobalStats();
  const b = pickGlobalStatsBucket(g, statsFormatView);
  const pool = filterMatchesByStatsFormat(getStatsSeasonMatches(), statsFormatView);
  // v329: bez „Zakończone” / „Na żywo” (prawie zawsze = wszystkie / 0) i bez średnich mieszających sety do 15 i 21
  const meczeSection = statsFormatView === 'combined'
    ? `
      <div class="stats-summary stats-summary--wide">
        ${renderStatBox(g.totalMatches, n => plCountLabel(n, { one: 'Mecz', few: 'Mecze', many: 'Meczów' }))}
        ${renderStatBox(g.singles.matches, n => plCountLabel(n, { one: 'Singiel', few: 'Single', many: 'Singli' }))}
        ${renderStatBox(g.doubles.matches, n => plCountLabel(n, { one: 'Debel', few: 'Deble', many: 'Debli' }))}
        ${renderStatBox(b.draws, n => plCountLabel(n, { one: 'Remis', few: 'Remisy', many: 'Remisów' }))}
        ${renderStatBox(b.totalSets, n => plCountLabel(n, { one: 'Set', few: 'Sety', many: 'Setów' }))}
        ${renderStatBox(g.playersActive, n => plCountLabel(n, { one: 'Zawodnik', few: 'Zawodników', many: 'Zawodników' }))}
      </div>`
    : `
      <div class="stats-summary stats-summary--wide">
        ${renderStatBox(b.matches, n => plCountLabel(n, { one: 'Mecz', few: 'Mecze', many: 'Meczów' }))}
        ${renderStatBox(b.draws, n => plCountLabel(n, { one: 'Remis', few: 'Remisy', many: 'Remisów' }))}
        ${renderStatBox(b.totalSets, n => plCountLabel(n, { one: 'Set', few: 'Sety', many: 'Setów' }))}
      </div>`;
  const timeLabel = statsFormatView === 'singles' ? 'Czas w singlu'
    : statsFormatView === 'doubles' ? 'Czas w deblu' : 'Łączny czas gry';
  return `
    <p class="section-label">Mecze</p>
    ${meczeSection}
    <p class="section-label">Punkty</p>
    <div class="stats-summary stats-summary--wide">
      ${renderStatBox(b.totalPoints, n => plCountLabel(n, { one: 'Punkt', few: 'Punkty', many: 'Punktów' }))}
      ${renderStatBox(b.deuceSets, 'Sety na przewagi')}
      ${renderStatBox(b.tempo, 'Tempo (pkt/min)')}
    </div>
    <p class="section-label">Czas gry</p>
    <div class="stats-summary stats-summary--two">
      ${renderStatBox(formatDuration(b.totalPlaySec), timeLabel)}
      ${renderStatBox(formatDuration(b.totalRestSec), 'Odpoczynek')}
    </div>
    ${renderSeasonRecords(pool)}`;
}

function renderStatsPlayersContent() {
  const pool = getStatsSeasonMatches();
  const isTeams = rankingEntityView === 'teams';
  const format = isTeams ? 'combined' : statsFormatView;
  const sorted = isTeams ? getTeamRanking(pool) : getPlayerRanking(pool, format);
  const swap = '<svg class="leaderboard__swap" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h15l-4-4"/><path d="M20 15H5l4 4"/></svg>';
  const head = (group, main, alt, altOn) => `
          <button type="button" class="leaderboard__col leaderboard__toggle leaderboard__cell--main" data-action="ranking-swap" data-swap="${group}" aria-label="${main}, pokaż: ${alt}"${altOn ? ' tabindex="-1"' : ''}>${main}${swap}</button>
          <button type="button" class="leaderboard__col leaderboard__toggle leaderboard__cell--alt" data-action="ranking-swap" data-swap="${group}" aria-label="${alt}, pokaż: ${main}"${altOn ? '' : ' tabindex="-1"'}>${alt}${swap}</button>`;
  const row = x => {
    const st = pickParticipantStatsBucket(x.stats, format);
    const who = isTeams
      ? { attrs: `data-action="stats-open-team" data-team-id="${x.team.id}"`, avatar: renderTeamEntityAvatar(x.team, 'avatar-xs') }
      : { attrs: `data-action="stats-open-player" data-player-id="${x.p.id}"`, avatar: renderAvatarHtml(x.p.displayName, getPlayerAvatarUrl(x.p.id), 'avatar-xs') };
    return `
        <button class="leaderboard__row leaderboard__row--btn" ${who.attrs} type="button">
          <span class="leaderboard__rank ${x.rank === 1 ? 'leaderboard__rank--1' : ''}">${x.rank}</span>
          <span class="leaderboard__name">${who.avatar}<span class="leaderboard__who">${escAttr(x.p.displayName)}</span>${x.p.isGuest ? '<span class="leaderboard__guest-tag">gość</span>' : ''}</span>
          <span class="leaderboard__col leaderboard__col--sets leaderboard__sets leaderboard__cell--main"><strong>${st.setsWon}</strong> z ${st.setsPlayed}</span>
          <span class="leaderboard__col leaderboard__sets leaderboard__cell--alt">${st.setWinRate != null ? `${st.setWinRate}%` : '—'}</span>
          <span class="leaderboard__col leaderboard__matches leaderboard__cell--main">${st.matchesWon}</span>
          <span class="leaderboard__col leaderboard__matches leaderboard__cell--alt">${st.totalPoints}</span>
        </button>`;
  };
  return `
    <p class="ranking-hint">Kolejność: wygrane sety, skuteczność setów, wygrane mecze, zdobyte punkty.<span class="ranking-hint__swap"> Dotknij nagłówka kolumny, aby ją przełączyć.</span></p>
    ${sorted.length ? `
    <div class="leaderboard leaderboard--stats${rankingColShare ? ' leaderboard--share' : ''}${rankingColPoints ? ' leaderboard--points' : ''}" id="ranking-table">
      <div class="leaderboard__head">
        <span class="leaderboard__rank">#</span>
        <span class="leaderboard__name">${isTeams ? 'Drużyna' : 'Zawodnik'}</span>
        <span class="leaderboard__pair leaderboard__sets">${head('sets', 'Wygrane sety', 'Skutecz&shy;ność', rankingColShare)}</span>
        <span class="leaderboard__pair leaderboard__matches">${head('matches', 'Wygrane mecze', 'Zdobyte punkty', rankingColPoints)}</span>
      </div>
      ${sorted.map(row).join('')}
    </div>` : `<p class="match-detail__empty">${isTeams ? `Brak meczów drużyn${statsSeasonSuffix()}.` : statsFormatEmptyMessage(format)}</p>`}
  `;
}

function refreshStatsFormatUi() {
  const scrollTop = content?.scrollTop ?? 0;
  if (openPlayerId && document.querySelector('.player-detail')) {
    syncStatsFormatToggleButtons(statsFormatView);
    refreshPlayerDetailStatsSection(openPlayerId);
    updateEntityHistoryDOM(`player:${openPlayerId}`);
    if (content) content.scrollTop = scrollTop;
    saveUiState();
    return true;
  }
  if (currentTab === 'stats' && statsSubView === 'global') {
    const panel = document.getElementById('stats-format-content');
    if (panel) {
      syncStatsFormatToggleButtons(statsFormatView);
      panel.innerHTML = renderStatsGlobalContent();
      if (content) content.scrollTop = scrollTop;
      saveUiState();
      return true;
    }
  }
  if (currentTab === 'stats' && statsSubView === 'players') {
    const panel = document.getElementById('stats-format-content');
    if (panel) {
      syncStatsFormatToggleButtons(statsFormatView);
      panel.innerHTML = renderStatsPlayersContent();
      if (content) content.scrollTop = scrollTop;
      saveUiState();
      return true;
    }
  }
  if (currentTab === 'stats' && statsSubView === 'h2h') {
    if (h2hEntityView === 'players') {
      syncStatsFormatToggleButtons(h2hFormatView, 'set-h2h-format');
    }
    const comp = document.getElementById('h2h-comparison');
    if (comp) {
      comp.innerHTML = renderH2HComparisonBlock();
      if (content) content.scrollTop = scrollTop;
      saveUiState();
      return true;
    }
  }
  return false;
}

function statsFormatEmptyMessage(formatView) {
  const suffix = statsSeasonSuffix();
  if (formatView === 'singles') return `Brak meczów w singlu${suffix}.`;
  if (formatView === 'doubles') return `Brak meczów w deblu${suffix}.`;
  return `Brak rozegranych meczów${suffix}.`;
}

function renderParticipantStatsRows(stats, { formatView = 'combined', team = false } = {}) {
  const rivals = team || formatView === 'doubles';
  if (!playerHasVisibleStats(stats)) {
    return `<p class="match-detail__empty">${statsFormatEmptyMessage(formatView)}</p>`;
  }
  const pointsLabel = formatView === 'singles' ? 'Punkty w singlu'
    : formatView === 'doubles' ? 'Punkty w deblu' : 'Punkty łącznie';
  const timeLabel = formatView === 'singles' ? 'Czas w singlu'
    : formatView === 'doubles' ? 'Czas w deblu' : 'Łączny czas gry';
  const sections = [
    {
      title: 'Mecze i sety',
      rows: [
        ['Rozegrane mecze', stats.matchesPlayed],
        ['Wygrane mecze', stats.matchesWon],
        ...(stats.matchesDrawn > 0 ? [['Remisy', stats.matchesDrawn]] : []),
        ['Rozegrane sety', stats.setsPlayed],
        ['Wygrane sety', stats.setsWon],
        [timeLabel, formatDuration(stats.totalPlaySec)],
      ],
    },
  ];
  const effectiveness = [];
  if (stats.matchWinRate != null) effectiveness.push(['Skuteczność meczów', `${stats.matchWinRate}%`]);
  if (stats.setWinRate != null) effectiveness.push(['Skuteczność setów', `${stats.setWinRate}%`]);
  if (effectiveness.length) sections.push({ title: 'Skuteczność', rows: effectiveness });

  const margins = [];
  if (stats.maxMargin > 0) margins.push(['Najwyższa przewaga', stats.maxMargin]);
  if (stats.avgMargin != null) margins.push(['Średnia przewaga', stats.avgMargin]);
  margins.push(['Wygrane na przewagi', stats.marginSets]);
  const points = [
    {
      title: 'Punkty i tempo',
      rows: [
        [pointsLabel, stats.totalPoints],
        ['Średnio punktów w secie', stats.avgPointsPerSet],
        ['Tempo (pkt/min)', stats.tempo],
      ],
    },
    { title: 'Przewagi', rows: margins },
  ];
  const flow = [{
    title: 'Pierwszy serwis w secie',
    rows: [
      ['Sety wygrane z pierwszym serwisem', stats.serveWins],
      ['Sety wygrane bez pierwszego serwisu', stats.serveWinsNoShuttle],
    ],
  }];
  if (stats.pbpSets > 0) flow.push({ title: 'Punkt po punkcie', note: pbpSectionNote(stats.pbpSets), rows: pbpStatRows(stats, rivals) });

  // v372: strony przesuwane w bok zamiast jednej długiej listy; bez setów na żywo „Serwis” idzie do punktów
  const pages = flow.length > 1
    ? [['Wyniki', sections], ['Punkty', points], ['Przebieg gry', flow]]
    : [['Wyniki', sections], ['Punkty', [...points, ...flow]]];
  const group = section => `
    <div class="participant-stats-group">
      <p class="participant-stats-group__label">${section.title}</p>
      ${section.note ? `<p class="participant-stats-group__note">${section.note}</p>` : ''}
      ${section.rows.map(([label, value]) => renderPlayerStatRow(label, value, 'participant')).join('')}
    </div>`;
  return `
    <div class="stats-tabs" role="tablist">
      ${pages.map(([label], i) => `<button type="button" class="stats-tabs__btn${i ? '' : ' stats-tabs__btn--on'}" data-stats-page="${i}" role="tab" aria-selected="${i ? 'false' : 'true'}">${label}</button>`).join('')}
    </div>
    <div class="stats-pages">
      ${pages.map(([, list]) => `<div class="stats-page">${list.map(group).join('')}</div>`).join('')}
    </div>`;
}

/** Strona statystyk zostaje po odświeżeniu; nowy zawodnik / drużyna zaczyna od pierwszej. */
let statsPageIndex = 0;
let statsPageKey = '';

function markStatsPage(index) {
  document.querySelectorAll('.stats-tabs__btn').forEach((b, i) => {
    b.classList.toggle('stats-tabs__btn--on', i === index);
    b.setAttribute('aria-selected', i === index ? 'true' : 'false');
  });
}

function restoreStatsPage() {
  const key = `${openPlayerId}|${openTeamId}`;
  if (key !== statsPageKey) { statsPageKey = key; statsPageIndex = 0; }
  const el = document.querySelector('.stats-pages');
  if (!el || !statsPageIndex) return;
  statsPageIndex = Math.min(statsPageIndex, el.children.length - 1);
  el.scrollLeft = statsPageIndex * el.clientWidth;
  markStatsPage(statsPageIndex);
}

document.addEventListener('scroll', e => {
  const el = e.target;
  if (!el?.classList?.contains('stats-pages') || !el.clientWidth) return;
  const page = Math.round(el.scrollLeft / el.clientWidth);
  if (page === statsPageIndex) return;
  statsPageIndex = page;
  markStatsPage(page);
}, { capture: true, passive: true });
document.addEventListener('click', e => {
  const btn = e.target.closest?.('[data-stats-page]');
  if (!btn) return;
  const el = document.querySelector('.stats-pages');
  el?.scrollTo({ left: Number(btn.dataset.statsPage) * el.clientWidth, behavior: 'smooth' });
});

function renderH2HStickyBar(avatarA, nameA, avatarB, nameB) {
  return `
      <div class="h2h-sticky" aria-hidden="true">
        <div class="h2h-sticky__side">${avatarA}<span class="h2h-sticky__name">${nameA}</span></div>
        <span class="h2h-sticky__vs">vs</span>
        <div class="h2h-sticky__side h2h-sticky__side--b"><span class="h2h-sticky__name">${nameB}</span>${avatarB}</div>
      </div>`;
}

function syncH2HStickyBar() {
  const bar = document.querySelector('.h2h-sticky');
  if (!bar) return;
  const hero = bar.parentElement?.querySelector('.h2h-result__hero');
  const topBar = document.querySelector('.top-bar');
  if (!hero) return;
  const limit = (topBar?.getBoundingClientRect().bottom || 0) + 4;
  bar.classList.toggle('h2h-sticky--on', hero.getBoundingClientRect().bottom < limit);
}

/** v364: jedna karta wyniku: strona A — duży wynik — strona B (obie strony zawsze tej samej wysokości). */
function renderH2HHero({ avatarA, nameA, scoreA, avatarB, nameB, scoreB, label }) {
  const side = (avatar, name) => `
        <div class="h2h-hero__side">
          ${avatar}
          <span class="h2h-hero__name">${escAttr(name)}</span>
        </div>`;
  const num = (own, other) => `<span class="h2h-hero__num${own > other ? ' h2h-hero__num--lead' : ''}">${own}</span>`;
  return `
      <div class="h2h-result__hero h2h-hero">
        ${side(avatarA, nameA)}
        <div class="h2h-hero__center">
          <div class="h2h-hero__score">${num(scoreA, scoreB)}<span class="h2h-hero__sep">–</span>${num(scoreB, scoreA)}</div>
          <span class="h2h-hero__label">${label}</span>
        </div>
        ${side(avatarB, nameB)}
      </div>`;
}

function getSharedTeamPlayerIds(tA, tB) {
  return (tA?.playerIds || []).filter(id => (tB?.playerIds || []).some(x => Number(x) === Number(id)));
}

/** v364: pary ze wspólnym zawodnikiem nigdy nie zagrają przeciwko sobie — porównujemy ich wszystkie mecze w sezonie. */
function renderH2HSharedTeamsComparison(tA, tB, sharedIds) {
  const pool = getStatsSeasonMatches();
  const a = computeTeamStats(tA.id, pool);
  const b = computeTeamStats(tB.id, pool);
  const nameA = getTeamDisplayLines(tA).title;
  const nameB = getTeamDisplayLines(tB).title;
  const who = sharedIds.map(id => escAttr(getPlayerName(id))).join(' i ');
  const played = a.matchesPlayed || b.matchesPlayed;
  const avatar = (t, cls) => renderTeamEntityAvatar(t, cls, { border: t === tA ? 'side-a' : 'side-b' });
  return `
    ${renderSeasonBar()}
    <div class="h2h-result">
      ${renderH2HStickyBar(avatar(tA, 'avatar-xs'), escAttr(nameA), avatar(tB, 'avatar-xs'), escAttr(nameB))}
      ${renderH2HHero({
        avatarA: avatar(tA, 'avatar-lg'), nameA, scoreA: a.matchesWon,
        avatarB: avatar(tB, 'avatar-lg'), nameB, scoreB: b.matchesWon,
        label: 'wygrane mecze',
      })}
      <div class="h2h-shared">
        <span class="h2h-shared__avatars">${sharedIds.map(id => renderAvatarHtml(getPlayerName(id), getPlayerAvatarUrl(id), 'avatar-sm')).join('')}</span>
        <p class="h2h-shared__text">Te drużyny nie mogą zagrać przeciwko sobie, bo w obu gra <strong>${who}</strong>. Poniżej porównanie statystyk obu drużyn.</p>
      </div>
      ${played
        ? renderH2HComparisonStats(a, b, { scope: 'h2h-team', pointsLabel: 'Punkty w deblu', separate: true })
        : `<p class="match-detail__empty">Żadna z tych drużyn jeszcze nie grała${statsSeasonSuffix()}.</p>`}
    </div>`;
}

function renderH2HComparisonStats(a, b, { scope, pointsLabel, separate = false }) {
  const rivals = scope === 'h2h-team' || pointsLabel === 'Punkty w deblu';
  const marginRows = [];
  if (a.maxMargin > 0 || b.maxMargin > 0) {
    marginRows.push(['Najwyższa przewaga', a.maxMargin || 0, b.maxMargin || 0]);
  }
  if (a.avgMargin != null || b.avgMargin != null) {
    marginRows.push(['Średnia przewaga', a.avgMargin ?? '—', b.avgMargin ?? '—']);
  }
  marginRows.push(['Wygrane na przewagi', a.marginSets, b.marginSets]);

  const effectiveness = [];
  if (a.matchWinRate != null || b.matchWinRate != null) {
    effectiveness.push(['Skuteczność meczów', `${a.matchWinRate ?? 0}%`, `${b.matchWinRate ?? 0}%`]);
  }
  if (a.setWinRate != null || b.setWinRate != null) {
    effectiveness.push(['Skuteczność setów', `${a.setWinRate ?? 0}%`, `${b.setWinRate ?? 0}%`]);
  }

  const sections = [
    {
      title: 'Mecze i sety',
      rows: [
        ...(separate ? [['Rozegrane mecze', a.matchesPlayed, b.matchesPlayed]] : []),
        ...((a.matchesDrawn || 0) > 0 ? [['Remisy', a.matchesDrawn, b.matchesDrawn]] : []),
        ['Wygrane sety', a.setsWon, b.setsWon],
      ],
    },
  ];
  if (effectiveness.length) {
    sections.push({ title: 'Skuteczność', rows: effectiveness });
  }
  sections.push(
    {
      // v331: tempo i średnia na set strony w konfrontacji to tylko przeliczone punkty (ten sam czas i te same sety)
      title: 'Punkty',
      rows: [
        [pointsLabel, a.totalPoints, b.totalPoints],
      ],
    },
    {
      title: 'Przewagi',
      rows: marginRows,
    },
    {
      title: 'Pierwszy serwis w secie',
      rows: [
        ['Sety wygrane z pierwszym serwisem', a.serveWins, b.serveWins],
        ['Sety wygrane bez pierwszego serwisu', a.serveWinsNoShuttle, b.serveWinsNoShuttle],
      ],
    },
  );
  if (a.pbpSets > 0 || b.pbpSets > 0) {
    const rowsA = pbpStatRows(a, rivals);
    const rowsB = pbpStatRows(b, rivals);
    const labels = [...new Set([...rowsA, ...rowsB].map(r => r[0]))].filter(l => l !== 'Średni czas punktu');
    const val = (rows, l) => rows.find(r => r[0] === l)?.[1] ?? '—';
    sections.push({
      title: 'Punkt po punkcie',
      note: pbpSectionNote(Math.max(a.pbpSets, b.pbpSets)),
      rows: labels.map(l => [l, val(rowsA, l), val(rowsB, l)]),
    });
  }
  return `<div class="h2h-result__stats">${sections.map(section => `
    <div class="info-stats-group">
      <p class="info-stats-group__label">${section.title}</p>
      ${section.note ? `<p class="info-note">${section.note}</p>` : ''}
      <div class="info-stats info-stats--compact">
        ${section.rows.map(([label, valA, valB]) => renderInfoStatRow(label, valA, valB, null, scope)).join('')}
      </div>
    </div>
  `).join('')}</div>`;
}

/** Okno z kafelkami (konfrontacja, filtry); szukanie, gdy pozycji jest dużo. */
const PICK_SEARCH_FROM = 13;

function renderPickTile({ id, attr, avatar, name, meta = '', active = false, check = false, disabled = false }) {
  return `<button type="button" class="pick-tile${check ? ' pick-tile--check' : ''}${active ? ' pick-tile--active' : ''}" ${attr}="${id}" data-search="${escAttr(normalizeSearchText(`${name} ${meta}`))}"${check ? ` aria-pressed="${active}"` : ''}${disabled ? ' disabled' : ''}>
        ${avatar}${check ? '<span class="pick-tile__check" aria-hidden="true">✓</span>' : ''}<span class="pick-tile__name">${escAttr(name)}</span>${meta ? `<span class="pick-tile__meta">${escAttr(meta)}</span>` : ''}
      </button>`;
}

function renderPickDialog({ title, sections, closeAction, emptyText, cls = '', footer = '' }) {
  const count = sections.reduce((n, s) => n + s.tiles.length, 0);
  const body = sections.filter(s => s.tiles.length)
    .map(s => `<div data-pick-section>${s.title ? `<div class="pick-grid__section">${s.title}</div>` : ''}<div class="pick-grid">${s.tiles.join('')}</div></div>`).join('');
  return `
    <div class="plan-picker plan-picker--center pick-dialog${cls}" role="dialog" aria-label="${title}">
      <button type="button" class="plan-picker__backdrop" data-action="${closeAction}" aria-label="Zamknij"></button>
      <div class="plan-picker__panel plan-picker__panel--dialog plan-overlay-glass">
        <button class="match-info-glass__close" data-action="${closeAction}" type="button" aria-label="Zamknij">${PLAN_OVERLAY_CLOSE}</button>
        <div class="plan-picker__head"><strong>${title}</strong></div>
        ${count >= PICK_SEARCH_FROM ? '<input class="profile-card__input pick-dialog__search" type="search" placeholder="Szukaj" aria-label="Szukaj" autocomplete="off">' : ''}
        <div class="plan-picker__list plan-picker__list--scroll">
          ${body || `<p class="match-detail__empty">${emptyText}</p>`}
          <p class="match-detail__empty pick-dialog__none" hidden>Nikogo nie znaleziono.</p>
        </div>
        ${footer}
      </div>
    </div>`;
}

/** Jedno okno naraz; pusty html = zamknij. */
function mountPickDialog(html) {
  let root = document.getElementById('pick-dialog-root');
  if (!html) { root?.remove(); return; }
  if (!root) {
    root = document.createElement('div');
    root.id = 'pick-dialog-root';
    document.body.appendChild(root);
  }
  root.innerHTML = html;
}

function splitPlayersForTiles(list) {
  const sorted = [...list].sort((a, b) => a.displayName.localeCompare(b.displayName, 'pl'));
  return [{ title: 'Zawodnicy', list: sorted.filter(p => !p.isGuest) }, { title: 'Goście', list: sorted.filter(p => p.isGuest) }];
}

function renderH2HPickerDialog() {
  const side = h2hPickerOpen;
  const isTeams = h2hEntityView === 'teams';
  const [own, other] = isTeams
    ? (side === 'a' ? [h2hTeamA, h2hTeamB] : [h2hTeamB, h2hTeamA])
    : (side === 'a' ? [h2hPlayerA, h2hPlayerB] : [h2hPlayerB, h2hPlayerA]);
  const attr = 'data-h2h-pick';
  const sections = isTeams
    ? [{ tiles: teams.filter(t => t.id !== other).map(t => ({ t, ...getTeamDisplayLines(t) })).sort((a, b) => a.title.localeCompare(b.title, 'pl'))
      .map(({ t, title, subtitle }) => renderPickTile({ id: t.id, attr, avatar: renderTeamEntityAvatar(t, 'avatar-sm'), name: title, meta: subtitle || '', active: t.id === own })) }]
    : splitPlayersForTiles(players.filter(p => p.id !== other)).map(s => ({
      title: s.title,
      tiles: s.list.map(p => renderPickTile({ id: p.id, attr, avatar: renderAvatarHtml(p.displayName, getPlayerAvatarUrl(p.id), 'avatar-sm'), name: p.displayName, active: p.id === own })),
    }));
  return renderPickDialog({
    title: isTeams ? (side === 'a' ? 'Pierwsza drużyna' : 'Druga drużyna') : (side === 'a' ? 'Pierwszy zawodnik' : 'Drugi zawodnik'),
    sections,
    closeAction: 'h2h-close-picker',
    emptyText: isTeams ? 'Brak zapisanych drużyn.' : 'Brak zawodników.',
    cls: isTeams ? ' pick-dialog--teams' : '',
  });
}

function normalizeSearchText(s) {
  return String(s).toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function mountH2HPicker() {
  mountPickDialog(h2hPickerOpen ? renderH2HPickerDialog() : '');
}

document.addEventListener('click', e => {
  if (e.target.closest?.('[data-action="h2h-close-picker"]')) {
    h2hPickerOpen = null;
    mountH2HPicker();
    return;
  }
  const btn = e.target.closest?.('[data-h2h-pick]');
  if (!btn || !h2hPickerOpen) return;
  const id = parseInt(btn.dataset.h2hPick, 10);
  const isTeams = h2hEntityView === 'teams';
  if (h2hPickerOpen === 'a') { if (isTeams) h2hTeamA = id; else h2hPlayerA = id; }
  else if (isTeams) h2hTeamB = id;
  else h2hPlayerB = id;
  const [a, b] = isTeams ? [h2hTeamA, h2hTeamB] : [h2hPlayerA, h2hPlayerB];
  // po pierwszym wyborze od razu pytamy o drugi
  h2hPickerOpen = !a ? 'a' : !b ? 'b' : null;
  refreshH2HScreenDOM({ refreshComparison: true });
});
document.addEventListener('input', e => {
  if (!e.target.classList?.contains('pick-dialog__search')) return;
  const q = normalizeSearchText(e.target.value.trim());
  const root = document.getElementById('pick-dialog-root');
  const visible = el => !!el.querySelector('.pick-tile:not([hidden])');
  root.querySelectorAll('.pick-tile').forEach(t => { t.hidden = !t.dataset.search.includes(q); });
  root.querySelectorAll('[data-pick-section]').forEach(s => { s.hidden = !visible(s); });
  root.querySelector('.pick-dialog__none').hidden = visible(root);
});

function renderH2HSlot(side) {
  const isTeams = h2hEntityView === 'teams';
  const id = isTeams ? (side === 'a' ? h2hTeamA : h2hTeamB) : (side === 'a' ? h2hPlayerA : h2hPlayerB);
  const item = id ? (isTeams ? getTeam(id) : getPlayer(id)) : null;
  const inner = !item
    ? `<span class="pick-tile__plus" aria-hidden="true">+</span><span class="h2h-slot__name">Wybierz</span>`
    : isTeams
      ? `${renderTeamEntityAvatar(item, 'avatar-sm', { border: `side-${side}` })}<span class="h2h-slot__name">${escAttr(getTeamDisplayLines(item).title)}</span>`
      : `${renderAvatarHtml(item.displayName, getPlayerAvatarUrl(item.id), 'avatar-sm', { border: `side-${side}` })}<span class="h2h-slot__name">${escAttr(item.displayName)}</span>`;
  return `<button type="button" class="h2h-slot${item ? '' : ' h2h-slot--empty'}" data-action="toggle-h2h-picker" data-h2h-side="${side}" aria-haspopup="dialog">${inner}</button>`;
}

function renderH2HPickersBlock() {
  return `
    <div class="h2h-pickers" id="h2h-pickers">${renderH2HSlot('a')}<span class="h2h-pickers__vs" aria-hidden="true">vs</span>${renderH2HSlot('b')}</div>
    ${h2hHasSelection() ? '<button type="button" class="h2h-clear-btn" data-action="clear-h2h-selection">Wyczyść wybór</button>' : ''}`;
}

function renderH2HComparisonBlock() {
  if (h2hEntityView === 'teams') {
    if (h2hTeamA && h2hTeamB) return renderH2HTeamComparison(h2hTeamA, h2hTeamB);
    return '<p class="match-detail__empty">Wybierz dwie drużyny, aby zobaczyć statystyki bezpośrednich pojedynków.</p>';
  }
  if (h2hPlayerA && h2hPlayerB) return renderH2HComparison(h2hPlayerA, h2hPlayerB);
  return '<p class="match-detail__empty">Wybierz dwóch zawodników, aby zobaczyć statystyki bezpośrednich pojedynków.</p>';
}

function refreshH2HScreenDOM({ refreshComparison = false } = {}) {
  syncH2HEntityToggleButtons();
  const wrap = document.getElementById('h2h-pickers-wrap');
  if (wrap) wrap.innerHTML = renderH2HPickersBlock();
  if (refreshComparison) {
    const comp = document.getElementById('h2h-comparison');
    if (comp) comp.innerHTML = renderH2HComparisonBlock();
  }
  mountH2HPicker();
  return true;
}

function updateH2HPickersDOM(opts = {}) {
  return refreshH2HScreenDOM(opts);
}

/** v344: filtry konfrontacji (sezon, okres, uczestnicy…) — działają na porównanie i na historię pojedynków. */
function renderH2HFilterBar(historyKey, meta) {
  entityHistoryMeta[historyKey] = meta;
  const locked = resolveEntityHistoryLockedIds(meta);
  const state = getEntityHistoryState(historyKey);
  const f = state.filters;
  const active = countEntityHistoryActiveFilters(f, locked);
  const day = iso => formatDate(iso, { weekday: false });
  const period = f.dateFrom && f.dateTo ? `${day(f.dateFrom)} – ${day(f.dateTo)}`
    : f.dateFrom ? `od ${day(f.dateFrom)}` : f.dateTo ? `do ${day(f.dateTo)}` : '';
  return `
    <div class="h2h-filterbar">
      <div class="h2h-filterbar__row">
        <span class="h2h-filterbar__label">${statsSeasonLabel()}${period ? ` · ${period}` : ''}</span>
        ${renderFilterToggle({ open: state.filtersOpen, active, attrs: `data-action="toggle-entity-history-filters" data-history-key="${historyKey}"`, label: 'Filtry konfrontacji' })}
      </div>
      ${state.filtersOpen ? renderEntityHistoryFiltersPanel(historyKey, locked) : ''}
    </div>`;
}

function getH2HFilteredPool(historyKey, meta) {
  return filterEntityHistoryMatches(getStatsSeasonMatches(), getEntityHistoryState(historyKey).filters, resolveEntityHistoryLockedIds(meta), meta);
}

function h2hEmptyText(historyKey, meta, who) {
  return countEntityHistoryActiveFilters(getEntityHistoryState(historyKey).filters, resolveEntityHistoryLockedIds(meta))
    ? 'Brak pojedynków spełniających filtry.'
    : `Brak wspólnych meczów między tymi ${who}${statsSeasonSuffix()}.`;
}

function renderH2HTeamComparison(idA, idB) {
  const tA = getTeam(idA);
  const tB = getTeam(idB);
  if (!tA || !tB) return '';
  const shared = getSharedTeamPlayerIds(tA, tB);
  if (shared.length) return renderH2HSharedTeamsComparison(tA, tB, shared);
  const historyKey = `h2h-t:${idA}:${idB}`;
  const meta = { type: 'h2h-team', idA, idB };
  const filterBar = renderH2HFilterBar(historyKey, meta);
  const h2h = computeTeamH2HStats(idA, idB, getH2HFilteredPool(historyKey, meta));
  if (!h2h) return '<p class="match-detail__empty">Wybierz dwie różne drużyny.</p>';
  if (!h2h.matches.length) {
    return `${filterBar}<p class="match-detail__empty">${h2hEmptyText(historyKey, meta, 'drużynami')}</p>`;
  }
  const a = h2h.a;
  const b = h2h.b;
  const titleA = getTeamDisplayLines(tA).title;
  const titleB = getTeamDisplayLines(tB).title;
  return `
    ${filterBar}
    <div class="h2h-result">
      ${renderH2HStickyBar(renderTeamEntityAvatar(tA, 'avatar-xs', { border: 'side-a' }), escAttr(titleA), renderTeamEntityAvatar(tB, 'avatar-xs', { border: 'side-b' }), escAttr(titleB))}
      ${renderH2HHero({
        avatarA: renderTeamEntityAvatar(tA, 'avatar-lg', { border: 'side-a' }), nameA: titleA, scoreA: a.matchesWon,
        avatarB: renderTeamEntityAvatar(tB, 'avatar-lg', { border: 'side-b' }), nameB: titleB, scoreB: b.matchesWon,
        label: 'wygrane mecze',
      })}
      ${renderH2HComparisonStats(a, b, {
        scope: 'h2h-team',
        pointsLabel: 'Punkty w deblu',
      })}
      ${renderEntityMatchHistorySection({
        historyKey,
        meta,
        title: 'Historia pojedynków',
      })}
    </div>`;
}

function renderH2HComparison(idA, idB) {
  const pA = getPlayer(idA);
  const pB = getPlayer(idB);
  if (!pA || !pB) return '';
  const historyKey = `h2h-p:${idA}:${idB}`;
  const meta = { type: 'h2h-player', idA, idB, formatView: h2hFormatView };
  const filterBar = renderH2HFilterBar(historyKey, meta);
  const h2h = computeH2HStats(idA, idB, getH2HFilteredPool(historyKey, meta));
  if (!h2h) return '<p class="match-detail__empty">Wybierz dwóch różnych zawodników.</p>';
  if (!h2h.matches.length) {
    return `${filterBar}<p class="match-detail__empty">${h2hEmptyText(historyKey, meta, 'zawodnikami')}</p>`;
  }
  const formatMatches = filterMatchesByStatsFormat(h2h.matches, h2hFormatView);
  const bucket = pickH2HStatsBucket(h2h, h2hFormatView);
  const a = bucket.a;
  const b = bucket.b;
  const formatEmpty = formatMatches.length === 0;
  return `
      ${filterBar}
      ${renderStatsFormatToggle(h2hFormatView, 'set-h2h-format')}
      ${formatEmpty ? `<p class="match-detail__empty">${statsFormatEmptyMessage(h2hFormatView)}</p>` : `
    <div class="h2h-result">
      ${renderH2HStickyBar(renderAvatarHtml(pA.displayName, getPlayerAvatarUrl(idA), 'avatar-xs', { border: 'side-a' }), escAttr(pA.displayName), renderAvatarHtml(pB.displayName, getPlayerAvatarUrl(idB), 'avatar-xs', { border: 'side-b' }), escAttr(pB.displayName))}
      ${renderH2HHero({
        avatarA: renderAvatarHtml(pA.displayName, getPlayerAvatarUrl(idA), 'avatar-lg', { border: 'side-a' }), nameA: pA.displayName, scoreA: a.matchesWon,
        avatarB: renderAvatarHtml(pB.displayName, getPlayerAvatarUrl(idB), 'avatar-lg', { border: 'side-b' }), nameB: pB.displayName, scoreB: b.matchesWon,
        label: 'wygrane mecze',
      })}
      ${renderH2HComparisonStats(a, b, {
        scope: 'h2h-player',
        pointsLabel: h2hFormatView === 'singles' ? 'Punkty w singlu' : h2hFormatView === 'doubles' ? 'Punkty w deblu' : 'Punkty łącznie',
      })}
      ${renderEntityMatchHistorySection({
        historyKey,
        meta,
        title: 'Historia pojedynków',
      })}
    </div>`}
  `;
}

/** < 0 → a wyżej, 0 → to samo miejsce (ex aequo tylko przy równych wszystkich czterech wartościach). */
function compareRankingStats(sa, sb) {
  // wygrane sety (premiują granie) → skuteczność setów → wygrane mecze → zdobyte punkty (v372)
  const share = x => (x.setsPlayed ? x.setsWon / x.setsPlayed : 0);
  return (sb.setsWon - sa.setsWon) || (share(sb) - share(sa)) || (sb.matchesWon - sa.matchesWon)
    || ((sb.totalPoints || 0) - (sa.totalPoints || 0));
}

/** v372: miejsca zawodników w wybranym formacie (tylko ci, którzy w nim grali). */
function getPlayerRanking(pool, formatView, all = players.map(p => ({ p, stats: computePlayerStats(p.id, pool) }))) {
  return sortPlayersForRanking(
    all.filter(x => playerHasVisibleStats(pickParticipantStatsBucket(x.stats, formatView))).map(x => ({ ...x })),
    formatView,
  );
}

function getTeamRanking(pool) {
  return sortPlayersForRanking(
    teams
      .map(t => ({ team: t, p: { displayName: getTeamDisplayLines(t).title }, stats: computeTeamStats(t.id, pool) }))
      .filter(x => playerHasVisibleStats(x.stats)),
  );
}

/** v372: miejsce w rankingu w profilu — jeden niski pasek; dotknięcie otwiera ranking. */
function renderRankCard(type, id) {
  const pool = getStatsSeasonMatches();
  const cell = (label, list, entry, format) => `
        <button type="button" class="rank-card__cell" data-action="open-ranking" data-ranking-entity="${type}s" data-stats-format="${format}">
          <span class="rank-card__label">${label}</span>
          <span class="rank-card__value${entry?.rank === 1 ? ' rank-card__value--1' : ''}">${entry ? `${entry.rank}. <small>z ${list.length}</small>` : '—'}</span>
        </button>`;
  let cells;
  if (type === 'team') {
    const list = getTeamRanking(pool);
    cells = cell('Ranking drużyn', list, list.find(x => x.team.id === id), 'combined');
  } else {
    const all = players.map(p => ({ p, stats: computePlayerStats(p.id, pool) }));
    cells = [['combined', 'Łącznie'], ['singles', 'Singiel'], ['doubles', 'Debel']].map(([format, label]) => {
      const list = getPlayerRanking(pool, format, all);
      return cell(label, list, list.find(x => x.p.id === id), format);
    }).join('');
  }
  return `
    <div class="rank-card rank-card--${type}" id="rank-card">
      <p class="rank-card__title">Miejsce w rankingu · ${isAllSeasonsView() ? 'wszystkie sezony' : `sezon ${getActiveStatsSeason()}`}</p>
      <div class="rank-card__cells">${cells}</div>
    </div>`;
}

function refreshRankCard() {
  const el = document.getElementById('rank-card');
  if (el) el.outerHTML = openTeamId ? renderRankCard('team', openTeamId) : renderRankCard('player', openPlayerId);
}

function sortPlayersForRanking(list, formatView = 'combined') {
  const stats = x => pickParticipantStatsBucket(x.stats, formatView);
  const sorted = [...list].sort((a, b) => compareRankingStats(stats(a), stats(b))
    || a.p.displayName.localeCompare(b.p.displayName, 'pl'));
  sorted.forEach((x, i) => {
    const prev = sorted[i - 1];
    x.rank = prev && compareRankingStats(stats(prev), stats(x)) === 0 ? prev.rank : i + 1;
  });
  return sorted;
}

function renderStatsMenu() {
  return `
    <div class="menu-list">
      <button class="menu-card" data-stats-view="global" type="button">
        <div class="menu-card__icon">${STATS_GLOBAL_ICON}</div>
        <div class="menu-card__text"><h2>Statystyki globalne</h2><p>Mecze, sety, punkty i czasy z całej ligi</p></div>
        <svg class="menu-card__chevron" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6l6 6-6 6"/></svg>
      </button>
      <button class="menu-card" data-stats-view="players" type="button">
        <div class="menu-card__icon">${STATS_RANKING_ICON}</div>
        <div class="menu-card__text"><h2>Rankingi</h2><p>Najlepsi zawodnicy i najlepsze drużyny</p></div>
        <svg class="menu-card__chevron" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6l6 6-6 6"/></svg>
      </button>
      <button class="menu-card" data-stats-view="h2h" type="button">
        <div class="menu-card__icon">${STATS_H2H_ICON}</div>
        <div class="menu-card__text"><h2>Konfrontacja</h2><p>Porównaj zawodników lub drużyny w bezpośrednich meczach</p></div>
        <svg class="menu-card__chevron" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6l6 6-6 6"/></svg>
      </button>
    </div>
  `;
}

function renderStatsGlobal() {
  return `
    <div class="sub-screen">
      <div class="back-bar"><button class="back-btn" data-action="stats-back" type="button"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 6l-6 6 6 6"/></svg>Statystyki</button></div>
      ${renderStatsControls()}
      <div id="stats-format-content">${renderStatsGlobalContent()}</div>
    </div>
  `;
}

function renderStatsPlayers() {
  const isTeams = rankingEntityView === 'teams';
  return `
    <div class="sub-screen ranking-screen">
      <div class="back-bar"><button class="back-btn" data-action="stats-back" type="button"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 6l-6 6 6 6"/></svg>Statystyki</button></div>
      <div class="ranking-controls">
        ${renderToggleBar([{ id: 'players', label: 'Zawodnicy' }, { id: 'teams', label: 'Drużyny' }], rankingEntityView, 'set-ranking-entity', 'ranking-entity')}
        ${renderStatsControls({ format: !isTeams })}
      </div>
      <div id="stats-format-content">${renderStatsPlayersContent()}</div>
    </div>
  `;
}

document.addEventListener('click', e => {
  const swap = e.target.closest?.('[data-action="ranking-swap"]');
  if (swap) {
    if (swap.dataset.swap === 'sets') rankingColShare = !rankingColShare;
    else rankingColPoints = !rankingColPoints;
    const table = document.getElementById('ranking-table');
    table?.classList.toggle('leaderboard--share', rankingColShare);
    table?.classList.toggle('leaderboard--points', rankingColPoints);
    return;
  }
  const entity = e.target.closest?.('[data-action="set-ranking-entity"]');
  if (entity) {
    const next = entity.dataset.rankingEntity === 'teams' ? 'teams' : 'players';
    if (next === rankingEntityView) return;
    rankingEntityView = next;
    // bez przebudowy ekranu: przełącznik, rząd sezonu i tabela
    entity.parentElement.querySelectorAll('[data-action="set-ranking-entity"]').forEach(b => {
      const on = b === entity;
      b.classList.toggle('stats-format-toggle__btn--active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const controls = document.getElementById('stats-controls');
    if (controls) controls.outerHTML = renderStatsControls({ format: next === 'players' });
    const panel = document.getElementById('stats-format-content');
    if (panel) panel.innerHTML = renderStatsPlayersContent();
    saveUiState();
    return;
  }
  const team = e.target.closest?.('[data-action="stats-open-team"]');
  if (team) {
    currentTab = 'players';
    playersRosterTab = 'teams';
    openPlayerId = null;
    openTeamId = parseInt(team.dataset.teamId, 10);
    statsSubView = null;
    render();
    return;
  }
  const rank = e.target.closest?.('[data-action="open-ranking"]');
  if (rank) {
    rankingEntityView = rank.dataset.rankingEntity === 'teams' ? 'teams' : 'players';
    statsFormatView = rank.dataset.statsFormat;
    openPlayerId = null;
    openTeamId = null;
    currentTab = 'stats';
    statsSubView = 'players';
    seasonViewKey = null; // zostaje sezon wybrany w profilu
    render();
  }
});

function renderStatsH2H() {
  return `
    <div class="sub-screen h2h-screen">
      <div class="back-bar"><button class="back-btn" data-action="stats-back" type="button"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 6l-6 6 6 6"/></svg>Statystyki</button></div>
      <div class="h2h-entity-toggle" id="h2h-entity-toggle">${renderH2HEntityToggle()}</div>
      <div id="h2h-pickers-wrap">${renderH2HPickersBlock()}</div>
      <div id="h2h-comparison">${renderH2HComparisonBlock()}</div>
    </div>
  `;
}

function getPlayerFormDraft() {
  if (rosterRotationOpen && rosterRotationDraft) return rosterRotationDraft;
  if (newTeamOpen && newTeamDraft) return newTeamDraft;
  if (newMatchOpen && newMatchDraft) return newMatchDraft;
  return null;
}

function newTeamDefault() {
  return {
    date: todayIso(),
    name: '',
    avatarUrl: null,
    slots: { p1: null, p2: null },
    pendingGuests: {},
    provisionalGuestIds: [],
    guestSlot: null,
    guestName: '',
    guestError: '',
    openPlayerPickerSlot: null,
  };
}

function syncNewTeamDraftFromDom() {
  if (!newTeamDraft) return;
  const nameEl = document.getElementById('new-team-name');
  if (nameEl) newTeamDraft.name = sanitizePlayerOrTeamNameInput(nameEl.value);
  const guestInput = document.querySelector('[data-team-guest-slot]');
  if (guestInput) newTeamDraft.guestName = sanitizePlayerOrTeamNameInput(guestInput.value);
}

function updateNewTeamFormDOM() {
  const formEl = document.getElementById('new-team-form-body');
  if (formEl && newTeamDraft) {
    const guestSlot = newTeamDraft.guestSlot;
    const openSlot = newTeamDraft.openPlayerPickerSlot;
    formEl.innerHTML = renderNewTeamFormBody(newTeamDraft);
    if (guestSlot) {
      const input = formEl.querySelector(`[data-team-guest-slot="${guestSlot}"]`);
      if (input) input.focus();
    }
    ensureNewTeamPickerVisible();
  }
}

function ensureNewTeamPickerVisible() {
  syncFormPickerScrollPads(document.getElementById('new-team-glass'));
}

function closeTeamFormPickers() {
  if (!newTeamDraft) return false;
  if (!newTeamDraft.openPlayerPickerSlot) return false;
  newTeamDraft.openPlayerPickerSlot = null;
  updateNewTeamFormDOM();
  return true;
}

function renderNewTeamPlayerSlot(draft, slot, label) {
  const isGuestMode = draft.guestSlot === slot;
  return `
    <div class="new-match__field">
      <label class="profile-card__label">${label}</label>
      ${isGuestMode ? `
        <input class="profile-card__input dropdown-picker__guest-input" type="text" data-team-guest-slot="${slot}" placeholder="Imię gościa" value="${escAttr(draft.guestName)}" maxlength="${MAX_PLAYER_TEAM_NAME_LEN}" autocomplete="off">
        ${draft.guestError ? `<p class="new-match__error">${escAttr(draft.guestError)}</p>` : ''}
      ` : renderPlayerPickerDropdown(draft, slot)}
    </div>`;
}

function renderNewTeamFormAvatar(draft) {
  const playerIds = [draft.slots.p1, draft.slots.p2].filter(Boolean);
  if (draft.avatarUrl) {
    return renderProfileAvatarStack({
      avatarHtml: renderAvatarHtml(draft.name || 'Drużyna', draft.avatarUrl, 'avatar-lg', { shape: AVATAR_SHAPE_TEAM, border: 'plain' }),
      changeAction: 'new-team-avatar',
      removeAction: 'new-team-remove-avatar',
    });
  }
  if (playerIds.length === 2) {
    return `
      <div class="profile-avatar-stack">
        <button class="profile-panel__avatar-wrap profile-panel__avatar-wrap--team new-team-form__avatar-btn" data-action="new-team-avatar" type="button">
          ${renderPlayerAvatars(playerIds, 'avatar-lg', { border: 'plain' })}
          <span class="profile-panel__camera">${PROFILE_CAMERA_ICON}</span>
        </button>
      </div>`;
  }
  return `
    <button class="new-team-form__avatar-empty" data-action="new-team-avatar" type="button" aria-label="Dodaj zdjęcie drużyny">
      <span class="new-team-form__avatar-empty-ring">
        <span class="new-team-form__avatar-empty-icon">${PROFILE_CAMERA_ICON}</span>
      </span>
      <span class="new-team-form__avatar-empty-hint">Zdjęcie drużyny</span>
    </button>`;
}

function renderNewTeamFormBody(draft) {
  return `
    <div class="new-team-form__avatar-hero">
      ${renderNewTeamFormAvatar(draft)}
    </div>
    <div class="new-match__field">
      <label class="profile-card__label" for="new-team-name">Nazwa drużyny</label>
      ${renderTeamNameField({
        inputId: 'new-team-name',
        placeholder: 'Nazwa drużyny (opcjonalnie)',
        value: draft.name,
        autoLabel: draft.slots.p1 && draft.slots.p2 ? formatTeamLabel([draft.slots.p1, draft.slots.p2], draft) : '',
        diceAction: 'random-new-team-name',
        clearAction: 'clear-new-team-name',
      })}
    </div>
    <p class="section-label section-label--muted">Skład drużyny</p>
    ${renderNewTeamPlayerSlot(draft, 'p1', 'Zawodnik 1')}
    ${renderNewTeamPlayerSlot(draft, 'p2', 'Zawodnik 2')}`;
}

function renderNewTeamForm() {
  const draft = newTeamDraft || newTeamDefault();
  return `
    <div class="new-match-layer new-team-layer">
      <div class="new-match-layer__scroll">
        <div class="form-picker-scroll-pad form-picker-scroll-pad--top" aria-hidden="true"></div>
        <div class="new-match-glass" id="new-team-glass">
          <button class="match-info-glass__close" data-action="close-new-team" type="button" aria-label="Zamknij">${CLOSE_ICON}</button>
          <h2 class="new-match__title">Nowa drużyna</h2>
          <div id="new-team-form-body">${renderNewTeamFormBody(draft)}</div>
          <button class="btn btn--primary btn--full new-team-form__save" data-action="create-team" type="button">Zapisz drużynę</button>
        </div>
        <div class="form-picker-scroll-pad form-picker-scroll-pad--bottom" aria-hidden="true"></div>
      </div>
    </div>`;
}

function resolveTeamDraftPlayerIds(draft) {
  return [draft.slots.p1, draft.slots.p2].filter(Boolean);
}

function createTeamFromDraft() {
  syncNewTeamDraftFromDom();
  const draft = newTeamDraft;
  if (!draft?.slots.p1 || !draft.slots.p2) {
    appAlert('Wybierz obu zawodników drużyny');
    return;
  }
  if (draft.slots.p1 === draft.slots.p2) {
    appAlert('Wybierz różnych zawodników');
    return;
  }
  for (const slot of ['p1', 'p2']) {
    if (!getPlayer(draft.slots[slot])) {
      appAlert('Potwierdź wszystkich gości przed zapisem');
      return;
    }
  }
  const busyIds = getDraftBusyPlayerIds(draft);
  const busyPick = [draft.slots.p1, draft.slots.p2].find(id => busyIds.has(id));
  if (busyPick) {
    appAlert(`${getPlayerName(busyPick)} jest w grze w innym meczu`, 'warn');
    return;
  }
  const playerIds = resolveTeamDraftPlayerIds(draft);
  const existing = findTeamByPlayerIds(playerIds);
  if (existing) {
    appAlert(`Drużyna z tym składem już istnieje: „${existing.name}”`);
    return;
  }
  const rawName = draft.name.trim() || formatTeamLabel(playerIds);
  const nameErr = teamNameError(rawName);
  if (nameErr) {
    appAlert(nameErr);
    return;
  }
  const name = clampPlayerOrTeamName(rawName);
  const id = nextTeamId();
  const team = { id, name, avatarUrl: draft.avatarUrl || null, playerIds: [...playerIds] };
  teams.push(team);
  touchTeamUpdated(team);
  commitDraftGuests(draft, playerIds);
  newTeamOpen = false;
  newTeamDraft = null;
  openTeamId = id;
  playersRosterTab = 'teams';
  saveState({ immediatePush: true });
  showToast('Drużyna zapisana', 'success');
  render();
}

function confirmGuestFromSlot(draft, slot) {
  const trimmed = clampPlayerOrTeamName(draft.guestName);
  if (!trimmed) {
    draft.guestSlot = null;
    draft.guestName = '';
    draft.guestError = '';
    return true;
  }
  const result = findOrCreateGuestPlayer(trimmed);
  if (!result.ok) {
    draft.guestError = result.error || 'Nie udało się dodać gościa';
    return false;
  }
  draft.slots[slot] = result.player.id;
  if (result.created) trackProvisionalDraftGuest(draft, result.player.id);
  else untrackProvisionalDraftGuest(draft, result.player.id);
  if (draft.pendingGuests) delete draft.pendingGuests[slot];
  draft.guestSlot = null;
  draft.guestName = '';
  draft.guestError = '';
  draft.openPlayerPickerSlot = null;
  return true;
}

/** v336: rodzaj drużyny wynika ze składu — para zapisana jako drużyna → jej nazwa; nowa para → pole na nazwę. */
function syncDraftSideTeam(draft, side) {
  if (!draft || draft.type !== 'doubles') return;
  const k = side === 'A' ? 'A' : 'B';
  const slots = k === 'A' ? ['a1', 'a2'] : ['b1', 'b2'];
  const ids = [draft.slots[slots[0]], draft.slots[slots[1]]];
  const team = ids[0] && ids[1] ? findTeamByPlayerIds(ids) : null;
  if (team) {
    if (draft[`teamId${k}`] !== team.id) {
      draft[`teamId${k}`] = team.id;
      draft[`teamMeta${k}`] = { name: team.name, avatarUrl: team.avatarUrl || null };
    }
    draft[`teamMode${k}`] = 'existing';
    return;
  }
  if (draft[`teamId${k}`]) draft[`teamMeta${k}`] = { name: '', avatarUrl: null };
  draft[`teamId${k}`] = null;
  draft[`teamMode${k}`] = 'create';
  if (!draft[`saveTeamTouched${k}`]) draft[`saveTeam${k}`] = true;
}

function renderDoublesTeamBlock(draft, side, label) {
  syncDraftSideTeam(draft, side);
  const slots = side === 'A' ? ['a1', 'a2'] : ['b1', 'b2'];
  const teamId = side === 'A' ? draft.teamIdA : draft.teamIdB;
  const meta = side === 'A' ? draft.teamMetaA : draft.teamMetaB;
  const ids = [draft.slots[slots[0]], draft.slots[slots[1]]];
  const both = !!(ids[0] && ids[1]);
  const team = teamId ? getTeam(teamId) : null;
  const avatarAction = side === 'A' ? 'team-avatar-a' : 'team-avatar-b';
  const nameField = side === 'A' ? 'team-a-name' : 'team-b-name';
  let info = '';
  if (draft.lineupDrawing) {
    info = '<p class="team-card__drawing">Losowanie…</p>';
  } else if (team) {
    info = `
      <div class="team-card__existing">
        ${renderTeamTileAvatar(team)}
        <div class="team-card__existing-text">
          <strong>${escAttr(getTeamDisplayLines(team, draft).title)}</strong>
          <span>zapisana drużyna</span>
        </div>
      </div>`;
  } else if (both) {
    info = `
      <div class="team-card__new">
        <p class="team-card__new-label">Nowa drużyna — zapisze się sama; nazwa i zdjęcie opcjonalne</p>
        <div class="new-match__team-meta">
          ${renderTeamNameField({
            inputAttrs: `data-new-match-field="${nameField}"`,
            placeholder: 'Nazwa drużyny',
            value: meta.name,
            autoLabel: formatTeamLabel(ids, draft),
            diceAction: 'random-team-name',
            diceAttrs: `data-side="${side}"`,
            clearAction: 'clear-new-match-team-name',
            clearAttrs: `data-side="${side}"`,
          })}
          <button class="new-match__team-avatar-btn" data-action="${avatarAction}" type="button" aria-label="Zdjęcie drużyny">
            ${meta.avatarUrl
              ? renderAvatarHtml(meta.name || 'Drużyna', meta.avatarUrl, 'avatar-xs', { shape: AVATAR_SHAPE_TEAM, border: 'accent' })
              : '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>'}
          </button>
        </div>
      </div>`;
  }
  const openSlot = slots.includes(draft.openPlayerPickerSlot) ? draft.openPlayerPickerSlot : null;
  const guestSlot = slots.includes(draft.guestSlot) ? draft.guestSlot : null;
  const slotTile = slot => {
    if (guestSlot === slot) {
      return `<div class="slot-tile slot-tile--guest">
        <input class="profile-card__input dropdown-picker__guest-input" type="text" data-new-match-guest-slot="${slot}" placeholder="Imię gościa" value="${escAttr(draft.guestName || '')}" maxlength="${MAX_PLAYER_TEAM_NAME_LEN}" autocomplete="off">
        ${draft.guestError ? `<p class="new-match__error">${escAttr(draft.guestError)}</p>` : ''}
      </div>`;
    }
    return renderSlotTileButton(draft, slot, draft.lineupDrawing ? ' slot-tile--drawing' : '');
  };
  return `
    <div class="new-match__team team-card">
      <h3 class="new-match__team-title">${label}</h3>
      <div class="dropdown-picker tile-picker team-card__slots" data-player-picker="${side}">
        <div class="team-card__slot-row">${slotTile(slots[0])}${slotTile(slots[1])}</div>
        ${openSlot ? `<div class="tile-picker__panel">${renderTilePickerGrid(draft, openSlot)}</div>` : ''}
      </div>
      ${info}
    </div>`;
}

function renderNewMatchForm() {
  const draft = newMatchDraft || newMatchDefault();
  const isDoubles = draft.type === 'doubles';
  const isArchiveDate = draft.date && draft.date < todayIso();
  return `
    <div class="new-match-layer">
      <div class="new-match-layer__scroll">
        <div class="form-picker-scroll-pad form-picker-scroll-pad--top" aria-hidden="true"></div>
        <div class="new-match-glass" id="new-match-glass">
          <button class="match-info-glass__close" data-action="close-new-match" type="button" aria-label="Zamknij">${CLOSE_ICON}</button>
          <h2 class="new-match__title">Nowy mecz</h2>

          <div id="new-match-date-section">
            ${renderDatePickerSection(draft)}
          </div>

          <p class="profile-card__label">Typ meczu</p>
          <div class="new-match__type-toggle" id="new-match-type-toggle">
            <button class="new-match__type-btn${!isDoubles ? ' new-match__type-btn--active' : ''}" data-action="set-match-type" data-type="singles" type="button">Singiel</button>
            <button class="new-match__type-btn${isDoubles ? ' new-match__type-btn--active' : ''}" data-action="set-match-type" data-type="doubles" type="button">Debel</button>
          </div>

          <div id="new-match-players">
            ${renderNewMatchPlayersSection(draft)}
          </div>

          <button class="btn btn--primary btn--full new-match__submit" id="new-match-submit" data-action="create-match" type="button"${draftSubmitAttrs(draft)}>${isArchiveDate ? 'Dodaj mecz archiwalny' : 'Rozpocznij mecz'}</button>
        </div>
        <div class="form-picker-scroll-pad form-picker-scroll-pad--bottom" aria-hidden="true"></div>
      </div>
    </div>`;
}

function syncNewMatchDraftFromDom() {
  if (!newMatchDraft) return;
  const dateEl = document.querySelector('[data-new-match-field="date"]');
  if (dateEl) newMatchDraft.date = dateEl.value;
  const nameA = document.querySelector('[data-new-match-field="team-a-name"]');
  const nameB = document.querySelector('[data-new-match-field="team-b-name"]');
  if (nameA) newMatchDraft.teamMetaA.name = sanitizePlayerOrTeamNameInput(nameA.value);
  if (nameB) newMatchDraft.teamMetaB.name = sanitizePlayerOrTeamNameInput(nameB.value);
  const guestInput = document.querySelector('[data-new-match-guest-slot]');
  if (guestInput) newMatchDraft.guestName = sanitizePlayerOrTeamNameInput(guestInput.value);
}

function createMatchFromDraft() {
  if (!canCreateMatch()) {
    showToast('Nowy mecz może dodać tylko zalogowany zawodnik z kontem', 'warn');
    return;
  }
  syncNewMatchDraftFromDom();
  const draft = newMatchDraft;
  if (!draft.date) {
    draft.dateError = 'Wybierz datę meczu';
    if (document.getElementById('new-match-glass')) {
      updateNewMatchDateUI();
    } else {
      render();
    }
    return;
  }
  if (draft.date > todayIso()) {
    draft.dateError = 'Nie można dodać meczu w przyszłości';
    if (document.getElementById('new-match-glass')) {
      updateNewMatchDateUI();
    } else {
      render();
    }
    return;
  }
  draft.dateError = '';
  const isDoubles = draft.type === 'doubles';
  const teamA = isDoubles ? [draft.slots.a1, draft.slots.a2] : [draft.slots.a1];
  const teamB = isDoubles ? [draft.slots.b1, draft.slots.b2] : [draft.slots.b1];
  if (teamA.some(id => !id) || teamB.some(id => !id)) {
    appAlert('Skład jest niepełny — uzupełnij wszystkie miejsca w drużynach.', 'warn', 'Niepełny skład');
    return;
  }
  const allIds = [...teamA, ...teamB];
  if (new Set(allIds).size !== allIds.length) {
    appAlert('Ten sam zawodnik nie może grać w obu rolach');
    return;
  }
  for (const id of allIds) {
    if (!getPlayer(id)) {
      appAlert('Nieprawidłowy zawodnik — wybierz ponownie');
      return;
    }
  }
  if (isDraftToday(draft)) {
    const busyIds = getLiveBusyPlayerIds();
    const busyPick = allIds.find(id => busyIds.has(id));
    if (busyPick) {
      appAlert(`${getPlayerName(busyPick)} jest w grze w innym meczu`, 'warn');
      return;
    }
  }
  if (isDoubles) {
    if (draft.teamModeA === 'existing' && !draft.teamIdA) {
      appAlert('Wybierz drużynę A');
      return;
    }
    if (draft.teamModeB === 'existing' && !draft.teamIdB) {
      appAlert('Wybierz drużynę B');
      return;
    }
    const teamAObj = draft.teamIdA ? getTeam(draft.teamIdA) : null;
    const teamBObj = draft.teamIdB ? getTeam(draft.teamIdB) : null;
    if (teamAObj && teamBObj && teamAObj.playerIds.some(id => teamBObj.playerIds.includes(id))) {
      appAlert('Zawodnik nie może grać przeciwko sobie — wybierz inne drużyny');
      return;
    }
    const teamNameErr = validateDraftTeamsBeforeCreate(draft, teamA, teamB);
    if (teamNameErr) {
      appAlert(teamNameErr);
      return;
    }
  }
  const nextId = nextMatchId();
  const isArchive = draft.date < todayIso();
  const match = {
    id: nextId,
    date: draft.date,
    teamA: [...teamA],
    teamB: [...teamB],
    scoreA: 0,
    scoreB: 0,
    sets: [],
    status: 'active',
    result: null,
    winnerId: null,
    isArchive,
    createdAt: Date.now(),
    createdByPlayerId: userSession.playerId ?? null,
  };
  if (draft.type === 'doubles' && draft.presentIds?.length) {
    match.presentIds = normalizePresentIds(draft.presentIds, [...teamA, ...teamB]);
  }
  if (!isArchive) {
    const now = Date.now();
    match.matchClock = { elapsedSec: 0, status: 'idle', lastTickAt: null, startedAt: null };
    match.warmupStartedAt = now;
    match.matchTiming = { restSec: 0, breakPeriods: [], phase: 'warmup', phaseStartedAt: now };
    match.setPoints = DEFAULT_SET_POINTS;
  }
  resolveMatchGuests(match);
  const createdGuestIds = (draft.provisionalGuestIds || []).filter(id => allIds.includes(id));
  if (createdGuestIds.length) {
    match.createdGuestIds = createdGuestIds;
    createdGuestIds.forEach(id => {
      const p = getPlayer(id);
      if (p) p.spawnedInMatchId = match.id;
    });
  }
  commitDraftGuests(draft, allIds);
  if (isDoubles) {
    match.teamMeta = {};
    const metaA = draft.teamMetaA;
    const metaB = draft.teamMetaB;
    const teamIdA = saveTeamFromDraft(draft, 'A', match.teamA);
    const teamIdB = saveTeamFromDraft(draft, 'B', match.teamB);
    match.teamMeta.A = {
      name: clampPlayerOrTeamName((teamIdA ? getTeam(teamIdA)?.name : null) || metaA.name.trim() || formatTeamLabel(match.teamA)),
      avatarUrl: (teamIdA ? getTeam(teamIdA)?.avatarUrl : null) || metaA.avatarUrl || null,
      teamId: teamIdA || undefined,
    };
    match.teamMeta.B = {
      name: clampPlayerOrTeamName((teamIdB ? getTeam(teamIdB)?.name : null) || metaB.name.trim() || formatTeamLabel(match.teamB)),
      avatarUrl: (teamIdB ? getTeam(teamIdB)?.avatarUrl : null) || metaB.avatarUrl || null,
      teamId: teamIdB || undefined,
    };
  }
  touchMatchUpdated(match);
  const plan = draft.fromPlanId ? linkMatchToPlan(match, draft.fromPlanId) : null;
  matches.unshift(match);
  saveState();
  if (plan) notifyPlanMatchStarted(plan, match.id, userSession.playerId);
  notifyPersonalStart(match);
  if (match.status === 'active') {
    if (matchFilters.drawsOnly) matchFilters.drawsOnly = false;
    if (matchFilters.winnerIds.length) matchFilters.winnerIds = [];
  }
  newMatchOpen = false;
  newMatchDraft = null;
  openMatch(nextId);
}

function renderMatches() {
  const tabs = renderMatchesRosterTabs();
  if (matchesRosterTab === 'planning') {
    return renderPlanningPage(tabs);
  }
  const list = getMatchesListForDisplay();
  return `
    <div class="matches-page${newMatchOpen ? ' matches-page--form-open' : ''}${matchListSelectMode ? ' matches-page--select-mode' : ''}">
      ${tabs}
      <div class="matches-page__main">
        ${renderMatchesToolbar()}
        <div class="match-list">${renderMatchListHtml(list)}</div>
      </div>
      ${matchListSelectMode ? renderMatchListSelectBar() : ''}
      ${newMatchOpen ? renderNewMatchForm() : ''}
    </div>
  `;
}

function renderPlayers() {
  const wins = computeWins();
  const teamWins = computeTeamWins();
  const registered = players.filter(p => !p.isGuest);
  const guests = players.filter(p => p.isGuest);
  const rosterTabs = `
    <div class="roster-tabs" role="tablist">
      <button class="roster-tabs__btn${playersRosterTab === 'players' ? ' roster-tabs__btn--active' : ''}" data-action="roster-tab" data-roster-tab="players" type="button" role="tab" aria-selected="${playersRosterTab === 'players' ? 'true' : 'false'}">Zawodnicy</button>
      <button class="roster-tabs__btn${playersRosterTab === 'teams' ? ' roster-tabs__btn--active' : ''}" data-action="roster-tab" data-roster-tab="teams" type="button" role="tab" aria-selected="${playersRosterTab === 'teams' ? 'true' : 'false'}">Drużyny</button>
    </div>`;
  const renderCard = p => renderRegisteredPlayerCard(p, wins);
  const renderTeamCard = t => renderTeamCardButton(t, teamWins);
  if (playersRosterTab === 'teams') {
    return `
      <div class="players-page${newTeamOpen ? ' players-page--form-open' : ''}">
        ${rosterTabs}
        ${teams.length
          ? `<div class="player-grid">${teams.map(renderTeamCard).join('')}</div>`
          : '<p class="match-detail__empty">Brak zapisanych drużyn. Dotknij +, aby dodać pierwszą drużynę.</p>'}
        ${newTeamOpen ? renderNewTeamForm() : ''}
      </div>`;
  }
  return `
    ${rosterTabs}
    <p class="section-label">Zawodnicy z kontem</p>
    ${registered.length
      ? `<div class="player-grid">${registered.map(renderCard).join('')}</div>`
      : '<p class="match-detail__empty">Brak zarejestrowanych zawodników.</p>'}
    <div class="players-guest-section" id="players-guest-section">
      <p class="section-label section-label--muted players-guest-section__label">Zawodnicy goście</p>
      ${guests.length
        ? `<div class="player-grid player-grid--guests">${guests.map(p => renderGuestRosterCard(p, wins)).join('')}</div>`
        : '<p class="match-detail__empty">Brak gości. Dotknij +, aby dodać gracza gościa.</p>'}
    </div>
    ${renderAddGuestSheet()}
  `;
}

function renderPlayerStatRow(label, value, scope = 'participant') {
  const help = getStatHelp(label, scope);
  const helpHtml = help ? renderStatHelp(help.id, help.text, help.title) : '';
  return `<div class="player-stat-row"><span class="player-stat-row__label"><span class="player-stat-row__label-text">${label}</span>${helpHtml}</span><strong class="player-stat-row__value">${value}</strong></div>`;
}

function saveTeamProfile(teamId) {
  const team = getTeam(teamId);
  if (!team || !canEditTeam(team)) return;
  const raw = document.getElementById('team-detail-name')?.value?.trim() ?? '';
  const autoLabel = formatTeamLabel(team.playerIds);
  let name = '';
  if (raw) {
    const err = teamNameError(raw, teamId, 'Podaj nazwę drużyny');
    if (err) {
      appAlert(err);
      return;
    }
    const clamped = clampPlayerOrTeamName(raw);
    name = clamped.toLowerCase() === autoLabel.toLowerCase() ? '' : clamped;
  }
  team.name = name;
  touchTeamUpdated(team);
  matches.forEach(m => {
    if (m.teamMeta?.A?.teamId === teamId) m.teamMeta.A.name = team.name;
    if (m.teamMeta?.B?.teamId === teamId) m.teamMeta.B.name = team.name;
  });
  saveState();
  render();
}

function updateTeamSaveButton() {
  const input = document.getElementById('team-detail-name');
  const btn = document.querySelector('[data-action="save-team-profile"]');
  const team = openTeamId ? getTeam(openTeamId) : null;
  if (!input || !btn || !team) return;
  const raw = String(input.value ?? '').trim();
  const autoLabel = formatTeamLabel(team.playerIds);
  const effectiveNew = !raw || raw.toLowerCase() === autoLabel.toLowerCase()
    ? ''
    : clampPlayerOrTeamName(raw);
  const stored = team.name.trim();
  const effectiveStored = !stored || stored.toLowerCase() === autoLabel.toLowerCase()
    ? ''
    : stored;
  const unchanged = effectiveNew === effectiveStored;
  const invalid = raw && raw.toLowerCase() !== autoLabel.toLowerCase()
    && !!teamNameError(clampPlayerOrTeamName(raw), team.id, 'Podaj nazwę drużyny');
  const tooLong = raw.length > MAX_PLAYER_TEAM_NAME_LEN;
  btn.disabled = unchanged || invalid || tooLong;
  btn.classList.toggle('btn--primary', !btn.disabled);
  btn.classList.toggle('btn--secondary', btn.disabled);
  btn.classList.toggle('btn--disabled', btn.disabled);
}

function renderTeamDetailAvatarEdit(team) {
  const attrs = ` data-team-id="${team.id}"`;
  if (team.avatarUrl) {
    return renderProfileAvatarStack({
      avatarHtml: renderAvatarHtml(team.name, team.avatarUrl, 'avatar-lg', { shape: AVATAR_SHAPE_TEAM, border: 'accent' }),
      changeAction: 'change-team-avatar',
      removeAction: 'remove-team-avatar',
      removeAttrs: attrs,
    });
  }
  return renderProfileAvatarStack({
    avatarHtml: renderPlayerAvatars(team.playerIds, 'avatar-lg', { border: 'accent' }),
    changeAction: 'change-team-avatar',
    removeAction: null,
    removeAttrs: attrs,
  });
}

function renderTeamDetailStatsCard(teamId) {
  const stats = computeTeamStats(teamId, getStatsSeasonMatches());
  return `
      <div class="profile-card player-detail__stats" id="team-detail-stats">
        <h3 class="profile-card__title">Statystyki</h3>
        <p class="profile-card__desc">${statsSeasonLabel()} · mecze deblowe z tą parą.</p>
        ${renderParticipantStatsRows(stats, { team: true })}
      </div>`;
}

function renderTeamDetail(teamId) {
  const team = getTeam(teamId);
  if (!team) {
    return `<div class="sub-screen"><p class="match-detail__empty">Nie znaleziono drużyny.</p><button class="btn btn--outline" data-action="team-back" type="button">Wróć</button></div>`;
  }
  const canEdit = canEditTeam(team);
  const adminBox = canEdit && isAdminOnlyTeamEdit(team) ? ' admin-edit-box' : '';
  const liveMatch = getTeamLiveMatch(teamId);
  const renderMemberCard = id => {
    const p = getPlayer(id);
    if (!p) return '';
    return `
    <button class="player-card player-card--btn team-detail__member" data-action="open-player" data-player-id="${p.id}" type="button">
      ${renderAvatarHtml(p.displayName, getPlayerAvatarUrl(id), 'player-card__avatar', { border: 'accent' })}
      <div class="player-card__name">${escAttr(p.displayName)}</div>
    </button>`;
  };
  return `
    <div class="player-detail sub-screen">
      <div class="back-bar">
        <button class="back-btn" data-action="team-back" type="button">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>
          Drużyny
        </button>
      </div>

      ${canEdit ? `
        <div class="profile-card${adminBox}">
          ${adminBox ? ADMIN_EDIT_TAG : ''}
          <div class="profile-card__avatar-row">
            ${renderTeamDetailAvatarEdit(team)}
            <p class="profile-card__desc profile-card__desc--center">Kliknij zdjęcie, aby je zmienić${team.avatarUrl ? ', lub ✕ aby usunąć' : ''}.</p>
          </div>
          ${renderEntityLiveLink(liveMatch, { profile: true })}
        </div>
        <div class="profile-card team-detail__edit${adminBox}">
          <label class="profile-card__label" for="team-detail-name">Nazwa drużyny</label>
          ${renderTeamNameField({
            inputId: 'team-detail-name',
            value: team.name,
            autoLabel: formatTeamLabel(team.playerIds),
            diceAction: 'random-team-detail-name',
            diceAttrs: `data-team-id="${team.id}"`,
            clearAction: 'clear-team-detail-name',
            clearAttrs: `data-team-id="${team.id}"`,
          })}
          <button class="btn btn--secondary btn--full btn--disabled" data-action="save-team-profile" data-team-id="${team.id}" type="button" disabled>Zapisz zmiany</button>
        </div>
      ` : `
        <div class="player-detail__hero">
          ${renderTeamEntityAvatar(team, 'avatar-lg', { border: 'accent' })}
          <h2 class="player-detail__name">${escAttr(getTeamDisplayLines(team).title)}</h2>
          <span class="player-detail__badge">Drużyna deblowa</span>
          ${renderEntityLiveLink(liveMatch, { profile: true })}
        </div>
      `}

      <p class="section-label team-detail__roster-label">Skład</p>
      <div class="player-grid team-detail__roster">${team.playerIds.map(renderMemberCard).join('')}</div>

      ${renderRankCard('team', teamId)}
      ${renderTeamAchievementsCard(teamId)}

      ${renderStatsControls({ format: false })}
      ${renderTeamDetailStatsCard(teamId)}

      ${renderEntityMatchHistorySection({
        historyKey: `team:${teamId}`,
        meta: { type: 'team', teamId },
      })}

      ${canDeleteTeam(team) ? `
        <button class="profile-danger-action admin-only" data-action="open-delete-team" data-team-id="${team.id}" type="button">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/></svg>
          Usuń drużynę
        </button>
      ` : ''}
      ${renderDeleteTeamModal()}
    </div>`;
}

function renderPlayerDetail(playerId, { spectatorBack = false } = {}) {
  const player = getPlayer(playerId);
  if (!player) {
    return `<div class="sub-screen"><p class="match-detail__empty">Nie znaleziono zawodnika.</p><button class="btn btn--outline" data-action="${spectatorBack ? 'spectator-player-back' : 'player-back'}" type="button">Wróć</button></div>`;
  }
  const isMe = player.id === userSession.playerId;
  const avatarUrl = getPlayerAvatarUrl(playerId);
  const liveMatch = getPlayerLiveMatch(playerId);
  const backLabel = spectatorBack ? 'Mecz' : 'Zawodnicy i drużyny';
  const backAction = spectatorBack ? 'spectator-player-back' : 'player-back';
  return `
    <div class="player-detail sub-screen">
      <div class="back-bar">
        <button class="back-btn" data-action="${backAction}" type="button">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>
          ${backLabel}
        </button>
      </div>

      <div class="player-detail__hero">
        ${renderAvatarHtml(player.displayName, avatarUrl, 'avatar-lg')}
        <h2 class="player-detail__name">${escAttr(player.displayName)}</h2>
        ${player.isGuest ? '<span class="player-detail__badge">Gość · bez konta</span>' : ''}
        ${renderEntityLiveLink(liveMatch, { profile: true })}
      </div>

      ${isMe ? `
        <button class="btn btn--primary btn--full" data-action="player-edit-profile" type="button">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 013 3L7 19l-4 1 1-4z"/></svg>
          Edytuj profil
        </button>
      ` : ''}

      ${spectatorBack ? '' : renderRankCard('player', playerId)}
      ${renderPlayerAchievementsCard(playerId)}

      ${renderStatsControls()}
      ${renderPlayerDetailStatsBlock(playerId)}

      ${renderEntityMatchHistorySection({
        historyKey: `player:${playerId}`,
        meta: { type: 'player', playerId },
      })}

      ${renderGuestClaimAdminCard(player)}

      ${canDeletePlayer(player) ? (() => {
        const inLive = !!getPlayerLiveMatch(player.id);
        return `
        <button class="profile-danger-action${inLive ? ' profile-danger-action--disabled' : ''}${adminOnlyClass(player.isGuest && player.createdByPlayerId === userSession.playerId)}" data-action="open-delete-player" data-player-id="${player.id}" type="button"${inLive ? ' disabled title="Zawodnik bierze udział w trwającym meczu"' : ''}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/></svg>
          ${player.isGuest ? 'Usuń gościa' : 'Usuń zawodnika'}
        </button>`;
      })() : ''}
      ${renderDeletePlayerModal()}
    </div>`;
}

function renderAddGuestSheet() {
  if (!addGuestOpen) return '';
  return `
    <div class="confirm-sheet" data-confirm="add-guest">
      <button class="confirm-sheet__backdrop" data-action="close-add-guest" type="button" aria-label="Anuluj"></button>
      <div class="confirm-sheet__panel">
        <h3 class="confirm-sheet__title">Nowy zawodnik gość</h3>
        <label class="confirm-sheet__field">
          <span class="confirm-sheet__label">Imię / nick</span>
          <input class="profile-card__input" id="add-guest-name" type="text" maxlength="${MAX_PLAYER_TEAM_NAME_LEN}" autocomplete="off" placeholder="Np. Kasia">
        </label>
        <div class="confirm-sheet__actions">
          <button class="btn btn--primary btn--full" data-action="confirm-add-guest" type="button">Dodaj gościa</button>
          <button class="btn btn--outline btn--full" data-action="close-add-guest" type="button">Anuluj</button>
        </div>
      </div>
    </div>`;
}

function renderInviteLandingCard() {
  const ctx = getInviteLandingContext();
  if (!ctx) return '';
  if (ctx.kind === 'guest') {
    return `
      <section class="invite-landing" aria-label="Zaproszenie gościa">
        ${renderInviteBannerCard(ctx)}
        <div class="invite-landing__body">
          <h2 class="invite-landing__title">Przekształć gościa w pełne konto</h2>
          <p class="invite-landing__hint">To nie jest zwykła rejestracja: przejmujesz istniejący profil gościa.</p>
        </div>
      </section>`;
  }
  return `
    <section class="invite-landing" aria-label="Zaproszenie do ligi">
      ${renderInviteBannerCard(ctx)}
      <div class="invite-landing__body">
        <h2 class="invite-landing__title">${escAttr(ctx.inviterName || 'Ktoś')} zaprasza!</h2>
        <p class="invite-landing__text">Załóż konto w ${APP_NAME} i dołącz do wspólnej ligi — mecze, sety i statystyki w jednym miejscu.</p>
      </div>
    </section>`;
}

const INVITE_SHARE_ICONS = {
  native: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 12v8a2 2 0 002 2h12a2 2 0 002-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>',
  whatsapp: '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 00-8.7 14.9L2 22l5.3-1.4A10 10 0 1012 2zm5.2 14.1c-.2.6-1.2 1.1-1.7 1.1-.4 0-1.1.2-3.4-.8-2.8-1.2-4.6-4.1-4.7-4.3-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.2.6-.3.8-.3h.6c.2 0 .4 0 .6.5.2.5.7 1.7.8 1.8.1.1.1.3 0 .4-.1.2-.2.2-.4.4-.2.2-.3.3-.5.5-.2.2-.4.3-.2.6.2.3.9 1.5 2 2.4 1.4 1.2 2.5 1.5 2.9 1.7.4.2.6.1.8-.1.2-.3.9-1 1.1-1.4.2-.4.4-.3.8-.2.4.1 2.4 1.1 2.8 1.3.4.2.7.3.8.5.1.2.1 1.1-.1 1.7z"/></svg>',
  messenger: '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2C6.5 2 2 6 2 10.9c0 2.7 1.3 5.1 3.4 6.7V22l3.9-2.1c1 .3 2.1.4 3.2.4 5.5 0 10-4 10-8.9S17.5 2 12 2zm1 11.1-2.6-2.8-5 2.8L11 9.3l2.6 2.8 5-2.8-5.6 4.8z"/></svg>',
  instagram: '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 2h10a5 5 0 015 5v10a5 5 0 01-5 5H7a5 5 0 01-5-5V7a5 5 0 015-5zm5 5.5A4.5 4.5 0 1016.5 12 4.5 4.5 0 0012 7.5zm6.25-2.65a1.05 1.05 0 11-1.05 1.05 1.05 1.05 0 011.05-1.05z"/></svg>',
  sms: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg>',
  email: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M22 6l-10 7L2 6"/></svg>',
  copy: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>',
};

function renderInviteSharePreview(payload) {
  if (isTextOnlyInvitePayload(payload)) {
    return `
    <div class="invite-share-preview">
      <p class="invite-share-preview__text">${escAttr(payload.text)}</p>
      <p class="invite-share-preview__url">${escAttr(payload.url)}</p>
    </div>`;
  }
  const guestLine = payload.kind === 'watch'
    ? 'Link do podglądu meczu na żywo.'
    : payload.kind === 'referee'
    ? `Zaproszenie do sędziowania: <strong>${escAttr(payload.bannerHeadline || '')}</strong>.`
    : payload.kind === 'guest'
    ? `Profil <strong>${escAttr(payload.guestName)}</strong> już jest w lidze — po rejestracji przejmiesz statystyki.`
    : `<strong>${escAttr(payload.inviterName)}</strong> zaprasza do wspólnej ligi badmintonowej.`;
  const previewSrc = inviteSharePreviewUrl || '';
  return `
    <div class="invite-share-preview">
      <div class="invite-share-preview__image-wrap">
        ${previewSrc
          ? `<img class="invite-share-preview__image" id="invite-share-preview-img" src="${previewSrc}" width="600" height="320" alt="Podgląd zaproszenia">`
          : `<div class="invite-share-preview__image invite-share-preview__image--loading">${renderInviteBannerCard(payload)}</div>`}
      </div>
      <p class="invite-share-preview__text">${guestLine}</p>
      <p class="invite-share-preview__url">${escAttr(payload.url)}</p>
    </div>`;
}

function renderInviteShareSheet() {
  if (!inviteShareOpen || !inviteSharePayload) return '';
  const canNative = typeof navigator !== 'undefined' && !!navigator.share;
  const sheetTitle = inviteSharePayload.kind === 'watch'
    ? 'Udostępnij kibicowanie'
    : inviteSharePayload.kind === 'referee'
    ? 'Zaproś do sędziowania'
    : inviteSharePayload.kind === 'guest'
    ? 'Zaproś gościa do pełnego konta'
    : 'Wyślij zaproszenie';
  if (isTextOnlyInvitePayload(inviteSharePayload)) {
    return `
    <div class="invite-share-sheet" data-overlay="invite-share">
      <button class="invite-share-sheet__backdrop" data-action="close-invite-share" type="button" aria-label="Zamknij"></button>
      <div class="invite-share-sheet__panel" role="dialog" aria-labelledby="invite-share-title">
        <button class="invite-share-sheet__close" data-action="close-invite-share" type="button" aria-label="Zamknij">${CLOSE_ICON}</button>
        <h3 class="invite-share-sheet__title" id="invite-share-title">${escAttr(sheetTitle)}</h3>
        <p class="invite-share-sheet__hint">Wiadomość zawiera klikalny link — wybierz aplikację w oknie udostępniania urządzenia.</p>
        ${renderInviteSharePreview(inviteSharePayload)}
        ${canNative ? `
        <button class="btn btn--primary btn--full invite-share-sheet__share" data-action="invite-share-channel" data-channel="native" type="button">
          ${INVITE_SHARE_ICONS.native}
          Udostępnij…
        </button>` : `
        <button class="btn btn--primary btn--full invite-share-sheet__share" data-action="invite-share-channel" data-channel="copy" type="button">
          ${INVITE_SHARE_ICONS.copy}
          Kopiuj wiadomość
        </button>`}
      </div>
    </div>`;
  }
  const channels = [
    ...(canNative ? [{ id: 'native', label: 'Udostępnij…', accent: true }] : []),
    { id: 'whatsapp', label: 'WhatsApp' },
    { id: 'messenger', label: 'Messenger' },
    { id: 'instagram', label: 'Instagram' },
    { id: 'sms', label: 'SMS' },
    { id: 'email', label: 'E-mail' },
    { id: 'copy', label: 'Kopiuj link' },
  ];
  return `
    <div class="invite-share-sheet" data-overlay="invite-share">
      <button class="invite-share-sheet__backdrop" data-action="close-invite-share" type="button" aria-label="Zamknij"></button>
      <div class="invite-share-sheet__panel" role="dialog" aria-labelledby="invite-share-title">
        <button class="invite-share-sheet__close" data-action="close-invite-share" type="button" aria-label="Zamknij">${CLOSE_ICON}</button>
        <h3 class="invite-share-sheet__title" id="invite-share-title">${escAttr(sheetTitle)}</h3>
        <p class="invite-share-sheet__hint">Wiadomość zawiera klikalny link. Grafika trafia do schowka lub pobranych plików — dołącz ją w aplikacji docelowej.</p>
        ${renderInviteSharePreview(inviteSharePayload)}
        <div class="invite-share-grid">
          ${channels.map(ch => `
            <button class="invite-share-chip${ch.accent ? ' invite-share-chip--accent' : ''}" data-action="invite-share-channel" data-channel="${ch.id}" type="button">
              <span class="invite-share-chip__icon">${INVITE_SHARE_ICONS[ch.id] || ''}</span>
              <span class="invite-share-chip__label">${escAttr(ch.label)}</span>
            </button>
          `).join('')}
        </div>
      </div>
    </div>`;
}

function mountInviteShareSheet() {
  let root = document.getElementById('invite-share-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'invite-share-root';
    document.getElementById('app')?.appendChild(root);
  }
  root.innerHTML = renderInviteShareSheet();
}

function renderFlowMatchLoading({ referee = false } = {}) {
  const back = referee ? `
          <span class="back-btn back-btn--disabled" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 6l-6 6 6 6"/></svg>
            Mecze
          </span>` : `
          <button class="back-btn" data-action="close-match" type="button">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 6l-6 6 6 6"/></svg>
            Mecze
          </button>`;
  return `
    <div class="matches-page${referee ? ' match-page--referee-locked' : ''}">
      <div class="back-bar match-page__top">
        ${back}
      </div>
      ${referee ? '<p class="match-referee-chip">Tryb sędziego</p>' : ''}
      <p class="match-detail__sync-hint">Wczytywanie meczu z chmury…</p>
    </div>`;
}

function renderWatchNamePrompt() {
  if (!watchNamePromptOpen || userSession.loggedIn) return '';
  const m = matches.find(x => x.id === pendingWatchMatchId);
  const metaA = m ? getTeamMeta(m, 'A') : null;
  const metaB = m ? getTeamMeta(m, 'B') : null;
  const headline = m ? `${formatTeam(m.teamA, metaA, m)} vs ${formatTeam(m.teamB, metaB, m)}` : 'Ładowanie meczu…';
  return `
    <div class="watch-name-prompt" data-overlay="watch-name">
      <button class="watch-name-prompt__backdrop" data-action="dismiss-watch-prompt" type="button" aria-label="Zamknij"></button>
      <div class="watch-name-prompt__panel" role="dialog" aria-labelledby="watch-name-title">
        <h2 class="watch-name-prompt__title" id="watch-name-title">Kibicuj meczowi</h2>
        <p class="watch-name-prompt__match">${escAttr(headline)}</p>
        <p class="watch-name-prompt__hint">Nick kibica jest opcjonalny.</p>
        <label class="watch-name-prompt__field">
          <span class="watch-name-prompt__label">Twój nick kibica</span>
          <input class="profile-card__input" id="watch-spectator-name" type="text" maxlength="40" autocomplete="nickname" placeholder="np. Kibic z trybun">
        </label>
        <button class="btn btn--primary btn--full" data-action="confirm-watch-entry" type="button">Dołącz jako kibic</button>
      </div>
    </div>`;
}

function mountWatchNamePrompt() {
  let root = document.getElementById('watch-name-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'watch-name-root';
    document.getElementById('app')?.appendChild(root);
  }
  root.innerHTML = renderWatchNamePrompt();
}

function renderRefereeNamePrompt() {
  if (!refereeNamePromptOpen || userSession.loggedIn) return '';
  const m = matches.find(x => x.id === pendingRefereeMatchId);
  const metaA = m ? getTeamMeta(m, 'A') : null;
  const metaB = m ? getTeamMeta(m, 'B') : null;
  const headline = m ? `${formatTeam(m.teamA, metaA, m)} vs ${formatTeam(m.teamB, metaB, m)}` : 'Ładowanie meczu…';
  return `
    <div class="watch-name-prompt referee-name-prompt" data-overlay="referee-name">
      <div class="watch-name-prompt__backdrop referee-name-prompt__backdrop" aria-hidden="true"></div>
      <div class="watch-name-prompt__panel referee-name-prompt__panel" role="dialog" aria-labelledby="referee-name-title">
        <p class="match-referee-chip referee-name-prompt__chip">Tryb sędziego</p>
        <h2 class="watch-name-prompt__title referee-name-prompt__title" id="referee-name-title">Sędziuj mecz</h2>
        <p class="watch-name-prompt__match">${escAttr(headline)}</p>
        <p class="watch-name-prompt__hint">Twoje imię będzie widoczne dla zawodników i kibiców.</p>
        <label class="watch-name-prompt__field">
          <span class="watch-name-prompt__label">Twoje imię lub nick</span>
          <input class="profile-card__input referee-name-prompt__input" id="referee-display-name" type="text" maxlength="40" autocomplete="nickname" placeholder="np. Jan" required>
        </label>
        <button class="btn btn--referee btn--full" data-action="confirm-referee-entry" type="button">Zacznij sędziować</button>
      </div>
    </div>`;
}

function mountRefereeNamePrompt() {
  let root = document.getElementById('referee-name-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'referee-name-root';
    document.getElementById('app')?.appendChild(root);
  }
  root.innerHTML = renderRefereeNamePrompt();
}

function isInAppBrowser() {
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|Messenger|Line\/|Twitter|LinkedInApp|Snapchat/i.test(ua)
    || (/Android/i.test(ua) && /wv/i.test(ua));
}

function getAppShareUrl() {
  return window.location.origin + window.location.pathname;
}

const AUTH_ICON_MAIL = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M22 6l-10 7L2 6"/></svg>`;
const AUTH_ICON_LOCK = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg>`;
const AUTH_ICON_EYE = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
const AUTH_ICON_EYE_OFF = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19M1 1l22 22"/></svg>`;
const AUTH_ICON_COPY = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>`;
const AUTH_ICON_EXTERNAL = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;
const AUTH_ICON_GOOGLE = `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22 12c0-.68-.06-1.37-.17-2H12v3.77h5.64a5.14 5.14 0 01-2.23 3.37v2.8h3.6c2.11-1.95 3.33-4.82 3.33-8.94z"/><path fill="#34A853" d="M12 23c3.02 0 5.56-1 7.41-2.72l-3.6-2.8c-1 .67-2.28 1.07-3.81 1.07-2.93 0-5.41-1.98-6.3-4.65H2.1v2.89A11 11 0 0012 23z"/><path fill="#FBBC05" d="M5.7 14.7a6.6 6.6 0 010-5.4V6.37H2.1a11 11 0 000 11.26l3.6-2.93z"/><path fill="#EA4335" d="M12 4.75c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.56 1.09 15.02 0 12 0 7.27 0 3.28 2.69 2.1 6.37l3.6 2.89C6.59 6.73 9.07 4.75 12 4.75z"/></svg>`;

const WELCOME_ICON_SPECTATOR = `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
const WELCOME_ICON_PLAYER = `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>`;

const WELCOME_CHEVRON = '<svg class="welcome-role-card__chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

function renderWelcomeScreen({ fromSpectator = false } = {}) {
  const inviteCtx = getInviteLandingContext();
  const inviteBanner = inviteCtx ? renderInviteLandingCard() : '';
  const playerFeatured = !!inviteCtx;
  const backToMatch = fromSpectator && getWatchSession()?.matchId;
  const backBtn = backToMatch
    ? `<button class="welcome-back-link" data-action="spectator-back-to-match" type="button">← Wróć do meczu</button>`
    : '';
  return `
    <div class="welcome-screen">
      <div class="welcome-screen__inner">
        ${backBtn}
        <header class="welcome-screen__hero">
          <div class="welcome-screen__banner">
            <img class="welcome-screen__logo-hero" src="${LOGO_HERO}" width="168" height="168" alt="">
          </div>
          <h1 class="welcome-screen__title">Witaj w ${APP_NAME}</h1>
          <p class="welcome-screen__tagline">Mecze, sety i statystyki badmintona w jednym miejscu.</p>
        </header>

        ${inviteBanner ? `<div class="welcome-screen__invite">${inviteBanner}</div>` : ''}

        <p class="welcome-screen__lead">Jak chcesz korzystać z aplikacji?</p>

        <div class="welcome-role-grid">
          <button class="welcome-role-card${playerFeatured ? ' welcome-role-card--featured' : ''}" data-action="choose-role-player" type="button">
            <span class="welcome-role-card__icon welcome-role-card__icon--player">${WELCOME_ICON_PLAYER}</span>
            <span class="welcome-role-card__text">
              <span class="welcome-role-card__title">Graj jako zawodnik</span>
              <span class="welcome-role-card__desc">${inviteCtx ? 'Zaloguj się — zaproszenie czeka.' : 'Mecze, profil i cała liga. Wymaga logowania.'}</span>
            </span>
            ${playerFeatured ? '<span class="welcome-role-card__badge">Zaproszenie</span>' : WELCOME_CHEVRON}
          </button>
          <button class="welcome-role-card" data-action="choose-role-spectator" type="button">
            <span class="welcome-role-card__icon welcome-role-card__icon--spectator">${WELCOME_ICON_SPECTATOR}</span>
            <span class="welcome-role-card__text">
              <span class="welcome-role-card__title">Obserwuj jako kibic</span>
              <span class="welcome-role-card__desc">Wyniki i statystyki bez logowania.</span>
            </span>
            ${WELCOME_CHEVRON}
          </button>
        </div>
      </div>
    </div>`;
}

function renderPlayerLocalAuthScreen() {
  return `
    <div class="auth-screen">
      <div class="auth-screen__inner">
        <button class="welcome-back-link" data-action="back-to-welcome" type="button">← Wróć do wyboru roli</button>
        <header class="auth-screen__brand">
          <div class="auth-screen__hero-wrap">
            <img class="auth-screen__hero-art" src="${LOGO_HERO}" width="168" height="168" alt="" decoding="async">
          </div>
          <h1 class="auth-screen__title">Graj jako zawodnik</h1>
          <p class="auth-screen__tagline">Lokalnie na tym urządzeniu lub z synchronizacją w chmurze.</p>
        </header>
        <div class="profile-panel__login">
          <p class="profile-auth__hint">Aby grać wspólnie z innymi urządzeniami, uzupełnij <code>js/config.js</code> — instrukcja w <code>docs/SUPABASE-SETUP.md</code>.</p>
          <button class="btn btn--primary btn--full" data-action="login-local" type="button">Kontynuuj lokalnie</button>
        </div>
      </div>
    </div>`;
}

function renderAuthBackLink() {
  if (isGuestClaimFlowActive()) return '';
  if (getSessionRole() !== 'player') return '';
  return `<button class="welcome-back-link" data-action="back-to-welcome" type="button">← Wróć do wyboru roli</button>`;
}

function renderAuthEmailBlock({ claimNote = true } = {}) {
  const guestClaimFlow = isGuestClaimFlowActive();
  const isRegister = profileAuthMode === 'register';
  const pwType = profileAuthShowPassword ? 'text' : 'password';
  const submitLabel = guestClaimFlow
    ? (isRegister ? 'Załóż konto i przejmij profil' : 'Zaloguj się i przejmij profil')
    : (isRegister ? 'Zarejestruj się' : 'Zaloguj się');
  return `
        ${guestClaimFlow && claimNote ? `
          <p class="auth-screen__claim-note">Załóż konto lub zaloguj się, aby przejąć profil gościa z meczami i statystykami.</p>
        ` : ''}

        <div class="auth-screen__tabs" role="tablist">
          <button class="auth-screen__tab${!isRegister ? ' auth-screen__tab--active' : ''}" data-action="auth-mode" data-mode="login" type="button" role="tab">Zaloguj się</button>
          <button class="auth-screen__tab${isRegister ? ' auth-screen__tab--active' : ''}" data-action="auth-mode" data-mode="register" type="button" role="tab">${guestClaimFlow ? 'Załóż konto' : 'Zarejestruj się'}</button>
        </div>

        <form class="auth-screen__form" data-action="auth-form" novalidate>
          <label class="auth-screen__field">
            <span class="auth-screen__field-icon">${AUTH_ICON_MAIL}</span>
            <input class="auth-screen__input" id="auth-email" name="email" type="email" inputmode="email" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="email" placeholder="E-mail">
          </label>

          <label class="auth-screen__field auth-screen__field--password">
            <span class="auth-screen__field-icon">${AUTH_ICON_LOCK}</span>
            <input class="auth-screen__input auth-screen__input--password" id="auth-password" name="password" type="${pwType}" autocomplete="${isRegister ? 'new-password' : 'current-password'}" minlength="6" placeholder="Hasło">
            <span class="auth-screen__pw-actions">
              ${isRegister ? `<button class="auth-screen__pw-generate team-name-field__dice" data-action="generate-auth-password" type="button" aria-label="Wygeneruj hasło">${DICE_ICON}</button>` : ''}
              <button class="auth-screen__pw-toggle" data-action="toggle-auth-password" type="button" aria-label="${profileAuthShowPassword ? 'Ukryj hasło' : 'Pokaż hasło'}">
                ${authPasswordToggleIcon()}
              </button>
            </span>
          </label>

          ${!isRegister ? `
          <p class="auth-screen__forgot">
            <button class="auth-screen__forgot-link" data-action="open-forgot-password" type="button">Nie pamiętam hasła</button>
          </p>
          ` : ''}

          ${profileAuthNotice ? `<p class="auth-screen__notice auth-screen__notice--success">${escAttr(profileAuthNotice)}</p>` : ''}
          ${profileAuthError ? `<p class="auth-screen__error">${escAttr(profileAuthError)}</p>` : ''}

          <button class="btn btn--primary btn--full auth-screen__submit" type="submit">${submitLabel}</button>
        </form>
`;
}

function renderAuthScreen({ showBrand = true } = {}) {
  const guestClaimFlow = isGuestClaimFlowActive();
  const inApp = isInAppBrowser();
  const inviteLanding = renderInviteLandingCard();

  return `
    <div class="auth-screen${guestClaimFlow ? ' auth-screen--guest-claim' : ''}">
      <div class="auth-screen__inner">
        ${renderAuthBackLink()}
        ${inviteLanding || (showBrand ? `
        <header class="auth-screen__brand">
          <div class="auth-screen__hero-wrap">
            <img class="auth-screen__hero-art" src="${LOGO_HERO}" width="168" height="168" alt="" decoding="async">
          </div>
          <h1 class="auth-screen__title">${APP_NAME}</h1>
          <p class="auth-screen__tagline">Twój podręczny trener, sędzia, menedżer…</p>
        </header>
        ` : '')}

        ${inApp ? `
          <div class="auth-screen__webview-warn">
            <div class="auth-screen__webview-icon">${AUTH_ICON_EXTERNAL}</div>
            <div class="auth-screen__webview-body">
              <p class="auth-screen__webview-title">Otwórz w przeglądarce</p>
              <p class="auth-screen__webview-lead">Logowanie przez Google nie działa w przeglądarce wbudowanej w aplikacje (np. Messenger, Facebook, Instagram).</p>
              <p class="auth-screen__webview-steps">Otwórz tę stronę w Safari lub Chrome: dotknij menu ⋯ (lub ⋮) u góry i wybierz „Otwórz w przeglądarce”.</p>
              <button class="auth-screen__copy-link" data-action="copy-app-link" type="button">
                ${AUTH_ICON_COPY}
                Skopiuj link do strony
              </button>
            </div>
          </div>
        ` : ''}

        <button class="auth-screen__google btn btn--primary btn--full" data-action="auth-google" type="button">
          <span class="auth-screen__google-icon">${AUTH_ICON_GOOGLE}</span>
          Zaloguj się z Google
        </button>

        <p class="auth-screen__divider"><span>lub przez e-mail</span></p>
        ${renderInvitePasteBlock()}

        ${renderAuthEmailBlock()}
      </div>
    </div>`;
}

function renderLoginProfileBackBar() {
  if (userSession.loggedIn || !profileOpen) return '';
  return `
    <div class="back-bar">
      <button class="back-btn" data-action="close-login-profile" type="button">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>
        Wróć
      </button>
    </div>`;
}

function renderProfileLoggedOut() {
  const cloudReady = typeof BadmintonCloud !== 'undefined' && BadmintonCloud.isConfigured();
  if (!cloudReady) {
    return `
      <div class="profile-panel sub-screen">
        ${renderLoginProfileBackBar()}
        <div class="profile-panel__login">
          <div class="profile-panel__login-icon">🏸</div>
          <h2>Witaj w ${APP_NAME}</h2>
          <p>Zaloguj się, aby zarządzać swoim profilem zawodnika.</p>
          <p class="profile-auth__hint">Synchronizacja chmurowa: uzupełnij <code>js/config.js</code> — instrukcja w <code>docs/SUPABASE-SETUP.md</code>.</p>
          <button class="btn btn--primary btn--full" data-action="login-local" type="button">Kontynuuj lokalnie</button>
        </div>
      </div>`;
  }

  return `<div class="profile-panel sub-screen profile-panel--auth">${renderLoginProfileBackBar()}${renderAuthScreen({ showBrand: false })}</div>`;
}

function escAttr(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

let toastTimer = null;

// ===== v387: zrzut ekranu aplikacji =====
// var: updateHeaderNotifBtn() woła updateShotBtn() już przy starcie, zanim kod dojdzie do tego miejsca
var shotBtn = document.getElementById('shot-btn');
var SHOT_DB = 'badminton-shots';
// v395: zrzuty żyją tylko w aplikacji (pamięć przeglądarki na tym telefonie); do galerii telefonu dopiero na życzenie
var SHOT_HINT_KEY = 'badminton-shot-hint-2'; // v400: nowa podpowiedź (aparat + galeria)
var shotBusy = false;
var shotGalleryOpen = false;
var shotViewId = null;
var shotHintTimer = null;

function updateShotBtn() {
  shotBtn = shotBtn || document.getElementById('shot-btn');
  if (!shotBtn) return;
  const show = !(needsWelcomeScreen() && !rolePickerOpen && !isWatchFlowActive()) && !isRefereeUiLocked();
  shotBtn.hidden = !show;
  const gal = document.getElementById('shots-btn');
  if (gal) gal.hidden = !show;
  if (show) scheduleShotHint();
}

/** Kto przeszedł samouczek przed v387, dostaje raz podpowiedź o aparacie. */
function scheduleShotHint() {
  if (shotHintTimer || appTourStep >= 0) return;
  try { if (localStorage.getItem(SHOT_HINT_KEY)) return; } catch (_) { return; }
  if (userSession.loggedIn && !userSession.tourDoneAt) {
    try { localStorage.setItem(SHOT_HINT_KEY, '1'); } catch (_) {}
    return; // pełny samouczek i tak pokaże ten krok
  }
  shotHintTimer = setTimeout(() => {
    if (appTourStep >= 0 || shotBtn?.hidden || notifCenterOpen || document.querySelector('.pick-dialog, #app-confirm')) { shotHintTimer = null; return; }
    try { localStorage.setItem(SHOT_HINT_KEY, '1'); } catch (_) {}
    appTourOnly = [
      { ...APP_TOUR_STEPS.find(s => s.target === '#shot-btn'), title: 'Nowość: zrzut ekranu' },
      { ...APP_TOUR_STEPS.find(s => s.target === '#shots-btn'), title: 'Nowość: moje zrzuty' },
    ];
    appTourStep = 0;
    renderAppTour();
  }, 2500);
}

function loadHtmlToImage() {
  if (window.htmlToImage) return Promise.resolve(window.htmlToImage);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'js/vendor/html-to-image.js';
    s.onload = () => resolve(window.htmlToImage);
    s.onerror = reject;
    document.head.appendChild(s);
  });
}

function shotFileName(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `BadmintonApp_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}.png`;
}

function isAppleMobile() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

var SHOT_BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

/** Zdjęcia na ekranie zamieniamy na chwilę w dane (nieudane = puste), bo jedno złe zdjęcie psuło cały zrzut. */
async function inlineShotImages() {
  const imgs = [...document.querySelectorAll('img')].filter(img => {
    const src = img.currentSrc || img.src;
    return !!src && !src.startsWith('data:') && !src.startsWith('blob:');
  });
  const restore = [];
  await Promise.all(imgs.map(async img => {
    const src = img.currentSrc || img.src;
    let data = null;
    try {
      const res = await fetch(src, { cache: 'force-cache', mode: 'cors' });
      const type = res.headers.get('content-type') || '';
      if (res.ok && type.startsWith('image/')) data = await blobToDataUrl(await res.blob());
    } catch (_) {}
    restore.push([img, img.getAttribute('src'), img.getAttribute('srcset')]);
    if (!data) { img.dataset.shotSkip = '1'; return; } // nieudane: tylko pominięte w zrzucie, ekran się nie zmienia
    img.removeAttribute('srcset');
    img.src = data;
  }));
  return () => restore.forEach(([img, src, srcset]) => {
    delete img.dataset.shotSkip;
    if (src != null && img.getAttribute('src') !== src) img.setAttribute('src', src);
    if (srcset != null) img.setAttribute('srcset', srcset);
  });
}

/** Tylko widok aplikacji (to, co jest na ekranie), bez paska przeglądarki. */
async function captureAppView() {
  const lib = await loadHtmlToImage();
  const restore = await inlineShotImages();
  try {
    return await captureAppViewRaw(lib);
  } finally {
    restore();
  }
}

/** Górny pasek jest „sticky” — w zrzucie przewiniętej strony by zniknął; na chwilę przypinamy go na stałe (z miejscem pod spodem). */
function pinTopBarForShot() {
  const bar = document.querySelector('.top-bar');
  if (!bar || getComputedStyle(bar).position !== 'sticky') return () => {};
  const r = bar.getBoundingClientRect();
  const spacer = document.createElement('div');
  spacer.style.height = `${r.height}px`;
  bar.parentNode.insertBefore(spacer, bar);
  const prev = bar.getAttribute('style');
  Object.assign(bar.style, { position: 'fixed', top: '0px', left: `${r.left}px`, width: `${r.width}px` });
  return () => {
    spacer.remove();
    if (prev == null) bar.removeAttribute('style'); else bar.setAttribute('style', prev);
  };
}

function shotNavHeight() {
  const nav = document.querySelector('.bottom-nav');
  if (!nav || nav.hidden || !nav.getClientRects().length || getComputedStyle(nav).display === 'none') return 0;
  return Math.round(nav.getBoundingClientRect().height);
}

async function captureAppViewRaw(lib) {
  const w = window.innerWidth;
  const h = window.innerHeight - shotNavHeight() - shotTopHeight();
  const y = window.scrollY || document.documentElement.scrollTop || 0;
  const bg = getComputedStyle(document.body).backgroundColor || '#0f1419';
  return lib.toBlob(document.body, {
    width: w,
    height: h,
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    backgroundColor: bg,
    cacheBust: false,
    imagePlaceholder: SHOT_BLANK,
    style: { margin: '0', marginTop: `${-y}px`, height: `${document.documentElement.scrollHeight}px` },
    filter: node => !(node.dataset?.shotSkip || SHOT_SKIP_IDS.includes(node.id)
      || (node.classList && SHOT_SKIP_CLASSES.some(c => node.classList.contains(c)))),
  });
}

// v393: w zrzucie bez dolnego menu i pływających przycisków (plus, komunikaty)
var SHOT_SKIP_IDS = ['toast', 'app-tour', 'shot-float', 'shot-gallery', 'shot-flash', 'fab-anchor', 'referee-ask', 'shot-suggest'];
var SHOT_SKIP_CLASSES = ['bottom-nav', 'fab-anchor', 'fab', 'fab-menu', 'top-bar'];

/** v399: zrzut bez górnego paska — pasek jest „sticky”, więc po pominięciu treść sama przesuwa się w górę. */
function shotTopHeight() {
  const bar = document.querySelector('.top-bar');
  return bar && bar.offsetParent !== null ? Math.round(bar.getBoundingClientRect().height) : 0;
}

async function saveShotsToDevice(shots) {
  if (!shots.length) return;
  const files = shots.map(s => new File([s.blob], s.name, { type: 'image/png' }));
  if (isAppleMobile() && navigator.canShare?.({ files })) {
    await navigator.share({ files });
    return;
  }
  for (const s of shots) {
    await saveShotToDevice(s.blob, s.name);
    await new Promise(r => setTimeout(r, 350)); // przeglądarki blokują kilka pobrań naraz
  }
}

async function shareShots(shots) {
  if (!shots.length) return;
  const files = shots.map(s => new File([s.blob], s.name, { type: 'image/png' }));
  if (navigator.canShare?.({ files })) {
    try { await navigator.share({ files }); } catch (_) {}
    return;
  }
  showToast('Ten telefon nie pozwala udostępnić zdjęcia — zapisz je w galerii', 'info');
}

async function saveShotToDevice(blob, name) {
  const file = new File([blob], name, { type: 'image/png' });
  // iPhone: jedyna droga do Zdjęć to arkusz „Zapisz obraz”
  if (isAppleMobile() && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] });
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function openShotDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SHOT_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('shots', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function shotDb(mode, fn) {
  const db = await openShotDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('shots', mode);
    const out = fn(tx.objectStore('shots'));
    tx.oncomplete = () => { db.close(); resolve(out?.result ?? out); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

async function listShots() {
  const all = await shotDb('readonly', st => st.getAll());
  return (all || []).sort((a, b) => b.createdAt - a.createdAt);
}

async function storeShot(blob, name) {
  const shot = { id: Date.now(), name, createdAt: Date.now(), blob };
  await shotDb('readwrite', st => st.put(shot));
  try { await navigator.storage?.persist?.(); } catch (_) {}
  return shot;
}

var shotFloatTimer = null;

function hideShotFloat(el, dir = 0) {
  if (!el?.isConnected) return;
  clearTimeout(shotFloatTimer);
  el.style.transition = 'transform .22s ease, opacity .22s ease';
  el.style.transform = dir ? `translate(calc(-50% + ${dir * 120}%), 0)` : '';
  el.classList.remove('shot-float--visible');
  setTimeout(() => el.remove(), 240);
}

/** v393: komunikat 8 s; przesunięcie w bok zrzuca go od razu (jak powiadomienie). */
function showShotFloat(text, withView = true) {
  document.getElementById('shot-float')?.remove();
  clearTimeout(shotFloatTimer);
  const el = document.createElement('div');
  el.id = 'shot-float';
  el.className = 'shot-float';
  el.setAttribute('role', 'status');
  el.innerHTML = `<span>${escAttr(text)}</span>${withView ? '<button type="button" class="shot-float__btn" data-action="shot-gallery-open">Zobacz</button>' : ''}`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('shot-float--visible'));
  shotFloatTimer = setTimeout(() => hideShotFloat(el), 3500);
  let x0 = null;
  let dx = 0;
  el.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    x0 = e.clientX; dx = 0;
    el.setPointerCapture?.(e.pointerId);
    el.style.transition = 'none';
  });
  el.addEventListener('pointermove', e => {
    if (x0 == null) return;
    dx = e.clientX - x0;
    el.style.transform = `translate(calc(-50% + ${dx}px), 0)`;
    el.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx) / 260));
  });
  const end = () => {
    if (x0 == null) return;
    x0 = null;
    if (Math.abs(dx) > 70) { hideShotFloat(el, Math.sign(dx)); return; }
    el.style.transition = 'transform .2s ease, opacity .2s ease';
    el.style.transform = '';
    el.style.opacity = '';
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

/** v395: błysk i miniatura lecąca do aparatu — tylko obszar nad dolnym menu (to, co trafia do zrzutu). */
function playShotAnimation(blob) {
  const bottom = shotNavHeight();
  const flash = document.createElement('div');
  flash.id = 'shot-flash';
  flash.className = 'shot-flash';
  flash.style.bottom = `${bottom}px`;
  flash.style.top = `${shotTopHeight()}px`;
  document.body.appendChild(flash);
  setTimeout(() => flash.remove(), 450);
  const btn = (document.getElementById('shots-btn') || shotBtn)?.getBoundingClientRect();
  if (!btn || !blob) return;
  const url = URL.createObjectURL(blob);
  const img = document.createElement('img');
  img.className = 'shot-fly';
  img.src = url;
  img.style.bottom = `${bottom}px`;
  img.style.top = `${shotTopHeight()}px`;
  document.body.appendChild(img);
  const go = () => {
    const r = img.getBoundingClientRect();
    if (!r.width) return;
    const s = 22 / r.width;
    const dx = btn.left + btn.width / 2 - (r.left + r.width / 2);
    const dy = btn.top + btn.height / 2 - (r.top + r.height / 2);
    // najpierw „zdjęcie” lekko się cofa, potem zwija się do ikony galerii
    const anim = img.animate([
      { transform: 'none', borderRadius: '16px', opacity: 1 },
      { transform: 'scale(0.86)', borderRadius: '18px', opacity: 1, offset: 0.28 },
      { transform: `translate(${dx * 0.55}px, ${dy * 0.55}px) scale(${Math.max(s * 4, 0.3)})`, borderRadius: '24px', opacity: 1, offset: 0.7 },
      { transform: `translate(${dx}px, ${dy}px) scale(${s})`, borderRadius: '40px', opacity: 0.85 },
    ], { duration: 900, easing: 'cubic-bezier(.55,0,.35,1)', fill: 'forwards' });
    anim.onfinish = () => {
      img.remove();
      URL.revokeObjectURL(url);
      const g = document.getElementById('shots-btn');
      if (g) {
        g.classList.add('top-bar__shots-btn--got');
        g.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.25)', offset: 0.25 }, { transform: 'scale(1)' }], { duration: 520, easing: 'ease-out' });
        setTimeout(() => g.classList.remove('top-bar__shots-btn--got'), 1400);
      }
    };
  };
  if (img.complete) requestAnimationFrame(go);
  else img.onload = () => requestAnimationFrame(go);
  setTimeout(() => { if (img.isConnected) { img.remove(); URL.revokeObjectURL(url); } }, 2500);
}

async function takeAppShot() {
  if (shotBusy) return;
  shotBusy = true;
  shotBtn?.classList.add('top-bar__shot-btn--busy');
  try {
    const name = shotFileName();
    const blob = await captureAppView();
    if (!blob) throw new Error('empty');
    playShotAnimation(blob);
    await storeShot(blob, name);
    showShotFloat('Zrzut zapisany w aplikacji');
  } catch (_) {
    showToast('Nie udało się zrobić zrzutu', 'warn');
  } finally {
    shotBusy = false;
    shotBtn?.classList.remove('top-bar__shot-btn--busy');
  }
}

var shotUrls = [];
function releaseShotUrls() {
  shotUrls.forEach(u => URL.revokeObjectURL(u));
  shotUrls = [];
}

var shotSelectMode = false;
var shotSelected = new Set();
var SHOT_SHARE_ICON = '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="M8.3 10.8l7.4-4.3M8.3 13.2l7.4 4.3"/></svg>';
var SHOT_SAVE_ICON = '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2"/></svg>';

/** Ikony z krótkim podpisem — jak narzędzia w centrum powiadomień. */
function renderShotTools(attrs, disabled = false, withCancel = false) {
  const d = disabled ? { disabled: true } : {};
  return `<div class="shot-tools">
    ${withCancel ? renderNotifTool('shot-select-cancel', SELECT_CANCEL_ICON, 'Anuluj', { cls: ' notif-tool--muted' }) : ''}
    ${renderNotifTool('shot-save', SHOT_SAVE_ICON, 'Do galerii', d).replace('<button ', `<button ${attrs} `)}
    ${renderNotifTool('shot-share', SHOT_SHARE_ICON, 'Udostępnij', d).replace('<button ', `<button ${attrs} `)}
    ${renderNotifTool('shot-delete', TRASH_ICON.replace('width="18" height="18"', 'width="21" height="21"'), 'Usuń', { ...d, cls: ' notif-tool--danger' }).replace('<button ', `<button ${attrs} `)}
  </div>`;
}

async function renderShotGallery() {
  let root = document.getElementById('shot-gallery');
  if (!shotGalleryOpen) { root?.remove(); releaseShotUrls(); shotSelectMode = false; shotSelected.clear(); return; }
  const shots = await listShots().catch(() => []);
  if (root && shotViewId == null && patchShotGalleryList(root, shots)) return;
  releaseShotUrls();
  const url = s => { const u = URL.createObjectURL(s.blob); shotUrls.push(u); return u; };
  const view = shotViewId != null ? shots.find(s => s.id === shotViewId) : null;
  if (!root) {
    root = document.createElement('div');
    root.id = 'shot-gallery';
    root.className = 'shot-gallery';
    document.body.appendChild(root);
  }
  [...shotSelected].forEach(id => { if (!shots.some(s => s.id === id)) shotSelected.delete(id); });
  const n = shotSelected.size;
  const all = shots.length && n === shots.length;
  root.classList.toggle('shot-gallery--select', shotSelectMode && !view);
  const close = '<button type="button" class="icon-btn" data-action="shot-gallery-close" aria-label="Zamknij"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
  root.innerHTML = view ? `
    <div class="shot-gallery__view">
      <div class="shot-gallery__head">
        <button type="button" class="shot-gallery__back" data-action="shot-view-back">‹ Zrzuty</button>
        ${close}
      </div>
      <img class="shot-gallery__img" src="${url(view)}" alt="${escAttr(view.name)}">
      <p class="shot-gallery__name">${escAttr(formatNotifRelativeTime(view.createdAt))}</p>
      ${renderShotTools(`data-shot-id="${view.id}"`)}
    </div>` : `
    <div class="shot-gallery__panel" role="dialog" aria-label="Moje zrzuty">
      <div class="shot-gallery__head">
        <h2 class="shot-gallery__title">Moje zrzuty</h2>
        ${close}
      </div>
      <p class="shot-gallery__note">Zrzuty są tylko w aplikacji, na tym telefonie. Do galerii telefonu trafiają, gdy je tam zapiszesz.</p>
      <div class="shot-gallery__bar-slot">${shots.length && shotSelectMode ? `<div class="shot-gallery__bar">${renderSelectAllBar('shot-select-all', all, n)}</div>` : ''}</div>
      ${shots.length ? `<div class="shot-gallery__grid">${shots.map(s => {
        const on = shotSelected.has(s.id);
        return `<button type="button" class="shot-gallery__tile${on ? ' shot-gallery__tile--on' : ''}" data-action="${shotSelectMode ? 'shot-toggle' : 'shot-view'}" data-shot-id="${s.id}"><img src="${url(s)}" alt="${escAttr(s.name)}" loading="lazy"><span>${escAttr(formatNotifRelativeTime(s.createdAt))}</span></button>`;
      }).join('')}</div>`
        : '<p class="match-detail__empty">Nie masz jeszcze zrzutów. Dotknij aparatu u góry, żeby zrobić pierwszy.</p>'}
    </div>
    <div class="shot-gallery__actions-slot">${view ? '' : renderShotSelectActions(shots, n)}</div>`;
}

function renderShotSelectActions(shots, n) {
  return shotSelectMode && shots.length ? `
    <div class="notif-select-actions shot-gallery__select-actions" role="toolbar" aria-label="Akcje dla zaznaczonych">
      ${renderShotTools('data-shot-bulk="1"', !n, true)}
    </div>` : '';
}

/** v400: zaznaczanie bez przebudowy siatki — zdjęcia się nie przeładowują, zmieniają się tylko obwódki i paski. */
function patchShotGalleryList(root, shots) {
  const grid = root.querySelector('.shot-gallery__grid');
  if (!grid) return false;
  const tiles = [...grid.querySelectorAll('.shot-gallery__tile')];
  if (tiles.length !== shots.length || tiles.some((t, i) => Number(t.dataset.shotId) !== shots[i].id)) return false;
  [...shotSelected].forEach(id => { if (!shots.some(s => s.id === id)) shotSelected.delete(id); });
  const n = shotSelected.size;
  root.classList.toggle('shot-gallery--select', shotSelectMode);
  tiles.forEach(t => {
    t.classList.toggle('shot-gallery__tile--on', shotSelected.has(Number(t.dataset.shotId)));
    t.dataset.action = shotSelectMode ? 'shot-toggle' : 'shot-view';
  });
  const bar = root.querySelector('.shot-gallery__bar-slot');
  if (bar) bar.innerHTML = shotSelectMode ? `<div class="shot-gallery__bar">${renderSelectAllBar('shot-select-all', n === shots.length, n)}</div>` : '';
  const act = root.querySelector('.shot-gallery__actions-slot');
  if (act) act.innerHTML = renderShotSelectActions(shots, n);
  return true;
}

function openShotGallery() {
  shotGalleryOpen = true;
  shotViewId = null;
  shotSelectMode = false;
  shotSelected.clear();
  void renderShotGallery();
}

function shotDeleteConfirm(count) {
  const many = count > 1;
  return showAppConfirm({
    title: many ? `Usunąć ${count} ${plCountLabel(count, { one: 'zrzut', few: 'zrzuty', many: 'zrzutów' })}?` : 'Usunąć zrzut?',
    message: many
      ? 'Znikną z aplikacji. Te, które zapisano w galerii telefonu, tam zostaną.'
      : 'Zniknie z aplikacji. Jeśli zapisano go w galerii telefonu, tam zostanie.',
    confirmLabel: 'Usuń',
    danger: true,
  });
}

document.addEventListener('click', async e => {
  const a = e.target.closest?.('[data-action^="shot-"]');
  if (!a || a.disabled) return;
  const act = a.dataset.action;
  if (act === 'shot-gallery-open') { document.getElementById('shot-float')?.remove(); openShotGallery(); return; }
  if (act === 'shot-gallery-close') { shotGalleryOpen = false; shotViewId = null; void renderShotGallery(); return; }
  if (act === 'shot-view') {
    if (shotSuppressClick) { shotSuppressClick = false; return; }
    shotViewId = Number(a.dataset.shotId); void renderShotGallery(); return;
  }
  if (act === 'shot-view-back') { shotViewId = null; void renderShotGallery(); return; }
  if (act === 'shot-select-start') { shotSelectMode = true; shotSelected.clear(); void renderShotGallery(); return; }
  if (act === 'shot-select-cancel') { shotSelectMode = false; shotSelected.clear(); void renderShotGallery(); return; }
  if (act === 'shot-toggle') {
    if (shotSuppressClick) { shotSuppressClick = false; return; }
    const id = Number(a.dataset.shotId);
    if (shotSelected.has(id)) shotSelected.delete(id); else shotSelected.add(id);
    if (!shotSelected.size) shotSelectMode = false;
    void renderShotGallery();
    return;
  }
  const shots = await listShots().catch(() => []);
  if (act === 'shot-select-all') {
    if (shotSelected.size === shots.length) shotSelected.clear();
    else shots.forEach(s => shotSelected.add(s.id));
    void renderShotGallery();
    return;
  }
  const picked = a.dataset.shotBulk ? shots.filter(s => shotSelected.has(s.id)) : shots.filter(s => s.id === Number(a.dataset.shotId));
  if (!picked.length) return;
  if (act === 'shot-save') {
    try {
      await saveShotsToDevice(picked);
      showShotFloat(picked.length > 1 ? 'Zrzuty zapisane w galerii' : 'Zrzut zapisany w galerii', false);
    } catch (_) {}
  } else if (act === 'shot-share') {
    await shareShots(picked);
  } else if (act === 'shot-delete') {
    if (!(await shotDeleteConfirm(picked.length))) return;
    await shotDb('readwrite', st => picked.forEach(s => st.delete(s.id))).catch(() => {});
    shotSelected.clear();
    shotSelectMode = false;
    shotViewId = null;
    void renderShotGallery();
  }
});

// v396: przytrzymanie zrzutu w galerii = zaznaczanie (jak w centrum powiadomień)
var shotSuppressClick = false;
(() => {
  let timer = null;
  document.addEventListener('pointerdown', e => {
    const tile = e.target.closest?.('#shot-gallery .shot-gallery__tile');
    if (!tile || shotSelectMode) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      shotSuppressClick = true;
      shotSelectMode = true;
      shotSelected = new Set([Number(tile.dataset.shotId)]);
      if (navigator.vibrate) navigator.vibrate(15);
      void renderShotGallery();
    }, 550);
  });
  ['pointerup', 'pointercancel', 'pointermove'].forEach(ev => document.addEventListener(ev, e => {
    if (ev === 'pointermove' && Math.abs(e.movementY || 0) < 4) return;
    clearTimeout(timer);
  }));
  document.addEventListener('contextmenu', e => { if (e.target.closest?.('#shot-gallery')) e.preventDefault(); });
})();

if (shotBtn) shotBtn.addEventListener('click', () => void takeAppShot());
document.getElementById('shots-btn')?.addEventListener('click', () => openShotGallery());

function showToast(message, type = 'info') {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  el.className = `toast toast--${type} toast--visible`;
  el.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('toast--visible'), 3000);
}

function forceClearModals() {
  pendingConfirm = null;
  document.getElementById('app-confirm')?.remove();
}

function clearStuckOverlays() {
  if (!pendingConfirm) document.getElementById('app-confirm')?.remove();
}

function healOrphanUiState() {
  healFabBlockingState();
  // v365: archiwum tylko dla admina
  if (openPlannedSessionId && getPlannedSession(openPlannedSessionId)?.status === 'archived') openPlannedSessionId = null;
  if (!getRefereeSession()?.matchId) reconcileRefereeSession();
  if (matchListSelectMode && (openMatchId != null || currentTab !== 'matches' || matchesRosterTab !== 'matches')) {
    exitMatchListSelectMode();
  }
  if (planListSelectMode && (openPlannedSessionId != null || currentTab !== 'matches' || matchesRosterTab !== 'planning')) {
    exitPlanListSelectMode();
  }
  if (!openMatchId) {
    setPlayOpen = false;
    matchInfoOpen = false;
    servePickerMatchId = null;
    matchTeamEditSide = null;
    return;
  }
  const m = matches.find(x => x.id === openMatchId);
  if (!m) {
    const watchId = getWatchSession()?.matchId || pendingWatchMatchId;
    if (watchId === openMatchId) return;
    const refereeId = getRefereeSession()?.matchId || getRefereeTargetMatchId();
    if (refereeId === openMatchId) return;
    openMatchId = null;
    setPlayOpen = false;
    matchInfoOpen = false;
    servePickerMatchId = null;
    matchTeamEditSide = null;
    return;
  }
  if (isServeDuelActive(m) && isServeDuelStarter(m) && servePickerMatchId !== m.id) {
    servePickerMatchId = m.id;
    try { sessionStorage.setItem(SERVE_PICKER_KEY, String(m.id)); } catch (_) {}
  }
  if (setPlayOpen) {
    const active = isMatchActive(m);
    const archive = isMatchArchive(m);
    const editable = canEditMatch(m);
    const willShowSetPlay = !setDetailN && !editSetN && !archive && active && !reopenMatchEdit;
    const willShowArchive = shouldShowArchiveSetOverlay(m);
    const willShowDetail = !!setDetailN && !editSetN;
    if (!willShowSetPlay && !willShowArchive && !willShowDetail) {
      setPlayOpen = false;
      editSetN = null;
      setDetailN = null;
    }
  }
  if (servePickerMatchId) {
    const duelMatch = matches.find(x => x.id === servePickerMatchId);
    if (!duelMatch || !isServeDuelActive(duelMatch)) {
      servePickerMatchId = null;
      try { sessionStorage.removeItem(SERVE_PICKER_KEY); } catch (_) {}
    }
  }
  if (matchTeamEditSide && !canEditMatchTeamSide(m, matchTeamEditSide)) matchTeamEditSide = null;
}

function healFabBlockingState() {
  if (currentTab !== 'matches') {
    if (newMatchOpen || newPlannedOpen || planEditOpen) clearMatchFormOverlays();
    return;
  }
  if (openMatchId || openPlannedSessionId) {
    if (newMatchOpen || newPlannedOpen || planEditOpen) clearMatchFormOverlays();
  }
}

const APP_ALERT_META = {
  error: { title: 'Błąd', icon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>' },
  warn: { title: 'Uwaga', icon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>' },
  info: { title: 'Informacja', icon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>' },
};

/** v331: komunikat w stylu aplikacji zamiast systemowego alert(). Nie blokuje kodu. */
function appAlert(message, type = 'error', title = null) {
  const meta = APP_ALERT_META[type] || APP_ALERT_META.error;
  document.getElementById('app-alert')?.remove();
  const el = document.createElement('div');
  el.id = 'app-alert';
  el.className = `app-confirm app-alert app-alert--${type}`;
  const safe = String(message ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
  el.innerHTML = `
    <button class="app-confirm__backdrop" data-alert-close type="button" aria-label="Zamknij"></button>
    <div class="app-confirm__panel app-alert__panel" role="alertdialog" aria-modal="true" aria-labelledby="app-alert-title">
      <div class="app-alert__head">
        <span class="app-alert__icon">${meta.icon}</span>
        <h3 class="app-confirm__title app-alert__title" id="app-alert-title">${title || meta.title}</h3>
      </div>
      <p class="app-confirm__message app-alert__message">${safe}</p>
      <button class="btn btn--full app-alert__ok" data-alert-close type="button">OK</button>
    </div>`;
  el.addEventListener('click', e => {
    if (!e.target.closest('[data-alert-close]')) return;
    e.preventDefault();
    e.stopPropagation();
    el.remove();
  });
  document.body.appendChild(el);
  el.querySelector('.app-alert__ok')?.focus({ preventScroll: true });
}

function mountAppConfirmOverlay() {
  let el = document.getElementById('app-confirm');
  if (!el && pendingConfirm) {
    const { title, message, confirmLabel, cancelLabel, danger } = pendingConfirm;
    el = document.createElement('div');
    el.id = 'app-confirm';
    el.className = 'app-confirm';
    el.innerHTML = `
      <button class="app-confirm__backdrop" data-action="app-confirm-cancel" type="button" aria-label="Anuluj"></button>
      <div class="app-confirm__panel" role="alertdialog" aria-modal="true" aria-labelledby="app-confirm-title">
        <h3 class="app-confirm__title" id="app-confirm-title">${title || 'Potwierdź'}</h3>
        ${message ? `<p class="app-confirm__message">${message.replace(/\n/g, '<br>')}</p>` : ''}
        <div class="app-confirm__actions">
          <button class="btn btn--outline btn--full" data-action="app-confirm-cancel" type="button">${cancelLabel || 'Anuluj'}</button>
          <button class="btn btn--full${danger ? ' btn--danger' : ' btn--primary'}" data-action="app-confirm-ok" type="button">${confirmLabel || 'Tak'}</button>
        </div>
      </div>`;
    (document.getElementById('app') || document.body).appendChild(el);
  }
}

function dismissAppConfirm(result) {
  pendingConfirm?.resolve?.(result);
  pendingConfirm = null;
  document.getElementById('app-confirm')?.remove();
}

function showAppConfirm({ title, message = '', confirmLabel = 'Tak', cancelLabel = 'Anuluj', danger = false }) {
  return new Promise(resolve => {
    pendingConfirm = { title, message, confirmLabel, cancelLabel, danger, resolve };
    mountAppConfirmOverlay();
  });
}

function profileSyncStatusText(status, detail) {
  const label = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.statusLabel() : '';
  if (status === 'error' && detail) return `${label} — ${detail}`;
  return label;
}

const SYNC_ICON_OK = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/><path d="M9 12l2 2 4-4"/></svg>`;
const SYNC_ICON_SPIN = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 00-9-9 8.95 8.95 0 00-5.1 1.6L5 8"/><path d="M3 12a9 9 0 009 9 8.95 8.95 0 005.1-1.6L19 16"/><polyline points="8 3 5 8 10 8"/><polyline points="16 21 19 16 14 16"/></svg>`;
const SYNC_ICON_WARN = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`;
const SYNC_ICON_OFFLINE = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h.01"/><path d="M8.5 16.43a5 5 0 017 0"/><path d="M5 12.55a10 10 0 0114.08 0"/><path d="M2 8.82a16 16 0 0120 0"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`;

function profileSyncStatusLabel(status) {
  if (syncManualActive || status === 'syncing') return 'synchronizacja…';
  switch (status) {
    case 'synced': return 'połączono';
    case 'error': return 'błąd';
    case 'offline': return 'offline';
    default: return 'sprawdź';
  }
}

function profileSyncIcon(status) {
  if (syncManualActive || status === 'syncing') return SYNC_ICON_SPIN;
  if (status === 'synced') return SYNC_ICON_OK;
  if (status === 'error') return SYNC_ICON_WARN;
  if (status === 'offline') return SYNC_ICON_OFFLINE;
  return SYNC_ICON_SPIN;
}

function updateProfileSyncBadgeDOM() {
  const badge = document.querySelector('.profile-sync-badge');
  if (!badge) return;
  const status = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getStatus() : 'idle';
  const title = profileSyncStatusText(status, cloudSyncDetail);
  badge.className = `profile-sync-badge profile-sync-badge--${status}${syncManualActive ? ' profile-sync-badge--manual' : ''}`;
  badge.setAttribute('aria-label', `Synchronizacja: ${title}. Dotknij, aby odświeżyć.`);
  const iconWrap = badge.querySelector('.profile-sync-badge__icon');
  const statusEl = badge.querySelector('.profile-sync-badge__status');
  if (iconWrap) {
    iconWrap.className = `profile-sync-badge__icon${(syncManualActive || status === 'syncing') ? ' profile-sync-badge__icon--spin' : ''}`;
    iconWrap.innerHTML = profileSyncIcon(status);
  }
  if (statusEl) statusEl.textContent = profileSyncStatusLabel(status);
}

function getBiometricStore() {
  try {
    const raw = localStorage.getItem(BIOMETRIC_STORE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

function hasBiometricEnrolled(userId) {
  return !!(userId && getBiometricStore()[userId]?.credentialId);
}

function getPinUserKey() {
  const cloudUser = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser() : null;
  if (cloudUser?.id) return cloudUser.id;
  if (userSession.playerId != null) return `local:${userSession.playerId}`;
  return null;
}

function hasPin() {
  return !!userSession.pinHash;
}

function needsPinSetup() {
  return userSession.loggedIn && !hasPin();
}

function sanitizePinInput(el) {
  if (!el) return false;
  const max = parseInt(el.getAttribute('maxlength') || '4', 10) || 4;
  const clean = String(el.value || '').replace(/\D/g, '').slice(0, max);
  if (el.value === clean) return false;
  const sel = el.selectionStart;
  el.value = clean;
  const pos = sel != null ? Math.min(sel, clean.length) : clean.length;
  try { el.setSelectionRange(pos, pos); } catch (_) {}
  return true;
}

function isPinControlKey(e) {
  return e.ctrlKey || e.metaKey || e.altKey
    || ['Backspace', 'Delete', 'Tab', 'Escape', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key);
}

function bindPinInputGuards() {
  document.addEventListener('keydown', e => {
    if (!e.target.classList?.contains('pin-input')) return;
    if (isPinControlKey(e)) return;
    if (e.key.length === 1 && !/\d/.test(e.key)) e.preventDefault();
  });
  document.addEventListener('paste', e => {
    const el = e.target;
    if (!el.classList?.contains('pin-input')) return;
    e.preventDefault();
    const pasted = (e.clipboardData?.getData('text') || '').replace(/\D/g, '');
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const merged = (el.value.slice(0, start) + pasted + el.value.slice(end)).replace(/\D/g, '').slice(0, 4);
    el.value = merged;
    const pos = Math.min(start + pasted.length, merged.length);
    try { el.setSelectionRange(pos, pos); } catch (_) {}
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  document.addEventListener('input', e => {
    if (!e.target.classList?.contains('pin-input')) return;
    sanitizePinInput(e.target);
  }, true);
}

async function hashPin(pin, userKey) {
  const data = new TextEncoder().encode(`${userKey}:${pin}`);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return bufferToBase64(buf);
}

async function setUserPin(pin) {
  const key = getPinUserKey();
  if (!key) throw new Error('Brak konta użytkownika');
  if (!/^\d{4}$/.test(pin)) throw new Error('PIN musi mieć dokładnie 4 cyfry');
  userSession.pinHash = await hashPin(pin, key);
  userSession.pinKey = key;
}

async function clearUserPin() {
  if (typeof BadmintonCloud !== 'undefined') BadmintonCloud.forgetPin?.();
  userSession.pinHash = null;
  userSession.pinKey = null;
}

async function verifyUserPin(pin) {
  const key = userSession.pinKey || getPinUserKey();
  if (!key || !userSession.pinHash) return false;
  const hash = await hashPin(pin, key);
  return hash === userSession.pinHash;
}

async function verifyUserPinOrThrow(pin) {
  if (!(await verifyUserPin(pin))) throw new Error('Nieprawidłowy PIN');
}

async function verifySecurityAction({ pinInputId, useBiometric = false } = {}) {
  if (!hasPin()) throw new Error('Najpierw ustaw PIN w ustawieniach logowania');
  const cloudUser = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser() : null;
  if (useBiometric) {
    if (!cloudUser || !hasBiometricEnrolled(cloudUser.id)) {
      throw new Error('Biometria nie jest skonfigurowana');
    }
    await verifyDeviceBiometric(cloudUser);
    return;
  }
  const pin = document.getElementById(pinInputId)?.value || '';
  if (!/^\d{4}$/.test(pin)) throw new Error('Wpisz 4-cyfrowy PIN');
  await verifyUserPinOrThrow(pin);
}

const PROFILE_CAMERA_ICON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z"/><circle cx="12" cy="13" r="4"/></svg>`;
const PROFILE_REMOVE_ICON = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>`;

function renderProfileAvatarStack({ avatarHtml, changeAction, removeAction, removeAttrs = '' }) {
  return `
    <div class="profile-avatar-stack">
      <button class="profile-panel__avatar-wrap profile-panel__avatar-wrap--team" data-action="${changeAction}" type="button"${removeAttrs}>
        ${avatarHtml}
        <span class="profile-panel__camera">${PROFILE_CAMERA_ICON}</span>
      </button>
      ${removeAction ? `
        <button class="profile-avatar-remove" data-action="${removeAction}" type="button" aria-label="Usuń zdjęcie"${removeAttrs}>
          ${PROFILE_REMOVE_ICON}
        </button>
      ` : ''}
    </div>`;
}

function canUseBiometric() {
  return typeof window.PublicKeyCredential !== 'undefined';
}

function bufferToBase64(buf) {
  const bytes = new Uint8Array(buf);
  let str = '';
  for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
  return btoa(str);
}

function base64ToBuffer(b64) {
  const str = atob(b64);
  const buf = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) buf[i] = str.charCodeAt(i);
  return buf;
}

async function registerDeviceBiometric(user) {
  if (!canUseBiometric()) throw new Error('Urządzenie nie obsługuje logowania biometrycznego');
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: APP_NAME, id: window.location.hostname },
      user: {
        id: new TextEncoder().encode(user.id),
        name: user.email || user.id,
        displayName: getCurrentPlayer()?.displayName || 'Użytkownik',
      },
      pubKeyCredParams: [{ alg: -7, type: 'public-key' }, { alg: -257, type: 'public-key' }],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60000,
    },
  });
  if (!cred?.rawId) throw new Error('Nie udało się zapisać biometrii');
  const store = getBiometricStore();
  store[user.id] = { credentialId: bufferToBase64(cred.rawId) };
  localStorage.setItem(BIOMETRIC_STORE_KEY, JSON.stringify(store));
}

async function verifyDeviceBiometric(user) {
  const entry = getBiometricStore()[user?.id];
  if (!entry?.credentialId) throw new Error('Biometria nie jest skonfigurowana');
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  await navigator.credentials.get({
    publicKey: {
      challenge,
      rpId: window.location.hostname,
      allowCredentials: [{
        id: base64ToBuffer(entry.credentialId),
        type: 'public-key',
        transports: ['internal'],
      }],
      userVerification: 'required',
      timeout: 60000,
    },
  });
}

function clearLocalAppData() {
  localStorage.removeItem(STORAGE_KEY);
  players = [];
  teams = [];
  matches = [];
  plannedSessions = [];
  planNotifications = [];
  pushSubscriptions = {};
  userSession = {
    playerId: null,
    avatarUrl: null,
    notifications: false,
    loggedIn: false,
    authEmail: null,
    pinHash: null,
    pinKey: null,
  };
}

function updateSaveNameButton() {
  const input = document.getElementById('display-name');
  const btn = document.getElementById('save-name-btn');
  const errEl = document.getElementById('display-name-error');
  const player = getCurrentPlayer();
  if (!input || !btn || !player) return;
  const trimmed = clampPlayerOrTeamName(input.value);
  const unchanged = trimmed === player.displayName.trim();
  const taken = !unchanged && trimmed && isNameTaken(trimmed, player.id);
  const invalid = !trimmed;
  const tooLong = String(input.value ?? '').trim().length > MAX_PLAYER_TEAM_NAME_LEN;
  btn.disabled = unchanged || invalid || taken || tooLong;
  btn.classList.toggle('btn--primary', !btn.disabled);
  btn.classList.toggle('btn--secondary', btn.disabled);
  if (errEl) {
    errEl.textContent = taken ? 'Ta nazwa jest już zajęta' : tooLong ? `Maksymalnie ${MAX_PLAYER_TEAM_NAME_LEN} znaków` : '';
    errEl.hidden = !taken && !tooLong;
  }
}

async function triggerManualSync() {
  if (typeof BadmintonCloud === 'undefined' || !BadmintonCloud.isConfigured()) return;
  syncManualActive = true;
  updateProfileSyncBadgeDOM();
  showToast('Synchronizacja z chmurą…', 'info');
  try {
    const restored = await BadmintonCloud.tryRestoreLeagueFromLocal?.().catch(() => false);
    if (restored) {
      applyLeagueStateUiFromCloud();
      showToast('Przywrócono ligę z pamięci tego urządzenia do chmury', 'success');
      render();
    }
    const status = await BadmintonCloud.manualSync();
    const cloudUser = BadmintonCloud.getUser();
    if (cloudUser) {
      ensurePlayerForAuthUser(cloudUser);
      migrateLocalAvatarToLeague();
      publishLinkedPlayerToCloudIfNeeded(cloudUser);
    }
    applyLeagueStateUiFromCloud();
    render();
    if (status === 'synced') showToast('Połączono — dane zsynchronizowane', 'success');
    else if (status === 'offline') showToast('Offline — zapis tylko na urządzeniu', 'warn');
    else if (status === 'error') showToast(cloudSyncDetail || 'Błąd synchronizacji', 'error');
    else showToast(BadmintonCloud.statusLabel() || 'Gotowe', 'info');
  } catch (err) {
    showToast(err.message || 'Błąd synchronizacji', 'error');
  } finally {
    syncManualActive = false;
    updateProfileSyncBadgeDOM();
  }
}

async function verifyDangerousAction({
  confirmWord,
  textInputId,
  passwordInputId,
  emailInputId,
  useBiometric = false,
} = {}) {
  if (document.getElementById(textInputId)?.value.trim() !== confirmWord) {
    throw new Error(`Wpisz ${confirmWord}, aby potwierdzić`);
  }

  const cloudUser = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser() : null;
  const cloudReady = typeof BadmintonCloud !== 'undefined' && BadmintonCloud.isReady?.();

  if (useBiometric) {
    if (!cloudUser) throw new Error('Biometria wymaga zalogowanego konta');
    if (!hasBiometricEnrolled(cloudUser.id)) throw new Error('Biometria nie jest skonfigurowana');
    await verifyDeviceBiometric(cloudUser);
    return;
  }

  if (cloudReady && cloudUser) {
    if (BadmintonCloud.getAuthProvider() === 'email') {
      const pw = document.getElementById(passwordInputId)?.value || '';
      if (!pw) throw new Error('Podaj hasło, aby potwierdzić');
      await BadmintonCloud.verifyPassword(cloudUser.email, pw);
      return;
    }
    if (hasBiometricEnrolled(cloudUser.id)) {
      throw new Error('Potwierdź biometrią lub wpisz swój e-mail');
    }
    const emailConfirm = document.getElementById(emailInputId)?.value.trim().toLowerCase() || '';
    if (!cloudUser.email || emailConfirm !== cloudUser.email.toLowerCase()) {
      throw new Error('Wpisz swój adres e-mail, aby potwierdzić');
    }
    return;
  }

  const player = getCurrentPlayer();
  const second = document.getElementById(emailInputId)?.value.trim() || '';
  if (!player?.displayName || second.toLowerCase() !== player.displayName.toLowerCase()) {
    throw new Error('Wpisz swoje imię wyświetlane, aby potwierdzić');
  }
}

/** v363: przed usunięciem konta zawodnik zostaje w lidze jako gość — mecze i statystyki innych bez zmian. */
async function releasePlayerBeforeAccountDelete() {
  const player = getCurrentPlayer();
  if (!player) return;
  removePushSubscriptionFromLeague();
  player.isGuest = true;
  delete player.authUserId;
  delete player.authEmail;
  delete player.pendingClaim;
  touchPlayerUpdated(player);
  saveState({ skipCloudPush: true });
  try {
    await BadmintonCloud.flushLeaguePush();
  } catch (_) { /* konto i tak usuwamy; liga zaktualizuje się przy kolejnym zapisie */ }
}

async function executeDeleteAccount({ useBiometric = false } = {}) {
  deleteAccountError = '';
  if (typeof BadmintonCloud === 'undefined' || !BadmintonCloud.isConfigured()) return;
  const cloudUser = BadmintonCloud.getUser();
  if (!cloudUser) {
    deleteAccountError = 'Brak aktywnej sesji';
    render();
    return;
  }
  try {
    await verifyDangerousAction({
      confirmWord: DANGER_WORD_DELETE,
      textInputId: 'delete-confirm-text',
      passwordInputId: 'delete-confirm-password',
      emailInputId: 'delete-confirm-email',
      useBiometric,
    });
    await releasePlayerBeforeAccountDelete();
    await BadmintonCloud.deleteAccount();
    const store = getBiometricStore();
    delete store[cloudUser.id];
    localStorage.setItem(BIOMETRIC_STORE_KEY, JSON.stringify(store));
    localStorage.removeItem('badminton-sync-meta');
    if (cloudUser?.id) localStorage.removeItem(`badminton-sync-meta:${cloudUser.id}`);
    clearLocalAppData();
    deleteAccountOpen = false;
    authWantsProfile = false;
    profileOpen = false;
    render();
    showToast('Konto zostało usunięte', 'info');
  } catch (err) {
    deleteAccountError = err.message || 'Nie udało się usunąć konta';
    render();
  }
}

function resetAllStatsData() {
  matches.forEach(m => recordLeagueTombstone('matches', m.id));
  teams.forEach(t => recordLeagueTombstone('teams', t.id));
  players.filter(p => !p.authUserId).forEach(p => recordLeagueTombstone('players', p.id));

  players = players.filter(p => p.authUserId);
  matches = [];
  teams = [];
  signupInvites = [];
  plannedSessions = [];
  planNotifications = [];
  pushSubscriptions = {};
  leagueResetAt = Date.now();

  if (userSession.playerId != null && !getPlayer(userSession.playerId)) {
    userSession.playerId = null;
    userSession.avatarUrl = null;
  }
  suppressAutoPlayerBootstrap = false;
  openMatchId = null;
  openPlayerId = null;
  openTeamId = null;
  addGuestOpen = false;
  inviteShareOpen = false;
  playersRosterTab = 'players';
  newMatchOpen = false;
  newMatchDraft = null;
    newPlannedOpen = false;
    newPlannedDraft = null;
    planEditOpen = false;
    planEditDraft = null;
    openPlannedSessionId = null;
    planAssignPicker = null;
    matchesRosterTab = 'matches';
  newTeamOpen = false;
  newTeamDraft = null;
  matchView = 'detail';
  matchInfoOpen = false;
  setPlayOpen = false;
  editSetN = null;
  setDetailN = null;
  ctxTarget = null;
  reopenMatchEdit = false;
  clearSetTimer();
  clearMatchClockTicker();
}

async function executeResetStats({ useBiometric = false } = {}) {
  if (!isAppAdmin()) return;
  resetStatsError = '';
  try {
    await verifyDangerousAction({
      confirmWord: DANGER_WORD_RESET,
      textInputId: 'reset-confirm-text',
      passwordInputId: 'reset-confirm-password',
      emailInputId: 'reset-confirm-second',
      useBiometric,
    });
    resetAllStatsData();
    saveState({ skipCloudPush: true });
    if (typeof BadmintonCloud !== 'undefined' && BadmintonCloud.isConfigured() && BadmintonCloud.getUser()) {
      await BadmintonCloud.forcePushState({ allowEmpty: true });
    } else {
      saveState();
    }
    resetStatsOpen = false;
    render();
    showToast('Liga wyczyszczona — mecze i goście usunięte u wszystkich; konta zostają', 'success');
  } catch (err) {
    resetStatsError = err.message || 'Nie udało się wyzerować statystyk';
    render();
  }
}

async function executeChangeGoogleAccount({ useBiometric = false } = {}) {
  changeGoogleError = '';
  if (typeof BadmintonCloud === 'undefined' || !BadmintonCloud.isConfigured()) return;
  const cloudUser = BadmintonCloud.getUser();
  if (!cloudUser) {
    changeGoogleError = 'Brak aktywnej sesji';
    render();
    return;
  }
  if (BadmintonCloud.getAuthProvider() !== 'google') {
    changeGoogleError = 'Dostępne tylko dla konta Google';
    render();
    return;
  }
  const player = getCurrentPlayer();
  if (!player) {
    changeGoogleError = 'Brak profilu zawodnika';
    render();
    return;
  }
  try {
    await verifySecurityAction({ pinInputId: 'google-confirm-pin', useBiometric });
    sessionStorage.setItem(GOOGLE_RELINK_KEY, JSON.stringify({
      playerId: player.id,
      oldAuthUserId: cloudUser.id,
      at: Date.now(),
    }));
    googleRelinkInProgress = true;
    saveState();
    changeGoogleOpen = false;
    await BadmintonCloud.signOut();
    await BadmintonCloud.signInWithGoogle({ selectAccount: true });
  } catch (err) {
    googleRelinkInProgress = false;
    sessionStorage.removeItem(GOOGLE_RELINK_KEY);
    changeGoogleError = err.message || 'Nie udało się zmienić konta Google';
    changeGoogleOpen = true;
    render();
  }
}

function renderProfileSyncBadge() {
  if (typeof BadmintonCloud === 'undefined' || !BadmintonCloud.isConfigured()) return '';
  const status = BadmintonCloud.getStatus();
  const email = userSession.authEmail || BadmintonCloud.getUser()?.email || '';
  if (!email) return '';
  const title = escAttr(profileSyncStatusText(status, cloudSyncDetail));
  const spinClass = (syncManualActive || status === 'syncing') ? ' profile-sync-badge__icon--spin' : '';
  const statusLabel = profileSyncStatusLabel(status);
  return `
    <div class="profile-sync-wrap">
      <button class="profile-sync-badge profile-sync-badge--${status}${syncManualActive ? ' profile-sync-badge--manual' : ''}" data-action="sync-refresh" type="button" aria-label="Synchronizacja: ${title}. Dotknij, aby odświeżyć.">
        <span class="profile-sync-badge__icon${spinClass}">${profileSyncIcon(status)}</span>
        <span class="profile-sync-badge__text">
          <span class="profile-sync-badge__email">${escAttr(email)}</span>
          <span class="profile-sync-badge__sep" aria-hidden="true">·</span>
          <span class="profile-sync-badge__status">${statusLabel}</span>
        </span>
      </button>
    </div>`;
}

function renderDangerSecondFactorFields(prefix, { provider, cloudUser, bioReady } = {}) {
  const needsPassword = cloudUser && provider === 'email';
  const needsEmail = cloudUser && provider !== 'email' && !bioReady;
  const needsName = !cloudUser;
  if (needsPassword) {
    return `
      <label class="confirm-sheet__field">
        <span class="confirm-sheet__label">Hasło do konta</span>
        <input class="profile-card__input" id="${prefix}-confirm-password" type="password" autocomplete="current-password" placeholder="Hasło">
      </label>`;
  }
  if (needsEmail) {
    return `
      <label class="confirm-sheet__field">
        <span class="confirm-sheet__label">Twój adres e-mail</span>
        <input class="profile-card__input" id="${prefix}-confirm-second" type="email" autocomplete="email" placeholder="adres@email.com">
      </label>`;
  }
  if (needsName) {
    return `
      <label class="confirm-sheet__field">
        <span class="confirm-sheet__label">Twoje imię wyświetlane</span>
        <input class="profile-card__input" id="${prefix}-confirm-second" type="text" autocomplete="off" placeholder="Dokładnie jak w profilu">
      </label>`;
  }
  if (bioReady) {
    return '<p class="confirm-sheet__hint">Konto Google — wpisz słowo powyżej i potwierdź biometrią.</p>';
  }
  return '';
}

// ===== v359: panel admina (tylko konto admina, odblokowanie PIN-em) =====
const ADMIN_SAFE_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="12" cy="12" r="4"/><path d="M12 8v1M12 15v1M8 12h1M15 12h1"/><path d="M6 21v1M18 21v1"/></svg>';
/** v369: kłódka otwarta / zamknięta; `move` = pałąk właśnie się otwiera albo zamyka. */
function renderLockIcon(open, { size = 20, move = false } = {}) {
  return `<svg class="lock-icon${open ? ' lock-icon--open' : ''}${move ? ' lock-icon--move' : ''}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true"><path class="lock-icon__shackle" d="M8 11V7a4 4 0 018 0v4"/><rect x="5" y="11" width="14" height="10" rx="2"/></svg>`;
}
const LOCK_MOVE_MS = 350;
let adminUnlockedAt = 0;
let pinIconState = null;
let pinIconChangedAt = 0;

function renderPinLockIcon(pinOn) {
  if (pinIconState !== null && pinIconState !== pinOn) pinIconChangedAt = Date.now();
  pinIconState = pinOn;
  return renderLockIcon(!pinOn, { move: Date.now() - pinIconChangedAt < LOCK_MOVE_MS });
}
const ADMIN_TRASH_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/></svg>';

function renderAdminPanel() {
  if (!isAppAdmin()) return '';
  if (!adminPanelUnlocked) {
    return `
      <button class="admin-panel admin-panel--locked" data-action="admin-unlock-open" type="button">
        <span class="admin-panel__icon">${ADMIN_SAFE_ICON}</span>
        <span class="admin-panel__text">
          <span class="admin-panel__title">Panel admina</span>
          <span class="admin-panel__sub">Zablokowany</span>
        </span>
        <span class="admin-panel__lock">${renderLockIcon(false)}</span>
      </button>`;
  }
  const deletable = players
    .filter(p => p.id !== userSession.playerId && canDeletePlayer(p))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'pl'));
  const cloudOn = typeof BadmintonCloud !== 'undefined' && BadmintonCloud.isConfigured();
  return `
    <div class="admin-panel admin-panel--open">
      <div class="admin-panel__head">
        <span class="admin-panel__icon">${ADMIN_SAFE_ICON}</span>
        <span class="admin-panel__text">
          <span class="admin-panel__title">Panel admina</span>
          <span class="admin-panel__sub">Odblokowany</span>
        </span>
        <button class="admin-panel__relock" data-action="admin-lock" type="button" aria-label="Zablokuj">${renderLockIcon(true, { move: Date.now() - adminUnlockedAt < LOCK_MOVE_MS })}</button>
      </div>
      <button class="admin-action" data-action="admin-backup" type="button">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/></svg>
        Pobierz kopię ligi
      </button>
      <button class="admin-action" data-action="admin-archive-open" type="button">
        ${ARCHIVE_ICON}
        Archiwum (${getArchivedPlanningSessions().length})
      </button>
      <div class="admin-panel__group">
        <select class="profile-card__input admin-panel__select" id="admin-delete-player-select" aria-label="Zawodnik do usunięcia">
          <option value="">Wybierz zawodnika…</option>
          ${deletable.map(p => `<option value="${p.id}"${getPlayerLiveMatch(p.id) ? ' disabled' : ''}>${escAttr(p.displayName)}${p.isGuest ? ' (gość)' : ''}</option>`).join('')}
        </select>
        <button class="admin-action admin-action--danger" data-action="admin-delete-player" type="button">${ADMIN_TRASH_ICON}Usuń zawodnika</button>
      </div>
      <button class="admin-action admin-action--danger" data-action="open-reset-stats" type="button">${ADMIN_TRASH_ICON}Wyzeruj ligę (mecze, drużyny, goście)</button>
      ${cloudOn ? `
      <button class="admin-action admin-action--danger" data-action="open-delete-account" type="button">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
        Usuń konto i wszystkie dane
      </button>` : ''}
    </div>`;
}

/** v365: archiwum widzi tylko admin — także plany zarchiwizowane przez innych i te po terminie. */
function renderAdminArchive() {
  const list = getArchivedPlanningSessions();
  return `
    <div class="profile-panel sub-screen admin-archive">
      <div class="back-bar"><button class="back-btn" data-action="admin-archive-back" type="button"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 6l-6 6 6 6"/></svg>Profil</button></div>
      <h2 class="admin-archive__title">${ARCHIVE_ICON}<span>Archiwum</span></h2>
      <p class="section-label">Zaplanowane gry (${list.length})</p>
      ${list.length ? list.map(s => {
        const when = planDateParts(s);
        const m = s.startedMatchId ? matches.find(x => Number(x.id) === Number(s.startedMatchId)) : null;
        const canRestore = (Date.parse(s.scheduledAt) || 0) + PLAN_ARCHIVE_GRACE_MS > Date.now();
        return `
        <div class="admin-archive__item">
          <strong>${escAttr(when.day)}, ${when.time}</strong>
          <span>${escAttr(getPlanVenueName(s.placeId))} · ${s.defaultFormat === 'doubles' ? 'debel' : 'singiel'}</span>
          <span>${s.pool.length ? s.pool.map(id => escAttr(getPlayerName(id))).join(', ') : 'Nikt się nie zapisał'}</span>
          <span class="admin-archive__by">Organizator: ${escAttr(getPlayerName(s.createdByPlayerId) || '–')}</span>
          <div class="admin-archive__btns">
            ${m ? `<button class="admin-action" data-action="admin-archive-match" data-match-id="${m.id}" type="button">Otwórz mecz</button>` : ''}
            ${canRestore ? `<button class="admin-action" data-action="admin-archive-restore" data-session-id="${s.id}" type="button">Przywróć</button>` : ''}
            <button class="admin-action admin-action--danger" data-action="admin-archive-delete" data-session-id="${s.id}" type="button">${ADMIN_TRASH_ICON}Usuń</button>
          </div>
        </div>`;
      }).join('') : '<p class="match-detail__empty">Archiwum jest puste.</p>'}
    </div>`;
}

function renderAdminUnlockModal() {
  if (!adminUnlockOpen || !isAppAdmin()) return '';
  const cloudUser = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser() : null;
  const bioReady = !!(cloudUser && hasBiometricEnrolled(cloudUser.id));
  return `
    <div class="confirm-sheet confirm-sheet--admin" data-confirm="admin-unlock">
      <button class="confirm-sheet__backdrop" data-action="admin-unlock-close" type="button" aria-label="Anuluj"></button>
      <div class="confirm-sheet__panel">
        <h3 class="confirm-sheet__title">Panel admina</h3>
        ${hasPin() ? `
        <label class="confirm-sheet__field">
          <span class="confirm-sheet__label">PIN</span>
          <input class="profile-card__input pin-input" id="admin-unlock-pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" placeholder="••••">
        </label>` : '<p class="confirm-sheet__warn">Najpierw ustaw PIN w karcie Bezpieczeństwo.</p>'}
        ${adminUnlockError ? `<p class="auth-screen__error">${escAttr(adminUnlockError)}</p>` : ''}
        <div class="confirm-sheet__actions">
          ${hasPin() && bioReady ? `<button class="btn btn--secondary btn--full btn--biometric" data-action="admin-unlock-biometric" type="button">${BIOMETRIC_ICON}<span>Odblokuj biometrią</span></button>` : ''}
          <button class="btn btn--full btn--admin" data-action="admin-unlock-confirm" type="button"${hasPin() ? ' disabled' : ' hidden'}>Odblokuj</button>
          <button class="btn btn--outline btn--full" data-action="admin-unlock-close" type="button">Anuluj</button>
        </div>
      </div>
    </div>`;
}

async function executeAdminUnlock(useBiometric) {
  adminUnlockError = '';
  try {
    await verifySecurityAction({ pinInputId: 'admin-unlock-pin', useBiometric });
    adminPanelUnlocked = true;
    adminUnlockedAt = Date.now();
    adminUnlockOpen = false;
  } catch (err) {
    adminUnlockError = err.message || 'Nieprawidłowy PIN';
  }
  render();
  if (!adminPanelUnlocked) requestAnimationFrame(() => focusSheetField(document.getElementById('admin-unlock-pin')));
}

function downloadLeagueBackup() {
  const data = JSON.stringify(exportLeagueState(), null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  a.href = url;
  a.download = `liga-kopia-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  showToast('Pobrano kopię ligi', 'success');
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action^="admin-"]');
  if (!el || !isAppAdmin()) return;
  const action = el.dataset.action;
  if (action === 'admin-unlock-open') {
    adminUnlockOpen = true;
    adminUnlockError = '';
    render();
    requestAnimationFrame(() => focusSheetField(document.getElementById('admin-unlock-pin')));
  } else if (action === 'admin-unlock-close') {
    adminUnlockOpen = false;
    render();
  } else if (action === 'admin-unlock-confirm') {
    void executeAdminUnlock(false);
  } else if (action === 'admin-unlock-biometric') {
    void executeAdminUnlock(true);
  } else if (action === 'admin-lock') {
    // najpierw kłódka się zamyka, potem znika panel
    el.innerHTML = renderLockIcon(false, { move: true });
    adminPanelUnlocked = false;
    setTimeout(render, LOCK_MOVE_MS);
  } else if (action === 'admin-backup') {
    if (adminPanelUnlocked) downloadLeagueBackup();
  } else if (action === 'admin-archive-open') {
    if (!adminPanelUnlocked) return;
    adminArchiveOpen = true;
    render();
    window.scrollTo(0, 0);
  } else if (action === 'admin-archive-back') {
    adminArchiveOpen = false;
    render();
  } else if (action === 'admin-archive-match') {
    profileOpen = false;
    openPlannedSessionId = null;
    openMatch(parseInt(el.dataset.matchId, 10));
  } else if (action === 'admin-archive-restore') {
    const s = findPlannedSessionRaw(el.dataset.sessionId);
    if (!s) return;
    s.status = s.startedMatchId ? 'started' : 'open';
    touchPlannedSessionUpdated(s);
    saveState({ immediatePush: true });
    showToast('Przywrócono do zaplanowanych', 'success');
    render();
  } else if (action === 'admin-archive-delete') {
    promptDeletePlannedSession(findPlannedSessionRaw(el.dataset.sessionId));
  } else if (action === 'admin-delete-player') {
    if (!adminPanelUnlocked) return;
    const id = parseInt(document.getElementById('admin-delete-player-select')?.value || '', 10);
    const p = getPlayer(id);
    if (!p) { showToast('Wybierz zawodnika', 'warn'); return; }
    if (getPlayerLiveMatch(id)) { showToast('Zawodnik gra teraz mecz', 'warn'); return; }
    deletePlayerId = id;
    deletePlayerOpen = true;
    deletePlayerError = '';
    render();
    requestAnimationFrame(() => focusSheetField(document.getElementById('delete-player-pin')));
  }
});
document.addEventListener('input', e => {
  if (e.target.id !== 'admin-unlock-pin') return;
  const btn = document.querySelector('[data-action="admin-unlock-confirm"]');
  if (btn) btn.disabled = !/^\d{4}$/.test(e.target.value);
  if (/^\d{4}$/.test(e.target.value)) void executeAdminUnlock(false);
});

function renderDeleteAccountModal() {
  if (!deleteAccountOpen) return '';
  const cloudUser = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser() : null;
  const provider = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getAuthProvider() : null;
  const bioReady = cloudUser && hasBiometricEnrolled(cloudUser.id);
  return `
    <div class="confirm-sheet" data-confirm="delete-account">
      <button class="confirm-sheet__backdrop" data-action="close-delete-account" type="button" aria-label="Anuluj"></button>
      <div class="confirm-sheet__panel">
        <h3 class="confirm-sheet__title">Usunąć konto?</h3>
        <p class="confirm-sheet__warn">Usuniemy Twoje konto, logowanie i ustawienia. Rozegrane mecze zostaną w lidze — Twój zawodnik stanie się gościem bez konta. Tej operacji nie można cofnąć.</p>
        <label class="confirm-sheet__field">
          <span class="confirm-sheet__label">Wpisz <strong>${DANGER_WORD_DELETE}</strong>, aby potwierdzić</span>
          <input class="profile-card__input" id="delete-confirm-text" type="text" autocomplete="off" placeholder="${DANGER_WORD_DELETE}">
        </label>
        ${renderDangerSecondFactorFields('delete', { provider, cloudUser, bioReady })}
        ${deleteAccountError ? `<p class="auth-screen__error">${escAttr(deleteAccountError)}</p>` : ''}
        <div class="confirm-sheet__actions">
          ${bioReady ? `<button class="btn btn--secondary btn--full btn--biometric" data-action="delete-account-biometric" type="button">${BIOMETRIC_ICON}<span>Potwierdź biometrią</span></button>` : ''}
          <button class="btn btn--danger btn--full" data-action="confirm-delete-account" type="button" disabled>Usuń konto na zawsze</button>
          <button class="btn btn--outline btn--full" data-action="close-delete-account" type="button">Anuluj</button>
        </div>
      </div>
    </div>`;
}

function renderResetStatsModal() {
  if (!resetStatsOpen || !isAppAdmin()) return '';
  const cloudUser = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser() : null;
  const provider = cloudUser && typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getAuthProvider() : null;
  const bioReady = cloudUser && hasBiometricEnrolled(cloudUser.id);
  return `
    <div class="confirm-sheet" data-confirm="reset-stats">
      <button class="confirm-sheet__backdrop" data-action="close-reset-stats" type="button" aria-label="Anuluj"></button>
      <div class="confirm-sheet__panel">
        <h3 class="confirm-sheet__title">Wyczyścić całą ligę?</h3>
        <p class="confirm-sheet__warn">Usuniemy mecze, drużyny, gości i zaproszenia — <strong>globalnie w chmurze</strong>. Zawodnicy z kontem (zalogowani) zostają. Tej operacji nie można cofnąć.</p>
        <label class="confirm-sheet__field">
          <span class="confirm-sheet__label">Wpisz <strong>${DANGER_WORD_RESET}</strong>, aby potwierdzić</span>
          <input class="profile-card__input" id="reset-confirm-text" type="text" autocomplete="off" placeholder="${DANGER_WORD_RESET}">
        </label>
        ${renderDangerSecondFactorFields('reset', { provider, cloudUser, bioReady })}
        ${resetStatsError ? `<p class="auth-screen__error">${escAttr(resetStatsError)}</p>` : ''}
        <div class="confirm-sheet__actions">
          ${bioReady ? `<button class="btn btn--secondary btn--full btn--biometric" data-action="reset-stats-biometric" type="button">${BIOMETRIC_ICON}<span>Potwierdź biometrią</span></button>` : ''}
          <button class="btn btn--danger btn--full" data-action="confirm-reset-stats" type="button" disabled>Wyczyść ligę</button>
          <button class="btn btn--outline btn--full" data-action="close-reset-stats" type="button">Anuluj</button>
        </div>
      </div>
    </div>`;
}

/** v364: potwierdzenie PIN-em lub biometrią, jak wszędzie w aplikacji (zamiast wpisywania słowa). */
function renderChangeGoogleModal() {
  if (!changeGoogleOpen) return '';
  const cloudUser = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser() : null;
  const pinOn = hasPin();
  const bioReady = pinOn && cloudUser && hasBiometricEnrolled(cloudUser.id);
  const email = userSession.authEmail || cloudUser?.email || '';
  return `
    <div class="confirm-sheet" data-confirm="change-google">
      <button class="confirm-sheet__backdrop" data-action="close-change-google" type="button" aria-label="Anuluj"></button>
      <div class="confirm-sheet__panel">
        <h3 class="confirm-sheet__title">Zmienić konto Google?</h3>
        ${email ? `<p class="confirm-sheet__hint">Teraz: <strong>${escAttr(email)}</strong></p>` : ''}
        <p class="confirm-sheet__hint">Wybierzesz inne konto Google. Twój profil, mecze i statystyki przejdą na nie bez zmian.</p>
        ${pinOn ? renderPinInput('google-confirm-pin', 'PIN', 'off') : '<p class="confirm-sheet__warn">Najpierw ustaw PIN w karcie Bezpieczeństwo.</p>'}
        ${changeGoogleError ? `<p class="auth-screen__error">${escAttr(changeGoogleError)}</p>` : ''}
        <div class="confirm-sheet__actions">
          ${bioReady ? `<button class="btn btn--secondary btn--full btn--biometric" data-action="change-google-biometric" type="button">${BIOMETRIC_ICON}<span>Potwierdź biometrią</span></button>` : ''}
          <button class="btn btn--primary btn--full" data-action="confirm-change-google" type="button" disabled${pinOn ? '' : ' hidden'}>Wybierz inne konto</button>
          <button class="btn btn--outline btn--full" data-action="close-change-google" type="button">Anuluj</button>
        </div>
      </div>
    </div>`;
}

function renderUiSwitch({ on, action, label }) {
  return `<button class="ui-switch${on ? ' ui-switch--on' : ''}" data-action="${action}" type="button" role="switch" aria-checked="${on ? 'true' : 'false'}" aria-label="${escAttr(label)}"><span class="ui-switch__knob"></span></button>`;
}

function renderPinInput(id, label, autocomplete = 'new-password') {
  return `
      <label class="confirm-sheet__field">
        <span class="confirm-sheet__label">${label}</span>
        <input class="profile-card__input pin-input" id="${id}" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="${autocomplete}" placeholder="••••">
      </label>`;
}

const SECURITY_ICON_GOOGLE = AUTH_ICON_GOOGLE;

/** v353: jedna karta zamiast okna „Ustawienia logowania” — PIN, biometria, konto Google. */
function renderSecurityCard(cloudUser) {
  const pinOn = hasPin();
  const provider = cloudUser && typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getAuthProvider?.() : null;
  const bioAvailable = canUseBiometric() && !!cloudUser;
  const bioOn = bioAvailable && hasBiometricEnrolled(cloudUser.id);
  const email = userSession.authEmail || cloudUser?.email || '';
  let pinBody = '';
  if (!pinOn) {
    pinBody = `
      <div class="security-form__pair">
        ${renderPinInput('pin-setup-new', 'Nowy PIN')}
        ${renderPinInput('pin-setup-confirm', 'Powtórz')}
      </div>
      ${pinSetupError ? `<p class="auth-screen__error">${escAttr(pinSetupError)}</p>` : ''}
      <button class="btn btn--secondary btn--full" data-action="confirm-pin-setup" type="button" disabled id="pin-setup-submit">Zapisz PIN</button>`;
  }
  return `
    <div class="profile-card security-card${pinOn ? '' : ' security-card--attention'}" id="pin-setup-banner">
      <h3 class="profile-card__title">Bezpieczeństwo</h3>
      ${provider === 'google' ? `
      <div class="security-row">
        <span class="security-row__icon">${SECURITY_ICON_GOOGLE}</span>
        <span class="security-row__text">
          <span class="security-row__title">Konto Google</span>
          <span class="security-row__sub">${escAttr(email)}</span>
        </span>
        <button class="security-row__btn" data-action="open-change-google" type="button">Zmień</button>
      </div>` : ''}
      <div class="security-row">
        <span class="security-row__icon">${renderPinLockIcon(pinOn)}</span>
        <span class="security-row__text">
          <span class="security-row__title">PIN</span>
          <span class="security-row__sub">${pinOn ? 'Ustawiony' : 'Ustaw — potrzebny do usuwania drużyn i zawodników'}</span>
        </span>
        ${pinOn ? '<button class="security-row__btn" data-action="security-pin-change" type="button">Zmień</button>' : ''}
      </div>
      ${pinBody ? `<div class="security-form">${pinBody}</div>` : ''}
      ${bioAvailable ? `
      <div class="security-row">
        <span class="security-row__icon security-row__icon--bio">${BIOMETRIC_ICON}</span>
        <span class="security-row__text">
          <span class="security-row__title">Biometria</span>
          <span class="security-row__sub">Odcisk palca zamiast PIN-u</span>
        </span>
        ${renderUiSwitch({ on: bioOn, action: bioOn ? 'remove-biometric' : 'register-biometric', label: 'Biometria' })}
      </div>` : ''}
    </div>`;
}

/** v355: zmiana PIN-u w osobnym oknie — najpierw obecny PIN, dopiero potem nowy. */
function updateSecurityCardDOM() {
  const card = document.getElementById('pin-setup-banner');
  if (!card) { render(); return; }
  const cloudUser = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser() : null;
  card.outerHTML = renderSecurityCard(cloudUser);
  updatePinSetupButton();
}

function renderPinChangeModal() {
  if (!securityPinFlow || !hasPin()) return '';
  const err = loginSettingsError ? `<p class="auth-screen__error">${escAttr(loginSettingsError)}</p>` : '';
  let title = 'Zmień PIN';
  let body = '';
  if (securityPinFlow === 'change-current') {
    body = `
      ${renderPinInput('pin-change-current', 'Obecny PIN', 'current-password')}
      ${err}
      <div class="security-form__actions">
        <button class="btn btn--outline" data-action="security-pin-cancel" type="button">Anuluj</button>
        <button class="btn btn--secondary" data-action="pin-change-next" type="button" disabled id="pin-change-next">Dalej</button>
      </div>
      <button class="security-form__link" data-action="security-pin-forgot" type="button">Nie pamiętam PIN-u</button>`;
  } else if (securityPinFlow === 'change-new') {
    body = `
      <div class="security-form__pair">
        ${renderPinInput('pin-change-new', 'Nowy PIN')}
        ${renderPinInput('pin-change-confirm', 'Powtórz')}
      </div>
      ${err}
      <div class="security-form__actions">
        <button class="btn btn--outline" data-action="security-pin-cancel" type="button">Anuluj</button>
        <button class="btn btn--secondary" data-action="confirm-change-pin" type="button" disabled id="pin-change-submit">Zapisz</button>
      </div>`;
  } else {
    title = 'Nie pamiętam PIN-u';
    body = `
      <p class="security-form__hint">Potwierdź, że to Ty. Potem ustawisz nowy PIN.</p>
      ${renderPinRemoveFields()}
      ${err}
      <div class="security-form__actions">
        <button class="btn btn--outline" data-action="security-pin-cancel" type="button">Anuluj</button>
        <button class="btn btn--primary" data-action="confirm-remove-pin" type="button">Usuń PIN</button>
      </div>`;
  }
  return `
    <div class="confirm-sheet" data-confirm="pin-change">
      <button class="confirm-sheet__backdrop" data-action="security-pin-cancel" type="button" aria-label="Zamknij"></button>
      <div class="confirm-sheet__panel">
        <h3 class="confirm-sheet__title">${title}</h3>
        <div class="security-form security-form--sheet">${body}</div>
      </div>
    </div>`;
}

function renderPinRemoveFields() {
  const cloudUser = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser() : null;
  const provider = cloudUser && typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getAuthProvider() : null;
  if (cloudUser && provider === 'email') {
    return `
      <label class="confirm-sheet__field">
        <span class="confirm-sheet__label">Hasło do konta</span>
        <input class="profile-card__input" id="pin-remove-password" type="password" autocomplete="current-password" placeholder="Hasło">
      </label>`;
  }
  if (cloudUser?.email) {
    return `
      <label class="confirm-sheet__field">
        <span class="confirm-sheet__label">Twój e-mail</span>
        <input class="profile-card__input" id="pin-remove-email" type="email" autocomplete="email" placeholder="adres@email.com">
      </label>`;
  }
  return `
    <label class="confirm-sheet__field">
      <span class="confirm-sheet__label">Twoje imię w aplikacji</span>
      <input class="profile-card__input" id="pin-remove-name" type="text" autocomplete="off" placeholder="Dokładnie jak w profilu">
    </label>`;
}

async function verifyPinRemovalIdentity() {
  const cloudUser = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser() : null;
  const provider = cloudUser && typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getAuthProvider() : null;
  if (cloudUser && provider === 'email') {
    const pw = document.getElementById('pin-remove-password')?.value || '';
    if (!pw) throw new Error('Podaj hasło, aby usunąć PIN');
    await BadmintonCloud.verifyPassword(cloudUser.email, pw);
    return;
  }
  if (cloudUser?.email) {
    const email = document.getElementById('pin-remove-email')?.value.trim().toLowerCase() || '';
    if (email !== cloudUser.email.toLowerCase()) throw new Error('Wpisz swój adres e-mail, aby potwierdzić');
    return;
  }
  const player = getCurrentPlayer();
  const name = document.getElementById('pin-remove-name')?.value.trim() || '';
  if (!player?.displayName || name.toLowerCase() !== player.displayName.toLowerCase()) {
    throw new Error('Wpisz swoje imię wyświetlane, aby potwierdzić');
  }
}

function renderDeleteTeamModal() {
  if (!deleteTeamOpen || !deleteTeamId) return '';
  const team = getTeam(deleteTeamId);
  if (!team) return '';
  const cloudUser = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser() : null;
  const bioReady = !!(cloudUser && hasBiometricEnrolled(cloudUser.id));
  return `
    <div class="confirm-sheet" data-confirm="delete-team">
      <button class="confirm-sheet__backdrop" data-action="close-delete-team" type="button" aria-label="Anuluj"></button>
      <div class="confirm-sheet__panel">
        <h3 class="confirm-sheet__title">Usunąć drużynę „${escAttr(team.name)}”?</h3>
        <p class="confirm-sheet__warn">Wszelkie dane drużyny zostaną utracone. Zawodnicy składowi i historia meczów pozostaną — zniknie tylko zapisana drużyna z listy.</p>
        <label class="confirm-sheet__field">
          <span class="confirm-sheet__label">PIN (4 cyfry)</span>
          <input class="profile-card__input pin-input" id="delete-team-pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" placeholder="••••">
        </label>
        ${deleteTeamError ? `<p class="auth-screen__error">${escAttr(deleteTeamError)}</p>` : ''}
        <div class="confirm-sheet__actions">
          ${bioReady ? `<button class="btn btn--secondary btn--full btn--biometric" data-action="delete-team-biometric" type="button">${BIOMETRIC_ICON}<span>Potwierdź biometrią</span></button>` : ''}
          <button class="btn btn--danger btn--full" data-action="confirm-delete-team" type="button" disabled>Usuń drużynę</button>
          <button class="btn btn--outline btn--full" data-action="close-delete-team" type="button">Anuluj</button>
        </div>
      </div>
    </div>`;
}

function renderDeletePlayerModal() {
  if (!deletePlayerOpen || !deletePlayerId) return '';
  const player = getPlayer(deletePlayerId);
  if (!player) return '';
  const cloudUser = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser() : null;
  const bioReady = !!(cloudUser && hasBiometricEnrolled(cloudUser.id));
  const isGuest = !!player.isGuest;
  return `
    <div class="confirm-sheet" data-confirm="delete-player">
      <button class="confirm-sheet__backdrop" data-action="close-delete-player" type="button" aria-label="Anuluj"></button>
      <div class="confirm-sheet__panel">
        <h3 class="confirm-sheet__title">Usunąć ${isGuest ? 'gościa' : 'zawodnika'} „${escAttr(player.displayName)}”?</h3>
        <p class="confirm-sheet__warn">${isGuest
          ? 'Gość zniknie z listy. Mecze z jego udziałem pozostaną w historii.'
          : 'Zawodnik zniknie z listy. Mecze pozostaną, ale bez tej osoby w składach.'}</p>
        <label class="confirm-sheet__field">
          <span class="confirm-sheet__label">PIN (4 cyfry)</span>
          <input class="profile-card__input pin-input" id="delete-player-pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" placeholder="••••">
        </label>
        ${deletePlayerError ? `<p class="auth-screen__error">${escAttr(deletePlayerError)}</p>` : ''}
        <div class="confirm-sheet__actions">
          ${bioReady ? `<button class="btn btn--secondary btn--full btn--biometric" data-action="delete-player-biometric" type="button">${BIOMETRIC_ICON}<span>Potwierdź biometrią</span></button>` : ''}
          <button class="btn btn--danger btn--full" data-action="confirm-delete-player" type="button" disabled>${isGuest ? 'Usuń gościa' : 'Usuń zawodnika'}</button>
          <button class="btn btn--outline btn--full" data-action="close-delete-player" type="button">Anuluj</button>
        </div>
      </div>
    </div>`;
}

function updatePinSetupButton() {
  const btn = document.getElementById('pin-setup-submit');
  if (!btn) return;
  const pin = document.getElementById('pin-setup-new')?.value || '';
  const confirm = document.getElementById('pin-setup-confirm')?.value || '';
  setPrimaryWhenEnabled(btn, /^\d{4}$/.test(pin) && pin === confirm);
}

function setPrimaryWhenEnabled(btn, enabled) {
  btn.disabled = !enabled;
  btn.classList.toggle('btn--primary', enabled);
  btn.classList.toggle('btn--secondary', !enabled);
}

function updatePinChangeButton() {
  const next = document.getElementById('pin-change-next');
  if (next) setPrimaryWhenEnabled(next, /^\d{4}$/.test(document.getElementById('pin-change-current')?.value || ''));
  const btn = document.getElementById('pin-change-submit');
  if (!btn) return;
  const pin = document.getElementById('pin-change-new')?.value || '';
  const confirm = document.getElementById('pin-change-confirm')?.value || '';
  setPrimaryWhenEnabled(btn, /^\d{4}$/.test(pin) && pin === confirm);
}

async function confirmPinChangeCurrent() {
  loginSettingsError = '';
  const current = document.getElementById('pin-change-current')?.value || '';
  if (!(await verifyUserPin(current))) {
    loginSettingsError = 'Nieprawidłowy PIN';
    render();
    requestAnimationFrame(() => focusSheetField(document.getElementById('pin-change-current')));
    return;
  }
  pinChangeVerified = true;
  securityPinFlow = 'change-new';
  render();
  requestAnimationFrame(() => focusSheetField(document.getElementById('pin-change-new')));
}

function updateDeleteTeamConfirmButton() {
  const btn = document.querySelector('[data-action="confirm-delete-team"]');
  if (!btn) return;
  const pin = document.getElementById('delete-team-pin')?.value || '';
  btn.disabled = !/^\d{4}$/.test(pin);
}

function updateDeletePlayerConfirmButton() {
  const btn = document.querySelector('[data-action="confirm-delete-player"]');
  if (!btn) return;
  const pin = document.getElementById('delete-player-pin')?.value || '';
  btn.disabled = !/^\d{4}$/.test(pin);
}

async function confirmPinSetup() {
  pinSetupError = '';
  const pin = document.getElementById('pin-setup-new')?.value || '';
  const confirm = document.getElementById('pin-setup-confirm')?.value || '';
  if (!/^\d{4}$/.test(pin)) {
    pinSetupError = 'PIN musi mieć 4 cyfry';
    render();
    return;
  }
  if (pin !== confirm) {
    pinSetupError = 'PIN-y nie są identyczne';
    render();
    return;
  }
  try {
    await setUserPin(pin);
    pinSetupOpen = false;
    saveState();
    showToast('PIN zapisany', 'success');
    if (!userSession.tourDoneAt) {
      // v363: pierwszy raz w aplikacji → krótki przewodnik po głównych funkcjach
      profileOpen = false;
      currentTab = 'stats';
      render();
      setTimeout(() => startAppTour(), 450);
      return;
    }
    render();
  } catch (err) {
    pinSetupError = err.message || 'Nie udało się zapisać PIN';
    render();
  }
}

async function confirmRemovePin() {
  loginSettingsError = '';
  try {
    await verifyPinRemovalIdentity();
    await clearUserPin();
    pinSetupOpen = true;
    securityPinFlow = null;
    saveState({ immediatePush: true });
    showToast('PIN usunięty — ustaw nowy', 'success');
    render();
    requestAnimationFrame(() => document.getElementById('pin-setup-new')?.focus({ preventScroll: true }));
  } catch (err) {
    loginSettingsError = err.message || 'Nie udało się usunąć PIN';
    render();
  }
}

async function confirmChangePin() {
  loginSettingsError = '';
  const pin = document.getElementById('pin-change-new')?.value || '';
  const confirm = document.getElementById('pin-change-confirm')?.value || '';
  if (!pinChangeVerified) {
    securityPinFlow = 'change-current';
    render();
    return;
  }
  if (!/^\d{4}$/.test(pin)) {
    loginSettingsError = 'PIN musi mieć 4 cyfry';
    render();
    return;
  }
  if (pin !== confirm) {
    loginSettingsError = 'PIN-y nie są identyczne';
    render();
    return;
  }
  try {
    await setUserPin(pin);
    saveState({ immediatePush: true });
    showToast('PIN zmieniony', 'success');
    securityPinFlow = null;
    pinChangeVerified = false;
    render();
  } catch (err) {
    loginSettingsError = err.message || 'Nie udało się zmienić PIN';
    render();
  }
}

async function executeDeleteTeam({ useBiometric = false } = {}) {
  deleteTeamError = '';
  const teamId = deleteTeamId;
  if (!teamId || !canDeleteTeam(getTeam(teamId))) return;
  try {
    await verifySecurityAction({ pinInputId: 'delete-team-pin', useBiometric });
    const result = deleteTeamById(teamId);
    if (!result.ok) throw new Error(result.error || 'Nie udało się usunąć drużyny');
    deleteTeamOpen = false;
    deleteTeamId = null;
    openTeamId = null;
    await persistLeagueDeletion();
    showToast('Usunięto drużynę', 'info');
    render();
  } catch (err) {
    deleteTeamError = err.message || 'Nie udało się usunąć drużyny';
    render();
  }
}

async function executeDeletePlayer({ useBiometric = false } = {}) {
  deletePlayerError = '';
  const playerId = deletePlayerId;
  const player = getPlayer(playerId);
  if (!playerId || !canDeletePlayer(player) || getPlayerLiveMatch(playerId)) return;
  try {
    await verifySecurityAction({ pinInputId: 'delete-player-pin', useBiometric });
    // v316: admin usuwa też konto logowania w Supabase — inaczej zawodnik wracał po kolejnym logowaniu tym mailem.
    let authDeleteFailed = false;
    if (player.authUserId && isAppAdmin() && typeof BadmintonCloud !== 'undefined'
      && BadmintonCloud.isConfigured() && BadmintonCloud.getUser()) {
      try {
        await BadmintonCloud.adminDeleteUser(player.authUserId);
      } catch (err) {
        console.warn('[admin_delete_user]', err);
        authDeleteFailed = true;
      }
    }
    const result = deletePlayerById(playerId);
    if (!result.ok) throw new Error(result.error || 'Nie udało się usunąć zawodnika');
    deletePlayerOpen = false;
    deletePlayerId = null;
    openPlayerId = null;
    await persistLeagueDeletion();
    if (authDeleteFailed) {
      showToast('Usunięto zawodnika, ale konto logowania zostało w Supabase — usuń je w Authentication → Users', 'warn');
    } else {
      showToast(player.isGuest ? 'Usunięto gościa' : 'Usunięto zawodnika', 'info');
    }
    render();
  } catch (err) {
    deletePlayerError = err.message || 'Nie udało się usunąć zawodnika';
    render();
  }
}

function updateDangerConfirmButton({
  textId,
  confirmWord,
  passwordId,
  secondId,
  buttonSelector,
  cloudUser,
  provider,
  bioReady,
}) {
  const textOk = document.getElementById(textId)?.value.trim() === confirmWord;
  const btn = document.querySelector(buttonSelector);
  if (!btn) return;
  let ready = textOk;
  if (textOk && provider === 'email') {
    ready = !!(document.getElementById(passwordId)?.value || '').length;
  } else if (textOk && cloudUser && provider !== 'email') {
    ready = bioReady ? false : !!(document.getElementById(secondId)?.value || '').trim();
  } else if (textOk && !cloudUser) {
    ready = !!(document.getElementById(secondId)?.value || '').trim();
  }
  btn.disabled = !ready;
}

function updateDeleteConfirmButton() {
  const cloudUser = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser() : null;
  const provider = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getAuthProvider() : null;
  const bioReady = !!(cloudUser && hasBiometricEnrolled(cloudUser.id));
  updateDangerConfirmButton({
    textId: 'delete-confirm-text',
    confirmWord: DANGER_WORD_DELETE,
    passwordId: 'delete-confirm-password',
    secondId: 'delete-confirm-second',
    buttonSelector: '[data-action="confirm-delete-account"]',
    cloudUser,
    provider,
    bioReady,
  });
}

function updateResetStatsConfirmButton() {
  const cloudUser = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser() : null;
  const provider = cloudUser && typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getAuthProvider() : null;
  const bioReady = !!(cloudUser && hasBiometricEnrolled(cloudUser.id));
  updateDangerConfirmButton({
    textId: 'reset-confirm-text',
    confirmWord: DANGER_WORD_RESET,
    passwordId: 'reset-confirm-password',
    secondId: 'reset-confirm-second',
    buttonSelector: '[data-action="confirm-reset-stats"]',
    cloudUser,
    provider,
    bioReady,
  });
}

function updateChangeGoogleConfirmButton() {
  const btn = document.querySelector('[data-action="confirm-change-google"]');
  if (btn) btn.disabled = !/^\d{4}$/.test(document.getElementById('google-confirm-pin')?.value || '');
}

const NOTIF_ICON_PHONE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2"/><line x1="11" y1="18" x2="13" y2="18"/></svg>';

function updateProfileNotificationsCardDOM() {
  const card = document.querySelector('.profile-card--notifications');
  if (!card) return;
  document.querySelector('.personal-notify')?.remove();
  card.outerHTML = renderProfileNotificationsCard();
}

function renderProfileNotificationsCard() {
  const push = isPushDeliveryOn();
  const prefs = normalizeNotificationPrefs(userSession.notificationPrefs);
  const showPrefs = notifManageOpen ?? push;
  return `
      <div class="profile-card profile-card--notifications">
        <div class="security-row security-row--head">
          <span class="security-row__icon">${NOTIF_ICON_PHONE}</span>
          <span class="security-row__text">
            <span class="security-row__title">Powiadomienia na telefon</span>
            <span class="security-row__sub">${push ? 'Także gdy aplikacja jest zamknięta' : 'Tylko w aplikacji'}</span>
          </span>
          ${renderUiSwitch({ on: push, action: 'toggle-notif-push', label: 'Powiadomienia na telefon' })}
        </div>
        <button class="profile-notif-kinds${showPrefs ? ' profile-notif-kinds--open' : ''}" data-action="open-notif-manage" type="button" aria-expanded="${showPrefs ? 'true' : 'false'}">
          <span>Rodzaje powiadomień</span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        ${showPrefs ? getVisibleNotificationPrefGroups().map(g => `
        <div class="security-row security-row--sub">
          <span class="security-row__text">
            <span class="security-row__title">${escAttr(g.label)}</span>
            <span class="security-row__sub security-row__sub--wrap">${escAttr(g.desc)}</span>
          </span>
          ${renderUiSwitch({ on: !!prefs[g.key], action: 'toggle-notif-pref', label: g.label }).replace('data-action', `data-pref-key="${g.key}" data-action`)}
        </div>`).join('') : ''}
      </div>
      ${renderPersonalNotifySection()}`;
}

function renderPostWipeProfileSetup() {
  return `
    <div class="profile-panel sub-screen">
      <div class="profile-card">
        <h3 class="profile-card__title">Liga wyczyszczona</h3>
        <p class="profile-card__desc">Wszyscy zawodnicy, mecze i drużyny zostały usunięte z aplikacji. Możesz założyć nowy profil zawodnika lub się wylogować.</p>
        <button class="btn btn--primary btn--full" data-action="bootstrap-player-after-wipe" type="button">Utwórz profil zawodnika</button>
        <button class="btn btn--outline btn--full" data-action="logout" type="button">Wyloguj się</button>
      </div>
    </div>`;
}

function renderProfile() {
  if (!userSession.loggedIn) return renderProfileLoggedOut();

  const cloudUser = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser() : null;
  if (!getCurrentPlayer() && cloudUser && !suppressAutoPlayerBootstrap) {
    ensurePlayerForAuthUser(cloudUser);
  }

  const player = getCurrentPlayer();
  if (!player) {
    if (suppressAutoPlayerBootstrap) return renderPostWipeProfileSetup();
    return `<div class="profile-panel sub-screen"><p class="match-detail__empty">Ładowanie profilu…</p></div>`;
  }

  if (adminArchiveOpen && adminPanelUnlocked && isAppAdmin()) return renderAdminArchive();

  return `
    <div class="profile-panel sub-screen">
      ${renderProfileSyncBadge()}
      ${hasPin() ? '' : renderSecurityCard(cloudUser)}
      <div class="profile-card">
        <div class="profile-card__avatar-row">
          <div class="profile-avatar-stack">
            <button class="profile-panel__avatar-wrap" data-action="change-avatar" type="button">
              ${renderAvatarHtml(player.displayName, getPlayerAvatarUrl(player.id), 'avatar-lg')}
              <span class="profile-panel__camera">${PROFILE_CAMERA_ICON}</span>
            </button>
            ${getPlayerAvatarUrl(player.id) ? `
              <button class="profile-avatar-remove" data-action="remove-avatar" type="button" aria-label="Usuń zdjęcie">
                ${PROFILE_REMOVE_ICON}
              </button>
            ` : ''}
          </div>
        </div>
        <label class="profile-card__label profile-card__label--name" for="display-name">Imię wyświetlane</label>
        <input class="profile-card__input" id="display-name" type="text" value="${escAttr(player.displayName)}" maxlength="${MAX_PLAYER_TEAM_NAME_LEN}" autocomplete="name">
        <p class="profile-card__field-error" id="display-name-error" hidden></p>
        <button class="btn btn--secondary btn--full" id="save-name-btn" data-action="save-name" type="button" disabled>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
          Zapisz
        </button>
      </div>

      ${renderProfileNotificationsCard()}

      ${hasPin() ? renderSecurityCard(cloudUser) : ''}

      <button class="profile-tour" data-action="start-app-tour" type="button">
        <span class="profile-tour__icon" aria-hidden="true">🏸</span>
        <span class="profile-tour__text">
          <span class="profile-tour__title">Przewodnik po aplikacji</span>
          <span class="profile-tour__sub">7 kroków, niecała minuta</span>
        </span>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
      </button>

      <button class="btn btn--full profile-logout" data-action="logout" type="button">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9"/></svg>
        Wyloguj się
      </button>

      ${!isAppAdmin() && cloudUser && typeof BadmintonCloud !== 'undefined' && BadmintonCloud.isConfigured() ? `
      <button class="profile-delete-own" data-action="open-delete-account" type="button">Usuń moje konto</button>` : ''}

      ${renderAdminPanel()}
      ${renderResetStatsModal()}
      ${renderDeleteAccountModal()}
      ${renderChangeGoogleModal()}
      ${renderPinChangeModal()}
      ${renderAdminUnlockModal()}
      ${isAppAdmin() && adminPanelUnlocked ? renderDeletePlayerModal() : ''}
    </div>
  `;
}

function shouldElevateBottomNav() {
  return newMatchOpen
    || newPlannedOpen
    || planEditOpen
    || newTeamOpen
    || openMatchId != null
    || openPlannedSessionId != null
    || setPlayOpen
    || matchInfoOpen
    || matchTeamEditSide != null
    || matchListSelectMode
    || planListSelectMode;
}

function updateFabMenu() {
  const menu = document.getElementById('fab-menu');
  const fabEl = document.getElementById('fab');
  if (!menu || !fabEl) return;
  const show = playersFabMenuOpen
    && currentTab === 'players'
    && playersRosterTab === 'players'
    && !openPlayerId
    && !openTeamId
    && !addGuestOpen;
  menu.hidden = !show;
  menu.classList.toggle('fab-menu--open', show);
  fabEl.classList.toggle('fab--active', show);
  fabEl.setAttribute('aria-expanded', show ? 'true' : 'false');
}

function updateAppChrome() {
  const appEl = document.getElementById('app');
  if (appEl && userSession.loggedIn && !needsWelcomeScreen() && !shouldShowPlayerAuthChrome()) {
    appEl.classList.remove('app--auth-gate', 'app--auth-gate-profile', 'app--welcome');
  }
  const canAddMatch = currentTab === 'matches' && matchesRosterTab === 'matches' && canCreateMatch();
  const canAddPlan = currentTab === 'matches' && matchesRosterTab === 'planning' && hasAuthAccount() && !isSpectatorReadOnly();
  const fabVisible = !isFabChromeBlocked()
    && !isSpectatorReadOnly()
    && (canAddMatch || canAddPlan || (currentTab === 'players' && (playersRosterTab === 'players' || playersRosterTab === 'teams')))
    // v364: liczą się tylko ekrany bieżącej zakładki — zawodnik otwarty w „Zawodnicy” nie chowa plusa w „Mecze”
    && !(currentTab === 'matches'
      ? (openMatchId || openPlannedSessionId || newMatchOpen || newPlannedOpen || planEditOpen || matchListSelectMode || planListSelectMode)
      : (newTeamOpen || addGuestOpen || openPlayerId || openTeamId));
  document.getElementById('fab-anchor')?.classList.toggle('fab-anchor--visible', fabVisible);
  fab?.classList.toggle('fab--visible', fabVisible);
  if (!fabVisible) playersFabMenuOpen = false;
  updateFabMenu();
  document.getElementById('app')?.classList.toggle('app--ranking', currentTab === 'stats' && statsSubView === 'players' && !profileOpen);
  restoreStatsPage();
  document.getElementById('app')?.classList.toggle('app--nav-elevated', shouldElevateBottomNav());
  updateInstallBanner();
  scheduleShotSuggest();
}

/* v397: dymek „zrób zrzut na pamiątkę” — tylko dla zalogowanego zawodnika, gdy jego sukces jest na ekranie. */
const SHOT_SUGGEST_KEY = 'badminton-shot-suggest';
const SHOT_SUGGEST_MS = 6000;
let shotSuggestView = '';

function shotSuggestViewKey() {
  return [currentTab, openMatchId, openPlayerId, openTeamId, openPlannedSessionId, matchesRosterTab, playersRosterTab, statsSubView, setDetailN, setPlayOpen, profileOpen, notifCenterOpen, shotGalleryOpen].join('|');
}
const SHOT_SUGGEST_RECENT_MS = 12 * 3600000;
let shotSuggestTimer = null;
let shotSuggestHideTimer = null;

function shotSuggestSeen() {
  try { return JSON.parse(localStorage.getItem(SHOT_SUGGEST_KEY) || '[]'); } catch { return []; }
}
function markShotSuggestSeen(key) {
  const list = shotSuggestSeen().filter(k => k !== key);
  list.push(key);
  try { localStorage.setItem(SHOT_SUGGEST_KEY, JSON.stringify(list.slice(-300))); } catch { /* pełna pamięć */ }
}

function scheduleShotSuggest() {
  // zmiana widoku przy otwartym dymku → płynnie znika
  if (document.getElementById('shot-suggest') && shotSuggestViewKey() !== shotSuggestView) hideShotSuggest();
  clearTimeout(shotSuggestTimer);
  shotSuggestTimer = setTimeout(() => {
    try { maybeShowShotSuggest(); } catch (err) { console.warn('shot suggest', err); }
  }, 900);
}

function canShowShotSuggest() {
  const btn = document.getElementById('shot-btn');
  return userSession.loggedIn && userSession.playerId != null && getSessionRole() === 'player'
    && btn && !btn.hidden && !document.getElementById('shot-suggest')
    && !document.getElementById('app-tour') && !document.getElementById('app-confirm')
    && !document.getElementById('referee-ask')?.classList.contains('referee-ask--open')
    && !document.getElementById('app')?.classList.contains('app--referee')
    && !notifCenterOpen && !profileOpen && !shotGalleryOpen && !setPlayOpen && !document.hidden;
}

/** Bieżąca seria zwycięstw zawodnika kończąca się na meczu m (0, jeśli m przegrany). */
function playerWinStreakAt(pid, m) {
  const list = matches
    .filter(x => x.status === 'finished' && playerSideInMatch(pid, x) && (x.createdAt || 0) <= (m.createdAt || 0))
    .sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0));
  let streak = 0;
  list.forEach(x => {
    const side = playerSideInMatch(pid, x);
    const won = ensureMatchResultFields(x).result !== 'draw' && (side === 'A' ? x.scoreA > x.scoreB : x.scoreB > x.scoreA);
    streak = won ? streak + 1 : 0;
  });
  return streak;
}

let shotRankCheckedSig = '';
function leagueUpdatedAtForSuggest() {
  return matches.reduce((mx, x) => Math.max(mx, x.updatedAt || 0), 0);
}

function findShotSuggestion() {
  const me = Number(userSession.playerId);
  const seen = new Set(shotSuggestSeen());
  if (currentTab === 'matches' && openMatchId && !setDetailN) {
    const m = matches.find(x => Number(x.id) === Number(openMatchId));
    const side = m && m.status === 'finished' && m.isArchive !== true ? playerSideInMatch(me, m) : null;
    if (!side || Date.now() - (m.updatedAt || m.createdAt || 0) > SHOT_SUGGEST_RECENT_MS) return null;
    const keyM = `m-${m.id}`;
    if (seen.has(keyM)) return null; // ten mecz już miał dymek — nic nie liczymy
    const won = ensureMatchResultFields(m).result !== 'draw' && (side === 'A' ? m.scoreA > m.scoreB : m.scoreB > m.scoreA);
    const prev = computePlayerAchievements(me, matches.filter(x => x.id !== m.id));
    const now = computePlayerAchievements(me, matches);
    const fresh = ACHIEVEMENTS.find(x => now.has(x.id) && !prev.has(x.id));
    if (fresh && !seen.has(`ach-${fresh.id}`)) {
      return {
        key: `ach-${fresh.id}`, extraKey: keyM, icon: fresh.icon, emoji: true,
        title: `Nowa odznaka: ${fresh.title}!`,
        text: 'Otwórz ją i zrób zrzut na pamiątkę.',
        cta: 'Pokaż odznakę', achId: fresh.id,
      };
    }
    if (!won || seen.has(keyM)) return null;
    const my = side === 'A' ? m.scoreA : m.scoreB;
    const opp = side === 'A' ? m.scoreB : m.scoreA;
    const streak = playerWinStreakAt(me, m);
    if ([3, 5, 10, 15, 20].includes(streak)) {
      return { key: keyM, title: `${streak} ${plCountLabel(streak, { one: 'zwycięstwo', few: 'zwycięstwa', many: 'zwycięstw' })} z rzędu!`, text: 'Taka seria zasługuje na zrzut na pamiątkę.', cta: 'Zrób zrzut' };
    }
    const sets = (m.sets || []).filter(x => x.status === 'finished');
    const clean = sets.length >= 2 && sets.every(x => (side === 'A' ? x.scoreA > x.scoreB : x.scoreB > x.scoreA));
    return {
      key: keyM,
      title: `Gratulacje, wygrana ${my}:${opp}!`,
      text: clean ? 'Bez straty seta — zrób zrzut na pamiątkę.' : 'Zrób zrzut wyniku na pamiątkę.',
      cta: 'Zrób zrzut',
    };
  }
  if (currentTab === 'players' && Number(openPlayerId) === me && !openTeamId && !isAllSeasonsView()
    && document.getElementById('rank-card')) {
    const season = getActiveStatsSeason();
    const key = `rank1-${season}`;
    const sig = `${key}|${matches.length}|${leagueUpdatedAtForSuggest()}`;
    if (!seen.has(key) && shotRankCheckedSig !== sig) {
      shotRankCheckedSig = sig; // ranking liczymy raz na zmianę danych, nie przy każdym odświeżeniu
      if (!isPlayerRankLeader(me, getStatsSeasonMatches())) return null;
      return { key, title: `Prowadzisz w rankingu sezonu ${season}!`, text: 'Zrób zrzut swojego 1. miejsca na pamiątkę.', cta: 'Zrób zrzut' };
    }
  }
  return null;
}

const SHOT_SUGGEST_TROPHY = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg>';

function maybeShowShotSuggest() {
  if (!canShowShotSuggest()) return;
  const s = findShotSuggestion();
  if (!s) return;
  markShotSuggestSeen(s.key);
  if (s.extraKey) markShotSuggestSeen(s.extraKey);
  showShotSuggest(s);
}

function showShotSuggest(s) {
  hideShotSuggest(true);
  const btn = document.getElementById('shot-btn');
  const r = btn.getBoundingClientRect();
  const el = document.createElement('div');
  el.id = 'shot-suggest';
  el.className = 'shot-suggest';
  el.setAttribute('role', 'status');
  el.style.top = `${Math.round(r.bottom + 14)}px`;
  el.innerHTML = `
    <div class="shot-suggest__box">
      <span class="shot-suggest__icon${s.emoji ? ' shot-suggest__icon--emoji' : ''}" aria-hidden="true">${s.emoji ? escAttr(s.icon) : SHOT_SUGGEST_TROPHY}</span>
      <div class="shot-suggest__body">
        <p class="shot-suggest__title">${escAttr(s.title)}</p>
        <p class="shot-suggest__text">${escAttr(s.text)}</p>
        <div class="shot-suggest__actions">
          <button type="button" class="shot-suggest__later" data-shot-suggest="later">Nie teraz</button>
          <button type="button" class="shot-suggest__go" data-shot-suggest="go"${s.achId ? ` data-ach-id="${escAttr(s.achId)}"` : ''}>${SHOT_ICON_SMALL}${escAttr(s.cta)}</button>
        </div>
      </div>
    </div>
    <span class="shot-suggest__arrow" style="left:${Math.round(r.left + r.width / 2 - 7 - 12)}px"></span>`;
  document.getElementById('app')?.appendChild(el);
  shotSuggestView = shotSuggestViewKey();
  btn.classList.add('top-bar__shot-btn--hint');
  bindShotSuggestSwipe(el);
  requestAnimationFrame(() => el.classList.add('shot-suggest--in'));
  shotSuggestHideTimer = setTimeout(() => hideShotSuggest(), SHOT_SUGGEST_MS);
}

function hideShotSuggest(instant = false, dir = 0) {
  clearTimeout(shotSuggestHideTimer);
  document.getElementById('shot-btn')?.classList.remove('top-bar__shot-btn--hint');
  const el = document.getElementById('shot-suggest');
  if (!el) return;
  if (instant) { el.remove(); return; }
  el.id = '';
  if (dir) {
    el.style.transition = 'transform .2s ease, opacity .2s ease';
    el.style.transform = `translateX(${dir * 110}%)`;
    el.style.opacity = '0';
  } else el.classList.remove('shot-suggest--in');
  setTimeout(() => el.remove(), 220);
}

/** Przesunięcie dymka w bok = zrzucenie. */
function bindShotSuggestSwipe(el) {
  let x0 = null;
  let dx = 0;
  el.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    x0 = e.clientX; dx = 0;
    clearTimeout(shotSuggestHideTimer);
    el.style.transition = 'none';
  });
  el.addEventListener('pointermove', e => {
    if (x0 == null) return;
    dx = e.clientX - x0;
    el.style.transform = `translateX(${dx}px)`;
    el.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx) / 260));
  });
  const end = () => {
    if (x0 == null) return;
    x0 = null;
    if (Math.abs(dx) > 70) { hideShotSuggest(false, Math.sign(dx)); return; }
    el.style.transition = '';
    el.style.transform = '';
    el.style.opacity = '';
    if (Math.abs(dx) > 6) el.dataset.swiped = '1';
    shotSuggestHideTimer = setTimeout(() => hideShotSuggest(), SHOT_SUGGEST_MS / 2);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

const SHOT_ICON_SMALL = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>';

/** Odznaka: najpierw otwórz profil z podświetloną odznaką, potem zrzut. */
function openAchievementForShot(achId) {
  currentTab = 'players';
  playersRosterTab = 'players';
  openMatchId = null;
  openPlannedSessionId = null;
  openTeamId = null;
  openPlayerId = Number(userSession.playerId);
  profileOpen = false;
  notifCenterOpen = false;
  render();
  setTimeout(() => focusNotifTarget({ sel: '.achievements-card', achId }), 250);
  setTimeout(() => void takeAppShot(), 1300);
}

document.addEventListener('click', e => {
  const el = document.getElementById('shot-suggest');
  if (!el) return;
  const b = e.target.closest?.('[data-shot-suggest]');
  if (!b) {
    if (el.contains(e.target)) { if (el.dataset.swiped) { delete el.dataset.swiped; return; } }
    hideShotSuggest();
    return;
  }
  e.stopPropagation();
  e.preventDefault();
  hideShotSuggest(true);
  if (b.dataset.shotSuggest !== 'go') return;
  if (b.dataset.achId) openAchievementForShot(b.dataset.achId);
  else setTimeout(() => void takeAppShot(), 60);
}, true);

function isStandaloneApp() {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
}

function isIOSInstallable() {
  return /iPad|iPhone|iPod/i.test(navigator.userAgent) && !isStandaloneApp();
}

function updateInstallBanner() {
  const el = document.getElementById('pwa-install');
  if (!el) return;

  const installable = !isStandaloneApp() && (deferredInstallPrompt || isIOSInstallable());
  const loggedIn = userSession.loggedIn && !needsWelcomeScreen() && !shouldShowPlayerAuthChrome();
  let show = false;

  if (loggedIn && installable) {
    if (profileOpen) {
      show = !installHiddenThisProfileVisit;
    } else {
      show = !localStorage.getItem(INSTALL_DISMISS_KEY);
    }
  }

  el.hidden = !show;
  document.getElementById('app')?.classList.toggle('app--install-banner', show);

  const btn = document.getElementById('pwa-install-btn');
  if (btn && isIOSInstallable() && !deferredInstallPrompt) {
    btn.textContent = 'Jak?';
  } else if (btn) {
    btn.textContent = 'Zainstaluj';
  }
}

async function promptPwaInstall() {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    if (outcome === 'accepted') localStorage.setItem(INSTALL_DISMISS_KEY, '1');
    updateInstallBanner();
    return;
  }
  if (isIOSInstallable()) {
    appAlert('W Safari: dotknij ikony Udostępnij na dole ekranu, potem „Dodaj do ekranu początkowego”.', 'info');
  }
}

function dismissPwaInstall() {
  if (profileOpen) {
    installHiddenThisProfileVisit = true;
  } else {
    localStorage.setItem(INSTALL_DISMISS_KEY, '1');
  }
  updateInstallBanner();
}

function renderPasswordRecoveryScreen() {
  const pwType = profileAuthShowPassword ? 'text' : 'password';
  return `
    <div class="auth-screen auth-screen--recovery">
      <div class="auth-screen__inner">
        <header class="auth-screen__brand">
          <h1 class="auth-screen__title">Nowe hasło</h1>
          <p class="auth-screen__tagline">Ustaw nowe hasło do konta e-mail.</p>
        </header>
        <form class="auth-screen__form" data-action="password-recovery-form" novalidate>
          <label class="auth-screen__field auth-screen__field--password">
            <span class="auth-screen__field-icon">${AUTH_ICON_LOCK}</span>
            <input class="auth-screen__input auth-screen__input--password" id="recovery-password" name="password" type="${pwType}" autocomplete="new-password" minlength="6" placeholder="Nowe hasło">
            <span class="auth-screen__pw-actions">
              <button class="auth-screen__pw-toggle" data-action="toggle-auth-password" type="button" aria-label="${profileAuthShowPassword ? 'Ukryj hasło' : 'Pokaż hasło'}">
                ${authPasswordToggleIcon()}
              </button>
            </span>
          </label>
          <label class="auth-screen__field auth-screen__field--password">
            <span class="auth-screen__field-icon">${AUTH_ICON_LOCK}</span>
            <input class="auth-screen__input auth-screen__input--password" id="recovery-password-confirm" name="password-confirm" type="${pwType}" autocomplete="new-password" minlength="6" placeholder="Powtórz hasło">
          </label>
          ${passwordRecoveryError ? `<p class="auth-screen__error">${escAttr(passwordRecoveryError)}</p>` : ''}
          <button class="btn btn--primary btn--full auth-screen__submit" type="submit">Zapisz hasło</button>
        </form>
      </div>
    </div>`;
}

function mountForgotPasswordOverlay() {
  const root = document.getElementById('app');
  if (!root) return;
  let el = document.getElementById('forgot-password-root');
  if (!forgotPasswordOpen) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.id = 'forgot-password-root';
    root.appendChild(el);
  }
  el.className = 'confirm-sheet';
  el.innerHTML = `
    <button class="confirm-sheet__backdrop" data-action="close-forgot-password" type="button" aria-label="Zamknij"></button>
    <div class="confirm-sheet__panel">
      <h3 class="confirm-sheet__title">Reset hasła</h3>
      <p class="confirm-sheet__lead">Wyślemy link do ustawienia nowego hasła.</p>
      <label class="confirm-sheet__field">
        <span class="confirm-sheet__label">E-mail</span>
        <input class="profile-card__input" id="forgot-password-email" type="email" inputmode="email" autocapitalize="none" autocomplete="email" placeholder="np. jan@example.com" value="${escAttr(document.getElementById('auth-email')?.value || '')}">
      </label>
      ${forgotPasswordNotice ? `<p class="auth-screen__notice auth-screen__notice--success">${escAttr(forgotPasswordNotice)}</p>` : ''}
      ${forgotPasswordError ? `<p class="auth-screen__error">${escAttr(forgotPasswordError)}</p>` : ''}
      <div class="confirm-sheet__actions">
        <button class="btn btn--outline btn--full" data-action="close-forgot-password" type="button">Anuluj</button>
        <button class="btn btn--primary btn--full" data-action="submit-forgot-password" type="button">Wyślij link</button>
      </div>
    </div>`;
}

function renderAuthGateContent() {
  if (passwordRecoveryOpen) {
    return renderPasswordRecoveryScreen();
  }
  if (profileOpen) {
    return renderProfile();
  }
  const cloudReady = typeof BadmintonCloud !== 'undefined' && BadmintonCloud.isConfigured();
  if (!cloudReady) {
    return renderPlayerLocalAuthScreen();
  }
  return renderAuthScreen();
}

// ===== v354: zaproszenie krok po kroku (przeglądarka → instalacja → logowanie) =====
const INVITE_SKIP_INSTALL_KEY = 'badminton-invite-skip-install';
let inviteEmailOpen = false;
let inviteInstalledHere = false;
let invitePasteOpen = false;
let invitePasteError = '';
let inviteManifestPatched = false;

function getMobileOs() {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

function isInviteInstallSkipped() {
  try { return sessionStorage.getItem(INVITE_SKIP_INSTALL_KEY) === '1'; } catch (_) { return false; }
}

function buildPendingInviteUrl() {
  const base = window.location.origin + window.location.pathname;
  const claim = getPendingGuestClaim();
  if (claim?.playerId && claim?.token) return `${base}?claim=${claim.playerId}&t=${encodeURIComponent(claim.token)}${claim.name ? `&n=${encodeURIComponent(claim.name)}` : ''}`;
  const join = getPendingJoinInvite();
  if (join?.token) return `${base}?join=${encodeURIComponent(join.token)}${join.by ? `&od=${encodeURIComponent(join.by)}` : ''}`;
  const plan = getPendingPlanInvite();
  if (plan?.token) return `${base}?plan=${encodeURIComponent(plan.token)}`;
  return base;
}

function shouldShowInviteOnboarding() {
  if (userSession.loggedIn || passwordRecoveryOpen) return false;
  if (hasRefereeNamePending() || isWatchFlowActive() || isRefereeFlowActive()) return false;
  if (getSessionRole() === 'spectator') return false;
  if (typeof BadmintonCloud === 'undefined' || !BadmintonCloud.isConfigured()) return false;
  return !!getInviteLandingContext();
}

function getInviteOnboardingStep() {
  if (isInAppBrowser()) return 1;
  if (!isStandaloneApp() && !isInviteInstallSkipped() && getMobileOs() !== 'other') return 2;
  return 3;
}

function inviteOnboardingHeadline(ctx) {
  if (ctx.kind === 'guest') return `Przejmij profil gościa „${escAttr(ctx.name)}”`;
  if (ctx.kind === 'plan') return `${escAttr(ctx.organizerName)} zaprasza Cię do gry`;
  return ctx.inviterName ? `${escAttr(ctx.inviterName)} zaprasza Cię do ligi` : 'Ktoś zaprasza Cię do gry';
}

function renderInviteSteps(step) {
  const labels = ['Przeglądarka', 'Instalacja', 'Logowanie'];
  return `
    <ol class="onboard-steps" aria-label="Krok ${step} z 3">
      ${labels.map((l, i) => {
        const n = i + 1;
        const cls = n < step ? ' onboard-steps__item--done' : n === step ? ' onboard-steps__item--now' : '';
        return `<li class="onboard-steps__item${cls}"><span class="onboard-steps__dot">${n < step ? '✓' : n}</span><span class="onboard-steps__label">${l}</span></li>`;
      }).join('')}
    </ol>`;
}

const ONBOARD_ICON_SHARE_IOS = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7"/></svg>';

/** Android: link, który system przekaże zainstalowanej aplikacji (WebAPK) zamiast zostać w Chrome. */
function buildOpenInstalledAppIntent() {
  const u = new URL(buildPendingInviteUrl());
  return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end`;
}

function renderInviteOpenStep() {
  const os = getMobileOs();
  const url = buildPendingInviteUrl();
  const u = new URL(url);
  let openBtn = '';
  if (os === 'android') {
    const intent = `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url)};end`;
    openBtn = `<a class="btn btn--primary btn--full onboard__cta" href="${escAttr(intent)}">Otwórz w Chrome</a>`;
  } else if (os === 'ios') {
    openBtn = `<a class="btn btn--primary btn--full onboard__cta" href="${escAttr(`x-safari-https://${u.host}${u.pathname}${u.search}`)}">Otwórz w Safari</a>`;
  }
  const hint = 'Nie działa? Dotknij <b class="onboard__dots">⋯</b> u góry i wybierz otwieranie w przeglądarce.';
  return `
    <h1 class="onboard__title">Otwórz w przeglądarce</h1>
    <p class="onboard__text">Tutaj nie da się zalogować ani zainstalować aplikacji.</p>
    ${openBtn}
    <p class="onboard__hint">${hint}</p>
    <button class="onboard__link" data-action="copy-invite-link" type="button">${AUTH_ICON_COPY}<span>Skopiuj link</span></button>`;
}

function renderInviteInstallStep() {
  const os = getMobileOs();
  const skip = '<button class="onboard__link" data-action="onboard-skip-install" type="button">Pomiń — zaloguj się w przeglądarce</button>';
  if (inviteInstalledHere) {
    return `
      <h1 class="onboard__title">Zainstalowano!</h1>
      <p class="onboard__text">Teraz zaloguj się już w aplikacji.</p>
      ${os === 'android' ? `<a class="btn btn--primary btn--full onboard__cta" href="${escAttr(buildOpenInstalledAppIntent())}">Otwórz aplikację</a>
      <p class="onboard__hint">Nie otwiera się? Znajdziesz ją na ekranie głównym telefonu.</p>` : `<p class="onboard__hint">Znajdziesz ją na ekranie głównym telefonu.</p>`}
      ${skip}`;
  }
  if (os === 'android' && deferredInstallPrompt) {
    return `
      <h1 class="onboard__title">Zainstaluj aplikację</h1>
      <p class="onboard__text">${APP_NAME} pojawi się na ekranie głównym telefonu jak zwykła aplikacja. Otworzysz ją jednym dotknięciem, bez przeglądarki, i dostaniesz powiadomienia o meczach.</p>
      <button class="btn btn--primary btn--full onboard__cta" data-action="onboard-install" type="button">Zainstaluj</button>
      ${skip}`;
  }
  const lead = `<p class="onboard__text">${APP_NAME} pojawi się na ekranie głównym telefonu jak zwykła aplikacja — bez przeglądarki.</p>`;
  const steps = os === 'ios'
    ? [`Dotknij ${ONBOARD_ICON_SHARE_IOS} <b>Udostępnij</b>`, 'Wybierz <b>Do ekranu początkowego</b>', `Otwórz <b>${APP_NAME}</b> z ekranu`]
    : ['Dotknij <b>⋮</b> u góry', 'Wybierz <b>Zainstaluj aplikację</b> lub <b>Dodaj do ekranu głównego</b>', `Otwórz <b>${APP_NAME}</b> z ekranu`];
  return `
    <h1 class="onboard__title">Zainstaluj aplikację</h1>
    ${lead}
    <ol class="onboard__howto">${steps.map(t => `<li><span>${t}</span></li>`).join('')}</ol>
    ${skip}`;
}

function renderInviteLoginStep(ctx) {
  const sub = ctx.kind === 'guest'
    ? `Mecze i statystyki gościa „${escAttr(ctx.name)}” staną się Twoje.`
    : ctx.kind === 'plan' ? `${escAttr(ctx.bannerHeadline)} — po zalogowaniu dołączysz.` : 'Jednym dotknięciem, kontem Google.';
  return `
    <h1 class="onboard__title">Zaloguj się</h1>
    <p class="onboard__text">${sub}</p>
    <button class="auth-screen__google btn btn--primary btn--full onboard__cta" data-action="auth-google" type="button">
      <span class="auth-screen__google-icon">${AUTH_ICON_GOOGLE}</span>
      Zaloguj się z Google
    </button>
    <p class="auth-screen__divider"><span>lub e-mailem</span></p>
    <div class="onboard__email">${renderAuthEmailBlock({ claimNote: false })}</div>`;
}

function renderInviteOnboarding() {
  const ctx = getInviteLandingContext();
  const step = getInviteOnboardingStep();
  const body = step === 1 ? renderInviteOpenStep() : step === 2 ? renderInviteInstallStep() : renderInviteLoginStep(ctx);
  return `
    <div class="onboard">
      <header class="onboard__head">
        <img class="onboard__logo" src="${LOGO_HERO}" width="52" height="52" alt="" decoding="async">
        <p class="onboard__invite">${inviteOnboardingHeadline(ctx)}</p>
      </header>
      ${renderInviteSteps(step)}
      <section class="onboard__card">${body}</section>
      <button class="onboard__spectator" data-action="choose-role-spectator" type="button">Tylko popatrz jako kibic</button>
    </div>`;
}

/** iPhone: aplikacja z ekranu startowego ma osobną pamięć — dajemy jej link zaproszenia w adresie startowym. */
function patchManifestForInviteInstall() {
  if (inviteManifestPatched || getMobileOs() !== 'ios') return;
  const url = buildPendingInviteUrl();
  if (!url.includes('?')) return;
  inviteManifestPatched = true;
  try {
    window.history.replaceState({}, document.title, url.replace(window.location.origin, ''));
    const link = document.querySelector('link[rel="manifest"]');
    if (!link) return;
    fetch(link.href).then(r => r.json()).then(man => {
      man.start_url = url;
      man.scope = window.location.origin + window.location.pathname;
      (man.icons || []).forEach(ic => { ic.src = new URL(ic.src, link.href).href; });
      link.href = 'data:application/manifest+json,' + encodeURIComponent(JSON.stringify(man));
    }).catch(() => {});
  } catch (_) {}
}

function renderInviteOnboardingChrome(appEl) {
  content.innerHTML = renderInviteOnboarding();
  mountForgotPasswordOverlay();
  setSubtitle('welcome');
  appEl?.classList.add('app--welcome');
  appEl?.classList.remove('app--auth-gate', 'app--auth-gate-profile', 'app--booting');
  playersFabMenuOpen = false;
  if (getInviteOnboardingStep() === 2) patchManifestForInviteInstall();
  updateHeaderAvatar();
  updateAppChrome();
  syncBottomNav();
  saveUiState();
}

function renderInvitePasteBlock() {
  if (!(isStandaloneApp() && getMobileOs() === 'ios') || getInviteLandingContext()) return '';
  if (!invitePasteOpen) {
    return '<button class="onboard__link" data-action="invite-paste-open" type="button">Masz link z zaproszeniem? Wklej go</button>';
  }
  return `
    <div class="onboard__paste">
      <input class="profile-card__input" id="invite-paste-input" type="url" inputmode="url" autocapitalize="none" placeholder="Wklej link zaproszenia">
      ${invitePasteError ? `<p class="auth-screen__error">${escAttr(invitePasteError)}</p>` : ''}
      <button class="btn btn--primary btn--full" data-action="invite-paste-apply" type="button">Dalej</button>
    </div>`;
}

function applyPastedInviteLink(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch (_) { return false; }
  const p = u.searchParams;
  if (!(p.get('claim') && p.get('t')) && !p.get('join') && !p.get('plan')) return false;
  window.history.replaceState({}, document.title, window.location.pathname + u.search);
  parseClaimFromUrl();
  parseJoinFromUrl();
  parsePlanFromUrl();
  ensureGuestClaimAuthRoute();
  return true;
}

function renderWelcomeChrome(appEl, { fromSpectator = false } = {}) {
  content.innerHTML = renderWelcomeScreen({ fromSpectator });
  setSubtitle('welcome');
  appEl?.classList.add('app--welcome');
  appEl?.classList.remove('app--auth-gate', 'app--auth-gate-profile', 'app--booting');
  playersFabMenuOpen = false;
  updateHeaderAvatar();
  updateAppChrome();
  syncBottomNav();
  saveUiState();
  mountWatchNamePrompt();
  mountRefereeNamePrompt();
}

function renderAuthGateChrome(appEl) {
  content.innerHTML = renderAuthGateContent();
  mountForgotPasswordOverlay();
  setSubtitle(profileSubtitleKey());
  appEl?.classList.remove('app--welcome');
  appEl?.classList.add('app--auth-gate');
  appEl?.classList.toggle('app--auth-gate-profile', profileOpen && !userSession.loggedIn);
  playersFabMenuOpen = false;
  updateHeaderAvatar();
  updateAppChrome();
  syncBottomNav();
  saveUiState();
  mountInviteShareSheet();
  mountWatchNamePrompt();
  mountRefereeNamePrompt();
}

function render() {
  clearStuckOverlays();
  if (!profileOpen) { adminPanelUnlocked = false; adminUnlockOpen = false; }
  if (!adminPanelUnlocked) adminArchiveOpen = false;
  if (planInAppInviteSessionId || planAssignPicker || leagueInAppInviteOpen) {
    const onPlanDetail = currentTab === 'matches' && matchesRosterTab === 'planning' && openPlannedSessionId;
    if (!onPlanDetail) closePlanOverlays();
  }
  healOrphanUiState();
  enforceSpectatorTabAccess();
  syncSeasonToView();
  const appEl = document.getElementById('app');

  if (authBootstrapPending && !userSession.loggedIn) {
    appEl?.classList.add('app--booting');
    appEl?.classList.remove('app--auth-gate', 'app--auth-gate-profile', 'app--welcome');
    content.innerHTML = '';
    playersFabMenuOpen = false;
    syncBottomNav();
    updateAppChrome();
    saveUiState();
    return;
  }

  dismissBootCover();
  appEl?.classList.remove('app--booting');

  if (refereeNamePromptOpen && !userSession.loggedIn) {
    appEl?.classList.remove('app--auth-gate', 'app--auth-gate-profile', 'app--welcome');
    content.innerHTML = '<div class="referee-name-prompt-page" aria-hidden="true"></div>';
    setSubtitle('match-detail');
    playersFabMenuOpen = false;
    document.getElementById('app')?.classList.remove('app--nav-elevated');
    updateHeaderAvatar();
    syncBottomNav();
    updateAppChrome();
    saveUiState();
    mountInviteShareSheet();
    mountRefereeNamePrompt();
    return;
  }

  if (!rolePickerOpen && shouldShowInviteOnboarding()) {
    renderInviteOnboardingChrome(appEl);
    return;
  }

  if (rolePickerOpen && !userSession.loggedIn) {
    renderWelcomeChrome(appEl, { fromSpectator: isMatchSpectatorMode() || !!getWatchSession() });
    return;
  }

  if (needsWelcomeScreen()) {
    renderWelcomeChrome(appEl);
    return;
  }

  if (shouldShowPlayerAuthChrome()) {
    renderAuthGateChrome(appEl);
    return;
  }

  appEl?.classList.remove('app--auth-gate');
  appEl?.classList.remove('app--auth-gate-profile');
  appEl?.classList.remove('app--welcome');

  if (authWantsProfile && userSession.loggedIn) {
    profileOpen = true;
  }

  if (profileOpen) {
    if (needsPinSetup()) pinSetupOpen = true;
    authWantsProfile = false;
    // v356: tło (synchronizacja) nie przebudowuje profilu, gdy nic się nie zmieniło — bez migania i utraty wpisanych pól
    const profileHtml = renderProfile();
    const profileKey = profileRenderKey(profileHtml);
    if (profileKey !== lastProfileRenderKey || !content.querySelector('.profile-panel')) {
      content.innerHTML = profileHtml;
      lastProfileRenderKey = profileKey;
    } else {
      updateProfileSyncBadgeDOM();
    }
    mountForgotPasswordOverlay();
    setSubtitle(profileSubtitleKey());
    playersFabMenuOpen = false;
    document.getElementById('app')?.classList.toggle('app--nav-elevated', shouldElevateBottomNav());
    updateHeaderAvatar();
    requestAnimationFrame(() => {
      updateSaveNameButton();
      updateDeleteConfirmButton();
      updateResetStatsConfirmButton();
      updateChangeGoogleConfirmButton();
      updatePinSetupButton();
      updatePinChangeButton();
      if (needsPinSetup()) {
        document.getElementById('pin-setup-banner')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });
    syncBottomNav();
    updateAppChrome();
    saveUiState();
    return;
  }

  if (currentTab === 'stats') {
    if (statsSubView === 'global') {
      content.innerHTML = renderStatsGlobal();
      setSubtitle('stats-global');
    } else if (statsSubView === 'players') {
      content.innerHTML = renderStatsPlayers();
      setSubtitle('stats-players');
    } else if (statsSubView === 'h2h') {
      content.innerHTML = renderStatsH2H();
      setSubtitle('stats-h2h');
    } else {
      content.innerHTML = renderStatsMenu();
      setSubtitle('stats');
    }
  } else if (currentTab === 'matches') {
    if (openPlayerId && currentTab === 'matches' && isSpectatorReadOnly()) {
      content.innerHTML = renderPlayerDetail(openPlayerId, { spectatorBack: true });
      setSubtitle('player');
    } else if (openMatchId) {
      const m = matches.find(x => x.id === openMatchId);
      if (m) {
        content.innerHTML = renderMatchDetailPage(m);
        setSubtitle('match-detail');
      } else if (getWatchTargetMatchId() === openMatchId || getRefereeSession()?.matchId === openMatchId || getRefereeTargetMatchId() === openMatchId) {
        content.innerHTML = renderFlowMatchLoading({ referee: !!getRefereeSession()?.matchId });
        setSubtitle('match-detail');
      } else {
        closeMatch();
        content.innerHTML = renderMatches();
        setSubtitle('matches');
      }
    } else if (openPlannedSessionId) {
      const s = getPlannedSession(openPlannedSessionId);
      if (s) {
        content.innerHTML = renderPlannedSessionDetail(s);
        setSubtitle('planning-detail');
      } else {
        openPlannedSessionId = null;
        content.innerHTML = renderMatches();
        setSubtitle(matchesRosterTab === 'planning' ? (newPlannedOpen ? 'new-planning' : 'planning') : (newMatchOpen ? 'new-match' : 'matches'));
      }
    } else {
      content.innerHTML = renderMatches();
      if (matchesRosterTab === 'planning') {
        setSubtitle(newPlannedOpen ? 'new-planning' : 'planning');
      } else {
        setSubtitle(newMatchOpen ? 'new-match' : 'matches');
      }
    }
  } else {
    if (openPlayerId) {
      content.innerHTML = renderPlayerDetail(openPlayerId);
      setSubtitle('player');
    } else if (openTeamId) {
      content.innerHTML = renderTeamDetail(openTeamId);
      setSubtitle('team');
    } else {
      content.innerHTML = renderPlayers();
      setSubtitle('players');
    }
  }

  updateAppChrome();
  updateHeaderAvatar();
  updateHeaderNotifBtn();
  ensureLiveMatchTickers();
  syncBottomNav();
  saveUiState();
  scheduleMatchFaceFit();
  mountInviteShareSheet();
  mountPlanOverlays();
  mountPlanNotificationBanners();
  mountNotifCenterPanel();
  mountWatchNamePrompt();
  mountRefereeNamePrompt();
  centerSeriesStrip();
  requestAnimationFrame(() => {
    updateArchiveSetSaveButton();
    updateTeamSaveButton();
    updateDeleteTeamConfirmButton();
    syncAllTeamNameFieldChrome();
  });
}

profileBtn?.addEventListener('click', () => {
  if (isRefereeUiLocked()) return;
  closeNotifCenter();
  if (!userSession.loggedIn && (isSpectatorMode() || isMatchSpectatorMode())) {
    if (rolePickerOpen) {
      returnSpectatorToWatchMatch();
      return;
    }
    openRolePicker();
    return;
  }
  if (isSpectatorMode()) {
    openRolePicker();
    return;
  }
  if (!userSession.loggedIn && profileOpen) return;
  const opening = !profileOpen;
  profileOpen = !profileOpen;
  if (opening) installHiddenThisProfileVisit = false;
  render();
});

notifCenterBtn?.addEventListener('click', () => {
  if (isRefereeUiLocked() || !userSession.loggedIn || !hasAuthAccount()) return;
  if (notifCenterOpen) closeNotifCenter();
  else {
    notifCenterOpen = true;
    exitNotifListSelectMode();
  }
  profileOpen = false;
  render();
});

document.addEventListener('click', handleNotifUiClick);

document.addEventListener('pointerdown', e => {
  const notifItem = e.target.closest('#notif-center-root .notif-center__item[data-notif-id]');
  if (notifItem && notifCenterOpen && !notifListSelectMode) {
    const id = parseInt(notifItem.dataset.notifId, 10);
    if (!isNaN(id)) {
      longPressTimer = setTimeout(() => {
        longPressTimer = null;
        suppressNextClick = true;
        enterNotifListSelectMode(id);
        refreshNotifCenterUi();
      }, 550);
    }
  }
});

document.addEventListener('pointerup', () => {
  if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
});
document.addEventListener('pointercancel', () => {
  if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
});

document.querySelectorAll('.bottom-nav__item').forEach(btn => {
  btn.addEventListener('click', () => {
    if (needsWelcomeScreen() || shouldShowPlayerAuthChrome()) return;
    if (isRefereeUiLocked() && btn.dataset.tab !== 'matches') return;
    const nextTab = btn.dataset.tab;
    profileOpen = false;
    notifCenterOpen = false;
    exitNotifListSelectMode();
    resetTabToDefault(nextTab);
    currentTab = nextTab;
    document.querySelectorAll('.bottom-nav__item').forEach(b => {
      b.classList.toggle('bottom-nav__item--active', b === btn);
    });
    render();
  });
});

// v370: logo i nazwa aplikacji → lista meczów (ekran startowy)
document.getElementById('home-btn')?.addEventListener('click', () => {
  if (needsWelcomeScreen() || shouldShowPlayerAuthChrome() || isRefereeUiLocked()) return;
  matchesRosterTab = 'matches';
  document.querySelector('.bottom-nav__item[data-tab="matches"]')?.click();
  window.scrollTo({ top: 0 });
});

// ===== v363: przewodnik po aplikacji (podświetlenie + okienko z tekstem) =====
const APP_TOUR_STEPS = [
  {
    welcome: true,
    title: 'Witaj w lidze!',
    text: 'Zobacz w niecałą minutę, co tu jest: mecze na żywo, statystyki, osiągnięcia i umawianie się na grę.',
  },
  {
    target: '#profile-btn',
    title: 'Twój profil',
    text: 'Zdjęcie, imię, PIN i biometria. Tu włączysz powiadomienia na telefon. Niżej, w różowej karcie, są powiadomienia osobiste: wybierz bliskich, a dowiedzą się, jak Ci poszło.',
  },
  {
    target: '.bottom-nav__item[data-tab="stats"]',
    tab: 'stats',
    title: 'Statystyki',
    text: 'Ranking ligi. Kliknij zawodnika lub drużynę, by zobaczyć szczegóły, konfrontację i osiągnięcia.',
  },
  {
    target: '.bottom-nav__item[data-tab="matches"]',
    tab: 'matches',
    title: 'Mecze',
    text: 'Wyniki i mecze na żywo. W zakładce Zaplanowane umawiacie się na grę.',
  },
  {
    target: '#fab',
    tab: 'matches',
    title: 'Nowy mecz',
    text: 'Plusem zakładasz mecz albo planujesz grę. Licz punkty plusami na żywo — dostaniesz więcej statystyk.',
  },
  {
    target: '.bottom-nav__item[data-tab="players"]',
    tab: 'players',
    title: 'Zawodnicy i drużyny',
    text: 'Gracze i pary deblowe. Plusem zaprosisz znajomego albo dodasz gościa bez konta.',
  },
  {
    target: '#shot-btn',
    title: 'Zrzut ekranu',
    text: 'Aparat robi zrzut tego, co widzisz — bez górnego paska i menu. Zrzut zostaje w aplikacji. Po wygranej czy nowej odznace podpowiemy, kiedy warto zrobić go na pamiątkę.',
  },
  {
    target: '#shots-btn',
    title: 'Moje zrzuty',
    text: 'Tu są Twoje zrzuty. Przytrzymaj zdjęcie, żeby zaznaczyć kilka — potem zapiszesz je w galerii telefonu, udostępnisz albo usuniesz.',
  },
  {
    target: '#notif-center-btn',
    title: 'Powiadomienia',
    text: 'Zaproszenia, wyniki meczów, osiągnięcia i awanse w rankingu. Różowe to powiadomienia od bliskich — możesz odpowiedzieć serduszkiem, brawami albo przytulasem. Gotowe — miłej gry!',
  },
];
let appTourStep = -1;
/** v387: pojedyncza podpowiedź o nowej funkcji (zamiast całego samouczka). */
let appTourOnly = null;

function getAppTourSteps() {
  return appTourOnly || APP_TOUR_STEPS;
}

function isTourTargetVisible(el) {
  if (!el || el.hidden) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function startAppTour() {
  if (!userSession.loggedIn) return;
  appTourOnly = null;
  profileOpen = false;
  notifCenterOpen = false;
  openMatchId = null;
  openPlayerId = null;
  openTeamId = null;
  resetTabToDefault('stats');
  currentTab = 'stats';
  appTourStep = 0;
  render();
  renderAppTour();
}

function finishAppTour() {
  appTourStep = -1;
  appTourOnly = null;
  document.getElementById('app-tour')?.remove();
  if (!userSession.tourDoneAt) {
    userSession.tourDoneAt = Date.now();
    saveState();
  }
}

function goAppTourStep(n) {
  if (n >= getAppTourSteps().length) { finishAppTour(); return; }
  appTourStep = Math.max(0, n);
  const step = getAppTourSteps()[appTourStep];
  if (step.tab && currentTab !== step.tab) {
    resetTabToDefault(step.tab);
    currentTab = step.tab;
    render();
  }
  renderAppTour();
}

function renderAppTour() {
  if (appTourStep < 0) return;
  const step = getAppTourSteps()[appTourStep];
  let root = document.getElementById('app-tour');
  if (!root) {
    root = document.createElement('div');
    root.id = 'app-tour';
    root.className = 'app-tour';
    document.body.appendChild(root);
  }
  const target = step.target ? document.querySelector(step.target) : null;
  const visible = isTourTargetVisible(target);
  const last = appTourStep === getAppTourSteps().length - 1;
  const dots = getAppTourSteps().map((_, i) => `<span class="app-tour__dot${i === appTourStep ? ' app-tour__dot--on' : ''}"></span>`).join('');
  const foot = step.welcome ? `
      <button class="btn btn--primary btn--full" data-tour="next" type="button">Pokaż mi aplikację</button>
      <button class="app-tour__skip app-tour__skip--later" data-tour="skip" type="button">Nie teraz — znajdę to w profilu</button>` : `
      <div class="app-tour__foot">
        <div class="app-tour__dots">${dots}</div>
        <div class="app-tour__btns">
          ${last ? '' : '<button class="app-tour__skip" data-tour="skip" type="button">Pomiń</button>'}
          ${appTourStep > 0 ? '<button class="btn btn--outline app-tour__btn" data-tour="back" type="button">Wstecz</button>' : ''}
          <button class="btn btn--primary app-tour__btn" data-tour="next" type="button">${last ? 'Gotowe' : 'Dalej'}</button>
        </div>
      </div>`;
  root.innerHTML = `
    <div class="app-tour__shade${visible ? ' app-tour__shade--clear' : ''}"></div>
    ${visible ? '<div class="app-tour__spot"></div>' : ''}
    <div class="app-tour__card${step.welcome ? ' app-tour__card--welcome' : ''}" role="dialog" aria-live="polite" aria-label="${escAttr(step.title)}">
      ${step.welcome ? '<span class="app-tour__hello" aria-hidden="true">🏸</span>' : ''}
      <p class="app-tour__title">${escAttr(step.title)}</p>
      <p class="app-tour__text">${escAttr(step.text)}</p>
      ${foot}
    </div>`;
  positionAppTour();
}

function positionAppTour() {
  const root = document.getElementById('app-tour');
  if (!root || appTourStep < 0) return;
  const step = getAppTourSteps()[appTourStep];
  const target = step.target ? document.querySelector(step.target) : null;
  const card = root.querySelector('.app-tour__card');
  const spot = root.querySelector('.app-tour__spot');
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (!card) return;
  const cw = Math.min(340, vw - 24);
  card.style.width = `${cw}px`;
  if (!spot || !isTourTargetVisible(target)) {
    card.style.left = `${(vw - cw) / 2}px`;
    card.style.top = `${Math.max(16, (vh - card.offsetHeight) / 2)}px`;
    return;
  }
  const r = target.getBoundingClientRect();
  const pad = 6;
  spot.style.left = `${r.left - pad}px`;
  spot.style.top = `${r.top - pad}px`;
  spot.style.width = `${r.width + pad * 2}px`;
  spot.style.height = `${r.height + pad * 2}px`;
  const ch = card.offsetHeight;
  const below = r.bottom + pad + 12;
  const above = r.top - pad - 12 - ch;
  const top = below + ch <= vh - 8 ? below : Math.max(8, above);
  const left = Math.min(Math.max(12, r.left + r.width / 2 - cw / 2), vw - cw - 12);
  card.style.left = `${left}px`;
  card.style.top = `${top}px`;
}

document.addEventListener('click', e => {
  const btn = e.target.closest('[data-tour]');
  if (btn) {
    e.preventDefault();
    e.stopPropagation();
    const a = btn.dataset.tour;
    if (a === 'skip') finishAppTour();
    else if (a === 'back') goAppTourStep(appTourStep - 1);
    else goAppTourStep(appTourStep + 1);
    return;
  }
  if (e.target.closest('[data-action="start-app-tour"]')) {
    e.preventDefault();
    startAppTour();
  }
}, true);
window.addEventListener('resize', () => positionAppTour());

function handleGlobalModalClick(e) {
  const actionEl = e.target.closest('[data-action]');
  if (!actionEl) return;
  const action = actionEl.dataset.action;
  if (action === 'app-confirm-cancel') {
    e.preventDefault();
    dismissAppConfirm(false);
    return;
  }
  if (action === 'app-confirm-ok') {
    e.preventDefault();
    dismissAppConfirm(true);
    return;
  }
  if (action === 'draw-server') {
    if (servePickerPhase || serveDrawRunning) return;
    const m = matches.find(x => x.id === openMatchId);
    if (m && requireLiveMatchControl(m) && isServeDuelStarter(m)) {
      e.preventDefault();
      drawServeSide(m);
    }
    return;
  }
  if (action === 'pick-server') {
    if (servePickerPhase || serveDrawRunning) return;
    const m = matches.find(x => x.id === openMatchId);
    if (m && requireLiveMatchControl(m) && isServeDuelStarter(m)) {
      e.preventDefault();
      confirmServeSide(m, actionEl.dataset.side);
    }
    return;
  }
  if (action === 'cancel-serve-picker' || action === 'cancel-serve-picker-backdrop') {
    const m = matches.find(x => x.id === openMatchId);
    if (m && requireLiveMatchControl(m) && isServeDuelStarter(m)) {
      e.preventDefault();
      cancelServePicker(m);
    }
  }
}

document.addEventListener('click', e => {
  if (e.target.closest('[data-action="close-forgot-password"]')) {
    closeForgotPasswordModal();
    return;
  }
  if (e.target.closest('[data-action="submit-forgot-password"]')) {
    void submitForgotPasswordForm();
    return;
  }
  if (e.target.closest('[data-action="confirm-watch-entry"]')) {
    const name = document.getElementById('watch-spectator-name')?.value || '';
    confirmWatchEntry(name);
    return;
  }
  if (e.target.closest('[data-action="confirm-referee-entry"]')) {
    const name = document.getElementById('referee-display-name')?.value || '';
    confirmRefereeEntry(name);
    return;
  }
  if (e.target.closest('[data-action="dismiss-watch-prompt"]')) {
    watchNamePromptOpen = false;
    pendingWatchMatchId = null;
    render();
  }
  if (e.target.closest('[data-action="dismiss-referee-prompt"]')) {
    clearRefereeNamePending();
    render();
  }
});

document.addEventListener('click', handleGlobalModalClick, true);

document.addEventListener('click', e => {
  if (playersFabMenuOpen && !e.target.closest('#fab-anchor')) {
    playersFabMenuOpen = false;
    updateFabMenu();
  }
  const hasMatchPicker = newMatchDraft?.openTeamPickerSide || newMatchDraft?.openPlayerPickerSlot;
  const hasTeamPicker = newTeamDraft?.openPlayerPickerSlot;
  if (!hasMatchPicker && !hasTeamPicker) return;
  if (e.target.closest('.dropdown-picker, [data-action="present-manual"]')) return;
  closeOpenPickers();
});

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (forgotPasswordOpen) {
    closeForgotPasswordModal();
    return;
  }
  if (document.getElementById('app-confirm')) {
    dismissAppConfirm(false);
    return;
  }
  if (planInAppInviteSessionId || planAssignPicker || leagueInAppInviteOpen) {
    closePlanOverlays();
    render();
  }
});

document.addEventListener('change', e => {
  if (e.target.matches('[data-action="timeline-filter"]')) {
    const kind = e.target.dataset.timelineKind;
    if (kind === 'warmup' || kind === 'serve') {
      timelineBarFilters[kind] = e.target.checked;
      refreshMatchTimelineBar();
    }
    return;
  }
  if (e.target.matches('[data-action="match-filter-draws"]')) {
    matchFilters.drawsOnly = e.target.checked;
    if (matchFilters.drawsOnly) {
      matchFilters.winnerIds = [];
    }
    updateMatchFiltersDOM({ refreshList: true });
    return;
  }
  if (e.target.matches('[data-action="toggle-notif-pref"]')) {
    const key = e.target.dataset.prefKey;
    if (!key || !NOTIFICATION_PREF_GROUPS.some(g => g.key === key)) return;
    userSession.notificationPrefs = normalizeNotificationPrefs(userSession.notificationPrefs);
    userSession.notificationPrefs[key] = e.target.checked;
    syncNotificationPrefsToPlayer();
    saveState({ immediatePush: true });
    updateHeaderNotifBtn();
    return;
  }
  if (e.target.matches('[data-action="entity-history-filter-draws"]')) {
    const historyKey = e.target.dataset.historyKey;
    if (!historyKey) return;
    const state = getEntityHistoryState(historyKey);
    state.filters.drawsOnly = e.target.checked;
    if (state.filters.drawsOnly) {
      state.filters.winnerIds = [];
    }
    updateEntityHistoryDOM(historyKey);
    return;
  }
});

document.addEventListener('scroll', handleTimelineTipScroll, { capture: true, passive: true });
window.addEventListener('scroll', syncH2HStickyBar, { passive: true });
window.addEventListener('resize', handleTimelineTipScroll, { passive: true });

content?.addEventListener('mouseover', e => {
  const seg = e.target.closest('[data-action="timeline-seg-info"]');
  if (!seg || !isTimelineHoverMode()) return;
  if (seg.contains(e.relatedTarget)) return;
  showTimelineSegmentTip(seg);
});

content?.addEventListener('mouseout', e => {
  const seg = e.target.closest('[data-action="timeline-seg-info"]');
  if (!seg || !isTimelineHoverMode() || timelineTipPinned) return;
  if (seg.contains(e.relatedTarget)) return;
  hideTimelineSegmentTip();
});

if (!content) {
  console.error('Badminton App: brak elementu #content');
}

content?.addEventListener('click', async e => {
  if (e.target.closest('[data-action="open-live-match"]')) {
    e.preventDefault();
    e.stopPropagation();
    const id = parseInt(e.target.closest('[data-action="open-live-match"]').dataset.matchId, 10);
    if (!isNaN(id)) {
      currentTab = 'matches';
      document.querySelectorAll('.bottom-nav__item').forEach(b => {
        b.classList.toggle('bottom-nav__item--active', b.dataset.tab === 'matches');
      });
      openMatch(id);
    }
    return;
  }

  if (e.target.closest('[data-action="spectator-back-to-match"]')) {
    returnSpectatorToWatchMatch();
    return;
  }

  if (e.target.closest('[data-action="choose-role-spectator"]')) {
    rolePickerOpen = false;
    setSessionRole('spectator');
    currentTab = 'matches';
    statsSubView = null;
    profileOpen = false;
    openPlayerId = null;
    openTeamId = null;
    const watchId = getWatchSession()?.matchId;
    if (watchId) {
      openMatch(watchId);
    } else {
      openMatchId = null;
      resetTabToDefault('matches');
      render();
    }
    return;
  }

  if (e.target.closest('[data-action="choose-role-player"]')) {
    rolePickerOpen = false;
    setSessionRole('player');
    profileOpen = false;
    profileAuthError = '';
    profileAuthNotice = '';
    if (getPendingGuestClaim()) profileAuthMode = 'register';
    else if (getPendingJoinInvite()?.token || getPendingPlanInvite()?.token) profileAuthMode = 'register';
    else profileAuthMode = 'login';
    render();
    return;
  }

  if (e.target.closest('[data-action="share-watch-invite"]')) {
    const m = matches.find(x => x.id === openMatchId);
    if (!m || !isMatchActive(m) || isMatchEditMode(m)) return;
    shareWatchInvite(m);
    return;
  }

  if (e.target.closest('[data-action="share-referee-invite"]')) {
    const m = matches.find(x => x.id === openMatchId);
    if (!m || !canEditMatch(m) || !isMatchActive(m) || isMatchEditMode(m) || hasActiveReferee(m)) return;
    shareRefereeInvite(m);
    return;
  }

  if (e.target.closest('[data-action="revoke-referee"]')) {
    const m = openMatchId ? matches.find(x => x.id === openMatchId) : null;
    if (m) {
      showAppConfirm({ title: 'Usunąć sędziego?', message: `${getRefereeDisplayName(m) || 'Sędzia'} przestanie sędziować ten mecz. Wynik zostaje, ale punkty tego seta nie wejdą do statystyk punkt po punkcie.`, confirmLabel: 'Usuń', danger: true })
        .then(ok => { if (ok) revokeRefereeRole(matches.find(x => x.id === m.id)); });
    }
    return;
  }

  if (e.target.closest('[data-action="request-referee"]')) {
    const m = matches.find(x => x.id === openMatchId);
    if (!m) return;
    requestRefereeRole(m);
    return;
  }

  if (e.target.closest('[data-action="cancel-referee-request"]')) {
    cancelRefereeRequest(matches.find(x => x.id === openMatchId));
    return;
  }

  if (e.target.closest('[data-action="resign-referee"]')) {
    const m = openMatchId ? matches.find(x => x.id === openMatchId) : null;
    if (m) {
      showAppConfirm({ title: 'Zrezygnować z sędziowania?', message: 'Wynik zostaje taki, jak teraz. Punkty tego seta nie wejdą do statystyk punkt po punkcie.', confirmLabel: 'Zrezygnuj', danger: true })
        .then(ok => { if (ok) void resignRefereeRole(matches.find(x => x.id === m.id)); });
    }
    return;
  }

  if (e.target.closest('[data-action="spectator-player-back"]')) {
    openPlayerId = null;
    render();
    return;
  }

  if (e.target.closest('[data-action="open-match-player"]')) {
    if (!isSpectatorReadOnly()) return;
    const id = parseInt(e.target.closest('[data-action="open-match-player"]').dataset.playerId, 10);
    if (!isNaN(id)) {
      spectatorReturnMatchId = openMatchId;
      openPlayerId = id;
      render();
    }
    return;
  }

  if (e.target.closest('[data-action="back-to-welcome"]')) {
    rolePickerOpen = false;
    if (isMatchSpectatorMode() || getWatchSession()) {
      returnSpectatorToWatchMatch();
      return;
    }
    clearSessionRole();
    profileOpen = false;
    profileAuthError = '';
    profileAuthNotice = '';
    render();
    return;
  }

  if (e.target.closest('[data-action="open-player"]')) {
    const id = parseInt(e.target.closest('[data-action="open-player"]').dataset.playerId, 10);
    if (!isNaN(id)) {
      openPlayerId = id;
      if (!e.target.closest('.team-detail__roster')) openTeamId = null;
      addGuestOpen = false;
      inviteShareOpen = false;
      render();
    }
    return;
  }

  if (e.target.closest('[data-action="open-team"]')) {
    const id = parseInt(e.target.closest('[data-action="open-team"]').dataset.teamId, 10);
    if (!isNaN(id)) {
      openTeamId = id;
      openPlayerId = null;
      playersRosterTab = 'teams';
      addGuestOpen = false;
      inviteShareOpen = false;
      render();
    }
    return;
  }

  if (e.target.closest('[data-action="roster-tab"]')) {
    const tab = e.target.closest('[data-action="roster-tab"]').dataset.rosterTab;
    if (tab === 'players' || tab === 'teams') {
      if (tab === playersRosterTab) return;
      playersRosterTab = tab;
      openPlayerId = null;
      openTeamId = null;
      addGuestOpen = false;
      playersFabMenuOpen = false;
      newTeamOpen = false;
      newTeamDraft = null;
      render();
    }
    return;
  }

  if (e.target.closest('[data-action="matches-roster-tab"]')) {
    const tab = e.target.closest('[data-action="matches-roster-tab"]').dataset.rosterTab;
    if (tab !== 'matches' && tab !== 'planning') return;
    if (tab === matchesRosterTab) return;
    matchesRosterTab = tab;
    exitMatchListSelectMode();
    exitPlanListSelectMode();
    ctxTarget = null;
    matchFiltersOpen = false;
    clearMatchFormOverlays();
    openPlannedSessionId = null;
    planAssignPicker = null;
    render();
    return;
  }

  if (e.target.closest('[data-action="plan-open-maps"]')) {
    e.stopPropagation();
    const placeId = e.target.closest('[data-action="plan-open-maps"]').dataset.placeId;
    if (placeId) void openPlanVenueMaps(placeId);
    return;
  }

  if (e.target.closest('[data-action="match-open-plan-maps"]')) {
    const placeId = e.target.closest('[data-action="match-open-plan-maps"]').dataset.placeId;
    if (placeId) void openPlanVenueMaps(placeId);
    return;
  }

  if (e.target.closest('[data-action="ctx-plan-edit"]')) {
    const id = parseInt(e.target.closest('[data-action="ctx-plan-edit"]').dataset.sessionId, 10);
    const session = getPlannedSession(id);
    if (!session || !canManagePlannedSession(session)) return;
    ctxTarget = null;
    openPlannedSessionId = id;
    planEditOpen = true;
    planEditDraft = plannedSessionEditDefault(session);
    render();
    return;
  }

  if (e.target.closest('[data-action="ctx-plan-archive"]')) {
    const id = parseInt(e.target.closest('[data-action="ctx-plan-archive"]').dataset.sessionId, 10);
    const session = findPlannedSessionRaw(id);
    if (!session || !canManagePlannedSession(session)) return;
    ctxTarget = null;
    if (archivePlannedSession(session)) {
      openPlannedSessionId = null;
      showToast('Przeniesiono do archiwum', 'success');
      render();
    }
    return;
  }

  if (e.target.closest('[data-action="ctx-plan-delete"]')) {
    const id = parseInt(e.target.closest('[data-action="ctx-plan-delete"]').dataset.sessionId, 10);
    const session = findPlannedSessionRaw(id);
    if (!session) return;
    ctxTarget = null;
    promptDeletePlannedSession(session);
    return;
  }

  if (e.target.closest('[data-action="plan-archive-session"]')) {
    const id = parseInt(e.target.closest('[data-action="plan-archive-session"]').dataset.sessionId, 10);
    const session = findPlannedSessionRaw(id);
    if (!session || !canManagePlannedSession(session)) return;
    if (archivePlannedSession(session)) {
      openPlannedSessionId = null;
      showToast('Przeniesiono do archiwum', 'success');
      render();
    }
    return;
  }

  if (e.target.closest('[data-action="plan-delete-session"]')) {
    const id = parseInt(e.target.closest('[data-action="plan-delete-session"]').dataset.sessionId, 10);
    const session = findPlannedSessionRaw(id);
    if (!session) return;
    promptDeletePlannedSession(session);
    return;
  }

  if (e.target.closest('[data-action="open-planned-session"]')) {
    if (e.target.closest('.ctx-actions')) return;
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    const id = parseInt(e.target.closest('[data-action="open-planned-session"]').dataset.sessionId, 10);
    if (planListSelectMode) {
      const session = findPlannedSessionRaw(id);
      if (session && canManagePlannedSession(session)) {
        togglePlanListSelection(id);
        render();
      }
      return;
    }
    if (!isNaN(id) && getPlannedSession(id)) {
      openPlannedSessionId = id;
      planAssignPicker = null;
      render();
    }
    return;
  }

  if (e.target.closest('[data-action="plan-back"]')) {
    openPlannedSessionId = null;
    planEditOpen = false;
    planEditDraft = null;
    closePlanOverlays();
    render();
    return;
  }

  if (e.target.closest('[data-action="close-new-planned"]')) {
    newPlannedOpen = false;
    newPlannedDraft = null;
    render();
    return;
  }

  if (e.target.closest('[data-action="create-planned-session"]')) {
    createPlannedSessionFromDraft();
    return;
  }

  if (e.target.closest('[data-action="set-plan-format"]')) {
    if (!newPlannedDraft) newPlannedDraft = newPlannedSessionDefault();
    syncNewPlannedDraftFromDom();
    newPlannedDraft.format = e.target.closest('[data-action="set-plan-format"]').dataset.format === 'doubles' ? 'doubles' : 'singles';
    updateNewPlannedFormatDOM();
    return;
  }

  if (e.target.closest('[data-action="set-plan-edit-format"]')) {
    if (!planEditDraft) return;
    syncPlanEditDraftFromDom();
    planEditDraft.format = e.target.closest('[data-action="set-plan-edit-format"]').dataset.format === 'doubles' ? 'doubles' : 'singles';
    updatePlanEditFormatDOM();
    return;
  }

  if (e.target.closest('[data-action="open-plan-edit"]')) {
    const id = parseInt(e.target.closest('[data-action="open-plan-edit"]').dataset.sessionId, 10);
    const session = getPlannedSession(id);
    if (!session || !canManagePlannedSession(session)) return;
    planEditDraft = plannedSessionEditDefault(session);
    planEditOpen = true;
    planAssignPicker = null;
    render();
    return;
  }

  if (e.target.closest('[data-action="close-plan-edit"]')) {
    planEditOpen = false;
    planEditDraft = null;
    render();
    return;
  }

  if (e.target.closest('[data-action="save-plan-edit"]')) {
    const id = parseInt(e.target.closest('[data-action="save-plan-edit"]').dataset.sessionId, 10);
    if (!isNaN(id)) savePlannedSessionEdit(id);
    return;
  }

  if (e.target.closest('[data-action="toggle-plan-invite-menu"]')) {
    const id = parseInt(e.target.closest('[data-action="toggle-plan-invite-menu"]').dataset.sessionId, 10);
    planInviteMenuSessionId = Number(planInviteMenuSessionId) === id ? null : id;
    render();
    return;
  }

  if (e.target.closest('[data-action="open-plan-inapp-invite"]')) {
    const id = parseInt(e.target.closest('[data-action="open-plan-inapp-invite"]').dataset.sessionId, 10);
    const session = getPlannedSession(id);
    if (!session || !canManagePlannedSession(session)) return;
    planInviteMenuSessionId = null;
    planInAppInviteSessionId = id;
    planInAppInviteSelected = [];
    render();
    return;
  }

  if (e.target.closest('[data-action="share-plan-invite-link"]')) {
    const id = parseInt(e.target.closest('[data-action="share-plan-invite-link"]').dataset.sessionId, 10);
    const session = getPlannedSession(id);
    planInviteMenuSessionId = null;
    if (session) void shareTextInvite(buildPlanInvitePayload(session), { copiedToast: 'Skopiowano link do planowania' });
    return;
  }

  if (e.target.closest('[data-action="open-plan-notification"]')) {
    const id = parseInt(e.target.closest('[data-action="open-plan-notification"]').dataset.notifId, 10);
    if (!isNaN(id) && !e.target.closest('#notif-center-root')) openPlanNotification(id);
    return;
  }

  if (e.target.closest('[data-action="share-plan-invite"]')) {
    const id = parseInt(e.target.closest('[data-action="share-plan-invite"]').dataset.sessionId, 10);
    const session = getPlannedSession(id);
    if (session) void shareTextInvite(buildPlanInvitePayload(session), { copiedToast: 'Skopiowano link do planowania' });
    return;
  }

  if (e.target.closest('[data-action="plan-join"]')) {
    const session = getPlannedSession(parseInt(e.target.closest('[data-action="plan-join"]').dataset.sessionId, 10));
    if (!session || !hasAuthAccount()) return;
    if (tryJoinPlannedSession(session, userSession.playerId)) {
      saveState({ immediatePush: true });
      showToast(session.pool.length > planNeededCount(session) ? 'Jesteś na liście rezerwowej' : 'Dołączono do gry', 'success');
    } else {
      showToast('Nie udało się dołączyć', 'warn');
    }
    render();
    return;
  }

  if (e.target.closest('[data-action="plan-decline"]')) {
    const session = getPlannedSession(parseInt(e.target.closest('[data-action="plan-decline"]').dataset.sessionId, 10));
    if (!session || !hasAuthAccount() || !isPlanOpen(session)) return;
    setPlanRoster(session, userSession.playerId, 'no');
    saveState({ immediatePush: true });
    notifyPlanDeclined(session, userSession.playerId);
    showToast('Organizator wie, że nie możesz', 'info');
    render();
    return;
  }

  if (e.target.closest('[data-action="plan-edit-players"]')) {
    const session = getPlannedSession(parseInt(e.target.closest('[data-action="plan-edit-players"]').dataset.sessionId, 10));
    if (!session || !canManagePlannedSession(session)) return;
    planAssignPicker = { sessionId: session.id, selected: [...session.pool], initial: [...session.pool] };
    mountPlanOverlays();
    return;
  }

  if (e.target.closest('[data-action="plan-start-match"]')) {
    void startMatchFromPlan(getPlannedSession(parseInt(e.target.closest('[data-action="plan-start-match"]').dataset.sessionId, 10)));
    return;
  }

  if (e.target.closest('[data-action="plan-leave"]')) {
    const id = parseInt(e.target.closest('[data-action="plan-leave"]').dataset.sessionId, 10);
    const session = getPlannedSession(id);
    if (!session) return;
    notifyPlanPlayerLeft(session, userSession.playerId);
    setPlanRoster(session, userSession.playerId, 'no');
    saveState();
    showToast('Wypisano z gry', 'info');
    render();
    return;
  }

  if (e.target.closest('[data-action="open-match-from-plan"]')) {
    const matchId = parseInt(e.target.closest('[data-action="open-match-from-plan"]').dataset.matchId, 10);
    if (!isNaN(matchId)) {
      openPlannedSessionId = null;
      openMatch(matchId);
    }
    return;
  }

  if (e.target.closest('[data-action="player-back"]')) {
    openPlayerId = null;
    inviteShareOpen = false;
    deletePlayerOpen = false;
    deletePlayerId = null;
    deletePlayerError = '';
    render();
    return;
  }

  if (e.target.closest('[data-action="team-back"]')) {
    openTeamId = null;
    openPlayerId = null;
    playersRosterTab = 'teams';
    render();
    return;
  }

  if (e.target.closest('[data-action="save-team-profile"]')) {
    const id = parseInt(e.target.closest('[data-action="save-team-profile"]').dataset.teamId, 10);
    if (!isNaN(id)) saveTeamProfile(id);
    return;
  }

  if (e.target.closest('[data-action="change-team-avatar"]')) {
    const id = parseInt(e.target.closest('[data-action="change-team-avatar"]').dataset.teamId, 10);
    if (!isNaN(id) && canEditTeam(getTeam(id))) {
      teamAvatarEditId = id;
      teamAvatarInput?.click();
    }
    return;
  }

  if (e.target.closest('[data-action="remove-team-avatar"]')) {
    const id = parseInt(e.target.closest('[data-action="remove-team-avatar"]').dataset.teamId, 10);
    const team = getTeam(id);
    if (!team || !canEditTeam(team)) return;
    team.avatarUrl = null;
    touchTeamUpdated(team);
    matches.forEach(m => {
      if (m.teamMeta?.A?.teamId === id) m.teamMeta.A.avatarUrl = null;
      if (m.teamMeta?.B?.teamId === id) m.teamMeta.B.avatarUrl = null;
    });
    saveState();
    render();
    return;
  }

  if (e.target.closest('[data-action="random-team-detail-name"]')) {
    const input = document.getElementById('team-detail-name');
    if (input) {
      input.value = pickRandomTeamName();
      updateTeamNameFieldChrome(input);
      updateTeamSaveButton();
    }
    return;
  }

  if (e.target.closest('[data-action="clear-team-detail-name"]')) {
    const input = document.getElementById('team-detail-name');
    if (input) {
      input.value = '';
      updateTeamNameFieldChrome(input);
      updateTeamSaveButton();
    }
    return;
  }

  if (e.target.closest('[data-action="clear-new-team-name"]')) {
    if (!newTeamDraft) return;
    newTeamDraft.name = '';
    const input = document.getElementById('new-team-name');
    if (input) {
      input.value = '';
      updateTeamNameFieldChrome(input);
    } else {
      updateNewTeamFormDOM();
    }
    return;
  }

  if (e.target.closest('[data-action="clear-new-match-team-name"]')) {
    const draft = getDoublesMatchDraft();
    if (!draft) return;
    syncActiveMatchDraftFromDom();
    const side = e.target.closest('[data-action="clear-new-match-team-name"]').dataset.side;
    const nameField = side === 'A' ? 'team-a-name' : 'team-b-name';
    if (side === 'A') draft.teamMetaA.name = '';
    else draft.teamMetaB.name = '';
    const input = document.querySelector(`[data-new-match-field="${nameField}"]`);
    if (input) {
      input.value = '';
      updateTeamNameFieldChrome(input);
    } else {
      refreshMatchFormPlayersDOM();
    }
    return;
  }

  if (e.target.closest('[data-action="clear-match-team-name"]')) {
    const input = document.getElementById('match-team-name');
    if (input) {
      input.value = '';
      updateTeamNameFieldChrome(input);
    }
    return;
  }

  if (e.target.closest('[data-action="open-delete-team"]')) {
    const id = parseInt(e.target.closest('[data-action="open-delete-team"]').dataset.teamId, 10);
    if (!isNaN(id) && canDeleteTeam(getTeam(id))) {
      deleteTeamId = id;
      deleteTeamOpen = true;
      deleteTeamError = '';
      render();
    }
    return;
  }

  if (e.target.closest('[data-action="close-delete-team"]')) {
    deleteTeamOpen = false;
    deleteTeamId = null;
    deleteTeamError = '';
    render();
    return;
  }

  if (e.target.closest('[data-action="confirm-delete-team"]')) {
    executeDeleteTeam({ useBiometric: false });
    return;
  }

  if (e.target.closest('[data-action="delete-team-biometric"]')) {
    executeDeleteTeam({ useBiometric: true });
    return;
  }

  const pinFlowBtn = e.target.closest('[data-action="security-pin-change"], [data-action="security-pin-forgot"], [data-action="security-pin-cancel"]');
  if (pinFlowBtn) {
    const a = pinFlowBtn.dataset.action;
    securityPinFlow = a === 'security-pin-change' ? 'change-current' : a === 'security-pin-forgot' ? 'forgot' : null;
    pinChangeVerified = false;
    loginSettingsError = '';
    render();
    if (securityPinFlow) {
      requestAnimationFrame(() => focusSheetField(document.querySelector('[data-confirm="pin-change"] input')));
    }
    return;
  }

  if (e.target.closest('[data-action="pin-change-next"]')) {
    confirmPinChangeCurrent();
    return;
  }

  if (e.target.closest('[data-action="open-change-google"]')) {
    changeGoogleOpen = true;
    changeGoogleError = '';
    render();
    requestAnimationFrame(() => focusSheetField(document.getElementById('google-confirm-pin')));
    return;
  }

  if (e.target.closest('[data-action="confirm-pin-setup"]')) {
    confirmPinSetup();
    return;
  }

  if (e.target.closest('[data-action="confirm-change-pin"]')) {
    confirmChangePin();
    return;
  }

  if (e.target.closest('[data-action="confirm-remove-pin"]')) {
    confirmRemovePin();
    return;
  }

  if (e.target.closest('[data-action="open-delete-player"]')) {
    const btn = e.target.closest('[data-action="open-delete-player"]');
    if (btn.disabled) return;
    const id = parseInt(btn.dataset.playerId, 10);
    if (!isNaN(id) && canDeletePlayer(getPlayer(id)) && !getPlayerLiveMatch(id)) {
      deletePlayerId = id;
      deletePlayerOpen = true;
      deletePlayerError = '';
      render();
    }
    return;
  }

  if (e.target.closest('[data-action="close-delete-player"]')) {
    deletePlayerOpen = false;
    deletePlayerId = null;
    deletePlayerError = '';
    render();
    return;
  }

  if (e.target.closest('[data-action="confirm-delete-player"]')) {
    executeDeletePlayer({ useBiometric: false });
    return;
  }

  if (e.target.closest('[data-action="delete-player-biometric"]')) {
    executeDeletePlayer({ useBiometric: true });
    return;
  }

  if (e.target.closest('[data-action="open-add-guest"]')) {
    if (rejectSpectatorRosterEdit()) return;
    addGuestOpen = true;
    render();
    return;
  }

  if (e.target.closest('[data-action="ctx-edit"]')) {
    const btn = e.target.closest('[data-action="ctx-edit"]');
    const matchId = parseInt(btn.dataset.matchId, 10);
    const m = matches.find(x => x.id === matchId);
    if (!requireMatchEdit(m)) return;
    ctxTarget = null;
    if (btn.dataset.ctxType === 'match' && m) {
      enterMatchEditMode(m);
    } else if (btn.dataset.ctxType === 'set') {
      if (!canEditSetScores(m)) return;
      const setN = parseInt(btn.dataset.setN, 10);
      const set = m?.sets?.find(s => s.n === setN);
      setDetailN = null;
      if (set?.status === 'live') {
        editSetN = null;
        setPlayOpen = true;
        beginLiveSet(m);
      } else {
        editSetN = setN;
        setPlayOpen = true;
      }
      render();
    }
    return;
  }

  if (e.target.closest('[data-action="ctx-delete"]')) {
    const btn = e.target.closest('[data-action="ctx-delete"]');
    const matchId = parseInt(btn.dataset.matchId, 10);
    const m = matches.find(x => x.id === matchId);
    if (btn.dataset.ctxType === 'match' ? !requireMatchDelete(m) : !requireMatchEdit(m)) return;
    ctxTarget = null;
    if (btn.dataset.ctxType === 'match') {
      deleteMatchById(matchId);
    } else if (m) {
      deleteSetFromMatch(m, parseInt(btn.dataset.setN, 10));
    }
    return;
  }

  if (e.target.closest('[data-action="ctx-delete-series"]')) {
    const btn = e.target.closest('[data-action="ctx-delete-series"]');
    const seriesId = parseInt(btn.dataset.seriesId, 10);
    ctxTarget = null;
    deleteMatchSeriesById(seriesId);
    return;
  }

  if (e.target.closest('[data-action="match-list-select-cancel"]')) {
    exitMatchListSelectMode();
    render();
    return;
  }

  if (e.target.closest('[data-action="match-list-select-delete"]')) {
    if (!canDeleteSelectedMatches()) return;
    deleteMatchesByIds([...matchListSelectedIds]);
    return;
  }

  if (e.target.closest('[data-action="match-list-select-link"]')) {
    linkSelectedMatchesIntoSeries();
    return;
  }

  if (e.target.closest('[data-action="plan-list-select-cancel"]')) {
    exitPlanListSelectMode();
    render();
    return;
  }

  if (e.target.closest('[data-action="plan-list-select-delete"]')) {
    if (!canDeleteSelectedPlans()) return;
    deletePlannedSessionsByIds([...planListSelectedIds]);
    return;
  }

  if (ctxTarget && !e.target.closest('.ctx-actions')) {
    ctxTarget = null;
    render();
    return;
  }

  if (e.target.closest('[data-action="toggle-match-day"]')) {
    const btn = e.target.closest('[data-action="toggle-match-day"]');
    const day = btn.dataset.day;
    const section = btn.closest('.match-day');
    const wasOpen = section?.classList.contains('match-day--open');
    matchDayOpenOverrides.set(day, !wasOpen);
    // v335: każde otwarcie dnia zaczyna od nowa — jedyna seria rozwinięta, kilka serii zwiniętych
    matches.forEach(m => {
      if (String(m.date || '').slice(0, 10) !== day || m.rotationSessionId == null) return;
      const sid = Number(m.rotationSessionId);
      matchSeriesExpanded.delete(sid);
      matchSeriesCollapsed.delete(sid);
    });
    softUpdateMatchList();
    return;
  }

  if (e.target.closest('[data-action="toggle-match-season"]')) {
    const btn = e.target.closest('[data-action="toggle-match-season"]');
    const year = Number(btn.dataset.season);
    if (matchSeasonExpanded.has(year)) matchSeasonExpanded.delete(year);
    else matchSeasonExpanded.add(year);
    softUpdateMatchList();
    return;
  }

  if (e.target.closest('[data-action="toggle-match-series"]')) {
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    const btn = e.target.closest('[data-action="toggle-match-series"]');
    const id = parseInt(btn.dataset.seriesId, 10);
    if (Number.isNaN(id)) return;
    const autoOpen = btn.dataset.autoOpen === '1';
    if (isMatchSeriesExpanded(id, autoOpen)) {
      matchSeriesExpanded.delete(id);
      matchSeriesCollapsed.add(id);
    } else {
      matchSeriesExpanded.add(id);
      matchSeriesCollapsed.delete(id);
    }
    softUpdateMatchList();
    return;
  }

  const matchBtn = e.target.closest('[data-match-id]');
  if (matchBtn && !matchBtn.closest('.ctx-actions') && !matchBtn.dataset.action) {
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    const id = parseInt(matchBtn.dataset.matchId, 10);
    if (matchListSelectMode) {
      const m = matches.find(x => x.id === id);
      if (m && canEditMatch(m)) {
        toggleMatchListSelection(id);
        render();
      }
      return;
    }
    openMatch(id);
    return;
  }

  if (e.target.closest('[data-action="set-stats-format"]')) {
    const btn = e.target.closest('[data-action="set-stats-format"]');
    statsFormatView = btn.dataset.statsFormat || 'combined';
    if (!refreshStatsFormatUi()) render();
    return;
  }

  if (e.target.closest('[data-action="set-stats-season"]')) {
    const btn = e.target.closest('[data-action="set-stats-season"]');
    const val = btn.dataset.season;
    statsSeason = val === 'all' ? 'all' : (Number(val) === currentSeasonYear() ? null : Number(val));
    // v330: daty w filtrach nie mogą wyjść poza nowy sezon
    filterCalendar = null;
    clampFiltersToSeason(matchFilters);
    Object.values(entityHistoryStore).forEach(st => clampFiltersToSeason(st.filters));
    applyStatsSeasonChange();
    return;
  }

  if (e.target.closest('[data-action="set-h2h-format"]')) {
    const btn = e.target.closest('[data-action="set-h2h-format"]');
    h2hFormatView = btn.dataset.statsFormat || 'combined';
    if (!refreshStatsFormatUi()) render();
    return;
  }

  const statsView = e.target.closest('[data-stats-view]');
  if (statsView) {
    if (statsSubView === 'h2h') resetH2HView();
    statsSubView = statsView.dataset.statsView;
    render();
    return;
  }

  if (e.target.closest('[data-action="stats-back"]')) {
    if (statsSubView === 'h2h') resetH2HView();
    statsSubView = null;
    h2hPickerOpen = null;
    render();
    return;
  }

  if (e.target.closest('[data-action="stats-open-player"]')) {
    const id = parseInt(e.target.closest('[data-action="stats-open-player"]').dataset.playerId, 10);
    if (!isNaN(id)) {
      if (statsSubView === 'h2h') resetH2HView();
      currentTab = 'players';
      openPlayerId = id;
      statsSubView = null;
      render();
    }
    return;
  }

  if (handleFilterCalendarClick(e.target)) return;

  if (e.target.closest('[data-action="toggle-match-filters"]')) {
    filterCalendar = null;
    matchFiltersOpen = !matchFiltersOpen;
    updateMatchFiltersDOM();
    return;
  }

  if (e.target.closest('[data-action="match-filter-format"]')) {
    const btn = e.target.closest('[data-action="match-filter-format"]');
    matchFilters.format = btn.dataset.value || 'all';
    updateMatchFiltersDOM({ refreshList: true });
    return;
  }

  if (e.target.closest('[data-action="entity-history-filter-seg"]')) {
    const btn = e.target.closest('[data-action="entity-history-filter-seg"]');
    const historyKey = btn.dataset.historyKey;
    const field = btn.dataset.field;
    if (!historyKey || (field !== 'format' && field !== 'result')) return;
    getEntityHistoryState(historyKey).filters[field] = btn.dataset.value || 'all';
    updateEntityHistoryDOM(historyKey);
    return;
  }

  if (e.target.closest('[data-action="clear-match-filters"]')) {
    const btn = e.target.closest('[data-action="clear-match-filters"]');
    if (btn.disabled) return;
    resetMatchFilters();
    updateMatchFiltersDOM({ refreshList: true });
    return;
  }

  if (e.target.closest('[data-action="toggle-entity-history"]')) {
    const btn = e.target.closest('[data-action="toggle-entity-history"]');
    const historyKey = btn.dataset.historyKey;
    if (!historyKey) return;
    const state = getEntityHistoryState(historyKey);
    state.listOpen = !state.listOpen;
    updateEntityHistoryDOM(historyKey);
    return;
  }

  if (e.target.closest('[data-action="toggle-entity-history-filters"]')) {
    e.stopPropagation();
    const btn = e.target.closest('[data-action="toggle-entity-history-filters"]');
    const historyKey = btn.dataset.historyKey;
    if (!historyKey) return;
    const state = getEntityHistoryState(historyKey);
    state.filtersOpen = !state.filtersOpen;
    filterCalendar = null;
    updateEntityHistoryDOM(historyKey);
    return;
  }

  if (e.target.closest('[data-action="clear-entity-history-filters"]')) {
    const btn = e.target.closest('[data-action="clear-entity-history-filters"]');
    if (btn.disabled) return;
    const historyKey = btn.dataset.historyKey;
    if (!historyKey) return;
    const state = getEntityHistoryState(historyKey);
    state.filters = normalizeMatchFilters();
    updateEntityHistoryDOM(historyKey);
    return;
  }

  if (e.target.closest('[data-action="set-h2h-entity"]')) {
    const btn = e.target.closest('[data-action="set-h2h-entity"]');
    const next = btn.dataset.h2hEntity || 'players';
    if (next === h2hEntityView) return;
    h2hEntityView = next;
    clearH2HSelection();
    if (currentTab === 'stats' && statsSubView === 'h2h') {
      refreshH2HScreenDOM({ refreshComparison: true });
    } else render();
    return;
  }

  if (e.target.closest('[data-action="clear-h2h-selection"]')) {
    const btn = e.target.closest('[data-action="clear-h2h-selection"]');
    if (btn.disabled) return;
    clearH2HSelection();
    refreshH2HScreenDOM({ refreshComparison: true });
    return;
  }

  if (e.target.closest('[data-action="toggle-h2h-picker"]')) {
    const side = e.target.closest('[data-action="toggle-h2h-picker"]').dataset.h2hSide;
    h2hPickerOpen = h2hPickerOpen === side ? null : side;
    updateH2HPickersDOM();
    return;
  }

  if (e.target.closest('[data-action="open-roster-rotation"]')) {
    const id = parseInt(e.target.closest('[data-action="open-roster-rotation"]').dataset.matchId, 10);
    const m = matches.find(x => x.id === id);
    openRosterRotationForMatch(m);
    return;
  }

  if (e.target.closest('[data-action="close-roster-rotation"]')) {
    closeRosterRotationForm();
    return;
  }

  if (e.target.closest('[data-action="create-roster-rotation"]')) {
    createMatchFromRotationDraft();
    return;
  }

  if (e.target.closest('[data-action="edit-match-team"]')) {
    const m = matches.find(x => x.id === openMatchId);
    const side = e.target.closest('[data-action="edit-match-team"]').dataset.side;
    if (!m || !side || !requireMatchTeamEdit(m, side)) return;
    matchTeamSaveToRoster = false;
    matchTeamEditSide = side;
    render();
    return;
  }

  if (e.target.closest('[data-action="close-team-edit"]')) {
    matchTeamSaveToRoster = false;
    matchTeamEditSide = null;
    render();
    return;
  }

  if (e.target.closest('[data-action="toggle-save-match-team"]')) {
    const cb = e.target.closest('[data-action="toggle-save-match-team"]');
    if (!cb || cb.disabled) return;
    if (cb.checked) {
      matchTeamSaveToRoster = true;
      cb.disabled = true;
      cb.closest('.new-match__save-team')?.classList.add('new-match__save-team--locked');
    }
    return;
  }

  if (e.target.closest('[data-action="save-match-team"]')) {
    const side = e.target.closest('[data-action="save-match-team"]').dataset.side;
    const m = matches.find(x => x.id === openMatchId);
    if (!m || !side || !requireMatchTeamEdit(m, side)) return;
    saveMatchTeamEdit(m, side);
    return;
  }

  if (e.target.closest('[data-action="match-team-avatar"]')) {
    const m = matches.find(x => x.id === openMatchId);
    const side = e.target.closest('[data-action="match-team-avatar"]').dataset.side;
    if (!m || !side || !requireMatchTeamEdit(m, side)) return;
    matchTeamAvatarSide = side;
    teamAvatarInput.click();
    return;
  }

  if (e.target.closest('[data-action="remove-match-team-avatar"]')) {
    const m = matches.find(x => x.id === openMatchId);
    const side = e.target.closest('[data-action="remove-match-team-avatar"]').dataset.side;
    if (!m || !side || !requireMatchTeamEdit(m, side)) return;
    const meta = ensureMatchTeamMeta(m, side);
    meta.avatarUrl = null;
    if (meta.teamId) {
      const t = getTeam(meta.teamId);
      if (t) t.avatarUrl = null;
    }
    saveState();
    updateMatchTeamEditAvatarDOM(m, side);
    return;
  }

  if (e.target.closest('[data-action="save-name"]')) {
    const btn = e.target.closest('[data-action="save-name"]');
    if (btn?.disabled) return;
    const input = document.getElementById('display-name');
    const result = renamePlayer(userSession.playerId, input?.value || '');
    if (result.ok) {
      showToast('Zapisano imię', 'success');
      updateSaveNameButton();
    } else if (result.error) {
      showToast(result.error, 'error');
      updateSaveNameButton();
    }
    return;
  }

  if (e.target.closest('[data-action="sync-refresh"]')) {
    triggerManualSync().catch(() => {});
    return;
  }

  if (e.target.closest('[data-action="open-change-google"]')) {
    changeGoogleOpen = true;
    changeGoogleError = '';
    render();
    requestAnimationFrame(() => focusSheetField(document.getElementById('google-confirm-pin')));
    return;
  }

  if (e.target.closest('[data-action="close-change-google"]')) {
    changeGoogleOpen = false;
    changeGoogleError = '';
    render();
    return;
  }

  if (e.target.closest('[data-action="confirm-change-google"]')) {
    executeChangeGoogleAccount().catch(() => {});
    return;
  }

  if (e.target.closest('[data-action="change-google-biometric"]')) {
    executeChangeGoogleAccount({ useBiometric: true }).catch(() => {});
    return;
  }

  if (e.target.closest('[data-action="open-delete-account"]')) {
    deleteAccountOpen = true;
    deleteAccountError = '';
    render();
    return;
  }

  if (e.target.closest('[data-action="open-reset-stats"]')) {
    if (!isAppAdmin()) return;
    resetStatsOpen = true;
    resetStatsError = '';
    render();
    return;
  }

  if (e.target.closest('[data-action="close-reset-stats"]')) {
    resetStatsOpen = false;
    resetStatsError = '';
    render();
    return;
  }

  if (e.target.closest('[data-action="confirm-reset-stats"]')) {
    executeResetStats().catch(() => {});
    return;
  }

  if (e.target.closest('[data-action="reset-stats-biometric"]')) {
    executeResetStats({ useBiometric: true }).catch(() => {});
    return;
  }

  if (e.target.closest('[data-action="close-delete-account"]')) {
    deleteAccountOpen = false;
    deleteAccountError = '';
    render();
    return;
  }

  if (e.target.closest('[data-action="confirm-delete-account"]')) {
    executeDeleteAccount().catch(() => {});
    return;
  }

  if (e.target.closest('[data-action="delete-account-biometric"]')) {
    executeDeleteAccount({ useBiometric: true }).catch(() => {});
    return;
  }

  if (e.target.closest('[data-action="register-biometric"]')) {
    if (typeof BadmintonCloud === 'undefined') return;
    const user = BadmintonCloud.getUser();
    if (!user) return;
    registerDeviceBiometric(user)
      .then(() => {
        showToast('Biometria włączona', 'success');
        updateSecurityCardDOM();
      })
      .catch(err => showToast(err.message || 'Nie udało się włączyć biometrii', 'error'));
    return;
  }

  if (e.target.closest('[data-action="remove-biometric"]')) {
    const user = BadmintonCloud.getUser();
    if (user) {
      const store = getBiometricStore();
      delete store[user.id];
      localStorage.setItem(BIOMETRIC_STORE_KEY, JSON.stringify(store));
      showToast('Biometria wyłączona', 'info');
      updateSecurityCardDOM();
    }
    return;
  }

  if (e.target.closest('[data-action="player-edit-profile"]')) {
    profileOpen = true;
    render();
    return;
  }

  if (e.target.closest('[data-action="close-add-guest"]')) {
    addGuestOpen = false;
    playersFabMenuOpen = false;
    render();
    return;
  }

  if (e.target.closest('[data-action="confirm-add-guest"]')) {
    if (rejectSpectatorRosterEdit()) return;
    const name = document.getElementById('add-guest-name')?.value || '';
    const result = createGuestPlayer(name);
    if (!result.ok) {
      showToast(result.error || 'Nie udało się dodać gościa', 'error');
      return;
    }
    addGuestOpen = false;
    playersFabMenuOpen = false;
    playersRosterTab = 'players';
    openPlayerId = null;
    openTeamId = null;
    showToast(`Dodano gościa: ${result.name}`, 'success');
    render();
    requestAnimationFrame(() => {
      document.getElementById('players-guest-section')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    return;
  }

  if (e.target.closest('[data-action="share-guest-invite"]')) {
    const id = parseInt(e.target.closest('[data-action="share-guest-invite"]').dataset.playerId, 10);
    const player = getPlayer(id);
    if (!canShareGuestInvite(player)) return;
    ensureGuestClaimToken(player);
    void shareGuestInvite(player);
    return;
  }

  if (e.target.closest('[data-action="copy-guest-claim-link"]')) {
    const id = parseInt(e.target.closest('[data-action="copy-guest-claim-link"]').dataset.playerId, 10);
    const player = getPlayer(id);
    if (!canShareGuestInvite(player)) return;
    ensureGuestClaimToken(player);
    const payload = buildGuestInvitePayload(player);
    void dispatchInviteShare('copy', payload).then(extras => {
      markInviteShared(payload, 'copy');
      showToast(shareInviteFeedback('copy', extras), 'success');
    }).catch(() => showToast('Nie udało się skopiować linku', 'warn'));
    return;
  }

  if (e.target.closest('[data-action="admin-merge-guest"]')) {
    const btn = e.target.closest('[data-action="admin-merge-guest"]');
    const guestId = parseInt(btn.dataset.playerId, 10);
    const sel = btn.closest('.player-detail__guest-actions')?.querySelector('[data-guest-merge-select]');
    const account = getPlayer(parseInt(sel?.value || '', 10));
    const guest = getPlayer(guestId);
    if (!account?.authUserId || !guest) {
      showToast('Wybierz zawodnika z kontem', 'warn');
      return;
    }
    void showAppConfirm({
      title: `Połączyć z „${account.displayName}”?`,
      message: `Konto „${account.displayName}” i gość „${guest.displayName}” staną się jednym zawodnikiem „${guest.displayName}” ze wszystkimi meczami obu. Tego nie da się cofnąć.`,
      confirmLabel: 'Połącz',
    }).then(ok => {
      if (!ok) return;
      const result = adminForceLinkGuestPlayer(guestId, account.authUserId, account.authEmail || null);
      if (!result.ok) {
        showToast(result.error || 'Nie udało się połączyć konta', 'warn');
        return;
      }
      showToast(`Połączono w jednego zawodnika „${result.player.displayName}”`, 'success');
      render();
    });
    return;
  }

  if (e.target.closest('[data-action="change-avatar"]')) {
    avatarInput.click();
    return;
  }

  if (e.target.closest('[data-action="remove-avatar"]')) {
    setUserAvatar(null);
    saveState();
    render();
    return;
  }

  if (e.target.closest('[data-action="toggle-notifications"]')) {
    if (userSession.notifications) {
      void disableAppNotifications().then(() => updateProfileNotificationsCardDOM());
    } else if (isPushDeliveryOn()) {
      void enableAppNotifications().then(ok => {
        if (!ok) enableInAppNotificationsOnly();
        updateProfileNotificationsCardDOM();
      });
    } else {
      enableInAppNotificationsOnly();
      updateProfileNotificationsCardDOM();
    }
    return;
  }

  if (e.target.closest('[data-action="toggle-notif-push"]')) {
    void setPushDelivery(!isPushDeliveryOn()).then(() => updateProfileNotificationsCardDOM());
    return;
  }

  const prefSwitch = e.target.closest('button[data-action="toggle-notif-pref"]');
  if (prefSwitch) {
    const key = prefSwitch.dataset.prefKey;
    if (key && NOTIFICATION_PREF_GROUPS.some(g => g.key === key)) {
      userSession.notificationPrefs = normalizeNotificationPrefs(userSession.notificationPrefs);
      userSession.notificationPrefs[key] = !userSession.notificationPrefs[key];
      syncNotificationPrefsToPlayer();
      saveState({ immediatePush: true });
      updateHeaderNotifBtn();
      updateProfileNotificationsCardDOM();
    }
    return;
  }

  if (e.target.closest('[data-action="open-notif-manage"]')) {
    notifManageOpen = !(notifManageOpen ?? isPushDeliveryOn());
    updateProfileNotificationsCardDOM();
    return;
  }

  if (e.target.closest('[data-action="logout"]')) {
    profileAuthError = '';
    profileAuthShowPassword = false;
    profileAuthMode = 'login';
    clearSessionRole();
    suppressAutoPlayerBootstrap = false;
    profileOpen = false;
    currentTab = 'matches';
    statsSubView = null;
    openPlayerId = null;
    openTeamId = null;
    if (typeof BadmintonCloud !== 'undefined' && BadmintonCloud.isConfigured()) {
      BadmintonCloud.signOut().catch(() => {});
    } else {
      userSession.loggedIn = false;
      userSession.playerId = null;
      userSession.authEmail = null;
      profileOpen = false;
      saveState();
      render();
    }
    return;
  }

  if (e.target.closest('[data-action="close-login-profile"]')) {
    profileOpen = false;
    profileAuthError = '';
    render();
    return;
  }

  if (e.target.closest('[data-action="bootstrap-player-after-wipe"]')) {
    suppressAutoPlayerBootstrap = false;
    const cloudUser = typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser() : null;
    if (cloudUser) {
      ensurePlayerForAuthUser(cloudUser);
    } else if (!getCurrentPlayer()) {
      const id = nextPlayerId();
      players.push({ id, displayName: 'Ja', isGuest: false });
      userSession.playerId = id;
    }
    saveState({ immediatePush: true });
    render();
    return;
  }

  if (e.target.closest('[data-action="login-local"]')) {
    setSessionRole('player');
    suppressAutoPlayerBootstrap = false;
    userSession.loggedIn = true;
    if (!getCurrentPlayer()) {
      const id = nextPlayerId();
      players.push({ id, displayName: 'Ja', isGuest: false });
      userSession.playerId = id;
    }
    profileOpen = true;
    saveState();
    render();
    return;
  }

  if (e.target.closest('[data-action="auth-mode"]')) {
    profileAuthMode = e.target.closest('[data-action="auth-mode"]').dataset.mode;
    profileAuthError = '';
    profileAuthNotice = '';
    closeForgotPasswordModal();
    render();
    return;
  }

  if (e.target.closest('[data-action="open-forgot-password"]')) {
    openForgotPasswordModal();
    return;
  }

  if (e.target.closest('[data-action="generate-auth-password"]')) {
    const input = document.getElementById('auth-password');
    if (input) {
      input.value = generateAuthPassword();
      profileAuthShowPassword = true;
      input.type = 'text';
      const btn = document.querySelector('[data-action="toggle-auth-password"]');
      if (btn) {
        btn.innerHTML = authPasswordToggleIcon();
        btn.setAttribute('aria-label', 'Ukryj hasło');
      }
    }
    return;
  }

  if (e.target.closest('[data-action="toggle-auth-password"]')) {
    profileAuthShowPassword = !profileAuthShowPassword;
    const btn = e.target.closest('[data-action="toggle-auth-password"]');
    document.querySelectorAll('#auth-password, #recovery-password, #recovery-password-confirm').forEach(input => {
      input.type = profileAuthShowPassword ? 'text' : 'password';
    });
    document.querySelectorAll('[data-action="toggle-auth-password"]').forEach(toggleBtn => {
      toggleBtn.innerHTML = authPasswordToggleIcon();
      toggleBtn.setAttribute('aria-label', profileAuthShowPassword ? 'Ukryj hasło' : 'Pokaż hasło');
    });
    return;
  }

  if (e.target.closest('[data-action="copy-app-link"]')) {
    const url = getAppShareUrl();
    navigator.clipboard.writeText(url).then(() => {
      const btn = e.target.closest('[data-action="copy-app-link"]');
      if (btn) {
        const label = btn.innerHTML;
        btn.textContent = 'Skopiowano!';
        setTimeout(() => { btn.innerHTML = label; }, 2000);
      }
    }).catch(() => appAlert(url, 'info', 'Skopiuj link'));
    return;
  }

  if (e.target.closest('[data-action="copy-invite-link"]')) {
    const url = buildPendingInviteUrl();
    const btn = e.target.closest('[data-action="copy-invite-link"]');
    navigator.clipboard.writeText(url).then(() => {
      const label = btn.querySelector('span');
      if (label) { label.textContent = 'Skopiowano!'; setTimeout(() => { label.textContent = 'Skopiuj link'; }, 2000); }
    }).catch(() => appAlert(url, 'info', 'Skopiuj link'));
    return;
  }

  if (e.target.closest('[data-action="onboard-install"]')) {
    if (!deferredInstallPrompt) { render(); return; }
    deferredInstallPrompt.prompt();
    deferredInstallPrompt.userChoice.then(({ outcome }) => {
      deferredInstallPrompt = null;
      if (outcome === 'accepted') inviteInstalledHere = true;
      render();
    }).catch(() => render());
    return;
  }

  if (e.target.closest('[data-action="onboard-skip-install"]')) {
    try { sessionStorage.setItem(INVITE_SKIP_INSTALL_KEY, '1'); } catch (_) {}
    render();
    return;
  }

  if (e.target.closest('[data-action="onboard-email"]')) {
    inviteEmailOpen = true;
    profileAuthError = '';
    if (!getPendingGuestClaim()) profileAuthMode = 'login';
    render();
    return;
  }

  if (e.target.closest('[data-action="invite-paste-open"]')) {
    invitePasteOpen = true;
    invitePasteError = '';
    render();
    requestAnimationFrame(() => document.getElementById('invite-paste-input')?.focus());
    return;
  }

  if (e.target.closest('[data-action="invite-paste-apply"]')) {
    const raw = document.getElementById('invite-paste-input')?.value || '';
    if (applyPastedInviteLink(raw)) {
      invitePasteOpen = false;
      invitePasteError = '';
    } else {
      invitePasteError = 'To nie wygląda na link zaproszenia.';
    }
    render();
    return;
  }

  if (e.target.closest('[data-action="auth-google"]')) {
    profileAuthError = '';
    try { sessionStorage.setItem(OPEN_PROFILE_AFTER_LOGIN_KEY, '1'); } catch (_) {}
    BadmintonCloud.signInWithGoogle().catch(err => {
      profileAuthError = formatAuthError(err);
      render();
    });
    return;
  }

  const seriesTile = e.target.closest('[data-action="open-series-match"]');
  if (seriesTile) {
    if (!isRefereeUiLocked()) {
      openMatch(parseInt(seriesTile.dataset.matchId, 10));
      window.scrollTo(0, 0);
    }
    return;
  }

  if (e.target.closest('[data-action="close-match"]')) {
    if (isRefereeUiLocked()) return;
    closeMatch();
    return;
  }

  if (e.target.closest('[data-action="match-back"]')) {
    setPlayOpen = false;
    editSetN = null;
    setDetailN = null;
    render();
    return;
  }

  if (e.target.closest('[data-action="cancel-match-edit"]')) {
    cancelMatchEdit();
    return;
  }

  if (e.target.closest('[data-action="play-set"]')) {
    const m = matches.find(x => x.id === openMatchId);
    if (!m || !requireLiveMatchControl(m)) return;
    if (m.liveSet || isServeDuelActive(m)) {
      appAlert('Najpierw zakończ trwający set', 'warn');
      return;
    }
    editSetN = null;
    setDetailN = null;
    if (isMatchArchive(m) || reopenMatchEdit) {
      setPlayOpen = true;
      render();
    } else if (needsServePicker(m)) {
      startServeDuel(m);
      if (openMatchId === m.id) {
        updateMatchDetailLiveBadge(m);
        updateMatchActionsFromModel(m);
      }
      render();
    } else {
      beginLiveSet(m);
      assignAlternatingFirstServer(m);
      setPlayOpen = true;
      render();
    }
    return;
  }

  if (e.target.closest('[data-action="resume-set-play"]')) {
    if (reopenMatchEdit) return;
    setPlayOpen = true;
    setDetailN = null;
    editSetN = null;
    const m = matches.find(x => x.id === openMatchId);
    if (m?.liveSet) {
      if (m.liveSet.status === 'idle') startSetTimer(m);
      else if (m.liveSet.status === 'running') ensureSetTimerRunning(m);
      ensureMatchClockRunning(m);
    }
    render();
    return;
  }

  if (e.target.closest('[data-action="close-set-play"]')) {
    setPlayOpen = false;
    editSetN = null;
    setDetailN = null;
    render();
    return;
  }

  if (e.target.closest('[data-action="close-set-edit"]')) {
    editSetN = null;
    setPlayOpen = true;
    render();
    return;
  }

  if (e.target.closest('[data-action="pause-set-timer"]')) {
    const m = matches.find(x => x.id === openMatchId);
    if (!m || !requireLiveMatchControl(m)) return;
    pauseLiveSet(m);
    updateSetPlayDOM(m);
    updateMatchDetailLiveBadge(m);
    return;
  }

  if (e.target.closest('[data-action="resume-set-timer"]')) {
    const m = matches.find(x => x.id === openMatchId);
    if (!m || !requireLiveMatchControl(m)) return;
    resumeLiveSet(m);
    updateSetPlayDOM(m);
    updateMatchDetailLiveBadge(m);
    return;
  }

  if (e.target.closest('[data-action="score-a-plus"]')) {
    const m = matches.find(x => x.id === openMatchId);
    if (!m || !requireMatchScore(m)) return;
    adjustLiveScore(m, 'A', 1);
    return;
  }
  if (e.target.closest('[data-action="score-b-plus"]')) {
    const m = matches.find(x => x.id === openMatchId);
    if (!m || !requireMatchScore(m)) return;
    adjustLiveScore(m, 'B', 1);
    return;
  }

  if (e.target.closest('[data-action="finish-live-set"]')) {
    const m = matches.find(x => x.id === openMatchId);
    if (!m || !requireMatchScore(m)) return;
    finishLiveSet(m);
    return;
  }

  if (e.target.closest('[data-action="save-archive-set"]')) {
    const btn = e.target.closest('[data-action="save-archive-set"]');
    if (btn.disabled) return;
    const m = matches.find(x => x.id === openMatchId);
    if (!m || !(canEditMatch(m) || canRefereeControlMatch(m))) return;
    saveArchiveSet(m);
    return;
  }

  if (e.target.closest('[data-action="delete-set"]')) {
    const m = matches.find(x => x.id === openMatchId);
    const btn = e.target.closest('[data-action="delete-set"]');
    const setN = parseInt(btn.dataset.setN, 10);
    const set = m?.sets?.find(s => s.n === setN);
    if (!m) return;
    const isLiveCancel = set?.status === 'live' || isSetLive(m, setN);
    if (isLiveCancel) {
      if (!requireMatchEdit(m)) return;
    } else if (!canEditSetScores(m)) {
      return;
    }
    deleteSetFromMatch(m, setN);
    return;
  }

  if (e.target.closest('[data-action="edit-set"]')) {
    const m = matches.find(x => x.id === openMatchId);
    if (!m || !canEditSetScores(m)) return;
    const btn = e.target.closest('[data-action="edit-set"]');
    editSetN = parseInt(btn.dataset.setN, 10);
    setDetailN = null;
    setPlayOpen = true;
    render();
    return;
  }

  if (e.target.closest('[data-action="open-set-edit"]')) {
    const m = matches.find(x => x.id === openMatchId);
    if (!m || !canEditSetScores(m)) return;
    const btn = e.target.closest('[data-action="open-set-edit"]');
    const setN = parseInt(btn.dataset.setN, 10);
    editSetN = setN;
    if (!setDetailN) setDetailN = setN;
    setPlayOpen = true;
    render();
    return;
  }

  if (e.target.closest('[data-action="open-set"]')) {
    if (ctxTarget) return;
    const row = e.target.closest('[data-set-n]');
    if (!row) return;
    const setN = parseInt(row.dataset.setN, 10);
    const m = matches.find(x => x.id === openMatchId);
    const set = m?.sets?.find(s => s.n === setN);
    if (set?.status === 'live' && m.liveSet) {
      setPlayOpen = true;
      setDetailN = null;
      editSetN = null;
      if (canEditMatch(m)) beginLiveSet(m);
      else if (m.liveSet.status === 'running') ensureSetTimerRunning(m);
      render();
    } else if (set && set.status !== 'live') {
      setDetailN = setN;
      editSetN = null;
      setPlayOpen = true;
      render();
    }
    return;
  }

  if (e.target.closest('[data-action="delete-match"]')) {
    if (openMatchId) {
      const m = matches.find(x => x.id === openMatchId);
      if (m && requireMatchDelete(m)) deleteMatchById(openMatchId);
    }
    return;
  }

  if (e.target.closest('[data-action="edit-match"]')) {
    const m = matches.find(x => x.id === openMatchId);
    if (m && requireMatchEdit(m)) enterMatchEditMode(m);
    return;
  }

  if (e.target.closest('[data-action="end-match"]')) {
    const matchId = openMatchId;
    if (matchId == null) return;
    const m = matches.find(x => x.id === matchId);
    if (!m || !requireLiveMatchControl(m) || !canEndMatch(m)) return;
    if (!prepareMatchEnd(m)) return;
    const afterPrep = matches.find(x => x.id === matchId);
    if (!afterPrep || !hasFinishedSets(afterPrep)) return;
    if (reopenMatchEdit) {
      const live = matches.find(x => x.id === matchId);
      if (live && finalizeMatch(live)) render();
      return;
    }
    const title = isMatchArchive(m) ? 'Zapisać mecz archiwalny?' : 'Zakończyć mecz?';
    showAppConfirm({
      title,
      message: isMatchArchive(m) ? 'Mecz zostanie zapisany w historii.' : '',
      confirmLabel: isMatchArchive(m) ? 'Zapisz' : 'Zakończ',
    }).then(ok => {
      if (!ok) return;
      const live = matches.find(x => x.id === matchId);
      if (live && finalizeMatch(live)) render();
    });
    return;
  }

  if (e.target.closest('[data-action="toggle-match-info"]')) {
    matchInfoOpen = true;
    const m = matches.find(x => x.id === openMatchId);
    if (isMatchLiveActive(m) && !reopenMatchEdit) ensureLiveMatchTickers();
    render();
    return;
  }

  if (e.target.closest('[data-action="toggle-stat-help"]')) {
    const btn = e.target.closest('[data-action="toggle-stat-help"]');
    hideTimelineSegmentTip();
    appAlert(btn.dataset.helpText || '', 'info', btn.dataset.helpTitle || 'Wyjaśnienie');
    return;
  }

  if (!e.target.closest('.stat-help')) {
    document.querySelectorAll('.stat-help__bubble').forEach(b => { b.hidden = true; });
  }

  if (e.target.closest('[data-action="timeline-seg-info"]')) {
    if (!isTimelineHoverMode()) {
      const btn = e.target.closest('[data-action="timeline-seg-info"]');
      const tip = document.getElementById('match-timeline-tip');
      const key = `${btn.dataset.timelineKind}|${btn.dataset.timelineSec}|${btn.dataset.timelineLabel}`;
      document.querySelectorAll('.stat-help__bubble').forEach(b => { b.hidden = true; });
      if (tip && !tip.hidden && tip.dataset.activeKey === key) {
        hideTimelineSegmentTip();
      } else {
        timelineTipPinned = true;
        if (tip) tip.dataset.activeKey = key;
        showTimelineSegmentTip(btn);
      }
    }
    return;
  }

  if (!e.target.closest('.match-timeline-wrap')) {
    hideTimelineSegmentTip();
  }

  if (e.target.closest('[data-action="toggle-timeline-legend"]')) {
    const leg = document.getElementById('match-timeline-legend');
    if (leg) leg.hidden = !leg.hidden;
    return;
  }

  if (e.target.closest('[data-action="close-match-info"]')) {
    matchInfoOpen = false;
    render();
    return;
  }

  if (e.target.closest('[data-action="close-new-match"]')) {
    const provisional = newMatchDraft?.provisionalGuestIds;
    if (newMatchDraft?.fromPlanId && getPlannedSession(newMatchDraft.fromPlanId)) {
      matchesRosterTab = 'planning';
      openPlannedSessionId = newMatchDraft.fromPlanId;
    }
    newMatchOpen = false;
    newMatchDraft = null;
    if (provisional?.length) {
      cleanupProvisionalGuests(provisional);
      saveState();
    }
    render();
    return;
  }

  if (e.target.closest('[data-action="close-new-team"]')) {
    const provisional = newTeamDraft?.provisionalGuestIds;
    newTeamOpen = false;
    newTeamDraft = null;
    if (provisional?.length) {
      cleanupProvisionalGuests(provisional);
      saveState();
    }
    render();
    return;
  }

  if (e.target.closest('[data-action="create-team"]')) {
    if (rejectSpectatorRosterEdit()) return;
    createTeamFromDraft();
    return;
  }

  if (e.target.closest('[data-action="random-new-team-name"]')) {
    if (!newTeamDraft) return;
    newTeamDraft.name = pickRandomTeamName();
    const input = document.getElementById('new-team-name');
    if (input) {
      input.value = newTeamDraft.name;
      updateTeamNameFieldChrome(input);
    } else {
      updateNewTeamFormDOM();
    }
    return;
  }

  if (e.target.closest('[data-action="new-team-avatar"]')) {
    teamAvatarSide = 'new-team';
    teamAvatarInput?.click();
    return;
  }

  if (e.target.closest('[data-action="new-team-remove-avatar"]')) {
    if (newTeamDraft) {
      newTeamDraft.avatarUrl = null;
      updateNewTeamFormDOM();
    }
    return;
  }

  if (e.target.closest('[data-action="create-match"]')) {
    createMatchFromDraft();
    return;
  }

  if (e.target.closest('[data-action="set-match-type"]')) {
    syncNewMatchDraftFromDom();
    const btn = e.target.closest('[data-action="set-match-type"]');
    if (newMatchDraft.type === btn.dataset.type) return;
    newMatchDraft.type = btn.dataset.type;
    newMatchDraft.slots = { a1: null, a2: null, b1: null, b2: null };
    newMatchDraft.pendingGuests = {};
    if (btn.dataset.type === 'doubles') {
      applyDoublesTeamDefaults(newMatchDraft);
    } else {
      newMatchDraft.teamModeA = 'create';
      newMatchDraft.teamModeB = 'create';
      newMatchDraft.teamIdA = null;
      newMatchDraft.teamIdB = null;
      newMatchDraft.teamMetaA = { name: '', avatarUrl: null };
      newMatchDraft.teamMetaB = { name: '', avatarUrl: null };
    }
    newMatchDraft.guestSlot = null;
    newMatchDraft.guestName = '';
    newMatchDraft.guestError = '';
    newMatchDraft.openTeamPickerSide = null;
    newMatchDraft.openPlayerPickerSlot = null;
    updateNewMatchTypeUI();
    return;
  }

  if (e.target.closest('[data-action="toggle-date-picker"]')) {
    if (!newMatchDraft) return;
    newMatchDraft.calendarOpen = !newMatchDraft.calendarOpen;
    if (newMatchDraft.calendarOpen) {
      newMatchDraft.calendarMonth = (newMatchDraft.date || todayIso()).slice(0, 7);
    }
    updateNewMatchDateUI();
    return;
  }

  if (e.target.closest('[data-action="reset-match-date"]')) {
    if (!newMatchDraft) return;
    setMatchDraftDate(newMatchDraft, todayIso());
    updateNewMatchDateUI();
    updateNewMatchPlayersDOM();
    return;
  }

  if (e.target.closest('[data-action="pick-calendar-day"]')) {
    const btn = e.target.closest('[data-action="pick-calendar-day"]');
    if (!newMatchDraft || btn.disabled) return;
    if (btn.dataset.date > todayIso()) {
      alertFutureDate();
      return;
    }
    setMatchDraftDate(newMatchDraft, btn.dataset.date);
    updateNewMatchDateUI();
    updateNewMatchPlayersDOM();
    return;
  }

  if (e.target.closest('[data-action="calendar-prev-month"]')) {
    if (!newMatchDraft) return;
    newMatchDraft.calendarMonth = shiftCalendarMonth(getCalendarMonth(newMatchDraft), -1);
    refreshCalendarDOM(newMatchDraft);
    return;
  }

  if (e.target.closest('[data-action="calendar-next-month"]')) {
    if (!newMatchDraft) return;
    if (!canGoCalendarNext(getCalendarMonth(newMatchDraft))) return;
    newMatchDraft.calendarMonth = shiftCalendarMonth(getCalendarMonth(newMatchDraft), 1);
    refreshCalendarDOM(newMatchDraft);
    return;
  }

  if (e.target.closest('[data-action="cancel-guest"]')) {
    const draft = getPlayerFormDraft();
    if (!draft) return;
    draft.guestSlot = null;
    draft.guestName = '';
    draft.guestError = '';
    if (newTeamOpen) updateNewTeamFormDOM();
    else refreshMatchFormPlayersDOM();
    return;
  }

  if (e.target.closest('[data-action="confirm-guest"]')) {
    const draft = getPlayerFormDraft();
    if (!draft) return;
    if (newTeamOpen) syncNewTeamDraftFromDom();
    else syncActiveMatchDraftFromDom();
    const slot = e.target.closest('[data-action="confirm-guest"]').dataset.guestSlot;
    confirmGuestFromSlot(draft, slot);
    const doublesDraft = getDoublesMatchDraft();
    if (doublesDraft && !newTeamOpen) {
      const side = draftSlotSide(slot);
      if (side) syncDraftSideTeam(doublesDraft, side);
    }
    if (newTeamOpen) updateNewTeamFormDOM();
    else refreshMatchFormPlayersDOM();
    return;
  }

  if (e.target.closest('[data-action="open-guest-slot"]')) {
    const draft = getPlayerFormDraft();
    if (!draft) return;
    const slot = e.target.closest('[data-action="open-guest-slot"]').dataset.slot;
    draft.guestSlot = slot;
    draft.guestName = '';
    draft.guestError = '';
    if (newTeamOpen) updateNewTeamFormDOM();
    else refreshMatchFormPlayersDOM();
    return;
  }

  if (e.target.closest('[data-action="pick-existing-team"]')) {
    const draft = getDoublesMatchDraft();
    if (!draft) return;
    const btn = e.target.closest('[data-action="pick-existing-team"]');
    const side = btn.dataset.side;
    const val = parseInt(btn.dataset.teamId, 10);
    const team = getTeam(val);
    const reason = team ? getTeamUnavailableReason(draft, team, side) : null;
    if (reason === 'busy') {
      const busyIds = getDraftBusyPlayerIds(draft);
      const busyPlayer = team.playerIds.find(id => busyIds.has(id));
      appAlert(`${getPlayerName(busyPlayer)} jest w grze — nie można wybrać drużyny „${team.name}”`, 'warn');
      return;
    }
    if (reason === 'conflict') {
      appAlert('Ta drużyna ma wspólnego zawodnika z drugą stroną — wybierz inną drużynę');
      return;
    }
    applyExistingTeamToDraft(draft, side, val);
    clearConflictingOtherTeam(draft, side);
    draft.openTeamPickerSide = null;
    draft.openPlayerPickerSlot = null;
    refreshMatchFormPlayersDOM();
    scrollFormToSlot(side === 'A' ? 'a1' : 'b1');
    return;
  }

  if (e.target.closest('[data-action="toggle-player-picker"]')) {
    const draft = getPlayerFormDraft();
    if (!draft) return;
    const slot = e.target.closest('[data-action="toggle-player-picker"]').dataset.slot;
    draft.openPlayerPickerSlot = draft.openPlayerPickerSlot === slot ? null : slot;
    const doublesDraft = getDoublesMatchDraft();
    if (doublesDraft) doublesDraft.openTeamPickerSide = null;
    if (newTeamOpen) updateNewTeamFormDOM();
    else refreshMatchFormPlayersDOM();
    if (draft.openPlayerPickerSlot) scrollFormToSlot(slot);
    return;
  }

  if (e.target.closest('[data-action="pick-player"]')) {
    const draft = getPlayerFormDraft();
    if (!draft) return;
    const btn = e.target.closest('[data-action="pick-player"]');
    const slot = btn.dataset.slot;
    const id = parseInt(btn.dataset.playerId, 10);
    draft.slots[slot] = id;
    if (draft.pendingGuests) delete draft.pendingGuests[slot];
    draft.guestSlot = null;
    draft.guestError = '';
    draft.openPlayerPickerSlot = null;
    const doublesDraft = getDoublesMatchDraft();
    if (doublesDraft && !newTeamOpen) {
      const side = draftSlotSide(slot);
      if (side) syncDraftSideTeam(doublesDraft, side);
    }
    if (newTeamOpen) updateNewTeamFormDOM();
    else refreshMatchFormPlayersDOM();
    if (doublesDraft?.type === 'doubles' && !newTeamOpen) scrollFormToSlot(slot);
    return;
  }

  if (e.target.closest('[data-action="pick-new-guest"]')) {
    const draft = getPlayerFormDraft();
    if (!draft) return;
    const slot = e.target.closest('[data-action="pick-new-guest"]').dataset.slot;
    draft.guestSlot = slot;
    draft.guestName = '';
    draft.guestError = '';
    draft.openPlayerPickerSlot = null;
    if (newTeamOpen) updateNewTeamFormDOM();
    else refreshMatchFormPlayersDOM();
    setTimeout(() => document.querySelector(`[data-new-match-guest-slot="${slot}"], [data-team-guest-slot="${slot}"]`)?.focus(), 0);
    return;
  }

  if (e.target.closest('[data-action="toggle-team-picker"]')) {
    const draft = getDoublesMatchDraft();
    if (!draft) return;
    const side = e.target.closest('[data-action="toggle-team-picker"]').dataset.side;
    draft.openTeamPickerSide = draft.openTeamPickerSide === side ? null : side;
    draft.openPlayerPickerSlot = null;
    refreshMatchFormPlayersDOM();
    return;
  }

  if (e.target.closest('[data-action="toggle-save-team"]')) {
    const draft = getDoublesMatchDraft();
    if (!draft) return;
    const side = e.target.closest('[data-action="toggle-save-team"]').dataset.side;
    const checked = e.target.checked;
    if (side === 'A') { draft.saveTeamA = checked; draft.saveTeamTouchedA = true; }
    else { draft.saveTeamB = checked; draft.saveTeamTouchedB = true; }
    return;
  }

  if (e.target.closest('[data-action="present-help"]')) {
    if (rosterRotationOpen) {
      appAlert(
        'Zaznaczone są osoby, które grają dziś w tej serii.\n\n'
        + 'Ktoś doszedł? Zaznacz go albo dodaj „+ Nowy gość”.\n'
        + 'Ktoś poszedł do domu? Odznacz go — nie będzie losowany, a jeśli był w składzie, jego miejsce zostanie puste.\n\n'
        + 'Losowanie: najpierw grają ci, którzy grali dziś najmniej; pary łączone tak, by nie powtarzać poprzednich.',
        'info',
        'Kto jest na hali?'
      );
      return;
    }
    appAlert(
      'Zaznacz osoby, które dziś grają — także te, które czekają na zmianę.\n\n'
      + 'Z tej listy losujesz składy i wybierasz zawodników przy każdej „Zmianie składów” w serii. Gdy ktoś wychodzi albo dochodzi, odznacz go lub zaznacz w oknie zmiany składów.\n\n'
      + 'Jak działa losowanie:\n'
      + '• grają ci, którzy dziś grali najmniej (czekający wchodzą pierwsi),\n'
      + '• pary łączone są tak, by grały ze sobą jak najrzadziej i nie powtarzały poprzedniego meczu,\n'
      + '• strony A/B są losowe.\n\n'
      + 'Wylosowany skład możesz zmienić ręcznie albo losować jeszcze raz.',
      'info',
      'Kto jest na hali?'
    );
    return;
  }

  if (e.target.closest('[data-action="pick-tab"], [data-action="pick-all-teams"]')) {
    const draft = getDoublesMatchDraft();
    if (!draft) return;
    syncActiveMatchDraftFromDom();
    const tab = e.target.closest('[data-action="pick-tab"]');
    if (tab) draft.pickTab = tab.dataset.tab;
    draft.pickAllTeams = !tab;
    refreshMatchFormPlayersDOM();
    return;
  }

  if (e.target.closest('[data-action="present-manual"]')) {
    const draft = getDoublesMatchDraft();
    if (!draft) return;
    syncActiveMatchDraftFromDom();
    draft.lineupOpen = true;
    const firstEmpty = ['a1', 'a2', 'b1', 'b2'].find(sl => !draft.slots[sl]);
    draft.openPlayerPickerSlot = firstEmpty || null;
    refreshMatchFormPlayersDOM();
    scrollFormToEl('.team-card');
    return;
  }

  if (e.target.closest('[data-action="present-add-guest"]')) {
    const draft = getDoublesMatchDraft();
    if (!draft) return;
    syncActiveMatchDraftFromDom();
    draft.presentGuestOpen = true;
    draft.presentGuestName = '';
    draft.presentGuestError = '';
    refreshMatchFormPlayersDOM();
    setTimeout(() => document.querySelector('[data-present-guest-input]')?.focus(), 0);
    return;
  }

  if (e.target.closest('[data-action="toggle-present-picker"]')) {
    syncActiveMatchDraftFromDom();
    const draft = getDoublesMatchDraft();
    if (!draft) return;
    draft.presentOpen = true;
    if (!draft.presentIds?.length) {
      const fromSlots = Object.values(draft.slots || {}).filter(id => id > 0);
      draft.presentIds = normalizePresentIds([...fromSlots, userSession.playerId].filter(Boolean));
    }
    refreshMatchFormPlayersDOM();
    scrollFormToEl('.present-picker');
    return;
  }

  if (e.target.closest('[data-action="toggle-present-player"]')) {
    syncActiveMatchDraftFromDom();
    const draft = getDoublesMatchDraft();
    if (!draft || draft.lineupDrawing) return;
    const id = Number(e.target.closest('[data-action="toggle-present-player"]').dataset.playerId);
    const cur = normalizePresentIds(draft.presentIds);
    const removing = cur.includes(id);
    draft.presentIds = removing ? cur.filter(x => x !== id) : [...cur, id];
    if (!removing && draft.leftSlots) {
      Object.keys(draft.leftSlots).forEach(sl => { if (Number(draft.leftSlots[sl]) === id) delete draft.leftSlots[sl]; });
    }
    if (removing) {
      // v341: kto wyszedł z hali, wypada też ze składu — miejsce zostaje puste
      const freed = Object.keys(draft.slots || {}).filter(sl => Number(draft.slots[sl]) === id);
      freed.forEach(sl => {
        draft.slots[sl] = null;
        draft.leftSlots = { ...(draft.leftSlots || {}), [sl]: id };
        const side = draftSlotSide(sl);
        if (side) syncDraftSideTeam(draft, side);
      });
      if (freed.length) showToast(`${getPlayerName(id)} wypada ze składu — wybierz kogoś na to miejsce`, 'warn');
      refreshMatchFormPlayersDOM();
      if (freed.length) scrollFormToSlot(freed[0]);
      return;
    }
    refreshMatchFormPlayersDOM();
    return;
  }

  if (e.target.closest('[data-action="draw-doubles-lineup"]')) {
    syncActiveMatchDraftFromDom();
    runDoublesLineupDraw();
    return;
  }

  if (e.target.closest('[data-action="set-team-mode"]')) {
    syncActiveMatchDraftFromDom();
    const draft = getDoublesMatchDraft();
    if (!draft) return;
    const btn = e.target.closest('[data-action="set-team-mode"]');
    const side = btn.dataset.side;
    const mode = btn.dataset.mode;
    if (mode === 'existing' && !canPickExistingTeam(draft, side)) return;
    if (side === 'A') {
      draft.teamModeA = mode;
      if (mode === 'create') {
        draft.teamIdA = null;
        draft.slots.a1 = null;
        draft.slots.a2 = null;
        draft.teamMetaA = { name: '', avatarUrl: null };
      }
    } else {
      draft.teamModeB = mode;
      if (mode === 'create') {
        draft.teamIdB = null;
        draft.slots.b1 = null;
        draft.slots.b2 = null;
        draft.teamMetaB = { name: '', avatarUrl: null };
      }
    }
    draft.openTeamPickerSide = null;
    draft.openPlayerPickerSlot = null;
    refreshMatchFormPlayersDOM();
    return;
  }

  if (e.target.closest('[data-action="team-avatar-a"]')) {
    teamAvatarSide = 'A';
    teamAvatarInput?.click();
    return;
  }

  if (e.target.closest('[data-action="team-avatar-b"]')) {
    teamAvatarSide = 'B';
    teamAvatarInput?.click();
    return;
  }

  if (e.target.closest('[data-action="random-team-name"]')) {
    const draft = getDoublesMatchDraft();
    if (!draft) return;
    syncActiveMatchDraftFromDom();
    const side = e.target.closest('[data-action="random-team-name"]').dataset.side;
    const excludeTeamId = side === 'A' ? draft.teamIdA : draft.teamIdB;
    const name = pickRandomTeamName(excludeTeamId);
    if (side === 'A') draft.teamMetaA.name = name;
    else draft.teamMetaB.name = name;
    refreshMatchFormPlayersDOM();
    return;
  }

  if (e.target.closest('[data-action="random-match-team-name"]')) {
    const input = document.getElementById('match-team-name');
    if (input) {
      input.value = pickRandomTeamName();
      updateTeamNameFieldChrome(input);
    }
    return;
  }
});

avatarInput?.addEventListener('change', async e => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  if (!file.type.startsWith('image/')) return;
  try {
    const url = await prepareAvatarFromFile(file);
    if (!url) return;
    setUserAvatar(url);
    saveState();
    render();
  } catch (_) {
    appAlert('Nie udało się dodać zdjęcia. Spróbuj innego pliku.');
  }
});

fab?.addEventListener('click', () => {
  if (currentTab === 'matches' && matchesRosterTab === 'planning') {
    if (!hasAuthAccount()) {
      showToast('Planowanie wymaga konta — zaloguj się', 'warn');
      return;
    }
    newPlannedDraft = newPlannedSessionDefault();
    newPlannedOpen = true;
    openPlannedSessionId = null;
    render();
  } else if (currentTab === 'matches') {
    if (!canCreateMatch()) {
      showToast('Nowy mecz może dodać tylko zalogowany zawodnik z kontem', 'warn');
      return;
    }
    newMatchDraft = newMatchDefault();
    newMatchOpen = true;
    render();
  } else if (currentTab === 'players' && playersRosterTab === 'players') {
    playersFabMenuOpen = !playersFabMenuOpen;
    openPlayerId = null;
    openTeamId = null;
    updateFabMenu();
    if (!playersFabMenuOpen) render();
  } else if (currentTab === 'players' && playersRosterTab === 'teams') {
    newTeamDraft = newTeamDefault();
    newTeamOpen = true;
    openPlayerId = null;
    openTeamId = null;
    render();
  }
});

document.getElementById('fab-anchor')?.addEventListener('click', e => {
  if (e.target.closest('[data-action="fab-invite-account"]')) {
    if (rejectSpectatorRosterEdit()) return;
    e.stopPropagation();
    playersFabMenuOpen = false;
    updateFabMenu();
    const token = createSignupInvite();
    void shareSignupInvite(token);
    return;
  }
  if (e.target.closest('[data-action="fab-add-guest"]')) {
    if (rejectSpectatorRosterEdit()) return;
    e.stopPropagation();
    playersFabMenuOpen = false;
    addGuestOpen = true;
    playersRosterTab = 'players';
    openPlayerId = null;
    openTeamId = null;
    updateFabMenu();
    render();
    requestAnimationFrame(() => document.getElementById('add-guest-name')?.focus());
  }
});

content?.addEventListener('change', e => {
  if (e.target.id === 'display-name') updateSaveNameButton();
  if (e.target.id === 'team-detail-name') updateTeamSaveButton();
  if (e.target.id === 'archive-score-a' || e.target.id === 'archive-score-b') updateArchiveSetSaveButton();
  if (e.target.id === 'delete-confirm-text') updateDeleteConfirmButton();
  if (e.target.id === 'delete-confirm-password') updateDeleteConfirmButton();
  if (e.target.id === 'delete-confirm-second') updateDeleteConfirmButton();
  if (e.target.id === 'reset-confirm-text') updateResetStatsConfirmButton();
  if (e.target.id === 'reset-confirm-password') updateResetStatsConfirmButton();
  if (e.target.id === 'reset-confirm-second') updateResetStatsConfirmButton();
  if (e.target.id === 'google-confirm-pin') updateChangeGoogleConfirmButton();
  if (e.target.id === 'delete-team-pin') updateDeleteTeamConfirmButton();
  if (e.target.id === 'delete-player-pin') updateDeletePlayerConfirmButton();
  if (e.target.id === 'pin-setup-new' || e.target.id === 'pin-setup-confirm') updatePinSetupButton();
  if (e.target.id === 'pin-change-current' || e.target.id === 'pin-change-new' || e.target.id === 'pin-change-confirm') updatePinChangeButton();
  if (e.target.dataset?.planField) savePlanField(parseInt(e.target.dataset.sessionId, 10), e.target.dataset.planField, e.target.value);
});

content?.addEventListener('input', e => {
  if (e.target.matches('[data-new-match-guest-slot]') && getDoublesMatchDraft()) {
    const d = getDoublesMatchDraft();
    d.guestName = sanitizePlayerOrTeamNameInput(e.target.value);
    d.guestError = '';
    return;
  }
  if (e.target.matches('[data-present-guest-input]')) {
    const d = getDoublesMatchDraft();
    if (d) { d.presentGuestName = sanitizePlayerOrTeamNameInput(e.target.value); d.presentGuestError = ''; }
    return;
  }
  if (e.target.matches('[data-team-guest-slot]') && newTeamDraft) {
    newTeamDraft.guestName = sanitizePlayerOrTeamNameInput(e.target.value);
    newTeamDraft.guestError = '';
    return;
  }
  if (e.target.matches('[data-new-match-field="team-a-name"], [data-new-match-field="team-b-name"]') && newMatchDraft) {
    const side = e.target.dataset.newMatchField === 'team-a-name' ? 'A' : 'B';
    const val = sanitizePlayerOrTeamNameInput(e.target.value);
    if (side === 'A') newMatchDraft.teamMetaA.name = val;
    else newMatchDraft.teamMetaB.name = val;
    return;
  }
  if (e.target.id === 'match-team-name') {
    e.target.value = sanitizePlayerOrTeamNameInput(e.target.value);
    return;
  }
  if (e.target.id === 'archive-score-a' || e.target.id === 'archive-score-b') {
    updateArchiveSetSaveButton();
    return;
  }
  if (e.target.id === 'display-name') {
    updateSaveNameButton();
    return;
  }
  if (e.target.id === 'team-detail-name') {
    updateTeamSaveButton();
    updateTeamNameFieldChrome(e.target);
    return;
  }
  if (e.target.classList.contains('team-name-field__input')) {
    updateTeamNameFieldChrome(e.target);
    return;
  }
  if (e.target.id === 'delete-confirm-text'
    || e.target.id === 'delete-confirm-password'
    || e.target.id === 'delete-confirm-second') {
    updateDeleteConfirmButton();
    return;
  }
  if (e.target.id === 'reset-confirm-text'
    || e.target.id === 'reset-confirm-password'
    || e.target.id === 'reset-confirm-second') {
    updateResetStatsConfirmButton();
    return;
  }
  if (e.target.id === 'google-confirm-pin') {
    updateChangeGoogleConfirmButton();
    return;
  }
  if (e.target.id === 'delete-team-pin') {
    updateDeleteTeamConfirmButton();
    return;
  }
  if (e.target.id === 'delete-player-pin') {
    updateDeletePlayerConfirmButton();
    return;
  }
  if (e.target.id === 'pin-setup-new' || e.target.id === 'pin-setup-confirm') {
    updatePinSetupButton();
    return;
  }
  if (e.target.id === 'pin-change-current' || e.target.id === 'pin-change-new' || e.target.id === 'pin-change-confirm') {
    updatePinChangeButton();
    return;
  }
  if ((e.target.id === 'set-score-a' || e.target.id === 'set-score-b') && openMatchId) {
    const m = matches.find(x => x.id === openMatchId);
    if (!m?.liveSet || !canEditMatch(m)) return;
    const a = parseInt(document.getElementById('set-score-a')?.value, 10);
    const b = parseInt(document.getElementById('set-score-b')?.value, 10);
    if (!isNaN(a) && a >= 0) m.liveSet.scoreA = a;
    if (!isNaN(b) && b >= 0) m.liveSet.scoreB = b;
    const row = m.sets?.find(s => s.n === m.liveSet.n);
    if (row) {
      row.scoreA = m.liveSet.scoreA;
      row.scoreB = m.liveSet.scoreB;
    }
    touchMatchUpdated(m);
    saveState({ immediatePush: true });
    updateLiveScoresDOM(m);
  }
});

content?.addEventListener('blur', e => {
  if (e.target.matches('[data-new-match-guest-slot]') && getDoublesMatchDraft()) {
    const d = getDoublesMatchDraft();
    if (d.guestSlot !== e.target.dataset.newMatchGuestSlot) return;
    syncActiveMatchDraftFromDom();
    const slot = e.target.dataset.newMatchGuestSlot;
    confirmGuestFromSlot(d, slot);
    const side = draftSlotSide(slot);
    if (side && d.type === 'doubles') syncDraftSideTeam(d, side);
    refreshMatchFormPlayersDOM();
    return;
  }
  if (e.target.matches('[data-present-guest-input]')) {
    confirmPresentGuest();
    return;
  }
  if (e.target.matches('[data-team-guest-slot]') && newTeamDraft) {
    syncNewTeamDraftFromDom();
    const slot = e.target.dataset.teamGuestSlot;
    confirmGuestFromSlot(newTeamDraft, slot);
    updateNewTeamFormDOM();
  }
}, true);

content?.addEventListener('keydown', e => {
  if (e.target.matches('[data-present-guest-input]')) {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.target.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      const d = getDoublesMatchDraft();
      if (d) { d.presentGuestOpen = false; d.presentGuestName = ''; d.presentGuestError = ''; }
      refreshMatchFormPlayersDOM();
    }
    return;
  }
  if (e.target.matches('[data-new-match-guest-slot]') && getDoublesMatchDraft()) {
    const d = getDoublesMatchDraft();
    if (e.key === 'Enter') {
      e.preventDefault();
      e.target.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      d.guestSlot = null;
      d.guestName = '';
      d.guestError = '';
      refreshMatchFormPlayersDOM();
    }
    return;
  }
  if (!e.target.matches('[data-team-guest-slot]') || !newTeamDraft) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    syncNewTeamDraftFromDom();
    const slot = e.target.dataset.teamGuestSlot;
    confirmGuestFromSlot(newTeamDraft, slot);
    updateNewTeamFormDOM();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    newTeamDraft.guestSlot = null;
    newTeamDraft.guestName = '';
    newTeamDraft.guestError = '';
    updateNewTeamFormDOM();
  }
});

content?.addEventListener('pointerdown', e => {
  const card = e.target.closest('.match-card--clickable[data-match-id]');
  if (card && !openMatchId && !matchListSelectMode && !e.target.closest('.ctx-actions')) {
    const id = parseInt(card.dataset.matchId, 10);
    const m = matches.find(x => x.id === id);
    if (m && canEditMatch(m)) {
      if (e.pointerType === 'touch') e.preventDefault();
      longPressTimer = setTimeout(() => {
        longPressTimer = null;
        suppressNextClick = true;
        enterMatchListSelectMode(id);
        render();
      }, 550);
    }
  }
  const seriesHead = e.target.closest('.match-series__head');
  if (seriesHead && !openMatchId && !matchListSelectMode && !e.target.closest('.ctx-actions')) {
    const seriesEl = seriesHead.closest('.match-series');
    const seriesId = parseInt(seriesEl?.dataset.seriesId, 10);
    if (seriesId != null && canManageMatchSeries(seriesId)) {
      if (e.pointerType === 'touch') e.preventDefault();
      longPressTimer = setTimeout(() => {
        longPressTimer = null;
        suppressNextClick = true;
        ctxTarget = { type: 'series', seriesId };
        render();
      }, 550);
    }
  }
  const planCard = e.target.closest('.plan-card[data-action="open-planned-session"]');
  if (planCard && !openPlannedSessionId && !planListSelectMode && !e.target.closest('.ctx-actions')) {
    const id = parseInt(planCard.dataset.sessionId, 10);
    const session = getPlannedSession(id);
    if (session && canManagePlannedSession(session)) {
      if (e.pointerType === 'touch') e.preventDefault();
      longPressTimer = setTimeout(() => {
        longPressTimer = null;
        suppressNextClick = true;
        enterPlanListSelectMode(id);
        render();
      }, 550);
    }
  }
  const setRow = e.target.closest('.set-row[data-set-n]');
  if (setRow && openMatchId && !e.target.closest('.ctx-actions')) {
    const m = matches.find(x => x.id === openMatchId);
    const setN = parseInt(setRow.dataset.setN, 10);
    const set = m?.sets?.find(s => s.n === setN);
    const canCtx = m && canEditSetScores(m);
    if (canCtx) {
      longPressTimer = setTimeout(() => {
        longPressTimer = null;
        suppressNextClick = true;
        ctxTarget = { type: 'set', matchId: openMatchId, setN };
        render();
      }, 550);
    }
  }
});

content?.addEventListener('pointerup', () => {
  if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
});
content?.addEventListener('pointercancel', () => {
  if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
});

if (teamAvatarInput) {
  teamAvatarInput.addEventListener('change', async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !file.type.startsWith('image/')) return;
    try {
      const url = await prepareAvatarFromFile(file);
      if (!url) return;
      if (matchTeamAvatarSide && openMatchId) {
        const m = matches.find(x => x.id === openMatchId);
        if (m && canEditMatchTeamSide(m, matchTeamAvatarSide)) {
          const meta = ensureMatchTeamMeta(m, matchTeamAvatarSide);
          meta.avatarUrl = url;
          if (meta.teamId) {
            const t = getTeam(meta.teamId);
            if (t) {
              t.avatarUrl = url;
              touchTeamUpdated(t);
            }
          }
          touchMatchUpdated(m);
          saveState();
          updateMatchTeamEditAvatarDOM(m, matchTeamAvatarSide);
        }
        matchTeamAvatarSide = null;
        return;
      }
      if (teamAvatarEditId) {
        const team = getTeam(teamAvatarEditId);
        if (team && canEditTeam(team)) {
          team.avatarUrl = url;
          touchTeamUpdated(team);
          matches.forEach(m => {
            if (m.teamMeta?.A?.teamId === team.id) m.teamMeta.A.avatarUrl = url;
            if (m.teamMeta?.B?.teamId === team.id) m.teamMeta.B.avatarUrl = url;
          });
          saveState();
          render();
        }
        teamAvatarEditId = null;
        return;
      }
      if (teamAvatarSide === 'new-team' && newTeamDraft) {
        newTeamDraft.avatarUrl = url;
        updateNewTeamFormDOM();
        teamAvatarSide = null;
        return;
      }
      const doublesDraft = getDoublesMatchDraft();
      if (!teamAvatarSide || !doublesDraft) return;
      if (teamAvatarSide === 'A') doublesDraft.teamMetaA.avatarUrl = url;
      else doublesDraft.teamMetaB.avatarUrl = url;
      refreshMatchFormPlayersDOM();
    } catch (_) {
      appAlert('Nie udało się dodać zdjęcia drużyny.');
    }
    teamAvatarSide = null;
  });
}

/*
 * v320 — systemowe „wstecz” (przycisk / gest Androida, swipe w przeglądarce).
 * Aplikacja nie ma prawdziwych adresów ekranów, więc „wstecz” zamykało całą PWA.
 * Teraz za każdy otwarty poziom (okno + podekran) trzymamy wpis w historii,
 * a „wstecz” klika ten sam przycisk zamknięcia/strzałkę, którego użyłby użytkownik.
 */
const BACK_OVERLAY_ACTIONS = [
  'app-confirm-cancel', 'shot-select-cancel', 'shot-view-back', 'shot-gallery-close', 'close-invite-share', 'close-forgot-password', 'close-delete-account',
  'close-delete-player', 'close-delete-team', 'close-reset-stats', 'close-change-google',
  'close-login-settings', 'close-add-guest', 'cancel-guest', 'close-team-edit',
  'close-league-inapp-invite', 'close-plan-inapp-invite', 'plan-close-picker', 'h2h-close-picker', 'filter-close-picker',
  'dismiss-watch-prompt', 'dismiss-referee-prompt', 'close-notif-center', 'close-match-info',
  'close-roster-rotation', 'close-set-edit', 'close-set-play', 'cancel-match-edit',
  'close-new-team', 'close-new-match', 'close-new-planned', 'close-plan-edit',
  'match-list-select-cancel', 'notif-list-select-cancel', 'plan-list-select-cancel',
];
const BACK_SCREEN_ACTIONS = [
  'admin-archive-back',
  'spectator-player-back', 'spectator-back-to-match', 'close-match', 'player-back', 'team-back',
  'plan-back', 'stats-back', 'close-login-profile', 'back-to-welcome',
];
let navGuardDepth = Number(history.state?.bmBack) || 0;
let navPopSuppress = 0;

function findVisibleAction(actions) {
  for (const action of actions) {
    for (const el of document.querySelectorAll(`[data-action="${action}"]`)) {
      if (el.disabled || !el.isConnected || !el.getClientRects().length) continue;
      return el;
    }
  }
  return null;
}

function findBackTarget() {
  return findVisibleAction(BACK_OVERLAY_ACTIONS) || findVisibleAction(BACK_SCREEN_ACTIONS);
}

/* v321: na ekranie głównym pierwszy „wstecz” tylko ostrzega, drugi (w ciągu 2 s) zamyka apkę. */
const EXIT_CONFIRM_MS = 2000;
let exitArmedUntil = 0;

function isMainAppUi() {
  const appEl = document.getElementById('app');
  if (!appEl) return false;
  return !['app--welcome', 'app--booting', 'app--auth-gate'].some(c => appEl.classList.contains(c));
}

function getBackDepth() {
  const layers = (findVisibleAction(BACK_OVERLAY_ACTIONS) ? 1 : 0) + (findVisibleAction(BACK_SCREEN_ACTIONS) ? 1 : 0);
  // +1 = wpis „ekran główny”, który łapie pierwsze „wstecz” (chyba że właśnie czekamy na drugie)
  const rootGuard = isMainAppUi() && Date.now() >= exitArmedUntil ? 1 : 0;
  return layers + rootGuard;
}

function syncNavGuards() {
  const want = getBackDepth();
  if (want > navGuardDepth) {
    while (navGuardDepth < want) {
      navGuardDepth++;
      history.pushState({ bmBack: navGuardDepth }, '');
    }
  } else if (want < navGuardDepth) {
    // Zamknięto coś strzałką w aplikacji — zdejmujemy nadmiarowe wpisy, żeby „wstecz” nie było „puste”.
    const n = navGuardDepth - want;
    navGuardDepth = want;
    navPopSuppress++;
    history.go(-n);
  }
}

function scheduleNavGuardSync() {
  setTimeout(syncNavGuards, 0);
  setTimeout(syncNavGuards, 400); // handlery z await / animacje zamykania
}

window.addEventListener('popstate', e => {
  navGuardDepth = Number(e.state?.bmBack) || 0;
  if (navPopSuppress > 0) {
    navPopSuppress--;
    return;
  }
  const target = findBackTarget();
  if (target) {
    target.click();
  } else if (navGuardDepth === 0 && isMainAppUi()) {
    exitArmedUntil = Date.now() + EXIT_CONFIRM_MS;
    showToast('Naciśnij wstecz jeszcze raz, aby wyjść');
    setTimeout(syncNavGuards, EXIT_CONFIRM_MS + 50); // po czasie znów chronimy przed wyjściem
    return;
  }
  scheduleNavGuardSync();
});

document.addEventListener('click', () => {
  exitArmedUntil = 0;
  scheduleNavGuardSync();
});

async function bootstrap() {
  forceClearModals();
  if (userSession.loggedIn) dismissBootCover();

  const cloudConfigured = typeof BadmintonCloud !== 'undefined' && BadmintonCloud.isConfigured();
  if (!cloudConfigured) authBootstrapPending = false;

  const authBootstrapTimeout = cloudConfigured
    ? setTimeout(() => {
        if (!authBootstrapPending) return;
        authBootstrapPending = false;
        console.warn('Badminton App: auth bootstrap timeout — pokazuję UI');
        render();
      }, 5000)
    : null;

  try {
    if (typeof BadmintonCloud !== 'undefined') {
      const cloudResult = await BadmintonCloud.init({
        getState: exportPersistedState,
        getLeagueState: exportLeagueState,
        getRefereeGuestPush: getRefereeGuestPushPayload,
        getUserState: exportUserState,
        applyState: applyPersistedState,
        applyLeagueState,
        applyUserState,
        adoptCloudPin: ({ pinHash, pinKey }) => {
          if (userSession.pinHash || !pinHash || !pinKey) return;
          userSession.pinHash = pinHash;
          userSession.pinKey = pinKey;
          reconcilePinKey();
          if (hasPin()) pinSetupOpen = false;
          saveState({ skipCloudPush: true });
        },
        restoreCloudProfileAvatar,
        skipInitialSync: () => !!readPendingGoogleRelink(),
        onStateApplied: () => {
          saveState({ skipCloudPush: true });
          updateHeaderAvatar();
          syncUserSessionAvatarFromPlayer();
          if (profileOpen) {
            updateProfileSyncBadgeDOM();
            return;
          }
          if (currentTab === 'players' && openPlayerId) {
            softUpdatePlayerDetail(openPlayerId);
            return;
          }
          if (currentTab === 'players') {
            softUpdatePlayersTab();
            return;
          }
          if (currentTab === 'matches' && openMatchId) {
            const m = matches.find(x => x.id === openMatchId);
            if (m) softUpdateMatchDetail(m, pendingRemoteMatchUi || {});
            else render();
            return;
          }
          if (currentTab === 'matches') {
            softUpdateMatchList();
            return;
          }
        },
        onLeagueStateApplied: () => {
          scheduleLeagueStateUiApply();
          scheduleAvatarMigration();
        },
        onLeagueRestored: () => {
          showToast('Przywrócono ligę z pamięci urządzenia do chmury', 'success');
        },
        onAuthChange: (user, signedIn) => {
          if (signedIn && user) {
            if (passwordRecoveryOpen) return;
            if (authFormHandling) return;
            finishAuthSession(user).catch(err => {
              profileAuthError = formatAuthError(err);
              render();
            }).finally(() => {
              reconcilePinKey(user.id);
              if (hasPin()) pinSetupOpen = false;
              saveState();
              render();
            });
            return;
          }
          if (!signedIn) {
            if (isWatchFlowActive() || isRefereeFlowActive()) return;
            if (isGoogleRelinkPending()) {
              userSession.loggedIn = false;
              userSession.authEmail = null;
              saveState();
              render();
              return;
            }
            userSession.loggedIn = false;
            userSession.authEmail = null;
            userSession.playerId = null;
            authWantsProfile = false;
            profileOpen = false;
            clearSessionRole();
            currentTab = 'matches';
            statsSubView = null;
            saveState();
            render();
          }
        },
        onStatusChange: (status, detail) => {
          cloudSyncDetail = detail || '';
          if (profileOpen && userSession.loggedIn) {
            updateProfileSyncBadgeDOM();
          }
        },
        onPasswordRecovery: user => {
          beginPasswordRecovery(user);
        },
      });

      if (BadmintonCloud.isReady()) {
        reconcileCloudAuthSession(cloudResult.session?.user || null);
        if (cloudResult.session?.user && !passwordRecoveryOpen) {
          setSessionRole('player');
          if (readPendingGoogleRelink()) {
            await finishAuthSession(cloudResult.session.user);
          } else {
            const { claimApplied } = ensurePlayerForAuthUser(cloudResult.session.user);
            if (claimApplied) requestProfilePanel();
          }
        } else if (!userSession.loggedIn && !isGoogleRelinkPending()) {
          userSession.authEmail = null;
          userSession.playerId = null;
        }
        if (cloudResult.session?.user && isAppAdmin()) {
          // adminRepairLeagueOnce usunięte — na nowym urządzeniu kasowało ligę w chmurze
        }
        if (cloudResult.session?.user) scheduleAvatarMigration(6000);
      }
    }
  } catch (err) {
    console.error('bootstrap failed', err);
  } finally {
    if (authBootstrapTimeout) clearTimeout(authBootstrapTimeout);
    authBootstrapPending = false;
    ensureSessionRoleForLoggedInUser();
    reconcilePinKey(typeof BadmintonCloud !== 'undefined' ? BadmintonCloud.getUser()?.id : null);
    if (typeof BadmintonCloud !== 'undefined' && BadmintonCloud.isConfigured()) {
      const restored = await BadmintonCloud.tryRestoreLeagueFromLocal?.().catch(() => false);
      if (restored) applyLeagueStateUiFromCloud();
    }
    if (typeof BadmintonCloud !== 'undefined' && BadmintonCloud.getUser() && !passwordRecoveryOpen) {
      await BadmintonCloud.refreshLeagueFromCloud?.().catch(() => {});
      ensurePlayerForAuthUser(BadmintonCloud.getUser());
    } else if (matches.length === 0) {
      await ensureLeagueHydratedFromCloud();
    }
    migrateLocalAvatarToLeague();
    resolvePendingWatchOnBoot();
    resolvePendingRefereeOnBoot();
    reconcileRefereeSession();
    markRefereeSyncPending();
    const seriesMigrated = migrateYesterdayMatchesToSeries();
    saveState(seriesMigrated ? { immediatePush: true } : { skipCloudPush: matches.length === 0 });
    if (matches.length === 0) {
      await ensureLeagueHydratedFromCloud();
      if (matches.length > 0) saveState({ skipCloudPush: true });
    }
    ensureLiveMatchTickers();
    render();

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (typeof BadmintonCloud === 'undefined' || !BadmintonCloud.getUser()) return;
      void BadmintonCloud.refreshLeagueFromCloud?.();
    });
    window.addEventListener('online', () => {
      if (typeof BadmintonCloud === 'undefined' || !BadmintonCloud.getUser()) return;
      void BadmintonCloud.refreshLeagueFromCloud?.();
    });

    if (userSession.notifications) {
      void refreshPushSubscriptionIfEnabled().then(() => {
        if (pushSubscriptions[String(userSession.playerId)] || pushSubscriptions[userSession.playerId]) {
          saveState({ immediatePush: true });
        }
      });
    }

    void (async () => {
      try {
        await Promise.all([ensureWatchLeagueSync(), ensureRefereeLeagueSync()]);
        handleWatchLeagueSync();
        handleRefereeLeagueSync();
        const watchTarget = getWatchTargetMatchId();
        if (watchTarget && !matches.find(x => x.id === watchTarget)) {
          showToast('Nie udało się wczytać meczu — sprawdź połączenie', 'warn');
        }
        const refereeTarget = getRefereeTargetMatchId();
        if (refereeTarget && !matches.find(x => x.id === refereeTarget)) {
          showToast('Nie udało się wczytać meczu sędziowanego — sprawdź połączenie', 'warn');
          clearRefereeSyncPending();
        }
      } catch (_) {
        clearRefereeSyncPending();
      }
      saveState();
      ensureLiveMatchTickers();
      render();
    })();
  }
}

content?.addEventListener('submit', async e => {
  const recoveryForm = e.target.closest('[data-action="password-recovery-form"]');
  if (recoveryForm) {
    e.preventDefault();
    passwordRecoveryError = '';
    const password = recoveryForm.querySelector('#recovery-password')?.value || '';
    const confirm = recoveryForm.querySelector('#recovery-password-confirm')?.value || '';
    if (!password || password.length < 6) {
      passwordRecoveryError = 'Hasło musi mieć co najmniej 6 znaków';
      render();
      return;
    }
    if (password !== confirm) {
      passwordRecoveryError = 'Hasła nie są identyczne';
      render();
      return;
    }
    try {
      await completePasswordRecovery(password);
    } catch (err) {
      passwordRecoveryError = formatAuthError(err);
      render();
    }
    return;
  }

  const form = e.target.closest('[data-action="auth-form"]');
  if (!form) return;
  e.preventDefault();
  profileAuthError = '';
  profileAuthNotice = '';
  const email = normalizeAuthEmail(form.querySelector('#auth-email')?.value || '');
  const password = form.querySelector('#auth-password')?.value || '';
  if (!email) {
    profileAuthError = 'Podaj adres e-mail';
    render();
    return;
  }
  if (!isValidAuthEmail(email)) {
    profileAuthError = 'Podaj poprawny adres e-mail';
    render();
    return;
  }
  if (!password || password.length < 6) {
    profileAuthError = 'Hasło musi mieć co najmniej 6 znaków';
    render();
    return;
  }
  authFormHandling = true;
  try { sessionStorage.setItem(OPEN_PROFILE_AFTER_LOGIN_KEY, '1'); } catch (_) {}
  try {
    if (profileAuthMode === 'register') {
      // v353: PIN ustawia się potem w profilu — tak samo jak przy Google
      await completeEmailRegistration(email, password, null);
    } else {
      const data = await BadmintonCloud.signInWithEmail(email, password);
      await finishAuthSession(data.user);
    }
  } catch (err) {
    authWantsProfile = false;
    profileAuthError = formatAuthError(err);
    render();
  } finally {
    authFormHandling = false;
  }
});

// v390: okno prośby o sędziowanie i odpowiedź dla proszącego — niezależnie od ekranu
document.addEventListener('click', e => {
  const btn = e.target.closest('[data-action="referee-ask-yes"], [data-action="referee-ask-no"]');
  if (!btn) return;
  e.preventDefault();
  e.stopPropagation();
  void decideRefereeRequest(Number(btn.dataset.match), Number(btn.dataset.req), btn.dataset.action === 'referee-ask-yes');
}, true);
setInterval(() => {
  try {
    syncRefereeAskPopup();
    checkRefereeRequestOutcome();
  } catch (_) {}
}, 1500);

// v350: start dopiero tutaj — wcześniej loadState() sięgał po stałe zdefiniowane niżej w pliku,
// wyjątek kasował całą pamięć lokalną (w tym PIN) przy każdym uruchomieniu.
parseWatchFromUrl();
parseRefereeFromUrl();
resolvePendingWatchOnBoot();
resolvePendingRefereeOnBoot();
loadState();
parseClaimFromUrl();
parseJoinFromUrl();
parsePlanFromUrl();
ensureGuestClaimAuthRoute();
parseMatchFromUrl();
parseNotifFromUrl();
resolvePendingPlanOnBoot();
resolvePendingMatchOnBoot();
ensureSessionRoleForLoggedInUser();
reconcilePinKey();
forceClearModals();

bootstrap();
bindPinInputGuards();
bindOrientationListeners();
initPlanOverlayHandlers();

document.getElementById('app')?.addEventListener('click', async e => {
  if (e.target.closest('[data-action="close-invite-share"]')) {
    inviteShareOpen = false;
    render();
    return;
  }
  const chip = e.target.closest('[data-action="invite-share-channel"]');
  if (!chip || !inviteSharePayload) return;
  const via = chip.dataset.channel;
  try {
    const result = await dispatchInviteShare(via, inviteSharePayload);
    if (!result) return;
    markInviteShared(inviteSharePayload, via);
    const extras = typeof result === 'object' ? result : {};
    showToast(shareInviteFeedback(via, extras), 'success');
    if (via !== 'copy') inviteShareOpen = false;
    render();
  } catch (err) {
    if (err?.name === 'AbortError') return;
    showToast('Nie udało się udostępnić', 'warn');
  }
});

window.addEventListener('pageshow', () => {
  forceClearModals();
  reconcileRefereeSession();
  restoreUiState();
  syncBottomNav();
  if (!authBootstrapPending) render();
});

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredInstallPrompt = e;
  updateInstallBanner();
  if (shouldShowInviteOnboarding() && getInviteOnboardingStep() === 2) render();
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  inviteInstalledHere = true;
  if (shouldShowInviteOnboarding()) render();
  localStorage.setItem(INSTALL_DISMISS_KEY, '1');
  updateInstallBanner();
});

document.getElementById('pwa-install-btn')?.addEventListener('click', () => {
  promptPwaInstall().catch(() => {});
});

document.getElementById('pwa-install-close')?.addEventListener('click', () => {
  dismissPwaInstall();
});
