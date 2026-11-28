# FRONTEND CONTEXT — Yo Te Invito

Implementation-oriented technical context for AI-assisted development. Describes the **current implemented state** of `apps/web`.

---

## 1. Project Overview

- **What**: Web frontend for **Yo Te Invito** — discovery and ticketing for events, restaurants, excursions, and equipment rentals.
- **Current purpose**: Public discovery, checkout, ticket viewing; producer/admin/referrer/gastro/hotel portals; auth and role-based access.
- **Data mode**: **ApiRepository** only — NestJS API as single source. No LocalStorage/LocalDB in production UI.
- **Future**: Preference-driven homepage ordering; real payments; ticket render from `TicketTemplate`.

---

## 2. Stack

| Technology | Use |
|------------|-----|
| Next.js 15 | App Router |
| React 18 | UI |
| TypeScript | Strict typing |
| TailwindCSS | Styles |
| TanStack Query | Cache and data fetching |
| Zod | Validation (`packages/shared`) |
| NextAuth | Auth |
| Framer Motion | Animations (home, splash, preview modal) |

---

## 3. Branding and Design

- **Background**: Black (`#0a0a0a`, muted `#171717`) — **dark only** (V3.1 Etapa 13: no light mode; `html.dark`, `color-scheme: dark only`; sin `ThemeToggle`)
- **Accent**: Green (`#22c55e`, hover `#16a34a`)
- **Text**: White + muted
- **Logo UI**: `components/brand/Logo.tsx` (variants: icon, with-text, navbar, auth, splash) → `/brand/logo.png`
- **Assets públicos** (`public/brand/`):
  - `logo.png` — icono verde RGBA; **favicon**, PWA, JSON-LD (`BRAND_FAVICON_SRC`)
  - `logo_2.png` — intro/splash únicamente (`SplashIntro`; sin audio)
  - `logo_3.png` — wordmark negro; fuente art OG
  - `og-logo3-black-v2.png` — share card 1200×630 (WhatsApp/Twitter/OG fallback)
- **Metadata SEO**: `lib/seo/brandAssets.ts`, `lib/seo/ogShareImage.tsx`, `app/layout.tsx` (`icons`, `openGraph`, `twitter`); regenerar OG: `node apps/web/scripts/generate-og-share.mjs`
- **Direction**: Dark premium platform; Netflix-inspired rails on home
- **Responsive**: ~16px / 24px / 32px padding (mobile / tablet / desktop)

---

## 4. Architecture

```
UI Components
      ↓
Query Hooks (TanStack Query)
      ↓
Repository Interfaces (repositories/interfaces.ts)
      ↓
ApiRepository (repositories/ApiRepository.ts)
      ↓
ApiClient → HTTP (NEXT_PUBLIC_API_BASE_URL)
```

- No direct `fetch` or `localStorage` in UI components.
- Query keys in `lib/query/keys.ts`.

---

## 5. Repository Layer

| Repository | Status | Notes |
|------------|--------|-------|
| EventsRepo | ✓ | list, search, trending, detail, ticket types, public discounts; list summaries include `fromPrice`, `producerName` |
| **RentalLocationsRepo** | ✓ | Admin CRUD locales + productos (`/admin/rental-locations`) |
| SubcategoriesRepo | ✓ | `listPublic`, admin CRUD |
| OrdersRepo, TicketsRepo, ReviewsRepo | ✓ | V2: `listPublicV2`, `getPublicSummary`, `createMyReview`, replies |
| ReferralsRepo, CourtesiesRepo, PayoutsRepo | ✓ | |
| TicketTemplatesRepo | ✓ | Canvas studio per ticket type |
| InboxRepo, GastroRepo, HotelRepo | ✓ | |
| **ProducersRepo** | ✓ | público + `getMyProfile` / `createMyProfile` / `updateMyProfile*` + reviews agregadas |
| **producerReviews** / **adminReviewDisputes** | ✓ | comentarios productora + cola admin disputas |
| **commercialReviews** | ✓ | valoraciones privadas productora↔referidor |
| **MePortalRepo** | ✓ | dashboard, cart, favorites, expected-events, activity, account, transfer offers, notifications, **push subscriptions**, **`GET /me/gastro-discounts`** (QR descuentos) |
| **GeoRepo** | ✓ | `GET /geo/provinces`, `GET /geo/localities`, `POST /geo/resolve-address` |
| **adminDashboard** | ✓ | `GET /admin/dashboard` — KPIs + cola eventos pendientes |
| **adminEvents** | ✓ | `GET /admin/events` — listado operativo con filtros |
| **adminAudit** | ✓ | `GET /admin/audit-logs` — auditoría con filtros |
| **adminUsers** | ✓ | `GET /admin/users`, `PATCH /admin/users/:id/role`, `GET .../delete-preflight`, `DELETE /admin/users/:id` — listado + eliminación segura |
| **adminPayments** | ✓ | `GET /admin/payments`, reconcile, mark-reviewed — ops Getnet |
| **LegalDocumentsRepo** | ✓ | Admin CRUD + publish; público `/public/legal/*`; aceptación `/me/legal/*` |
| ProfilesRepo, ApplicationsRepo, PlatformConfigRepo | ✓ | Admin `GET/PATCH /admin/config` |
| **PublicPlatformConfigRepo** | ✓ | `GET /public/platform-config` — contacto footer (sin auth) |

**Category routing**: `gastro` → `/restaurants` o `/gastronomicos`; `excursion` → `/excursiones` (label público **Actividades** — `lib/categories/excursionPublicCopy.ts`); `rental` → `/rentals`; `hotel` → `/hoteles`; default → `/events`.

**Auth:** solo NextAuth + API NestJS. Eliminados `app/api/auth/*`, `app/api/admin/*`, `demo-users`, `dynamic-users`, `validate.ts` local.

---

## 6. Routes / Screens (summary)

| Area | Routes |
|------|--------|
| Public | `/`, `/home`, **`/explore`** (filtros URL: `q`, `category`, `subcategoryId`, `city`, `from`, `to`, `page`; `?category=hotel` → banner Próximamente), `/events/[id]`, **`/restaurants/[id]`** (ficha gastro `GastroPublicDetailContent`, no ticketera), `/gastronomicos/[id]`, `/excursiones/[id]` (sección Beneficios/Cupones), **`/excursiones/cupones/[id]`**, **`/excursiones/cupones/reclamo/[claimId]`**, **`/rentals/[id]`**, **`/hoteles`** + **`/hoteles/[id]`** (vertical Próximamente; ver abajo), **`/users/[userId]`** (perfil comentarista), **`/legal/[slug]`** (documentos publicados, ISR), **`/baja-promos?token=...`** (unsubscribe marketing — GET preview + POST confirm), checkout, `/me/tickets`, `/referrers`, `/r/[code]` |
| Account | `/login`, **`/register`** (wizard `RegisterWizard`: cuenta → perfil → paso por tipo → legales SIGNUP con términos del perfil vía `/public/legal/requirements?profileType=` → `POST /auth/register` con `signupLegalAcceptance` → sin auto-login → `/login?registered=1&verifyEmail=1`), **`/cuenta/solicitar-gastro`**, **`/me/*`** |
| Cuenta (legacy) | `/cuenta/*` → **redirects** a `/me/*` (no mantener lógica duplicada) |
| Admin | `/admin/*` (**solo rol `ADMIN`**, `ProfileProtectedLayout` en `admin/layout.tsx`), sidebar operaciones; **`/admin`** dashboard; **`/admin/eventos`** listado filtrado; **`/admin/campanas`**, **`/admin/campanas/nueva`**, **`/admin/campanas/[id]`** (campañas — WhatsApp provider pending); **`/admin/liquidaciones`**, **`/admin/liquidaciones/[id]`**, **`/admin/liquidaciones/acuerdos`**, **`/admin/liquidaciones/acuerdos/nuevo`**, **`/admin/liquidaciones/creditos`** (liquidaciones Etapa 9 — CASH/BARTER separados, `CLOSED ≠ PAID`); **`/admin/pagos`** pagos Getnet + revisión manual; **`/admin/legales`** documentos legales versionados; **`/admin/reviews`** reporte reputación (KPIs, CSV); **`/admin/review-disputes`** cola disputas; **`/admin/usuarios`** listado usuarios con filtros URL; **`/admin/categorias`** subcategorías + banners (`/admin/subcategorias` redirige); **`/admin/auditoria`** logs operativos; post-login y `/profiles` → redirect por rol (`rolePortalHome.ts`); usuario maestro: sidebar multi-portal |
| Producer | `/producer` (hub: KPIs, engagement, **`ProducerDashboardEventStatusAlerts`**, eventos; nav en sidebar), `/producer/events`, ticket studio, **`/producer/profile`** (hub por bloques + completitud frontend), **`/producer/profile/create`** (solo nombre; slug en servidor), **`/producer/profile/identity|images|contact`**, **`/producer/comments`** (`ManagedReviewsCommentsPage`), referidos, payouts |
| Gastro / Hotel / Referrer | `/gastro/*`, **`/gastro/contenido`** (editorial Prisma; **ADMIN** selector de evento/establecimiento, **GASTRO_OWNER** solo su local), **`/gastro/valoraciones`**, `/hotel`, **`/hotel/valoraciones`**, `/referrer`, `/cuenta/solicitar-referrer` |

### Rental public detail (`/rentals/[id]`)

Uses **`RentalProductDetailContent`** (not `PlaceDetailView`). Shared UI tokens: `lib/rentals/rentalDetailUi.ts`, copy/CTA: `lib/rentals/publicCopy.ts`, WhatsApp: `lib/rentals/whatsapp.ts`, galería: `lib/rentals/productGallery.ts`.

- **`RentalProductHero`**: cover as full-width background; title + summary + chips (Alquiler / subcategoría / local). Shorter hero on mobile; no date/time chips; engagement row **not** overlaid on hero.
- **Layout**: desktop — main column (descripción, galería) + sticky sidebar (contacto, local). Mobile — aside first (Disponibilidad + Local), then descripción/galería; `EventEngagementRow` below breadcrumbs (mobile) or above descripción (`sm+`).
- **CTA**: `RentalContactCard` + fixed **`RentalMobileStickyCta`** (`lg:hidden`) when `whatsappPhone` resolves — button **«Consultar disponibilidad»**, full-width, `min-h-[48px]`; page `pb-24` on mobile when sticky is shown. Sin fallback demo si no hay número.
- **Galería**: only **additional** images (`buildRentalGalleryOnlyImages`); `RentalGalleryThumbnails` + modal. Cover **not** duplicated.
- **`RentalLocalCard`**: address, **horario de atención** solo si hay datos (`hasRentalOpeningHoursContent`), “Ver ubicación” (full-width button on mobile). No event-style schedule section elsewhere.
- **`RentalDescriptionBlock`**: «Detalle del producto»; hidden if empty (no «Lo que incluye» block on rentals).
- Reviews V2 + related products; favorites / **«Me interesa»** (expected-events) via `EventEngagementRow` — copy en `lib/engagement/expected-event-copy.ts`.

### Rental admin

| Route | Purpose |
|-------|---------|
| `/admin/rentals` | List locales |
| `/admin/rentals/locales/nuevo` | Create local |
| `/admin/rentals/locales/[locationId]` | Local detail + products list |
| `/admin/rentals/locales/[locationId]/editar` | Edit local (structured opening hours) |
| `/admin/rentals/locales/[locationId]/productos/nuevo` | New product |
| `/admin/rentals/locales/[locationId]/productos/[productId]/editar` | Edit product + images |

**Forms**: `OpeningHoursEditor`, `RentalProductImagesForm` con `uploadConfig: GcsImageUploadConfig`. **GCS activo:** Admin Rentals, Admin Eventos/Excursiones, **Portal Productora**, **Portales Gastro + Hotel** — [`GCS_STORAGE_STRATEGY.md`](../deploy/GCS_STORAGE_STRATEGY.md) §17–20.

### Gastro admin (Slices 3–5, cerrado 2026-06-02)

| Route | Purpose |
|-------|---------|
| `/admin/gastronomicos` | List locales — tabla desktop + cards mobile, filtros URL, activar/suspender |
| `/admin/gastronomicos/nuevo` | Alta local — `AdminGastroLocationFormClient` + `POST /admin/gastronomicos` |
| `/admin/gastronomicos/[profileId]` | Detalle + descuentos + editar + CTA ficha pública (si ACTIVE) |
| `/admin/gastronomicos/[profileId]/editar` | Edición — `GastroLocalForm` mode `admin` + `PATCH` + GCS |
| `/admin/gastronomicos/[profileId]/descuentos/[discountId]` | Moderación ticket descuento (Etapa 5: current vs proposed) |
| `/admin/gastronomicos/[profileId]/descuentos/nuevo` | Etapa 5 — crear descuento on-behalf (`POST .../descuentos`) |

**Ficha pública canónica (admin CTA):** `/gastronomicos/[profileId]`. Alias discovery en cards: `/restaurants/[publicEventId]` (`contentRoutes.ts`).

**V3.1 Etapa 10 — Horarios gastro:** `GastroLocalForm` toggle simple (`OpeningHoursEditor`) / avanzado (`WeeklyOpeningHoursEditor`); ficha pública `GastroOpeningHoursSummary` + badge abierto/cerrado (solo weekly); fallback legacy en `lib/gastro/openingHoursDisplay.ts`. Doc: `docs/audits/V3_1_STAGE_10_GASTRO_HOURS_CLOSING.md`.

**Hooks:** `lib/query/admin-gastro.ts` — list, detail, create, update, status mutations. **UI:** `AdminGastroLocations*` (listado), `AdminGastroLocationFormClient` (form). **`GastroLocalForm`:** `mode="owner"` (portal) | `mode="admin"` (campos extra + labels). Doc + smoke: `docs/audits/ADMIN_GASTRO_LOCATIONS_AUDIT.md` § Slice 5.

### Portal usuario (`/me/*`)

| Ruta | Uso |
|------|-----|
| `/me` | Dashboard (alertas, recomendados, **MeDashboardPushCta**) |
| `/me/cart` | **Mi Carro** — carrito API + checkout; aceptación legal `CHECKOUT` antes de confirmar |
| `/me/tickets`, `/me/tickets/[ticketId]` | Listado agrupado + **detalle ticket comprador** (`MeBuyerTicketPanel`, impresión, transferencia) |
| `/me/preferences` | Tabs: intereses, productoras, **gastro follows** (`MePreferencesGastro`), favoritos, esperados, notificaciones globales |
| `/me/activity` | Asistidos, reviews, transfers |
| `/me/account` | Perfil, contraseña, **foto de perfil** (`MeAccountAvatarSection`), **Comunicaciones** (`MeAccountCommunicationsSection` — opt-in EMAIL marketing), solicitudes de rol |
| `/me/notifications` | Bandeja in-app + **push** (`MePushNotificationsPanel`) + preferencias alertas (`MePushAlertPreferences` en `InterestsDisclosure`) |
| `/me/orders` | Historial órdenes (fuera del menú principal; ruta viva) |
| `/me/following` | Redirect → `/me/preferences?tab=producers` |

- Hooks: `lib/query/me-portal.ts` (incl. `usePushSubscriptions*`, `useRegisterPushSubscription`, `useSendTestPushNotification`); keys `mePortalKeys` en `lib/query/keys.ts`.
- Push cliente: `lib/push/registerPush.ts`; service worker `public/push-sw.js` (registro `/push-sw.js`).
- Layout: `app/(portal)/me/layout.tsx` + **`PortalLayoutShell`** (`portalKey="me"`); sidebar/mobile nav vía `portalNavConfig` (Slice 7). Usuario maestro (`MASTER_USER_EMAIL`): sidebar acordeón con **todas** las verticales (`MasterPortalSidebar` / `MasterMobilePortalNav`).
- Componentes portal: `MeDashboardAlerts`, `MeRecommendationsSection`, `MePreferencesInterests` + **`InterestsDisclosure`** (acordeones reutilizables); órdenes: `MeOrderDetailSummary`, `MeOrderTicketsList`.
- **Ticket comprador (V2.2):** `components/tickets/` (`BuyerTicketVisual`, `TicketTemplateRenderer`, `DefaultBuyerTicket`, `TicketQrImage`, `TicketEntryStatusBanner`); utilidades `lib/tickets/` (`qr-display.ts`, `qr-image-url.ts`, `ticket-status-ui.ts`); estilos impresión en `styles/globals.css` (`@media print`).
- Ficha gastro pública: `components/gastro/GastroPublicDetailContent` + hooks `lib/query/gastro-public-detail.ts`; **`GastroFollowButton`** → `/me/gastro-follows` (sin favoritos/esperados de evento en ficha restaurante). **V3.3 Etapa 1:** jerarquía CTA en sidebar — `GastroPublicActionCard` (WhatsApp/reserva primario, «Ver descuentos» secundario); sección descuentos con anchor `#gastro-discounts`; claim sigue en `/descuentos/[id]`.
- Portal gastro: dashboard + validaciones (Slice 6). **V3.3 Etapa 4 multi-local:** listado `GastroLocationsList`, selector `GastroLocationSelector` (`?profileId=`), `/gastro/local/nuevo` con copy/snapshot, descuentos/scanners scoped por perfil; detalle/editar descuento con ownership por recurso. **V3.3 Etapa 5:** listado con tabs lifecycle; edición pendiente **no** saca el publicado; ver §7f. **Imágenes GCS:** `GastroLocalForm`, `GastroDiscountForm` (tipo validez: **fecha/rango** con inicio+cierre o recurrente semanal; modo `edit`), `/gastro/contenido`. **Descuentos V2.2:** listado clickeable `/gastro/descuentos`; detalle `/gastro/descuentos/[id]` (`GastroDiscountDetailContent` — métricas, claims, activar/desactivar, estado email); edición `/gastro/descuentos/[id]/editar`. Admin detalle local integra mismo panel de métricas. **Contenido editorial (hotfix 2026-06-23):** `GASTRO_OWNER` no carga lista global de eventos gastro ni muestra select; usa `getMyLocal().publicEventId`. **Subcategorías múltiples (2026-06-23):** `GastroSubcategoryMultiSelect` + sync `EventSubcategory` en evento público. **Cortesías (V2.1):** `/gastro/descuentos/cortesia` muestra fallos de email y `emailConfigured`. Valoraciones: `ManagedReviewsCommentsPage` scope `gastro` + `ManagedPortalReviewAlerts`. Follows: `GastroFollowButton`, `MePreferencesGastro` (toggles web/email por local). Notificaciones descuento: kind `FOLLOWED_GASTRO_NEW_DISCOUNT` en bandeja `/me/notifications`. **Scanner panel:** `ScannerUsersPanel` toast post-creación indica login inmediato en app scanner. **Admin dashboard:** KPI cupones escaneados + sección «Pendientes operativos» (borradores + descuentos gastro).
- Engagement eventos: `EventEngagementRow` en fichas de **eventos** (favoritos / expected-events).
- Checkout autenticado: redirige a `/me/cart` (aceptación `CHECKOUT` vía `POST /me/legal/accept`); invitado `/checkout` y `/checkout/[eventId]` — checkbox obligatorio (declaración; persistencia al tener cuenta). Post-Getnet: **`/checkout/return`** (estado + polling). Getnet **Web Checkout Redirect**: `checkoutUrl` / `redirectUrl` desde API (`feat/v1-s03-api-foundation`).
- **Alias portal Getnet:** `/checkout/success` → return (salvo `orderIds` demo carrito); `/checkout/error` → return `cancelled=1`; `POST /api/getnet/callback` → proxy webhook API — [GETNET_PORTAL_URL_COMPATIBILITY.md](../payments/GETNET_PORTAL_URL_COMPATIBILITY.md).
- **VPS redirect smoke:** checkout app → Getnet hosted checkout OK; webhook portal URL + Basic Auth configurados; primer webhook rechazado por schema (fix `ed0cc3e` en repo) — [GETNET_WEBCHECKOUT_VPS_REDIRECT_SMOKE.md](../payments/GETNET_WEBCHECKOUT_VPS_REDIRECT_SMOKE.md), [GETNET_WEBHOOK.md](../payments/GETNET_WEBHOOK.md).
- **Hoteles (discovery Próximamente, portal + ficha pública Slice 10–11):** `/hoteles` (Próximamente), **`/hoteles/[id]`** — `HotelLocationDetailView` + `GET /public/hotel-locations/by-event/:eventId` (fallback evento hotel); contacto real (WhatsApp/tel/email); sin reservas/checkout. Portal: `/hotel`, `/hotel/editar` (**`HotelProfileForm` con GCS**). Valoraciones `/hotel/valoraciones`. `/categoria/hotel` → 404.

**Eliminado:** `/reventa`, `/dev/seed`, `/dev/local-db`, `lib/local-db/*`.

### Other place details

`PlaceDetailView` remains for **restaurant** and **excursion** (event-style hero, schedule, purchase card). **Hotel** ya no usa `PlaceDetailView`. Do not change those when editing rental-only code.

---

## 7. Key Components

| Component | Location |
|-----------|----------|
| HomeHero, ContentRail, ContentCard | `components/home/` |
| ContentPreviewModal | `components/home/` |
| EventHeroPremium, EventScheduleSection | `components/events/` (events/gastro/excursion/hotel) |
| **RentalProductDetailContent**, **RentalProductHero**, **RentalGalleryThumbnails**, **RentalLocalCard**, **RentalContactCard**, **RentalMobileStickyCta**, **RentalDescriptionBlock** | `components/rentals/` |
| PlaceDetailView | `components/places/` (non-rental) |
| TicketStudioClient | `components/producer/ticket-studio/` |
| OpeningHoursEditor, RentalProductImagesForm | `components/forms/`, `components/rentals/` |
| **ImageUploadHint**, `imageUploadHints.ts` | `components/upload/`, `lib/upload/` — medidas/formato/peso en formularios GCS (V3.1 Slice 1) |
| **FieldCharacterCounter**, `RentalSummaryField` | `components/forms/`, `components/rentals/` — contador resumen 220 y campos con límite (V3.1 Slice 1) |
| **PublicDescriptionBlock** | `components/public/` — preview + «Leer descripción completa» modal (V3.1 Slice 2); `sectionTitle` = copy, `null` oculta h2 (hotfix className) |
| **RentalDescriptionBlock** | wrapper rentals/gastro/excursiones; usa `RENTAL_DETAIL_DESCRIPTION_LABEL` / `RENTAL_DETAIL_SECTION_HEADING_CLASS` en `rentalDetailUi.ts` |
| **contentCardPresentation** | `lib/home/contentCardPresentation.ts` — badges y metadata por vertical; gastro: `getGastroCardSubtitleLine` (propuesta antes que ciudad — Etapa 13.2) |
| **HomeCategoryStrip** | `components/home/` — grid categorías en home; oculto en mobile (`md+` only; Slice 3) |
| **ExcursionDetailInfoGrid** | `components/excursions/` — cards info clave en detalle excursión (Slice 3) |
| **SortableImageList** | `components/upload/` — drag & drop HTML5 + Subir/Bajar fallback (V3.1 Etapa 12.1) |
| **RentalProductImagesForm** | galería con `SortableImageList`; orden → API `sortOrder` |
| **PublicRelatedLinksCard** | `components/public/` — bloque links relacionados seguros (Etapa 12.5) |
| **RelatedLinksFormFields** | `components/forms/` — editor links excursiones/gastro (máx. 5, URL https) |
| **SiteOrganizationJsonLd** | `components/seo/` — schema.org Organization; logo → `/brand/logo.png` |
| **SEO / share metadata** | `lib/seo/brandAssets.ts`, `metadata.ts`, `ogShareImage.tsx`; OG `/brand/og-logo3-black-v2.png`; rutas dinámicas `app/opengraph-image.tsx`, `twitter-image.tsx` |
| **PUBLIC_SUMMARY_MAX_LENGTH** | import desde `@yo-te-invito/shared` — 500 chars resumen (Slice 4) |
| **ExternalLinksFormFields** | `components/forms/` — carga URLs/redes validadas (Slice 6) |
| **PublicExternalLinksCard** | `components/public/` — bloque «Reservas y redes» en fichas gastro/excursión (Slice 6) |
| **ExcursionScheduleFormFields** | `components/excursions/` — horario/duración/días/punto de encuentro en admin excursión (Slice 7) |
| **ExcursionSchedulePublicSections** | `components/excursions/` — secciones públicas horario/encuentro/ubicación/observaciones (Slice 7) |

**Slice 7.5 smoke (estabilización):** revisión estática rutas §7.5 en `docs/audits/V3_1_SLICE_7_5_STABILIZATION_SMOKE.md` — `PublicExternalLinksCard` oculta vacíos; WhatsApp excursión solo en `ExcursionContactCard`.

**Slice 8.5 smoke (subcategorías):** checklist manual UI en `docs/audits/V3_1_SLICE_8_5_SUBCATEGORIES_SMOKE.md` — multi-select solo excursiones; detalle `/excursiones/[id]`; filtros categoría/explore por secundaria.

**Slice 9 admin archivar:** `AdminEventLifecycleActions`, `AdminRentalLocationLifecycleActions`, `AdminExcursionOperatorLifecycleActions`, `AdminArchiveConfirmModal` — `/admin/eventos`, rentals locales, operadores excursión; gastro suspend/activate en `AdminGastroLocationsPageClient`.

---

## 7b. V3.3 Etapa 1 — UX pública / mobile (2026-08, código implementado)

Doc cierre: `docs/audits/V3_3_STAGE_1_PUBLIC_MOBILE_CLOSING.md`. Sin cambios API/Prisma.

### Helpers nuevos

| Archivo | Uso |
|---------|-----|
| `lib/gastro/discount-location-href.ts` | Href discovery descuento → ficha gastro (`getContentDetailHref` + `locationId`) |
| `lib/ui/horizontalScrollClasses.ts` | `HORIZONTAL_SCROLL_RAIL_CLASS` — `touch-pan-x`, `overscroll-x-contain`, snap |
| `lib/categories/subcategoryRailThreshold.ts` | `MIN_SUBCATEGORY_RAIL_ITEMS = 5`, `shouldRenderSubcategoryRail()` |
| `lib/categories/excursionPublicCopy.ts` | Label público **Actividades**; clave técnica `excursion` documentada |
| `lib/categories/subcategoryRailThreshold.test.ts` | Test Vitest preparado — **no ejecutado** (web sin runner configurado) |

### Category landing — rails subcategoría

- `useCategoryCarousels.ts`: query por subcategoría; rail dedicado solo si `shouldRenderSubcategoryRail(count)`.
- **Sin autoplay** — scroll horizontal manual; flechas desktop en `ContentRail` ocultas en mobile.
- Chips: `SubcategoryFilterChip` (diseño V3.3); scroll en `SubcategoryRail`.

### Mobile navigation

- `publicNavConfig.ts`: drawer orden **Home** (`/home`) → **Explore** → **Categorías** (+ verticales).
- `NavbarHomeButton`: visible en todos los viewports.

### Modales

- Dialogs convencionales centrados en mobile (`items-center` en `Modal.tsx`, `ContentPreviewModal`, reviews, admin delete, `PublicDescriptionBlock`, etc.).
- **Drawers/sheets** (`MobilePublicNavDrawer`, `SideSheet`) sin cambio — siguen laterales/bottom según diseño.

### Descuentos discovery

- `GastroDiscountPublicCard`: título + local → ficha gastro.
- `/descuentos/[id]`: página claim conservada; **OG** en `app/(public)/descuentos/[id]/layout.tsx` (`generateMetadata` server).

### Actividades (copy público)

```txt
Public label: Actividades
Technical category key: excursion
Legacy routes: /excursiones/*, /categoria/excursion (sin cambio)
```

Importar labels desde `excursionPublicCopy.ts`; admin puede seguir diciendo «Excursiones» en rutas internas.

### Galerías / scroll táctil

- `EventGallerySection`, `ContentRail`, `GastroDiscountsRail`, `RentalGalleryThumbnails`, `ContentPreviewExpanded` — clases horizontales + imports React client corregidos en estabilización 1.9.

---

## 7c. V3.3 Etapa 2 — Perfil usuario / Avatar (2026-08, código implementado)

Doc cierre: `docs/audits/V3_3_STAGE_2_USER_AVATAR_CLOSING.md`. Sin migración Prisma.

### Persistencia y contrato

- Fuente: `User.preferences.avatarUrl` expuesto en `GET/PATCH /me/account` — **no** mezclar con `ReferrerProfile.avatarUrl`.
- Validación PATCH: URL HTTP(S) ≤2048; data URLs rechazadas.

### Upload GCS

| Pieza | Detalle |
|-------|---------|
| Hook | `useGcsImageUpload` → `useUploadPublicImage` |
| Config | `gcs-image-upload-config.ts` — scope `user`, `entityId` = account id |
| Purpose | `profile` |
| Hint | `imageUploadHints.ts` variant `avatar` (1080×1080, JPG/PNG/WebP) |

### Flujo `/me/account`

```txt
file → POST /uploads/public-image (scope user) → avatarUrl
     → PATCH /me/account → TanStack Query invalidation (mePortalKeys)
     → navbar / reviews / perfil público actualizan vía cache (useMeAccount / API pública)
```

No hay refresh instantáneo por sesión JWT — el navbar usa `useMeAccount` (query cache), no claims de NextAuth.

### Componentes

| Componente | Uso |
|------------|-----|
| `MeAccountAvatarSection` | Gestión avatar: ver, cambiar, quitar, preview, loading/error |
| `UserReviewerAvatar` | Circular + iniciales fallback; sizes `sm`/`md`/`lg` |
| `NavbarUserMenu` | Avatar `sm` cuando existe (`useMeAccount`) |
| `ReviewCard` | Avatar autor en listados públicos |
| `UserReviewerProfileHeader` | Header `/users/[userId]` |

Sin cropper avanzado — `object-fit: cover` en UI.

---

## 7d. V3.3 Etapa 3 — Scanner V3 (2026-08, código implementado)

Doc cierre: `docs/audits/V3_3_STAGE_3_SCANNER_V3_CLOSING.md`. Migraciones Prisma: `20260831120000_gastro_claim_short_code`, `20260831130000_user_scanner_username`.

### Branding PWA (`apps/scanner`)

| Pieza | Detalle |
|-------|---------|
| Nombre | **Yo Te Invito Scanner** / short **YT Scanner** |
| Manifest | `public/manifest.json` — dark `#0a0a0a`, standalone, start `/door` |
| Assets | `lib/scanner-brand.ts`, `ScannerBrandHeader`, logo en `public/brand/logo.png` (copia deliberada desde web) |

### Login Scanner

- `ScannerLoginForm` — **Usuario o email** + contraseña → `POST /auth/login` con `identifier`.
- Legacy: scanners con email siguen logueando por email.

### Operación puerta

| Componente | Rol |
|------------|-----|
| `DoorScannerClient` | Setup/scan, cámara rápida, input short code, offline snapshot |
| `QrCameraScanner` | Escaneo manual por botón (sin loop agresivo) |
| `ScannerOperationalMenu` | Menú operativo |

**Cámara rápida:** 1 target → scan directo; target persistido válido → reabre scan; múltiples targets → selector; `?mode=camera`.

**Input manual:** short code (tickets 8 chars / gastro `XXX-XXX`) o payload QR completo; Enter para validar.

### Portales web

- `ScannerUsersPanel` (producer/gastro) — creación con **username** + password; tabla muestra username (o email legacy).

---

## 7e. V3.3 Etapa 4 — Gastro Multi-local + Approval (2026-08, código implementado)

Doc cierre: `docs/audits/V3_3_STAGE_4_GASTRO_MULTI_LOCAL_CLOSING.md`. Arquitectura: `docs/audits/V3_3_STAGE_4_GASTRO_MULTI_LOCAL_ARCHITECTURE.md`.

**Modelo UI:** una cuenta Gastro gestiona N `GastroProfile` independientes. **No** `GastroOrganization` ni entidad ubicación compartida.

| Pieza | Ubicación |
|-------|-----------|
| Listado locales | `GastroLocationsList` — `/gastro` |
| Selector local activo | `GastroLocationSelector` + `GastroActiveLocationContext` (`?profileId=` en URL) |
| Badge estado | `GastroLocationStatusBadge` — PENDING / ACTIVE / REJECTED / … |
| Crear propuesta | `/gastro/local/nuevo` — checkboxes copiar ubicación/contactos desde perfil existente (`copyFromProfileId`) |
| Editar local | `/gastro/local`, `/gastro/local/editar` — scoped por `profileId` |
| Descuentos list/create | `/gastro/descuentos`, `/gastro/descuentos/nuevo` — `profileId` navegación; selector si N ACTIVE |
| Descuento detalle/editar | `/gastro/descuentos/[id]`, `.../editar` — ownership backend por `discountId`; links preservan `profileId` para volver al listado correcto |
| QR Studio | `/gastro/descuentos/[id]/qr-studio` — CTA **Diseñar QR**; canvas + inspector + presets; `TicketStudioClient` **no** se reutilizó tal cual |
| Scanners | `/gastro/scanners` — picker de local si N perfiles |

**Reglas UX:**

- `?profileId=` = contexto de navegación (dashboard, listados, crear); **no** fuente de autorización.
- Copy/snapshot: prefill ubicación (provincia, ciudad, dirección, lat/lng, `googlePlaceId`) y contactos (teléfono, email, menú/web/booking, `socialLinks`); editar copia **no** modifica origen; imágenes/galería **no** se copian.
- Crear descuento: 1 ACTIVE → auto; N ACTIVE → usuario elige local.
- Portal accesible con perfil PENDING (edición permitida); operación pública/discovery requiere ACTIVE.

**Nullable email (web):** `MeAccount.email` nullable en shared; `/me/account` y checkout manejan ausencia de email (Scanner); sin emails ficticios.

---

## 7f. V3.3 Etapa 5 — Descuentos Gastro V3 (2026-08, código implementado)

Doc cierre: `docs/audits/V3_3_STAGE_5_GASTRO_DISCOUNTS_CLOSING.md`. Auditoría: `docs/audits/V3_3_STAGE_5_GASTRO_DISCOUNTS_AUDIT.md`.

**Regla UX central:** una edición pendiente **no** saca el descuento publicado. Discovery, claims, QR y scanner siguen operando contra `ACTIVE`/`APPROVED`.

| Pieza | Ubicación |
|-------|-----------|
| Listado lifecycle | `/gastro/descuentos` — tabs Activos / Pendientes / Vencidos / Archivados |
| Detalle | `/gastro/descuentos/[id]` — copy pending + acciones archive/unarchive si aplica |
| Editar | `/gastro/descuentos/[id]/editar` — cambio material → pending; no-material/lifecycle puede aplicar ya |
| Admin moderación | compare current vs proposed (`AdminGastroPendingEditPanel`); approve/reject edit |
| Admin create on-behalf | `/admin/gastronomicos/[profileId]/descuentos/nuevo` — target perfil concreto |
| Badges origin | `GASTRO` vs `ADMIN` en listados admin |

**Reglas UX:**

- Tabs distinguen lifecycle; archivo soft (`archivedAt`) no borra claims/métricas.
- Diff admin: publicado vs propuesto; reject deja publicado intacto.
- `?profileId=` sigue siendo navegación (Etapa 4); autorización por `discountId`.

---

## 7g. V3.3 Etapa 6 — QR Studio (2026-08, código implementado)

Doc cierre: `docs/audits/V3_3_STAGE_6_QR_STUDIO_CLOSING.md`. Auditoría: `docs/audits/V3_3_STAGE_6_QR_STUDIO_AUDIT.md`.

**Regla UX central:** el diseño es presentación. QR payload, `qrToken`, valor de `shortCode` y lifecycle del descuento **no** se editan en Studio.

| Pieza | Ubicación |
|-------|-----------|
| Studio Gastro | `/gastro/descuentos/[id]/qr-studio` — `GastroQrStudioClient` + `GastroQrStudioCanvas` |
| Renderer | `DiscountTemplateRenderer` — template + gastro + discount + claim |
| Fallback | `GastroDiscountVisualCoupon` → `GastroDiscountQrCard` si no hay template / inválido / error React (`VisualRenderErrorBoundary`) |
| Claims | `/me/descuentos` y `/descuentos/reclamo/[claimId]` usan el renderer custom si el mapping es válido |
| Presets | Clásico / Minimal / Premium / Promoción (JSON constantes; copy al aplicar) |
| Admin preview | `AdminGastroDiscountVisualPreview` en detalle admin (sin editor Admin completo) |
| Ticket Studio | `TicketStudioClient` **no modificado** |

**Reglas UX:**

- Guardar explícito (sin autosave). Restablecer = DELETE template → fallback.
- Mobile: preview + preset + guardar; copy de que el drag es más cómodo en desktop.
- Bindings canónicos no se pueden quitar (beneficio, título, código corto).
- Print: `window.print()` (sin PNG/PDF server).

Arquitectura: UI → TanStack Query → `GastroRepo` / `AdminGastroRepo` → `ApiRepository`. Sin fetch directo.

---

## 7h. V3.3 Etapa 7 — Actividades + Cupones QR (2026-08, código implementado)

Doc cierre: `docs/audits/V3_3_STAGE_7_ACTIVITY_COUPONS_CLOSING.md`. Auditoría: `docs/audits/V3_3_STAGE_7_ACTIVITY_COUPONS_AUDIT.md`.

Copy público **Actividades**; rutas técnicas **`/excursiones/*`**. No hay `/actividades/*` en esta etapa. Custom QR Studio Activity **diferido** (V1 = fallback `ActivityCouponQrCard`).

| Pieza | Ubicación |
|-------|-----------|
| Admin cupones | `/admin/excursiones/operadores/[operatorId]/cupones/...` — CRUD + metrics (V1 ADMIN only; sin portal operador) |
| Ficha pública | `/excursiones/[id]` — sección **Beneficios / Cupones** (`ActivityCouponsPublicSection`) |
| Claim | `/excursiones/cupones/[id]` |
| QR / short code | `/excursiones/cupones/reclamo/[claimId]` |
| `/me` | `/me/descuentos` — dos bloques (Gastronomía + Actividades), dos queries |
| Scanner PWA | Target `EXCURSION_OPERATOR`; `discounts[]` es UX; autorización server-side `canScannerAccessActivityCoupon` |
| Card QR | `ActivityCouponQrCard` (no reutiliza `GastroDiscountQrCard` ni Studio Gastro) |

---

## 7i. V3.3 Etapa 8 — Campañas Email / WhatsApp (2026-08, código implementado)

Doc cierre: `docs/audits/V3_3_STAGE_8_CAMPAIGNS_CLOSING.md`. Auditoría: `docs/audits/V3_3_STAGE_8_CAMPAIGNS_AUDIT.md`.

**WhatsApp:** canal visible en Admin; envío real **NOT CONFIGURED** (provider pending). Email campaigns operativas.

| Pieza | Ubicación |
|-------|-----------|
| Comunicaciones cuenta | `/me/account` — `MeAccountCommunicationsSection` (opt-in EMAIL marketing) |
| Unsubscribe público | `/baja-promos?token=...` — GET preview + confirmación → POST |
| Listado campañas | `/admin/campanas` |
| Nueva campaña | `/admin/campanas/nueva` — draft, content picker, canal, segmento, copy, preview |
| Detalle / envío | `/admin/campanas/[id]` — eligible estimate, confirm send, results, deliveries paginadas, cancel |

Arquitectura: UI → TanStack Query → repositories → `ApiRepository` → Nest API. Sin fetch directo.

---

## 7j. V3.3 Etapa 9 — Liquidaciones Admin (2026-08, código implementado)

Doc cierre: `docs/audits/V3_3_STAGE_9_SETTLEMENTS_CLOSING.md`. Auditoría: `docs/audits/V3_3_STAGE_9_SETTLEMENTS_AUDIT.md`.

**Semántica UI:** separar **BASE**, **CASH**, **BARTER CREDIT** — nunca sumar cash received + crédito como “total cobrado”. `CLOSED` ≠ “Pagado”. Activity: saldo visible; sin CTA consumo cortesía.

| Pieza | Ubicación |
|-------|-----------|
| Listado liquidaciones + reporting mensual | `/admin/liquidaciones` |
| Detalle settlement | `/admin/liquidaciones/[id]` — generate, refresh, allocate CASH/BARTER, close, transfers, audit panel |
| Acuerdos comerciales | `/admin/liquidaciones/acuerdos` |
| Nuevo acuerdo | `/admin/liquidaciones/acuerdos/nuevo` |
| Créditos / ledger | `/admin/liquidaciones/creditos` — balance, entries, adjustment, reversal |
| Cortesía con funding | `/admin/gastronomicos/[profileId]/cortesia` — crear cortesía debitando ledger (ADMIN) |

Shared: `packages/shared/src/benefit-settlement-admin.ts`, `benefit-settlement-reporting.ts`. Hooks/repos: `lib/query/benefit-settlements.ts`, `benefit-reporting.ts`; `AdminBenefit*` en `ApiRepository`.

---

**Etapa 12 extras:** `/admin/hoteles` archivar/restaurar; cards excursión con `getExcursionCardScheduleLine`; doc `docs/audits/V3_1_STAGE_12_*`.

| **ExcursionSubcategoryMultiSelect** | `components/excursions/` — multi-select chips excursiones; principal = primera (Slice 8) |
| Reviews V2 (público + portales) | `components/reviews/` — filtros públicos `PublicReviewsFiltersBar` + hooks `usePublicEntityReviewsState` / `useUserPublicReviewsState`; `EventReviewsSection`; perfil `/users/[userId]`; portales `ManagedReviewsCommentsPage` (URL query en productor/gastro/hotel, chips + orden/respuesta/disputa/estado); `ReviewReplyModal` |
| Comentarios productora | `components/producer/comments/` (`ProducerCommentsPage` → `ManagedReviewsCommentsPage`, filtros rápidos, resumen API) |
| Perfil productor (portal) | `components/producer/profile/` (`ProducerProfilePage`, `ProducerIdentityForm` + `ProducerImagesForm` con GCS, `ManagedReviewSummary`, `ProducerProfilePublicPreview`, `producer-profile-completeness.ts`) |
| Dashboard productor | `components/producer/dashboard/` (`ProducerDashboardClient`, KPIs, engagement, alertas estado evento; **sin** `ProducerDashboardQuickLinks`) |
| Valoración B2B | `CommercialReviewPanel`, `CommercialAspectBreakdown` |
| **Navbar V2** | `components/Navbar.tsx` — logo → `/categorias`, casita → `/home`, Explorar (`md+`), ciudad (`NavbarCitySelector` / drawer mobile), carro (`NavbarCartButton` + `useNavbarCart`), menú usuario (`NavbarUserMenu`) o drawer `NavbarMobileNav` + `MobilePublicNavDrawer`. Config: `lib/navigation/publicNavConfig.ts`, `userNavConfig.ts`. **Footer:** variantes por ruta (`footerVisibility.ts`, `RouteAwareFooter`); legales `footerLegalLinks.ts`; contacto `usePublicPlatformConfig` → `GET /public/platform-config` (no `/admin/config`). A11y: `useOverlayA11y`, `navA11yClasses`. Docs: `docs/audits/NAVBAR_RESPONSIVE_AUDIT.md`, `PUBLIC_FOOTER_AUDIT.md` |
| Portales nav | `PortalLayoutShell`, `PortalSidebar` (desktop), `MobilePortalNav` (mobile por portal); config `lib/navigation/portalNavConfig.ts` |
| Portales layout (Legales V2) | `PORTAL_BODY_CLASS` en `app/(portal)/*/layout.tsx` (`max-w-screen-2xl`, padding responsive); `PortalPageProvider` + `PageContainer` sin segundo `max-w-6xl` dentro de portales |
| Usuario maestro nav | `lib/navigation/masterUser.ts` — inicio portal → `/me`; menú acordeón multi-vertical en todos los portales |
| Dashboard admin | `components/admin/dashboard/` — `AdminDashboardClient`, KPIs, cola, accesos; hook `lib/query/admin-dashboard.ts` |
| Eventos admin | `components/admin/events/` — `AdminEventsPageClient`, filtros URL, tabla + cards mobile |
| Auditoría admin | `components/admin/audit/` — `AdminAuditPageClient`, `AdminAuditFilters`, tabla + cards, `AdminAuditMetadataPreview`; hook `lib/query/admin-audit.ts` |
| Disputas admin | `components/admin/review-disputes/` — `AdminReviewDisputesPageClient`, filtros URL (`useAdminReviewDisputeUrlFilters`), tabla desktop + cards mobile, panel detalle con confirmaciones (aceptar/rechazar/marcar en revisión/ocultar/restaurar/réplica), enlace a `/admin/auditoria`; `adminReviewDisputesKeys` + `AdminReviewDisputesRepo` |
| Alertas valoraciones | `ManagedPortalReviewAlerts` en dashboard productor y portal gastro; labels en `/me/notifications`; preferencias `notifyManagedReviews` / `notifyReviewEngagement` en `MePushAlertPreferences` |
| Reputación admin | `/admin/reviews` — `AdminReviewsReportPageClient`, KPIs, tabla por vertical, señales problemáticas, top disputas, export CSV; hook `useAdminReviewsReport` |
| Usuarios admin | `components/admin/users/` — `AdminUsersPageClient`, filtros URL, tabla + cards mobile, badges rol/perfiles; cambio de rol con confirmación; **eliminar usuario** (`AdminUserDeleteModal`, preflight + confirmación fuerte); **eliminación profunda** (`AdminDeepDeleteButton` → `AdminDeepDeleteModal`); cuenta maestro / self-delete sin acción; hooks `lib/query/admin-users.ts`, `lib/query/admin-deep-delete.ts` |
| Subcategorías admin | `components/admin/subcategories/` — `AdminSubcategoriesPageClient`, tabs por vertical, CRUD vía `SubcategoriesRepo`, hotel `AdminHotelComingSoonPanel`; banners editoriales `AdminCategoryEditorialBannerPanel` + eventos `AdminCategoryBannerPanel`; hooks `useAdminSubcategories`, `useCategoryHeroBanner` |
| Productora eventos | `ProducerEventCreateForm` / `ProducerEventEditForm` — wizard 3 pasos (`ProducerEventWizardProgress`, `wizardStep`); toggle simple/multi-fecha paso 2 + `EventOccurrencesEditor` (V3.1 Etapa 7); `ProducerEventPublicationLegalNotice` paso 3 (aceptación `EVENT_PUBLICATION` + bloqueo envío a revisión — Etapa 11); hooks `lib/query/producer-event-legal.ts`; ticket types post-create en `/producer/events/[id]` (tabs por fecha si multi-fecha) |
| Ratings públicos 5/5 | `lib/reviews/ratingDisplay.ts` — visual 5 ↔ interno 10; formularios, filtros, admin UI, JSON-LD `bestRating: 5` (Etapa 3) |
| ContentCard editorial | `components/home/ContentCard.tsx` — fase 2 por vertical: evento (fecha afiche, productora, precio), excursión, gastro (rating), rental (CTA) |
| PublicSearchBar | `components/public/PublicSearchBar.tsx` — búsqueda compacta → `/explore?q=...` (Etapa 2) |
| **QA pre-deploy V3.1** | Slice 14 — builds OK; QA manual browser pendiente (`V3_1_PRE_DEPLOY_QA_CLOSING.md` §6) |
| **Admin gastro → discovery** | Cards gastro → `/restaurants/[publicEventId]` (`getContentDetailHref`); admin canónico `/gastronomicos/[profileId]`; sin redirect Next `/restaurants`→`/gastronomicos` (`V3_1_HOTFIX_GASTRO_PUBLIC_LINKS.md`) |
| **Legales admin** | `components/admin/legal/` — `/admin/legales` (tabla desktop `md+` con `overflow-x-auto` + `min-w-[900px]`; cards `md:hidden`), detalle, versiones; `LegalDocumentsRepo` + `lib/query/admin-legal-documents.ts` |
| **Legales público** | `components/legal/` — `/legal/[slug]` (server fetch, ISR); preview Markdown |
| **Registro V2** | `RegisterWizard`: cuenta → perfil → paso por tipo → legales SIGNUP (todos los docs de `/public/legal/requirements?profileType=`, incl. términos comerciales) → `POST /auth/register` → `/login?registered=1&verifyEmail=1`; `register-wizard-copy.ts` (copy legal por perfil); rol post-login vía `rolePortalHome` |
| **Aceptación legal (reutilizable)** | `LegalFlowAcceptanceBlock`, `LegalAcceptanceCheckboxList`, `PortalLegalPendingBanner`; `public-legal-requirements.ts`, `me-legal.ts`; `RegisterWizard`, checkout, portales |
| **Footer público** | `components/footer/*` + `RouteAwareFooter` — variantes full/minimal/hidden; refresh 2026-06-23 (`772a227`): `FooterBrandBlock`, `FooterInstagramHighlight`, `FooterContactBlock`, `FooterLegalSection` inline, `FooterDeveloperCredit`; config `footerPublicConfig.ts`; contacto `usePublicPlatformConfig`; smoke `docs/audits/PUBLIC_FOOTER_SMOKE.md` |
| **Portal legales** | `PortalLegalPendingBanner` — `PORTAL_ACCESS` residual (términos comerciales ya en SIGNUP desde `b7be41d`); `portalLegalProfile.ts` |
| **Markdown legal** | `LegalMarkdownPreview` — subset seguro, sin `dangerouslySetInnerHTML`; SSR público vía `fetchPublicLegalDocument` |
| **QA / ops** | Smoke manual `docs/dev/LEGAL_ADMIN_QA_SMOKE.md`; módulo `docs/legal/LEGAL_ADMIN_MODULE.md` |
| Portal usuario push | `components/me/MePushNotificationsPanel`, `MePushAlertPreferences`, `MeDashboardPushCta`, `InterestsDisclosure` |
| Ticket comprador | `components/tickets/*`, `components/me/MeBuyerTicketPanel`, `MeTicketListCard` |

**QR comprador:** payload `yti:v1:<hex>` sin transformar; imagen vía API externa con tamaño mínimo 200px (`MIN_QR_DISPLAY_PX`). No alterar sin auditar scanner PWA.

---

## 7a. Category landing (`/categoria/[category]`)

- **Rutas:** `event` | `gastro` | `rental` | `excursion` — `CategoryLandingPage` / `EventDiscoveryContent` (eventos + vista fecha/calendario).
- **Estructura:** `CategoryHeroBanner` → `CategoryLandingEditorial` → `SubcategoryRail` (`SubcategoriesRepo.listPublic`, sin `hotel`) → carruseles propios (`useCategoryCarousels`) → `CrossCategoryRails` (otras 3 categorías, `getCrossCategoryRails`).
- **Carruseles eventos:** Destacados, Próximos, Nuevos. **Otras categorías:** Destacados, Mejor puntuados (si aplica), Recientes/Nuevos.
- **Ver más:** carruseles propios → `/explore?category=…` (+ `subcategoryId` si filtra); cruzados → `/categoria/{otra}`.
- **Query:** `?subcategory=` o `?subcategoryId=` (slug o id). Cards: `ContentCard` con `fromPrice` / `producerName` / `subcategoryName`.

## 7e. Navbar y navegación responsive (V2 — 2026-05)

- **Público desktop:** `[Logo /categorias] [🏠 /home] [Explorar] [Ciudad]` + tema + notificaciones (`lg+`) + carro + menú cuenta.
- **Público mobile:** `[Logo] [Carro] [☰]` — links y cuenta en `MobilePublicNavDrawer`; ciudad en drawer.
- **Menú cuenta:** Inicio según rol (`rolePortalHome.ts` — ej. `/me`, `/admin`, `/producer`); maestro → `/me` + sidebar multi-portal; ADMIN no maestro: solo Panel admin; comprador: tickets + cuenta.
- **Portales:** sidebar vertical `md+`; mobile `MobilePortalNav` por ruta; sin scroll horizontal en navbar (`overflow-x-clip`, `scroll-padding-top` global).
- **Navbar (2026-06-15):** sin selector de ciudad — navegación + carrito + menú usuario. Filtro ciudad solo en `/explore` (`ExploreCityFilter`, labels legibles, dedupe). Doc: `V3_1_STAGE_16_EXPLORE_CITY_FILTER_CLOSING.md`.
- **Dropdown usuario:** panel en portal (`fixed`, `z-[60]`) — no expande altura del navbar.
- **Usuario maestro** (`packages/shared` `MASTER_USER_EMAIL`): `MasterPortalNavSections` — acordeones Usuario / Productora / Administración / Gastronómico / Hotel / Referido.

## 7b. Category gateway (post-splash)

- **Rutas:** `/` (splash + gateway si `shouldShowIntro()` en `introStorage.ts`, 24h) y `/categorias` (reentrada desde logo navbar).
- **Splash:** `SplashIntro` — asset `/brand/logo_2.png`, scan reveal, **sin audio**; logo ~70% canvas (`88e7bb7`); «Replay Intro» en `/home` → `/`.
- **UI:** `CategoryGatewayScreen` — hero poster, grilla 2×2 (`CATEGORY_GATEWAY_OPTIONS`), footer a `/home` y `/explore`.
- **Navegación categoría:** `getCategoryGatewayHref` → `/categoria/{event|gastro|rental|excursion}` (sin hotel en grilla).
- **Config:** `lib/home/categoryGatewayConfig.ts` — copy, imágenes Unsplash, `CATEGORY_GATEWAY_PATH`.

## 7c. Ticket Canvas vs ticket comprador

| Área | Ruta / código | Rol |
|------|----------------|-----|
| **Studio productor** | `/producer/events/.../ticket-studio`, `TicketStudioClient` | Diseño plantilla (`TicketTemplate` JSON + zona QR). **Etapa 6 no lo modificó.** |
| **Vista comprador** | `/me/tickets/[ticketId]` | Render plantilla o fallback; imprimir; estado de ingreso |

Doc: `docs/tickets/TICKET_CANVAS_STUDIO.md`, `docs/tickets/TICKET_TEMPLATE_QR_ZONE.md`.

---

## 8. Home / Landing

- `HomeLanding` + `useHomeCarousels`: editorial rails (recomendados, trending, nuevos, cerca de ti) + **4 carruseles por categoría** (`event`, `gastro`, `rental`, `excursion`) con **Ver más** → `/categoria/[category]`.
- `lib/home/homeDiscoveryConfig.ts` — tabs hero y definición de rails (sin hotel en discovery principal).
- Path A (anonymous): tabs hero 4 categorías + `HomeCategoryStrip`; hoteles en bloque **Próximamente** (`HomeHotelsComingSoon`).
- Path B (logged-in + preferences): “Para vos”, favoritos, rails reordenados por `preferredCategories` (sin hotel).
- Cards: `fromPrice` / `producerName` vía `ContentCard` (API Slice 2).
- Carril trending home: **«Lo más visto»** — `GET /public/events/trending` (orden por `viewCount` en API).

---

## 8b. Explore (`/explore`)

- `ExplorePageContent` + `useExploreUrlFilters` — filtros en URL: `q`, `category`, `subcategoryId`, `city`, `from`, `to`, `page`.
- **Buscador:** `PublicSearchBar` → `/explore?q=...` (home + explore); filtros avanzados en panel «Más filtros».
- **Filtros UI:** chips de categoría (`SubcategoryFilterChip` / `SubcategoryRail` en categorías); pills horizontales con scroll.
- `useExploreEvents` → `GET /public/events/search` (misma metadata que listados: `fromPrice`, `producerName`, `subcategoryName`).
- Subcategorías: `usePublicSubcategories(category)`.
- Estados: loading skeleton, empty, `QueryError`.

### Fechas en UI pública (V3.1 Etapa 2)

- `lib/public/publicContentDates.ts` — `shouldShowPublicEventDate(category)`: solo `event` muestra badge `startAt` en cards/modal.
- `contentCardPresentation.getContentCardDateLabel` usa esa regla; fichas place no muestran `EventScheduleSection` fuera de eventos.

## 8c. Descubrimiento público — cerrado

Bloque checklist V2 cerrado (Slices 1–8). Resumen: gateway → categorías/home/explore; sin hotel en discovery principal; rentals sin copy de alojamiento; visibilidad eventos vencida en API. Audit: `docs/audits/PUBLIC_DISCOVERY_AUDIT.md`.

## 8c2. Mejoras visuales V3.2 — cerrado código (2026-07-31)

Checklist: `docs/dev/Yo_Te_Invito_Checklist_V3_2_Mejoras_Visuales.md` · QA: `docs/audits/V3_2_QA_CLOSING.md`.

| Pieza | Notas |
|-------|--------|
| Category hero | Más alto + autoplay 3500 ms (`CategoryHeroBanner`); Home sin timer |
| Cards | `contentCardPresentation` — compacta título/resumen/tags/★-carita; hover/modal por vertical |
| Gastro cards | Sin badge `Gratis`; beneficio tipado; vigencia weekly; sin mini-preview `gastroPromo*` |
| Ciudad | `SearchableCombobox` en `ProvinceCitySelect` / preferencias / Explore |
| Suggest | `PublicSearchBar` → `GET /public/events/suggestions` (debounce 300 ms) |
| Reviews | Caritas 1–5 visual; Ver más / Valorar colapsados; DB 1–10 |
| Mapa | Embed lazy en `EventLocationModal` (no carruseles) |
| Admin pendientes | `AdminPendingReviewSection` (tabs; sin borrar `pendingEvents`) |
| Banner gastro | Hasta 3 descuentos `isGastroDiscountValidToday` en playlist |
| Event/Gastro | **Próximamente** público; preview por rol: ADMIN ambos; `PRODUCER_OWNER`/`PRODUCER_STAFF` → event; `GASTRO_OWNER` → gastro (`category-availability.ts`); sitemap sin `/categoria/event\|gastro` |
| **Caché HTML público** | Hotfix: `(public)` `force-dynamic` + `revalidate=0` + headers no-store en discovery (`V3_2_HOTFIX_PUBLIC_CACHE_CLOSING.md`) — evita `s-maxage=31536000` post-deploy |
| **Horarios gastro overnight** | Hotfix `920c5d7`: `opening-hours.ts` + `GastroLocalForm` `hoursError` separado (`V3_2_HOTFIX_GASTRO_OVERNIGHT_HOURS_CLOSING.md`) |
| **Auth resend verify** | Login: botón reenvío en `EMAIL_NOT_VERIFIED`; hook `useResendVerificationEmail`; `/verify-email` copy + CTA login |

Reactivar Event/Gastro: `CATEGORY_PUBLIC_AVAILABILITY` → `'public'` + sitemap + nav.

## 8d. Gastro y Hoteles V2 — cerrado (2026-05-22)

**Gastro V2 (operativo):** discovery (`/categoria/gastro`, explore), ficha `/restaurants/[id]` (`GastroPublicDetailContent`), portal `/gastro` (dashboard, `/gastro/contenido` Prisma, descuentos, validaciones, **`/gastro/scanners`** usuarios scanner — Etapa 5.2, valoraciones), follows + `FOLLOWED_GASTRO_NEW_DISCOUNT`, QR/scanner (`test:gastro-discount-qr`, `test:gastro-discount-scan`, `test:gastro-discount-expiry`). **Cupones usuario:** `/me/descuentos` — bloque **Gastronomía** (`GastroDiscountVisualCoupon` + fallback `GastroDiscountQrCard`) y bloque **Actividades** (`ActivityCouponQrCard`; query `me/activity-coupons`). Claim gastro `/descuentos/reclamo/[claimId]`; claim actividad `/excursiones/cupones/reclamo/[claimId]`. Helpers gastro: `lib/gastro/discount-status-ui.ts`. Sin LocalDB ni `fetch` en UI.

**Scanner (V3.1 Etapa 5 — cerrada):** portales web — `ScannerUsersPanel` (`/producer/scanners`, `/gastro/scanners`), `ScannerPwaCta` (dashboard productora/gastro + panel scanners); repo `scannerAccounts` + `lib/query/scanner-accounts.ts`; nav `portalNavConfig`. PWA `apps/scanner`: `/door` (`DoorScannerClient`), `QrCameraScanner` (`html5-qrcode`), `public/manifest.json`, pestaña Manual, picker desde `GET /scanner/scan-targets`, persistencia `scanner:lastEventId` / `scanner:lastDiscountId`. Auth dev: `X-Dev-User-Id`. Producción: `NEXT_PUBLIC_SCANNER_APP_URL` → `https://scanner.yoteinvito.club/door`. Doc: `docs/audits/V3_1_STAGE_5_CLOSING.md`.

**Scanner PDF + offline (V3.1 Etapa 6 — cerrada 2026-06-10):** Web — `TicketListPdfDownload` en `/producer/events/[eventId]` (`lib/producer/download-ticket-list-pdf.ts`). PWA — IndexedDB `ScannerOfflineDB` v2 (`lib/db/offline-scanner.ts`), snapshot `GET /scanner/events/:id/snapshot`, sync `POST /scanner/offline-validations/sync`, componentes `ScannerConnectionStatus`, `OfflineConflictPanel`, CTAs guardar/borrar/sync/PDF en `DoorScannerClient`. Doc: `docs/audits/V3_1_STAGE_6_SCANNER_OFFLINE_CLOSING.md`.

**Eventos multi-fecha (V3.1 Etapa 7 — cerrada 2026-06-10):** Productora — toggle simple/multi en wizard, `EventOccurrencesEditor`, `TicketTypesEditor` con tabs por fecha (`lib/producer/event-occurrences.ts`). Público — `EventDateSelector` en `/events/[eventId]`, `EventPurchaseCard` + `useAddToCart` con `occurrenceId`. Comprador — fecha de función en `MeTicketListCard` / `DefaultBuyerTicket`. Admin — badge «Multi-fecha» en listado. Scanner PWA — selector de fecha + UX `WRONG_OCCURRENCE` en `DoorScannerClient`. Doc: `docs/audits/V3_1_STAGE_7_MULTI_DATE_EVENTS_CLOSING.md`.

**Transferencia de entradas (V3.1 Etapa 9 — cerrada 2026-06-10):** `/me/tickets/[ticketId]` — `TicketTransferPanel`; `/me/ticket-transfer/[token]` — aceptar/rechazar; `/me/activity?tab=transfers` — `TransferOfferRow`; errores ES en `lib/me/ticket-transfer-labels.ts`. Doc: `docs/user/TICKET_TRANSFER.md`, cierre `V3_1_STAGE_9_TICKET_TRANSFER_CLOSING.md`.

**Cambio de fecha entrada (V3.1 Etapa 8 — cerrada 2026-06-10):** `/me/tickets/[ticketId]` — `TicketDateChangePanel` (opciones, solicitud, historial). Productora — `ProducerTicketDateChangesPanel` en `/producer/events/[eventId]`. Orden — badge «Fecha modificada» en `MeOrderTicketsList`. Notificaciones — kinds `TICKET_DATE_CHANGE_*` en `/me/notifications`. Doc: `docs/tickets/TICKET_DATE_CHANGE_POLICY.md`, cierre `V3_1_STAGE_8_TICKET_DATE_CHANGE_CLOSING.md`.

**Hoteles V2 (liviano):** discovery **Próximamente** (sin tile en gateway 2×2, sin carrusel home, subcategorías `comingSoon`); portal operativo `/hotel` + `/hotel/editar` (`PATCH /hotel/me`, completitud); ficha pública `/hoteles/[id]` informativa (`HotelLocationDetailView`, API pública); `/hoteles` listado Próximamente. Sin reservas/checkout en plataforma.

**E2E:** `pnpm e2e:hotel` — `e2e/hotel.spec.ts`; `E2E_HOTEL_*` (skip si faltan); doc `docs/hotel/HOTEL_E2E.md`.

Auditoría: `docs/audits/GASTRO_HOTELES_V2_AUDIT.md` · QA/scripts: `docs/guides/SMOKE_TESTS_GUIDE.md` § Gastro/Hoteles · checklist V2 § Gastro y Hoteles.

**Rentals V2 (checklist § Rentals):** WhatsApp por local, cards discovery, subcategorías, anti-alojamiento, detalle mobile — ver `CONTEXT_PENDIENTES.md` § E.

## 8f. Footer público V2 — cerrado (2026-05-24, refresh 2026-06-23)

| Capa | Implementado |
|------|----------------|
| Visibilidad | `footerVisibility.ts` → `full` \| `minimal` \| `hidden`; `RouteAwareFooter` en root layout |
| UI | `components/footer/*` — marca, Instagram highlight (`FooterInstagramHighlight`), contacto, legales inline, crédito dev |
| Contacto | `usePublicPlatformConfig` → `GET /public/platform-config`; fallback placeholder |
| Gateway | `/categorias`: global `hidden` + `CategoryGatewayFooter` |
| Legal | `/legal/*`: `minimal` + nota versión en `LegalDocumentPage` |
| Refresh | Commit `772a227` — layout 3 columnas, estilos `footerStyles.ts`, config simplificada |

**Docs:** `docs/audits/PUBLIC_FOOTER_AUDIT.md`, `PUBLIC_FOOTER_SMOKE.md`, `PUBLIC_FOOTER_CLOSING_AUDIT.md`.

## 8e. Legal Admin — cerrado (2026-05-24, Slices 1–8)

Módulo técnico **cerrado**; contenido base en `docs/legal/` importable como borrador (`seed:legal-content`). Publicación y aprobación cliente pendientes.

| Capa | Implementado |
|------|----------------|
| Admin | `/admin/legales`, editor borrador, preview Markdown seguro, publicación con confirmación, historial versiones |
| Público | `/legal/[slug]` — solo `PUBLIC` + `PUBLISHED`; `fetchPublicLegalDocument` (ISR 60s) |
| Aceptación | `RegisterWizard` (`SIGNUP` — generales + términos del perfil antes de crear cuenta), `/me/cart` + checkout (`CHECKOUT`), banner portales (`PORTAL_ACCESS` residual) |
| Footer | Enlaces estables a slugs públicos + contacto vía `GET /public/platform-config` (`usePublicPlatformConfig`, fallback placeholder documentado) |

**Hooks/repos:** `LegalDocumentsRepo`, `admin-legal-documents.ts`, `me-legal.ts`, `public-legal-requirements.ts`.

**Smokes API:** `test:legal-documents`, `test:me-legal-acceptance`, `smoke:legal` (requiere API + `DEV_AUTH_ENABLED` o JWT).

**Docs:** `docs/legal/LEGAL_ADMIN_MODULE.md` (referencia), `docs/dev/LEGAL_ADMIN_QA_SMOKE.md` (manual), `docs/audits/LEGAL_ADMIN_AUDIT.md` (auditoría inicial).

**Pendiente producto:** redacción profesional, bloqueos duros en acciones sensibles del portal, migrar avisos hardcoded (transferencia/referidos).

---

## 9. Domain Rules (frontend)

- Ticket/order/scan/event statuses: `lib/domainLabels.ts`, `StatusBadge` — do not invent values.
- Rentals are **not events** in UX: no event-style “Horarios” section on rental detail unless real bookable slots exist.

---

## 10. Dev, E2E y datos

### Producción VPS (Mayo 2026)

| Dato | Valor |
|------|--------|
| Web | `https://yoteinvito.club` |
| API (`NEXT_PUBLIC_API_BASE_URL`) | `https://api.yoteinvito.club` |
| Scanner (`NEXT_PUBLIC_SCANNER_APP_URL`) | `https://scanner.yoteinvito.club/door` |
| NextAuth (`NEXTAUTH_URL`) | `https://yoteinvito.club` |
| Checkout | Provider **DEMO** (sin Getnet prod) |

Runbook: [`docs/deploy/DONWEB_PRODUCTION_RUNBOOK.md`](../deploy/DONWEB_PRODUCTION_RUNBOOK.md). Pendiente: smoke dominio real, legales bootstrap → contenido aprobado.

**Google Maps (prod 2026-06-01 + GEO 2026-06-23):** `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` en VPS (mapa JS). **Geocoding server-side:** `GOOGLE_GEOCODING_API_KEY` en API. **Georef:** `useGeoProvinces` / `useGeoLocalities` → `ProvinceCitySelect` (dedupe nombres, localidad manual + fallback catálogo). **Mapa:** `AddressMapPicker` — ref input + `composeFullAddress` + campo `query`; pin `mapEpoch` + `panTo`. Display público: `formatPublicLocationDisplay`. Hotfixes: `ea53f72`, `5353ae2`. Docs: [`GEO_MAPS_STAGE_CLOSING.md`](../audits/GEO_MAPS_STAGE_CLOSING.md).

**Branding metadata (2026-06-23):** favicon `/brand/logo.png` (metadata `icons` + manifest); share `/brand/og-logo3-black-v2.png` en root + `/home`; intro solo `logo_2.png`. Ver §3 Branding. Share WhatsApp/OG verificado en prod (2026-06-23).

**Storage imágenes (prod 2026-05-31):** GCS `yti-prod-public-assets`; `useGcsImageUpload` en rentals, admin eventos/excursiones, productora, gastro, hotel, **avatar usuario** (`scope: user`). [`GCS_STORAGE_STRATEGY.md`](../deploy/GCS_STORAGE_STRATEGY.md) §17–22. Ops pendiente: data-URL/orphans (incl. avatars reemplazados — deuda no bloqueante).

**SEO técnico (prod 2026-06-01):** `robots.ts` + `sitemap.ts` activos; metadata global y fichas; canonical; JSON‑LD verticales + local Maps. GSC: propiedad `yoteinvito.club` verificada, sitemap enviado. Pendiente no bloqueante: procesamiento GSC, CWV, Rich Results Test. [`SEO_TECHNICAL_AUDIT.md`](../audits/SEO_TECHNICAL_AUDIT.md) · [`SEARCH_CONSOLE_SEO_RUNBOOK.md`](../deploy/SEARCH_CONSOLE_SEO_RUNBOOK.md).

- **Persistencia:** solo API — no `lib/local-db`, no `/dev/seed`, no `/dev/local-db`.
- **Subcategorías (estructura):** `pnpm --filter api run seed:subcategories`.
- **Documentos legales (catálogo):** `pnpm --filter api run seed:legal-documents` (idempotente; sin auto-publish).
- **Contenido legal (Markdown):** `pnpm --filter api run seed:legal-content` — ver `docs/legal/README.md`.
- **Cleanup contenido:** `pnpm db:cleanup-content` (preserva `felipe.e.salom@gmail.com`).
- **Dev UI:** `/dev/scanner-sim` (simulación escaneo QR).
- **Login y renovación de sesión (V3.4-E3.2):** NextAuth → `POST /auth/login` (1 sola llamada en `authorize`); `refreshToken` opaco custodiado únicamente dentro del JWE `HttpOnly` de NextAuth (`lib/auth/serverRefresh.ts`, jamás en `session.user` ni `localStorage`); renovación proactiva single-flight + sincronización multi-pestaña (`lib/auth/clientRefreshCoordinator.ts` + `ApiSessionExpiryWatcher`); `ApiClient` renueva en pre-flight y reintenta `401` solo una vez en `GET`/`HEAD` (nunca reejecuta mutaciones `POST`/`PUT`/`PATCH`/`DELETE`); si la sesión expira definitivamente, `signOut({ redirect: false })` + toast E3.1 sin perder borradores. Scanner PWA usa rutas `/api/scanner-auth/{login,refresh,logout}` con cookie `HttpOnly; SameSite=Strict` (`yti_scanner_rt`), respeta `isScannerBusy()` y conserva `ScannerOfflineDB` en offline. `EMAIL_NOT_VERIFIED` muestra reenvío vía `useResendVerificationEmail`; post-login redirect vía `resolvePostLoginHref` + `rolePortalHome.ts`.

### E2E Playwright (`e2e/`)

| Comando | Spec |
|---------|------|
| `pnpm e2e:portal` | `user-portal.spec.ts`, `checkout.spec.ts` |
| `pnpm e2e:notifications` | `notifications.spec.ts` |
| `pnpm e2e:hotel` | `hotel.spec.ts` — `E2E_HOTEL_*`; opcional `E2E_ADMIN_*` |
| `pnpm e2e` | Suite completa |

**Requerido:** `E2E_USER_EMAIL` + `E2E_USER_PASSWORD` (cuenta real en BD). Hotel: `E2E_HOTEL_EMAIL` + `E2E_HOTEL_PASSWORD`. Sin credenciales → skip en tests con login.

`E2E_SEED=1` ignorado (`e2e/global-setup.ts`). Guía: `docs/guides/SMOKE_TESTS_GUIDE.md`.

### Smokes (contrato API, no navegador)

Usar `SMOKE_USER_EMAIL` / `SMOKE_USER_PASSWORD` — ver `docs/guides/SMOKE_TESTS_GUIDE.md`, `docs/guides/DEVELOPER_SCRIPTS_GUIDE.md`.

| Comando | Alcance |
|---------|---------|
| `pnpm --filter api run smoke:legal` | Documentos admin/public + aceptación usuario |
| `pnpm --filter api run test:legal-documents` | Solo API documentos |
| `pnpm --filter api run test:me-legal-acceptance` | Solo `/me/legal/*` |

Ver: `docs/guides/README.md`, `docs/guides/DEVELOPER_SCRIPTS_GUIDE.md`, `docs/guides/SMOKE_TESTS_GUIDE.md`, `docs/guides/DEMO_REMOVAL.md`, `docs/guides/DEVELOPER_USERS.md`.

---

## 11. Guardrails for AI

1. Extend via repos + hooks; no rewrites.
2. No fetch/localStorage in components.
3. Preserve black/green/white branding.
4. Rental-only changes: branch or dedicated components — do not break event/gastro/excursion pages.
5. Files ~300–400 lines max; split when larger.

---

## References

- `docs/context/PROJECT_CONTEXT.md`
- `docs/context/BACKEND_CONTEXT.md`
- `docs/context/CONTEXT_PENDIENTES.md`
- `docs/legal/LEGAL_ADMIN_MODULE.md`
- `docs/dev/LEGAL_ADMIN_QA_SMOKE.md`
- `docs/audits/LEGAL_ADMIN_AUDIT.md`
- `docs/dev/Yo_Te_Invito_Checklist_V2_Produccion.md`
- `docs/reviews/REVIEWS_V2.md`
- `docs/tickets/TICKET_CANVAS_STUDIO.md`
- `docs/frontend/FRONTEND_CONVENTIONS.md`
