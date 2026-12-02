# M1 Marketing — Cierre de etapa: rol, autorización y portal interno

Fecha: 2026-12-02 · Rama: `staging` (local, **sin push, sin deploy, migraciones sin aplicar**).
**Clasificación: CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN PENDIENTE.** Sin hallazgos bloqueantes sin resolver ([`M1_AUDITORIA_INTEGRAL.md`](./M1_AUDITORIA_INTEGRAL.md)).
Handoff de la siguiente etapa: [`../context/M2_HANDOFF_CONTACTOS.md`](../context/M2_HANDOFF_CONTACTOS.md). QA pendiente: [`M1_QA_STAGING_CHECKLIST.md`](./M1_QA_STAGING_CHECKLIST.md).

## 1. Resumen ejecutivo
M1 incorporó el rol interno **MARKETING** como **cuenta de staff independiente** de la cuenta personal del empleado (username propio, sin email, contraseña administrada solo por ADMIN), su ciclo de vida completo bajo `/admin/marketing-staff`, un **portal independiente `/marketing`** (ADMIN y MARKETING del mismo tenant, autorizado por el servidor), y la **separación estricta staff/consumidor** en backend y web. Se cerraron además tres vías preexistentes de abuso halladas por la auditoría (perfiles comerciales, `buyerUserId` en órdenes, membresía gastro). Las herramientas de Marketing (contactos, campañas, métricas…) quedan «Próximamente» para M2+.

## 2. Estado de cada slice
| Slice | Informe | Commits | Estado |
|---|---|---|---|
| S1 — Rol, migración y tipos | [`M1_S1_MARKETING_ROLE`](./M1_S1_MARKETING_ROLE.md) | `b97fc83` | Cerrado local |
| S2 — Autorización y revocación | [`M1_S2_MARKETING_GUARD`](./M1_S2_MARKETING_GUARD.md) | `ba13033` | Cerrado local |
| S3 — Cuentas de staff, login, separación | [`M1_S3_MARKETING_STAFF_ACCOUNTS`](./M1_S3_MARKETING_STAFF_ACCOUNTS.md) | `a6e8d08` `4b2525a` `c85ae66` `e284ef9` `d450a06` `b44b524` | Cerrado local |
| S4 — Portal `/marketing` | [`M1_S4_MARKETING_PORTAL`](./M1_S4_MARKETING_PORTAL.md) | `d86273e` | Cerrado local |
| S5 — Auditoría integral y cierre | [`M1_AUDITORIA_INTEGRAL`](./M1_AUDITORIA_INTEGRAL.md) | `613c878` (correcciones) y el commit de cierre documental (el último de `git log`) | Cerrado local |

Commits (orden cronológico, `3ea01f6..HEAD`): `b97fc83`, `ba13033`, `a6e8d08`, `4b2525a`, `c85ae66`, `e284ef9`, `d450a06`, `b44b524`, `d86273e`, `613c878` y el commit de cierre documental (el último de `git log`). Ningún commit incluye los 3 cambios preexistentes (`benefit-settlement-operations.assert.ts`, `.claude/settings.json…bak`, `.cursorignore`) ni los 2 stashes.

## 3. Requisitos y criterios de aceptación
| Requisito (prompts M1) | Estado | Evidencia |
|---|---|---|
| MARKETING interno; ADMIN crea/asigna/administra/revoca | Cumplido | `admin-marketing-staff/*`, D-MKT-5/8/9; test-marketing-staff-admin (117) |
| Portal independiente `/marketing` | Cumplido | `app/(marketing)/marketing/*`; build web; `M1_S4_MARKETING_PORTAL` |
| Sin acceso administrativo general, contable ni económico | Cumplido (unitario) | Controllers admin con `@RequireRole(ADMIN)`; matriz de roles |
| Ningún otro rol comercial accede a Marketing | Cumplido (unitario) | Matriz del gate (198 comb.) y de `MarketingGuard`; HTTP real **NO EJECUTADO** |
| Datos respetan el tenant autorizado | Cumplido (unitario) | Tenant solo desde el servidor; 404 entre tenants; HTTP/DB **NO EJECUTADO** |
| Autorización explícita y deny-by-default; `RolesGuard` global sin tocar | Cumplido | `MarketingGuard`, `NotStaffAccountGuard`; `git diff` sin cambios en `RolesGuard` |
| Revocación efectiva de sesiones/rol | Cumplido (unitario) | `verifyBearer…` + `login` + gate; refresh real y HTTP **NO EJECUTADOS** |
| Sin contraseñas fijas/compartidas/en claro; sin bypass de Scanner | Cumplido | hash scrypt, CSPRNG, `no-store`, sin auditoría de secretos |
| Migraciones aditivas, sin aplicar, histórica intacta | Cumplido | §6 de la auditoría (SQL ≡ diff del schema) |
| Separación visual y de backend staff/consumidor | Cumplido (unitario) | `NotStaffAccountGuard` + navbar de staff; 94+279 aserciones |
| Corregir `applyRole`, `profiles/*/apply`, Google, `POST /public/orders` | Cumplido | `e284ef9`; pruebas de regresión incluidas |
| Auditoría tras eliminación y reutilización de username | Cumplido (unitario) | test-marketing-staff-admin |
| Exclusión de MARKETING de campañas como destinatario | Cumplido | `613c878` (por rol, no solo por email) |
| Registrar alcance futuro del portal | Cumplido | `BACKLOG.md` §F y §M |
| Pruebas de integración con DB/HTTP/navegador | **Pendiente** | NO EJECUTADO / BLOQUEADO — checklist de staging |
| Documentación (STATUS, BACKLOG, DECISIONS, handoff) | Cumplido | este commit |

## 4. Decisiones D-MKT (todas en [`DECISIONS.md`](../decisions/DECISIONS.md) §7)
D-MKT-5 rol interno exclusivo (ampliada por 8) · D-MKT-6 aprovisionamiento y revocación (sustituida en parte por 8) · D-MKT-7 migración 1 · **D-MKT-8** cuentas de staff independientes, solo cuentas nuevas, ADMIN gestiona contraseñas, habilitación administrativa sin SMTP, MARKETING sin consumo ni CRM, guard admite ADMIN · **D-MKT-9** `MarketingStaffAccount`, estados, borrado lógico, contraseña ≥ 12, login por username · **D-MKT-10** `NotStaffAccountGuard` y órdenes sin suplantación · **D-MKT-11** portal `/marketing`. Los hallazgos de la auditoría no reabrieron ninguna decisión.

## 5. Matriz definitiva de permisos (verificada solo con pruebas unitarias)
`✔` permitido · `✘` denegado · `—` no aplica.

| Capacidad | ADMIN (mismo tenant) | MARKETING activa | MARKETING suspendida/revocada/eliminada | Resto de roles | ADMIN otro tenant | Invitado |
|---|---|---|---|---|---|---|
| `GET /marketing/me` y portal `/marketing` | ✔ | ✔ | ✘ | ✘ | ✘ | ✘ |
| `/admin/marketing-staff` (gestión) | ✔ | ✘ | ✘ | ✘ | ✘ (404 sobre ajenas) | ✘ |
| Campañas existentes `/admin/campaigns` | ✔ (sin cambios) | ✘ | ✘ | ✘ | ✘ | ✘ |
| Recibir campañas | por opt-in | **✘ (por rol)** | ✘ | por opt-in | — | — |
| Administración general / económica | ✔ | ✘ | ✘ | según su rol | ✘ | ✘ |
| Funciones de consumidor (`me/*`, reclamos, reseñas, preferencias) | ✔ | **✘ 403** | ✘ | ✔ | — | reclamos y compras públicas ✔ |
| Solicitar perfiles comerciales / obtener membresías | ✔ | **✘** (incluida la vía de ADMIN, A-1) | ✘ | ✔ según flujo | — | — |
| Comprar (`POST /public/orders`) | ✔ | **✘ 403** | ✘ | ✔ (SCANNER **✘** nuevo) | — | ✔ (identidad no suplantable) |
| Cambiar su propia contraseña | ✔ | **✘ 403** | ✘ | ✔ | — | — |
| Subir imagen de perfil personal (`uploads`, scope `user`) — M1.1 | ✔ | **✘ 403** | ✘ | ✔ (propio) | — | — |
| Geocodificar direcciones (`POST /geo/resolve-address`) — M1.1 | ✔ | **✘ 403** | ✘ | ✔ | — | — |
| Cuenta como visita en métricas comerciales (autenticado) — M1.1 | no | **no** | no | sí (salvo gestores del perfil) | — | sí (anónimo, sin identificar) |
| Consultas `me/*` desde páginas públicas — M1.1 | ✔ | **no se emiten** | no | ✔ | — | — |
| Cambiar roles por el mecanismo genérico (a/desde MARKETING) | ✘ (solo vía staff) | ✘ | ✘ | ✘ | ✘ | ✘ |
| Eliminación (física) de cuentas de staff | ✘ (solo borrado lógico dedicado) | ✘ | ✘ | ✘ | ✘ | ✘ |

## 6. Resultados de pruebas finales
- **PASS** (sin DB/HTTP): `test:web-marketing-portal` 279 · `test:marketing-access` 73 · `test:marketing-staff-admin` 117 · `test:marketing-consumer-separation` 94 · regresión: auth 92, refresh web+Scanner 43, caché pública 65, rails gastro 48, preferencias 32, campañas 29+29, PWA 41, app-update 46 · builds shared/api/web/scanner · lint shared/api/scanner · `prisma validate` · revisión estática de migraciones.
- **FAIL preexistente:** `web:lint` / `tsc` (solo `vitest` en `subcategoryRailThreshold.test.ts`).
- **NO EJECUTADO / BLOQUEADO:** todo lo que requiere PostgreSQL migrado, HTTP real, navegador, SMTP/Redis (ver checklist).

## 7. Incidencias y deuda técnica
Incidencia resuelta: `node_modules` apuntaba a la ubicación anterior del repo (reparado con `pnpm install --offline --frozen-lockfile`, informe S1). Pendientes **independientes** (ver `BACKLOG.md` §M):
1. `RolesGuard` global fail-open sin metadata (no modificado en M1).
2. Migración histórica ausente `20260324103000_referrer_self_onboarding_fields` (solo en el Postgres local; no resolver automáticamente).
3. Error preexistente de `vitest` en web.
4. Auditoría de reclamos/compras públicos para SCANNER (M1 solo excluyó SCANNER de las compras).
5. Tema claro (el sitio fuerza dark).
6. Pruebas de integración en VPS staging.
Hallazgos abiertos de la auditoría: A-5 (hooks `me/*` en páginas públicas), A-9/A-10 (uploads, geo, vistas públicas), A-12 (auditoría tras commit), A-14 (defensa en profundidad en `auth/`, requiere autorización), A-15/A-8 (cosméticos y accesibilidad residual).

## 8. Archivos
`git diff --stat 3ea01f6..HEAD`: 112 archivos (+4.743 / −62 líneas): API (módulos `marketing`, `admin-marketing-staff`, guard común, 5 servicios ajustados), shared (3 esquemas, enum), Prisma (schema + 2 migraciones), web (portal, sección admin, login/logout, navbar), 4 scripts de prueba, documentación.

## 9. Actualización M1.1 (hardening)
Tras el cierre se resolvieron los hallazgos residuales A-5, A-9, A-10 y A-12 y se implementó A-14 (defensa en profundidad de autenticación): ver [`M1_1_HARDENING_CIERRE.md`](./M1_1_HARDENING_CIERRE.md) (commits `c8c9f02`, `6afd59b`, `19f7164`, `4910fe8`, `145469e`). La clasificación de M1 no cambia: **CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN PENDIENTE**.
