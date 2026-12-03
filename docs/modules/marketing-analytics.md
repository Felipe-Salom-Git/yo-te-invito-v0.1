# Módulo `marketing-analytics` (M7)

Métricas y análisis del portal de Marketing: **solo lectura**, agregados, sobre los modelos existentes. Decisiones D-MKT-81…86 ([`DECISIONS.md`](../decisions/DECISIONS.md)); plan [`M7_S1_PLAN`](../audits/M7_S1_PLAN.md); cierre [`M7_CIERRE`](../audits/M7_CIERRE.md).

## Propósito y límites
- Responde «cómo está la base, el consentimiento, la captación, las campañas y la actividad» con datos reales y calculables.
- **No** escribe, envía, exporta, atribuye ni hace seguimiento. No cambia consentimientos, segmentos ni campañas. No crea tablas ni migraciones. No duplica elegibilidad, consentimiento ni segmentación: reutiliza `MarketingContactsService.resolve` (filtros del CRM), `MarketingCaptationStatsService` (M5.3) y `MarketingStatsService.sources`.
- Lo que no se puede calcular de forma fiable se informa como `NOT_COMPUTABLE` (con límite) o `UNAVAILABLE` (con motivo); **nunca como cero** ni como cifra parcial.

## Entradas, salidas y flujo
`Next.js (/marketing/metricas) → ApiRepository → GET /marketing/analytics/:category → MarketingAnalyticsController (Zod, guardas, límite) → MarketingAnalyticsService → <Category>AnalyticsService → Prisma (count/groupBy/aggregate/findMany acotado) → PostgreSQL`.
- `:category` ∈ `contacts | demographics | captation | consents | campaigns | activity` (una por consulta; la pestaña activa pide solo la suya).
- Query (estricta): `preset=7d|30d|90d|12m` **o** `from=AAAA-MM-DD&to=AAAA-MM-DD` (≤ 366 días, hasta hoy). Sin parámetros: `30d`. Cualquier otra clave (p. ej. `tenantId`) se rechaza (400).
- Respuesta: `AnalyticsEnvelope<T>` = `generatedAt`, `category`, `period {preset, from, to, days, timeZone, granularity}`, `comparison {available, from, to | reason, dataSince}` y `data`. Contratos en `packages/shared/src/marketing/analytics-{period,privacy,views}.ts`.
- `Cache-Control: private, no-store`; limitador distribuido `ANALYTICS_READ` (60/min por tenant y usuario; sin Redis ⇒ 503, nunca se permite).

## Período y comparación (D-MKT-84)
Días calendario en `America/Argentina/Buenos_Aires` (UTC−3 fijo: sin horario de verano), `to` inclusive. Granularidad: ≤ 31 días diaria, ≤ 120 semanal (lunes), más mensual. **Stock** = estado actual (sin período ni comparación); **evento** = ocurrido en el período (comparable). La comparación con el período anterior de igual duración solo se ofrece si el primer contacto de la base es anterior al inicio de ese período (`dataSince`); si no, `previous = null` y se explica. Variación porcentual `null` cuando la base anterior es 0.

## Indicadores, definición y fuente
| Categoría | Indicador | Tipo | Definición | Fuente |
|---|---|---|---|---|
| contacts | total, con cuenta vinculada | stock | contactos vivos del tenant / con `linkedUserId` | `Contact` |
| | externos, elegibles Email, no elegibles | stock | filtros del CRM `population=EXTERNAL`, `eligibleEmail`; no elegibles = total − elegibles | `resolve` |
| | por fuente | stock | fuente de la primera interacción (exclusiva) | `MarketingStatsService.sources` |
| | nuevos contactos, nuevos registros, convertidos | evento | altas por `createdAt`; cuentas vinculadas por `linkedAt`; convertidos = `CONVERTED` con `linkedAt` en el período (D-MKT-73, sin atribución) | `Contact`, `resolve` |
| | evolución de altas | evento | serie con ceros reales (todo el rango leído; tope 50.000 filas) | `Contact.createdAt` |
| | contactos activos | — | **No disponible** (no hay actividad fiable) | — |
| demographics | rangos de edad | stock | `birthDate` → edad hoy; conteos por límites de fecha en la base; menores de 18 no se desglosan | `Contact` |
| | ciudades | stock | `groupBy city`, normalizada (tildes/mayúsculas/espacios), top 10 + «Otras ciudades» | `Contact` |
| | grupos pequeños | — | < 5 contactos se ocultan y suman (supresión complementaria) | `protectSmallGroups` |
| | género, provincia | — | **No disponibles** (no existe el campo; no se infiere) | — |
| captation | externos, vigentes, vencidas, confirmados, elegibles, convertidos, por canal, por fuente declarada | stock | los de M5.3 (`MarketingCaptationStatsService`) | ídem |
| | incorporados | evento | `population=EXTERNAL` + `createdFrom/To` (igual que el CRM) | `resolve` |
| | cohorte de solicitudes | evento | solicitudes **creadas** en el período: confirmadas, vigentes (`PENDING` con `expiresAt` futuro), vencidas/invalidadas (incluida una `PENDING` ya vencida); tasa = confirmadas ÷ creadas | `ContactConfirmationRequest` |
| | importaciones | evento | sumas de contadores de las importaciones del período | `ContactImport` |
| consents | vigentes, revocados, suprimidos (Email) | stock | filtros `consentStatus` del CRM | libro vía `resolve` |
| | otorgamientos, doble opt-in, revocaciones, supresiones, levantadas, solicitudes | evento | eventos del libro por `action` (Email); doble opt-in = `GRANTED` con `sourceChannel = DOI_CONFIRM` | `CommercialConsentEvent` |
| | por canal, quién revocó, series | evento | agrupaciones de esos eventos | ídem |
| | motivos de exclusión | evento | suma de `excludedReasons` de las campañas creadas en el período | `MarketingCampaign` |
| | evolución del stock | — | **No disponible** (el libro da eventos, no stock histórico) | — |
| campaigns | cantidad, por estado/objetivo/responsable, programadas, completadas, parciales, fallidas, canceladas, coincidentes, elegibles, excluidos | cohorte | campañas **creadas** en el período, en su **estado actual** | `MarketingCampaign` |
| | destinatarios, únicos, aceptados SMTP, fallidos, inciertos, omitidos, cancelados, en espera | cohorte | filas de destinatario (una por campaña y contacto); únicos = `GROUP BY contactId` (tope 20.000) | `MarketingCampaignRecipient` |
| | reintentos, reenvíos, bajas | cohorte | Σ(`attempts`−1) sobre los reintentados; Σ`resendCount`; `unsubscribedAt` no nulo. **Nunca se suman a los destinatarios** | ídem |
| | aperturas, clics, entrega efectiva, conversión atribuida | — | **No disponibles** | — |
| activity | favoritos (por tipo), eventos esperados, seguimientos, valoraciones públicas | evento | conteos del tenant por `createdAt` | `UserFavorite`, `UserExpectedEvent`, `User*Follow`, `Review` |
| | descuentos y cupones: solicitados, canjeados, con cuenta | evento | `createdAt` / `usedAt` en el período; cortesías excluidas | `GastroDiscountClaim`, `ActivityCouponClaim` |
| | usuarios activos, entradas/órdenes, por productor o local | — | **No disponibles** (sesión no fiable; importes y datos privados) | — |

## Permisos y privacidad
`JwtOrDevAuthGuard + MarketingGuard` (ADMIN y MARKETING; el tenant sale de la base, nunca de la petición). Sin datos personales (ni nombre, correo, teléfono, identificadores ni correos enmascarados), sin importes, sin desglose por productor/local, sin exportación. Las lecturas no se auditan (coherente con `stats`/`captation-stats`).

## Rendimiento
Agregados (`count`, `groupBy`, `aggregate`); las únicas lecturas de filas son de fechas (altas, eventos del libro, hasta 50.000) y de campañas (hasta 2.000), acotadas y marcadas como no calculables al excederse. Sin N+1. **Sin índice `(tenantId, occurredAt)` en el libro ni por fecha en las tablas de actividad** (H-17): medir con `EXPLAIN` real en M8; no se creó migración.

## Casos límite
Tenant sin datos (`NO_DATA`); base más reciente que el período anterior (`INSUFFICIENT_HISTORY`); período con demasiados registros (`PERIOD_VOLUME_EXCEEDED`); más de 5.000 contactos a evaluar (`CANDIDATE_LIMIT_EXCEEDED`); Redis caído (503).

## Pruebas
`test:marketing-analytics-pure`, `test:marketing-analytics-services` (Prisma en memoria, **no PostgreSQL**), `test:web-marketing-analytics`; ver [`SCRIPTS.md`](../dev/SCRIPTS.md).
