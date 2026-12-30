// Só avisa quando falta internet. Não guarda tela, documento nem resposta da Central no aparelho.
addEventListener('install', () => skipWaiting());
addEventListener('activate', e => e.waitUntil(clients.claim()));
const OFFLINE = '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Central Jurídica</title><body><h1>Sem internet</h1><p>A Central precisa de conexão. Confira a internet e abra de novo.</p><p><a href="/">Tentar de novo</a></p></body></html>';
addEventListener('fetch', e => { if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }))); });
