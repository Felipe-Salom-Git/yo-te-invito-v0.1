# M4 CRM y segmentación — Checklist de QA de integración y rendimiento (VPS staging)

Estado: **PENDIENTE — NO EJECUTADO**. Lo ejecuta el operador sobre una base **desechable de staging** (nunca producción). Ninguna prueba de M4 se ejecutó contra PostgreSQL, HTTP ni navegador: solo pruebas unitarias con un Prisma en memoria (`scripts/contacts-fake-prisma.util.ts` + `scripts/marketing-read-fake.util.ts`), que **no** prueban SQL real, planes de consulta, índices ni rendimiento. Antes de este checklist hay que haber aplicado, además de las migraciones pendientes de M1–M3, `20261202170000_marketing_segments`.

## A. Migración (bloqueantes)
- [ ] **A1 — Aplicación** con snapshot previo: `npx prisma migrate deploy` aplica `…170000_marketing_segments` sin error (enum `MarketingSegmentVisibility`, tabla `MarketingSegment`, 6 valores de `AuditAction`).
- [ ] **A2 — CHECK `MarketingSegment_rules_check` que deben FALLAR por SQL directo:** nombre vacío o > 120; `filtersVersion` < 1; `filters` que no sea objeto JSON; `createdByRole` distinto de `ADMIN`/`MARKETING`; descripción > 500; `deletedAt` NULL con `activeNameKey` NULL; `deletedAt` con `activeNameKey` no nulo; `deletedByUserId` sin `deletedAt`.
- [ ] **A3 — Unicidad:** dos segmentos activos del mismo tenant con el mismo `activeNameKey` → falla; el mismo nombre en otro tenant → permitido; tras la baja lógica (`activeNameKey = NULL`) el nombre se puede reutilizar.
- [ ] **A4 — Trigger `marketing_segment_guard`:** `createdByUserId`/`updatedByUserId`/`deletedByUserId` de otro tenant → falla; `tenantId` inmutable en `UPDATE`.
- [ ] **A5 — `ON DELETE SET NULL`:** borrar físicamente al creador pone `createdByUserId` en NULL, conserva `createdByRole`/`createdByName` y el segmento sigue listado (el trigger no impide ese `UPDATE` implícito).
- [ ] **A6 — Aditiva:** ninguna tabla ni fila existente cambia.

## B. Permisos y aislamiento (HTTP, cuentas reales de dos tenants)
- [ ] **B1** Sin sesión → 401; usuario `USER`, `PRODUCER`, `SCANNER` → 403 en **todas** las rutas `/marketing/contacts*` y `/marketing/segments*`.
- [ ] **B2** MARKETING activo y ADMIN: 200. MARKETING suspendido/revocado: 401/403 en la **siguiente** petición.
- [ ] **B3** Un id de contacto o de segmento de **otro tenant** responde 404 con el mismo cuerpo que un id inexistente; los listados y conteos de un tenant nunca incluyen datos del otro.
- [ ] **B4** `tenantId` en la query o el cuerpo → 400 (estricto); `segmentId` en `/marketing/contacts` → 400.
- [ ] **B5** MARKETING no puede editar ni eliminar el segmento de un colega (403 `SEGMENT_FORBIDDEN`); ADMIN sí; el creador sí. Suspender/revocar al creador no afecta al segmento.
- [ ] **B6** No existe ninguna ruta de escritura sobre contactos, consentimientos o supresiones (`POST/PUT/PATCH/DELETE /marketing/contacts*` → 404/405).
- [ ] **B7** Todas las respuestas llevan `Cache-Control: private, no-store`; un proxy intermedio no las guarda.

## C. Privacidad y auditoría
- [ ] **C1** Ninguna respuesta de `GET /marketing/contacts` ni de `/recipients` contiene email, teléfono o fecha de nacimiento completos; sí enmascarados (`j***@dominio.com`, `+•••••4567`).
- [ ] **C2** `GET /marketing/contacts/:id` y `/interactions` escriben **una** fila `AuditLog` (`MARKETING_CONTACT_VIEWED` / `_HISTORY_VIEWED`) con actor, tenant y `contactId` y **sin** PII; el listado no audita.
- [ ] **C3** `/recipients` escribe `MARKETING_RECIPIENTS_VIEWED` (rol, canal, segmento, página, filas devueltas, **nombres** de filtros). Forzar un fallo de `AuditLog` (p. ej. revocando `INSERT` en una base desechable) → la petición falla y **no** se entregan datos ni se consume cuota.
- [ ] **C4** Alta/edición/baja de segmento escriben su `AuditLog` en la misma transacción; si la auditoría falla, el cambio se revierte.
- [ ] **C5** La ficha muestra `Edad desconocida`, `Identidad no verificada`, `Sin cuenta`, `Consentimiento otorgado/pendiente/revocado`, `Preferencia heredada sin reconfirmar`, `Supresión comercial` y los motivos coherentes con `CommercialEligibilityService` para los mismos contactos.
- [ ] **C6** Un segmento no admite `email` ni `phone` entre sus filtros.

## D. Cuotas y límites
- [ ] **D1** Más de 30 consultas de destinatarios en 10 min por usuario → 429 con `retryAfterSeconds`; más de 1.000 filas por hora → 429; otro usuario no se ve afectado. Reiniciar la API reinicia la cuota (limitador en memoria): **decidir limitador persistente antes de datos reales**.
- [ ] **D2** `limit` > 50, `page` > 100 y claves desconocidas → 400. `GET /stats` > 20/min → 429.

## E. Rendimiento sobre datos de staging (a medir; no hay evidencia previa)
Cargar una base desechable con N = 1.000 / 5.000 / 20.000 contactos (≈ 60 % con cuenta, ≈ 20 % con consentimiento otorgado, eventos de revocación y supresión) y registrar tiempos p50/p95 y `EXPLAIN (ANALYZE, BUFFERS)`:
- [ ] **E1** Listado sin filtros, con `name`, `city`, `account`, `verification`, edad: confirmar uso de índices por tenant y tiempo aceptable con `skip` hasta 5.000.
- [ ] **E2** `email`/`phone` por prefijo: `startsWith` genera `LIKE 'x%'`; con la colación por defecto **no** usa el índice `(tenantId, type, valueNormalized)`. Evaluar `text_pattern_ops` (migración adicional, requiere aprobación). `name`/`city` con `ILIKE '%x%'`: recorrido de la partición del tenant; medir antes de proponer `pg_trgm` (extensión no autorizada).
- [ ] **E3** Filtros `eligibleEmail`, `consentStatus`, cumpleaños, fuente y última interacción: confirmar que la precondición `EXISTS` sobre `CommercialConsentEvent` usa `(tenantId, contactId, channel, …)`; medir el camino de candidatos con 5.000 filas (memoria, tiempo, número de consultas ≈ 8 por lote de 1.000).
- [ ] **E4** Confirmar el tope de 5.000 candidatos: con 5.001 contactos y un filtro sin precondición el cálculo se informa como **no completado** (sin lista, sin total, sin cero). Decidir si el tope se mantiene.
- [ ] **E5** Interacciones: la carga de `ContactInteraction` por lote (origen/última) lee todas las filas de los contactos del lote; medir con contactos de muchas interacciones y valorar un índice `(tenantId, contactId, occurredAt)`.
- [ ] **E6** `GET /marketing/contacts/stats` con 20.000 contactos: tiempo y consultas; confirmar que las cifras coinciden con las del listado filtrado equivalente.

## F. Navegador (360 px, tema claro y oscuro)
- [ ] **F1** Navegación: «Base de contactos», «Segmentación» y «Listados» activas; el resto «Próximamente».
- [ ] **F2** Listado: estados de carga, vacío, error (con «Reintentar»), «cálculo no completado»; filtros combinables aplicados con «Aplicar», estado en la URL, botón «atrás».
- [ ] **F3** Ficha responsiva; «Ver historial completo» audita una vez por página; recargar la ficha vuelve a auditar.
- [ ] **F4** Segmentos: «Guardar como segmento» desde filtros, calcular cantidades, editar, eliminar con confirmación; vista de destinatarios solo tras pulsar «Mostrar destinatarios»; sin botones de descarga, copia, envío ni exportación.
- [ ] **F5** Dashboard: cifras reales, enlaces filtrados que muestran el mismo número, «No calculable» cuando corresponde, WhatsApp «No disponible», aclaración de que «contactos capturados» ≠ usuarios.
- [ ] **F6** Cerrar sesión y entrar con otra cuenta en el mismo navegador: no se ven datos de la cuenta anterior (cachés por usuario).
