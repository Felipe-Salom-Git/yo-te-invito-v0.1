# V3.4 — Etapa 1 — QR gastronómicos sin límite comercial — CIERRE

**Estado:** ✅ COMPLETA (local) · **sin push, sin deploy**
**Rama:** `feat/v1-s03-api-foundation` · **HEAD inicial:** `878a205` · **Fecha:** 2026-11-28
**Auditoría previa (Slice 1):** [`V3_4_E1_GASTRO_QR_LIMITS_AUDIT.md`](./V3_4_E1_GASTRO_QR_LIMITS_AUDIT.md)

---

## 1. Resultado

Un usuario puede solicitar todos los QR que necesite de un descuento gastronómico público: cada
solicitud deliberada emite un claim/QR nuevo, también si ya tiene uno activo, usado, vencido o
cancelado. Se conservan la elegibilidad, la vigencia, el valor, un uso por QR, el scoping por
tenant/local, la auditoría, los emails, las métricas y la contabilidad G10.

## 2. Commits

| Slice | Commit | Contenido |
|-------|--------|-----------|
| 1 — Auditoría | `8a0ab42` | `docs(v3.4): audit gastro qr claim limits` — flujo, 15 límites clasificados, decisiones D-V34-1…5 |
| 2 — Eliminar cupo | `5d020dd` | `feat(v3.4): remove the per-email cap on gastro qr requests` — migration, servicio, Zod, form web, adaptación de fixtures |
| 3 — UX | `c992b07` | `feat(v3.4): let users request another gastro qr from the coupon page` |
| 4 — Regresión | `dc6df89` | `test(v3.4): cover unlimited gastro qr requests and their regressions` |
| 5 — Cierre | (este commit) | docs: cierre + handoff + pendientes + doc del módulo QR |

## 3. Límites

**Comerciales encontrados y eliminados (clase 1):**

1. `GastroDiscountClaim @@unique([discountId, email])` — un QR por email y descuento, para siempre.
2. Reutilización del claim activo (misma solicitud ⇒ mismo QR + reenvío del email).
3. Error «Ya tenés un QR para este descuento que no está activo» tras usar / vencer / cancelar.

**Conservados:** descuento `PUBLIC` + `APPROVED|ACTIVE` + local `ACTIVE` + `qrToken` maestro;
vigencia de hoy (`isGastroDiscountValidToday`, incluido semanal); tenant + local en el scanner;
`qrToken` / `accessToken` / `shortCode` únicos + retry P2002 de `shortCode`; un canje por claim
(`ACTIVE → USED` condicional + `GastroDiscountValidation.claimId @unique`); cortesías
(`@@unique([courtesyCampaignId, email])`, retenidos, sin QR maestro, no solicitables);
audit `GASTRO_DISCOUNT_REQUESTED`; email `REQUESTED` por QR nuevo. Activity coupons sin cambios.

**Protecciones técnicas nuevas (reemplazan las que daba implícitamente el único):**

- **Idempotencia por submit** — `requestKey` (UUID del navegador, Zod `gastroClaimRequestKeySchema`,
  16–64 `[A-Za-z0-9_-]`, opcional por compatibilidad). Único `(discountId, email, requestKey)`;
  replay ⇒ mismo claim sin email ni audit nuevos; carrera ⇒ P2002 ⇒ se devuelve la fila ganadora.
  El form conserva la clave tras un error (un reintento no duplica) y la renueva tras el éxito.
- **Ventana antiabuso por email** — 20 solicitudes / 15 min por email normalizado (en memoria,
  por proceso, mismo `SlidingWindowRateLimiter` del reenvío de verificación), HTTP 429 con
  mensaje claro. Los replays no consumen. Necesaria porque el endpoint admite invitados con
  cualquier email: sin el único viejo, alguien podría inundar un buzón ajeno.

**Hallazgo de seguridad cerrado de paso:** antes, pedir el descuento con el email de otra
persona devolvía el `accessToken` de su claim activo. Ahora una solicitud nueva siempre crea un
QR propio; la reutilización exige la misma `requestKey` aleatoria.

## 4. Migration

`20261128120000_gastro_claim_unlimited_requests` — **necesaria** (el cupo era un índice único de
base de datos): `DROP INDEX GastroDiscountClaim_discountId_email_key`, índice no único
`(discountId, email)`, columna `requestKey TEXT NULL`, único `(discountId, email, requestKey)`.
Relajante, sin backfill, filas existentes intactas (`requestKey = NULL`, NULLs distintos).
Aplicada **solo en local** (`prisma migrate deploy`). Repo: 115 migrations; producción la
recibe con el próximo deploy (`migrate deploy`, `shared` build antes de la API).

**Compatibilidad:** el código anterior funciona contra el schema nuevo. **Rollback de schema =
forward-fix**: recrear el único falla en cuanto existan dos claims del mismo email y descuento.

## 5. UX

- `GastroDiscountClaimForm`: manda `requestKey`; `QrPreparingOverlay` (G12.1) intacto — visible
  desde el submit, se mantiene hasta la redirección, se cierra en error con el mensaje del
  backend (incluido el 429). Doble submit: guard `preparing` + botón `disabled` + misma clave.
- `/descuentos/reclamo/:claimId`: enlace «Solicitar otro QR de este descuento» (solo
  `PUBLIC_REQUEST`; la vista expone `discountId`, campo aditivo). Cortesías sin enlace.
- No existían textos «Te quedan X QR» / «Alcanzaste tu límite» / «Máximo de solicitudes» en
  gastro; el único texto de cupo era el error de backend eliminado.
- `/me/descuentos` ya listaba por `claimId`: varios QR del mismo descuento se ven por separado.

## 6. Verificación

| Prueba | Resultado |
|--------|-----------|
| `test:gastro-unlimited-claims` (nuevo, Prisma falso) | **57/57 PASS** |
| `test:v34-gastro-unlimited-claims-db` (nuevo, PostgreSQL) | **22/22 PASS** — incluye 5 submits concurrentes con la misma clave ⇒ 1 claim |
| `test:web-gastro-another-qr` (nuevo) | **13/13 PASS** |
| Regresión: 87 suites `gastro|benefit|g10|activity-coupon|scanner|courtesy|settlement|v34|web-qr` | **87/87 PASS**, todas con DB disponible (ninguna NOT RUN) |
| `test:gastro-discount-scan` (HTTP, API :3011 `DEV_AUTH_ENABLED`) | **11/11 PASS** (+2 checks nuevos: segundo QR mismo email ⇒ VALID / ALREADY_USED) |
| Smoke HTTP claim (misma API) | 201 ×3 con QR distintos, replay ⇒ mismo `claimId`, `requestKey` inválida ⇒ 400, 429 recién en la solicitud 21 de la ventana, 0 validaciones generadas |
| Builds `shared` / `api` / `web` / `scanner` | **PASS** |

**Matriz pedida:** consecutivas mismo descuento ✅ · distintos descuentos ✅ · distintos usuarios ✅
· distintos locales del mismo gastronómico (y scanner cruzado rechazado) ✅ · concurrentes ✅ ·
QR válido / inválido / vencido / usado / cancelado ✅ · scanner QR ✅ · shortCode manual ✅ ·
métricas (claims cuentan solicitudes, validaciones solo canjes reales, available = no usados) ✅ ·
contabilidad G10 (solicitudes no crean validation / allocation / transfer / ledger; suites G10
PASS) ✅ · CASH / CANJE sin cambios semánticos ✅ · cortesías ✅ · cupones de Actividades ✅.

## 7. Pendientes / riesgos

- Push + deploy cuando el operador lo indique (con la migration 115). QA manual: pedir 3 QR del
  mismo descuento (logueado e invitado), canjear uno por QR y otro por shortCode, verificar
  `/me/descuentos`, doble click en «Enviar QR a mi email», enlace «Solicitar otro QR».
- La ventana antiabuso es en memoria y por proceso (se reinicia con la API; con varias
  instancias el tope es por instancia). Suficiente con el despliegue actual (un proceso).
- Más QR emitidos pueden traducirse en más validaciones reales; la regla de facturación por
  validación (G10 / G8.11) no cambia.
- Desvío preexistente del Postgres local, ajeno a esta etapa: la base registra
  `20260324103000_referrer_self_onboarding_fields`, que no existe en el repo. No se tocó.
- `packages/shared/src/benefit-settlement-operations.assert.ts` sigue modificado solo por CRLF
  (preexistente, no incluido en commits).
