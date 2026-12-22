const CACHE = 'badminton-stats-v414';

const ASSETS = [
  './',
  './index.html',
  './favicon.ico',
  './css/styles.css',
  './js/config.js',
  './js/cloud.js',
  './js/push.js',
  './js/app.js',
  './js/vendor/html-to-image.js',
  './manifest.json',
  './icons/icon-16.png',
  './icons/icon-32.png',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/notif-pink.png',
  './icons/notif-gold.png',
  './icons/notif-violet.png',
  './icons/notif-blue.png',
  './icons/logo-mark.png',
  './icons/logo-hero.png',
  './icons/invite-banner.svg',
  './icons/fingerprint.svg',
  './icons/shuttlecock.svg',
  './icons/whistle.png',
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
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE && k !== AVATAR_CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', e => {
  if (e.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

// v411: kolor ikony powiadomienia jak w centrum powiadomień (tekstu push nie da się pokolorować)
function notifIconFor(type) {
  const t = String(type || '');
  if (t.startsWith('personal_')) return 'icons/notif-pink.png';
  if (['match_finished_won', 'achievement', 'win_streak', 'rank_up'].includes(t)) return 'icons/notif-gold.png';
  if (t === 'bug_report') return 'icons/notif-violet.png';
  if (t === 'monthly_summary' || t === 'yearly_summary') return 'icons/notif-blue.png';
  return 'icons/icon-192.png';
}

self.addEventListener('push', event => {
  let payload = { title: 'Badminton App', body: '', data: {} };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch (_) {}
  const data = payload.data || {};
  const notifId = data.notifId;
  const tag = data.tag || (notifId != null ? `plan-notif-${notifId}` : 'badminton-push');
  event.waitUntil(
    self.registration.showNotification(payload.title || 'Badminton App', {
      body: payload.body || '',
      icon: notifIconFor(data.notifType),
      badge: 'icons/icon-192.png',
      tag,
      data,
      // v380: odpowiedź serduszkiem prosto z powiadomienia „koniec na dziś”
      // v382: reakcje bliskiej osoby na każde powiadomienie osobiste
      actions: !String(data.notifType || '').startsWith('personal_') || ['personal_heart', 'personal_sent', 'personal_reaction'].includes(data.notifType) ? []
        : ['personal_match_lost', 'personal_set_lost'].includes(data.notifType)
          ? [{ action: 'sad', title: '😢 Smutno mi' }, { action: 'hug', title: '🤗 Trzymaj się' }]
          : [{ action: 'heart', title: '❤️ Serduszko' }, { action: 'clap', title: '👏 Brawa' }],
    }),
  );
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

  if (NETWORK_FIRST.test(path)) {
    e.respondWith(
      fetch(e.request)
        .then(res => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then(cache => cache.put(e.request, copy));
          }
          return res;
        })
        .catch(() => caches.match(e.request, { ignoreSearch: e.request.mode === 'navigate' }))
    );
    return;
  }

  e.respondWith(
    caches.match(e.request).then(cached => cached || fetch(e.request))
  );
});
