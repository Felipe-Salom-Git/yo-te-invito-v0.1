# V3.4 — Etapa 3 — Caché, actualizaciones PWA y experiencia de instalación — CIERRE

**Estado:** ✅ COMPLETA (local) · **sin push, sin deploy, sin migrations, sin cambios de Nginx**
**Rama:** `feat/v1-s03-api-foundation` · **HEAD inicial:** `84e9f2e` (cierre E2) · **Fecha:** 2026-11-28
**Auditoría (Slice 1):** [`V3_4_E3_CACHE_PWA_AUDIT.md`](./V3_4_E3_CACHE_PWA_AUDIT.md)

---

## 1. Resultado

- El contenido público (carruseles, categorías, actividades, rentals, publicaciones, fichas, descuentos, mapa
  gastronómico) deja de quedar viejo: sin Data Cache de 60 s en el servidor, sin caché que sobreviva builds,
  refresco al volver a la pestaña y queries públicas marcadas vencidas tras cualquier mutación. Nada se volvió
  `no-store` en bloque y la app no pasó a ser 100 % dinámica (las rutas ○ siguen estáticas).
- Login / logout / cambio de cuenta resetean la caché de React Query (no la sesión).
- «Instalar Yo Te Invito»: prompt nativo en Chromium (Android / desktop), pasos «Agregar a inicio» en iOS, aviso
  en navegadores integrados (Instagram / Facebook), oculto si ya está instalada. Nunca abre nada por sí solo.
- Nueva versión: web «Hay una nueva versión de Yo Te Invito disponible.» + «Actualizar»; scanner «Hay una
  actualización del scanner disponible.» + «Actualizar scanner». Id de build automático, endpoint sin caché,
  nunca recarga solo, sin bucles, sin prompts repetidos, protege formularios y validaciones en curso.
- Los `ECONNREFUSED` del build web desaparecieron (6 → 0) sin afectar el prerender.

## 2. Commits

| Slice | Commit | Contenido |
|-------|--------|-----------|
| 1 — Auditoría | `ff7fbce` | Capas, causas confirmadas C1–C7, probables P1–P3, ECONNREFUSED, superficies, estrategia |
| 2 — Contenido público fresco | `2f0ac81` | Data Cache fuera, sitemap dinámico, política de frescura, reset por identidad, mapa 60 s, header API |
| 3 — Instalación | `3359c1f` | Botón «Instalar Yo Te Invito», captura temprana, manifest `id`/`scope`, íconos PWA, fix `ScannerPwaCta` |
| 4 — Actualizaciones | `74784b6` | Build id, `/api/app-version` (web + scanner), watcher compartido, banners, guardas |
| 5 — Tests + docs | (este commit) | 4 suites (183 asserts), fix del predicado público encontrado por los tests, docs |

## 3. Causas confirmadas y corrección

| # | Causa (evidencia en la auditoría) | Corrección |
|---|-----------------------------------|------------|
| C1 | `generateMetadata` de fichas con `fetch(..., { next: { revalidate: 60 } })` (SWR: el primer visitante tras editar ve lo viejo) | `PUBLIC_SERVER_FETCH_INIT = { cache: 'no-store' }` en las 7 fichas + documento legal (`lib/seo/publicServerFetch.ts`) |
| C2 | `.next/cache/fetch-cache` sobrevive builds: el build reutilizó entradas del 10/06 y el `sitemap.xml` publicaba una productora de esa caché | Sitemap `force-dynamic` + `no-store` (por request); limpieza única de `fetch-cache` en el deploy (§8) |
| C3 | `refetchOnWindowFocus: false` global: una vista montada nunca se refresca | `PublicContentFreshness` en el layout público: al volver a la pestaña / bfcache refetch solo de queries **públicas, activas y vencidas**; excluye `/checkout`; portales intactos |
| C4 | Pestañas viejas siguen con JS viejo indefinidamente | Banner de nueva versión (Slice 4) |
| C5 | Las mutaciones solo invalidan claves admin; carruseles / fichas / mapa quedaban frescos hasta 30 s–5 min | `MutationCache.onSuccess` → `markPublicQueriesStale` (marca vencidas sin pedir nada; la próxima vista trae lo nuevo) |
| C6 | Sin reset de caché al cambiar de identidad (vista previa por rol `comingSoon`, datos de portal por usuario) | `QueryIdentityReset`: `resetQueries()` cuando cambia la identidad resuelta (nunca durante `loading`) |
| C7 | Mapa: un fetch cacheado 5 min y sin refetch al volver | `staleTime` 60 s + política pública (ver §5) |

Probables (sin cambio de código, verificación en el VPS): P1 proxy/CDN delante de Nginx · P2 navegadores
integrados · P3 PWA Android con pestañas largas — cubiertos por los curls del §8 y por el banner.

**Encontrado por los tests (Slice 5):** el predicado público excluía `['home', 'gastro', tenant]` (rail
Gastronomía de la home) porque `gastro` es segmento privado, y trataba `['event', 'producer', id]` (portal) como
público. Se reestructuró en raíces siempre públicas / `[root, 'public', …]` / mixtas; cubierto por 65 asserts.

## 4. Capas de caché — estado final

| Capa | Antes | Después |
|------|-------|---------|
| HTTP navegador (API) | Sin `Cache-Control` (solo ETag débil) | `Cache-Control: private, no-cache` por defecto en toda la API (revalida con ETag, ningún proxy compartido guarda respuestas por usuario/tenant) |
| HTTP navegador (HTML web) | `no-store` en `/`, `/home`, `/explore`, `/categorias`, `/categoria/*`; dinámicas con el header de Next | Sin cambios |
| Data Cache (Next) | Fichas, legal y sitemap 60 s SWR, persistente entre builds | Sin uso para contenido público |
| Full Route Cache | `/sitemap.xml` ○ 1 m | `/sitemap.xml` ƒ; resto sin cambios (las ○ siguen estáticas) |
| Router Cache (cliente) | Por defecto de Next 15 (dinámicas 0 s) | Sin cambios |
| React Query | `staleTime` 30 s, sin refetch al foco, mutaciones solo admin | Igual por defecto + frescura pública + invalidación pública + reset por identidad |
| Service workers | `push-sw.js` (sin `fetch`) en web; scanner sin SW | Sin cambios (no se agregó SW con caché) |
| Assets | `/_next/static` con hash (inmutables); GCS con UUID por subida | Sin cambios; íconos PWA nuevos en `/pwa/*` |
| CDN / Nginx | Proxy simple, sin `proxy_cache` (runbook) | Sin cambios; verificación con curl (§8) |
| Cookies / sesión | Cookie NextAuth, scanner en `localStorage` | Sin cambios; nunca se invalidan sesiones |

## 5. `/gastronomicos/mapa`

El fetch único con 5 min **no cumplía** la regla («no tener que borrar caché para ver locales publicados,
modificados o archivados»): un visitante con el mapa abierto podía ver datos de hasta 5 min sin forma de
refrescar salvo recargar. Ahora: `staleTime` 60 s, refetch al volver a la pestaña si está vencido, marcado vencido
tras cualquier mutación, respuesta de la API `private, no-cache`. La clave sigue siendo por tenant
(`['public','gastro-locations','map', tenantId]`). **Sin cambios en la implementación del mapa**: clustering,
filtros (en cliente, sin pedidos), pins, aislamiento y mobile intactos (suites E2 PASS); un refetch que quita el
local seleccionado solo cierra su tarjeta (la selección se resuelve contra los ids visibles).

## 6. `ECONNREFUSED` en el build

Origen: revalidación en segundo plano de entradas viejas de la Data Cache del `sitemap.ts` (6 fetches a la API
apagada), registrada por `patch-fetch` con `console.error`. **No rompía el build pero era una dependencia
innecesaria** de la API en build time. Con el sitemap por request y sin Data Cache: **0 errores** con la API
apagada, mismas rutas ○ / ● / ƒ que antes salvo `/sitemap.xml` (ahora ƒ). `/legal/[slug]` sigue ● y resuelve
por request.

## 7. Instalación y actualizaciones

**Instalación** (`lib/pwa/*`, `components/pwa/PwaInstallButton.tsx`):
- Script inline en `<head>` captura `beforeinstallprompt` antes de hidratar (solo `preventDefault`, nunca `prompt()`).
- Botón con el estilo píldora de «Compartir» en el footer público; en el menú de cuenta solo si hay prompt nativo.
- Manifest: `id: "/home"` (= id implícito previo → las instalaciones existentes no se duplican), `scope: "/"`,
  íconos 192/512 `any`, 512 `maskable` (logo al 72 % sobre negro), `apple-touch-icon` 180.
- `ScannerPwaCta` (portal web) ya no captura el prompt de la web (instalaba Yo Te Invito rotulado como scanner);
  ahora solo instrucciones. El scanner conserva su manifest y su hook propios.

**Actualizaciones** (`packages/shared/src/app-update.ts`, `scripts/app-build-id.cjs`):
- Build id = `APP_BUILD_ID` (si es seguro) o `<git sha>-<timestamp base36>`; mismo valor para `generateBuildId`
  de Next y `NEXT_PUBLIC_APP_BUILD_ID` (inlined en cliente y en la ruta). Verificado: chunk cliente = `.next/BUILD_ID`
  = respuesta de `/api/app-version` bajo `next start`.
- `GET /api/app-version` en web y scanner: `force-dynamic`, `Cache-Control: no-store, max-age=0`, query cache-busting.
- Watcher: primer chequeo a 5 s, cada 10 min, al volver a la pestaña, al reconectar y en bfcache; como máximo uno
  por 60 s, solo visible y online, un pedido en vuelo, errores silenciosos.
- «Actualizar» guarda `{from, target}` en `sessionStorage` y recarga. Si al volver sigue en `from` (HTML viejo
  en caché) muestra «No se pudo aplicar la actualización…» en lugar de recargar otra vez (sin bucles).
- «Más tarde» guarda el build descartado en `localStorage` (todas las pestañas, evento `storage`); un deploy más
  nuevo vuelve a avisar.
- Web: confirmación si hay cambios sin guardar en un formulario; espera fuera de `/checkout`; botón deshabilitado
  offline; desactivado en `next dev`.
- Scanner: botón deshabilitado mientras la cámara escanea, hay una validación o request en curso, el resultado
  está abierto o hay sync offline (`useReportScannerBusy` en `DoorScannerClient`, una línea); re-chequeo al tocar.
  Sesión (`localStorage`) y cola offline (IndexedDB) sobreviven la recarga.
- Sin `skipWaiting` (no hay SW de caché; `push-sw.js` no tiene `fetch`).

## 8. Requisitos y pasos de deploy (producción)

**Sin migrations · sin variables nuevas obligatorias · sin cambios de Nginx.** `APP_BUILD_ID` es opcional (si
se define, debe ser distinto en cada deploy; sin definir se genera solo).

Agregar a la secuencia del runbook vigente (`docs/runbooks/V3_3_G10_PRODUCTION_DEPLOY.md`, pasos 3–12):

```bash
cd /opt/yoteinvito
git pull --ff-only origin feat/v1-s03-api-foundation
pnpm install --frozen-lockfile
pnpm --filter shared run build          # SIEMPRE antes de API / web / scanner (exporta app-update)
pnpm --filter api run build

# Una sola vez (E3): descartar la Data Cache vieja que sobrevivía builds (C2). No toca sesiones ni datos.
rm -rf apps/web/.next/cache/fetch-cache

pnpm --filter web run build
cat apps/web/.next/BUILD_ID             # formato <sha>-<base36>
pnpm --filter scanner run build
cat apps/scanner/.next/BUILD_ID
sudo systemctl restart yti-api yti-web yti-scanner
sleep 15
```

Verificación post-deploy (dominios reales del operador):

```bash
curl -sSI https://api.yoteinvito.club/health | grep -i cache-control              # private, no-cache
curl -sS  https://yoteinvito.club/api/app-version; echo                          # {"buildId":"<= apps/web/.next/BUILD_ID>"}
curl -sSI https://yoteinvito.club/api/app-version | grep -iE "cache-control|age|x-cache|cf-cache"   # no-store; sin Age/X-Cache HIT
curl -sS  https://scanner.yoteinvito.club/api/app-version; echo                  # = apps/scanner/.next/BUILD_ID
curl -sSI https://yoteinvito.club/home | grep -iE "cache-control|age|x-cache"     # no-store; sin HIT (descarta P1)
curl -sS  https://yoteinvito.club/manifest.json | grep -E '"id"|icon-512'
curl -sSI https://yoteinvito.club/pwa/icon-512.png | head -1                      # 200
curl -sS  https://yoteinvito.club/sitemap.xml | head -5                           # generado ahora (por request)
```

**STOP si** `/api/app-version` devuelve un id distinto del `BUILD_ID` en disco o muestra `Age` / `X-Cache: HIT`
(hay un caché delante de Nginx: configurarlo para respetar `no-store` antes de seguir).

Notas: (1) este primer deploy no muestra el banner a quienes tienen JS anterior a E3 (aún no tienen el watcher);
lo obtienen al recargar o navegar (Next hace navegación completa cuando cambia el build id). (2) Durante el build
en el VPS el servicio web sigue sirviendo el `.next` que se está reescribiendo (comportamiento previo del
runbook); las pestañas viejas que pidan chunks borrados verán el banner en el siguiente chequeo.

Rollback: `git checkout <sha previo>` + los mismos builds + restart (no hay migration ni datos que revertir).

## 9. Tests

| Suite | Resultado |
|-------|-----------|
| `test:web-public-freshness` (predicado con las factories reales, QueryClient real, reset por identidad, guardas Data Cache / sitemap / header API) | 65/65 PASS |
| `test:web-pwa-install` (matriz Android / desktop / iPhone / iPadOS / Safari mac / Firefox / Instagram / Facebook / standalone, manifest, íconos, scanner intacto) | 41/41 PASS |
| `test:app-update` (deploys simulados A→B→C, rate limit, oculto/offline, errores, descartes, resultado de recarga, dos pestañas) | 31/31 PASS |
| `test:web-app-update-guards` (build id, rutas sin caché, una sola recarga y solo por clic, sin `skipWaiting`, formularios, scanner ocupado) | 46/46 PASS |
| Regresión E2 + público + scanner: `web-gastro-map-geometry`, `web-gastro-map-filters-card`, `web-gastro-map-layout`, `v34-gastro-map-db`, `v34-gastro-unlimited-claims-db`, `public-share`, `gastro-location-share`, `gastro-scan-presentation`, `public-modal-top-offset`, `home-covers`, `public-hero-layout`, `gastro-scanners-grouped`, `web-qr-short-code`, `qr-preparing-overlay`, `public-event-summary`, `scanner-manual-short-code`, `scanner-username-auth`, `public-gallery-swipe` | 18/18 PASS |

**QA ejecutada en navegador (builds de producción locales):**
- Web, dos builds reales: pestaña en build A con un email tipeado → build B desplegado → banner sin recargar,
  email intacto → «Actualizar» con confirmación cancelada no recarga → aceptada recarga a B, sin banner, sin
  claves pendientes (sin bucle).
- Scanner, dos builds reales: banner «Actualizar scanner» en build A → «Más tarde» lo oculta y persiste el descarte.
- Instalación: prompt nativo simulado (`beforeinstallprompt` sintético) → botón en el footer → `prompt()` una
  vez → botón oculto; UA iPhone → modal con pasos; `navigator.standalone` → botón oculto. Íconos y manifest 200.
- API: `Cache-Control: private, no-cache` en `/public/gastro-locations/map` y `/health`.

**QA manual pendiente (dispositivos reales):**
- [ ] Android Chrome: instalar desde el footer, abrir la app instalada (ícono maskable correcto), botón oculto.
- [ ] Desktop Chrome / Edge: instalar desde el footer y desde el menú de cuenta.
- [ ] iPhone Safari: modal → «Agregar a inicio» → app standalone con el ícono 180; botón oculto dentro de la app.
- [ ] Instagram / Facebook in-app: aviso «abrí en el navegador».
- [ ] Post-deploy: pestaña abierta antes del deploy N+1 muestra el banner; «Actualizar» conserva la sesión.
- [ ] Scanner en puerta: el botón queda deshabilitado durante cámara / validación / resultado / sync; sesión y
      cola offline intactas tras actualizar.
- [ ] Publicar / editar / archivar un local con el mapa abierto en otra pestaña → aparece al volver a la pestaña.
- [ ] Curls del §8 (P1: confirmar que no hay caché delante de Nginx).

## 10. Builds

`pnpm --filter shared run build` PASS · `pnpm --filter api run build` PASS · `pnpm --filter web run build` PASS
(0 `ECONNREFUSED` con la API apagada) · `pnpm --filter scanner run build` PASS.

## 11. Fuera de alcance / observaciones

- **Preexistente (no E3):** el rail «Nuevos» de la home pide `/public/events?dateFrom=YYYY-MM-DD` y la API
  responde 400 (`Invalid datetime`); `lib/query/home.ts` no cambió desde antes de V3.4. Registrado en pendientes.
- No se agregó un service worker con caché offline para la web (no era necesario para instalar en Chromium ≥ 108 y
  agregaría una capa de caché más). El scanner sigue sin SW.
- El hook de actualización está duplicado en web y scanner (React no está disponible en `shared`); la lógica vive
  en `@yo-te-invito/shared`.
- `.cursorignore` y el cambio solo de fin de línea en `benefit-settlement-operations.assert.ts` quedaron fuera
  de los commits.
