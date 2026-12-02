# M3 Marketing — Registro de consumidores, Completá tu perfil y captación de contactos: cierre de etapa

Fecha: 2026-12-02 · Rama `staging` (local; **sin push, sin deploy, migraciones sin aplicar**, sin `amend`/`rebase`/`reset`).
**Clasificación: CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN PENDIENTE** ([`M3_QA_STAGING_CHECKLIST.md`](./M3_QA_STAGING_CHECKLIST.md)). Pendiente de la aprobación expresa del usuario. **M4 no se ha iniciado.**
Plan: [`M3_S1_PLAN.md`](./M3_S1_PLAN.md) · decisiones `DECISIONS.md` D-MKT-25…31 · módulo [`../modules/consumer-profile.md`](../modules/consumer-profile.md) · handoff [`../context/M4_HANDOFF.md`](../context/M4_HANDOFF.md).

## 1. Resumen
El registro público de consumidores exige nombre, apellido, email, teléfono (E.164), ciudad y fecha de nacimiento (18+ validado en el backend); las cuentas Google **nuevas** completan el mismo alta antes de que exista cuenta o sesión; las cuentas existentes pueden completar su perfil sin bloqueos; los datos se reflejan en el contacto centralizado de forma perezosa tras verificar el email; y el titular confirma, reconfirma o revoca su consentimiento comercial por email con el libro de M2.1. La compatibilidad con las bajas heredadas es **solo en sentido de baja**. Worker, audiencias, `verifyEmail`, login, `refreshSession`, guards, `RolesGuard`, Scanner y Marketing **no se modificaron** (diff vacío verificado). Audiencia nueva = **0**.

## 2. Implementación por slice
| Slice | Contenido | Commit |
|---|---|---|
| S1 — Plan | Lectura de contexto, validaciones de partida, plan definitivo (`M3_S1_PLAN.md`), D-MKT-25…30 | `e5f13f5` |
| S2 — Registro y Google | Contrato compartido de datos personales (`@yo-te-invito/shared/consumer-profile`); `authRegisterRequestSchema`; `AuthService.register` (datos, 18+, tenant del servidor, limitador, intención); onboarding Google (ticket); texto público; migración `20261202160000_m3_consumer_onboarding`; formulario y `/register/google`; `test:m3-register` | `55e99a4` |
| S3 — Contactos | `ConsumerContextService`, `ConsumerContactSyncService` (vinculación perezosa), relectura tras el bloqueo en `ContactsLinkService`, validación de `PATCH /me/account`; `test:m3-contact-sync` | `f0c722c` |
| S4 — Perfil y consentimiento | `ProfileCompletionService`, `ConsumerConsentService`, `ConsentOptOutService`, hooks transaccionales en `ConsentService`, auditoría `CONSENT_*`, administración de textos (ADMIN), bajas compatibles en `MarketingPreferencesService`, tarjetas web y `PATCH` con fecha; `test:m3-consent` | `a479332` |
| S5 — Auditoría y cierre | Dos defectos corregidos (§7), smokes de registro actualizados, documentación, QA y handoff de M4 | `9dfa365` (por un error de ruta en `git add` solo contiene `docs/modules/contacts.md`) y `56e183c` (contenido real de S5); sin reescribir historia |

## 3. Arquitectura definitiva
Ver [`../modules/consumer-profile.md`](../modules/consumer-profile.md). Puntos clave: `User` como fuente de verdad y `Contact` como copia (`ACCOUNT`); sin backfill; vinculación solo con email verificado y desde una petición autenticada (nunca desde el registro ni `verifyEmail`); intención ≠ consentimiento (30 días, solo EMAIL, consumo + `GRANTED` en una transacción con actualización condicional); un `GRANTED` nunca activa `emailOptIn`; la baja siempre se cumple; tenant del servidor; sin endpoints que lean contactos o el libro; ninguna consulta de otras personas.

## 4. Migración generada
`apps/api/prisma/migrations/20261202160000_m3_consumer_onboarding/migration.sql` (157 líneas): 4 valores de `AuditAction`, enum `ConsentIntentStatus`, 2 tablas (`PendingConsentIntent`, `GoogleOnboardingTicket`), 3 índices únicos + 3 simples, 4 FK, 11 `CHECK`, 2 funciones y 2 triggers. `CREATE/ALTER` generado con `migrate diff` **sin base de datos**; `CHECK` y triggers escritos a mano (verificados estáticamente por `test:m3-register`). **Sin DML ni cambios de tablas existentes**; no se tocó ninguna migración histórica. Reversión: ver cabecera del SQL. **No aplicada a ninguna base.**

## 5. Cambios de autenticación (todos dentro de lo autorizado)
`authRegisterRequestSchema` (rama USER); `AuthService.register` (datos obligatorios, 18+, intención en la misma transacción, `tenantId` ≠ servidor rechazado, limitador 30/h por IP y 5/h por email); `AuthService.findOrCreateFromGoogle` (la rama de cuenta nueva emite un ticket en lugar de crear la cuenta; la rama de cuenta existente no cambió); `AuthController` + `AuthModule` (`POST /auth/google/onboarding/complete`, que **no emite sesión**); web `lib/auth/config.ts` (el callback `signIn` redirige a `/register/google#t=…` **antes** de asignar datos de sesión). **Sin cambios** en `verifyEmail`, `login`, `refreshSession`, `AuthSessionService`, guards, `RolesGuard`, Scanner ni Marketing.

## 6. Dependencias
Ninguna nueva (`libphonenumber-js` ya estaba en `shared`; se añadió la subruta `@yo-te-invito/shared/consumer-profile` en `exports` de `packages/shared/package.json`).

## 7. Pruebas y validaciones (todas locales)
| Validación | Resultado |
|---|---|
| `test:m3-register` (contrato, esquemas, `register`, intenciones, abuso, tickets Google, concurrencia, reglas SQL reimplementadas, estáticas API/web/migración) | PASS 124 |
| `test:m3-contact-sync` (contexto confiable, vinculación perezosa, identidad, A → B → A, datos viejos, concurrencia, validación de `PATCH`, estáticas) | PASS 56 |
| `test:m3-consent` (textos ADMIN, auditoría, intenciones, bajas compatibles, atomicidad, concurrencia confirmar/revocar ×8 semillas, reconfirmación, supresión, «Completá tu perfil», estáticas) | PASS 132 |
| Mutaciones de control (edad mínima, `consumedAt` del ticket, invalidación de intenciones, actualización condicional, baja posterior, auditoría ADMIN, relectura tras el bloqueo, clave sin versión) | las 8 **detectadas**; código restaurado |
| Regresión: `consent-schema` 72 · `consent-service` 142 · `consent-eligibility` 66 · `contact-schema` 59 · `contact-normalization` 76 · `contacts-capture` 758 · `contacts-link` 876 · `marketing-access` 73 · `staff-admin` 159 · `consumer-separation` 126 · `auth-defense` 121 · `marketing-preferences` 32 · `campaign-domain` 29 · `campaign-delivery` 29 · `v34-e32-auth-unit` 92 · `web-e32-auth-refresh` 43 · `web-public-freshness` 66 | PASS (mismos conteos que en M2.1; +1 aserción en `consent-eligibility` y `web-public-freshness`) |
| Builds `shared`, `api` (incluye `prisma generate`), `web`, `scanner` · `lint` (`tsc --noEmit`) de `shared`/`api`/`scanner` · `prisma validate` | PASS |
| `web:lint` (`tsc`) | **FAIL preexistente** (`vitest` no encontrado), sin cambios, no corregido |
| Tamaño de las rutas web (First Load JS, `next build`) | `/register` 365 kB · `/register/google` 341 kB · `/me` 294 kB · `/me/account` 291 kB. **No se midió una línea base previa**: el efecto de `libphonenumber-js` no está cuantificado (NV) |
| **Pruebas de integración con PostgreSQL / HTTP / navegador / Google real** | **NO EJECUTADAS** (checklist QA) |

Ajustes deliberados a pruebas existentes (aprobados por el plan): las aserciones estáticas «ningún flujo usa los servicios» de `contacts-link`, `contacts-capture`, `consent-service` y `consent-eligibility` pasaron a «solo los consumidores aprobados de M3» y se añadió que campañas/worker/audiencias **no** usan el libro.
**Límite del doble de Prisma:** reimplementa CHECK, triggers, FK compuestas, unicidades y bloqueos de fila de las migraciones, pero **no es PostgreSQL**.

## 8. Hallazgos e incidencias
| # | Hallazgo | Resolución |
|---|---|---|
| H-1 | **Defecto (auditoría S5):** los errores de campo del registro (`PROFILE_INVALID`) iban en `details` como objeto y el filtro global de excepciones **descarta** todo `details` que no sea un arreglo: el cliente no habría visto qué campo falló. Las pruebas unitarias no lo detectaban porque leían la excepción, no la respuesta. | Corregido: `details` es un arreglo de `{field, path, code, message}`; el cliente y el formulario Google lo leen así; prueba con el filtro **real**. |
| H-2 | **Defecto (auditoría S5):** una baja (token o preferencias) podía **fallar** si el libro no podía registrar el evento (contacto eliminado, identidad ausente, reintentos agotados), dejando al usuario sin poder darse de baja. | Corregido (D-MKT-31): el intento del libro se revierte entero y la baja heredada y la invalidación de intenciones se cumplen igual; prueba de regresión. |
| H-3 | Preexistente, **no corregido**: `applyRole` toma `tenantId` del body; `EMAIL_ALREADY_EXISTS` en `register` es un oráculo de enumeración (se mantuvo por UX). `register` sí recibió tenant del servidor y limitador. | Documentado (BACKLOG P-5). |
| H-4 | Limitadores en memoria por instancia y sin captcha; el límite por email podría usarse para impedir el registro de un email durante una hora. | Documentado (BACKLOG P-5). |
| H-5 | La redirección de NextAuth a `/register/google#t=…` (fragmento) y el segundo `signIn('google')` **no se probaron en navegador ni con Google real**. | NV; checklist QA C1–C5. |
| H-6 | Los smokes `smoke-auth.ts` y `test-legal-documents.ts` registraban consumidores sin los datos nuevos. | Actualizados; **no ejecutados** (exigen DB/HTTP). El tenant de los smokes debe ser `tenant-demo`. |
| H-7 | La sección heredada «Comunicaciones» de `/me/account` convive con la tarjeta nueva (dos controles para conceptos distintos) hasta M5. | Documentado (BACKLOG P-4). |
| H-8 | El contacto conserva teléfonos anteriores como identidades históricas (máx. 5); lectura-modificación-escritura de `preferences` sin bloqueo entre `patchAccount` y otros escritores (el «Ahora no» sí bloquea la fila). | Documentado (BACKLOG P-7). |
| H-9 | NV de M3-S1 verificados: la baja por token funciona sin sesión como titular (prueba); `PATCH /me/account` rechaza a MARKETING (`NotStaffAccountGuard` a nivel de clase; además `ConsumerContextService`). | Cerrados. |
| H-10 | Diagnósticos del editor sobre tipos Prisma obsoletos: caché del servidor de lenguaje; `tsc --noEmit`, `nx lint` y los builds pasan. | Sin acción. |
| H-11 | Incidencias de herramienta: scripts por línea de comandos con barras invertidas o apóstrofes fallaron al escribirse con `heredoc`; se usaron las herramientas de escritura de ficheros. Sin impacto. | — |

Sin hallazgos críticos de seguridad abiertos. No se modificaron el worker de campañas, `admin-campaigns`, las audiencias, `verifyEmail`, `login`, `refreshSession`, los guards, Scanner, Marketing ni migraciones históricas (diff contra `eb7dbee` vacío verificado).

## 9. Cobertura de las condiciones de la aprobación
Datos obligatorios y 18+ en backend ✔ · teléfono con `libphonenumber-js` ✔ · edad calculada, no persistida ✔ · términos aparte del consentimiento ✔ · casillas opcionales, independientes y sin premarcar ✔ · WhatsApp deshabilitado ✔ · sin IP/UA/hash como evidencia comercial ✔ · sin `GRANTED` en el registro ✔ · confirmación explícita autenticada y verificada ✔ · intención vencida/texto nuevo/baja posterior no se confirman ✔ · Google: sin `User` ni sesión antes del alta, identidad solo del `id_token`, 18+, ticket de un solo uso con hash, 15 min, concurrencia/replay ✔ · cuenta existente no se sobrescribe ✔ · segundo `signIn` (único camino de sesión) ✔ · tenant del servidor ✔ · vinculación solo con email verificado, sin backfill, sin teléfono como prueba ✔ · A → B → A y datos viejos ✔ · bajas en un solo sentido, token sin sesión, sin contacto, `emailOptIn` ya false, atomicidad y concurrencia ✔ · textos solo ADMIN, inmutables, auditados ✔ · auditoría `CONSENT_*` en la misma transacción ✔ · «Completá tu perfil» sin bloqueos, snooze de 7 días, consentimiento fuera del porcentaje ✔ · worker/audiencias intactos ✔ · pruebas de integración registradas como NO EJECUTADAS ✔.

## 10. Pendientes
- **QA de integración de M3:** [`M3_QA_STAGING_CHECKLIST.md`](./M3_QA_STAGING_CHECKLIST.md) (A1 bloqueante) más los de M1/M1.1/M2/M2.1.
- **Producto/legal antes de datos reales:** revisión jurídica del texto de consentimiento (D-MKT-29) y de D-MKT-19.
- **Futuro:** M4 (CRM y segmentación, formularios de Actividades/Rentals, panel de consentimientos), M5 (campañas sobre el libro, retiro de la sección heredada), doble opt-in operativo.
- Independientes (sin cambios): `RolesGuard` fail-open · migración histórica ausente · `vitest` · auditoría de reclamos públicos para SCANNER · tema claro · VPS staging.

## 11. Estado final de Git
Rama `staging`, 6 commits locales de M3 sobre `eb7dbee` (`e5f13f5`, `55e99a4`, `f0c722c`, `a479332`, `9dfa365` y `56e183c`; el mensaje de `9dfa365` describe el contenido de `56e183c`: no se reescribió la historia). **Sin push.** Working tree: solo los 3 cambios preexistentes (`packages/shared/src/benefit-settlement-operations.assert.ts` modificado; `.claude/settings.json.20261130_180329.bak` y `.cursorignore` sin seguimiento); los 2 stashes (`crlf-email-queue-local`, `admin-gastro-locations-wip`) intactos.
