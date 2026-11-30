---
paths:
  - "apps/web/**/*.{ts,tsx}"
---
# Web Next.js

Referencia: `docs/rules/PROJECT_INVARIANTS.md` (A2, A3, P4, P7), `docs/context/FRONTEND_CONTEXT.md`, `docs/decisions/DECISIONS.md` §1–2.

- Sin `fetch` ni `localStorage` directos en componentes: usar `repositories/` y hooks de `lib/query`.
- Caché: fetches públicos del servidor con `PUBLIC_SERVER_FETCH_INIT`; nunca `next.revalidate` para contenido editable ni `no-store` en bloque. Claves públicas nuevas deben pasar `isPublicContentQueryKey` y sumar casos a `test:web-public-freshness`.
- Un error de carga nunca se muestra como «vacío»; un 401 no se reintenta; «Reintentar» recarga solo queries fallidas.
- Copy público «Actividades» con clave técnica `excursion`. Rentals: componentes propios, sin alterar detalle de eventos/gastro/excursiones.
- Ticketera de usuario deshabilitada (`TICKETING_CREATION_ENABLED=false`); categorías `event`/`gastro` «comingSoon» con preview por rol: no cambiar sin instrucción.
- Mapas: un solo loader (`useGoogleMaps`); marcadores gastro = PNG oficial.
- No recarga automática ni `skipWaiting` en actualizaciones PWA.
- Archivos de ~300–400 líneas como máximo; reutilizar componentes existentes.
