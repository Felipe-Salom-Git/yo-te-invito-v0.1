# V3.4 — Hotfix E3.1 — Locales gastronómicos ausentes / caché público — CIERRE

**Fecha:** 2026-11-28 · **Rama:** `feat/v1-s03-api-foundation` · **HEAD inicial:** `b6e67ff` (producción reportada) · local, **sin push / sin deploy / sin migrations / sin cambios de API runtime**

---

## 1. Resultado

| Ítem | Estado |
|------|--------|
| Síntoma de producción reproducido (local, HTTP + navegador) | ✅ |
| Causa raíz confirmada | ✅ C1 — sesión web vigente con token de API vencido |
| Causa secundaria confirmada | ✅ C2 — umbral ≥5 aplicado a la subcategoría elegida |
| Agravante confirmado | ✅ C3 — un error de carga se mostraba como «No hay contenido» |
| Caché (HTTP / Next / React Query) como causa | ❌ descartada con evidencia |
| Reglas de visibilidad / tenant / aprobación | sin cambios |
| Migraciones | ninguna |
| Tests | 34/34 suites PASS (incluye 2 nuevas: 19 + 48 checks) |
| Builds shared / api / web / scanner | PASS |

**Deploy:** solo web (la API cambia únicamente en un script de test y `package.json`). Sin migración, sin limpieza de cachés.

---

## 2. Commits

| Commit | Slice | Contenido |
|--------|-------|-----------|
| `1c958df` | 1–2 | Test HTTP + PostgreSQL que reproduce el síntoma: con token vencido los rails de locales dan 401 y descuentos / mapa dan 200 |
| `47b4160` | 3 | Fin de sesión web cuando vence el token de API, reintentos sin 401, estado de error distinto del vacío |
| `32dcbc8` | 3 | La subcategoría elegida muestra todos los locales elegibles (sin umbral ≥5) |
| `a3eae7c` | 3 | «Reintentar» también recarga el rail de descuentos si había fallado |
| `b399e3c` | 4 | Regresiones: ciclo de vida, dos locales por owner, coexistencia, mapa, cross-tenant, refetch, error vs vacío, mobile/desktop |
| (este doc) | 5 | Auditoría + handoff + pendientes |

---

## 3. Síntoma y reproducción

Producción (desktop): se ven los carruseles de descuentos gastronómicos, no aparecen los locales y la página dice «No hay contenido disponible en esta categoría por ahora».

Recorrido revisado: PostgreSQL → endpoint → `ApiRepository` → React Query (`useCategoryCarousels`) → `CategoryLandingPage` / `EventDiscoveryContent` → carruseles.

| Dato | Endpoint | Guard | Con token vencido |
|------|----------|-------|-------------------|
| Rails de locales (Destacados, Mejor puntuados, Próximos, Recientes, subcategorías) | `GET /public/events` | `OptionalJwtOrDevAuthGuard` (necesario para el preview por rol de categorías «Próximamente») | **401** `Invalid or expired token` |
| Descuentos | `GET /public/gastro-discounts` | ninguno | 200 |
| Mapa | `GET /public/gastro-locations/map` | ninguno | 200 |
| Banners / subcategorías | `GET /public/category-banners`, `/public/subcategories` | ninguno | 200 |

Reproducción:

- **HTTP** (`test:v34-e31-gastro-public-http`): token firmado con `exp` pasado → rails 401, descuentos 200 (1), mapa 200 (3 pins). Con token válido: 5 locales + 1 descuento juntos.
- **Navegador** (sesión NextAuth GASTRO_OWNER con token de API vencido): cada `/public/events*` → 401 ×4 (1 + 3 reintentos), descuentos 200, y la landing mostraba descuentos + «No hay contenido disponible…». Captura: `%APPDATA%\Cursor\browser-screenshots\e31-before-fix-expired-token.png`.
- **Web** (`test:web-e31-gastro-public-rails`): `ApiClient` + `ApiRepository` + `QueryClient` reales con `fetch` simulado reproducen el mismo patrón antes de la corrección.

---

## 4. Causas

### Confirmadas

**C1 — Sesión web más larga que el token de API (causa raíz).**
NextAuth usa estrategia JWT con la duración por defecto (30 días, renovable al usar la app); el `accessToken` de la API dura 7 días (`auth.module.ts`). Pasados los 7 días, la web sigue «logueada» y conserva el rol ADMIN / GASTRO_OWNER, por lo que renderiza la landing gastro (preview de una categoría «Próximamente»), pero manda el Bearer vencido. `OptionalJwtOrDevAuthGuard` responde 401 a un Bearer inválido (por diseño nunca degrada a invitado) y todos los rails de locales fallan; los endpoints sin guard siguen respondiendo. E3 no lo cubría: `QueryIdentityReset` actúa cuando cambia la identidad, y aquí la identidad no cambia — vence el token. También afecta a cualquier otra landing para esa sesión; se notó en gastro porque solo sus operadores la ven.

**C2 — Umbral ≥5 aplicado a la subcategoría elegida** (introducido en `bbc8956`).
`MIN_SUBCATEGORY_RAIL_ITEMS = 5` debe decidir solo qué rails extra por subcategoría muestra la landing. También se aplicaba a la vista filtrada al tocar un chip, y los chips se muestran para todas las subcategorías: elegir una con 1–4 locales daba un falso vacío.

**C3 — Error mostrado como vacío (agravante).**
`useCategoryCarousels` calculaba `isEmpty` sin mirar `isError`: cualquier fallo (401, 5xx, red) terminaba en «No hay contenido disponible», ocultando C1.

### Descartadas (con evidencia)

| Hipótesis | Evidencia |
|-----------|-----------|
| Caché HTTP / Nginx / Data Cache de Next | Los rails son fetch de cliente a la API (`Cache-Control: private, no-cache` desde E3); el 401 se observa en cada request, no es una respuesta vieja |
| Claves de React Query mezcladas | Las claves incluyen tenant, categoría y filtros (test de claves por categoría y tenant); `isPublicContentQueryKey` cubre rails y mapa |
| Reglas de visibilidad / aprobación | Con token válido o como ADMIN aparecen exactamente los 5 locales ACTIVE; DRAFT / PENDING / SUSPENDED siguen ocultos |
| Sync perfil → evento | `GastroPublicEventSyncService` deja APPROVED / PAUSED de forma consistente (publicar, suspender y editar probados con el servicio real) |
| Tenant | Otro tenant no ve ni locales ni pins (HTTP + clave de query) |
| Descuentos «tapando» locales | Ambos se renderizan juntos con token válido |

### Pendientes de evidencia (producción)

- **Confirmación de C1 en producción:** en la pestaña afectada, DevTools → Network → `/public/events?…` debe mostrar **401** con `{"message":"Invalid or expired token"}`. Workaround inmediato previo al deploy: cerrar sesión e iniciar sesión de nuevo.
- **Posible drift de datos:** un perfil ACTIVE sin `publicEventId` (alta admin con `publish:false`) lista descuentos pero no aparece como local. Verificar con la consulta read-only del §8.

---

## 5. Corrección

| Pieza | Archivo | Qué hace |
|-------|---------|----------|
| Vencimiento del token | `apps/web/lib/auth/apiSessionExpiry.ts` | Lee `exp` del `accessToken`; reconoce el rechazo exacto (401 + `Invalid or expired token` + Bearer enviado) |
| Aviso de rechazo | `apps/web/lib/api/client.ts`, `apps/web/repositories/context.tsx` | `ApiClient` avisa `onBearerRejected`; el contexto emite el evento `yti:api-session-rejected` |
| Fin de sesión | `apps/web/components/auth/ApiSessionExpiryWatcher.tsx` (en `providers.tsx`) | Un `setTimeout` al `exp` (sin `setInterval`), re-chequeo al volver a la pestaña y ante el evento; `signOut({ redirect: false })` una sola vez + toast «Tu sesión venció. Iniciá sesión de nuevo para continuar.» |
| Reintentos | `apps/web/lib/query/queryRetry.ts` | Un 401 no se reintenta; el resto conserva 3 reintentos |
| Error ≠ vacío | `apps/web/lib/categories/categoryLandingStatus.ts`, `components/categories/CategoryLoadError.tsx` | Estado `ready / loading / error / empty`; bloque «No se pudo cargar el contenido de esta categoría.» + «Reintentar» (`role="alert"`, 44 px) |
| Reintento dirigido | `apps/web/lib/query/useCategoryCarousels.ts` | `retryFailedContent` recarga solo los rails fallidos (+ descuentos si fallaron); nunca invalida todo el caché |
| Subcategoría elegida | `apps/web/lib/query/useCategoryCarousels.ts` | Sin umbral en la vista filtrada; el umbral ≥5 sigue para los rails extra de la landing |

No se tocaron: guards ni permisos de la API, `CATEGORY_PUBLIC_AVAILABILITY`, reglas de visibilidad, `staleTime`, `PublicContentFreshness`, `QueryIdentityReset`, mapa, Nginx, migraciones.

Comportamiento tras el deploy: quien tenga una sesión con token vencido sale una vez con el toast y ve la vista de invitado (gastro → «Próximamente», correcto por diseño); al volver a iniciar sesión ve los locales.

---

## 6. Regresiones (12 áreas)

| # | Área | Cobertura | Estado |
|---|------|-----------|--------|
| 1 | Local ACTIVE visible | HTTP: 5 locales ACTIVE con evento listados (ADMIN y GASTRO_OWNER) | PASS |
| 2 | No publicado oculto | HTTP: DRAFT / PENDING / SUSPENDED fuera de rails y mapa | PASS |
| 3 | Dos locales del mismo usuario | HTTP: dos tarjetas; suspender uno no oculta el otro | PASS |
| 4 | Descuentos no ocultan locales | HTTP + web: con token válido, locales y descuentos juntos; estado `ready` | PASS |
| 5 | Locales y descuentos coexisten | Ídem + navegador con sesión válida | PASS |
| 6 | Estado vacío correcto | Web: vacío solo sin contenido, sin error y sin carga; error → bloque de error | PASS |
| 7 | Cambio de categoría | Web: claves de query distintas por categoría | PASS |
| 8 | Publicar / editar local | HTTP con `GastroPublicEventSyncService` real: PENDING → ACTIVE aparece, editar `displayName` actualiza el rail, el mapa acompaña | PASS |
| 9 | React Query tras refetch | Web: refetch con token válido restaura; segundo refetch conserva datos; 5xx → 1 + 3 intentos sin perder datos; navegador: «Reintentar» tras caída de API devuelve rails y descuentos | PASS |
| 10 | Mapa gastro | HTTP (paridad con rails) + `test:v34-gastro-map-db` 35 + geometría / filtros / layout | PASS |
| 11 | Cross-tenant | HTTP + clave de query por tenant | PASS |
| 12 | Mobile y desktop | Navegador 390 px y 1440 px sin overflow horizontal; bloque de error idéntico en ambos (test estático) | PASS |

Capturas: antes `e31-before-fix-expired-token.png`, después `e31-after-fix-valid-session.png` (`%APPDATA%\Cursor\browser-screenshots\`).

---

## 7. Tests y builds

Nuevas suites (registradas en `apps/api/package.json`):

- `test:v34-e31-gastro-public-http` — 19 checks; requiere API levantada (`API_URL=http://localhost:<port>`), si no responde `/health` informa NOT RUN.
- `test:web-e31-gastro-public-rails` — 48 checks; sin red ni API.

Regresión ejecutada (34/34 PASS, ninguna NOT RUN): las 2 nuevas + `category-availability`, `event-visibility`, `g12-gastro-promo-events-db`, `gastro-active-profile`, `gastro-card-chips`, `gastro-cross-profile-isolation`, `gastro-discovery-subcategory-filter`, `gastro-empty-states`, `gastro-event-tags`, `gastro-multi-local`, `gastro-primary-subcategory-name`, `gastro-profile-view-scope`, `gastro-promo-events`, `gastro-subcategory-selection`, `gastro-taxonomy-compat`, `gastro-content-profile-scope`, `gastro-content-lifecycle`, `gastro-location-share`, `gastro-unlimited-claims`, `v34-gastro-unlimited-claims-db`, `home-covers`, `public-event-summary`, `public-hero-layout`, `public-share`, `v34-gastro-map-db`, `web-gastro-map-filters-card`, `web-gastro-map-geometry`, `web-gastro-map-layout`, `web-public-freshness`, `web-pwa-install`, `app-update`, `web-app-update-guards`.

Builds: `pnpm --filter shared run build`, `pnpm --filter api run build`, `pnpm --filter web run build`, `pnpm --filter scanner run build` → PASS. (En Windows, `prisma generate` falla con `EPERM` si hay una API local corriendo que bloquea el engine; detenerla antes del build.)

---

## 8. Deploy y verificación en producción (para el operador)

- Alcance: **solo web**. Sin migraciones, sin `prisma migrate`, sin limpiar cachés, sin cambios de Nginx. `shared` build antes de la web, como siempre.
- Antes del deploy (confirmar C1): DevTools → Network en la pestaña afectada → `/public/events?…` → esperado **401** `Invalid or expired token`.
- Después del deploy: con una sesión vieja, la web muestra el toast de sesión vencida una vez; al iniciar sesión de nuevo, `/categoria/gastro` muestra descuentos y locales.
- Drift de datos (read-only, opcional):

```sql
-- Locales ACTIVE sin evento público: tienen descuentos visibles pero no aparecen como local.
SELECT gp."id", gp."tenantId", gp."displayName", gp."status", gp."publicEventId",
       e."status" AS "eventStatus", e."deletedAt" AS "eventDeletedAt",
       (SELECT COUNT(*) FROM "GastroDiscount" d
         WHERE d."gastroProfileId" = gp."id" AND d."status" IN ('APPROVED', 'ACTIVE')
           AND d."visibility" = 'PUBLIC' AND d."archivedAt" IS NULL) AS "publicDiscounts"
FROM "GastroProfile" gp
LEFT JOIN "Event" e ON e."id" = gp."publicEventId"
WHERE gp."status" = 'ACTIVE'
  AND (gp."publicEventId" IS NULL OR e."status" <> 'APPROVED' OR e."deletedAt" IS NOT NULL);
```

Si devuelve filas, se corrige republicando el local desde el panel (el sync crea / aprueba el evento), no con UPDATE manual.

---

## 9. Fuera de alcance / observaciones

- `/public/category-banners` no filtra por perfil ACTIVE ni respeta el gate «Próximamente» (preexistente; en local el hero mostró un local suspendido / pendiente del seed). Requiere decisión propia.
- El chip de subcategorías falla en silencio como «Todavía no hay subcategorías disponibles» si `/public/subcategories` falla (preexistente).
- Gastro sigue «Próximamente» para invitados (por diseño, `CATEGORY_PUBLIC_AVAILABILITY`).
- En `tenant-demo` local existe un perfil ACTIVE sin evento (dato de seed).
- Una rotación de `JWT_SECRET` produce el mismo 401 y queda cubierta por el mismo camino (fin de sesión + toast).
- Alinear la duración de la sesión NextAuth con la del token (o refresh token) sería la solución estructural; queda como decisión de producto, no se cambió en un hotfix.
- `tsc` web: solo el error preexistente de tipos de vitest.
