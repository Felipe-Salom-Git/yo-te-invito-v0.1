# Scripts developer — referencia técnica (IA / dev)

**Guía principal en español:** [guides/DEVELOPER_SCRIPTS_GUIDE.md](../guides/DEVELOPER_SCRIPTS_GUIDE.md)  
**Smokes y E2E:** [guides/SMOKE_TESTS_GUIDE.md](../guides/SMOKE_TESTS_GUIDE.md)  
**Índice:** [guides/README.md](../guides/README.md)

**Regla:** pago demo sí · datos demo automáticos no · usuario maestro `felipe.e.salom@gmail.com`

**Producción:** usar `cd apps/api && npx prisma migrate deploy` — **no** `pnpm db:migrate`, **no** `pnpm db:reset-dangerous`, **no** `pnpm db:cleanup-content` (salvo emergencia documentada). **Build:** `pnpm build` desde raíz (incluye `db:generate` + `shared` + apps). Bloque GCP/Storage/SEO/Maps cerrado 2026-06-01. Hotfixes de schema en `apps/api/prisma/migrations/`. Deploy VPS: [`docs/deploy/DONWEB_PRODUCTION_RUNBOOK.md`](../deploy/DONWEB_PRODUCTION_RUNBOOK.md) §25.

---

## Tabla rápida (raíz + api)

| Comando | Riesgo | DB |
|---------|--------|-----|
| `pnpm dev` / `dev:api` / `dev:web` / `dev:scanner` | Bajo | No |
| `pnpm db:generate` / `db:migrate` / `db:up` / `db:down` / `db:studio` | Bajo–Medio | Schema/infra |
| `pnpm db:cleanup-content` | Medio | Sí (preserva Felipe) |
| `pnpm db:reset-dangerous -- --confirm` | Alto | Toda la BD |
| `pnpm db:seed` | Medio | Opt-in env |
| `pnpm --filter api run seed:subcategories` | Bajo | Catálogo |
| `pnpm --filter api run seed:legal-documents` | Bajo | Catálogo legal (idempotente; sin auto-publish) |
| `pnpm --filter api run seed:legal-content` | Bajo | Importa `docs/legal/*.md` → borradores (`--dry-run`, `--force`, `--publish`) |
| `pnpm --filter api run smoke:legal` | Bajo | Legal Admin — API + `DEV_AUTH_ENABLED` o JWT |
| `pnpm --filter api run user:*` | Bajo–Medio | Ver guía |
| `pnpm --filter api run smoke:*` | Bajo–Alto | Ver SMOKE_TESTS_GUIDE |
| `pnpm --filter api run smoke:referrals` | Alto | Referidos V2 — productor + referido + evento |
| `pnpm --filter api run smoke:storage-upload` | Medio | GCS upload — ADMIN; **PASS prod 2026-05-31** |
| `pnpm --filter api run smoke:storage-upload-auth` | Bajo | Auth upload — USER 403; prod: `SMOKE_NON_ADMIN_*`; **PASS prod** |
| `pnpm --filter api run storage:audit-data-urls` | Bajo | Lee BD — detecta `data:image/` (read-only) |
| `pnpm --filter api run storage:migrate-data-urls` | Alto | Dry-run default; `--confirm` escribe GCS + BD |
| `pnpm --filter api run storage:audit-orphans` | Bajo | Lista GCS `public/` + lee BD (read-only) |
| `pnpm --filter api run storage:cleanup-orphans` | Alto | Dry-run default; `--confirm` borra en bucket público |
| `pnpm --filter api run smoke:storage-global` | Medio | Matriz uploads + auth + validación — §22 |
| `pnpm --filter api run smoke:maps-location` | Bajo | Maps Etapa B — entidades públicas con address/coords/placeId/province — audit §23 |
| `pnpm --filter api run smoke:email` | Bajo* | Un email; `SMOKE_EMAIL_TO` + SMTP/Resend. DonWeb SMTP OK en local (`c2821613.ferozo.com:465`). Sin password en repo |
| `pnpm --filter api run smoke:email-template` | Bajo* | Un email por template ID (**38** en registry); `SMOKE_EMAIL_TO` + `SMOKE_EMAIL_TEMPLATE_ID`. Ver `docs/emails/EMAILS_CLOSING_AUDIT.md` §10 |
| `pnpm --filter api run payments:reconcile-getnet` | Medio | Getnet — dry-run default; `--confirm` muta |
| `pnpm --filter api run smoke:getnet` | Bajo–Medio | Getnet activación — `--config` read-only; `--simulate-webhook` muta |
| `pnpm --filter api run test:getnet-reconciliation` | No | Policy reconciliación Getnet |
| `pnpm --filter api run test:getnet-webhook` | No | Helpers webhook Getnet |
| `pnpm --filter api run test:getnet-auth` | Bajo | OAuth Getnet (red) |
| `pnpm --filter api run test:order-fulfillment` | No | Helpers fulfill idempotente |
| `pnpm --filter api run test:marketing-access` | No | Unitaria con mocks: matriz de roles, guard de Marketing, revocación (sin DB ni HTTP) |
| `pnpm --filter api run test:marketing-staff-admin` | No | Unitaria con Prisma en memoria: ciclo de vida del staff MARKETING (ADMIN-only, tenant, claves, estados, borrado lógico, auditoría) |
| `pnpm --filter api run test:marketing-consumer-separation` | No | Unitaria con mocks: `NotStaffAccountGuard`, `POST /public/orders` (sin suplantación), `applyRole`, transferencias |
| `pnpm --filter api run test:marketing-auth-defense` | No | Unitaria (Prisma en memoria): staff revocado/sin registro denegado en login, `refreshSession` real, Bearer y dev-header; otros roles sin cambios |
| `pnpm --filter api run test:contact-schema` | No | Estática (sin DB): schema y migración de contactos M2 (aditiva, aislamiento por tenant, restricciones, sin consentimiento ni payload libre). El SQL **no** se ejecuta |
| `pnpm --filter api run test:contact-normalization` | No | Unitaria (sin DB): normalización de email y teléfono E.164 (AR e internacionales, país explícito), edad y fechas de calendario (bisiestos, 29-feb, zonas horarias), contratos Zod de contactos |
| `pnpm --filter api run test:contacts-capture` | No | Unitaria con Prisma en memoria (modela lecturas confirmadas, bloqueos, unicidad y los CHECK): captura de contactos, dedupe por email, teléfonos compartidos, idempotencia, precedencia, tenants, 25 intercalados de concurrencia y mutaciones de control. **No es PostgreSQL** |
| `pnpm --filter api run test:contacts-link` | No | Unitaria con Prisma en memoria: vinculación segura User↔Contact (evidencia de email verificado, exclusión MARKETING/staff/SCANNER, mismo tenant, sin fusiones, precedencia ACCOUNT, concurrencia, atomicidad, mutaciones de control). **No es PostgreSQL** |
| `pnpm --filter api run test:consent-schema` | No | Estática (sin DB): schema y migración del libro de consentimientos M2.1 (aditiva, aislamiento, evidencia mínima sin IP/UA/tokens, reglas de actor, append-only con anonimización). El SQL real no se ejecuta |
| `pnpm --filter api run test:consent-service` | No | Unitaria con Prisma en memoria: `ConsentService` y `ConsentTextService` (precedencia, conflictos, falsificaciones, aislamiento, anonimización, concurrencia). **No es PostgreSQL** |
| `pnpm --filter api run test:consent-eligibility` | No | Unitaria con Prisma en memoria: `CommercialEligibilityService` (edad 18, identidad, cuentas/roles, bajas heredadas), contrato de retención y garantías de que nada se activa. **No es PostgreSQL** |
| `pnpm --filter api run test:m3-register` | No | Unitaria con Prisma en memoria (M3-S2): contrato compartido (edad exacta de 18, 29-feb, teléfono E.164), `register` de consumidores, intenciones, onboarding Google (ticket, replay, concurrencia, cuenta existente), reglas SQL reimplementadas y garantías estáticas web/API. **No es PostgreSQL** |
| `pnpm --filter api run test:m3-contact-sync` | No | Unitaria con Prisma en memoria (M3-S3): vinculación perezosa tras verificar el email, sin backfill, conflictos de identidad, A → B → A, sincronización con datos viejos, validación de `PATCH /me/account`. **No es PostgreSQL** |
| `pnpm --filter api run test:m3-consent` | No | Unitaria con Prisma en memoria (M3-S4): intenciones, confirmación, reconfirmación, revocación, compatibilidad de bajas (token sin sesión, sin contacto, `emailOptIn` ya false), atomicidad, concurrencia confirmar/revocar, textos ADMIN, auditoría transaccional y «Completá tu perfil». **No es PostgreSQL** |
| `pnpm --filter api run test:marketing-shared` | No | Unitaria pura (M4-S2): máscaras, cotas de edad/cumpleaños frente a `calculateAge`, filtros Zod, paginación, estado de consentimiento a mostrar y contratos de segmentos. |
| `pnpm --filter api run test:marketing-eligibility-batch` | No | Unitaria con Prisma en memoria (M4-S2): equivalencia del evaluador por lotes con `CommercialEligibilityService` y presupuesto de consultas sin N+1. PostgreSQL NO ejecutado. |
| `pnpm --filter api run test:marketing-contacts` | No | Unitaria con Prisma en memoria (M4-S2): listado enmascarado, aislamiento por tenant, filtros (incl. negativos), tope de 5.000 candidatos, ficha/historial auditados, solo lectura. PostgreSQL NO ejecutado. |
| `pnpm --filter api run test:marketing-contacts-static` | No | Estática (M4): guards, solo lectura, sin exportación/SQL crudo y forma de la migración `20261202170000_marketing_segments`. |
| `pnpm --filter api run test:marketing-segments` | No | Unitaria con Prisma en memoria (M4-S4): segmentos compartidos (permisos, tenant, auditoría transaccional, eliminación lógica), vista previa dinámica, cuota de destinatarios e indicadores. PostgreSQL NO ejecutado. |
| `pnpm --filter api run test:rate-limiter` | No | Unitaria (M5-S2): limitador distribuido con almacén en memoria y cliente Redis falso (ventana deslizante, reservas, aislamiento, falla cerrado, baja pública). **Redis/Lua NO ejecutados.** |
| `pnpm --filter api run test:marketing-campaign-shared` | No | Unitaria pura (M5-S3): bloques, ciclo de vida, decisión de programación, política de reintentos y clasificación de resultados. |
| `pnpm --filter api run test:marketing-campaigns` | No | Unitaria con Prisma y limitador en memoria (M5-S3): permisos MARKETING/ADMIN, plantillas, borradores, confirmación, cancelación, duplicación, renderizador. PostgreSQL/Redis NO ejecutados. |
| `pnpm --filter api run test:marketing-campaign-audience` | No | Unitaria (M5-S4): materialización desde filtros congelados, reevaluación antes de cada intento, bajas por token, clasificación SMTP, aislamiento del motor heredado. |
| `pnpm --filter api run test:marketing-campaign-engine` | No | Unitaria (M5-S5): compuertas, programación y recuperación, despachador único, reintentos, cancelación, reenvío manual, métricas (proveedor y cola simulados). |
| `pnpm --filter api run test:legacy-campaign-engine-retired` | No | Unitaria con stubs y Prisma en memoria (M5.1, D-MKT-54): el motor heredado de ADMIN está retirado (410 `LEGACY_ENGINE_RETIRED` aun con el flag obsoleto en `true`), los jobs pendientes no envían, el historial y las bajas históricas siguen, lo transaccional y el motor nuevo no cambian. |
| `pnpm --filter api run test:external-contacts-import-file` | No | Pura (M5.2-S2): contratos estrictos, límites del operador, lectura de CSV y XLSX reales, ZIP hostiles (bomba con cabecera mentirosa, macros, vínculos externos, cifrado, rutas `..`), filas, fórmulas y clave de idempotencia. Sin base de datos ni red. |
| `pnpm --filter api run test:external-contacts` | No | Unitaria con Prisma y limitador en memoria (M5.2-S2): alta manual, corrección controlada, cambio de identidad, importación (validar, confirmar, reanudar, concurrencia, cuotas, aislamiento por tenant), historial, revisión de evidencia por ADMIN y objetivo comercial. **No es PostgreSQL ni Redis.** |
| `pnpm --filter api run test:external-contacts-static` | No | Guardianes estáticos (M5.2-S2): el módulo no usa el consentimiento, no guarda archivos ni usa la red, controladores con guards y `no-store`, sin exportación, dependencias fijas y migración aditiva coherente con el schema. |
| `pnpm --filter api run test:external-contacts-di` | No (requiere `pnpm --filter api run build`) | Cableado de inyección sobre `dist` (M5.2-S2). No arranca la aplicación. |
| `pnpm --filter api run test:double-opt-in` | No | Unitaria con Prisma y limitador en memoria y cola simulada (M5.2-S3): configuración cerrada por defecto, tokens, alta pública, límites, confirmación del titular, fallos (vencido, suprimido, revocado, cuenta, texto, intentos, carrera), solicitudes desde importaciones aprobadas, equivalencia de los dos evaluadores de elegibilidad y vinculación posterior. **No es PostgreSQL, Redis, BullMQ ni SMTP.** |
| `pnpm --filter api run test:double-opt-in-static` | No | Guardianes estáticos (M5.2-S3): único llamador de `confirmDoubleOptIn`, sin `proof` elegible, token solo en hash y nunca en logs ni consultas, rutas públicas POST `no-store`/`no-referrer`, correo fijo sin seguimiento y evaluadores sin excepciones. |
| `pnpm --filter api run test:web-subscriptions` | No | Lógica pura y escaneo de fuentes de las páginas públicas `/suscribirme` y `/confirmar-suscripcion` (M5.2-S3). **Sin renderizado ni navegador (NO EJECUTADO).** |
| `pnpm --filter api run test:web-marketing-captation` | No | Lógica pura y escaneo de fuentes del portal de captación (M5.2-S4): archivo y mapeo, evidencia estructurada, puerta de confirmación, etiquetas, sin red/almacenamiento directo ni lectura del archivo en el navegador, sin exportación, sin otorgar consentimiento y roles. **Sin renderizado ni navegador (NO EJECUTADO).** |
| `pnpm --filter api run test:marketing-population` | No | Unitaria con Prisma en memoria (M5.3-S2): derivaciones de población y confirmación, contrato de filtros, filtros `population`/`declaredSource`/`confirmation` y aislamiento de tenant. **No es PostgreSQL.** |
| `pnpm --filter api run test:marketing-analytics-pure` | No | Pura y estática (M7-S2): período (presets, rango personalizado, zona Buenos Aires, período anterior), series, comparación, rangos etarios, ciudad normalizada, protección de grupos pequeños (500 casos aleatorios) y guardianes del módulo (solo lectura, sin columnas personales, sin escritura ni lógica de consentimiento duplicada, solo GET, guardas y límite). No toca la base. |
| `pnpm --filter api run test:marketing-analytics-services` | No | Unitaria con Prisma en memoria de solo lectura (M7-S2): contactos, demografía, captación, consentimientos, campañas y actividad; comparación disponible o no, cohortes, reintentos ≠ destinatarios, solicitud vencida ≠ vigente, aislamiento de tenant y ausencia de datos personales. **No es PostgreSQL**: no prueba el SQL real. |
| `pnpm --filter api run test:web-marketing-analytics` | No | Pura y estática (M7-S3): período en la URL, textos de no disponible y de comparación, enlaces a las listas existentes, geometría de gráficos y guardianes de las pantallas (sin `fetch` ni almacenamiento del navegador, sin datos ficticios, sin exportación, sin aperturas ni clics). No renderiza en un navegador. |
| `pnpm --filter api run test:marketing-external-campaigns` | No | Unitaria con Prisma, limitador y correo simulados (M5.3-S3): campaña de captación con destinatarios externos sobre el motor existente, baja, reevaluación, reenvío, objetivo, indicadores de captación y guardianes estáticos. **No es PostgreSQL, Redis, BullMQ ni SMTP.** |
| `pnpm --filter api run test:recipient-unsubscribe-external` | No | Unitaria con Prisma, limitador y correo simulados (H-12, D-MKT-80): la baja por enlace de un contacto externo sin cuenta se registra en el libro (SUBJECT sin usuario), exclusión en evaluadores, estimaciones, campañas, reintentos y reenvíos, idempotencia, tenants, supresión, solicitud previa, vinculación posterior, consentimiento nuevo, fallo del libro y recuperación, Redis caído, regresiones y guardianes estáticos. **No es PostgreSQL, Redis ni SMTP.** |
| `pnpm --filter api run test:marketing-campaigns-portal-api` | No | Unitaria con Prisma y limitador en memoria (M5.1): capacidades sin secretos, filtros del listado, calendario, estimación de audiencia, vista previa (escape, congelado), locales gastronómicos como `PUBLICATION`, versiones de plantilla. |
| `pnpm --filter api run test:web-marketing-campaigns` / `-editor` / `-preview` / `-planning` | No | Unitarias de lógica pura del portal (M5.1): estados y permisos de interfaz, editor de bloques, aislamiento de la vista previa, calendario/confirmación/reenvío. |
| `pnpm --filter api run test:web-marketing-static` | No | Guardianes estáticos (M5.1): sin HTML crudo, `fetch` ni almacenamiento en el portal, iframe con `sandbox`, retiro de lo heredado, rutas fijas antes de `:id`. Lee el código fuente: no es evidencia de ejecución. |
| `pnpm --filter api run test:marketing-campaigns-di` | No | Estática (M5): cableado de inyección de dependencias leyendo `dist` (requiere `pnpm --filter api run build`). No arranca la API. |
| `pnpm --filter api run test:web-marketing-contacts` | No | Aserciones de lógica pura y escaneo de fuentes (M4-S3/S4): URL de filtros, etiquetas, indicadores, sin descargas ni reglas de negocio en la UI. Sin navegador. |
| `pnpm --filter api run test:web-marketing-portal` | No | Lógica pura del portal `/marketing`: matriz del gate (sin bucles), navegación «Próximamente», menú y navbar de staff |
| `pnpm --filter api run test:referral-*` | No | Util % / propuestas / solicitudes pago |
| `pnpm --filter api run smoke:cleanup` | Medio | Artefactos smoke |
| `pnpm e2e:portal` / `e2e:notifications` | Bajo* | E2E UI |

\* Requiere `E2E_USER_EMAIL` + `E2E_USER_PASSWORD`.

---

## Scripts ops VPS (`scripts/ops/` — no npm)

| Script | Riesgo | DB / GCS | Notas |
|--------|--------|----------|--------|
| `backup-postgres-to-gcs.sh` | Medio | Lectura PG + escritura GCS | `--help`, `--dry-run`, `--env-file`; runbook [`GCS_BACKUPS_RUNBOOK.md`](../deploy/GCS_BACKUPS_RUNBOOK.md) |

**API upload (npm):** `pnpm --filter api run smoke:storage-upload` — ver [`GCS_STORAGE_STRATEGY.md`](../deploy/GCS_STORAGE_STRATEGY.md) §13. **Storage V2 cerrado funcional prod 2026-05-31** (§22, DONWEB §24.9).

**Data-URL ops (no bloqueante):** `storage:audit-data-urls` (read-only), `storage:migrate-data-urls` (dry-run / `--confirm`) — §21.

**Orphan ops (no bloqueante):** `storage:audit-orphans` (read-only), `storage:cleanup-orphans` (dry-run / `--confirm`) — §22. **No** `--confirm` en producción desde CI.

**Smoke storage:** `smoke:storage-upload` + `smoke:storage-upload-auth` **PASS prod**; `smoke:storage-global` opcional con fixtures — §22.

---

## Eliminados

`demo:seed`, `demo:load`, `db:reset`, `smoke` (sin sufijo), `smoke:reviews-v2` — ver [guides/DEMO_REMOVAL.md](../guides/DEMO_REMOVAL.md).

---

## Legacy

Planes y slices históricos: [legacy/guides/](../archive/legacy/guides/README.md).
