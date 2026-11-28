# V3.4 — Etapa 1 · Slice 1 — Auditoría de límites de QR gastronómicos

**Fecha:** 2026-11-28 · **Rama:** `feat/v1-s03-api-foundation` · **HEAD inicial:** `878a205`
**Alcance:** solo la vertical gastronómica (`GastroDiscount` público). Eventos, Actividades y los
límites de uso de códigos ya emitidos quedan fuera de alcance.

---

## 1. Flujo exacto `GastroDiscount → Claim → QR → Validación → Métricas`

| Paso | Dónde | Qué hace |
|------|-------|----------|
| Descuento | `GastroDiscount` (`visibility = PUBLIC`, `status ∈ {APPROVED, ACTIVE}`, `archivedAt = null`, local `ACTIVE`, `qrToken` maestro presente) | Elegibilidad pública (`PublicGastroDiscountsService.discountsWhere` / `getById.claimable`) |
| Solicitud | `POST /public/gastro-discounts/:discountId/claim` (`OptionalJwtOrDevAuthGuard`, Zod `publicGastroDiscountClaimBodySchema`) → `PublicGastroDiscountsService.claim` | Revalida descuento + local + `qrToken` + vigencia de hoy (`isGastroDiscountValidToday`); crea `GastroDiscountClaim` (`PUBLIC_REQUEST`, `WEB`, `ACTIVE`) con `qrToken` (24 bytes), `accessToken` (32 bytes), `shortCode` (`allocateGastroClaimShortCode` + retry P2002 G8.6), `expiresAt` = fin de vigencia; audit `GASTRO_DISCOUNT_REQUESTED`; email `REQUESTED` (`GastroDiscountClaimEmailService`, persiste `emailSentAt`) |
| QR | Payload `yti:gastro-discount:v1:<discountId>:<claim.qrToken>`; vista `/descuentos/reclamo/:claimId?token=` (`getClaimView`, exige `accessToken`), `/me/descuentos` (`MeGastroDiscountsService`), Studio (`GastroDiscountVisualCoupon`) | Solo presentación |
| Validación | `POST /scanner/gastro-discounts/validate` (`ScannerGastroDiscountService.validate`) — QR o `shortCode` manual | Busca el claim por `{discountId, qrToken, tenantId}` (o `shortCode` único); scope de scanner/owner por local; `ACTIVE → USED` con `updateMany` condicional + `GastroDiscountValidation` (`claimId @unique`) en transacción → un solo canje por claim |
| Métricas / contabilidad | `GastroDiscountMetricsService` (claims, validations, usageCount, available/cancelled/retained), `GastroProfileMetricsService`, G10 (`resolveGastroValidationSettlementEligibility`, allocations, CASH/CANJE) | Las métricas cuentan **claims** y **validaciones**; la contabilidad G10 se alimenta **solo de validaciones** (`GastroDiscountValidation`), nunca de claims |

Una solicitud nueva **no** crea `GastroDiscountValidation`, ni allocation, ni transferencia, ni
movimiento de ledger. Eso no cambia en esta etapa.

---

## 2. Límites encontrados y clasificación

Clasificación: **(1)** cupo comercial a eliminar · **(2)** regla contractual/elegibilidad a
preservar · **(3)** protección técnica a conservar · **(4)** otra vertical, fuera de alcance.

| # | Límite | Ubicación | Clase | Decisión |
|---|--------|-----------|-------|----------|
| L1 | **Un claim por `(discountId, email)` para siempre** | `schema.prisma` `GastroDiscountClaim @@unique([discountId, email])` (migration `20260519120000_gastro_discount_claims`) | **1** | Eliminar (requiere migration — ver §4) |
| L2 | Claim activo existente ⇒ se **reutiliza** (mismo QR, reenvía email) en vez de emitir uno nuevo | `PublicGastroDiscountsService.claim` (`findUnique discountId_email` + `isClaimActive` → `finish(existing)`) | **1** | Eliminar: cada solicitud deliberada emite un QR nuevo |
| L3 | Claim usado / vencido / cancelado ⇒ **error** «Ya tenés un QR para este descuento que no está activo» | `PublicGastroDiscountsService.claim` | **1** | Eliminar: después de usar un QR se puede pedir otro |
| L4 | Descuento público, aprobado/activo, no archivado, local `ACTIVE`, con `qrToken` maestro | `claim` / `discountsWhere` / `getById.claimable` | **2** | Preservar |
| L5 | Vigencia (`validFrom`/`validTo`/`discountDate`, día semanal `WEEKLY_RECURRING`) | `isGastroDiscountValidToday` en `claim` | **2** | Preservar (sigue sin poder pedirse fuera de vigencia) |
| L6 | Scoping por tenant y `GastroProfile` | `claim` (tenantId), scanner (`assertActorCanAccessDiscount`, `ScannerAccount.parentProfileId`) | **2/3** | Preservar |
| L7 | Un canje por claim (`ACTIVE → USED` condicional + `GastroDiscountValidation.claimId @unique`) | `ScannerGastroDiscountService.validate` | **3** | Preservar (no se toca la cantidad de usos por QR) |
| L8 | `qrToken`, `accessToken`, `shortCode` globalmente `@unique` + retry P2002 solo para `shortCode` | schema + `gastro-claim-short-code.util.ts` | **3** | Preservar |
| L9 | Deduplicación del mismo submit | Hoy implícita en L1/L2 (un mismo email nunca obtenía dos filas) + UI (`if (preparing) return`, botón `disabled`) | **3** | Preservar, pero **reemplazar** el mecanismo implícito por una clave de idempotencia por submit (`requestKey`, ver §4) |
| L10 | Antiabuso de email: hoy implícito en L1 (máx. un email de claim por destinatario y descuento) | — | **3** | El endpoint admite invitados con cualquier email: sin L1, alguien podría usarlo para inundar un buzón ajeno. Se agrega un **rate limit técnico por email** (ventana corta, en memoria, mismo patrón que `SlidingWindowRateLimiter` del reenvío de verificación). No es un cupo comercial: se libera solo en minutos y no depende de solicitudes históricas |
| L11 | Cortesías: un claim por `(courtesyCampaignId, email)`; audiencia congelada; sin QR maestro; claims retenidos mientras `PENDING_REVIEW` | `@@unique([courtesyCampaignId, email])`, `GastroCourtesyDiscountsService`, `isClaimVisibleToRecipient` | **2** | Preservar. La campaña es 1:1 con su descuento (`GastroCourtesyCampaign.discountId @unique`), así que quitar L1 no altera la unicidad de la cortesía |
| L12 | `LIMIT_REACHED` en la respuesta del scanner | `scanner-gastro-discount.ts` / `gastro-scan-presentation.ts` | — | Reservado, nunca emitido. Sin cambios |
| L13 | QR maestro: validaciones ilimitadas sin claim (no para `COURTESY_ONLY`) | `validate` (`isMasterQrRedeemable`) | **2/3** | Sin cambios |
| L14 | `ActivityCouponClaim @@unique([couponId, email])` + mismas reglas reuse/error | `ActivityCouponsService.claim` | **4** | Fuera de alcance (Actividades). Solo regresión |
| L15 | Throttle de alertas a seguidores (`maxAlertsPerUserPerHour`) | notifications | **4** | No relacionado con QR |

**Frontend:** no existen contadores ni textos del tipo «Te quedan X QR», «Alcanzaste tu límite» o
«Máximo de solicitudes» en la vertical gastro. El único texto de cupo es el mensaje de error del
backend de L3 (se muestra tal cual en `GastroDiscountClaimForm`). La pantalla del QR
(`/descuentos/reclamo/:claimId`) no ofrece volver a pedir otro QR.

**Rate limiting / idempotencia existentes:** la API no tiene throttler global. No hay rate limit
en el endpoint de claim que se pueda estar quitando.

---

## 3. Hallazgo de seguridad colateral

Con L2, cualquiera que conociera un email podía pedir el descuento con ese email y recibir el
`accessToken` del claim **activo de otra persona** (la respuesta redirige a su QR). Al emitir un
QR nuevo por solicitud, esa vía desaparece: la reutilización queda acotada a la misma clave de
idempotencia (UUID aleatorio generado por el navegador para ese submit), scoped por
`(discountId, email)`.

---

## 4. Decisiones de implementación (Slice 2)

| ID | Decisión |
|----|----------|
| D-V34-1 | Cada solicitud deliberada de un descuento público gastro emite un claim/QR **nuevo** (mismo o distinto email, activo o no el anterior). Nada más cambia: elegibilidad, vigencia, valor, un uso por QR, scoping, auditoría, emails |
| D-V34-2 | **Migration necesaria** (única, sin backfill): quitar `GastroDiscountClaim_discountId_email_key` (L1 es un índice único de base de datos; sin quitarlo la segunda fila falla con P2002), recrearlo como índice **no único** para las lecturas por `(discountId, email)`, y agregar `requestKey TEXT NULL` con único `(discountId, email, requestKey)` (en PostgreSQL los `NULL` son distintos: filas históricas y pedidos sin clave no colisionan) |
| D-V34-3 | Idempotencia del submit: el cliente manda `requestKey` (opcional en Zod por compatibilidad con bundles viejos). Misma clave + mismo `(discountId, email)` ⇒ devuelve el mismo claim **sin reenviar el email** y sin nuevo audit; carrera concurrente ⇒ P2002 sobre esa clave ⇒ se devuelve la fila ganadora |
| D-V34-4 | Rate limit técnico por email normalizado: 20 solicitudes de QR gastro cada 15 minutos (todas las solicitudes, cualquier descuento), HTTP 429. Los reintentos idempotentes no consumen cupo |
| D-V34-5 | Cortesías, Actividades, scanner, shortCode, métricas y contabilidad G10: **sin cambios de código** |

**Facturación:** la regla económica no cambia (se factura por validación, G10/G8.11). Más QR
emitidos pueden traducirse en más validaciones reales en el local; eso es el objetivo funcional
pedido, no una semántica nueva. Una solicitud nunca genera importes.

**Rollback:** la migration es relajante (quita un único). Volver a crear el único
`(discountId, email)` falla si ya existen claims repetidos → rollback de schema = forward-fix.
El código anterior sigue funcionando contra el schema nuevo (su `findUnique` compuesto se
traduce a un `WHERE` normal).
