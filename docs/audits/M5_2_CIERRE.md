# M5.2 — Captación y contactos externos: informe de cierre consolidado

Fecha: 2026-12-02 · Rama `staging` (local; **sin push, deploy, aplicación de migraciones, comunicaciones reales ni producción**). Estado: **CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN Y DE NAVEGADOR PENDIENTES; CORREOS DE CONFIRMACIÓN Y ENVÍO DE CAMPAÑAS DESHABILITADOS; REVISIÓN JURÍDICA BLOQUEANTE ANTES DE DATOS REALES**. Plan: [`M5_2_S1_PLAN`](./M5_2_S1_PLAN.md) · decisiones `DECISIONS.md` D-MKT-55…69 · módulos [`marketing-external-contacts`](../modules/marketing-external-contacts.md), [`double-opt-in`](../modules/double-opt-in.md), [`marketing-captation-portal`](../modules/marketing-captation-portal.md) · QA [`M5_2_QA_STAGING_CHECKLIST`](./M5_2_QA_STAGING_CHECKLIST.md) · handoff [`M5_3_HANDOFF`](../context/M5_3_HANDOFF.md). Etiquetas: **PASS** (ejecutado) · **NO EJECUTADO** (requiere PostgreSQL/Redis/BullMQ/SMTP/HTTP/navegador) · **NV** (no verificado). **No se aplicó ninguna migración, no se envió ningún correo ni se accedió a servicios remotos** (único acceso remoto: consulta del registro de npm autorizada para las dos dependencias).

## 1. Implementación por slice
| Slice | Entregado | Commit |
|---|---|---|
| **S1** Arquitectura | Plan y schema definitivos, D-MKT-55…63, dependencias verificadas (versiones, licencias, `npm audit`, transitivas), guardián `test:consent-eligibility` actualizado a D-MKT-54 | `dc08143` |
| **S2** Contactos e importaciones | Dependencias fijadas, schema + migración octava (sin aplicar), contratos, objetivo comercial (backend), alta manual, corrección y cambio de identidad controlados, importación CSV/XLSX (validar / confirmar / reanudar), procedencia y evidencia, historial, revisión de evidencia por ADMIN, auditoría, limitadores | `4f611fc` |
| **S3** Doble opt-in y elegibilidad | Solicitudes (página pública y desde importaciones aprobadas), tokens solo en hash, `ConsentService.confirmDoubleOptIn`, endpoints y páginas públicas mínimas, correo fijo, interruptor y presupuesto propios (cerrados), límites, equivalencia de elegibilidad y vinculación posterior | `ee0e3cf` |
| **S4** Portal | «Nuevo contacto», corrección en la ficha, asistente de importación (4 pasos), historial y detalle, revisión de evidencia (ADMIN) y solicitudes de confirmación (MARKETING), navegación, repositorios y hooks | `4218ac1` |
| **S5** Auditoría y cierre | Auditoría de seguridad, privacidad y permisos, validación consolidada, este informe, checklist de QA, handoff de M5.3, STATUS/BACKLOG/INDEX/SCRIPTS | commit documental final (`git log --oneline 4218ac1..HEAD`) |

## 2. Arquitectura definitiva
`Next.js → ApiRepository → Controllers (Zod estricto, JwtOrDevAuthGuard + MarketingGuard, `private, no-store`) → Services → Prisma`. Lo público (`/public/subscriptions…`) no lleva sesión, toma el tenant del servidor y responde de forma uniforme. **No se creó** una base de contactos, un motor comercial ni un sistema de consentimiento paralelos: la captura usa `ContactsCaptureService`, el consentimiento solo lo escribe `ConsentService` (único escritor del libro), la elegibilidad la deciden `CommercialEligibilityService` / `ContactEligibilityBatchService` **sin ninguna excepción para captación** (un guardián estático lo verifica) y las campañas usan el motor existente. El módulo de captación nunca importa el servicio de consentimiento.
- **Captación** (`modules/marketing-external-contacts`): alta manual, corrección, cambio de identidad, importaciones, historial, revisión de evidencia.
- **Doble opt-in** (`modules/double-opt-in`): `ConfirmationRequestService` (solicitar), `DoubleOptInConfirmService` (vista previa y confirmación), controladores público y de Marketing.
- **Consentimiento:** `ConsentService.confirmDoubleOptIn` (entrada estrecha, ganchos obligatorios); `grantConsent` sigue rechazando `DOUBLE_OPT_IN`.
- **Objetivo comercial:** `MarketingCampaign.objective` (nullable; no invalida la confirmación; se copia al duplicar; filtra el listado). **Sin interfaz** (M5.3).

## 3. Dependencias incorporadas (D-MKT-56)
| Paquete | Versión fijada | Licencia | Transitivas | Justificación |
|---|---|---|---|---|
| `csv-parse` | 7.0.3 | MIT | ninguna | Parser CSV con límite de registros; build CJS |
| `read-excel-file` | 9.3.17 | MIT | `fflate`, `saxen`, `unzipper-esm` (`graceful-fs`, `node-int64`), `worker-f` | Lee solo **valores** de XLSX (sin evaluar fórmulas); entrada `read-excel-file/node` con build `require` |
Verificadas en el registro oficial el 2026-12-02; `npm audit` en directorio aislado: **0 vulnerabilidades**; instaladas con `--ignore-scripts` y versión exacta (sin `^`). Se evitó la 9.3.20 (13 días de antigüedad). La inspección del ZIP la hace código propio antes de entregar el archivo a la librería. Sin otras dependencias (API ni web).

## 4. Migración (D-MKT-63)
`apps/api/prisma/migrations/20261203100000_marketing_external_contacts/migration.sql` (339 líneas): 9 enums, 8 valores de `AuditAction`, `ContactDataTrust.SUBJECT_DECLARED`, 3 columnas nullable en `ContactInteraction` (`declaredSource`, `captureBasis`, `evidenceKind`), `MarketingCampaign.objective` nullable (+ índice), tablas `ContactImport` y `ContactConfirmationRequest`, 4 CHECK y 2 triggers escritos a mano. Generada con `prisma migrate diff` datamodel→datamodel (**sin base de datos**); aditiva (sin DROP/DELETE/UPDATE; un guardián estático lo comprueba); no usa valores nuevos de enums existentes en sus CHECK. **Octava migración acumulada, sin aplicar.** Los CHECK y triggers **nunca se ejecutaron contra PostgreSQL** (reimplementados en el doble de pruebas).

## 5. Matriz de permisos
| Acción | MARKETING | ADMIN |
|---|---|---|
| Alta manual, corrección de nombre/ciudad, cambio de identidad (contactos externos sin cuenta ni identidad verificada) | Sí | Sí |
| Validar / confirmar importaciones | Sí | **No** (`FORBIDDEN_ROLE`, también en el servicio) |
| Ver el historial (resúmenes) | Todo el equipo | Todo |
| Ver incidencias por fila (códigos, nunca valores) | Solo las propias | Todas |
| Aprobar / rechazar evidencia (una vez, definitiva) | **No** | Sí |
| Pedir confirmación a contactos de una importación con evidencia aprobada | Sí | **No** |
| Otorgar consentimiento, levantar supresión, eludir bajas, borrar físicamente, alterar evidencia, modificar usuarios registrados, otro tenant, exportar contactos | **Prohibido** | Sin ampliar |
Los permisos comerciales de M5 no cambian. Todo se aplica en el servicio (no solo en el controlador); otro tenant: `NOT_FOUND` uniforme.

## 6. Seguridad de las importaciones
Tipo real por contenido (firma + extensión; `.xls/.xlsm/.xlsb/.ods/.zip` rechazados) · ZIP: directorio central inspeccionado y **cada entrada inflada con tope** (cabecera mentirosa = bomba ⇒ `FILE_UNSAFE`), máx. 200 entradas, 10 MB por entrada, 20 MB totales, macros / vínculos externos / objetos incrustados / cifrado / rutas `..` rechazados · solo se leen valores (las fórmulas no se evalúan; celdas `= @ + -` invalidan la fila) · 2 MB, 2.000 filas, 5/h por usuario, tope diario por tenant (solo el operador, por entorno; fuera de los techos duros se ignoran) · sin Redis no se importa · archivo solo en memoria, **nunca en disco** · `ContactImport` e informes solo con hashes, contadores y `{fila, campo, código}` (**sin valores personales**) · idempotencia por `confirmKey` (no solo el hash del archivo), reanudación, concurrencia por fila, aislamiento por tenant, auditoría sin PII · **no existe exportación** (la plantilla es una fila de encabezados).

## 7. Flujo del doble opt-in
Solicitud (página pública o evidencia aprobada) → `REQUESTED` pendiente + fila con **hash** del token + correo fijo, en una transacción → el titular abre el enlace (`#t=` en el fragmento; **un GET no confirma**) → ve el texto vigente → declara su fecha de nacimiento (≥ 18), acepta y envía → transacción bajo el bloqueo del contacto: token, vigencia ≤ 48 h, identidad activa, texto vigente, sin supresión ni revocación posterior, sin cuenta → `GRANTED` (`SUBJECT`, `DOUBLE_OPT_IN`, sin usuario) + solicitud consumida + fecha `SUBJECT_DECLARED` + auditoría. Respuestas uniformes (`RECEIVED`, `{valid}`, `CONFIRMED`/`TEXT_CHANGED`/`NOT_COMPLETED`), `no-store`, `no-referrer`, token ausente de tablas, auditoría y logs. Cerrado por defecto: `DOUBLE_OPT_IN_EMAILS_ENABLED` apagado, presupuesto 0; sin Redis no se genera ni envía nada. Detalle: [`double-opt-in`](../modules/double-opt-in.md).

## 8. Pruebas y validaciones (todas unitarias o estáticas; **no deben presentarse como evidencia de PostgreSQL, Redis, BullMQ, SMTP, HTTP ni navegador**)
| Validación | Resultado |
|---|---|
| `shared`, `api` (incl. `prisma generate`), `scanner` y `web` (`next build`, con las rutas nuevas) build; `nx lint` de `shared`, `api`, `scanner`; `prisma validate` | PASS |
| `web:lint` (`tsc`) | **FAIL preexistente** (`vitest` no instalado en `lib/categories/subcategoryRailThreshold.test.ts`); es el único error; no se corrigió |
| Nuevas: `test:external-contacts-import-file` (contratos, límites, CSV/XLSX reales, ZIP hostiles), `test:external-contacts`, `test:external-contacts-static`, `test:external-contacts-di`, `test:double-opt-in`, `test:double-opt-in-static`, `test:web-subscriptions`, `test:web-marketing-captation` | PASS |
| Regresión M1–M5.1 (41 scripts en la pasada final, sobre un total de 49 con los 8 nuevos: campañas, audiencias, motor, DI, CRM, elegibilidad por lotes, segmentos, M3, preferencias, consentimiento, contactos, motor heredado retirado, acceso/staff/separación/auth, frescura pública y web de Marketing) | PASS (41/41) |
| Guardianes actualizados por consumidores previstos: `test:consent-eligibility` (D-MKT-54), `test:contacts-capture`, `test:consent-service` | PASS |
| Migración y triggers, CHECK, Lua, BullMQ, SMTP, HTTP multipart real, memoria con archivos reales (incl. bomba ZIP real), arranque de la API, concurrencia real, rendimiento, renderizado, 360 px, accesibilidad real | **NO EJECUTADO** |
Los XLSX de las pruebas son sintéticos (generados por una utilidad de prueba): **no se probaron con archivos producidos por Excel o LibreOffice** (NO EJECUTADO).

## 9. Commits
`dc08143` (S1) · `4f611fc` (S2) · `ee0e3cf` (S3) · `4218ac1` (S4) · commit documental de cierre (S5). Sin push.

## 10. Hallazgos e incidencias
Corregidos durante la etapa (con prueba):
- **H-1:** `test:consent-eligibility` fallaba tras D-MKT-54 (aserción obsoleta sobre el worker heredado retirado). Se sustituyó por las invariantes actuales (el worker no lee preferencias ni llega al proveedor, solo marca `SKIPPED`), sin quitar cobertura.
- **H-2:** guardianes estáticos de «quién usa los servicios» (`contacts-capture`, `consent-service`) actualizados para los consumidores previstos (captación: solo captura; doble opt-in: libro), con aserciones nuevas (la captación nunca vincula cuentas).
- **H-3 (riesgo real):** el CHECK `expiresAt ≤ createdAt + 48 h` podía rechazar solicitudes si el reloj de la aplicación iba por delante del de la base; ahora `createdAt` se fija con el mismo instante.
- **H-4:** el cambio de identidad bloqueaba también con una solicitud pendiente; ahora solo lo bloquean las **decisiones** (otorgado/revocado/suprimido).
Abiertos / limitaciones aceptadas (BACKLOG R-16…R-18):
- **H-5:** tras una solicitud vencida o invalidada, el libro conserva el estado «pendiente» hasta la siguiente solicitud, concesión o baja (no hay tarea de limpieza; la solicitud se marca `EXPIRED` al usarse).
- **H-6:** «una importación a la vez por tenant» es de mejor esfuerzo (dos usuarios simultáneos pueden solaparse; no hay duplicados porque cada fila es idempotente).
- **H-7:** el alta pública hace trabajo distinto según la dirección: la respuesta es uniforme pero el **tiempo** podría permitir enumeración; sin CAPTCHA (D3).
- **H-8:** el token viaja en el trabajo de la cola transaccional (Redis) hasta enviarse, como los correos de verificación existentes.
- **H-9:** escribir direcciones ajenas en el formulario público puede crear contactos sin confirmar y hasta 3 correos por día a esa dirección (acotado); no hay eliminación automática (D-MKT-19 solo recomienda).
- **H-10:** el correo de confirmación a contactos con evidencia aprobada es una comunicación a quien aún no consintió: **requiere revisión jurídica** (es una decisión de producto aprobada, no jurídica).
- **H-11:** `validate` e importar dependen de Redis (sin Redis ⇒ 503); el contenido de `WEB_APP_URL` define el enlace del correo (solo el operador).

## 11. Decisiones técnicas adoptadas sin aprobación específica
D-MKT-64…69 en `DECISIONS.md`: email obligatorio y sin fecha de nacimiento en la carga; plantilla CSV; reglas operativas de la importación; cambio de identidad; contrato del `GRANTED` por correo y token en el fragmento; alta pública uniforme; portal.

## 12. Pendientes de QA
[`M5_2_QA_STAGING_CHECKLIST`](./M5_2_QA_STAGING_CHECKLIST.md) (A–I) además de los checklists M1…M5.1: migración y triggers reales, importaciones con archivos reales y bomba ZIP real, Redis y cuotas, correo a un buzón de pruebas, navegador (asistente, páginas públicas), 360 px, accesibilidad.

## 13. Estado final de Git
Rama `staging`, sin push. **Ocho** migraciones acumuladas sin aplicar (`…120000_marketing_role` a `20261203100000_marketing_external_contacts`). Ajenos preservados: `.claude/settings.json.20261130_180329.bak`, `.cursorignore` y los 2 stashes (`crlf-email-queue-local`, `admin-gastro-locations-wip`). Motor heredado retirado, envío de campañas deshabilitado, presupuestos diarios en cero y correos de confirmación deshabilitados.

## 14. Siguiente etapa
**M5.3 no se inició** (integración comercial: objetivos en la interfaz, segmentación avanzada, audiencias mixtas, campañas de captación, indicadores): ver [`M5_3_HANDOFF`](../context/M5_3_HANDOFF.md). Esperando la aprobación expresa del cierre de M5.2.
