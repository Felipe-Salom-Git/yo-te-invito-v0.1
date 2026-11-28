# V3.4 — Etapa 2 — Mapa gastronómico interactivo con pins personalizados — CIERRE

**Estado:** ✅ COMPLETA (local) · **sin push, sin deploy, sin migrations**
**Rama:** `feat/v1-s03-api-foundation` · **HEAD inicial:** `c0025df` · **Fecha:** 2026-11-28
**Auditoría previa (Slice 1):** [`V3_4_E2_GASTRO_MAP_DISCOVERY.md`](./V3_4_E2_GASTRO_MAP_DISCOVERY.md) · **Doc del módulo:** [`../components/gastro-map.md`](../components/gastro-map.md)

---

## 1. Resultado

`/gastronomicos/mapa` muestra todos los locales gastronómicos públicamente visibles con coordenadas válidas.
Cada `GastroProfile` es un marcador independiente con el pin oficial (PNG real, ancla en la punta). Al tocar un
pin se abre una tarjeta con imagen, nombre, ciudad/dirección, subcategorías, valoración existente, descuentos
activos y «Ver local» → ficha pública canónica `/gastronomicos/:id`. Filtros por ciudad, subcategorías, tags y
nombre; agrupación de locales cercanos; estados de carga / error / vacío; fallback con listado si Google Maps
no está disponible.

## 2. Commits

| Slice | Commit | Contenido |
|-------|--------|-----------|
| 1 — Discovery + contrato público | `df078f7` | `GET /public/gastro-locations/map`, schema Zod compartido, repo + hook web, auditoría |
| 2 — Mapa + pins | `8004d10` | Asset del pin, canvas imperativo sobre el loader existente, clustering propio, entrada desde la categoría |
| 3 — Tarjetas | `728c31c` | Tarjeta única, selector de grupo, listado accesible, link a la ficha |
| 4 — Filtros + responsive | `063fdb9` | Filtros, estados, reset, layout 320–430 px |
| 5 — Performance + tests + docs | (este commit) | 4 suites de test, extracción del resolver de disponibilidad, asset sin pérdida, docs |

## 3. Decisiones clave

- **Visibilidad pública** = `GastroProfile.status = ACTIVE` + `publicEventId != null` + mismo `tenantId` (misma
  condición que la ficha). Un usuario con dos locales → dos pins.
- **Un solo loader de Google**: se reutiliza `useGoogleMaps`/`getGoogleMapsApiKey`; no se tocó `components/location`,
  `lib/maps`, `modules/geo` ni el schema (diff vs `c0025df` vacío en esas rutas).
- **Sin geocoding**: nunca se geocodifica ni se inventan coordenadas; sin coordenadas válidas (o `(0,0)`) el local
  solo se cuenta en `withoutCoordinates`.
- **Pin**: `apps/web/public/maps/yti-gastro-pin.png` 120×163, RGBA sin pérdida, 29.499 bytes (fuente 591.366 B).
  Se probó una variante de paleta de 9,5 KB y se descartó porque altera colores. Proceso y medidas en el doc del módulo.
- **Clustering propio** (sin dependencia nueva): celdas de 56 px en proyección Web-Mercator; el seleccionado nunca se
  agrupa; un grupo en el mismo punto abre un selector en lugar de hacer zoom infinito.
- **Filtros en cliente** sobre un único payload en caché (5 min): cambiar un filtro no consulta la API.
- **Descuentos**: regla de visibilidad única `publicGastroDiscountsVisibleWhere`, compartida con la lista de descuentos
  de la ficha.
- **Privacidad**: el payload no incluye owner, e-mails, acuerdos, comisiones ni liquidaciones; las imágenes `data:` no viajan.
- **Gate comingSoon**: la página aplica el mismo gate que la categoría Gastro.

## 4. Verificación

| Área | Resultado |
|------|-----------|
| `test:v34-gastro-map-db` (PostgreSQL real, tenants descartables) | PASS — solo publicados, 1 pin por local, dos locales del mismo owner = 2 pins, sin coordenadas / (0,0), cross-tenant, taxonomía, descuentos, rating, imágenes, privacidad, límite, Zod, **4 queries constantes** (3 → 28 locales) |
| `test:web-gastro-map-geometry` | PASS (44 OK) — pin PNG real, ancla en la punta, clustering, selección, Google no disponible, helpers de coordenadas/imagen |
| `test:web-gastro-map-filters-card` | PASS (33 OK) — filtros (OR/AND, acentos), opciones, reset, tarjeta correcta, link público, sin rating/descuento inventado, sin `0%` |
| `test:web-gastro-map-layout` | PASS (28 OK) — PNG y dimensiones, un solo loader, sin geocoding/geolocalización/emoji, clases mobile, targets 44 px, ruta + gate |
| Regresión (25 suites gastro/públicas/ubicación/taxonomía/QR) | 25/25 PASS |
| Smoke HTTP `GET /public/gastro-locations/map` (API local) | 200, contrato válido, ruta declarada antes de `:id` |
| QA de navegador (SDK de Google simulado) | pins, anclas, clusters, selector, tarjeta única, cerrar, filtros, vacío, reset |
| Mobile 320 / 375 / 390 / 430 | sin scroll horizontal; tarjeta dentro del mapa; sin solape con la navbar; controles ≥ 44 px. Tarjeta sobre mapa: 68 % (320×568), 44 % (375×667), 30 % (390×844), 26 % (430×932) |
| Builds | shared, API, web, scanner: PASS. Ruta `/gastronomicos/mapa`: 13,5 kB, first load 275 kB (el SDK de Google no entra al bundle) |
| Web `tsc` suelto | solo el error PREEXISTENTE de `vitest` |

## 5. Rendimiento

- Contrato: 4 queries constantes sin importar la cantidad de locales; payload mínimo; límite 500 (máx. 1000) + `truncated`.
- Un solo fetch cacheado 5 min; filtros, listado, tarjetas y clusters se calculan en cliente.
- SDK de Google lazy: solo al montar el mapa en esta ruta.
- Markers actualizados por diff (clave estable por grupo + firma de ícono); no se recrean al filtrar/hacer zoom.

## 6. Límites conocidos / honestidad

- **QA visual con tiles reales de Google NO se hizo**: no hay API key en este entorno. La QA de navegador usó un SDK
  simulado (geometría/DOM/eventos reales de la app, sin mapa real). Falta un smoke manual con key.
- `google.maps.Marker` clásico está deprecado por Google (sin fecha de retiro). Migrar a `AdvancedMarkerElement`
  requiere `mapId` y la librería `marker` (ver pendientes).
- A 320×568 la tarjeta ocupa ~68 % del mapa (alto mínimo 300 px); se puede cerrar y el pin se recentra sobre ella.
- «Cerca de mí» **no** se implementó (era opcional; sin geolocalización automática).
- El `tsc` de web arrastra el error preexistente de `vitest`.

## 7. Pendientes

- [ ] Smoke manual con `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` real (tiles, gestos, pin sobre mapa real).
- [ ] Migrar a `AdvancedMarkerElement` cuando se decida (requiere `mapId`).
- [ ] «Cerca de mí» (opcional, solo con interacción explícita).
- [ ] Revisar con diseño la altura de la tarjeta en pantallas ≤ 568 px de alto.
- [ ] Push + deploy cuando el operador lo indique (sin migrations; `shared` antes de la API).

## 8. Reglas respetadas

Sin push, sin deploy, `main` intacto, G12.4 no rehecho, sistema de ubicación persistida sin cambios, sin integración
nueva de Google Maps, sin migrations, sin dependencias nuevas, carruseles y home intactos, sin datos privados en el
payload, sin geocoding por visita.
