# M5.3-S1 — Plan definitivo: integración comercial de contactos externos

Fecha: 2026-12-02 · Rama `staging` (local; sin push, deploy, migraciones, comunicaciones reales ni producción) · HEAD de partida `66dae13`. Decisiones: `DECISIONS.md` D-MKT-70…77. Etiquetas: **[código]** verificado leyendo el código · **PASS** ejecutado · **NO EJECUTADO** (PostgreSQL, Redis, BullMQ, SMTP, HTTP, navegador).

## 1. Veredicto de arquitectura
**No hay bloqueos sustanciales.** La integración cabe sin migraciones, sin dependencias y sin tocar autenticación, libro de consentimientos ni worker:

- El motor de campañas ya trabaja con `contactId`/`identityId` y **no usa `userId`** en ninguna fase (materialización, guarda previa a cada intento, reenvío, métricas) [código: `campaign-audience.service.ts`, `campaign-recipient-guard.service.ts`, `campaign-resend.service.ts`]. La variable `{{firstName}}` sale de `Contact.fullName` con respaldo vacío [código: `campaign-renderer.ts`].
- Los filtros viven en **un único contrato** (`contactFiltersSchema`, estricto). Los segmentos guardados (`segmentFiltersSchema`), las campañas (`frozenFilters`) y la lista del CRM lo comparten: **todo filtro aditivo en ese contrato queda coherente entre CRM, segmentos y campañas por construcción**, y los segmentos anteriores siguen siendo válidos (solo se agregan claves opcionales).
- `MarketingCampaign.objective` ya existe en schema, contratos y servicio (M5.2); faltan solo la interfaz y el filtro/etiquetas web.

## 2. Inventario de endpoints y componentes relevantes [código]
| Área | Backend | Web |
|---|---|---|
| Contactos / filtros | `marketing-contacts.service.ts` (`resolve`, `interactionSummary`, `buildItems`), `marketing-contacts.query.ts` (`buildContactWhere`), `contact-eligibility-batch.service.ts` | `ContactsFilterBar`, `ContactsPageClient`, `ContactStatusBadges`, `lib/marketing/contactsView.ts` |
| Segmentos | `marketing-segments.service.ts`, `segment-contract.ts` | `SegmentsPageClient`, `SaveSegmentForm`, `lib/marketing/segmentsView.ts` (`describeFilters`) |
| Campañas | `marketing-campaigns.service.ts` (objetivo ya soportado), `campaign-audience*.service.ts`, `campaign-views.ts` | `CampaignsPageClient`, `NewCampaignClient`, `CampaignEditorClient`, `AudiencePanel`, `CampaignDetailClient`, `ResultsPanel`, `CalendarPageClient`, `lib/marketing/campaignsView.ts` |
| Indicadores | `marketing-stats.service.ts` (`GET` de estadísticas del tablero) | `MarketingDashboard` |
| Captación (M5.2) | `external-contacts.*`, `contact-import*.service.ts`, `double-opt-in/*` | `components/marketing/captation/*` |

## 3. Brechas identificadas
| # | Brecha | Resolución | Slice |
|---|---|---|---|
| G-1 | Sin selector, columna, filtro, badge ni etiquetas del objetivo (crear, editar, detalle, duplicar, listado, calendario, resultados) | Interfaz + etiquetas `OBJECTIVE_LABELS`; «Sin clasificar» para `NULL` | S2 |
| G-2 | No existe el filtro «contacto externo» ni «convertido»: `account` solo distingue con/sin cuenta | Filtro aditivo `population` | S2 |
| G-3 | El filtro `source` es el canal de la **primera** interacción; no hay filtro por fuente declarada (`declaredSource`) | Filtro aditivo `declaredSource` | S2 |
| G-4 | El estado «pendiente» del libro no distingue solicitud vigente / vencida (limitación H-5 de M5.2) | Filtro aditivo `confirmation` basado en `ContactConfirmationRequest` (estado + `expiresAt`), nunca en el libro | S2 |
| G-5 | `AudiencePanel` no ofrece atajo para audiencias externas ni etiqueta de qué tipo de audiencia se arma | Atajos editables (no impuestos) + resumen «usuarios / externos / mixta» | S2/S3 |
| G-6 | Sin indicadores de captación en el tablero | Endpoint de solo lectura + tarjeta/sección en el tablero existente | S3 |
| G-7 | Los resultados no distinguen destinatarios con y sin cuenta | Verificar con pruebas; mostrar solo contadores reales ya existentes (sin nuevas métricas) | S3 |
| G-8 | Verificación de punta a punta de la campaña de captación (editor, `PUBLICATION`, baja, reenvío, presupuesto) con destinatarios sin `userId` | Pruebas de equivalencia y regresión sobre el doble de pruebas; NO EJECUTADO en PostgreSQL/SMTP | S3 |

## 4. Diseño de los filtros nuevos (aditivos, sin versión nueva)
Todos son claves opcionales de `contactFiltersSchema` (estricto; nunca identificadores personales). Se agregan al listado, a `describeFilters`, a la URL y heredan segmentos y campañas.

| Clave | Valores | Significado | Cómo se calcula |
|---|---|---|---|
| `population` | `REGISTERED` · `EXTERNAL` · `CONVERTED` (ausente = todos) | `REGISTERED`: tiene cuenta vinculada. `EXTERNAL`: sin cuenta y con al menos una interacción de captura externa (`MARKETING_MANUAL`, `MARKETING_IMPORT`, `PUBLIC_SIGNUP`). `CONVERTED`: con cuenta **y** una interacción de captura externa **anterior** a `linkedAt` | `REGISTERED`/`EXTERNAL`: solo SQL (`linkedUserId`, `interactions some`). `CONVERTED`: precondición SQL + comparación de fechas en memoria (Prisma no compara columnas entre tablas), dentro del límite de candidatos (5.000; si lo supera, «no calculable», nunca parcial) |
| `declaredSource` | `CONTACT_ACQUISITION_SOURCES` | El contacto tiene una captura con esa fuente declarada | SQL (`interactions some`) |
| `confirmation` | `NOT_REQUESTED` · `PENDING` · `EXPIRED` · `CONFIRMED` | `PENDING`: solicitud `PENDING` con `expiresAt` futuro. `EXPIRED`: tuvo solicitudes y ninguna vigente ni confirmada (`EXPIRED`/`INVALIDATED` o `PENDING` vencida). `CONFIRMED`: alguna solicitud `CONFIRMED`. `NOT_REQUESTED`: ninguna solicitud | SQL (`confirmationRequests`), con el instante del servidor |

Reglas: combinaciones contradictorias con `account` (p. ej. `population=EXTERNAL` y `account=REGISTERED`) se rechazan en el esquema. «Confirmado» = confirmó alguna vez por doble opt-in; el **consentimiento efectivo actual** se filtra aparte con `consentStatus` y la **elegibilidad** con `eligibleEmail` (no se confunden). La fecha de incorporación reutiliza `createdFrom`/`createdTo`; el estado del contacto se expresa con `account`, `verification`, `consentStatus` y `eligibleEmail`.

## 5. Objetivo comercial (G-1)
Selector opcional (por defecto «Sin clasificar»), etiquetas en español: Captación · Fidelización · Reactivación · Promoción · Institucional · Personalizada. Es **solo clasificación**: no modifica `eligibleEmail`, no preselecciona filtros y no cambia ninguna validación (D-MKT-63). El atajo «Contactos externos elegibles» del panel de audiencia es una acción explícita del usuario, disponible con cualquier objetivo.

## 6. Indicadores de captación (G-6)
Ubicación: sección «Captación» del tablero existente (`MarketingDashboard`), sin página nueva. Endpoint de solo lectura de Marketing/ADMIN (`GET /marketing/contacts/captation-stats?days=`), mismas guardas, `private, no-store`, auditoría de lectura y cuota existentes. Reutiliza `MarketingContactsService.resolve` con los **mismos filtros** que el listado, de modo que cada número coincide con la lista a la que enlaza.

| Indicador | Origen del dato | Disponibilidad |
|---|---|---|
| Total de contactos externos | `population=EXTERNAL` | Calculable (SQL) |
| Incorporados en el período | `EXTERNAL` + `createdFrom/To` | Calculable |
| Pendientes de confirmación (vigentes) | `confirmation=PENDING` + externos | Calculable |
| Solicitudes vencidas | `confirmation=EXPIRED` + externos | Calculable |
| Confirmados | `confirmation=CONFIRMED` + externos/convertidos | Calculable |
| Elegibles | externos + `eligibleEmail` | «No calculable» sobre 5.000 candidatos |
| Convertidos a usuario registrado | `population=CONVERTED` | Calculable bajo el límite; indica «posterior a una captura externa», **no** atribución a campañas |
| Distribución por fuente | canal de la primera interacción y `declaredSource` | Calculable bajo el límite |
| Resultados acumulados de importaciones | suma de contadores de `ContactImport` (sin valores personales) | Calculable |
| **Conversión atribuida a una campaña** | — | **No disponible (M7)**: no se atribuye el registro a la última campaña ni se infiere histórico |

## 7. Campañas de captación (G-5, G-8)
Sin motor nuevo. La audiencia externa es un segmento o filtros con `population=EXTERNAL` (+ `eligibleEmail` por el usuario). Se verifican por prueba: destinatarios por `contactId`/`identityId`, sin `userId` ni cuentas creadas, sin duplicados (`@@unique(campaignId, contactId)`), identidad concreta conservada, reevaluación antes de cada intento, tope de 5.000, presupuesto, bajas por enlace, reenvíos, `firstName` con respaldo, bloques `PUBLICATION` (eventos, locales, descuentos, cupones/actividades) sin datos privados ni tracking. **Los envíos reales y los correos de confirmación siguen deshabilitados; presupuestos en cero; R-17 sigue bloqueando solicitudes a importados.**

## 8. Plan por slices
| Slice | Alcance | Validación |
|---|---|---|
| **S1** (este) | Recuperación, inventario, plan, decisiones D-MKT-70…77 | Builds y 39 scripts de partida (§9) |
| **S2** | Contrato `population`/`declaredSource`/`confirmation` + consultas; objetivo en la interfaz (crear, editar, detalle, duplicar, listado, filtro, calendario, resultados); filtros y atajos en CRM, segmentos y audiencia; etiquetas de estado de confirmación en la lista y la ficha | `shared`/`api`/`web` build, `nx lint`, pruebas unitarias nuevas y regresión de M4/M5/M5.2 |
| **S3** | Indicadores de captación; verificación de campañas de captación (destinatarios sin `userId`, editor, resultados, bajas, reenvíos) con pruebas de equivalencia y regresión | Ídem; guardianes estáticos de que no hay tracking, exportación ni motor paralelo |
| **S4** | Auditorías (autorización, elegibilidad, privacidad, indicadores, seguridad), validación consolidada, documentación, checklist de QA, informe `M5_3_CIERRE`, `M6_HANDOFF` | Todas las pruebas y builds; NO EJECUTADO registrado |

## 9. Validaciones de partida (2026-12-02)
`pnpm --filter shared run build` PASS · `prisma validate` PASS · `pnpm --filter api run build` PASS (exit 0). Batería de 39 scripts `test:external-contacts*`, `double-opt-in*`, `web-subscriptions`, `web-marketing-*`, `marketing-*`, `m3-consent`, `consent-*`, `contacts-*`: PASS 39/39 (§10). Los diagnósticos del IDE sobre `PrismaService`/`contactImport` observados durante la regeneración del cliente son residuales del servidor de lenguaje (el build sale con código 0).

## 10. Resultado de la batería de partida
**39/39 PASS, 0 FAIL** (todas unitarias o estáticas con doble de Prisma; **no son evidencia de PostgreSQL, Redis, BullMQ, SMTP, HTTP ni navegador: NO EJECUTADO**). Preexistentes fuera de alcance: `web:lint` (vitest no instalado) y `smoke-user-portal.ts(635)`.

## 11. Riesgos y operaciones que requerirían autorización
Ninguna operación remota ni migración. Detenerse si apareciera: nueva migración o dependencia, cambio sustancial en autenticación/libro/worker, o riesgo crítico de privacidad. Riesgo conocido a vigilar: `population=CONVERTED` y los filtros de consentimiento usan evaluación en memoria; por encima de 5.000 candidatos se informa «no calculable» (patrón existente).
