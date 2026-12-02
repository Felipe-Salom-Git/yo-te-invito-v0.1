# M4-S1 — Plan definitivo: CRM, contactos y segmentación

Fecha: 2026-12-02 · Rama `staging` (local; sin push, deploy ni aplicación de migraciones). Decisiones: `DECISIONS.md` D-MKT-32…38. Cierre: `M4_CIERRE.md` (al terminar la etapa). Alcance: lectura de contactos, segmentos compartidos, vista de destinatarios (sin descarga) e indicadores reales para ADMIN y MARKETING.

## 1. Hallazgos que condicionan el diseño [código]
- Ningún endpoint lee contactos; `/marketing/me` es el único de Marketing.
- La elegibilidad no se guarda: se deriva del libro (`deriveEffectiveConsent` + `evaluateCommercialEligibility`); `CommercialEligibilityService.evaluate` cuesta ~7 consultas por contacto y canal (N+1 si se usa en un listado).
- El `Contact` solo existe tras vincularse (perezoso, email verificado, sin backfill): **total de contactos ≠ total de usuarios**.
- `Contact` no tiene fuente de captación ni intereses ni conversiones. Origen = `sourceChannel` de la primera `ContactInteraction`; «última interacción» = `max(occurredAt)`; sin interacciones → «Sin dato».
- `PendingConsentIntent` (intención del registro) no es consentimiento y no entra en la elegibilidad; se muestra como informativa en la ficha.
- Convención del proyecto: sin FK compuesta hacia `User` (no bloquear su borrado físico); el tenant del usuario lo impone un trigger.
- Erratum de partida: `test:web-e32-auth-refresh` **existe** en `apps/api/package.json` y pasa; el «no existe» del informe de S1 fue un error de invocación (`--filter web`). El handoff de M3 era correcto.

## 2. Endpoints (`/marketing/*`, `JwtOrDevAuthGuard` + `MarketingGuard`; el tenant sale de la DB)
| Método y ruta | Función | Auditoría |
|---|---|---|
| `GET /marketing/contacts` | Listado enmascarado, filtros, orden, página (máx. 50) | No |
| `GET /marketing/contacts/:id` | Ficha completa | `MARKETING_CONTACT_VIEWED` |
| `GET /marketing/contacts/:id/interactions` | Historial paginado (máx. 50) | `MARKETING_CONTACT_HISTORY_VIEWED` |
| `GET /marketing/contacts/recipients` | Destinatarios elegibles (filtros o `segmentId`) | `MARKETING_RECIPIENTS_VIEWED` |
| `GET /marketing/contacts/stats` | Indicadores reales | No |
| `GET/POST /marketing/segments`, `GET/PATCH/DELETE /marketing/segments/:id`, `GET /marketing/segments/:id/preview` | Segmentos compartidos | Altas, cambios y bajas (transaccional) |

`recipients` y `stats` se declaran antes de `:id` para que no se capturen como identificador.

## 3. Consultas, filtros y límites
- **Contrato:** `ContactFilters` (Zod estricto, `packages/shared/src/marketing`) compartido por listado, destinatarios, segmentos y estadísticas; el `tenantId` nunca viene del cliente.
- **Camino simple** (solo filtros SQL: nombre, ciudad, cuenta, incorporación, rango de edad vía `birthDate`, verificación, email/teléfono por prefijo): `skip/take` en SQL, `count` con el mismo `where`, y enriquecimiento de la página con un número constante de consultas por lote.
- **Camino de candidatos** (consentimiento, elegibilidad, mes/próximos cumpleaños, fuente, última interacción): SQL acota con condiciones necesarias; hasta **5.000** candidatos se evalúan por lotes y se filtran, ordenan y paginan en memoria. Si se supera: `calculation: { complete: false, reason: 'CANDIDATE_LIMIT_EXCEEDED', limit: 5000 }`, sin `items` ni `total`.
- **Precondiciones SQL solo si son necesarias:** `GRANTED` → eventos `GRANTED` del canal; `REVOKED` → eventos `REVOKED`; `SUPPRESSED` → eventos `SUPPRESSED`. Los filtros `NONE`, `PENDING`, `LEGACY_UNVERIFIED`, `eligibleEmail=false` no usan precondición de eventos.
- **Estados de consentimiento (backend):** `SUPPRESSED > REVOKED > GRANTED > PENDING > LEGACY_UNVERIFIED > NONE`, derivados del estado efectivo y de los motivos; la UI solo traduce el código.
- **Profundidad:** `page × limit ≤ 5.000` (anti-extracción: para ver más hay que filtrar). Orden: `createdAt`, `fullName`, `birthDate` (edad).
- **Cuotas por usuario (memoria por instancia, como los demás limitadores del proyecto):** peticiones por minuto y, para destinatarios, filas acumuladas por hora. Persistente: pendiente conocido.
- **Búsqueda:** email/teléfono exactos o prefijo (≥ 3 caracteres, normalizados con `shared`), nombre/ciudad contiene (≥ 2). Sin `pg_trgm`.
- **Máscaras (backend, `packages/shared`):** `j***@dominio.com`; teléfono `+••••••4567`.

## 4. Evaluación por lotes
`ContactEligibilityBatchService.evaluate(tenantId, contactIds, channels, referenceDate)`: por lote de ≤ 1.000 ids, una consulta por tabla (`Contact`, identidad primaria del canal, eventos del canal, `User`, `MarketingStaffAccount`, `ScannerAccount`, `UserMarketingPreference`, `PendingConsentIntent`), luego las funciones puras con los mismos hechos que el evaluador individual. `CommercialEligibilityService` no se toca; una prueba cruza ambos sobre una matriz de escenarios (consentimiento, supresión, baja heredada, cuenta, staff, menores, edad desconocida, identidad sin verificar, WhatsApp).

## 5. Schema (migración `20261202170000_marketing_segments`, sin aplicar)
`MarketingSegment` (`tenantId`, `name`, `activeNameKey` único por tenant mientras no esté eliminado, `description`, `filtersVersion`, `filters Json`, `visibility` enum `TENANT`, `createdByUserId` SET NULL + `createdByRole/Name`, `updatedByUserId`, `deletedAt/By`), índices `(tenantId, deletedAt)`, trigger de tenant para los usuarios referenciados, `CHECK` de longitudes y de eliminación coherente, 6 valores de `AuditAction`. Sin índices nuevos sobre `Contact`: sin PostgreSQL no hay evidencia que los justifique; se registra para QA de rendimiento (índices candidatos: `Contact(tenantId, linkedUserId)`, `Contact(tenantId, birthDate)`).

## 6. Slices y validación
| Slice | Contenido | Validación |
|---|---|---|
| S1 | Este plan, decisiones D-MKT-32…38, `prisma generate` | Docs; build `shared` |
| S2 | Schema + migración, contratos `shared`, módulo `marketing-contacts`, evaluador por lotes, endpoints de contactos, auditoría | `prisma validate`/`generate`, tests con Prisma falso (permisos, tenant, máscaras, equivalencia, auditoría), lint |
| S3 | `/marketing/contactos`, ficha, filtros, responsive, navegación | `web` build, lint de `api`/`shared`, aserciones estáticas |
| S4 | Segmentos, destinatarios, dashboard | Tests de propiedad, auditoría transaccional, cuotas |
| S5 | Auditoría, regresiones, documentación, QA, handoff M5 | Suite completa de regresión, builds |

Todo lo que requiera PostgreSQL, HTTP o navegador queda **NO EJECUTADO**; el rendimiento real no se afirma.
