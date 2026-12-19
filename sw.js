/* Casca estática do aplicativo. Não guarda registros de saúde. */
/*
 * SEG-07 (NP-AUD-044) — o que este cache pode guardar, e nada mais:
 * 1. PRECACHE: a lista de arquivos do build, gravada pelo scripts/casca.mjs (telas, estilos, letras, ícones, manifesto);
 * 2. arquivos com marca de versão no nome (assets/nome-XXXXXXXX.js/.css/.woff2), que nunca mudam de conteúdo;
 * 3. a página do app (index.html), para abrir sem internet; outras páginas do mesmo escopo, só com o próprio endereço;
 * 4. a versão anterior desta mesma instalação, para a tela já aberta achar as partes antigas.
 * Nada de registro de saúde, nada de resposta de outro site e nada fora do escopo desta instalação.
 */
const PRECACHE = ["assets/index-1_iny9zI.js","assets/index-DBvt9iyv.css","assets/inter-latin-400-C38fXH4l.woff2","assets/inter-latin-600-LgqL8muc.woff2","assets/inter-latin-700-Yt3aPRUw.woff2","assets/inter-latin-800-BYj_oED-.woff2","assets/pdf-DnloWjiT.js","assets/pdf.worker.min-TdemV1K0.js","icons/apple-touch-icon.png","icons/icon-192.png","icons/icon-512.png","icons/icon.svg","icons/maskable-512.png","index.html","manifest.webmanifest","privacidade.html"]
const BUILD_MARK = "077de2f"

function hash(value) {
  let h = 5381
  for (let i = 0; i < value.length; i += 1) h = Math.imul(h, 33) ^ value.charCodeAt(i)
  return (h >>> 0).toString(16)
}

// SEG-02 (NP-AUD-028): o nome do cache leva o endereço da instalação. Versão de teste (/beta/) e versão final, no mesmo
// site, não apagam o cache uma da outra.
const SCOPE_CACHES = `nutripen-casca-${hash(self.registration.scope)}-`
const SHELL = `${SCOPE_CACHES}${hash(`${PRECACHE.join('\n')}\n${BUILD_MARK}`)}`
// SEG-05 (DUET-007): fora da lista do build, só entram arquivos com marca de versão no nome (assets/nome-XXXXXXXX.js),
// que nunca mudam de conteúdo. Um arquivo publicado por engano e depois removido não fica preso no cache.
const HASHED = /^assets\/[^/]+-[A-Za-z0-9_-]{8}\.(?:js|css|woff2)$/

function relativePath(url) {
  const scopePath = new URL(self.registration.scope).pathname
  if (url.origin !== self.location.origin || !url.pathname.startsWith(scopePath)) return ''
  const rel = decodeURIComponent(url.pathname.slice(scopePath.length))
  if (rel === '' || rel === 'index.html') return 'index.html'
  if (rel.includes('..') || rel.startsWith('/')) return ''
  return rel
}

function shellAsset(url) {
  if (url.search) return false
  const rel = relativePath(url)
  if (!rel || rel === 'sw.js' || rel.startsWith('nutripen-')) return false
  return PRECACHE.includes(rel) || HASHED.test(rel)
}

/** Procura no cache da versão anterior desta mesma instalação (SEG-02). */
async function previousShell(request) {
  for (const key of (await caches.keys()).filter((name) => name.startsWith(SCOPE_CACHES) && name !== SHELL)) {
    const hit = await (await caches.open(key)).match(request)
    if (hit) return hit
  }
  return undefined
}

async function storeShell(request, response) {
  if (!response.ok || response.type !== 'basic') return
  const cache = await caches.open(SHELL)
  await cache.put(request, response.clone())
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    if (PRECACHE.length) {
      const cache = await caches.open(SHELL)
      await cache.addAll(PRECACHE.map((path) => new URL(path, self.registration.scope).href))
    }
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // SEG-02 (NP-AUD-028): guarda a versão anterior desta instalação. Uma tela já aberta na versão antiga ainda acha as
    // partes que carrega depois (a leitura de PDF, por exemplo), que o site já trocou. As demais saem.
    const keys = await caches.keys()
    const older = keys.filter((key) => key.startsWith(SCOPE_CACHES) && key !== SHELL)
    const legacy = keys.filter((key) => key.startsWith('nutripen-casca-') && !key.startsWith(SCOPE_CACHES) && /^nutripen-casca-[0-9a-f]+$/.test(key))
    await Promise.all([...older.slice(0, -1), ...legacy].map((key) => caches.delete(key)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  const navigation = request.mode === 'navigate'
  if (!navigation && !shellAsset(url)) return
  event.respondWith((async () => {
    const cache = await caches.open(SHELL)
    if (navigation) {
      try {
        const fresh = await fetch(request)
        // SEG-01 (NP-AUD-027): só a página do app (a raiz do escopo ou index.html) vira a cópia de reserva "index.html".
        // Outras páginas (a política, por exemplo) ficam guardadas só com o próprio endereço.
        if (fresh.ok && fresh.type === 'basic' && url.href.startsWith(self.registration.scope)) {
          await cache.put(request, fresh.clone())
          const scopePath = new URL(self.registration.scope).pathname
          if (url.pathname === scopePath || url.pathname === scopePath + 'index.html') {
            await cache.put(new URL('index.html', self.registration.scope).href, fresh.clone())
          }
        }
        return fresh
      } catch {
        return (await cache.match(request))
          || (await cache.match(new URL('index.html', self.registration.scope).href))
          || Response.error()
      }
    }
    const cached = await cache.match(request) || await previousShell(request)
    if (cached) return cached
    const fresh = await fetch(request)
    await storeShell(request, fresh)
    return fresh
  })())
})
