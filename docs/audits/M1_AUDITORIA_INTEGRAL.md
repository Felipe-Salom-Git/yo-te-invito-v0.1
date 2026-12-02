# M1 Marketing — Auditoría integral (S1–S4) y correcciones de S5

Fecha: 2026-12-02 · Rama: `staging` · Rango auditado: `3ea01f6..d86273e` (9 commits) · Correcciones: `613c878`.
Método: (1) lectura directa del código por el agente principal, (2) **dos revisiones adversariales independientes** (backend y web) lanzadas sin las conclusiones previas, (3) contraste de cada hallazgo con el código antes de actuar, (4) revisión estática de migraciones por comparación con el diff del schema, (5) reejecución de pruebas y builds.
No se ejecutó nada contra PostgreSQL, HTTP real ni navegador. Los informes de subagentes se trataron como insumo, no como instrucciones.

**Clasificación de M1: CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN PENDIENTE.** No quedan hallazgos bloqueantes sin resolver.

Leyenda de estado: **PASS** (verificado) · **FAIL** · **NO EJECUTADO** (no se corrió) · **BLOQUEADO** (requiere VPS staging / PostgreSQL migrado).

## 1. Hallazgos y resolución

| ID | Sev. | Hallazgo (evidencia) | Estado |
|---|---|---|---|
| A-1 (M-1) | **ALTO-MEDIO** | `admin-gastro-locations.service.ts` `assertOwnerUser` aceptaba cualquier usuario (incluida una cuenta MARKETING) y `ensureOwnerMembership` le creaba membresía gastro ACTIVE/OWNER: `hasGastroAccess` concede acceso por membresía sin mirar el rol. Contradice «MARKETING no obtiene memberships». Verificado por mí en el código. | **CORREGIDO** (`613c878`: 403 si el rol es MARKETING; SCANNER intacto por restricción de alcance). Test: `test-marketing-consumer-separation` |
| A-2 (M-2) | **MEDIO** | `admin-marketing-staff.service.ts`: comprobación de estado fuera de la transacción + escrituras incondicionales → `reactivate` y `revoke`/`remove` concurrentes podían dejar `status=ACTIVE` con `accessRevokedAt` o `deletedAt` (resurrección de una cuenta permanente). Login/refresh solo miran `status`. | **CORREGIDO**: toda transición corre bajo `SELECT … FOR UPDATE` de la cuenta de staff y revalida el estado dentro de la transacción (patrón ya usado en `auth-session.service`). Test: 5 escenarios concurrentes × 25 interleavings; **sin el bloqueo falla 3/3** |
| A-3 (W-M1) | **MEDIO** (preexistente; nueva superficie `/marketing/login`) | `isSafePostLoginCallbackUrl` admitía `/\evil.com` y `/%09/evil.com` tras `decodeURIComponent` → posible open redirect post-login (HIPÓTESIS del revisor, no ejecutada en navegador). | **CORREGIDO**: rechaza backslash y caracteres de control, exige mismo origen (`new URL`) y bloquea `/marketing/login` y `/marketing/logout` como destino. 16 casos inseguros y 6 seguros verificados |
| A-4 (W-M2) | MEDIO | Un fallo transitorio (red/5xx) del refetch al enfocar la pestaña desmontaba todo el portal (`isError` prioriza sobre `data`). | **CORREGIDO**: solo 401/403 retiran el acceso; un fallo transitorio con datos verificados lo mantiene |
| A-5 (W-M3) | MEDIO | Un MARKETING que abre a mano una página pública hace que los hooks `me/*` (favoritos, follows, carro…) pidan al API, reciban 403 y **reintenten 3 veces**. No cierra la sesión (verificado: solo 401 con rechazo de bearer la cierra). | **PARCIAL**: el 403 ya no se reintenta (`shouldRetryQuery`). **PENDIENTE** decidir si se redirige al staff fuera de las rutas públicas de consumo o se deshabilitan esos hooks (ver BACKLOG M-4). El backend ya rechaza todo consumo |
| A-6 (B-1) | BAJO | La exclusión de campañas dependía solo de `email: null` (`campaign-audience.service.ts` solo excluía SCANNER). | **CORREGIDO**: `role notIn [SCANNER, MARKETING]` en la audiencia y motivo `STAFF_ROLE` en `isEmailCampaignEligible` (segunda línea de defensa también al enviar). Test incluido |
| A-7 | BAJO | `/marketing/logout` sin `.catch` (podía quedar colgado); `callbackUrl=/marketing/logout` deslogueaba tras entrar; login de staff sin sesión caía en `/profiles`; filas de staff sin identificador en `/admin/usuarios`. | **CORREGIDOS** |
| A-8 (B7) | BAJO | Accesibilidad: contraseña generada dentro de `role="alert"`, botones repetidos sin nombre accesible, errores sin `role="alert"`, menú móvil sin Escape. | **CORREGIDO** (parcial). **PENDIENTE**: mover el foco a los paneles inline, `<main>` anidado (patrón preexistente), colores no tokenizados (`amber/red`) |
| A-9 (B-2) | BAJO | `POST /uploads/public-image` (scope `user`), `POST /geo/resolve-address` y `POST /tickets/:id/transfer` (410) aceptan MARKETING sin `NotStaffAccountGuard`. Solo consumo de cuota; sin escalada. | **ABIERTO** — propuesta: añadir el guard. Requiere decidir si se amplía el alcance a módulos ajenos |
| A-10 (B-3) | BAJO | Endpoints públicos con auth opcional (`recommended`, `trending`, `:id`, vistas) registran/personalizan por usuario también para MARKETING. | **ABIERTO / aceptable** (impacto mínimo); decidir |
| A-11 (B-4) | BAJO | El 409 de alta de username es un oráculo de existencia global (incluye Scanners de otros tenants) por la unicidad global del username. | **ACEPTADO / documentado** (el unique global es anterior; solo lo ve un ADMIN) |
| A-12 (B-5) | BAJO | Si `audit.logAction` falla tras el commit, el endpoint responde 500 y una contraseña generada se pierde (hay que restablecer). Sin fuga. | **ABIERTO** (robustez; mismo patrón que el módulo Scanner) |
| A-13 (B-6) | INFO | Cambio de comportamiento en `POST /public/orders`: autenticado con email de comprador distinto → 400 aun sin `buyerUserId`; Bearer vencido → 401 en lugar de compra de invitado; SCANNER ya no compra. La web enviaba siempre `buyerUserId`, por lo que su comportamiento es el mismo. | **DOCUMENTADO**; QA de staging §7 del checklist. **NO VERIFICADO** que la web adjunte el Bearer en el checkout |
| A-14 | BAJO | Defensa en profundidad en la capa de auth: `login`/`refreshSession`/`verifyBearerAndLoadActiveUser` solo comprueban `User.status`, no `accessRevokedAt` ni la fila de staff. Con A-2 corregido solo se alcanzaría por edición directa de la DB. | **PENDIENTE — requiere autorización** (cambio en `auth/`, fuera del plan aprobado) |
| A-15 | INFO | `lib/schemas/domain.ts` `RoleSchema` desactualizado (sin MARKETING ni HOTEL_OWNER); sin uso en runtime. Flash de navbar de consumidor mientras carga la sesión (cosmético). | **ABIERTO** (BACKLOG) |
| A-16 | INFO | `ProfileProtectedLayout`/rutas bajo `(auth)/marketing/` escapan del gate si se crea una página nueva allí. | **DOCUMENTADO**: toda página de staff autenticada debe ir bajo `(marketing)/marketing/` |

## 2. Verificado sin defecto (evidencia por lectura y/o prueba unitaria)

| Área auditada | Resultado |
|---|---|
| Separación staff/consumidor | `NotStaffAccountGuard` en los 14 controllers `me/*` (excepto `GET /me`, bootstrap deliberado), perfiles comerciales, reseñas (ambas rutas), preferencias de marketing, reclamos de descuentos y cupones y transferencias. Un test recorre el directorio `me/` y falla si aparece un controller sin guard (**mutación de control verificada**) |
| Administración exclusiva por ADMIN | `@RequireRole(ADMIN)` a nivel de clase (9 handlers, ninguno lo relaja); matriz de los 9 roles + sin sesión por `RolesGuard` real |
| Aislamiento de tenant | El tenant sale solo de `@CurrentUser`; objetivo ajeno → 404 en los 7 endpoints con objetivo; listado filtrado; bodies `.strict()` rechazan `tenantId`/`role`/`email`/`status`; `MarketingGuard` usa el tenant de la fila |
| Ciclo de vida y estados terminales | REVOKED y DELETED no admiten reactivar, editar, suspender ni cambiar contraseña (409); el rol sigue MARKETING; borrado lógico libera el username; **ahora también bajo concurrencia** |
| Contraseñas y sesiones | Mínimo 12; solo hash scrypt; la generada se muestra una vez (`no-store`) y no aparece en auditoría, almacenamiento ni listados; todo cambio revoca sesiones; MARKETING no puede cambiar la suya (403); sin recuperación autónoma |
| Escalamiento de privilegios | `updateRole` (Zod + servicio), `approve`, `applyRole`, Google, borrado genérico y profundo rechazan MARKETING; no existe `user.update({role})` ni `*Membership.create` alcanzable por MARKETING salvo A-1 (corregido) |
| Auditoría tras eliminación y reutilización de username | El historial queda ligado al `entityId` de la cuenta eliminada; la cuenta nueva tiene ids propios y no hereda estado (test) |
| Compatibilidad con roles existentes | `git diff -U0 3ea01f6..HEAD -- apps/api/src`: solo se eliminaron decoradores sustituidos por versiones con el guard nuevo y la reescritura de `resolveOrderBuyerUserId`; ninguna regla de seguridad se debilitó. `lib/auth/config.ts`: el API siempre devuelve `user.email`, por lo que ADMIN/USER/comerciales/SCANNER/maestro no cambian. Regresión: auth (92), refresh web+Scanner (43), caché pública (65), campañas (29+29+32) en PASS |
| Exposición de datos sensibles | Las respuestas usan `toStaffSummary` (sin hash ni email); `ZodValidationPipe` no devuelve valores; el filtro global solo loguea la excepción |
| Login, logout, navegación, bucles | Matriz exhaustiva del gate (198 combinaciones) y revisión de layouts: no hay bucles; las denegaciones son pantallas terminales; revocación detectada al enfocar la pestaña (403 retira acceso aun con datos en caché) |

## 3. Migraciones (revisión estática, sin aplicar)
- `20261202120000_marketing_role`: 6 × `ALTER TYPE … ADD VALUE` (`Role.MARKETING`, 5 `AuditAction`).
- `20261202130000_marketing_staff_account`: 2 × `ADD VALUE`, `CREATE TABLE "MarketingStaffAccount"`, índice único `userId`, índice `tenantId`, 5 FK (`Tenant` y `User` en `CASCADE`; los tres campos «por usuario» en `SET NULL`).
- **PASS** — comparación mecánica: el SQL de ambas, concatenado, es **idéntico** a `prisma migrate diff` desde el schema de `3ea01f6` (29 sentencias, 0 diferencias). Solo se **añadieron** archivos; ninguna migración histórica fue modificada. Sin `DROP`, `DELETE`, `UPDATE`, `TRUNCATE`, `RENAME` ni `ALTER COLUMN`. `prisma validate` PASS.
- Orden y dependencias: las dos son independientes entre sí (la tabla no usa los valores de enum nuevos), ordenadas por marca de tiempo tras `20261128150000_auth_refresh_sessions` (la anterior real). Los varios `ADD VALUE` en una transacción requieren **PostgreSQL ≥ 12** (docker local: 16; staging/producción: NO VERIFICADO).
- Rollback: forward-fix (los valores de enum no se eliminan). La migración histórica ausente `20260324103000_referrer_self_onboarding_fields` sigue sin resolver y **no bloquea** `migrate deploy` (nunca usar `migrate dev`).
- **BLOQUEADO:** aplicación real y comprobación en PostgreSQL.

## 4. Pruebas de la auditoría (todas sin DB/HTTP)
| Comando | Resultado |
|---|---|
| `test:web-marketing-portal` | PASS 279 |
| `test:marketing-access` | PASS 73 |
| `test:marketing-staff-admin` (+ concurrencia) | PASS 117 |
| `test:marketing-consumer-separation` | PASS 94 |
| Regresión: `test:v34-e32-auth-unit` 92 · `test:web-e32-auth-refresh` 43 · `test:web-public-freshness` 65 · `test:web-e31-gastro-public-rails` 48 · `test:marketing-preferences` 32 · `test:admin-campaign-domain` 29 · `test:admin-campaign-delivery` 29 · `test:web-pwa-install` 41 · `test:web-app-update-guards` 46 | PASS |
| `pnpm --filter shared/api/web/scanner run build` · `nx lint` shared/api/scanner · `prisma validate` | PASS |
| `web` `tsc --noEmit` / `nx run web:lint` | **FAIL preexistente** (solo `vitest` en `lib/categories/subcategoryRailThreshold.test.ts`), sin corregir por instrucción |
| Mutaciones de control (guard quitado, gate permisivo, locks desactivados) | las pruebas fallan como deben; código restaurado |

**Límites de las pruebas:** son unitarias (mocks / Prisma en memoria). El Prisma en memoria ahora **falla ante operadores no soportados** y modela bloqueos de fila; no sustituye a PostgreSQL. **NO EJECUTADAS / BLOQUEADAS** — ver [`M1_QA_STAGING_CHECKLIST.md`](./M1_QA_STAGING_CHECKLIST.md): login/refresh reales, HTTP por rol, PostgreSQL con las migraciones, renderizado y accesibilidad en navegador, verificación de que la web adjunta el Bearer en el checkout, y el comportamiento real de `refreshSession` con staff suspendido/revocado/eliminado (solo revisado por lectura; `login` y `verifyBearerAndLoadActiveUser` sí tienen prueba unitaria).

## 5. Revisiones nativas recomendadas
Este informe no sustituye a `/code-review` ni `/security-review`; conviene ejecutarlas sobre `3ea01f6..HEAD` antes de promover a `main`.

## 6. Seguimiento en M1.1 (2026-12-02)
Resolución de los hallazgos abiertos de §1 ([`M1_1_HARDENING_CIERRE.md`](./M1_1_HARDENING_CIERRE.md)):

| ID | Estado tras M1.1 |
|---|---|
| A-5 (hooks `me/*` en páginas públicas) | **CORREGIDO** (`c8c9f02`): wrapper central + componentes públicos; sin solicitudes ni 403 evitables. Verificación en navegador **NO EJECUTADA** |
| A-9 (uploads, geo) | **CORREGIDO** (`6afd59b`): scope `user` y geocodificación vetados al staff; subida para campañas queda posible vía ADMIN o scope dedicado |
| A-10 (vistas públicas) | **CORREGIDO** (`6afd59b`): MARKETING autenticado no cuenta en las métricas |
| A-12 (auditoría tras commit) | **CORREGIDO** (`19f7164`): auditoría en la misma transacción; atomicidad real **NO EJECUTADA** (requisito bloqueante de staging) |
| A-14 (defensa en profundidad en `auth/`) | **CORREGIDO** (`145469e`, tras autorización expresa): denegación por defecto de staff revocado o sin registro en login, refresh, Bearer y dev-header; verificación real **NO EJECUTADA** (staging B2/B8) |
| A-8 (accesibilidad residual), A-15 (cosméticos) | **DIFERIDOS** al QA visual de staging |
