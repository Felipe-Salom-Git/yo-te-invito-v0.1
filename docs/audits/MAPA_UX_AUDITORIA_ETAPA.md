# Mapa gastronómico (mejoras UX) — Auditoría de etapa

**Alcance:** commits `485cb42` … `d0ecd4e` sobre la base `8320e8a` (rama `feat/v1-s03-api-foundation`) · **Fecha:** 2026-11-30
**Tipo:** auditoría de solo lectura (no se modificó código). La skill sugiere `docs/audit/`; se usa `docs/audits/` por convención del proyecto.
Para revisión nativa de calidad/seguridad del diff: `/code-review`, `/security-review`, `/simplify` (no duplicadas aquí).

## 1. Cumplimiento de requisitos

| Req. | Criterio | Evidencia | Estado |
|---|---|---|---|
| M1 | Pin del cliente, transparencia real, ancla recalculada, 40/52 px, sin tocar clustering ni migrar a `AdvancedMarkerElement` | PNG RGBA 120×172 (esquinas alfa 0, centro 255); `gastroMapPin.ts` (ancla 0,4958 / 0,9942); `git diff` de `gastroMapCluster.ts` = 0 líneas; `GastroMapCanvas.tsx:229` sigue con `Marker` clásico | Implementado; sobre mapa real **PENDIENTE** |
| M2 | Portada canónica `bannerUrl`, sin logo, placeholder si falta o falla | `public-gastro-map.service.ts:48,88`; `GastroMapCardImage` con `onError`; compartido por listado y tarjeta | Implementado; **causa raíz en datos reales NO VERIFICADA** |
| M3 | Selección desde el listado: scroll, centrado, zoom solo si hace falta, destacado, tarjeta; sin scroll al filtrar | `gastroMapFocus.ts`, `useGastroMapFocus.ts`, efecto de selección del canvas; QA navegador 75 comprobaciones | Implementado (SDK simulado) |
| M4 | Normal / Expandido / Pantalla completa, una instancia, estado conservado, foco y scroll, Escape con prioridad, alternativa sin Fullscreen API | `gastroMapMode.ts`, `useGastroMapMode.ts`, `GastroMapModeControls.tsx`; QA navegador 186 comprobaciones (nativo y sin API) | Implementado (SDK simulado) |
| M5 | Aviso en el flujo, sin solape, singular/plural, oculto en 0, conteo intacto | `GastroMapNotice.tsx` + `gastroMapNotice.ts`; `withoutCoordinates` sin recalcular; QA navegador 52 comprobaciones | Implementado (SDK simulado) |

## 2. Decisiones cerradas y restricciones
Respetadas (verificado con `git diff`): sin cambios en `prisma/`, auth, permisos ni tenant; `package.json` solo suma scripts de test (sin dependencias); sin migraciones; sin push/deploy; el PNG se conserva (regla `web-nextjs.md`); un solo loader de Google (guarda `test:web-gastro-map-layout`); `data:` sigue sin viajar por el endpoint; `.workbench/` no está en ningún commit; cambios preexistentes ajenos (`benefit-settlement-operations.assert.ts`, `.cursorignore`) sin tocar ni commitear.

## 3. Regresiones
- Único cambio de API: `select` sin `logoUrl` (menos datos expuestos, no más). Contrato `PublicGastroMapResponse` sin cambios.
- No se eliminó ni debilitó ninguna regla de seguridad. El listener de Escape de la tarjeta y del selector se movió a un manejador único (`useGastroMapEscape`); la guarda de layout lo verifica.
- Archivos: `GastroMapCanvas.tsx` 302 líneas (límite ~300–400), `GastroMapView.tsx` 226, resto menores.

## 4. Hallazgos (por severidad)

| # | Sev. | Hallazgo | Evidencia | Acción recomendada |
|---|---|---|---|---|
| 1 | Media | Toda la verificación de navegador usó un **SDK de Google simulado**; no hay prueba con tiles/gestos reales ni re-medición real del contenedor por Google (`ResizeObserver` + `event.trigger('resize')` + `setCenter`) | Informes S3–S5 | Smoke manual con `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` real antes de staging (matriz de QA) |
| 2 | Media | Causa raíz de portadas ausentes en datos reales **no comprobada**: la base local solo tiene 2 perfiles ACTIVE con `bannerUrl` nula | Informe S1 | Diagnóstico de `bannerUrl` por prefijo en staging; si hay `data:`/relativas, propuesta separada de migración a GCS |
| 3 | Baja | Riesgo teórico: el `ResizeObserver` recentra al último `idle`; si el navegador móvil cambia el alto (barra de direcciones) en mitad de un gesto, el mapa podría "volver" al centro previo | `GastroMapCanvas.tsx` (observer) | Verificar en dispositivo real; si molesta, ignorar resizes menores a N px o durante interacción |
| 4 | Baja | Safari iOS: la alternativa CSS está probada simulando la ausencia de la API, no en un iPhone real | Informe S5 | QA manual en iOS |
| 5 | Baja | En pantalla completa los filtros no son accesibles (por diseño del pedido: mapa, tarjetas y controles) | `GastroMapView.tsx` | Decisión de producto si se quisiera un panel de filtros dentro |
| 6 | Baja | Historia: el commit de S3 incluyó un `scroll-mt` que descontaba la navbar dos veces; corregido en S4 (`058a1a6`) | Informe S3 | Ninguna (documentado) |
| 7 | Info | `tsc` de web arrastra el error preexistente de `vitest`; el arnés de QA (Playwright + SDK simulado) vive fuera del repo | — | Proponer una spec `e2e/` reutilizable como tarea separada |
| 8 | Info | Escape dentro de un `<select>` abierto o del buscador con tarjeta abierta también cierra la tarjeta | `useGastroMapEscape` | Aceptado; revisar en QA manual |

## 5. Validaciones
Ejecutadas hoy sobre `HEAD` (`d0ecd4e`), todas PASS salvo lo indicado:
- Builds `shared`, `api`, `web`, `scanner` (exit 0). `tsc` web: solo el error preexistente de `vitest`.
- 25 suites (5 del mapa, `v34-gastro-map-db` con PostgreSQL local, frescura pública, rails públicos, disponibilidad de categorías, tarjetas, ubicación, taxonomía, QR, aislamiento entre perfiles).
- Navegador (Chromium + Playwright, SDK/API/sesión simulados): **313/313**.
- **No ejecutado / pendiente:** mapa real de Google, iOS real, diagnóstico de datos reales, `prisma migrate` en entornos remotos (no aplica: sin migraciones), el resto de las ~135 suites `test:*` no relacionadas con el mapa.

## 6. Veredicto
Implementación completa respecto del roadmap aprobado y sin regresiones detectadas. **No apta para declararla lista para producción** hasta cerrar los hallazgos 1 y 2 (QA con Google real y diagnóstico de datos de portadas).
