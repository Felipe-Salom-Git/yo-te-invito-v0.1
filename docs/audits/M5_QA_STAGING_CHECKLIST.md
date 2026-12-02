# M5 Campañas Email — Checklist de QA de integración (VPS staging)

Estado: **PENDIENTE — NO EJECUTADO**. Lo ejecuta el operador sobre una base y un Redis **desechables de staging** (nunca producción) y con un buzón de pruebas propio: **ninguna prueba envía a personas reales**. Hasta completar las secciones A–H y obtener la revisión jurídica **no se activa `MARKETING_EMAIL_SENDING_ENABLED` en ningún entorno con datos reales**. Antes hay que haber aplicado, además de las migraciones de M1–M4, `20261202180000_marketing_campaigns` (`npx prisma migrate deploy`, solo el operador, con copia previa).

## A. Migración (bloqueantes)
- [ ] **A1** `migrate deploy` aplica `…180000_marketing_campaigns` sin error (4 enums, 15 valores de `AuditAction`, 5 tablas, FK compuestas).
- [ ] **A2 CHECK que deben FALLAR por SQL directo:** campaña sin nombre o con asunto > 200; `blocks` que no es arreglo; estado ≠ `DRAFT/CANCELLED` sin confirmación completa; borrador con confirmación; hashes mal formados; destinatario con `resendCount` > 5, `SENT` sin `sentAt`, `SENDING` sin `claimedUntil`, huella/hash de baja inválidos; plantilla activa sin `activeNameKey`; remitente con dirección en mayúsculas o inválida.
- [ ] **A3 Triggers:** `UPDATE`/`DELETE` de `MarketingEmailTemplateVersion` falla; modificar `frozenContent`/`contentHash`/`frozenFilters`/`filtersHash`/`senderSnapshot`/`confirmedAt` de una campaña no borrador falla; volver a `DRAFT` tras `startedAt` falla; cambiar `campaignId`/`contactId`/`identityId`/`unsubscribeTokenHash`/`messageKey` de un destinatario falla; un `SENT` no puede cambiar de estado; `tenantId` inmutable.
- [ ] **A4** Unicidades: nombre activo de plantilla por tenant, dirección de remitente por tenant, `(campaignId, contactId)`, `messageKey`, `unsubscribeTokenHash`.
- [ ] **A5** Aditiva: ninguna tabla ni fila existente cambia.

## B. Permisos y aislamiento (HTTP, cuentas reales de dos tenants)
- [ ] **B1** Sin sesión 401; `USER`, `PRODUCER`, `SCANNER` 403 en todas las rutas `/marketing/campaigns*`, `/templates*`, `/senders*`, `/publications`.
- [ ] **B2** ADMIN: lista, ve y detiene; **403 `FORBIDDEN_ROLE`** en crear, editar, duplicar, confirmar, cancelar, reabrir, archivar, reenviar y en plantillas. MARKETING: todo sobre lo propio; **403 `FORBIDDEN_OWNER`** sobre lo ajeno; no puede detener ni gestionar remitentes.
- [ ] **B3** Un id de otro tenant responde 404 idéntico a un inexistente; `tenantId`, `status`, `createdBy*` en el cuerpo → 400.
- [ ] **B4** MARKETING suspendido/revocado: 401/403 en la siguiente petición.
- [ ] **B5** Todas las respuestas llevan `Cache-Control: private, no-store`.

## C. Redis y limitadores (bloqueantes)
- [ ] **C1** El script Lua (`SLIDING_WINDOW_LUA`) se ejecuta sin error y respeta límite, ventana deslizante, costo acumulado y reloj de Redis; `ZREM`/`settle` devuelven reservas.
- [ ] **C2** Con 2 instancias de la API, los límites (listado 90/min, ficha 40/min, stats 20/min, cuota de destinatarios, campañas) se **comparten**; reiniciar la API no los reinicia.
- [ ] **C3** Con Redis detenido: listado/ficha/destinatarios/campañas devuelven **503** (no se permite nada); sin `REDIS_URL` el motor **no arranca** y se registra el aviso.
- [ ] **C4** `POST /public/marketing/unsubscribe` con un token **válido** procesa la baja aunque Redis esté caído (y el resultado es verdadero: el evento `REVOKED` existe); un token **inválido** repetido → 429 por IP (la IP no se guarda: solo un hash con TTL como clave).
- [ ] **C5** Presupuesto diario por tenant: con `MARKETING_EMAIL_DAILY_BUDGET=N` no se hacen más de N intentos en 24 h (reintentos y reenvíos incluidos); con 0 no se envía nada.

## D. Consentimiento y carreras (PostgreSQL real, bloqueante)
- [ ] **D1** Audiencia: solo contactos con `GRANTED` explícito + identidad verificada + 18+ + cuenta activa; **no** `LEGACY_UNVERIFIED`, intenciones pendientes, `emailOptIn=true` heredado, staff, SCANNER ni otro tenant.
- [ ] **D2** Revocar/suprimir entre la programación y el envío ⇒ el destinatario queda `SKIPPED` con el motivo y **no** recibe correo.
- [ ] **D3** **Carrera baja↔envío:** repetir N veces una baja mientras el worker reclama; medir la ventana residual (entre la reevaluación y la aceptación SMTP) y confirmar que el **siguiente** intento la respeta y que ningún bloqueo de PostgreSQL permanece durante la llamada SMTP (`pg_stat_activity`/`pg_locks`).
- [ ] **D4** Cambio de dirección del contacto tras materializar ⇒ `IDENTITY_CHANGED`, nunca se envía a la nueva.
- [ ] **D5** Dos reconciliadores/instancias simultáneos: la campaña se inicia **una vez**, cada destinatario se crea una vez, sin envíos duplicados por reclamo.
- [ ] **D6** `HARD_BOUNCE` solo por rechazo síncrono confirmado del destinatario; error de autenticación/configuración/cuota **no** crea supresión.

## E. SMTP (buzón de pruebas; DonWeb/Ferozo o el proveedor real, nunca personas reales)
- [ ] **E1** Con credenciales válidas: el mensaje llega con `From` = remitente autorizado, `Reply-To`, `Message-ID` estable, `List-Unsubscribe` (https) y `List-Unsubscribe-Post: List-Unsubscribe=One-Click`.
- [ ] **E2** El enlace de baja del cuerpo y el de cabecera funcionan sin sesión y son idempotentes (`POST` de un clic desde un cliente real: Gmail/Outlook).
- [ ] **E3** SPF, DKIM y DMARC del dominio remitente alineados (**NV hasta verificarlo**); el proveedor acepta el `From` configurado.
- [ ] **E4** Límites reales del proveedor (mensajes/hora y /día, tamaño): documentar y fijar `MARKETING_EMAIL_DAILY_BUDGET` y `MARKETING_EMAIL_RATE_PER_SECOND` por debajo.
- [ ] **E5** Clasificación de errores con respuestas reales: destinatario inexistente (550 5.1.1 a `RCPT TO`), autenticación errónea, conexión rechazada, tiempo de espera; confirmar `failureKind` y estados.
- [ ] **E6** Confirmar qué **no** observa SMTP: rebotes asíncronos, quejas y entrega efectiva (no hay métricas de eso).

## F. Programación y recuperación (BullMQ + Redis reales)
- [ ] **F1** La campaña programada se inicia a su hora; con `MARKETING_EMAIL_SENDING_ENABLED=false` espera y registra `blockedReason`; pasados 30 min queda `SCHEDULE_MISSED`.
- [ ] **F2** Matar el worker en pleno envío: los reclamos vencen → `UNCERTAIN` → reintento; reiniciar Redis (`FLUSHALL` en staging): el siguiente tick reencola; ningún destinatario aceptado se reenvía.
- [ ] **F3** Cancelar una campaña en curso: no se envía a los pendientes; el envío ya entregado a SMTP no se interrumpe.
- [ ] **F4** `jobId` determinista (`rcp-<id>-<intento>`) y tick repetible único con varias instancias; sin reintentos automáticos de BullMQ.
- [ ] **F5** Publicación despublicada/vencida tras confirmar ⇒ `SCHEDULE_MISSED` (`PUBLICATION_UNAVAILABLE`), nunca se envía con enlaces inválidos.

## G. Motor heredado
- [ ] **G1** *(reemplazado por D-MKT-54)* El motor heredado quedó **retirado**: `POST /admin/campaigns/:id/send` → 410 `LEGACY_ENGINE_RETIRED` siempre; `LEGACY_CAMPAIGN_ENGINE_ENABLED` es obsoleta. Ver `M5_1_QA_STAGING_CHECKLIST` §G.
- [ ] **G2** Encolar jobs `campaign-emails` antes de cerrar el motor heredado: al procesarse quedan `SKIPPED` (`LEGACY_ENGINE_DISABLED`) sin enviar.
- [ ] **G3** El historial heredado sigue consultable por ADMIN; los enlaces `baja-promos?token=` antiguos siguen dando de baja.
- [ ] **G4** Los correos transaccionales (verificación, recuperación, confirmaciones) siguen enviándose sin cambios y una baja comercial no los impide.

## H. Privacidad y auditoría
- [ ] **H1** Ninguna respuesta de campañas contiene emails completos; la lista de destinatarios solo muestra el correo enmascarado; las cargas de auditoría no tienen emails, teléfonos ni tokens.
- [ ] **H2** Cada confirmación, edición que invalida, cancelación, detención, inicio, cierre y reenvío escribe su `AuditLog` (acciones del motor con actor `SYSTEM`); un fallo de auditoría revierte el cambio.
- [ ] **H3** Los tokens crudos no aparecen en ninguna tabla ni registro; solo `unsubscribeTokenHash`.

## I. Rendimiento (medir; no hay evidencia previa)
- [ ] **I1** Materializar 1.000 / 5.000 destinatarios: tiempo, consultas, memoria; confirmar el tope de 5.000 y el mensaje de «cálculo incompleto».
- [ ] **I2** Reconciliador con miles de destinatarios pendientes: tiempo por tick y lote de 500.
- [ ] **I3** Revisar planes (`EXPLAIN`) de las consultas del reconciliador (`status, nextAttemptAt`) y de la lista de destinatarios.

## J. Navegador
No aplica a M5 (sin interfaz). Se prueba en M5.1.
