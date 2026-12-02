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

## Pruebas
`test:marketing-population` (backend, doble de Prisma), `test:web-marketing-campaigns`, `test:web-marketing-contacts`, `test:web-marketing-editor`. Unitarias: **NO EJECUTADO** contra PostgreSQL, Redis, BullMQ, SMTP, HTTP ni navegador.
