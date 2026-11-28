# V3.4 — Etapa 3 — Slice 1 — Auditoría de caché, PWA y actualizaciones

**Rama:** `feat/v1-s03-api-foundation` · **HEAD inicial:** `84e9f2e` · **Fecha:** 2026-11-28
**Alcance:** web (`apps/web`), scanner (`apps/scanner`), API (`apps/api`), Nginx documentado, service workers.
**Cierre de la etapa:** [`V3_4_E3_CACHE_PWA_UPDATES_CLOSING.md`](./V3_4_E3_CACHE_PWA_UPDATES_CLOSING.md)

Este documento es solo auditoría (Slice 1): qué capas existen, qué está confirmado como causa de contenido viejo,
qué es probable y cómo se corrige. No cambia código.

---

## 1. Mapa de capas de caché (estado real a `84e9f2e`)

| Capa | Dónde | Estado actual | ¿Puede servir contenido viejo? |
|------|-------|---------------|--------------------------------|
| **Caché HTTP del navegador (HTML)** | `next.config.js` `headers()` + `(public)/layout.tsx` `force-dynamic` (hotfix V3.2) | Público: HTML dinámico `private, no-cache, no-store`. Portales (`○` estáticos): Next sirve `s-maxage=31536000` (el navegador lo ignora; revalida por ETag) | No para público. Portales: no (shell cliente, datos por API) |
| **Caché HTTP del navegador (API)** | `apps/api/src/main.ts` | **Sin `Cache-Control`**, sin `Last-Modified`, `ETag` débil de Express (verificado con `curl -I` local) | No hay frescura heurística sin `Last-Modified`; el navegador revalida. **Pero no hay política explícita**: un proxy/CDN futuro podría almacenar respuestas sin `private` |
| **Next.js Data Cache** (`fetch` server con `next.revalidate`) | Layouts de fichas (`events`, `rentals`, `excursiones`, `gastronomicos`, `hoteles`, `producers`, `descuentos`) → solo `generateMetadata` + JSON-LD; `lib/legal/fetch-public-legal-document.ts`; `app/sitemap.ts` | `revalidate: 60` = stale-while-revalidate, persistido en `.next/cache/fetch-cache` | **Sí (confirmado)** — ver §2 C1/C2 |
| **Full Route Cache** | Rutas `○`/`●` del build | Público forzado a dinámico (V3.2). `/sitemap.xml` estático con ISR 60 s. `/legal/[slug]` figura `●` pero no se prerenderiza (el layout `(public)` fuerza dinámico) | Sitemap: sí (C2). Público: no |
| **Router Cache del cliente** (App Router) | Next 15.5 por defecto (`staleTimes.dynamic = 0`) | Rutas dinámicas no se reutilizan salvo back/forward; si el `buildId` del servidor cambia, Next hace navegación completa (`fetch-server-response.js`: `getAppBuildId() !== response.b → doMpaNavigation`) | Solo en pestañas que **no navegan** (C4) |
| **Caché de consultas (TanStack Query v5)** | `app/providers.tsx` | Global `staleTime: 30 s`, `refetchOnWindowFocus: false`, `gcTime` 5 min por defecto. Mapa gastro: `staleTime: 5 min`, sin refetch al foco. Sin `MutationCache` global | **Sí (confirmado)** — C3, C5, C6 |
| **Service workers** | Web: `public/push-sw.js` (solo `push`/`notificationclick`, sin `fetch`). Scanner: **ninguno** | Ningún SW intercepta requests ni cachea assets | **No** (no existe caché de SW que limpiar) |
| **Assets estáticos** | `/_next/static/*` con hash; `public/*` con `max-age=0`; imágenes GCS `public, max-age=31536000, immutable` con nombre UUID por subida (`upload-paths.ts`) | Correcto | No |
| **Next image optimizer** | `/_next/image` (GCS remoto) | URL nueva por subida → clave nueva | No |
| **Nginx / CDN** | `docs/deploy/DONWEB_PRODUCTION_RUNBOOK.md` (server blocks web/API/scanner) | Proxy simple a 3000/3001/3002; **sin `proxy_cache`, sin `expires`, sin CDN** documentado | No según la documentación. **Probable pendiente:** verificar en el VPS real (`curl -I`) |
| **API en memoria** | `apps/api/src/public/*`, `common/*` | Sin caché de respuestas (solo Georef/geo y tokens Getnet, ajenos a contenido) | No |
| **Cookies / sesión** | NextAuth (`SessionProvider refetchOnWindowFocus={false}`) | El token vive en la sesión; las respuestas varían por rol (preview de categorías «comingSoon») | Mezcla de identidades en memoria (C6) |

## 2. Causas confirmadas

**C1 — Data Cache de metadata de fichas (stale-while-revalidate persistente).**
`generateMetadata` y el JSON-LD de 7 fichas usan `fetch(..., { next: { revalidate: 60 } })`. Next sirve el valor
cacheado y revalida en segundo plano: después de editar un título/imagen, **la primera visita posterior a los 60 s
sigue recibiendo el valor viejo** (título de pestaña, Open Graph de WhatsApp, JSON-LD). Si nadie visita la ficha,
el valor viejo queda indefinidamente en disco. El cuerpo visible de la ficha **no** depende de esto (es cliente).

**C2 — `.next/cache/fetch-cache` sobrevive a los builds (y el sitemap se arma con datos viejos).**
Verificado localmente: el build de hoy reutilizó entradas del **10/06/2026** para el sitemap (5 URLs
`/public/events?category=…` y `/public/producers`). El `sitemap.xml` generado contiene una productora tomada de esa
caché vieja. El runbook de producción ejecuta `pnpm --filter web run build` sin limpiar `.next/cache`, así que en
producción ocurre lo mismo entre deploys.

**C3 — Las vistas públicas montadas nunca se refrescan solas.**
`refetchOnWindowFocus: false` global. Una pestaña móvil o una PWA instalada que vuelve del segundo plano muestra los
carruseles/fichas/mapa tal como estaban cuando se abrieron, sin límite de tiempo, hasta que el usuario navega.
Esto explica el síntoma «tengo que recargar / abrir incógnito»: en mobile la pestaña se restaura desde memoria,
no se vuelve a pedir nada. Recargar lo «arregla» porque la caché de TanStack vive solo en memoria.

**C4 — Código viejo en pestañas y PWAs que no navegan.**
Sin SW, cada carga trae HTML nuevo. Pero una pestaña que queda abierta en una sola pantalla conserva el JS del
build anterior hasta recargar; los chunks lazy (p. ej. el mapa) ya no existen tras un build limpio → error de
carga. Next solo corrige al navegar (MPA por `buildId`). No existe detección ni aviso de versión.

**C5 — Las mutaciones no invalidan las consultas públicas.**
Las mutaciones de ADMIN/GASTRO/PRODUCER invalidan sus propias claves (`['admin', …]`, `['gastro', …]`), nunca
`['home']`, `['categoryLanding']`, `['public', …]`, `['events']`, `['event', …]`. Quien edita y va a la vista
pública en la misma pestaña ve lo cacheado hasta 30 s (5 min en el mapa).

**C6 — Cambio de identidad sin limpiar la caché de consultas.**
Login (`signIn(..., { redirect: false })`) y logout (`signOut({ redirect: false })` + `router.replace`) no limpian
el `QueryClient`. Las respuestas públicas varían por rol (preview de categorías) y las claves no incluyen al
usuario: tras cambiar de cuenta en la misma pestaña se pueden ver hasta 30 s datos de la identidad anterior
(incluidos datos de portal cacheados `['mePortal', …]`, `['me', …]`). Riesgo de privacidad en equipos compartidos.

**C7 — Mapa gastronómico (E2): 5 min y sin refresco al volver.**
`useGastroMapPoints`: `staleTime: 5 min`, `refetchOnWindowFocus: false`. Un local publicado/archivado no aparece
ni desaparece al volver a la pestaña; volver a entrar al mapa por navegación interna dentro de los 5 min muestra
el payload anterior. El payload es uno solo (4 queries constantes en la API, 52 B vacío local), así que
refrescarlo es barato. La selección ya se resuelve contra los ids visibles (`resolveGastroMapSelection`), por lo
que un refetch que quita un local archivado cierra su tarjeta sin romper el mapa; los filtros son estado local.

## 3. Causas probables pendientes de reproducción

- **P1 — Caché intermedia en el VPS** (Nginx/Cloudflare no documentados): el runbook no tiene `proxy_cache`, pero
  no se verificó el servidor real. Verificación: `curl -sI https://api.yoteinvito.club/public/events/trending?tenantId=tenant-demo`
  y `curl -sI https://yoteinvito.club/home` → no debe haber `Age`, `X-Cache`, `CF-Cache-Status: HIT`.
- **P2 — Navegadores in-app** (Instagram/Facebook) que congelan la vista: mismo mecanismo que C3.
- **P3 — Chrome Android con PWA instalada de un `start_url` viejo**: sin SW no hay caché, pero conviene QA real.

## 4. `ECONNREFUSED` durante el build de web (API apagada)

Reproducido: 6 `TypeError: fetch failed … ECONNREFUSED` en «Generating static pages».

- **Origen exacto:** `app/sitemap.ts` (ruta `○` con ISR 60 s) prerenderizada en el build. Las 6 trazas son la
  revalidación en segundo plano de entradas **viejas** de la Data Cache (`patch-fetch.js`, `pendingRevalidate.catch(console.error)`):
  el build sirve el dato viejo y el refresco falla. `safeFetchJson` captura sus propios errores, por eso el build pasa.
- `/legal/[slug]` no llama a la API en el build (no se prerenderiza; `(public)` fuerza dinámico).
- **Diagnóstico:** no rompe el build (comportamiento tolerado), pero **sí es una dependencia innecesaria**: el
  resultado del build depende de si la API está levantada y de datos viejos en disco (C2).
- **Corrección propuesta:** sitemap generado por request (`dynamic = 'force-dynamic'`, `cache: 'no-store'`).
  No afecta el prerenderizado de ninguna página (solo cambia `/sitemap.xml`, que lo piden crawlers).

## 5. Superficies afectadas

| Superficie | Datos (cliente) | Metadata (server) | Causas |
|------------|-----------------|-------------------|--------|
| Carruseles home (`homeKeys`) | TanStack 30 s | — | C3, C5, C6 |
| Categorías / landing gastro / actividades / rentals (`categoryLandingKeys`, banners) | TanStack 30 s | — | C3, C5, C6 |
| Explore / búsqueda | TanStack 30 s | — | C3, C5 |
| Fichas (eventos, gastro, actividades, rentals, hoteles, productoras, descuentos) | TanStack 30 s | Data Cache 60 s SWR | C1, C3, C5 |
| Publicaciones generales (`/content/[id]`) | TanStack 30 s | — | C3, C5 |
| Descuentos públicos (ficha + lista del local) | TanStack 30 s | Data Cache 60 s | C1, C3, C5 |
| Mapa gastronómico `/gastronomicos/mapa` | TanStack **5 min**, sin foco | — | C3, C5, C7 |
| Legales `/legal/[slug]` | — | Data Cache 60 s | C1 |
| Sitemap | — | ISR 60 s + Data Cache vieja | C2, §4 |
| Web completa tras deploy | — | — | C4 |
| Scanner tras deploy | — | — | C4 (turnos largos, app siempre abierta) |

## 6. Estrategia de corrección (Slices 2–4)

1. **Server (C1, C2, §4):** `fetch` de metadata/JSON-LD/legales con `cache: 'no-store'` (constante única). Las fichas ya
   son dinámicas por request; el costo es una llamada server liviana por vista. Sitemap por request.
2. **API (defensa cross-user/tenant):** `Cache-Control: private, no-cache` por defecto en todas las respuestas
   (permite revalidación por ETag/304, prohíbe cachés compartidas). No es `no-store` global.
3. **Cliente público (C3, C7):** política única `lib/query/publicFreshness.ts` — predicado de claves públicas;
   al volver a una vista pública (visibilidad / `pageshow` de bfcache) se refrescan **solo las consultas públicas
   activas y vencidas**. Sin polling, sin recargas, sin tocar portales/formularios. Mapa: `staleTime` 60 s y entra en
   la misma política (un fetch; filtros siguen en cliente).
4. **Mutaciones (C5):** `MutationCache.onSuccess` global marca las consultas públicas como vencidas
   (`refetchType: 'none'`): no hay requests inmediatos, la próxima vista pública trae datos nuevos.
5. **Identidad (C6):** al cambiar el usuario de la sesión se resetea el `QueryClient` (no toca la sesión).
6. **Versiones (C4):** build id fiable (git SHA + marca de build, inyectado en `generateBuildId` y en el bundle),
   endpoint `/api/app-version` `no-store` en web y scanner, aviso con botón, nunca recarga automática; scanner
   bloquea el botón mientras hay validación/sincronización en curso.
7. **Instalación:** manifest con iconos 192/512 + maskable, `id` estable, CTA «Instalar Yo Te Invito» sin prompts
   automáticos; iOS con instrucciones. Sin SW de caché (Chromium ya no lo exige para instalar).

Fuera de alcance: no se agrega SW con caché de assets (sería una capa más de contenido viejo y no hay requisito
offline en web); no se toca Nginx; no se cambia la PWA scanner salvo el aviso de actualización.
