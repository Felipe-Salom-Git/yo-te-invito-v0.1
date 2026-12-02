# M1.1 — Hardening de cuentas de staff: cierre

Fecha: 2026-12-02 · Rama: `staging` (local; **sin push, sin deploy, migraciones sin aplicar**; sin `amend`/`rebase`/`reset` en esta subetapa).
Clasificación: **M1.1 CERRADA EN DESARROLLO LOCAL (S1–S3 implementados; S4 = plan en checkpoint, pendiente de autorización) — QA DE INTEGRACIÓN PENDIENTE.** M1 mantiene su clasificación ([`M1_CIERRE.md`](./M1_CIERRE.md)).
Origen: hallazgos residuales de [`M1_AUDITORIA_INTEGRAL.md`](./M1_AUDITORIA_INTEGRAL.md) (A-5, A-9, A-10, A-12, A-14).

## 1. Estado por slice
| Slice | Resultado | Commit |
|---|---|---|
| S1 — Separación frontend | **Implementado.** Los hooks `me/*` quedan deshabilitados para MARKETING en páginas públicas | `c8c9f02` |
| S2 — Endpoints y métricas públicas | **Implementado.** Uploads (scope personal) y geocodificación vetados al staff; visitas autenticadas de MARKETING excluidas de las métricas | `6afd59b` |
| S3 — Consistencia operación/auditoría | **Implementado.** Auditoría escrita en la misma transacción; guía de recuperación en la UI | `19f7164` |
| S4 — Defensa en profundidad de auth | **Solo plan** (checkpoint; no se tocó `auth/` ni `common/guards/`) | `4910fe8` |
| S5 — Auditoría y cierre | Este documento + actualización de matriz, decisiones y handoffs | commit de cierre (último de `git log`) |

## 2. Qué cambió
**S1** — `lib/query/useConsumerQuery.ts` (wrapper de `useQuery` que se deshabilita para el rol MARKETING) aplicado a **todos** los hooks de `me-portal.ts`, `me-legal.ts` y `usePreferences`; una prueba estática falla si aparece un `useQuery(` sin envolver en esos archivos. Componentes públicos: favoritos/esperados y botones de seguir no se renderizan para staff, «agregar al carro» informa en lugar de llamar a la API, y los formularios de reclamo de descuento/cupón muestran un aviso. El contenido público sigue visible; ADMIN y demás roles no cambian. El 403 ya no se reintenta (M1-S5).

**S2** — `uploads-authorization.service.ts`: el scope `user` (imagen de perfil personal, función de consumidor) devuelve 403 a MARKETING; el resto de scopes ya exigía ADMIN o membresía comercial. **No se bloqueó** la subida autorizada para futuras campañas: ADMIN conserva su acceso y un scope dedicado de Marketing podrá autorizarse explícitamente. `geo.controller.ts`: `POST /geo/resolve-address` (geocodificación de pago) rechaza a staff; las consultas públicas de provincias y localidades siguen abiertas. `public-engagement.service.ts`: las vistas de evento, local gastro y productora no cuentan cuando el visitante autenticado es MARKETING; los visitantes anónimos se cuentan igual que antes y **no** se identifican ni se les aplica ningún mecanismo nuevo.

**S3** — `AdminMarketingStaffService` ya no llama a `AuditService`: escribe la auditoría con el cliente de la **misma transacción** (`marketing-staff-audit.util.ts`, que además rechaza cualquier campo de credenciales). Si el registro de auditoría falla, **todo se revierte**: un error significa «no pasó nada», nunca queda una operación completada detrás de un 500, y la contraseña generada solo se devuelve **después** del commit. `AuditService` no se modificó. Ante un fallo de comunicación posterior a un commit exitoso, el mecanismo seguro es restablecer la contraseña (genera una nueva y revoca todas las sesiones): la UI lo explica y evita invitar a un reintento ciego (`describeStaffOperationError`).

**S4** — Plan completo en [`M1_1_S4_AUTH_DEFENSA_PROFUNDIDAD_PLAN.md`](./M1_1_S4_AUTH_DEFENSA_PROFUNDIDAD_PLAN.md): archivos afectados, cambios, pruebas de regresión y alternativas. **Requiere tu autorización.**

## 3. Verificación de regresiones (S5)
`git diff -U0 17308fb..HEAD`: las únicas líneas eliminadas son la auditoría fuera de transacción del módulo de staff, un decorador de geo (reemplazado por su versión con el guard) y los `useQuery` envueltos; **no se debilitó ninguna regla**. No se tocaron `auth/`, `common/guards/`, `RolesGuard`, `apps/web/lib/auth`, schema, migraciones ni el comportamiento de Scanner. Regresión en PASS para autenticación (92), refresh web y Scanner (43), campañas (29 + 29 + 32), compras/órdenes y perfiles comerciales (en `test:marketing-consumer-separation`), portales web (65, 48, 41, 46, 6, 14).

## 4. Pruebas (todas unitarias: mocks / Prisma en memoria; ninguna es de integración)
| Prueba | Resultado |
|---|---|
| `test:marketing-staff-admin` (incluye 5 escenarios concurrentes × 25 interleavings, 8 operaciones con fallo de auditoría inyectado, reintento y recuperación) | PASS 159 |
| `test:marketing-consumer-separation` (incluye uploads, geo, métricas por rol y visitante anónimo) | PASS 126 |
| `test:web-marketing-portal` (incluye hooks de consumidor y guía de errores) | PASS 317 |
| `test:marketing-access` | PASS 73 |
| Regresión: auth 92 · refresh web+Scanner 43 · caché pública 65 · rails gastro 48 · preferencias 32 · campañas 29 + 29 · PWA 41 · app-update 46 · QR 6 + 14 | PASS |
| builds shared/api/web/scanner · lint shared/api/scanner · `prisma validate` | PASS |
| `web:lint` / `tsc` | **FAIL preexistente** (solo `vitest`), sin corregir |
| Mutaciones de control (se quita el wrapper, el filtro de métricas o el veto de uploads) | las pruebas fallan; código restaurado |

**Límites:** el Prisma en memoria modela transacciones con reversión y bloqueos de fila, pero **no es PostgreSQL**. La atomicidad real, la concurrencia real, el checkout con Bearer y `refreshSession` con staff revocado **NO se ejecutaron** y son requisitos bloqueantes del QA de staging (§6).

## 5. Matriz de permisos — cambios de M1.1
Se añaden a la matriz de [`M1_CIERRE.md`](./M1_CIERRE.md) §5 (filas nuevas):

| Capacidad | ADMIN | MARKETING activa | Resto de roles | Anónimo |
|---|---|---|---|---|
| Subir imagen de perfil personal (`uploads`, scope `user`) | ✔ | **✘ 403** | ✔ (propio) | — |
| Geocodificar direcciones (`POST /geo/resolve-address`) | ✔ | **✘ 403** | ✔ (sin cambios) | — |
| Provincias/localidades (`GET /geo/*`) | ✔ | ✔ | ✔ | ✔ |
| Cuenta como visita en métricas comerciales (evento, local, productora) | no (ya excluido) | **no** | sí, salvo gestores del perfil (sin cambios) | sí (sin identificar) |
| Consultas `me/*` desde páginas públicas | ✔ | **no se emiten** | ✔ (sin cambios) | — |

## 6. Requisitos BLOQUEANTES para el QA de staging (añadidos al checklist)
Ver [`M1_QA_STAGING_CHECKLIST.md`](./M1_QA_STAGING_CHECKLIST.md), sección «B»:
1. Verificar que el **checkout adjunte el Bearer** (si no, un usuario autenticado compra como invitado y no se vincula por `buyerUserId`).
2. Verificar **`refreshSession` con cuentas de staff suspendidas, revocadas y eliminadas**.
3. Comprobar la **atomicidad real** de operaciones y auditorías (fallo de auditoría inducido en una base desechable de staging).
4. Ejecutar las **pruebas reales de autenticación, aislamiento entre tenants y revocación**, y la **concurrencia real** de transiciones.
Se difiere al QA visual de staging la accesibilidad residual (foco en paneles inline, `<main>` anidado, colores no tokenizados).

## 7. Pendientes
- **S4 implementación:** pendiente de tu autorización (Alternativa A recomendada).
- Independientes (sin cambios): `RolesGuard` global fail-open · migración histórica ausente · `vitest` · auditoría de reclamos públicos para SCANNER · tema claro · integración en VPS staging.
- Fuera de alcance de M1.1 (documentado): `NotStaffAccountGuard` en uploads de scopes comerciales no aplica (ya exigen membresía); `RoleSchema` web desactualizado y flash de navbar siguen abiertos (cosméticos).

## 8. Incidencias
Ninguna que afecte al resultado. El editor muestra diagnósticos de tipos obsoletos sobre `marketingStaffAccount` (caché del servidor de lenguaje con el cliente Prisma anterior); `nx lint`, `tsc` y los builds, que compilan desde cero, pasan. No se reescribió ningún commit en esta subetapa.
