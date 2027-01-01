// „Twój rok na korcie” (v537): opowieść o roku na pełnym ekranie. Sama rusza 31 grudnia o 20:00 i znika po 14 stycznia, co roku bez zmian w kodzie.
// Plansze wybierają się z danych: pokazuje się tylko to, co u danej osoby jest ciekawe. Kolory i hasła przesuwają się z rokiem.
window.BadmintonStory = (() => {
  const LAST_DAY = 14; // stycznia
  const AUTO_MS = 8000;
  const MAX_MIDDLE = 8;
  // tło, napisy
  const COLORS = [['#0e5a41', '#f4f1e4'], ['#ffcb2e', '#1b1a12'], ['#ff6a4d', '#260a05'], ['#b9d8ff', '#0c1c3a'], ['#17130f', '#ffcb2e'], ['#f4f1e4', '#0e3a2b']];
  const SHUTTLE = ['M-13 0L-34-74Q0-90 34-74L13 0z', 'M-5 0L-13-80M5 0L13-80M-24-38Q0-48 24-38', 'M-14 0h28v6a14 14 0 0 1-28 0z'];
  const COURT = 'M0 0h244v536H0zM18 0v536M226 0v536M0 30h244M0 506h244M0 202h244M0 334h244M122 0v202M122 334v202';
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const n$ = (n, one, few, many) => plCountLabel(n, { one, few, many });
  const games = n => `${n} ${n$(n, 'mecz', 'mecze', 'meczów')}`;
  const dayName = d => new Date(`${d}T12:00:00`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' });
  const sum = (list, f) => list.reduce((t, x) => t + f(x), 0);

  /** Rok, którego opowieść jest teraz dostępna (albo null). */
  function activeYear(now = new Date()) {
    if (now.getMonth() === 0 && now.getDate() <= LAST_DAY) return now.getFullYear() - 1;
    if (now.getMonth() === 11 && now.getDate() === 31 && now.getHours() >= SUMMARY_HOUR) return now.getFullYear();
    return null;
  }
  const yearMatches = year => countedMatches().filter(m => m.status === 'finished' && !isNoWinnerMatch(m) && String(m.date || '').startsWith(`${year}-`));
  const seenKey = (pid, year) => `badminton-story-${year}-${pid}`;
  const seen = (pid, year) => { try { return localStorage.getItem(seenKey(pid, year)) === '1'; } catch (_) { return false; } };

  /** Wszystkie liczby do opowieści. */
  function collect(pid, year) {
    const s = computeYearSummary(pid, String(year));
    if (!s) return null;
    const league = yearMatches(year);
    const mine = league.filter(m => playerSideInMatch(pid, m)).sort((a, b) => compareMatchesNewestFirst(b, a));
    const d = { ...s, pid, year, league: { played: league.length, sec: sum(league, m => getFinishedMatchSec(m) || 0), people: new Set(league.flatMap(getMatchPlayerIds).map(Number)).size } };
    d.sec = sum(mine, m => getFinishedMatchSec(m) || 0);
    const days = {}, months = {}, people = {};
    let run = [];
    d.run = [];
    mine.forEach(m => {
      const side = playerSideInMatch(pid, m), A = side === 'A';
      const my = A ? m.scoreA : m.scoreB, op = A ? m.scoreB : m.scoreA;
      days[m.date] = (days[m.date] || 0) + 1;
      months[m.date.slice(5, 7)] = (months[m.date.slice(5, 7)] || 0) + 1;
      if (my > op) { run.push(m.date); if (run.length > d.run.length) d.run = [...run]; } else run = [];
      const note = (id, k) => {
        if (Number(id) === Number(pid)) return;
        const p = people[id] = people[id] || { id: Number(id), with: { n: 0, w: 0, l: 0 }, vs: { n: 0, w: 0, l: 0 } };
        p[k].n += 1;
        if (my > op) p[k].w += 1; else if (my < op) p[k].l += 1;
      };
      (A ? m.teamA : m.teamB).forEach(id => note(id, 'with'));
      (A ? m.teamB : m.teamA).forEach(id => note(id, 'vs'));
      (m.sets || []).forEach(x => {
        if (x.status !== 'finished') return;
        const a = A ? x.scoreA : x.scoreB, b = A ? x.scoreB : x.scoreA;
        // zacięty set: gra na przewagi
        if (Math.abs(a - b) <= 2 && Math.min(a, b) >= (m.setPoints || 21) - 1 && (!d.tight || a + b > d.tight.a + d.tight.b)) d.tight = { a, b, m, A };
        // powrót: największa strata w wygranym secie, tylko gdy zapis punktów zgadza się z wynikiem
        const pts = String(x.pts || ''), me = A ? 'A' : 'B';
        if (a > b && pts.length === a + b && pts.split(me).length - 1 === a) {
          let p = 0, q = 0;
          for (const c of pts) {
            if (c === me) p += 1; else q += 1;
            if (q - p > (d.back?.by || 0)) d.back = { by: q - p, p, q, a, b, m, A };
          }
        }
      });
    });
    d.months12 = months;
    d.topDay = Object.entries(days).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? 1 : -1))[0];
    d.topDays = Object.entries(days).filter(x => x[1] === d.topDay[1]).map(x => x[0]).sort();
    const known = Object.values(people).filter(p => getPlayer(p.id));
    const total = p => p.with.n + p.vs.n, rate = k => p => p[k].w / p[k].n;
    d.person = known.filter(p => total(p) >= 2).sort((x, y) => total(y) - total(x) || y.with.n - x.with.n)[0] || null;
    const rest = known.filter(p => p.id !== d.person?.id);
    d.partner = rest.filter(p => p.with.n >= 3 && rate('with')(p) >= 0.6).sort((x, y) => rate('with')(y) - rate('with')(x) || y.with.n - x.with.n)[0] || null;
    d.nemesis = rest.filter(p => p.vs.n >= 4 && p.vs.l > p.vs.w).sort((x, y) => rate('vs')(x) - rate('vs')(y) || y.vs.n - x.vs.n)[0] || null;
    const places = ['combined', 'singles', 'doubles'].map(k => s.ranks?.[k] && { k, ...s.ranks[k] }).filter(Boolean);
    d.place = places.filter(x => (x.r === 1 ? x.of > 1 : x.r <= Math.min(5, Math.ceil(x.of / 2)))).sort((x, y) => x.r - y.r)[0] || null;
    const prevKey = previousPlayedPeriod(pid, String(year));
    const prev = prevKey ? computeMonthSummary(pid, prevKey) : null;
    if (prev && prev.played >= 5 && d.played >= 5) d.prev = { ...prev, year: prevKey };
    return d;
  }

  const count = n => `<span data-count="${n}">${n}</span>`;
  const big = (text, size, cls = '') => `<div class="story__big ${cls}" data-fit style="--s:${size}">${text}</div>`;
  const text = (t, cls = '') => `<p class="story__text ${cls}">${t}</p>`;
  const rows = list => `<div class="story__rows">${list.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('')}</div>`;
  const court = (x, y, turn, size, o = 0.15) => `<svg class="story__bg" viewBox="0 0 360 740" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><g transform="translate(${x} ${y}) rotate(${turn} 122 268) scale(${size})" fill="none" stroke="currentColor" stroke-opacity="${o}" stroke-width="5"><path d="${COURT}"/><path d="M-12 268h268" stroke-dasharray="3 7"/></g></svg>`;
  const shuttle = cls => `<svg class="${cls}" viewBox="-40 -92 80 116" aria-hidden="true"><path d="${SHUTTLE[0]}" fill="currentColor"/><path d="${SHUTTLE[1]}" fill="none" stroke="#000" stroke-opacity=".22" stroke-width="3"/><path d="${SHUTTLE[2]}" fill="#ff5a3c"/></svg>`;
  const BOTTOM = '<i class="story__gap"></i>';

  /** Plansze w kolejności opowieści. `v` = ile planszy warta (gdy jest za dużo ciekawych rzeczy). */
  function build(pid, year) {
    const d = collect(pid, year);
    if (!d) return null;
    const me = getPlayer(pid), she = isLikelyFemaleName(me.displayName), g = (he, her) => (she ? her : he);
    const name = id => escAttr(getPlayerName(id));
    const pick = (...list) => list[(((year - 2026) % list.length) + list.length) % list.length];
    const rivals = x => (x.A ? x.m.teamB : x.m.teamA).map(name).join(' i ');
    const mid = [];

    const h = Math.floor(d.sec / 3600), min = Math.floor((d.sec % 3600) / 60);
    const busy = d.topDay[1] >= 4 ? (d.topDays.length === 1
      ? ` Najwięcej jednego dnia: ${games(d.topDay[1])}, ${dayName(d.topDay[0])}.`
      : d.topDays.length === 2 ? ` Dwa razy ${g('zagrałeś', 'zagrałaś')} po ${games(d.topDay[1])} jednego dnia: ${dayName(d.topDays[0])} i ${dayName(d.topDays[1])}.`
        : ` Rekordowe dni miały po ${games(d.topDay[1])}.`) : '';
    const sub = `${games(d.played)} w ${d.days} ${n$(d.days, 'dzień', 'dni', 'dni')}.${busy}`;
    if (d.sec >= 600) {
      mid.push({ id: 'czas', v: 99, html: `${court(-170, -70, 0, 2.6, 0.12)}${text(`W meczach ${g('spędziłeś', 'spędziłaś')}`)}${h
        ? `${big(count(h), 176, 'story__big--num')}${big(`${n$(h, 'godzinę', 'godziny', 'godzin')}${min ? `<br>i ${min} ${n$(min, 'minutę', 'minuty', 'minut')}` : ''}`, 54)}`
        : `${big(count(min), 176, 'story__big--num')}${big(n$(min, 'minutę', 'minuty', 'minut'), 54)}`}${BOTTOM}${text(`To ${sub}`)}` });
    } else {
      mid.push({ id: 'czas', v: 99, html: `${court(-170, -70, 0, 2.6, 0.12)}${text(`W ${year} na korcie`)}${big(count(d.played), 176, 'story__big--num')}${big(n$(d.played, 'mecz', 'mecze', 'meczów'), 54)}${BOTTOM}${text(sub)}` });
    }

    if (d.months >= 2 && d.played >= 6) {
      const keys = Object.keys(d.months12).map(Number), from = Math.min(...keys), to = Math.max(...keys), top = Math.max(...Object.values(d.months12));
      const list = Array.from({ length: to - from + 1 }, (_, i) => from + i);
      const best = Number(d.bestMonth.slice(5));
      const mName = (m, f) => new Date(2020, m - 1, 15).toLocaleDateString('pl-PL', { month: f });
      mid.push({ id: 'miesiac', v: 7, html: `${text('Twój najlepszy miesiąc')}${big(mName(best, 'long'), 76)}${text(`${games(d.bestMonthN)}, ${d.bestMonthW} ${n$(d.bestMonthW, 'wygrana', 'wygrane', 'wygranych')}`)}${BOTTOM}
        <div class="story__bars${list.length > 8 ? ' story__bars--many' : ''}">${list.map(m => { const n = d.months12[String(m).padStart(2, '0')] || 0; return `<div class="${m === best ? 'is-top' : ''}"><b>${n || ''}</b><i style="--h:${(n / top).toFixed(3)}"></i><small>${mName(m, 'short').replace('.', '').slice(0, 3)}</small></div>`; }).join('')}</div>` });
    }

    if (d.person) {
      const { with: t, vs } = d.person, parts = [];
      if (t.n) parts.push(`${text('Po tej samej stronie siatki')}${big(`${t.w} z ${t.n}`, vs.n ? 92 : 120)}${text(t.n >= 3 && t.w === t.n ? 'Razem wygraliście wszystko.' : `${n$(t.w, 'wygrany mecz', 'wygrane mecze', 'wygranych meczów')} w parze`)}`);
      if (vs.n) parts.push(`${text(t.n ? 'Po przeciwnej' : 'Po przeciwnej stronie siatki')}${big(`${vs.w} : ${vs.l}`, t.n ? 62 : 120)}`);
      const gap = t.n >= 3 && vs.n >= 3 ? t.w / t.n - vs.w / vs.n : null;
      parts.push(text(gap == null ? pick('Oby w kolejnym roku jeszcze więcej.', 'Bez tej osoby to nie byłby ten sam rok.') : gap >= 0.25 ? 'Wniosek: lepiej grać razem.' : gap <= -0.25 ? 'Wniosek: lepiej stać po dwóch stronach siatki.' : 'Razem czy przeciwko sobie, zawsze jest równo.'));
      mid.push({ id: 'osoba', v: 10, html: `${court(60, 130, 0, 1, 0.12)}${text('Człowiek Twojego roku')}${big(name(d.person.id), 104)}${BOTTOM}${parts.join('<i class="story__sp"></i>')}` });
    }
    if (d.partner) mid.push({ id: 'para', v: 5 + d.partner.with.w / d.partner.with.n, html: `${court(150, -60, 24, 1.3)}${text('Mocna para')}${big(name(d.partner.id), 92)}${BOTTOM}${big(`${d.partner.with.w} z ${d.partner.with.n}`, 120)}${text(`${n$(d.partner.with.w, 'wygrany mecz', 'wygrane mecze', 'wygranych meczów')} w parze`)}` });
    if (d.nemesis) mid.push({ id: 'rywal', v: 5, html: `${court(-60, 250, -24, 1.4)}${text('Najtrudniejszy rywal')}${big(name(d.nemesis.id), 92)}${BOTTOM}${big(`${d.nemesis.vs.w} : ${d.nemesis.vs.l}`, 120)}${text(`Rewanż w ${year + 1}?`)}` });
    if (d.run.length >= 3) {
      const a = d.run[0], b = d.run[d.run.length - 1];
      mid.push({ id: 'seria', v: 3 + Math.min(4, d.run.length / 3), html: `${text('Najlepsza seria')}${big(count(d.run.length), 300, 'story__big--num')}${big(`${n$(d.run.length, 'wygrana', 'wygrane', 'wygranych')}<br>z rzędu`, 54)}${BOTTOM}${text(a === b ? `Wszystkie jednego dnia, ${dayName(a)}.` : `Od ${dayName(a)} do ${dayName(b)}.`)}` });
    }
    if (d.back?.by >= 5) mid.push({ id: 'powrot', v: 4 + d.back.by / 4, html: `${court(20, 90, 14, 1.3, 0.12)}${text(`Przegrywałeś`.replace('łeś', g('łeś', 'łaś')))}${big(`${d.back.p} : ${d.back.q}`, 84, 'story__big--dim')}${BOTTOM}${text(`a skończyło się`)}${big(`${d.back.a} : ${d.back.b}`, 128)}${text(`Powrót roku, ${dayName(d.back.m.date)}. Po drugiej stronie: ${rivals(d.back)}.`)}` });
    if (d.tight) mid.push({ id: 'zaciety', v: 4 + (d.tight.a + d.tight.b) / 30, html: `${court(-30, 330, 0, 1.7, 0.12)}${text('Najbardziej zacięty set')}${big(`${d.tight.a} : ${d.tight.b}`, 128)}${BOTTOM}${text(`${dayName(d.tight.m.date)}, rywale: ${rivals(d.tight)}. ${d.tight.a > d.tight.b ? 'Nerwy wytrzymały.' : 'Zabrakło odrobiny szczęścia.'}`.replace('rywale', getMatchPlayerIds(d.tight.m).length > 2 ? 'rywale' : 'rywal'))}` });
    if (d.prev) {
      const pc = x => Math.round((x.won / x.played) * 100), up = d.played - d.prev.played;
      mid.push({ id: 'rokdoroku', v: 9, html: `${court(190, 60, -12, 1.4)}${text(`W porównaniu z ${d.prev.year}`)}${big(up ? `${up > 0 ? '+' : '−'}${Math.abs(up)}` : 'tyle samo', up ? 150 : 76, 'story__big--num')}${text(up ? `${n$(Math.abs(up), 'mecz', 'mecze', 'meczów')} ${up > 0 ? 'więcej' : 'mniej'}` : 'meczów')}${BOTTOM}${rows([['Mecze', `${d.prev.played} → ${d.played}`], ['Wygrane', `${pc(d.prev)}% → ${pc(d)}%`], ['Dni gry', `${d.prev.days} → ${d.days}`]])}` });
    }
    if (d.ach?.length >= 3) {
      const list = d.ach.map(id => getAchievement(id)).filter(Boolean);
      mid.push({ id: 'odznaki', v: 3 + Math.min(3, list.length / 5), html: `${text('Nowe odznaki')}${big(count(list.length), 150, 'story__big--num')}${BOTTOM}<div class="story__ach">${list.slice(-9).map(a => `<div><i>${a.icon}</i><small>${escAttr(a.title)}</small></div>`).join('')}</div>${list.length > 9 ? text(`i jeszcze ${list.length - 9}`) : ''}` });
    }
    if (d.place) {
      const where = { combined: 'w rankingu łącznym', singles: 'w rankingu singla', doubles: 'w rankingu debla' }[d.place.k];
      const other = [['combined', 'Łącznie'], ['singles', 'Singiel'], ['doubles', 'Debel']].filter(([k]) => k !== d.place.k && d.ranks[k]).map(([k, l]) => [l, `${d.ranks[k].r}. z ${d.ranks[k].of}`]);
      mid.push({ id: 'miejsce', v: d.place.r <= 3 ? 12 : 6, cheer: d.place.r === 1, html: `${text(d.place.r === 1 ? pick('Nikt nie był wyżej', 'Na samym szczycie') : 'Rok kończysz na miejscu')}${big(`${d.place.r}.`, 300, 'story__big--num')}${text(`miejsce ${where}, na ${d.place.of} ${n$(d.place.of, 'osobę', 'osoby', 'osób')}`)}${BOTTOM}${other.length ? rows(other) : text(`Cel na ${year + 1} jest jasny.`)}` });
    }
    if (d.league.played > d.played) {
      const lh = Math.round(d.league.sec / 3600);
      mid.push({ id: 'liga', v: d.played <= 5 ? 8 : 2, html: `${court(40, 180, -18, 1.5)}${text(`Cała liga w ${year}`)}${big(count(d.league.played), 150, 'story__big--num')}${big(n$(d.league.played, 'mecz', 'mecze', 'meczów'), 54)}${BOTTOM}${rows([['Zawodnicy', d.league.people], ...(lh ? [['Godziny na korcie', lh]] : []), [`Mecze z Tobą`, d.played]])}` });
    }

    const keep = new Set([...mid].sort((a, b) => b.v - a.v).slice(0, MAX_MIDDLE));
    const middle = mid.filter(x => keep.has(x));
    const card = [['Bilans', `${d.won} : ${d.lost}`], d.sec >= 600 && ['Na korcie', h ? `${h} h ${min} min` : `${min} min`], ['Zdobyte punkty', d.points], d.run.length >= 2 && ['Najlepsza seria', `${d.run.length} ${n$(d.run.length, 'wygrana', 'wygrane', 'wygranych')}`],
      d.person && ['Człowiek roku', getPlayerName(d.person.id)], d.place && [{ combined: 'Ranking łączny', singles: 'Ranking singla', doubles: 'Ranking debla' }[d.place.k], `${d.place.r}. miejsce`]].filter(Boolean);
    const title = pick('Twój rok na korcie', 'Rok, w którym latały lotki', 'Lotka w górze przez cały rok');
    const slides = [
      { id: 'start', html: `${court(40, 190, -18, 1.5, 0.3)}${shuttle('story__hero')}${text(escAttr(me.displayName))}${BOTTOM}${big(title.replace('Twój rok na korcie', 'Twój<br>rok na<br>korcie').replace('Rok, w którym latały lotki', 'Rok,<br>w którym<br>latały lotki').replace('Lotka w górze przez cały rok', 'Lotka<br>w górze<br>cały rok'), 80)}${text(`${year}. Dotknij, żeby zacząć.`)}` },
      ...middle,
      { id: 'koniec', html: `${court(190, -40, 0, 1.2, 0.14)}${shuttle('story__mini')}${big(`${escAttr(me.displayName)}<br>${year}`, 50)}${BOTTOM}${rows(card.map(([a, b]) => [a, escAttr(String(b))]))}<div class="story__btns"><button type="button" class="story__btn" data-story="share">Wyślij obrazek</button><button type="button" class="story__btn story__btn--line" data-story="again">Od początku</button><button type="button" class="story__btn story__btn--line" data-story="table">Tabela</button></div>` },
    ];
    // kolory: co roku inny początek; sąsiednie plansze nigdy nie mają tego samego tła
    slides.forEach((x, i) => { [x.bg, x.ink] = COLORS[(i + year - 2026 + COLORS.length * 1000) % COLORS.length]; });
    return { data: d, slides, card, name: me.displayName, year };
  }

  let st = null; // otwarta opowieść

  const fit = el => el.querySelectorAll('[data-fit]').forEach(x => {
    x.style.setProperty('--k', 1);
    const over = x.scrollWidth / x.clientWidth;
    if (over > 1) x.style.setProperty('--k', (1 / over * 0.985).toFixed(3));
  });
  function runCounts(el) {
    if (calm()) return;
    const t0 = performance.now();
    const list = [...el.querySelectorAll('[data-count]')].map(x => [x, Number(x.dataset.count)]);
    const step = t => {
      const k = Math.min(1, (t - t0) / 1000), e = 1 - (1 - k) ** 3;
      list.forEach(([x, n]) => { x.textContent = Math.round(n * e); });
      if (k < 1 && el.isConnected) requestAnimationFrame(step);
    };
    if (list.length) requestAnimationFrame(step);
  }

  function show(i, back = false) {
    if (!st || i < 0) return;
    if (i >= st.slides.length) return;
    const s = st.slides[i], stage = st.root.querySelector('.story__stage');
    const old = stage.querySelector('.story__slide:not(.is-leaving)');
    stage.querySelectorAll('.is-leaving').forEach(x => x.remove());
    const el = document.createElement('section');
    el.className = `story__slide story__slide--${s.id}`;
    el.style.cssText = `--bg:${s.bg};--ink:${s.ink}`;
    el.innerHTML = s.html;
    st.i = i;
    stage.querySelector('.story__slides').appendChild(el);
    fit(el);
    const bar = st.root.querySelector('.story__bar');
    bar.style.color = s.ink;
    const auto = !calm() && i < st.slides.length - 1;
    bar.querySelectorAll('i').forEach((x, k) => { x.className = k < i || (k === i && !auto) ? 'is-done' : k === i ? 'is-now' : ''; });
    st.root.querySelector('.story__close').style.color = s.ink;
    clearTimeout(st.timer);
    st.left = AUTO_MS;
    st.hold = false;
    st.root.classList.remove('is-held');
    if (auto) { st.from = Date.now(); st.timer = setTimeout(() => show(i + 1), AUTO_MS); }
    if (old) {
      old.classList.add('is-leaving');
      old.inert = true;
      if (calm()) old.remove();
      else {
        // lotka leci przez ekran i odsłania za sobą następną planszę
        const w = stage.clientWidth, ht = stage.clientHeight, opt = { duration: 560, easing: 'cubic-bezier(.45,.05,.25,1)' };
        const clip = back ? ['polygon(0 0,0 0,-20% 100%,0 100%)', 'polygon(0 0,125% 0,105% 100%,0 100%)'] : ['polygon(105% 0,105% 0,105% 100%,125% 100%)', 'polygon(0 0,105% 0,105% 100%,-20% 100%)'];
        el.animate({ clipPath: back ? clip : ['polygon(100% 0,100% 0,100% 100%,120% 100%)', 'polygon(-20% 0,100% 0,100% 100%,0% 100%)'] }, opt);
        const fly = st.root.querySelector('.story__fly'), dir = back ? -1 : 1;
        const x = k => (back ? k * (w + 120) - 60 : w + 60 - k * (w + 120));
        fly.style.color = old.style.getPropertyValue('--ink');
        fly.animate([0, 0.5, 1].map(k => ({ opacity: 1, transform: `translate(${x(k)}px, ${ht * (0.56 - 0.9 * k * (1 - k))}px) rotate(${dir * (62 + 56 * k)}deg)` })), opt);
        setTimeout(() => old.remove(), 540);
        sfx('shuttle');
      }
    }
    runCounts(el);
    if (s.cheer) setTimeout(() => { if (st?.i === i) sfx('cheer'); }, 500);
    if (i === st.slides.length - 1) {
      try { localStorage.setItem(seenKey(st.pid, st.year), '1'); } catch (_) {}
      st.finished = true;
      void drawCard(st).then(b => { if (st) st.blob = b; }).catch(() => {}); // gotowy, zanim ktoś dotknie „Wyślij”
    }
  }

  function setHold(on) {
    if (!st || on === st.hold || st.i >= st.slides.length - 1 || calm()) return;
    st.hold = on;
    st.root.classList.toggle('is-held', on);
    clearTimeout(st.timer);
    if (on) st.left = Math.max(600, st.left - (Date.now() - st.from));
    else { st.from = Date.now(); const i = st.i; st.timer = setTimeout(() => show(i + 1), st.left); }
  }

  function open(year, pid = userSession.playerId) {
    if (st) return true;
    const b = build(Number(pid), Number(year));
    if (!b) return false;
    const root = document.createElement('div');
    root.id = 'story-root';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', `Twój rok na korcie ${year}`);
    root.innerHTML = `<div class="story__stage"><div class="story__slides" aria-live="polite"></div>${shuttle('story__fly')}<div class="story__bar" aria-hidden="true">${b.slides.map(() => '<i></i>').join('')}</div>
      <button type="button" class="story__close" data-action="story-close" aria-label="Zamknij"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`;
    document.body.appendChild(root);
    document.documentElement.classList.add('has-story');
    st = { ...b, root, pid: Number(pid), year: Number(year), i: 0, focus: document.activeElement };
    let down = null;
    root.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; down = { at: Date.now(), x: e.clientX, y: e.clientY }; setHold(true); });
    root.addEventListener('pointercancel', () => { down = null; setHold(false); });
    root.addEventListener('pointerup', e => {
      if (!down) return;
      const { at, x } = down, dx = e.clientX - x;
      down = null;
      setHold(false);
      if (Math.abs(dx) > 50) { show(st.i + (dx < 0 ? 1 : -1), dx > 0); return; }
      if (Date.now() - at > 350) return; // przytrzymanie = pauza
      const r = root.querySelector('.story__stage').getBoundingClientRect();
      if ((e.clientX - r.left) / r.width < 0.3) show(st.i - 1, true); else show(st.i + 1);
    });
    root.addEventListener('click', e => {
      e.stopPropagation();
      if (e.target.closest('[data-action="story-close"]')) { close(); return; }
      const a = e.target.closest('[data-story]')?.dataset.story;
      if (a === 'again') show(0, true);
      else if (a === 'table') { const y = st.year, p = st.pid; close(); openTable(y, p); } else if (a === 'share') void share();
    });
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onSize);
    document.addEventListener('visibilitychange', onHide);
    show(0);
    root.tabIndex = -1;
    root.focus({ preventScroll: true });
    scheduleNavGuardSync();
    return true;
  }
  const onSize = () => { const el = st?.root.querySelector('.story__slide:not(.is-leaving)'); if (el) fit(el); };
  const onHide = () => setHold(document.hidden);
  function onKey(e) {
    if (!st || document.querySelector('.app-confirm')) return;
    const k = e.key, onBtn = e.target.closest?.('#story-root button');
    if (k === 'Escape') close();
    else if (k === 'ArrowRight' || (!onBtn && (k === ' ' || k === 'Enter'))) { if (st.i === st.slides.length - 1) return; show(st.i + 1); } else if (k === 'ArrowLeft') show(st.i - 1, true);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function close() {
    if (!st) return;
    const { root, timer, focus } = st;
    clearTimeout(timer);
    st = null;
    root.remove();
    document.documentElement.classList.remove('has-story');
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onSize);
    document.removeEventListener('visibilitychange', onHide);
    render();
    if (focus?.isConnected) focus.focus({ preventScroll: true });
    scheduleNavGuardSync();
  }
  function openTable(year, pid) {
    currentTab = 'stats';
    openMatchId = null;
    openPlannedSessionId = null;
    profileOpen = false;
    if (statsSubView === 'h2h') resetH2HView();
    statsSubView = 'month';
    monthSummaryMeta = { year: String(year), playerId: pid };
    render();
    window.scrollTo(0, 0);
  }

  /** Obrazek 1080 × 1920 do wysłania. */
  async function drawCard({ slides, card, name, year }) {
    const { bg, ink } = slides[slides.length - 1];
    try { await document.fonts.load('900 80px "Inter Display"', 'ąęłŻ1'); } catch (_) {}
    const c = document.createElement('canvas'), W = c.width = 1080, H = c.height = 1920, x = c.getContext('2d');
    const F = '"Inter Display", system-ui, sans-serif', size = (t, want, max) => { let s = want; do { x.font = `900 ${s}px ${F}`; } while (x.measureText(t).width > max && (s -= 4) > 30); };
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    x.save(); x.translate(560, -90); x.scale(3.5, 3.5); x.strokeStyle = ink; x.globalAlpha = 0.13; x.lineWidth = 5; x.stroke(new Path2D(COURT)); x.restore();
    x.save(); x.translate(880, 560); x.rotate(3.5); x.scale(2.7, 2.7); x.fillStyle = ink; x.fill(new Path2D(SHUTTLE[0])); x.strokeStyle = 'rgba(0,0,0,.22)'; x.lineWidth = 3; x.stroke(new Path2D(SHUTTLE[1])); x.fillStyle = '#ff5a3c'; x.fill(new Path2D(SHUTTLE[2])); x.restore();
    x.fillStyle = ink; x.textBaseline = 'alphabetic';
    x.letterSpacing = '-5px';
    size(name, 170, 900); x.fillText(name, 84, 270);
    x.font = `900 170px ${F}`; x.fillText(String(year), 84, 430);
    x.letterSpacing = '0px';
    const row = 156, top = H - 170 - row * card.length;
    card.forEach(([a, b], i) => {
      const y = top + i * row;
      x.fillRect(90, y, W - 180, 5);
      x.textAlign = 'left'; x.font = '600 46px system-ui, sans-serif'; x.fillText(a, 90, y + 100);
      const room = W - 180 - x.measureText(a).width - 40;
      x.textAlign = 'right'; size(String(b), 78, room); x.fillText(String(b), W - 90, y + 104); x.textAlign = 'left';
    });
    x.font = '600 38px system-ui, sans-serif'; x.fillText('Badminton App', 90, H - 84);
    return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('blob'))), 'image/png'));
  }
  async function share() {
    try {
      const shot = { blob: st.blob || await drawCard(st), name: `badminton-${st.year}.png` };
      if (navigator.canShare?.({ files: [new File([shot.blob], shot.name, { type: 'image/png' })] })) await shareShots([shot]);
      else { await saveShotToDevice(shot.blob, shot.name); showToast('Obrazek zapisany', 'success'); }
    } catch (_) { showToast('Nie udało się przygotować obrazka', 'error'); }
  }

  /** Baner: do pierwszego obejrzenia także na liście meczów, potem już tylko w Statystykach. */
  function banner(place) {
    const year = activeYear(), pid = userSession.playerId;
    if (!year || !userSession.loggedIn || pid == null || isSpectatorReadOnly() || getSessionRole() !== 'player') return '';
    const done = seen(pid, year);
    if ((done && place !== 'stats') || !yearMatches(year).some(m => playerSideInMatch(pid, m))) return '';
    return `<button type="button" class="story-banner" data-action="story-open" data-year="${year}">${court(150, -210, 62, 1.2, 0.22)}${shuttle('story-banner__shuttle')}<span class="story-banner__kick">${year}</span><strong>Twój rok na korcie</strong><span class="story-banner__go">${done ? 'Obejrzyj jeszcze raz' : 'Obejrzyj'}</span></button>`;
  }
  document.addEventListener('click', e => {
    const b = e.target.closest?.('[data-action="story-open"]');
    if (b) open(Number(b.dataset.year));
  });

  return { open, close, banner, build, activeYear, isOpen: () => !!st, _card: () => drawCard(st), _show: show };
})();
