# M1.1-S4 — Defensa en profundidad de autenticación: PLAN (checkpoint, sin implementar)

Fecha: 2026-12-02 · Rama: `staging` · Estado: **IMPLEMENTADO en `145469e` tras autorización expresa de la Alternativa A (2026-12-02).** Este documento conserva el plan aprobado; el resultado está en [`M1_1_HARDENING_CIERRE.md`](./M1_1_HARDENING_CIERRE.md). (Al redactarse, `auth/` y `common/guards/` no estaban modificados.) Origen: hallazgo A-14 de [`M1_AUDITORIA_INTEGRAL.md`](./M1_AUDITORIA_INTEGRAL.md). Regla aplicable: [`.claude/rules/auth-security.md`](../../.claude/rules/auth-security.md) («cualquier cambio aquí requiere plan y autorización explícitos»).

## 1. Objetivo
Que una cuenta MARKETING **suspendida, revocada o eliminada no pueda obtener ni renovar sesiones** sin depender únicamente de `MarketingGuard` (que solo protege `/marketing/*`). Sin tocar `RolesGuard` ni el comportamiento de Scanner.

## 2. Estado actual (verificado por lectura de código y pruebas unitarias)
| Punto | Qué comprueba hoy | Cobertura de pruebas |
|---|---|---|
| Login por username (`auth.service.ts` `login`, desde ~L137) | `where {username, deletedAt:null}`; `status === 'ACTIVE'`, tenant activo, `scannerBlocked`; **no** mira `MarketingStaffAccount` | PASS unitaria (`test-marketing-consumer-separation`: ACTIVE, SUSPENDED, DELETED, tenant inactivo, clave errónea) |
| Refresh (`auth-session.service.ts` `refreshSession`, ~L288–L331) | usuario existe, `deletedAt`, `status`, tenant, `scannerBlocked`, `sessionsRevokedAt`; revoca la sesión si falla | **Solo revisión de código** (requiere `$queryRaw … FOR UPDATE`): NO EJECUTADO |
| Validación de Bearer (`auth-request-user.util.ts` `verifyBearerAndLoadActiveUser` y `loadActiveDevHeaderUser`) | `status`, tenant, scanner, sesión (`revokedAt`, expiración, `sessionsRevokedAt`) | PASS unitaria (`test-marketing-access`) |
| Contraseña/sesiones al operar la cuenta | suspender/revocar/eliminar/restablecer contraseña revocan todas las sesiones y (salvo restablecer) dejan `status ≠ ACTIVE` dentro de la misma transacción | PASS unitaria, incluida concurrencia y atomicidad |

**Por qué hoy no hay brecha explotable:** toda transición terminal deja `User.status` ≠ ACTIVE y revoca sesiones bajo bloqueo de fila (M1 A-2), así que los tres puntos ya deniegan por `status`. La defensa adicional protege de: edición directa de la base, futuras rutas que dejen `status = ACTIVE` con `accessRevokedAt` informado, y cuentas MARKETING sin fila `MarketingStaffAccount` (p. ej. creadas fuera de los endpoints).

## 3. Alternativas
| | Descripción | Pros | Contras |
|---|---|---|---|
| **A (recomendada)** | Función pura `isMarketingStaffAccessDenied(user)` en un archivo nuevo de `auth/` y su uso en los **cuatro** puntos (login, refresh, bearer, dev-header), con el mismo patrón que `scannerBlocked`. Deniega si `role = MARKETING` y no hay fila de staff o `accessRevokedAt ≠ null` | Simétrico con Scanner; cambio mínimo; misma regla que `MarketingGuard`; fácil de probar | Toca archivos sensibles de `auth/`; un `include` más por petición autenticada (solo se evalúa si el rol es MARKETING) |
| B | No cambiar nada; confiar en `status` | Sin riesgo de regresión | Deja la defensa en una sola capa (el motivo de A-14) |
| C | Restricción en base de datos (trigger/constraint) | Garantía fuerte | Migración y lógica en DB fuera de la convención del proyecto; innecesario para el riesgo |

## 4. Archivos afectados y cambios propuestos (Alternativa A)
1. **NUEVO** `apps/api/src/auth/auth-staff-access.util.ts`: `isMarketingStaffAccessDenied({ role, marketingStaffAccount })` → `true` si `role === 'MARKETING'` y (`!marketingStaffAccount` o `accessRevokedAt !== null`); `false` para cualquier otro rol.
2. `apps/api/src/auth/auth.service.ts` `login`: añadir `marketingStaffAccount: { select: { accessRevokedAt: true } }` al `select` y rechazar con **el mismo 401 genérico** («cuenta suspendida o inactiva») cuando la función devuelva `true`. Sin cambiar mensajes ni códigos para los demás casos.
3. `apps/api/src/auth/auth-session.service.ts` `refreshSession`: mismo `select` y mismo criterio dentro de la condición que ya revoca la sesión (`revokeReason: USER_SUSPENDED`) y devuelve `USER_INACTIVE`.
4. `apps/api/src/auth/auth-request-user.util.ts`: mismo `select` y rechazo (`throwInvalidToken`) en `verifyBearerAndLoadActiveUser` y `loadActiveDevHeaderUser`.
5. **No se toca:** `RolesGuard`, `common/guards/*`, `OptionalJwtOrDevAuthGuard` (reutiliza el util), `apps/web/lib/auth`, Scanner (`scannerAccountAsScanner`, `SCANNER`), Google (ya bloquea MARKETING), migraciones ni schema.

## 5. Pruebas de regresión necesarias
- **Nuevas (unitarias):** función pura (todos los roles; MARKETING con fila activa / revocada / sin fila); `login` con `status=ACTIVE` pero fila revocada o ausente → 401 y no se emite sesión; `verifyBearerAndLoadActiveUser` y dev-header con el mismo caso → 401; ADMIN, USER, SCANNER y roles comerciales **sin cambios** (misma salida que hoy); MARKETING activa con fila vigente sigue autenticando.
- **Existentes que deben seguir en PASS:** `test:v34-e32-auth-unit` (92), `test:web-e32-auth-refresh` (43, incluye Scanner), `test:marketing-access`, `test:marketing-consumer-separation`, `test:marketing-staff-admin`, y los scripts HTTP con DB cuando exista staging.
- **Refresh real:** prueba unitaria con un `PrismaService` falso que implemente `$queryRaw` y `$transaction` de `refreshSession`; si resulta desproporcionado, queda como **requisito bloqueante del QA de staging** (ya listado): refrescar con cuenta REVOCADA debe responder `USER_INACTIVE` y revocar la sesión.

## 6. Riesgos y mitigaciones
- Riesgo de regresión en autenticación general → la función es pura, solo evalúa el rol MARKETING y el `include` es una relación 1:1 indexada; cualquier otro rol sigue por el mismo camino (verificado por pruebas de equivalencia).
- Cuentas MARKETING preexistentes sin fila de staff → hoy no existen (el rol se creó en M1 y solo se crea por el endpoint dedicado); en caso de existir, quedarían denegadas (coherente con `MarketingGuard`).
- Mensajes de error: se reutilizan los genéricos existentes para no filtrar el motivo.

## 7. Decisión solicitada
¿Autorizas implementar la **Alternativa A** (4 puntos de `auth/` + 1 archivo nuevo + pruebas) como un slice posterior, con commit propio? Recomendación técnica: **sí**, junto con ejecutar en staging las pruebas reales de login/refresh/revocación (§5), que permanecen como requisito bloqueante.

## 8. Resolución
Autorizado por el usuario: se implementó exclusivamente la Alternativa A (los cuatro puntos de §4 y el archivo nuevo), con pruebas unitarias de los cuatro puntos —incluido el `refreshSession` real con tokens reales— y mutaciones de control. Pendiente: verificación real en staging (checklist §B, B2 y B8).
