/* ==========================================================
   sw.js — Service Worker do Desafio dos 200 Dias

   Faz 3 coisas:
   1) Funcionamento OFFLINE (cache dos arquivos do app).
   2) Exibir notificações (showNotification) e tratar o clique nelas.
   3) Verificar o lembrete diário via "periodicsync" (Chromium instalado)
      e já deixa pronto o evento "push" para o futuro (app nativo / servidor).

   >>> AO PUBLICAR UMA NOVA VERSÃO: mude VERSION abaixo. Isso renova o cache.
   >>> Se renomear/adicionar arquivos, atualize a lista ASSETS.
   ========================================================== */

const VERSION = 'v2';
const CACHE = `desafio200-static-${VERSION}`;
const CONFIG_CACHE = 'desafio200-config'; // guarda horário do lembrete (SW não lê localStorage)
const CONFIG_URL = new URL('__reminder-config.json', self.registration.scope).href;

const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './js/app.js',
  './js/storage.js',
  './js/notifications.js',
  // ÍCONES — se trocar nomes/tamanhos, atualize aqui também:
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

/* ---------- Instalação: pré-cache ---------- */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

/* ---------- Ativação: limpa caches antigos ---------- */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((k) => k.startsWith('desafio200-static-') && k !== CACHE)
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

/* ---------- Fetch: cache primeiro, atualiza em segundo plano ---------- */
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.href === CONFIG_URL) return;

  // Navegação (abrir o app): serve o index.html em cache.
  const key = req.mode === 'navigate' ? './index.html' : req;

  event.respondWith(
    caches.match(key).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(key, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});

/* ---------- Configuração do lembrete (enviada pela página) ---------- */
const pad = (n) => String(n).padStart(2, '0');
const todayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

async function readConfig() {
  const cache = await caches.open(CONFIG_CACHE);
  const res = await cache.match(CONFIG_URL);
  return res ? res.json() : null;
}
async function writeConfig(cfg) {
  const cache = await caches.open(CONFIG_CACHE);
  await cache.put(CONFIG_URL, new Response(JSON.stringify(cfg), { headers: { 'Content-Type': 'application/json' } }));
}

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SYNC_SETTINGS') {
    event.waitUntil(writeConfig({ settings: event.data.settings, body: event.data.body }));
  }
});

/* ---------- Notificação ---------- */
function notify(body) {
  return self.registration.showNotification('Desafio dos 200 Dias', {
    body: body || 'Hora de guardar o dinheiro de hoje!',
    icon: 'icons/icon-192.png',   // ÍCONE da notificação (colorido)
    badge: 'icons/icon-192.png',  // ícone pequeno da barra de status (Android prefere monocromático)
    tag: 'daily-reminder',        // substitui a anterior em vez de empilhar
    data: { url: './' },
  });
}

async function checkReminder() {
  const cfg = await readConfig();
  const s = cfg?.settings;
  if (!s?.reminderEnabled) return;

  const now = new Date();
  if (`${pad(now.getHours())}:${pad(now.getMinutes())}` < s.reminderTime) return;
  if (s.lastNotified === todayKey(now)) return;

  try {
    await notify(cfg.body);
    s.lastNotified = todayKey(now);
    await writeConfig(cfg);
  } catch (err) {
    console.warn('Não foi possível notificar (permissão?)', err);
  }
}

// Disparado pelo navegador (Chrome/Edge no Android com app instalado). Horário aproximado.
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'daily-reminder') event.waitUntil(checkReminder());
});

// PREPARADO PARA O FUTURO: notificações por servidor (Web Push / FCM).
// Não é usado hoje (não há backend), mas já mostra o payload se um dia houver.
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data?.json() ?? {}; } catch { /* payload não era JSON */ }
  event.waitUntil(notify(data.body));
});

// Toque na notificação: foca o app se já estiver aberto, senão abre.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || './', self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url.startsWith(self.registration.scope));
      return open ? open.focus() : self.clients.openWindow(target);
    })
  );
});
