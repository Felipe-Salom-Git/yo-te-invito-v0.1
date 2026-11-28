# V3.4 — Etapa 2 — Slice 1 — Discovery y contrato público del mapa gastronómico

**Rama:** `feat/v1-s03-api-foundation` · **HEAD inicial:** `c0025df` · **Fecha:** 2026-11-28
**Alcance:** auditoría + contrato público + endpoint. Sin migrations, sin dependencias nuevas.

---

## 1. Qué existe hoy (auditoría)

| Tema | Hallazgo | Decisión |
|------|----------|----------|
| Google Maps (web) | `apps/web/components/location/useGoogleMaps.ts`: loader único (`window.__ytiGoogleMapsLoad`, `<script data-yti-google-maps>`, `libraries=places`, `loading=async`). Clave `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` (restringida por referrer, documentada en `docs/deploy/GOOGLE_CLOUD_RUNBOOK.md`). Carga solo cuando un componente llama al hook. | **Reutilizar tal cual.** El mapa nuevo vive en una ruta propia, por lo que el SDK no se descarga en el resto del sitio. No se agrega otro loader ni otra clave. |
| Google Maps (API) | `GOOGLE_GEOCODING_API_KEY` solo servidor (`maps-config.ts`) para `/geo/resolve-address`. | No se usa: **no hay geocoding en el mapa**. Las coordenadas ya están guardadas en `GastroProfile.geoLat/geoLng`. |
| Componentes de mapa | `LocationPickerMapGoogle` (selector con un marcador arrastrable) y `LocationPickerMapFallback`. Son selectores de ubicación (G12.4), no mapas de descubrimiento. | No se tocan. El mapa de descubrimiento es un componente aparte que comparte tipos (`GoogleMap`, `GoogleMarker`) y el loader. |
| Marcador clásico | `google.maps.Marker` con `icon` por URL funciona con el loader actual. `AdvancedMarkerElement` exige `mapId` + librería `marker` (cambiaría el loader compartido). | `Marker` clásico (ver Pendientes: deprecación anunciada por Google, sin fecha de retiro). |
| Clustering | `@googlemaps/markerclusterer` **no está instalado**. Regla 3.1: no instalar librerías sin aprobación. | Clustering propio por celdas de píxeles (función pura, testeable). |
| Ubicación persistida | `GastroProfile` guarda `address`, `province`, `city`, `googlePlaceId`, `geoLat`, `geoLng` **por local** (G1/G12.4). | Un local = un punto. Sin tabla nueva. |
| Visibilidad pública | La ficha canónica (`PublicGastroLocationsService.getById`) exige `status = 'ACTIVE'` + `publicEventId != null` + mismo `tenantId`. `publicParentEntitiesActiveWhere` oculta eventos de locales no `ACTIVE`. | El mapa usa **exactamente** esa condición → todo pin abre una ficha existente. |
| Aprobación | `ACTIVE` es el estado aprobado (G4); `DRAFT/PENDING/REJECTED/SUSPENDED` nunca salen. | Idem. |
| Multi-local (G1) | Un usuario puede tener N `GastroProfile` (`UserGastroMembership`). Cada uno tiene su `publicEvent`. | La consulta parte de `GastroProfile`, no de usuarios: dos locales del mismo dueño → dos puntos. Ningún dato de membresía sale. |
| Subcategorías (G2) | Multi-subcategoría vía `EventSubcategory` del `publicEvent` (primaria con `isPrimary`); FK legacy `GastroProfile.subcategoryId`. Etiquetas vía `EventTag` → `ContentTag`. | Se leen anidadas en la misma consulta. Legacy solo como fallback. Inactivas se ocultan. **No se duplica el punto por subcategoría** (son listas dentro del punto). |
| Descuentos | Los visibles públicamente se definen inline en `listDiscounts` (`PUBLIC` + `APPROVED/ACTIVE` + vigentes). | Condición extraída a `publicGastroDiscountsVisibleWhere` (fuente única) y usada por la ficha **y** por el mapa. |
| Valoración | `GastroProfile.ratingAvg/ratingCount` ya persistidos. | Se envían tal cual; `null` si no hay votos. Nada inventado. |
| Imágenes | `bannerUrl` / `logoUrl` pueden ser `data:image/*` (hasta 2 MB, schema del portal). `galleryUrls` es un arreglo completo. | El mapa **solo** admite URLs `http(s)`; `data:` → `null`. La galería no se selecciona. |
| Categoría Gastronomía | `CATEGORY_PUBLIC_AVAILABILITY.gastro = 'comingSoon'` (solo roles de preview). | El mapa respeta la misma compuerta (`canAccessPublicCategory`). |
| Home / carruseles | `CategoryLandingPage` (carruseles, chips de subcategoría, descuentos). | No se reemplaza nada: se agrega un acceso visible «Ver mapa». |
| Caché | TanStack Query por tenant; no hay caché HTTP en controllers públicos. | Una sola consulta con `staleTime` de 5 min; filtros en el navegador. |

## 2. Dónde vive el mapa

- Ruta: **`/gastronomicos/mapa`** (segmento estático; `/gastronomicos/[id]` sigue resolviendo ids reales). Se descartó `/categoria/gastro/mapa` porque una carpeta estática `gastro` bajo `categoria/[category]` dejaría `/categoria/gastro` sin página.
- Acceso: botón/tarjeta «Ver mapa de locales» en la landing de Gastronomía (visible sobre los carruseles) y enlace «Ver listado» de vuelta.
- El SDK de Google se carga **solo** al abrir esa ruta.

## 3. Contrato público

`GET /public/gastro-locations/map?tenantId=…&limit=…` (declarado antes de `:id`).

- Validación Zod: `publicGastroMapQuerySchema` (`limit` 1–1000, default 500).
- Respuesta (`packages/shared/src/schemas/gastro-map.ts`):

```ts
{
  data: Array<{
    id: string;                 // GastroProfile.id = id público canónico /gastronomicos/:id
    name: string;
    imageUrl: string | null;    // solo https
    address: string | null; city: string | null; province: string | null;
    lat: number; lng: number;   // siempre válidas (rango WGS84, nunca 0,0)
    subcategories: { id; name; isPrimary? }[];   // activas, primaria primero
    tags: { id; name; slug }[];                  // activas
    ratingAvg: number | null; ratingCount: number;
    discounts: { activeCount: number; highlight: { title; type; value } | null };
  }>;
  withoutCoordinates: number;   // locales publicados que no se dibujan
  truncated: boolean;
}
```

- **No viaja:** propietario/membresías, email/teléfono, acuerdos/comisiones/liquidaciones, `qrToken`, galerías, descripciones largas, `data:` URIs.
- Coordenadas válidas = `isValidGastroMapCoordinate` (finitas, en rango, distintas de `(0,0)`). Sin coordenadas ⇒ el local simplemente no aparece (se cuenta en `withoutCoordinates`). **Nunca** se geocodifica ni se inventa una posición.

## 4. Consultas (sin N+1)

Cantidad constante, independiente del número de locales:

1. `count` de publicados.
2. `count` de publicados con coordenadas.
3. `findMany` de perfiles con `select` mínimo + `publicEvent.eventSubcategories` + `eventTags` anidados.
4. `findMany` único de descuentos para **todos** los `profileId` (`in`), agrupado en memoria.

Orden estable `displayName, id`. Tope `limit` (+1 para detectar `truncated`).

## 5. Aislamiento (G1 / tenant)

- `tenantId` obligatorio en el filtro de perfiles y de descuentos.
- Un perfil de otro tenant nunca entra; un descuento de otro tenant tampoco aunque apunte al mismo perfil.
- El endpoint es público y de solo lectura: no hay `userId` en ninguna parte de la consulta ni de la respuesta.

## 6. Archivos

- `packages/shared/src/schemas/gastro-map.ts` (nuevo) + export en `index.ts`
- `apps/api/src/public/public-gastro-map.service.ts` (nuevo)
- `apps/api/src/public/public-gastro-discount-visibility.util.ts` (nuevo; usado también por `listDiscounts`)
- `apps/api/src/public/public-gastro-locations.controller.ts`, `public.module.ts`
- `apps/web/repositories/interfaces.ts`, `ApiRepository.ts`, `lib/query/keys.ts`, `lib/query/useGastroMapPoints.ts`
