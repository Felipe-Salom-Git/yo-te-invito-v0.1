# Módulo `marketing-external-contacts` — captación de contactos externos (M5.2)

Estado: **S2 implementado en local** (carga manual, corrección controlada, importación CSV/XLSX, procedencia, evidencia e historial). El doble opt-in y la página pública son S3; el portal visual, S4. Decisiones: `DECISIONS.md` D-MKT-55…63 · plan: [`M5_2_S1_PLAN`](../audits/M5_2_S1_PLAN.md) · migración `20261203100000_marketing_external_contacts` (**octava, sin aplicar**). Todo lo que requiere PostgreSQL, Redis, HTTP o navegador es **NO EJECUTADO**.

**Principio:** cargar o importar un contacto **no concede consentimiento** ni lo solicita. Este módulo no usa `ConsentService`, no escribe el libro (solo lo lee para saber si un contacto está suprimido o tiene historial) y no envía correos (un guardián estático lo verifica).

## 1. Piezas
| Pieza | Ubicación | Función |
|---|---|---|
| Contratos | `packages/shared/src/contacts/external-contacts.ts` | Cuerpos estrictos, límites por defecto, enums de procedencia, vistas |
| Lectura de archivos | `import-file.util.ts` | CSV (UTF-8/Windows-1252, `,` `;` tab) y XLSX en memoria; inspección del ZIP |
| Filas | `import-rows.util.ts` | Sugerencia de columnas, validación, duplicados, clave de idempotencia |
| Clasificación | `external-contact-lookup.service.ts` | `NEW`/`EXISTING`/`RESTRICTED`/`SUPPRESSED`/`UNAVAILABLE` (solo lectura) |
| Carga y corrección | `external-contacts.service.ts` | Alta manual, corrección de nombre/ciudad, cambio de identidad |
| Importación | `contact-import.service.ts` | `validate` (vista previa) y `confirm` (con reenvío del archivo) |
| Historial y evidencia | `contact-import-history.service.ts` | Listado, detalle y revisión de evidencia por ADMIN |
| API | `external-contacts.controller.ts` | `/marketing/external-contacts…` y `/marketing/contact-imports…` |

## 2. Reglas
- **Captura reutilizada:** cada fila pasa por `ContactsCaptureService` (email normalizado deduplica por tenant; el teléfono nunca fusiona; un contacto vinculado o verificado no recibe datos nuevos; eliminados/anonimizados no se reutilizan). Canales nuevos: `MARKETING_MANUAL`, `MARKETING_IMPORT` (texto, sin migración). El **email es obligatorio** (identifica y deduplica).
- **Sin fecha de nacimiento:** no se recoge en la carga ni en la importación; la aporta el titular al confirmar (S3).
- **Procedencia por evento** (`ContactInteraction`: `declaredSource`, `captureBasis`, `evidenceKind`): la declaración de un empleado **no es consentimiento ni prueba**. Un empleado nunca puede declarar «el titular lo solicitó» (`SUBJECT_REQUEST` lo fija solo la página pública; la base de datos lo rechaza en importaciones).
- **Suprimidos:** una fila de un contacto suprimido no se toca (ni siquiera se registra interacción); no hay reactivación.
- **Corrección:** solo `fullName` y `city`, mientras el dato esté vacío o `CAPTURED`; nunca datos de cuentas ni declarados por el titular; sin cuenta ni identidad verificada. Auditada con nombres de campo, sin valores.
- **Cambio de identidad:** retira la identidad anterior y crea la nueva (nunca edita el valor); solo identidades sin verificar y **sin historial de consentimiento**; conflicto con otro contacto ⇒ `IDENTITY_IN_USE` (sin fusión); invalida solicitudes pendientes de la identidad anterior; el consentimiento no viaja.

## 3. Importación
1. `POST /marketing/contact-imports/validate` (multipart: `file` + `options` JSON). Sin mapeo devuelve encabezados saneados y un mapeo **sugerido**; con mapeo devuelve la vista previa (nuevos, existentes, conflictos, suprimidos, inválidos, duplicados, omitidos). No escribe nada (solo audita la validación).
2. `POST …/confirm`: se **reenvía** el archivo con mapeo y procedencia; se revalida todo. Clave de idempotencia = hash de tenant + actor + archivo + mapeo + procedencia + evidencia + país + versión de formato. Misma clave y terminada ⇒ repetición sin cambios ni cargo de cuota. `FAILED`/abandonada ⇒ se **reanuda** (las filas ya capturadas se repiten por su `requestKey`). Una importación a la vez por tenant (arrendamiento de 90 s).
3. Estados: `COMPLETED` solo si todas las filas se incorporaron o reconocieron; `PARTIAL` si hubo inválidas, duplicadas, conflictos, suprimidas u omitidas (**nunca** se presenta como éxito total); `FAILED`.
4. **Seguridad del archivo:** tipo real por contenido (extensión y firma deben coincidir; `.xls`, `.xlsm`, `.xlsb`, `.ods`, `.zip` rechazados); XLSX: directorio central inspeccionado y **cada entrada inflada de verdad con tope** (cabeceras mentirosas = ZIP bomb ⇒ `FILE_UNSAFE`), máx. 200 entradas, 10 MB por entrada y 20 MB en total; macros, vínculos externos, objetos incrustados, cifrado y rutas `..` rechazados; solo se leen **valores** (las fórmulas no se evalúan); celdas que empiezan por `= @ + -` invalidan la fila; filas y celdas acotadas.
5. **Límites** (solo el operador, por entorno; fuera de los techos duros se ignoran): `CONTACT_IMPORT_MAX_BYTES` (2 MB), `CONTACT_IMPORT_MAX_ROWS` (2.000), `CONTACT_IMPORT_PER_HOUR_USER` (5) y `CONTACT_IMPORT_TENANT_ROWS_PER_DAY` (10.000) con el limitador Redis (sin Redis la importación se bloquea). Una importación rechazada antes de empezar devuelve la cuota.
6. **Sin archivos ni valores en reposo:** `ContactImport` guarda hashes, mapeo, procedencia, contadores y códigos de incidencia (≤ 500, fila + campo + código). La plantilla (`GET …/template.csv`) es una fila de encabezados estática; **no existe exportación** de contactos.

## 4. Evidencia (D-MKT-58)
`PRIOR_REQUEST_EVIDENCED` exige referencia estructurada (tipo + código + fecha, sin documentos ni datos personales) y nace `PENDING`. Solo un **ADMIN** la aprueba o rechaza (una vez; definitiva); cubre exactamente los contactos de esa importación. **Aprobar no es consentimiento**: no escribe el libro ni crea solicitudes (S3 las gestiona).

## 5. Permisos
| Acción | MARKETING | ADMIN |
|---|---|---|
| Alta manual, corrección, cambio de identidad | Sí | Sí |
| Validar / confirmar importaciones | Sí | No (`FORBIDDEN_ROLE`) |
| Listar importaciones y ver resúmenes | Todo el equipo | Todo |
| Ver códigos por fila de una importación | Solo las propias | Todas |
| Aprobar / rechazar evidencia | No | Sí |
| Consentimiento, supresiones, borrado físico, exportación, otro tenant | Prohibido | Sin ampliar |

## 6. Objetivo comercial (backend)
`MarketingCampaign.objective` (nullable; `NULL` = sin clasificar, sin clasificación retroactiva). Se acepta al crear y editar, se copia al duplicar, filtra el listado (`NONE` = sin clasificar) y **no** invalida la confirmación. La interfaz es de M5.3.

## 7. Pruebas
`test:external-contacts-import-file` (puras, incluye XLSX reales y ZIP hostiles), `test:external-contacts` (servicios con Prisma en memoria y limitador en memoria), `test:external-contacts-static` (guardianes de fuentes y migración), `test:external-contacts-di` (cableado sobre `dist`). **NO EJECUTADO:** PostgreSQL (CHECK/triggers de la migración), Redis, HTTP/multipart real, memoria con archivos reales, navegador.
