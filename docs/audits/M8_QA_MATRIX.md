# M8 — Matriz consolidada de QA (M1…M5.3 + M7, deduplicada)

Construida en M8‑S1 leyendo completos los 10 checklists (`M1`, `M2`, `M2_1`, `M3`, `M4`, `M5`, `M5_1`, `M5_2`, `M5_3`, `M7`). Un caso con una prueba unitaria previa **no** figura como aprobado: toda prueba anterior usó Prisma/limitador en memoria. Estado inicial de **todas** las filas: **NO EJECUTADO**; se actualiza por slice con PASS / FAIL / NV y evidencia (informes de S2–S5). `Origen` indica los checklists que piden el caso (duplicados fusionados).

Entorno: Docker local aislado `docker/m8/` (PostgreSQL 16.13, Redis 7.4.12, Mailpit 1.27.0). Ejecuta el agente salvo «Operador» (producción).

## Convención de IDs
`M8-<área>-<n>`. Áreas: **MIG** migraciones e integridad · **DB** restricciones/triggers SQL · **BKP** respaldo · **BOOT** arranque · **AUTH** autenticación y roles · **TEN** tenants · **REG** regresión funcional · **CRM** contactos/importaciones · **CON** consentimiento/doble opt‑in/H‑12 · **RED** Redis/BullMQ · **SMTP** correo · **CAM** campañas · **MET** métricas M7 · **PERF** rendimiento · **UI** navegador · **OPE** operador/producción.

## A. Migraciones, estructura e integridad (S2)
| ID | Caso | Origen | Slice | Estado |
|---|---|---|---|---|
| M8-MIG-1 | Base nueva: `migrate deploy` de las 124 migraciones sin error; `migrate status` al día; segunda ejecución sin reaplicar | M1‑A, M2‑A1, M2.1‑A1, M3‑A1, M4‑A1, M5‑A1, M5.2‑A | S2 | PASS |
| M8-MIG-2 | Diff schema esperado vs resultante (sin deriva) | M1‑1, M5.2‑A | S2 | PASS (deriva preexistente H-25) |
| M8-MIG-3 | Base de referencia (116 migraciones, `5c854f9`) con datos ficticios sembrados con el schema anterior; inventario, huellas y backup previos | prompt §8–9 | S2 | PASS |
| M8-MIG-4 | Aplicar las 8 migraciones en orden: tiempos, bloqueos, advertencias; `ALTER TYPE ADD VALUE` sin uso en la misma transacción | M1‑2, M5.2‑A | S2 | PASS |
| M8-MIG-5 | Comparación posterior: conteos, ids, importes, pagos, liquidaciones, auditorías, sesiones, preferencias heredadas y huellas sin alteración no prevista (aditiva: M2‑A6, M2.1‑A8, M3‑A6, M4‑A6, M5‑A5) | M2…M5.2 | S2 | PASS |
| M8-MIG-6 | Enums `Role=MARKETING`, `AuditAction` (M1/M3/M4/M5/M5.2), tablas e índices únicos esperados; sin único `(tenantId,type,valueNormalized)` en identidades | M1‑2, M2‑A2 | S2 | PASS |
| M8-MIG-7 | Código anterior (`5c854f9`) sobre el schema nuevo: compatibilidad (no asumir que revertir código revierte la migración) | prompt §11 | S2 | PARCIAL (cliente anterior 86/86; arranque de la app anterior NO EJECUTADO) |
| M8-MIG-8 | Usuarios anteriores al onboarding y contactos sin registro centralizado funcionan sin backfill | M3‑D1, prompt §11 | S2/S3 | NO EJECUTADO |

## B. CHECK, triggers y FK por SQL directo (S2)
| ID | Caso | Origen | Slice | Estado |
|---|---|---|---|---|
| M8-DB-1 | `Contact`/`ContactIdentity`/`ContactInteraction`: CHECK inválidos fallan y válidos pasan (teléfono compartido, mismo email en dos tenants) | M2‑A3 | S2 | PASS |
| M8-DB-2 | FK compuestas por tenant/contacto/identidad y `Restrict`; `MATCH SIMPLE` con `textVersionId` nulo | M2‑A4, M2.1‑A4 | S2 | PASS |
| M8-DB-3 | Borrado de `User` con vínculos (`admin-deep-delete`): referencias a NULL sin violar CHECK; eventos del libro intactos | M2‑A5, M2.1‑A7, M3‑A4 | S2 | PASS tras corrección H-24 (HTTP en S3) |
| M8-DB-4 | Libro: CHECK (`actor_rules`, GRANTED/prueba/actor, canal/identidad, hash, `streamSeq`), triggers de inserción y append‑only (única excepción `anonymizedAt`/`userId`/`actorUserId`) | M2.1‑A3,A5,A6 | S2 | PASS |
| M8-DB-5 | `ConsentTextVersion` inmutable (UPDATE/DELETE fallan); hash = `sha256(texto)` | M2.1‑A6, C6 | S2 | PASS |
| M8-DB-6 | `PendingConsentIntent` y `GoogleOnboardingTicket`: CHECK, triggers, unicidad y CASCADE | M3‑A2…A5 | S2 | NO EJECUTADO |
| M8-DB-7 | `MarketingSegment`: CHECK, unicidad del nombre activo, trigger de tenant, `SET NULL` al borrar creador | M4‑A2…A5 | S2 | PASS |
| M8-DB-8 | Campañas: CHECK, triggers de inmutabilidad (versiones, congelado, destinatarios), unicidades | M5‑A2…A4 | S2 | NO EJECUTADO |
| M8-DB-9 | `ContactImport` y `ContactConfirmationRequest`: CHECK (`activeKey`, vigencia ≤ 48 h) y triggers (evidencia APPROVED, terminales, sin DELETE) | M5.2‑A | S2 | NO EJECUTADO |
| M8-DB-10 | Evento `REVOKED` con `actorType=SUBJECT` sin usuario aceptado por CHECK y trigger (H‑12) | M5.3‑G | S2/S3 | PASS (SQL; HTTP en S3) |
| M8-DB-11 | Consultas de integridad C1–C7 (M2/M2.1/M3‑G/M5.2‑H) devuelven 0 filas tras toda la batería | M2‑C, M2.1‑C, M3‑G, M5.2‑H | S2→S5 | NO EJECUTADO |

## C. Respaldo y restauración (S2)
| ID | Caso | Slice | Estado |
|---|---|---|---|
| M8-BKP-1 | `pg_dump` previo a las migraciones | S2 | PASS |
| M8-BKP-2 | Restauración en base independiente; conteos, huellas, relaciones y arranque del código compatible | S2 | PASS |
| M8-BKP-3 | Distinción rollback de código / restauración / corrección hacia adelante; riesgo de pérdida de escrituras posteriores y ventana de mantenimiento | S2/S5 | PASS |

## D. Arranque, autenticación, tenants y regresiones (S3)
| ID | Caso | Origen | Slice | Estado |
|---|---|---|---|---|
| M8-BOOT-1 | NestJS arranca con DI, Prisma, Redis, BullMQ, colas y procesos programados; health 200; sin Redis el motor de campañas no arranca y avisa | M1‑2, M5‑C3, M5.1‑A | S3 | PASS |
| M8-BOOT-2 | Next.js (web) y scanner arrancan contra la API local | prompt §13 | S3 | PASS (web y scanner sirven 200 con el entorno M8) |
| M8-AUTH-1 | Matriz HTTP por rol (sin sesión, USER, SCANNER, PRODUCER, GASTRO, MARKETING, ADMIN, ADMIN de otro tenant) sobre `/marketing/*`, `/admin/*`, `/me/*`, `/public/*` | M1‑3, M4‑B1, M5‑B1, M7‑C | S3 | PASS (12 rutas × 10 perfiles) |
| M8-AUTH-2 | Cuentas MARKETING: alta, edición, suspender/reactivar, contraseña, revocar (permanente), eliminar (reutilizar username), 404 entre tenants | M1‑4 | S3 | PASS |
| M8-AUTH-3 | Login por username, sesiones, refresh con staff suspendido/revocado/eliminado, `change-password` 403, Google no afecta staff | M1‑B2,B8, M1‑5 | S3 | PASS |
| M8-AUTH-4 | MARKETING sin capacidades de consumidor (todas las rutas `/me/*`, reclamos, perfiles) = 403; sin preferencia ni contacto | M1‑6 | S3 | PASS |
| M8-AUTH-5 | ADMIN sin capacidad de envío comercial; MARKETING no otorga consentimiento ni levanta supresiones; motor heredado 410 siempre | M5‑B2, M5.1‑G, M5.3‑F | S3 | PASS |
| M8-AUTH-6 | Atomicidad operación + auditoría (trigger de fallo temporal en `AuditLog`) y concurrencia reactivate/revoke/delete (20 iteraciones) | M1‑B3,B5, M3‑F2, M4‑C3,C4 | S3 | PARCIAL (concurrencia reactivate/revoke y atomicidad con trigger NO EJECUTADAS) |
| M8-TEN-1 | Con dos tenants: ids ajenos = 404 idéntico a inexistente; listados, conteos, métricas y campañas sin datos del otro | M4‑B3, M5‑B3, M5.1‑A, M5.3‑E, M7‑A | S3 | PASS |
| M8-TEN-2 | Claves desconocidas (`tenantId`, `status`, `createdBy*`) = 400; categoría/rango inválidos = 400 | M4‑B4, M5‑B3, M7‑C | S3 | PASS |
| M8-REG-1 | Registro de consumidor (teléfono E.164, fecha, ciudad, menor de 18, `tenantId`≠demo, límites), otros perfiles sin cambio, verificación de email | M3‑B | S3 | PASS |
| M8-REG-2 | Compras `POST /public/orders` (invitado, USER, vinculación por email, 403 a SCANNER/MARKETING) y pago `DEMO` con emisión de tickets | M1‑7 | S3 | NO EJECUTADO |
| M8-REG-3 | Onboarding Google (simulado localmente, sin red): cuenta nueva sin sesión hasta completar, ticket único/vencido/ajeno, 8 `complete` simultáneos | M3‑C | S3 | NO EJECUTADO |
| M8-REG-4 | Vinculación y sincronización perezosa de contacto (`/me`), conflictos, teléfonos compartidos, staff 403 | M3‑D, M2‑B5 | S3 | PARCIAL (vínculo perezoso en /me/profile-completion PASS; conflictos y teléfonos NO EJECUTADOS) |
| M8-REG-5 | Portales públicos, consumidor, ADMIN, productores, gastronómicos multi‑local, excursiones, eventos, descuentos, actividades, scanner, referidos, liquidaciones: humo y regresión (smokes existentes con credenciales ficticias) | prompt §14 | S3 | PARCIAL (barrido de 1.650 GET sin 5xx; smokes obsoletos H-30; flujos de compra NO EJECUTADOS) |
| M8-REG-6 | Reglas de edad/consentimiento/perfil no bloquean a usuarios existentes (incompletos o menores) | M3‑E1 | S3 | NO EJECUTADO |

## E. CRM, consentimientos y H‑12 (S3)
| ID | Caso | Origen | Slice | Estado |
|---|---|---|---|---|
| M8-CRM-1 | Captura: dedupe por email, teléfonos compartidos, 20 capturas paralelas, `requestKey`, atomicidad, protección de datos verificados, cambio de email verificado, `@db.Date` en otra zona horaria | M2‑B | S3 | PASS (20 capturas paralelas = 1 contacto; claves idempotentes) |
| M8-CRM-2 | Listados/filtros con SQL real (`population`, `confirmation`, `declaredSource`, `consentStatus`, `eligibleEmail`) contra consulta independiente; tope 5.000 = «no calculable»; combinaciones contradictorias 400; segmentos antiguos | M4‑E, M5.3‑A | S3 | PARCIAL (population=EXTERNAL = SQL) |
| M8-CRM-3 | Privacidad: enmascarado, auditoría de ficha/historial/recipients, fallo de auditoría ⇒ sin datos ni cuota, segmento sin email/teléfono | M4‑C | S3 | PASS |
| M8-CRM-4 | Importación CSV/XLSX (codificaciones, separadores), 2 MB / 2.000 filas, rechazos (`.xls`, macros, cifrado, ZIP bomb con memoria medida), fórmulas, `validate` sin escritura, idempotencia, reanudación tras kill, concurrencia | M5.2‑B | S3 | PARCIAL (CSV, límites e idempotencia PASS; XLSX, kill y ZIP bomb NO EJECUTADOS) |
| M8-CRM-5 | Alta manual y corrección (solo nombre/ciudad), cambio de identidad (retiro, conflicto 409, invalidación de solicitud), revisión de evidencia solo ADMIN | M5.2‑C,D | S3 | PASS (corrección, cambio de identidad, revisión de evidencia solo ADMIN) |
| M8-CON-1 | Texto versionado, solicitud/otorgamiento/revocación/supresión/levantamiento, concurrencia de `grantConsent` y `suppress`, atomicidad | M2.1‑B | S3 | PARCIAL |
| M8-CON-2 | Elegibilidad: casos de `test:consent-eligibility` (edad exacta 18, 29‑feb, suspendidos, staff, otro tenant, baja heredada posterior) **individual = por lotes** | M2.1‑B5, prompt §17 | S3 | PARCIAL (individual = lotes en el CRM y la estimación; casos de borde de edad NO EJECUTADOS por SQL) |
| M8-CON-3 | Consentimiento en registro (casilla sin premarcar, intención, ningún evento), confirmación/revocación/paralelismo (20 pares), `emailOptIn` heredado, baja por token sin sesión | M3‑B6, E | S3 | NO EJECUTADO |
| M8-CON-4 | Doble opt‑in: `/suscribirme` uniforme (cuerpo, código y tiempos), enlace con fragmento que no confirma al abrir, menor/vencido/usado/suprimido/revocado/vinculado ⇒ genérico, token ausente de logs y `AuditLog`, dos pestañas ⇒ un `GRANTED` | M5.2‑E | S3 | PARCIAL (PASS; medición de tiempos con dispersión) |
| M8-CON-5 | Vinculación posterior de contacto confirmado: conserva historial y `GRANTED`, no crea evento, supresión previa vigente | M5.2‑F | S3 | NO EJECUTADO |
| M8-CON-6 | **H‑12:** baja de externo sin `userId` registrada (CHECK+trigger), idempotente, excluye CRM/estimaciones/campañas/reintentos/reenvío, invalida solicitudes, carrera baja↔confirmación↔envío, otro tenant intacto, Redis caído, fallo del libro + `reconcile` | M5.3‑G | S3 | PARCIAL (núcleo, idempotencia, Redis caído PASS; carrera baja↔confirmación↔envío y fallo del libro NO EJECUTADOS) |
| M8-CON-7 | **Nueva baja tras un consentimiento posterior** sin depender de otra campaña: verificar la brecha; si existe ⇒ hallazgo **bloqueante para el Dictamen B** y propuesta de corrección | M5.3‑G, prompt §17 | S3 | FAIL — brecha confirmada (H-34, BLOQUEANTE-B) |

## F. Redis, BullMQ, SMTP y campañas (S4)
| ID | Caso | Origen | Slice | Estado |
|---|---|---|---|---|
| M8-RED-1 | Script Lua del limitador: límite, ventana, costo, reloj de Redis, `settle`; compartido entre 2 instancias; sobrevive al reinicio de la API | M5‑C1,C2 | S4 | PASS (límite compartido exacto entre 2 instancias) |
| M8-RED-2 | Redis caído ⇒ 503 en lecturas/escrituras sensibles; **baja válida se registra igual**; token inválido sigue rechazado; sin `REDIS_URL` el motor no arranca; recuperación de Redis | M5‑C3,C4, M5.2‑B | S4 | PASS (503 en 8 rutas y baja válida registrada con Redis caído, 6/6) |
| M8-RED-3 | Cuotas: importación 5/h/usuario y tope diario (con devolución), doble opt‑in 3/dirección/día y 10/h por IP, 5 intentos por token, presupuestos diarios (con 0 no se envía) | M5‑C5, M5.2‑B,D | S4 | PARCIAL (429 observados en importación y suscripción) |
| M8-RED-4 | BullMQ: `jobId` determinista, tick único con varias instancias, sin reintentos automáticos, `FLUSHALL` reencola sin reenviar, kill del worker ⇒ `UNCERTAIN` → reintento, programación y `SCHEDULE_MISSED`, cancelación | M5‑F | S4 | PASS tras H-32 y H-35 (reinicio de API y de Redis, cancelación, reenvío) |
| M8-RED-5 | Jobs heredados `campaign-emails` ⇒ `SKIPPED` y buzón vacío | M5‑G2, M5.1‑G | S4 | PASS (job heredado SKIPPED, sin correo) |
| M8-SMTP-1 | Mensaje: `From`/`Reply-To`/`Message-ID`/`List-Unsubscribe`/`List-Unsubscribe-Post`, enlaces públicos, `{{firstName}}`, bloques `PUBLICATION`, encabezado y pie, sin seguimiento | M5‑E1, M5.3‑D | S4 | PASS |
| M8-SMTP-2 | Baja por enlace y por cabecera sin sesión, idempotente (POST de un clic) | M5‑E2 | S4 | PARCIAL (POST de un clic PASS; clientes reales NO EJECUTADO) |
| M8-SMTP-3 | Errores simulados (550 5.1.1, autenticación, conexión, timeout, respuesta incierta): `failureKind`, `HARD_BOUNCE` solo por rechazo del destinatario | M5‑D6, E5 | S4 | PARCIAL (550, 451 e incierto PASS; auth/timeout NO EJECUTADOS) |
| M8-SMTP-4 | Transaccionales (verificación, recuperación, doble opt‑in) y baja comercial sin afectar a los transaccionales | M5‑G4 | S4 | PARCIAL (correo de doble opt-in PASS; verificación de email y recuperación NO EJECUTADOS) |
| M8-CAM-1 | Audiencia: solo `GRANTED` + identidad verificada + 18+ + cuenta activa (o externo confirmado); sin heredados, pendientes, staff, otro tenant; mixta; externos por `contactId`/`identityId` sin crear cuentas; máximo 5.000 | M5‑D1, M5.3‑D | S4 | PARCIAL (audiencia de externos; audiencia mixta con usuarios NO EJECUTADA) |
| M8-CAM-2 | Carreras: baja/supresión entre programar y enviar ⇒ `SKIPPED`; baja vs reclamo (ventana medida; sin bloqueos PG durante SMTP); cambio de dirección ⇒ `IDENTITY_CHANGED`; dos reconciliadores ⇒ un inicio | M5‑D2…D5 | S4 | PARCIAL (dos reconciliadores PASS; carrera baja↔envío y cambio de dirección NO EJECUTADOS) |
| M8-CAM-3 | Confirmación (resumen = estimación; `STALE_CONFIRMATION`; objetivo no invalida), calendario (zona Buenos Aires), cancelar/detener, publicación no disponible ⇒ `SCHEDULE_MISSED`, resultados («aceptado por SMTP» ≠ entregado) | M5.1‑E,F, M5.3‑B, M5‑F5 | S4 | PARCIAL |
| M8-CAM-4 | Reenvío manual: solo fallidos/inciertos, máximo 50, idempotente, respeta bajas y límites | M5.1‑F | S4 | PASS (tras H-35) |

## G. Métricas M7 y rendimiento (S4)
| ID | Caso | Origen | Slice | Estado |
|---|---|---|---|---|
| M8-MET-1 | Las 6 categorías responden 200 y cada cifra coincide con la lista del CRM/consulta SQL manual (contactos, demografía, captación, consentimientos, campañas, actividad) | M7‑A, M5.3‑E | S4 | PASS (28/28 contra SQL) |
| M8-MET-2 | Demografía: rangos suman el total, cambio de rango el día exacto, ciudades normalizadas, grupos < 5 ocultos | M7‑A | S4 | PASS |
| M8-MET-3 | Zona horaria (23:30 BA), límites inclusivos, comparación con/sin historia, «no calculable» ≠ cero, > 5.000 contactos y > 50.000 eventos | M7‑A,B | S4 | PASS (zona horaria y límites; >50.000 eventos NO EJECUTADO) |
| M8-MET-4 | Sin PII ni importes en respuestas; `private, no-store`; sin rutas de escritura; Redis caído 503; `ANALYTICS_READ` 429 | M7‑B,C | S4 | PASS |
| M8-PERF-1 | `EXPLAIN (ANALYZE, BUFFERS)` de conteos por fecha (libro, favoritos, reclamos, eventos esperados, valoraciones): **H‑17/H‑18** | M7‑B | S4 | PASS (todas < 25 ms; índice del libro propuesto, no aplicado) |
| M8-PERF-2 | Listados con 1.000/5.000/20.000 contactos; `startsWith` vs índice; `ILIKE`; elegibilidad por lotes; N+1; `stats` | M4‑E, M5.3‑A | S4 | PARCIAL (consultas SQL equivalentes medidas; no por la API) |
| M8-PERF-3 | Importación de 2.000 filas (tiempo y memoria); materialización de 1.000/5.000 destinatarios; reconciliador con miles pendientes | M5‑I, M5.2‑B | S4 | PARCIAL (importación de 2.000 filas PASS; campaña de 5.000 NO EJECUTADA) |

## H. Navegador (S4, solo si hay herramienta; si no ⇒ NO EJECUTADO para QA manual)
| ID | Caso | Origen | Estado |
|---|---|---|---|
| M8-UI-1 | Login MARKETING, navegación, estado de sesión revocada, cierre de sesión sin residuos | M1‑8, M4‑F6 | PASS (login corregido H-31; sesión revocada y residuos NO EJECUTADOS) |
| M8-UI-2 | Contactos, segmentos, captación, importaciones (asistente), nuevo contacto, corrección y solicitudes | M4‑F, M5.2‑G, M5.3‑C | PARCIAL (carga PASS) |
| M8-UI-3 | Editor de campañas (teclado), selector `PUBLICATION`, vista previa en iframe con `sandbox`/CSP, calendario, resultados | M5.1‑B…F | PARCIAL (vista previa sandbox/CSP PASS) |
| M8-UI-4 | `/marketing/metricas` (período en URL, estados, gráficos, enlaces, 360 px), resumen del Dashboard | M7‑D | PARCIAL (6 pestañas PASS) |
| M8-UI-5 | `/suscribirme`, `/confirmar-suscripcion`, `/register`, `/register/google`, tarjeta de perfil/consentimiento en `/me` | M3‑B5,C,E, M5.2‑E,G | PARCIAL (doble opt-in por UI PASS) |
| M8-UI-6 | 360 px, tema, teclado, lector de pantalla | M1‑8, M5.1‑H | PARCIAL (360 px PASS; teclado y lector NO EJECUTADOS) |

## I. Solo operador / producción (fuera del alcance del agente; pasan al checklist de S5)
| ID | Caso | Origen |
|---|---|---|
| M8-OPE-1 | Confirmar commit, migraciones, PostgreSQL/Redis/Node reales del VPS; `migrate status`; backup verificable previo | M1‑0,1,2, prompt §6 |
| M8-OPE-2 | SPF/DKIM/DMARC y límites reales del proveedor SMTP; revisión jurídica R‑17; texto de consentimiento y retención | M5‑E3,E4, M5.2‑I |
| M8-OPE-3 | QA manual y de navegador sobre staging/producción del operador (M9.1) | M9.1 |

## Resumen de estado (cierre de M8)
Casos de agente: **PASS 41** · **PARCIAL 24** · **NO EJECUTADO 10** · **FAIL 1** (de 76). «PARCIAL» = parte ejecutada con PASS y el resto NO EJECUTADO según el detalle de la fila. Casos del operador (M8-OPE): 3, NO EJECUTADOS (checklist de producción).
