# M1-S3 — Cuentas de staff MARKETING: cierre

Fecha: 2026-12-02 · Rama: `staging` · Estado: **cerrado localmente. Solo pruebas unitarias; integración con PostgreSQL/HTTP NO EJECUTADA.** Sin push, sin deploy, migraciones **no aplicadas**.
Decisiones: `D-MKT-8` (sustituye en parte a D-MKT-6), `D-MKT-9`, `D-MKT-10`. Módulo: [`../modules/marketing-staff-accounts.md`](../modules/marketing-staff-accounts.md) · Matriz: [`../modules/marketing-access.md`](../modules/marketing-access.md).

## 1. Hechos del preflight (contrastados en código)
- `login` busca por `username` **sin filtrar por rol** (identificador sin `@`): el backend ya autenticaba staff por username sin cambios en `auth/`. `User.username` es único **global** (incluye borrados).
- `login` exige `emailVerified` salvo SCANNER y el maestro; se provisiona la cuenta con `emailVerified = now()` como habilitación administrativa (sin extender el bypass de Scanner).
- Reutilizado sin modificar Scanner: `common/password.util.ts`, `revokeAllUserSessionsInDb`, razones de revocación existentes, `scannerUsernameSchema`.
- La web usaba `type="email"` y `email: user.email ?? <identificador tipeado>` en `lib/auth/config.ts` (el username habría quedado como email de sesión).
- `User.status` por sí solo no distingue «suspendida» de «revocada» → tabla `MarketingStaffAccount`.

## 2. Implementado (commits)
| Commit | Contenido |
|---|---|
| `a6e8d08` | Parte A: `MarketingGuard` admite MARKETING y ADMIN; `change-password` → 403 a MARKETING; D-MKT-8 |
| `4b2525a` | Schema `MarketingStaffAccount`, migración `20261202130000_marketing_staff_account` (**no aplicada**), contratos shared |
| `c85ae66` | Backend de administración (9 endpoints ADMIN-only), guard endurecido (exige fila de staff no revocada), bloqueo del borrado genérico/profundo |
| `e284ef9` | Separación staff/consumidor: `NotStaffAccountGuard`, `POST /public/orders` sin suplantación, `applyRole`, Google, transferencias |
| `d450a06` | Web: sección ADMIN «Staff Marketing», `/marketing/login`, `lib/auth/config.ts`, redirecciones |
| (docs) | D-MKT-9/10, BACKLOG (alcance futuro), SCRIPTS, módulo, matriz, este informe |

## 3. Pruebas
| Prueba | Tipo | Resultado |
|---|---|---|
| `test:marketing-staff-admin` (112) — ADMIN-only por rol, tenant cruzado → 404, entradas estrictas (sin escalamiento), claves (hash, una sola vez, no auditadas), estados, sesiones revocadas, borrado lógico, reutilización de username, integridad de auditoría, vías genéricas bloqueadas | UNITARIA (Prisma en memoria) | PASS |
| `test:marketing-consumer-separation` (80) — guard sobre los 9+ roles, aplicado a **todos** los controllers `me/*` (verificación de completitud), reclamos/reseñas/perfiles, `POST /public/orders` (suplantación, MARKETING/SCANNER, invitados, vínculo por email), `applyRole`, transferencias | UNITARIA (mocks) | PASS |
| `test:marketing-access` (73) — matriz de roles incl. ADMIN, tenant, revocación de sesiones/rol/staff | UNITARIA (mocks) | PASS |
| Regresión sin DB: `test:v34-e32-auth-unit` (92), `test:marketing-preferences` (32), `test:admin-campaign-domain` (29), `test:web-e32-auth-refresh` (43, incl. Scanner), `test:web-public-freshness` (65) | UNITARIA | PASS |
| Builds shared/api/web/scanner, `nx lint` shared/api/scanner, `prisma validate` | build / tipos | PASS |
| `web` `tsc --noEmit` | tipos | FAIL **preexistente** (solo `vitest` en `subcategoryRailThreshold.test.ts`), sin corregir |
| Mutación de control (quitar el guard de un controller) | verificación del test | el test falla y se restauró |
| Google: comportamiento de `findOrCreateFromGoogle` con MARKETING | — | **Solo chequeo estático del código**; prueba de comportamiento NO EJECUTADA (requiere verificación de token de Google/red) |

### NO EJECUTADAS (requieren PostgreSQL migrado, HTTP real, SMTP/Redis o infraestructura)
Aplicar las 2 migraciones; alta/baja/revocación/borrado reales; unicidad de `username` con filas borradas en PostgreSQL; login real por username y refresh con tokens; revocación de sesiones con tokens emitidos; aislamiento entre tenants con datos reales; los 9 endpoints por HTTP con cada rol; `POST /public/orders` por HTTP (invitado, autenticado, MARKETING/SCANNER); formulario `/marketing/login` y sección ADMIN en navegador (desktop/móvil, modo oscuro); `Cache-Control: no-store` observado en respuesta real.

## 4. Seguridad: hallazgos corregidos
1. `profiles/*/apply` (solo `JwtOrDevAuthGuard`): MARKETING podía crear perfil comercial y membership ACTIVE → ahora 403.
2. `POST /public/orders` aceptaba `buyerUserId` del body y omitía la verificación de email si la cuenta no tenía email → identidad solo del token; body ignorado en anónimo y rechazado si nombra a otro; MARKETING y SCANNER no pueden comprar; cuentas de staff excluidas del vínculo por email.
3. `approve` de aplicaciones, `updateRole`, borrado genérico y profundo podían pisar o eliminar una cuenta MARKETING (sin auditoría de staff) → rechazados.
4. `me/*`, claims, reseñas y preferencias de marketing procedían con MARKETING → `NotStaffAccountGuard`.

## 5. Incidencias, límites y pendientes
- **Migraciones sin aplicar:** `20261202120000_marketing_role` y `20261202130000_marketing_staff_account`. Orden de aplicación al preparar staging: `prisma migrate deploy` por el operador (nunca `migrate dev`: la migración fantasma local produce drift).
- **Redirección:** `/marketing/login` y el login envían a `/marketing`, que se crea en **M1-S4**; hasta entonces responde 404 (no hay datos expuestos).
- **UX de consumidor para MARKETING:** el backend rechaza (403); la web solo redirige fuera de `/me`. Ocultar carro/favoritos/«Mi cuenta» en navbar queda para S4.
- `GET /me` queda abierto a MARKETING (bootstrap de identidad/rol); sin datos de consumidor.
- Política de contraseña: 12+ solo en endpoints de staff; consumidores mantienen la vigente (6).
- `RolesGuard` sigue fail-open sin metadata (hallazgo M0): sin cambio global (decisión pendiente).
- `apps/web/repositories/interfaces.ts` (~3600 líneas) supera el límite de tamaño por historia previa; solo se añadieron 27 líneas.
- `web:lint`: error de `vitest` preexistente, sin corregir.

## 6. Decisiones pendientes
Ninguna bloqueante para S4. Abiertas: cambio global de `RolesGuard` (fail-open); si se quiere impedir también compras/reclamos de SCANNER en reclamos públicos (hoy solo compras); aplicar migraciones en staging.
