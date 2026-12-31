const CACHE = 'badminton-stats-v533';
/* v527: pliki z numerem wersji mają tu ten sam adres co w index.html, więc instalacja bierze je z pamięci przeglądarki,
   zamiast pobierać drugi raz. Nagrania zmieniają się rzadko: mają własny numer (`SOUNDS` = `?v=` przy sound-data.js w index.html)
   i osobną pamięć, która przetrwa aktualizacje. */
const VER = CACHE.split('-v')[1];
const SOUNDS = './js/sound-data.js?v=s523';
const SOUND_CACHE = 'badminton-sounds-v1';

const ASSETS = [
  './',
  './index.html',
  './favicon.ico',
  `./css/styles.css?v=${VER}`,
  `./css/desk.css?v=${VER}`,
  `./js/config.js?v=${VER}`,
  `./js/cloud.js?v=${VER}`,
  `./js/push.js?v=${VER}`,
  `./js/sounds.js?v=${VER}`,
  `./js/pilot.js?v=${VER}`,
  `./js/tv.js?v=${VER}`,
  `./js/scan.js?v=${VER}`,
  `./js/screen.js?v=${VER}`,
  `./js/live.js?v=${VER}`,
  `./js/fan.js?v=${VER}`,
  `./js/desk.js?v=${VER}`,
  `./js/logo.js?v=${VER}`,
  `./js/app.js?v=${VER}`,
  './js/vendor/html-to-image.js',
  './js/vendor/qrcode.js',
  './manifest.json',
  './icons/icon-16.png',
  './icons/icon-32.png',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/badge-96.png',
  './icons/logo-mark.png',
  './icons/logo-hero.png',
  './icons/invite-banner.svg',
  './icons/fingerprint.svg',
  './icons/shuttlecock.svg',
  './icons/whistle.png',
  './sounds/badminton-powiadomienie.mp3',
  './fonts/cascadia-mono-400.woff2',
  './fonts/cascadia-mono-500.woff2',
  './fonts/cascadia-mono-600.woff2',
];

const NETWORK_FIRST = /\.(?:js|css|html)$|\/badminton-stats\/?$/;

// v319: zdjęcia z Supabase Storage — nazwa = hash zawartości, plik nigdy się nie zmienia.
// Osobna pamięć, która przetrwa aktualizacje aplikacji (nie jest kasowana w 'activate').
const AVATAR_CACHE = 'badminton-avatars-v1';
const AVATAR_URL = /\/storage\/v1\/object\/public\/avatars\//;

self.addEventListener('install', e => {
  e.waitUntil(Promise.all([
    caches.open(CACHE).then(c => c.addAll(ASSETS)),
    caches.open(SOUND_CACHE).then(async c => { if (!await c.match(SOUNDS)) await c.add(SOUNDS); }).catch(() => {}), // bez dźwięków aplikacja i tak działa
  ]));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE && k !== AVATAR_CACHE && k !== SOUND_CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', e => {
  if (e.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

// v426: reakcje jak w aplikacji (smutna wiadomość → smutek / przytulas)
const REACT_ACTION_TITLES = { heart: '❤️ Serduszko', clap: '👏 Brawa', sad: '😢 Smutno mi', hug: '🤗 Trzymaj się' };
function notifReactActions(data) {
  const t = String(data.notifType || '');
  if (!t.startsWith('personal_') || ['personal_heart', 'personal_sent', 'personal_reaction', 'personal_kin_ask', 'personal_kin_added'].includes(t)) return [];
  const kinds = Array.isArray(data.reacts) && data.reacts.length ? data.reacts
    : ['personal_match_lost', 'personal_set_lost'].includes(t) ? ['sad', 'hug'] : ['heart', 'clap'];
  return kinds.filter(k => REACT_ACTION_TITLES[k]).map(k => ({ action: k, title: REACT_ACTION_TITLES[k] }));
}

function notifIconFor() {
  // v426: zawsze ikona aplikacji (bez kolorowych)
  return 'icons/icon-192.png';
}

/** Adres github.io jest wspólny z Pompkami, więc liczą się tylko okna z naszego katalogu. */
function isAppVisible() {
  return clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then(list => list.some(c => c.visibilityState === 'visible' && c.url.startsWith(self.registration.scope)))
    .catch(() => false);
}

self.addEventListener('push', event => {
  let payload = { title: 'Badminton App', body: '', data: {} };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch (_) {}
  const data = payload.data || {};
  const notifId = data.notifId;
  const tag = data.tag || (notifId != null ? `plan-notif-${notifId}` : 'badminton-push');
  // v528: gdy aplikacja jest na ekranie, gra ona sama, a powiadomienie przychodzi po cichu
  event.waitUntil(isAppVisible().then(quiet =>
    self.registration.showNotification(payload.title || 'Badminton App', {
      body: payload.body || '',
      icon: notifIconFor(data.notifType),
      badge: 'icons/badge-96.png', // v426: biała sylwetka lotki na pasku stanu (Android)
      tag,
      data,
      // v380: odpowiedź serduszkiem prosto z powiadomienia „koniec na dziś”
      // v382: reakcje bliskiej osoby na każde powiadomienie osobiste
      actions: notifReactActions(data),
      silent: quiet,
    }),
  ));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const data = event.notification.data || {};
  let url = new URL('./', self.location).href;
  if (data.url) url = data.url;
  else if (data.planToken) url = new URL(`./?plan=${encodeURIComponent(data.planToken)}`, self.location).href;
  else if (data.matchId) url = new URL(`./?match=${data.matchId}`, self.location).href;
  if (['heart', 'clap', 'sad', 'hug'].includes(event.action) && data.notifId) {
    const heartUrl = new URL(`./?notif=${data.notifId}&react=${event.action}`, self.location).href;
    event.waitUntil(
      clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
        const client = list.find(c => 'focus' in c);
        if (client) {
          client.postMessage({ type: 'react-notif', notifId: data.notifId, react: event.action });
          return client.focus();
        }
        if (clients.openWindow) return clients.openWindow(heartUrl);
      }),
    );
    return;
  }
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const client of list) {
        if ('focus' in client) {
          // v375: otwarta aplikacja przechodzi sama do zdarzenia, bez przeładowania
          if (data.notifId) {
            client.postMessage({ type: 'open-notif', notifId: data.notifId });
            return client.focus();
          }
          client.focus();
          if ('navigate' in client) return client.navigate(url);
          return;
        }
      }
      if (clients.openWindow) return clients.openWindow(url);
    }),
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const path = new URL(e.request.url).pathname;

  if (AVATAR_URL.test(path)) {
    e.respondWith(
      caches.open(AVATAR_CACHE).then(cache =>
        // v411: zrzut ekranu prosi o kopię z CORS — „nieprzezroczysta” z pamięci by mu nie wystarczyła
        cache.match(e.request).then(cached => (cached && !(cached.type === 'opaque' && e.request.mode === 'cors') ? cached : null) || fetch(e.request).then(res => {
          if (res.ok || res.type === 'opaque') cache.put(e.request, res.clone());
          return res;
        })),
      ),
    );
    return;
  }

  if (path.endsWith('/js/sound-data.js')) {
    e.respondWith(caches.open(SOUND_CACHE).then(async cache => {
      const had = await cache.match(e.request);
      if (had) return had;
      const res = await fetch(e.request).catch(() => null);
      if (!res) return await cache.match(e.request, { ignoreSearch: true }) || Response.error();
      if (res.ok) { for (const k of await cache.keys()) await cache.delete(k); await cache.put(e.request, res.clone()); }
      return res;
    }));
    return;
  }

  if (NETWORK_FIRST.test(path)) {
    // v482: przy otwarciu strony zawsze pytamy serwer o nowszą wersję; inaczej przeglądarka mogła do 10 minut pokazywać starą
    e.respondWith(
      (e.request.mode === 'navigate' ? fetch(e.request, { cache: 'no-cache' }) : fetch(e.request))
        .then(res => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then(cache => cache.put(e.request, copy));
          }
          return res;
        })
        .catch(() => caches.match(e.request, { ignoreSearch: e.request.mode === 'navigate' }).then(x => x || caches.match(e.request, { ignoreSearch: true })))
    );
    return;
  }

  e.respondWith(
    caches.match(e.request).then(cached => cached || fetch(e.request))
  );
});
