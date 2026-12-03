# M8 — Checklist manual para producción (lo ejecuta el operador; el agente nunca accede a producción)

Estado: **PREPARADO, NO EJECUTADO**. Referencia provisional de producción: `5c854f9` (116 migraciones; última `20261128150000_auth_refresh_sessions`). Cada ítem se registra PASS / FAIL / NO EJECUTADO con fecha, SHA y operador. Todo lo marcado **[SOLO LECTURA]** no modifica nada. Nunca `migrate dev`, `migrate reset`, `db push` ni `migrate resolve` sin decisión específica.

## 0. Antes de tocar nada
- [ ] Confirmar fecha, ventana de mantenimiento y responsable. Avisar que habrá escrituras detenidas.
- [ ] Confirmar el commit **efectivo** desplegado (`git rev-parse HEAD` en el VPS) y compararlo con la referencia `5c854f9` (hoy es **provisional**).
- [ ] Confirmar versiones reales: `node -v` (runbook dice 20, `CLAUDE.md` dice 22: **H‑27**), `pnpm -v`, `psql --version`, `show server_version` (PostgreSQL ≥ 12 requerido por los `ALTER TYPE … ADD VALUE`; M8 probó 16.13), `redis-server --version` (M8: 7.4.12).
- [ ] Redis **con persistencia** (RDB o AOF) y `requirepass`. M8 demostró que un reinicio sin datos hace perder la programación; la corrección H‑32 la recupera, pero la persistencia sigue siendo la defensa principal.

## 1. Confirmación del estado de la base [SOLO LECTURA] — incluye H‑25
```bash
cd apps/api
npx prisma migrate status                         # debe listar SOLO las pendientes esperadas (8 de Marketing) o ninguna
psql "$DATABASE_URL" -Atc "select count(*), max(migration_name) from _prisma_migrations where finished_at is not null and rolled_back_at is null"
psql "$DATABASE_URL" -Atc "select migration_name from _prisma_migrations where finished_at is null or rolled_back_at is not null"   # debe estar vacío
# H-25: diferencias entre la base REAL y el schema esperado (no aplica nada; NO ejecutar el SQL resultante)
npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script > /tmp/m8_drift_prod.sql
wc -l /tmp/m8_drift_prod.sql                      # M8 (base creada solo con migraciones) dio 84 líneas
# valores de enum que el código usa y que una base creada SOLO con migraciones NO tiene:
psql "$DATABASE_URL" -Atc "select 'NotificationChannel', enum_range(null::\"NotificationChannel\")"
psql "$DATABASE_URL" -Atc "select 'NotificationKind', enum_range(null::\"NotificationKind\")"
psql "$DATABASE_URL" -Atc "select 'TicketStatus', enum_range(null::\"TicketStatus\")"
```
Interpretación de H‑25 (enviar el resultado al arquitecto antes de migrar):
- Si la base real **ya** tiene `PUSH` en `NotificationChannel` y los cuatro `NotificationKind` (`TRANSFER_OFFER_PENDING`, `REVIEW_PENDING`, `FOLLOWED_PRODUCER_NEW_EVENT`, `FAVORITE_INTEREST_NEW_CONTENT`), la deriva de M8 es un artefacto de cómo se creó la base de pruebas y **no afecta**.
- Si **no** los tiene, el código que los usa fallará en ejecución (no en el arranque): `notifications-scheduler.service` (valoraciones pendientes, tarea programada), `ticket-transfer-offer.service` (ofertas de transferencia), `smart-alerts-prepared.service` (seguimientos/favoritos) y `user-notifications.service` (canal PUSH). Es un defecto **previo a Marketing**: no se corrige en M8; requiere una migración aditiva con autorización.
- Cualquier otra línea del diff (índices, `DEFAULT now()` de `updatedAt`) es cosmética y no afecta al funcionamiento.

## 2. Respaldo previo (obligatorio)
- [ ] `pg_dump -Fc` de la base completa a un destino fuera del VPS; registrar tamaño y hash.
- [ ] **Restaurar ese respaldo en una base distinta** (nunca sobre producción) y comparar conteos de las tablas críticas (`Order`, `Payment`, `Ticket`, `User`, `BenefitSettlement`, `AuditLog`). Procedimiento probado en M8 (`M8_INFORME_MIGRACIONES` §4).
- [ ] Detener escrituras (API y workers) durante respaldo + migración; reabrir solo tras verificar.

## 3. Migración (solo con autorización expresa del usuario sobre el SHA)
- [ ] `npx prisma migrate deploy` (nunca otro comando). Las 8 migraciones tardaron 10–108 ms con 546 filas; **no extrapolable**: medir en la ventana.
- [ ] `npx prisma migrate status` ⇒ «Database schema is up to date».
- [ ] Verificación posterior: conteos de las tablas críticas idénticos a los previos; `select count(*) from "CommercialConsentEvent"` = 0 (nada se backfillea).

## 4. Configuración que debe quedar CERRADA al desplegar
- [ ] `MARKETING_EMAIL_SENDING_ENABLED` ausente o `false`; `MARKETING_EMAIL_DAILY_BUDGET=0`; `DOUBLE_OPT_IN_EMAILS_ENABLED` ausente o `false`; `DOUBLE_OPT_IN_DAILY_BUDGET=0`.
- [ ] `MARKETING_UNSUBSCRIBE_SECRET` (≥ 32 caracteres, distinto por entorno), `API_PUBLIC_URL` **https** público, `WEB_APP_URL`, `MARKETING_ALLOWED_SENDER_ADDRESSES` y hosts permitidos: preparados pero con los interruptores cerrados.
- [ ] `REDIS_URL` definida (sin ella el motor no arranca y avisa).

## 5. Arranque y humo [SOLO LECTURA salvo login]
- [ ] `GET /health` 200; logs sin errores de DI; el motor de campañas registra sus colas (sin avisos de Redis).
- [ ] Login de ADMIN, USER, PRODUCTOR, GASTRO y SCANNER; refresh; recuperación de cuenta.
- [ ] `GET /marketing/campaigns/capabilities` ⇒ `sendingAvailable:false`.
- [ ] Crear cuenta MARKETING de prueba desde `/admin/marketing-staff`; entrar en `/marketing/login` (**H‑31**: si no redirige solo, recargar; anotar).
- [ ] Páginas públicas `/suscribirme`, `/confirmar-suscripcion`, `/baja-promos` responden; ninguna ofrece envío mientras el interruptor siga cerrado.

## 6. Recuperación (decidir ANTES de migrar)
| Situación | Acción |
|---|---|
| Falla la migración a mitad | Las migraciones corren en transacción; revisar `_prisma_migrations`; **no** `resolve` sin decisión; si hace falta, restaurar el respaldo en la base **y** volver al código anterior |
| Bug de código sin escrituras nuevas | Volver al código anterior (compatible: M8 verificó 86/86 modelos con el cliente anterior); las tablas nuevas quedan sin uso |
| Bug con escrituras nuevas | **Corrección hacia adelante** (migración aditiva); no restaurar: se perderían las escrituras posteriores al respaldo |
| Corrupción | Restaurar el respaldo en una base nueva, verificar, repuntar; aceptar la pérdida de escrituras posteriores al respaldo |

## 7. NO habilitar comunicaciones comerciales
Mientras sigan abiertos **H‑34** (nueva baja tras consentimiento posterior), R‑17 (revisión jurídica), SPF/DKIM/DMARC y los límites reales del proveedor SMTP, los interruptores permanecen cerrados. Ver Dictamen B en `M8_CIERRE.md`.
