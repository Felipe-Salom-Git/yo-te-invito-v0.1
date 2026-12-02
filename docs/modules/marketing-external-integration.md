# Integración comercial de contactos externos (M5.3)

Decisiones: `DECISIONS.md` D-MKT-70…77 · plan: [`M5_3_S1_PLAN`](../audits/M5_3_S1_PLAN.md). Sin migraciones ni dependencias nuevas; sin motor, consentimiento ni base de contactos paralelos.

## Propósito
Integrar los contactos externos de M5.2 (captados por carga manual, importación o suscripción pública) con las herramientas comerciales de Marketing: clasificar campañas por **objetivo**, **segmentar** por tipo, fuente y estado de confirmación, armar **audiencias** de usuarios, externos o mixtas, y medir la captación.

## Objetivo comercial (S2)
- `MarketingCampaign.objective` (6 valores; `NULL` = «Sin clasificar», nunca inferido). Etiquetas en `apps/web/lib/marketing/campaignsView.ts` (`OBJECTIVE_LABELS`).
- Interfaz: selector al crear (`NewCampaignClient`) y en «Datos del envío» del editor, insignia en listado/detalle, filtro del listado (`?objective=`, incluye `NONE`), calendario (`?objetivo=`, filtro en cliente sobre el rango ya acotado) y resultados (mismo listado con `mode=results`).
- Solo clasifica: no cambia la elegibilidad ni preselecciona filtros; modificarlo no invalida la confirmación (`INVALIDATING` no lo incluye).

## Filtros nuevos (contrato único `contactFiltersSchema`)
| Clave | Valores | Cálculo |
|---|---|---|
| `population` | `REGISTERED`, `EXTERNAL`, `CONVERTED` | SQL; `CONVERTED` compara `linkedAt` con la primera captura externa en memoria (límite de candidatos 5.000) |
| `declaredSource` | `CONTACT_ACQUISITION_SOURCES` | SQL (`interactions some`) |
| `confirmation` | `NOT_REQUESTED`, `PENDING`, `EXPIRED`, `CONFIRMED` | SQL sobre `ContactConfirmationRequest` (estado + `expiresAt`) |

- Los heredan CRM, segmentos guardados y campañas (`frozenFilters`); los segmentos anteriores siguen válidos. Contradicciones con `account` se rechazan en el esquema.
- La lista y la ficha devuelven `population` y `confirmation` **derivados con las mismas funciones** (`contact-population.util.ts`), de modo que la etiqueta equivale al filtro.
- La fecha de incorporación es `createdFrom`/`createdTo`. El consentimiento efectivo (`consentStatus`) y la elegibilidad (`eligibleEmail`) son filtros aparte: «confirmado» no equivale a «elegible».

## Audiencias (S2)
`AudiencePanel` ofrece atajos editables (`AUDIENCE_PRESETS`): externos elegibles, usuarios elegibles y mixta elegible. Todos piden `eligibleEmail`, que el servidor reevalúa; el objetivo `CAPTACION` solo resalta el atajo de externos, nunca lo impone.

## Indicadores de captación (S3)
- `GET /marketing/contacts/captation-stats?days=7|30|90` (MARKETING y ADMIN, `private, no-store`, límite `CONTACTS_STATS`), servicio `MarketingCaptationStatsService`. Solo lectura; reutiliza `MarketingContactsService.resolve` con **los mismos filtros** que el listado: cada número coincide con la lista a la que enlaza.
- Calculables: externos totales, incorporados en el período, pendientes (solicitud **vigente**), vencidas, confirmados, elegibles, convertidos en usuarios, distribución por canal (primera interacción) y por fuente declarada (no excluyente) y contadores acumulados de importaciones (solo conteos).
- «No calculable» (nunca cero) por encima de 5.000 candidatos o 2.000 importaciones.
- **No disponible (M7):** conversión atribuida a una campaña; aperturas, clics y exportaciones no existen. «Convertido» = contacto externo con una captura anterior a `linkedAt`.
- Interfaz: sección «Captación de contactos externos» dentro del tablero (`CaptationIndicators`, período en `?periodo=`), sin página nueva.

## Campañas de captación sobre el motor existente (S3)
Sin motor paralelo. Verificado con `test:marketing-external-campaigns`: audiencias de externos, registrados y mixta; destinatarios por `contactId`/`identityId` sin `userId` ni cuentas nuevas; sin duplicados; saludo con nombre y respaldo sin nombre; baja por enlace propia; reevaluación antes de cada intento; reenvío manual; el objetivo no cambia la audiencia; sin tracking.

**Limitación conocida H-12:** para un contacto externo sin cuenta, la baja por enlace marca al destinatario pero **no escribe `REVOKED` en el libro** (`RecipientUnsubscribeService` solo revoca con cuenta vinculada). La guarda previa a cada intento lo protege (`UNSUBSCRIBED_LINK`), pero el libro y las estimaciones lo siguen contando como elegible. Corrección propuesta (requiere aprobación: toca consentimiento): registrar la revocación con `ConsentService.revokeConsent` (actor titular, origen enlace de baja) cuando no hay cuenta.

## Pruebas
`test:marketing-population`, `test:marketing-external-campaigns` (backend, doble de Prisma), `test:web-marketing-campaigns`, `test:web-marketing-contacts`, `test:web-marketing-editor`, `test:web-marketing-captation`. Unitarias: **NO EJECUTADO** contra PostgreSQL, Redis, BullMQ, SMTP, HTTP ni navegador.
