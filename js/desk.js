/*
 * v469: widok na komputer (mysz i okno od 900 px). Klasa `desk` na <html> dokłada się do poziomego układu `land`:
 * menu z nazwami z lewej, a gdy otwarty jest mecz, plan, zawodnik albo drużyna, obok szczegółów stoi lista, z której się je wybiera.
 * Lista to osobny element (#desk-list) bez identyfikatorów w środku, odświeżany różnicami, więc nie traci przewinięcia.
 * Style są w css/desk.css; telefony i tablety ich nie używają.
 */
(() => {
  const root = document.documentElement;
  const on = () => root.classList.contains('desk');
  let pane = null, shownKey = '';

  function paneModel() {
    if (!on() || profileOpen || !userSession.loggedIn || isSpectatorReadOnly() || isRefereeUiLocked()) return null;
    if (currentTab === 'matches' && matchesRosterTab === 'planning' && openPlannedSessionId) {
      const html = renderPlanningListHtml();
      if (!html.includes('data-session-id')) return null; // jedyna gra jest już otwarta z powiadomienia albo z archiwum
      return { key: 'plan', title: 'Zaplanowane', html, pick: `[data-session-id="${CSS.escape(String(openPlannedSessionId))}"]` };
    }
    if (currentTab === 'matches' && openMatchId != null) {
      return { key: 'mecz', title: 'Mecze', html: renderMatchListHtml(getMatchesListForDisplay()), pick: `[data-match-id="${openMatchId}"]` };
    }
    if (currentTab !== 'players' || newTeamOpen || addGuestOpen) return null;
    if (openPlayerId) {
      const wins = computeWins(), guests = players.filter(p => p.isGuest);
      return { key: 'zawodnik', title: 'Zawodnicy', pick: `[data-player-id="${openPlayerId}"]`,
        html: players.filter(p => !p.isGuest).map(p => renderRegisteredPlayerCard(p, wins)).join('')
          + (guests.length ? `<p class="section-label">Goście</p>${guests.map(p => renderGuestRosterCard(p, wins)).join('')}` : '') };
    }
    if (openTeamId) {
      const wins = computeTeamWins();
      return { key: 'druzyna', title: 'Drużyny', html: teams.map(t => renderTeamCardButton(t, wins)).join(''), pick: `[data-team-id="${openTeamId}"]` };
    }
    return null;
  }

  function paint() {
    const m = paneModel();
    root.classList.toggle('desk-split', !!m);
    if (!m) { pane?.remove(); pane = null; shownKey = ''; return; }
    if (!pane) {
      pane = document.createElement('aside');
      pane.id = 'desk-list';
      pane.setAttribute('aria-label', 'Lista');
      pane.addEventListener('click', onContentClick); // te same funkcje co na liście w środku
      document.getElementById('content').before(pane);
    }
    const html = `<h2 class="desk-list__title">${m.title}</h2><div class="desk-list__items desk-list__items--${m.key}">${m.html}</div>`.replace(/\sid="[^"]*"/g, '');
    patchContent(pane, html);
    const picked = pane.querySelector(m.pick);
    pane.querySelectorAll('.desk-pick').forEach(el => { if (el !== picked) el.classList.remove('desk-pick'); });
    picked?.classList.add('desk-pick');
    if (shownKey !== m.key) { shownKey = m.key; picked?.scrollIntoView({ block: 'nearest' }); }
  }

  // wynik na żywo zmienia się bez rysowania całego ekranu
  setInterval(() => { if (pane) paint(); }, 2000);

  // Esc = wstecz: zamyka okno albo szczegóły, tak jak strzałka w aplikacji
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented || !on()) return;
    const target = findBackTarget();
    if (target) { e.preventDefault(); target.click(); }
  });

  window.BadmintonDesk = { on, paint };
})();
