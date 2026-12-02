# M5.2 Captación y contactos externos — Checklist de QA de integración (pendiente; NO EJECUTADO)

Todo lo de M5.2 se probó con Prisma en memoria, limitador en memoria, cola simulada y análisis de fuentes. **Nada de esto se ejecutó contra PostgreSQL, Redis, BullMQ, SMTP, HTTP ni un navegador.** Este checklist es para el entorno de staging **con datos ficticios** (nunca personas reales: la revisión jurídica es bloqueante antes de datos reales). Las migraciones las aplica solo el operador con `npx prisma migrate deploy` (octava: `20261203100000_marketing_external_contacts`; acumuladas M1…M5.2 = 8). Complementa `M1…M5_1_QA_STAGING_CHECKLIST`.

## A. Migración (bloqueantes)
- [ ] `prisma migrate status` previo y aplicación por el operador; sin drift; sin `migrate dev`/`reset`.
- [ ] La migración corre entera en una transacción: los `ALTER TYPE … ADD VALUE` (AuditAction ×8, ContactDataTrust) no se usan en los CHECK/triggers de la misma migración.
- [ ] CHECK `ContactImport_rules_check`, `_evidence_check`, `_review_check` y `ContactConfirmationRequest_rules_check` (incl. `activeKey` = `contactId:identityId:channel::text:purpose`, `expiresAt ≤ createdAt + 48 h`): insertar filas válidas e inválidas.
- [ ] Triggers `contact_import_guard` (procedencia inmutable, revisión de una vía, terminal inmutable, sin DELETE) y `contact_confirmation_request_guard` (nace PENDING, usuario del tenant, importación con evidencia **APPROVED**, claves inmutables, terminal inmutable, sin DELETE): probar cada rechazo.
- [ ] `ContactInteraction` y `MarketingCampaign` conservan sus filas; las columnas nuevas son NULL.

## B. Importaciones (HTTP real, multipart)
- [ ] CSV (`,` `;` tab, UTF-8 y Windows-1252) y XLSX reales (Excel y LibreOffice); límite de 2 MB y 2.000 filas; plantilla vacía.
- [ ] Rechazos: `.xls`, `.xlsm`, `.zip`, binario con extensión `.csv`, XLSX con macros / vínculos externos / cifrado; **ZIP bomb real** (acotado, sin agotar memoria; medir el pico de memoria del proceso).
- [ ] Celdas con `=`, `+`, `-`, `@` invalidan la fila; fórmulas en XLSX devuelven solo el valor en caché.
- [ ] `validate` no escribe; `confirm` revalida; idempotencia por `confirmKey` (mismo archivo ⇒ mismo resultado); otra fuente o mapeo ⇒ otra importación.
- [ ] Interrupción real (matar el proceso a mitad): queda `PROCESSING`; tras 90 s se reanuda sin duplicar contactos.
- [ ] **Concurrencia real:** dos confirmaciones simultáneas del mismo archivo (una gana); dos usuarios en el mismo tenant (la comprobación de «una a la vez» es de mejor esfuerzo: verificar que no se duplican contactos).
- [ ] Cuotas con Redis: 5/h por usuario, tope diario por tenant; sin Redis ⇒ 503 y nada escrito; una importación rechazada devuelve la cuota.
- [ ] Aislamiento de tenants (A no ve ni toca B) con dos tenants reales.

## C. Carga manual, corrección y cambio de identidad
- [ ] Alta con email nuevo / existente / de usuario registrado (datos intactos) / suprimido (no se toca) / eliminado.
- [ ] Corrección solo de nombre y ciudad; rechazo para contactos con cuenta, identidad verificada o datos del titular.
- [ ] Cambio de email: la identidad anterior queda retirada (historial intacto); conflicto con otro contacto ⇒ 409 sin fusión; dirección con decisión de consentimiento ⇒ rechazo; solicitud pendiente de la dirección anterior invalidada.

## D. Evidencia y solicitudes de confirmación
- [ ] ADMIN aprueba/rechaza una sola vez; MARKETING no puede; otro tenant ⇒ 404; aprobar no escribe el libro.
- [ ] Solicitudes solo a contactos que **esa** importación creó o reconoció; saltos correctos (suprimido, revocado, ya suscripto, con cuenta, pendiente); trigger rechaza una importación sin evidencia aprobada (probar por SQL).
- [ ] Interruptor `DOUBLE_OPT_IN_EMAILS_ENABLED=false` y presupuesto 0: no se envía nada; con ambos abiertos y **buzón de pruebas**: un correo por solicitud, enlace `…/confirmar-suscripcion#t=…`, sin publicidad, sin seguimiento.
- [ ] Límites con Redis: 3 por dirección y día, presupuesto diario, 10 solicitudes públicas/h por IP, 5 intentos por token; sin Redis ⇒ no se genera ni envía nada.

## E. Doble opt-in (navegador + HTTP)
- [ ] `/suscribirme`: respuesta idéntica para dirección nueva, conocida, suprimida, registrada, inválida y limitada (comparar cuerpo, código y **tiempos**).
- [ ] `/confirmar-suscripcion#t=…`: abrir el enlace **no confirma**; el token desaparece de la barra y del historial; sin `Referer`; confirmación con fecha ≥ 18 ⇒ `GRANTED` (`SUBJECT`, `DOUBLE_OPT_IN`, sin usuario); menor / fecha imposible / vencido (48 h) / usado / suprimido / revocado / cuenta vinculada ⇒ mensaje genérico.
- [ ] Texto cambiado entre la vista y la confirmación ⇒ pide aceptar el nuevo; dos pestañas confirmando a la vez ⇒ un solo `GRANTED`.
- [ ] El token no aparece en logs de la API, del proxy ni en `AuditLog`; revisar el trabajo en la cola de correo (Redis) y su retención.
- [ ] Tras confirmar, el contacto es elegible (CRM) y entra en una audiencia de campaña de prueba (envío real deshabilitado); la baja por enlace funciona sin sesión.

## F. Vinculación posterior
- [ ] Un contacto confirmado se registra con el mismo email verificado: queda vinculado, conserva historial, procedencia, `GRANTED` y bajas; datos de la cuenta prevalecen; no se crea ningún evento de consentimiento; una supresión previa sigue vigente.

## G. Interfaz (navegador real)
- [ ] `/marketing/nuevo-contacto`, `/marketing/importaciones` (lista, asistente de 4 pasos, detalle), panel «Corregir datos» de la ficha y panel de solicitudes: estados de carga, vacío, error, permisos (ADMIN sin asistente; revisión de evidencia solo ADMIN).
- [ ] 360 px, tema claro y oscuro, teclado y lector de pantalla; el archivo no se guarda en el navegador; la plantilla descargable solo tiene encabezados.
- [ ] `/suscribirme` y `/confirmar-suscripcion`: responsive, accesibilidad, `noindex`, `referrer: no-referrer`.

## H. Privacidad y auditoría (consultas de solo lectura)
- [ ] `ContactImport` e `issues` sin valores personales; `AuditLog` de M5.2 sin emails, teléfonos ni nombres; la solicitud guarda solo `tokenHash`.
- [ ] Consulta de integridad: 0 `GRANTED` con `DOUBLE_OPT_IN` sin `ContactConfirmationRequest` `CONFIRMED` asociada; 0 solicitudes `APPROVED_IMPORT` con importación no aprobada; 0 interacciones `MARKETING_IMPORT` sobre contactos suprimidos.

## I. Pendientes heredados
M1…M5.1 (QA de integración y de navegador), R-11…R-15, revisión jurídica (texto de consentimiento, retención D-MKT-19, qué ve Marketing de contactos sin consentimiento, correo de confirmación) y entregabilidad SPF/DKIM/DMARC del correo transaccional.
