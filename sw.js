/*
 * Ember · service worker. Sta nella stessa cartella di index.html: permette di aprire l'app
 * anche in modalità aereo. Il modello offline non passa da qui (lo gestisce WebLLM).
 */
const SHELL = 'ember-shell-v2';
const LIB = 'ember-runtime-v1';
const npm = 'https://cdn.jsdelivr.net/npm/';
const firebase = 'https://www.gstatic.com/firebasejs/11.10.0/firebase-';
const FILES = [
  npm + '@highlightjs/cdn-assets@11.11.1/highlight.min.js',
  npm + '@highlightjs/cdn-assets@11.11.1/styles/github-dark.min.css',
  npm + 'marked@15.0.12/marked.min.js',
  npm + 'dompurify@3.2.6/dist/purify.min.js',
  npm + 'lucide@0.469.0/dist/umd/lucide.min.js',
  npm + 'pdfjs-dist@5.4.624/legacy/build/pdf.min.mjs',
  npm + 'pdfjs-dist@5.4.624/legacy/build/pdf.worker.min.mjs',
  npm + 'html2pdf.js@0.14.0/dist/html2pdf.bundle.min.js',
  firebase + 'app.js', firebase + 'auth.js', firebase + 'firestore.js'
];
const CDN = /^https:\/\/(cdn\.jsdelivr\.net|esm\.run|fonts\.googleapis\.com|fonts\.gstatic\.com|www\.gstatic\.com\/firebasejs)\//;

self.addEventListener('install', (e) => e.waitUntil((async () => {
  const shell = await caches.open(SHELL);
  await shell.add(new Request('./', { cache: 'reload' }));
  const lib = await caches.open(LIB);
  await Promise.allSettled(FILES.map(async (u) => (await lib.match(u)) || lib.add(u)));
  await self.skipWaiting();
})()));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const name of await caches.keys()) {
    if (name.startsWith('ember-') && name !== SHELL && name !== LIB) await caches.delete(name);
  }
  await self.clients.claim();
})()));

// La pagina: prima la rete (così gli aggiornamenti arrivano), se manca la copia salvata
async function page(request) {
  const cache = await caches.open(SHELL);
  const saved = await cache.match('./', { ignoreSearch: true });
  const online = fetch(request).then((res) => {
    if (res.ok) cache.put('./', res.clone());
    return res;
  });
  if (!saved) return online;
  return Promise.race([
    online.then((res) => (res.ok ? res : saved), () => saved),
    new Promise((ok) => setTimeout(() => ok(saved), 3500))
  ]);
}

// Librerie e font hanno indirizzi con la versione: prima la copia salvata
async function library(request) {
  const cache = await caches.open(LIB);
  const hit = await cache.match(request.url, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request.url, res.clone());
  return res;
}

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const root = new URL(self.registration.scope).pathname;
  if (request.mode === 'navigate' && url.origin === location.origin && (url.pathname === root || url.pathname === root + 'index.html')) e.respondWith(page(request));
  else if (CDN.test(request.url)) e.respondWith(library(request));
  // OpenRouter, PC, Firebase e Hugging Face non vengono toccati
});

// Tocco sulla notifica: torna su Ember e apre la chat
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!open) return self.clients.openWindow('./?chat=' + encodeURIComponent(e.notification.data?.chatId || ''));
    await open.focus();
    open.postMessage({ openChat: e.notification.data?.chatId });
  })());
});

// Notifica inviata dal PC (server.py) quando la risposta è pronta
self.addEventListener('push', (e) => {
  const d = e.data?.json() || {};
  e.waitUntil(self.registration.showNotification(d.title || 'EmberAI', { body: d.body || 'Risposta pronta', tag: d.chatId, data: { chatId: d.chatId } }));
});
