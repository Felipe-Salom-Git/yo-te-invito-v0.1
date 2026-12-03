# M7-S1 — Arquitectura, inventario y plan: Métricas y análisis de Marketing

Fecha: 2026-12-03 · Rama `staging` (local; **sin push, deploy, migraciones, comunicaciones reales ni producción**). Estado: **PLAN DEFINITIVO (S1 cerrado, sin bloqueos sustanciales)**. Etiquetas: **[código]** verificado en el repositorio · **[NV]** no verificado/no ejecutado.

## 1. Cambio de prioridades (instrucción del usuario, 2026-12-03)
Nuevo orden: **M7** (esta etapa) → **M8** auditoría integral con Docker local → **M9** preparación de producción → **M9.1** QA manual del operador y validación con el cliente → **M6** WhatsApp (postergada, sin cancelar). Se conserva la numeración y la documentación histórica. El VPS de staging no es requisito de esta entrega. **M8 no se inicia durante M7.**

## 2. Validaciones de partida [código]
Git: rama `staging`, `HEAD` = `origin/staging` = `a248548`; sin cambios propios; ajenos preservados (`.claude/settings.json.20261130_180329.bak`, `.cursorignore`, stashes `crlf-email-queue-local` y `admin-gastro-locations-wip`). `pnpm --filter shared run build`, `prisma validate` («schema is valid») y `pnpm --filter api run build`: **PASS (exit 0)**. Las pruebas y los builds de web/scanner se reejecutan en S4 (los de web, además, tras cada slice que toque la interfaz).

## 3. Decisiones previas aplicables (no se reabren)
D-MKT-2/44 (sin tracking de aperturas/clics), D-MKT-36 (indicadores reales, `NOT_COMPUTABLE` nunca cero), D-MKT-42 (SMTP acepta ≠ entrega), D-MKT-73 (externo/convertido ≠ atribución), D-MKT-74 (confirmación desde la solicitud, no desde el «pendiente» del libro), D-MKT-76/79 (indicadores con los mismos filtros del listado), D-MKT-80 (baja de externos en el libro), PROJECT_INVARIANTS A1–A7. Límite de evaluación en memoria: `MARKETING_CANDIDATE_LIMIT = 5000` (por encima: «no calculable», jamás parcial).

## 4. Inventario de fuentes de datos [código]
| Dominio | Fuente | Campos útiles | Índices relevantes | Comentario |
|---|---|---|---|---|
| Contactos | `Contact` | `createdAt`, `linkedUserId`, `linkedAt`, `city`, `birthDate` (+ `*Trust`), `deletedAt`, `anonymizedAt` | `(tenantId, createdAt)` | **Sin género ni provincia.** `city` es texto libre; `birthDate` con confianza (`CAPTURED`/`SUBJECT_DECLARED`/`ACCOUNT`) |
| Origen | `ContactInteraction` | `declaredSource`, `sourceChannel`, `kind`, `occurredAt` | `(tenantId, occurredAt)`, `(contactId, occurredAt)` | Fuente de captación y de población externa/convertida |
| Consentimiento | `CommercialConsentEvent` (libro, append-only, **fuente de verdad**) | `action` (`REQUESTED/GRANTED/REVOKED/SUPPRESSED/SUPPRESSION_LIFTED/REQUEST_INVALIDATED`), `channel`, `actorType`, `reasonCode`, `occurredAt` | `(tenantId, contactId, channel, identityId)`; único `(tenantId, sourceChannel, requestKey)`. **Sin índice `(tenantId, occurredAt)`** | Conteos por período = lectura por tenant; se acota el período y se registra el riesgo (R-1) |
| Doble opt-in | `ContactConfirmationRequest` | `status`, `expiresAt`, `origin`, `createdAt`, `resolvedAt` | `(status, expiresAt)`, `(tenantId, contactId)` | «Vigente» = `PENDING` con `expiresAt` futuro (D-MKT-74) |
| Importaciones | `ContactImport` | contadores, `declaredSource`, `createdAt` | `(tenantId, createdAt)` | Solo contadores, nunca valores personales |
| Campañas | `MarketingCampaign` | `status`, `objective`, `createdByUserId/Name`, `scheduledAt`, `completedAt`, `matchingCount`, `eligibleCount`, `excludedCount`, `excludedReasons` | `(tenantId, status)`, `(tenantId, createdAt)`, `(tenantId, scheduledAt)`, `(tenantId, objective)` | Motivos de exclusión ya agregados en la campaña |
| Destinatarios | `MarketingCampaignRecipient` | `status`, `attempts`, `resendCount`, `unsubscribedAt`, `sentAt`, `lastResult` | `(tenantId, campaignId, status)`, único `(campaignId, contactId)` | Destinatarios únicos por campaña; reintentos = `attempts-1` |
| Actividad | `UserFavorite`, `UserExpectedEvent`, `UserProducerFollow`, `UserGastroFollow`, `GastroDiscountClaim`, `ActivityCouponClaim`, `Review` | `createdAt`, `usedAt`, `userId`, `tenantId` | `(tenantId, userId)` | Conteos agregados del tenant; sin desglose por productor/local (datos operativos privados) |
| Sesiones | `AuthSession.lastUsedAt` | — | — | Se actualiza solo al renovar: **no es actividad fiable** → diferido |

Reutilización [código]: `MarketingContactsService.resolve` (filtros únicos y evaluación ≤ 5.000), `MarketingStatsService` (M4), `MarketingCaptationStatsService` (M5.3), `CampaignMetricsService` (por campaña), `Indicator<T>` (`OK | NOT_COMPUTABLE | UNAVAILABLE`), `todayCalendarDate`/`DEFAULT_REFERENCE_TIME_ZONE` (`America/Argentina/Buenos_Aires`), `RATE_RULES`, `MarketingGuard`, `NO_STORE`. **No hay biblioteca de gráficos** en `apps/web` (sin `recharts`, ni SVG propio en `components/marketing`): los gráficos se construyen con SVG/CSS propios, **sin dependencias nuevas**.

## 5. Inventario de indicadores existentes
M4 (`GET /marketing/contacts/stats`): total, nuevos 30 días, vinculados, sin cuenta, fuentes, elegibles, sin consentimiento, revocados, cumpleaños. M5.3 (`GET /marketing/contacts/captation-stats?days=7|30|90`): externos, incorporados, pendientes vigentes, vencidas, confirmados, elegibles, convertidos, por canal, por fuente declarada, importaciones. M5 (`GET /marketing/campaigns/:id/metrics`): por campaña. **Se conservan sin cambios de significado**; el nuevo módulo los reutiliza y no los recalcula con otra lógica.

## 6. Arquitectura
- **Nuevo módulo API `marketing-analytics`** (solo lectura; importa `MarketingContactsModule` y `MarketingCampaignsModule`; no duplica elegibilidad, consentimiento ni segmentación): `analytics-period.util` (período, zona horaria, período anterior), servicios por categoría (`contacts`, `demographics`, `captation`, `consents`, `campaigns`, `activity`) y un controlador `GET /marketing/analytics/<categoría>` con `JwtOrDevAuthGuard + MarketingGuard`, Zod estricto sobre `query`, `Cache-Control: private, no-store` y limitador distribuido nuevo `ANALYTICS_READ` en `RATE_RULES` (sin Redis ⇒ 503, patrón existente). Un endpoint por categoría: la pestaña activa pide solo lo suyo.
- **Contratos** en `packages/shared/src/marketing/analytics.ts` (período, `Comparison`, `Indicator`, series y distribuciones).
- **Web**: `/marketing/metricas` (pestañas Contactos · Demografía · Captación · Consentimientos · Campañas · Actividad) con filtro de período común; gráficos propios; hooks en `lib/query`, repositorio en `repositories/` (sin `fetch` en componentes). El **Dashboard** conserva sus secciones y suma un resumen del período con enlaces a Métricas. **Historial de comunicaciones** sigue «Próximamente»: no hay finalidad nueva respecto de Resultados y el historial por contacto (D-MKT-81).

## 7. Definición de métricas
Convenciones: **stock** = estado actual (sin período, sin comparación); **evento** = ocurrido dentro de `[from, to]` (admite comparación con el período anterior de igual duración). Un valor no calculable se informa con motivo, nunca como cero. Fechas en `America/Argentina/Buenos_Aires` (UTC−3, sin horario de verano), días calendario completos, `to` inclusive.

| Categoría | Indicador | Tipo | Definición y denominador | Fuente |
|---|---|---|---|---|
| Contactos | Total, usuarios registrados (`linkedUserId` ≠ null), externos (`population=EXTERNAL`) | stock | Contactos vivos (`deletedAt`/`anonymizedAt` nulos) del tenant | `Contact` |
| | Nuevos contactos / nuevos registros / externos convertidos | evento | Altas en el período; registros = contactos cuya cuenta se vinculó (`linkedAt`) en el período; convertidos = `linkedAt` en el período con captura externa anterior (D-MKT-73) | `Contact`, `ContactInteraction` |
| | Elegibles / no elegibles | stock | Elegible = `eligibleEmail` del motor existente; no elegible = total − elegibles (solo si ambos calculables) | `resolve` |
| | Evolución de altas | evento | Altas por día/semana/mes según la duración | `Contact.createdAt` |
| | Distribución por fuente | stock | Fuente de la primera interacción (exclusiva) | `ContactInteraction` |
| | «Contactos activos» | — | **Diferido**: no existe una definición fiable de actividad de un contacto (`lastUsedAt` no es actividad). Se documenta (D-MKT-82) | — |
| Demografía | Rangos etarios | stock | `birthDate` → edad a la fecha de referencia; rangos 18–24, 25–34, 35–44, 45–54, 55–64, 65+ y «sin dato»; denominador = contactos vivos | `Contact` |
| | Ciudad | stock | `city` normalizada (sin tildes, minúsculas, espacios); principales ciudades + «otras» + «sin dato» | `Contact` |
| | Género, provincia | — | **No calculables: no hay campo** (no se infiere de nombres, correos ni ciudades) | — |
| | Protección | — | Grupos con menos de **5** contactos (k=5) se agrupan en «Grupos pequeños»; si el resto sigue < 5 se suprime y se ordena por tamaño sin revelar el sobrante (D-MKT-83) | — |
| Captación | Capturados, por fuente declarada, manuales, importados, públicos, resultados de importaciones, solicitudes vigentes/vencidas/confirmadas, elegibles, convertidos | stock + evento | Reutiliza `CaptationStats` (D-MKT-76); se amplía el período a 12 meses y se agrega la comparación; **sin atribución a campañas** | `Contact`, `ContactInteraction`, `ContactImport`, `ContactConfirmationRequest` |
| Consentimientos | Vigentes, revocados, suprimidos (Email) | stock | Mismos filtros `consentStatus` del CRM; WhatsApp no disponible | libro vía `resolve` |
| | Otorgamientos, revocaciones, supresiones, confirmaciones doble opt-in, solicitudes | evento | Conteo de eventos del libro por `action` en el período (`GRANTED` con `sourceChannel` de doble opt-in para confirmaciones); serie temporal por día/semana | `CommercialConsentEvent` |
| | Motivos de exclusión | stock | `excludedReasons` agregados de las campañas del período (motivos del motor), no se recalculan | `MarketingCampaign` |
| | Evolución del stock | — | **No se reconstruye** (el libro permite eventos, no un stock histórico fiable de elegibilidad): solo evolución de eventos | — |
| Campañas | Cantidad, por estado, por objetivo (incl. «Sin clasificar»), por responsable | evento (creadas en el período) | Campañas con `createdAt` en el período; enlaces al listado filtrado | `MarketingCampaign` |
| | Programadas, completadas, parciales, fallidas, canceladas | evento/stock | Estado actual de las campañas del período (no estado histórico) | ídem |
| | Coincidentes, elegibles, exclusiones | evento | Suma de `matchingCount/eligibleCount/excludedCount` de campañas con envío iniciado | ídem |
| | Destinatarios únicos / aceptados SMTP / fallidos / inciertos / reintentos / reenvíos / bajas | evento | Únicos = filas de destinatario (una por campaña y contacto); aceptado SMTP = `SENT` (**no entrega**); reintentos = Σ(`attempts`−1) y reenvíos = Σ`resendCount` **nunca se suman como destinatarios**; bajas = `unsubscribedAt` en el período | `MarketingCampaignRecipient` |
| | Aperturas, clics, entrega efectiva, conversión atribuida | — | **No disponibles** (sin tracking ni eventos del proveedor ni atribución) | — |
| Actividad | Favoritos, eventos esperados, seguimientos, solicitudes y canjes de descuentos/cupones, reseñas | evento | Conteos agregados del tenant con `createdAt/usedAt` en el período; separado «con usuario registrado» cuando hay `userId`; sin desglose por productor ni local, sin importes | tablas de §4 |
| | Usuarios activos, tickets, órdenes, excursiones/eventos operativos | — | **Diferidos**: sesiones no fiables; tickets/órdenes tienen importes y datos operativos de productores (sin acceso de MARKETING) | — |

## 8. Filtros temporales y comparación
Presets 7/30/90 días y 12 meses; **personalizado** (`from`/`to`, máximo 366 días, `to` ≤ hoy, `from` ≤ `to`) viable porque todo se calcula con `createdAt`/`occurredAt` por rango. Respuesta con `period {from,to,days,timeZone,preset}` y, si procede, `previous {from,to}`. La comparación (variación absoluta y %) se ofrece **solo para métricas de evento**, solo si el período anterior cabe en datos existentes y la base del anterior es > 0; los stocks se muestran sin comparación (nunca el valor actual como estado pasado) (D-MKT-84).

## 9. Permisos
| Acción | MARKETING | ADMIN | Otros roles |
|---|---|---|---|
| Ver métricas (`/marketing/analytics/*`) de su tenant | Sí | Sí | No (403) |
| Modificar consentimiento, segmentos o campañas desde Análisis | No existe | No existe | — |
| Datos personales | Solo agregados; ningún email/teléfono/nombre; sin exportación | ídem | — |
| Datos económicos o desglose por productor/local | Ninguno | Ninguno | — |
Otro tenant ⇒ nunca aparece (`tenantId` del contexto del servidor). Lectura únicamente: no hay escrituras ⇒ sin auditoría de cambios; las lecturas no se auditan (coherente con `stats`/`captation-stats`).

## 10. Rendimiento y riesgos
| # | Riesgo | Mitigación |
|---|---|---|
| R-1 | Libro sin índice `(tenantId, occurredAt)`: el conteo por período lee eventos del tenant | Período ≤ 366 días, `groupBy` de conteo sin cargar filas, sin migración; **medir con `EXPLAIN` real en M8** (NO EJECUTADO ahora) |
| R-2 | Stocks que dependen de `resolve` (≤ 5.000) | `NOT_COMPUTABLE` con motivo; nunca cifras parciales |
| R-3 | Cardinalidad de ciudades/fuentes | Principales N + «otras»; k-anonimato |
| R-4 | Ráfagas de lectura | Limitador distribuido `ANALYTICS_READ`; una consulta por pestaña activa; `staleTime` en cliente |
| R-5 | Datos de actividad con `tenantId` pero sin garantía de uso comercial | Solo conteos agregados; sin identificadores; sin desglose |
| R-6 | Fugas por grupos pequeños o diferencias entre períodos | k=5 y supresión complementaria; sin filtros que permitan aislar a una persona |

## 11. Alcance, criterios de aceptación y fuera de alcance
**Entra:** contratos, 6 endpoints de lectura, `/marketing/metricas`, resumen en el Dashboard, comparación de períodos, estados vacío/carga/error/no disponible, responsive, pruebas, documentación y handoff de M8. **Fuera:** WhatsApp, aperturas/clics/píxeles, atribución, integraciones externas, exportaciones, nuevos sistemas de captación o formularios, automatizaciones, historial de comunicaciones, cambios de arquitectura, despliegue. **Aceptación:** cada cifra coincide con su fuente y con el listado al que enlaza; lo no calculable no aparece como cero; sin datos personales ni económicos; sin migración ni dependencia nueva; builds y baterías en verde; QA real marcado NO EJECUTADO.

## 12. Plan por slices (máx. 5; se usan 4)
| Slice | Contenido | Validación |
|---|---|---|
| **S1** (este) | Inventario, definiciones, plan, decisiones D-MKT-81…85, roadmap | Validaciones de partida PASS |
| **S2** | `packages/shared` (contratos y período), módulo `marketing-analytics` (6 servicios + controlador + limitador), pruebas unitarias con Prisma falso, guardianes estáticos (solo lectura, sin datos personales, sin schema) | `shared`/`api` build, `nx lint api`, nuevos `test:marketing-analytics-*` + regresión de `marketing-*`/`consent-*` |
| **S3** | `/marketing/metricas` y sus pestañas, gráficos SVG propios, filtro de período y comparación, navegación, resumen del Dashboard, repositorio y hooks, pruebas `web-marketing-analytics` | `next build` de web, pruebas web, `tsc` |
| **S4** | Auditoría de exactitud (cada cifra contra su fuente), privacidad/permisos, revisión de consultas, regresión completa, documentación (módulo, STATUS/BACKLOG/INDEX/SCRIPTS), checklist de QA, informe de cierre y `M8_HANDOFF.md` | Baterías y builds; QA real NO EJECUTADO |
Operaciones que **requerirían autorización** y no se prevén: migraciones (p. ej. el índice del libro), dependencias de gráficos, cualquier campo nuevo (género/provincia), push o deploy.

## 13. Documentos relacionados
[`M5_3_CIERRE`](./M5_3_CIERRE.md) · [`M6_HANDOFF`](../context/M6_HANDOFF.md) · decisiones D-MKT-81…85 en [`DECISIONS.md`](../decisions/DECISIONS.md).
