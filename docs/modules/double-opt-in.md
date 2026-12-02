# Módulo `double-opt-in` — confirmación de suscripción sin cuenta (M5.2-S3)

Estado: **implementado en local, cerrado por defecto** (interruptor apagado, presupuesto 0). Decisiones: `DECISIONS.md` D-MKT-60/61 · plan: [`M5_2_S1_PLAN`](../audits/M5_2_S1_PLAN.md) · captación: [`marketing-external-contacts`](./marketing-external-contacts.md) · libro: [`consent`](./consent.md). Migración `20261203100000_marketing_external_contacts` (**sin aplicar**). PostgreSQL, Redis, BullMQ, SMTP, HTTP y navegador: **NO EJECUTADO**. **La revisión jurídica es requisito bloqueante antes de usar datos reales.**

**Principio:** un contacto externo se vuelve elegible **solo** cuando su titular, con su propia acción, confirma desde un enlace enviado a su email. Importar, cargar o aprobar evidencia **no** es consentimiento; ningún rol puede escribir un `GRANTED` en su nombre.

## 1. Flujo
1. **Solicitud.** (a) El visitante pide suscribirse en `/suscribirme` (email, nombre opcional, casilla explícita sin premarcar); (b) MARKETING pide la confirmación de los contactos de una importación cuya evidencia aprobó un ADMIN (`POST /marketing/confirmation-requests`). Se escribe un evento `REQUESTED` (pendiente; nunca habilita) y una fila `ContactConfirmationRequest` en **una** transacción; el correo se encola dentro de ella (si la cola falla no se escribe nada). Una solicitud nueva invalida la anterior (`REQUEST_INVALIDATED`, un solo enlace vivo por dirección).
2. **Correo fijo** (cola transaccional, no es campaña): quién pide, para qué, cómo ignorarlo; sin publicidad, sin imágenes ni seguimiento. El enlace es `…/confirmar-suscripcion#t=<token>`: el token va en el **fragmento** (el navegador no lo envía a ningún servidor, registro ni `Referer`).
3. **Confirmación** (`/confirmar-suscripcion`). Abrir el enlace (un GET) solo **muestra** el texto vigente: no confirma nada. La persona escribe su **fecha de nacimiento** (mayor de 18; real; calculada dinámicamente), marca la aceptación y envía (`POST`). En una transacción bajo el bloqueo del contacto: token válido, solicitud abierta y vigente (≤ 48 h), identidad activa, texto **vigente**, sin supresión, sin revocación posterior, contacto sin cuenta → `ConsentService.confirmDoubleOptIn` escribe `GRANTED` (`SUBJECT`, prueba `DOUBLE_OPT_IN`, sin usuario, versión exacta del texto), se consume la solicitud (uso único), se guarda la fecha como `SUBJECT_DECLARED` (nunca sobre datos de una cuenta) y se audita `CONSENT_DOUBLE_OPT_IN_CONFIRMED`. Es una **declaración**, no una verificación documental.
4. **Elegibilidad.** Reglas sin cambios (D-MKT-20): el contacto confirmado es elegible por los dos evaluadores con decisiones y motivos idénticos (probado con 9 estados de contactos externos). Sin fecha válida o menor de 18: inelegible. Sin excepciones para captación.

## 2. Quién puede pedir confirmación (D-MKT-61)
| Origen | Condición |
|---|---|
| Suscripción pública | La pide el propio titular. Una baja **voluntaria** previa no la impide (nada se habilita hasta que confirme); una **supresión** sí. |
| Importación aprobada | Evidencia `APPROVED` por ADMIN (la aprobación autoriza *pedir*, no es consentimiento); cubre solo los contactos que **esa** importación creó o reconoció; MARKETING ejecuta (ADMIN no). |
| Nunca | Procedencia desconocida, sin base de comunicación, revocados (para Marketing), suprimidos, ya suscriptos, con cuenta (gestionan desde su sesión), eliminados, con solicitud abierta. |
Cada solicitud guarda origen, importación y quién la pidió: la autorización es comprobable individualmente; un trigger rechaza solicitudes de importaciones sin evidencia aprobada.

## 3. Protecciones
- **Cerrado por defecto:** `DOUBLE_OPT_IN_EMAILS_ENABLED` (solo el literal `true`), `DOUBLE_OPT_IN_DAILY_BUDGET` (0), URL pública. Independiente del envío de campañas; no afecta los correos transaccionales.
- **Límites (Redis, fallan cerrado; el operador solo puede bajarlos):** 3 solicitudes por identidad y día (clave = hash de la dirección), vigencia 48 h, presupuesto diario por tenant, 10 solicitudes públicas por hora por IP (clave técnica hasheada, nunca se guarda), 10 lotes/h y 400 filas/h por usuario de Marketing, 5 intentos por token (la fecha no se puede adivinar), 20 confirmaciones por 10 min por IP. Sin Redis no se genera ni se envía nada (503 uniforme); las bajas válidas no dependen de este módulo.
- **Respuestas uniformes:** el alta pública siempre responde lo mismo (dirección conocida, suprimida, ya suscripta, inválida o limitada); la vista previa responde «válido/no válido»; la confirmación responde `CONFIRMED`, `TEXT_CHANGED` (nuevo texto) o `NOT_COMPLETED` genérico (vencido, usado, menor, supresión…). Todas `no-store` y `no-referrer`.
- **Token:** 256 bits CSPRNG; solo su sha-256 se guarda; no aparece en tablas, auditoría, logs ni respuestas; la página lo borra de la barra de direcciones. Limitación: viaja en el trabajo de la cola transaccional (Redis) hasta enviarse, como los correos de verificación existentes.
- **Idempotencia y carrera:** un segundo clic sobre un enlace ya confirmado devuelve `CONFIRMED` sin otro evento; dos confirmaciones simultáneas producen un solo `GRANTED`.

## 4. Vinculación posterior con una cuenta
`ContactsLinkService` (sin cambios): con email verificado y coincidente vincula el contacto; los datos de la cuenta prevalecen (`ACCOUNT` > `SUBJECT_DECLARED` > `CAPTURED`); **no** crea consentimiento; el `GRANTED` con `DOUBLE_OPT_IN`, las bajas y las supresiones se conservan. Una solicitud abierta deja de ser utilizable al vincularse (la cuenta gestiona su consentimiento).

## 5. Limitaciones conocidas
Una solicitud vencida o invalidada deja el estado «pendiente» del libro hasta la próxima solicitud, concesión o baja (no hay tarea de limpieza; la solicitud se marca `EXPIRED` al intentar usarla). Escribir direcciones ajenas en el formulario público puede generar hasta 3 correos por día a esa dirección (acotado por los límites). Sin CAPTCHA (D3). WhatsApp fuera de alcance.

## 6. Pruebas
`test:double-opt-in` (servicios con Prisma/limitador en memoria y cola simulada), `test:double-opt-in-static`, `test:web-subscriptions` (páginas públicas, sin renderizado) y `test:external-contacts-di` (cableado sobre `dist`). **NO EJECUTADO:** correo real, Redis/BullMQ, PostgreSQL (CHECK/triggers), HTTP y navegador.
