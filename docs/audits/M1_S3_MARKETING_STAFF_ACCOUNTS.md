# M1-S3 — Cuentas de staff MARKETING: preflight, parte A implementada y checkpoint

Fecha: 2026-12-02 · Rama: `staging` · Estado: **S3 en curso. Parte A cerrada localmente; parte B (administración de cuentas) DETENIDA en checkpoint de Prisma y de `apps/web/lib/auth/`.**
Decisiones del usuario: `DECISIONS.md` **D-MKT-8** (sustituye en parte a D-MKT-6).

## 1. Preflight de identidad (hechos contrastados en código)
| Tema | Hallazgo |
|---|---|
| Login por username | `auth.service.ts` `login`: si el identificador no contiene `@` busca `where { username, deletedAt: null }` **sin filtrar por rol**. El campo legacy `email` del contrato acepta cualquier texto. El backend **ya** soporta username para MARKETING sin cambios. |
| Unicidad de username | `User.username @unique` **global** (incluye filas borradas). El alta de Scanner comprueba solo `deletedAt: null` → una cuenta borrada con username bloquearía su reutilización (P2002). |
| Email nullable | `User.email` es opcional; Scanner lo usa `null`. Con email null no hay coincidencia con registro, Google, `apply-role` ni `approve`. |
| Verificación de email | `login` exige `emailVerified` salvo `Role.SCANNER` y el maestro. **Sin tocar `auth/`**, una cuenta MARKETING se puede provisionar con `emailVerified = now()` (habilitación administrativa). |
| Reutilizable de Scanner (sin modificarlo) | `common/password.util.ts` (`hashPassword`, `generateTemporaryPassword`), `revokeAllUserSessionsInDb`, `AUTH_SESSION_REVOKE_REASONS` (`PASSWORD_RESET`, `USER_SUSPENDED`, `ADMIN_REVOKED`, `USER_DELETED` ya existen), `scannerUsernameSchema`/`normalizeScannerUsername` (3–32, `[a-zA-Z0-9._-]`), patrón `isActive` + `status` + auditoría. |
| Política de contraseñas vigente | `min(6)`, `max(128)` (registro, Scanner, `change-password`). **No hay política más fuerte.** |
| Estados existentes para «cuenta sin acceso» | `User.status` = `ACTIVE`/`SUSPENDED`/`DELETED` + `deletedAt` + `sessionsRevokedAt`. **No existe** forma de distinguir «suspendida» de «revocada», ni de registrar quién habilitó o revocó, con el schema actual. |
| Eliminación existente | `admin-users.service.deleteUser`: borrado **físico** con preflight de bloqueos; `admin-deep-delete.service`: borrado **lógico** (`status DELETED`, `deletedAt`, email anonimizado, `passwordHash null`) cuando hay historial crítico. `AuditLog.actorId` no tiene FK (se conserva); `AdminCampaign.createdBy` es `SetNull`. |
| Web | El formulario de login usa `<Input type="email" required>` y pasa a minúsculas: **un username no puede iniciar sesión desde la web actual**. Además `lib/auth/config.ts:89` hace `email: user.email ?? email`: con `email: null` la sesión tomaría **el username como email** (contamina formularios de claim y `isMasterUserEmail`). |

## 2. Parte A — implementado y validado localmente (no requiere checkpoint)
- `MarketingGuard` admite **MARKETING y ADMIN** (misma verificación de identidad, rol vigente en DB, estado, tenant activo y sesión). Contrato de `/marketing/me` con `role: MARKETING | ADMIN`.
- `POST /me/account/change-password` devuelve **403** a MARKETING (en `me-account.service.ts`, fuera de `auth/`).
- Pruebas unitarias ampliadas (`test:marketing-access`): matriz con ADMIN, ADMIN de otro tenant/suspendido/borrado/tenant inactivo, bloqueo de cambio de contraseña.
- Matriz de permisos actualizada en [`../modules/marketing-access.md`](../modules/marketing-access.md).
- `applyRole`/registro/Google **no** pueden afectar a una cuenta MARKETING con email null (coinciden por email); además `approve` ya devuelve 409 (S2). **No se requiere cambio en `auth/`** para esta vía. Defensa en profundidad opcional: bloquear MARKETING en `auth.service.ts` Google (línea ~589) → solo si lo aprueban.

## 3. Auditoría de separación staff / consumidor (HECHOS verificados por el subagente; los dos graves los comprobé yo)
MARKETING hoy **pasa** el guard JWT en todos los endpoints de consumidor sin guard de rol.

| Riesgo | Vía | Efecto | Corrección mínima propuesta |
|---|---|---|---|
| **Alto (verificado)** | `POST /profiles/{producer,gastro,hotel,referrer}/apply` (`profiles.controller.ts`, solo `JwtOrDevAuthGuard`) | Crea perfil + membership ACTIVE para cualquier rol; luego los guards híbridos dan acceso por membership aunque el rol siga siendo MARKETING | Rechazar con 403 a MARKETING y SCANNER |
| **Alto (verificado)** | `POST /public/orders` → `resolveOrderBuyerUserId` (`public-orders.service.ts:~360`) acepta `buyerUserId` del body y **omite** la coincidencia de email si la cuenta no tiene email | Una orden se puede vincular a una cuenta sin email (MARKETING o SCANNER) | Ignorar `buyerUserId` de cuentas MARKETING/SCANNER y exigir email no nulo para vincular |
| Medio | `me/*` (carrito, favoritos, follows, esperados, reviews, push, legal, cuenta, preferencias de marketing, notificaciones), `POST me/reviews`, `GET/PATCH me/marketing-preferences` | Procede (vacío o escribe datos del consumidor); `PATCH me/marketing-preferences` crea opt-in | Guard «no staff» en esos controllers |
| Medio | Claims públicos con `OptionalJwt`: `POST public/gastro-discounts/:id/claim`, `POST public/activity-coupons/:id/claim`, `POST events/:id/reviews` | Procede: usa `body.email` y guarda `userId` de MARKETING | 403 si el rol es MARKETING/SCANNER |
| Bajo | Receptor de ofertas de transferencia de tickets; scope `user` de uploads | MARKETING podría recibir/aceptar | Rechazar MARKETING/SCANNER como destinatario |
| Ya cubierto | Campañas (audiencia exige email y `emailVerified` no nulos), `cart/checkout` (falla por `requireUserEmail`), `change-password` (403), referidos/admin/producer/gastro/hotel/scanner (guard de rol) | — | — |
| Web (UX, sin impacto de seguridad) | `/me/*` abre a cualquier rol; navbar muestra carro/favoritos/«Mi cuenta»; redirect post-login de MARKETING cae en `/me` | Experiencia incoherente | Redirigir a `/marketing`, ocultar carro/favoritos/follows para MARKETING |

**No se modificó ningún módulo ajeno** (por instrucción). Las correcciones anteriores requieren tu aprobación como plan acotado; el guard reutilizable «no staff» implicaría un archivo nuevo en `common/guards/` (checkpoint).

## 4. CHECKPOINT — decisiones que requieren autorización antes de implementar la parte B

### 4.1 Prisma: estado de la cuenta de staff y evidencia administrativa
**Problema:** con `User.status` no se distinguen «suspendida» y «revocada», ni queda registrado quién habilitó la cuenta, ni la naturaleza administrativa de la verificación. La consulta de estado («Consultar su estado») y la revocación sin pasar a `USER` necesitan un estado propio.

| Alternativa | Descripción | Pros | Contras |
|---|---|---|---|
| **A (recomendada)** | Tabla `MarketingStaffAccount` (1:1 con `User`, patrón `ScannerAccount`): `tenantId`, `userId @unique`, `createdByUserId`, `adminEnabledAt/By` (evidencia de habilitación administrativa), `accessRevokedAt/By/reason`. Estados derivables: ACTIVE, SUSPENDED (`User.status`), REVOKED (`accessRevokedAt`), DELETED (`User.status`). | Estado consultable y auditable; evidencia explícita; no toca `User`; sin conversión a `USER`; mismo patrón que Scanner | Una migración aditiva más (tabla nueva) |
| B | Sin schema: revocar = `status SUSPENDED` + `AuditLog` | Sin migración | «Suspendida» y «revocada» indistinguibles salvo escaneando auditoría; sin evidencia consultable |
| C | Columnas nuevas en `User` | Una sola tabla | Ensucia un modelo central con decenas de relaciones; riesgo y migración sobre tabla caliente |

**Migración propuesta (aditiva, sin backfill, no aplicada; segunda migración, **sin editar** `20261202120000_marketing_role`):** `20261202130000_marketing_staff_account`:
```sql
CREATE TABLE "MarketingStaffAccount" (...);   -- índice único en "userId"; FK a Tenant y User (Cascade)
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_USER_PASSWORD_SET';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_USER_DELETED';
```
Las 5 acciones de S1 cubren alta, edición, suspensión, reactivación y revocación; estas 2 cubren contraseña y eliminación. SQL con `migrate diff`, sin DB; **no se aplica**.

### 4.2 Eliminación (propuesta)
Borrado **lógico siempre** para staff (no físico): `status DELETED`, `deletedAt`, `passwordHash null`, **`username → null`** (libera el nombre; evita el P2002 por unicidad global), `sessionsRevokedAt` + sesiones revocadas, y snapshot del nombre/username en `AuditLog.before`. Conserva FKs históricos (`AdminCampaign.createdBy`, etc.) y auditoría. Sin borrado físico.

### 4.3 Login web del staff (`apps/web/lib/auth/**` y página de login — checkpoint de auth)
El backend ya autentica por username, pero la web no. Alternativas:
| Alternativa | Descripción |
|---|---|
| **A (recomendada)** | Página dedicada `/marketing/login` (campo «usuario»), que usa el mismo `signIn('credentials')`. Cambio mínimo y obligatorio en `lib/auth/config.ts`: `email: user.email ?? null` (no usar el username como email). No toca el login de consumidores. |
| B | Aceptar username en el formulario público actual (cambia `type="email"`, validación y copy para todos). Más superficie y mezcla staff/consumidor. |

### 4.4 Política de contraseña
La vigente es `min(6)`. Para staff recomiendo **`min(12)`** al establecer/restablecer (solo en los endpoints nuevos; no cambia las reglas de consumidores). Si prefieres mantener 6, se aplica la vigente.

### 4.5 Otras decisiones
1. **Revocación irreversible o reversible:** recomiendo que una cuenta REVOCADA no se pueda reactivar (para restablecer acceso se crea otra cuenta o se elimina); «reactivar» solo aplica a SUSPENDIDA. Alternativa: acción explícita «restaurar».
2. **Generación opcional de contraseña:** además de que ADMIN la defina, permitir «generar» (`generateTemporaryPassword`, mostrada una sola vez, `no-store`, jamás en logs/auditoría).
3. **Plan de separación consumidor (§3):** ¿apruebas los puntos Alto (apply y checkout) y Medio como una etapa de corrección acotada? Recomiendo hacer los dos Altos **dentro de M1** y el resto con el guard «no staff».
4. **Defensa en profundidad en Google** (`auth.service.ts`): opcional.

## 5. Validaciones de la parte A
Ver el cierre del commit: `test:marketing-access` (unitaria, mocks), regresión sin DB, builds y lint. **Integración con PostgreSQL/HTTP: NO EJECUTADA** (migraciones no aplicadas; sin autorización).
