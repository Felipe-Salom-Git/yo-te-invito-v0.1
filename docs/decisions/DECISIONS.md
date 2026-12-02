# Registro de decisiones técnicas cerradas — Yo Te Invito

Registro único, consolidado en la Etapa 3 (Slice 2, 2026-11-30) a partir de `AI_ENTRYPOINT`, `NEXT_CHAT_HANDOFF`, los cierres de auditoría y la documentación de arquitectura. **No reinterpreta ni modifica decisiones**: resume lo que las fuentes establecen y enlaza el origen.

Convenciones:
- **Estado:** `Cerrada` (la fuente la declara cerrada/implementada) · `Diferida` (explícitamente postergada) · `NV` (vigencia no verificada contra código/producción).
- **Reconsiderar si:** solo se indica cuando la fuente lo documenta; `—` = no documentado.
- No se inventan fechas ni responsables. Las fechas aparecen solo si la fuente las da.
- Fuentes: rutas bajo `docs/` salvo indicación. «H» = `docs/archive/context/NEXT_CHAT_HANDOFF_HISTORICO.md`; «E» = `docs/archive/context/AI_ENTRYPOINT_HISTORICO.md`; «Cierres» = `docs/audits/` (ver [`INDEX.md`](../audits/INDEX.md)).
- Reglas operativas de aplicación permanente: [`docs/rules/PROJECT_INVARIANTS.md`](../rules/PROJECT_INVARIANTS.md).

---

## 1. Arquitectura, tenancy, roles y portales

| ID | Decisión | Estado | Fuente | Reconsiderar si |
|---|---|---|---|---|
| D-ARQ-1 | Capas estrictas: `Next.js → ApiRepository → Controller (HTTP + Zod) → Service (lógica) → Prisma (persistencia)`. Sin lógica de negocio en controllers; sin `fetch`/`localStorage` directos en UI web. | Cerrada | `architecture/ARCHITECTURE_GUARDRAILS.md`; E §3, §7 | Cambio arquitectónico aprobado según Guardrails §14 |
| D-ARQ-2 | **Multi-tenant:** entidades con `tenantId`; usuario único por `(tenantId, email)`; tenant público por defecto `tenant-demo`; tenant y membership se resuelven en servidor. | Cerrada | `architecture/CORE_SCHEMA.md`; H §3 | — |
| D-ARQ-3 | Roles (enum `Role`, verificado en `apps/api/prisma/schema.prisma`): `ADMIN`, `PRODUCER_OWNER`, `PRODUCER_STAFF`, `GASTRO_OWNER`, `HOTEL_OWNER`, `REFERRER`, `SCANNER`, `USER`. | Cerrada (verificado en código) | `schema.prisma` | — |
| D-ARQ-4 | **Portales separados por rol:** `/admin` (solo `Role.ADMIN`), `/producer`, `/gastro`, `/hotel`, `/me/*` (usuario final), y Scanner como PWA aparte (`apps/scanner`, subdominio propio). Admin/auth pasan por NestJS (sin rutas web propias de admin; en web solo el handler NextAuth `app/api/auth/[...nextauth]`, verificado en código). | Cerrada | E §8, §10; H §4 | — |
| D-ARQ-5 | Discovery con categorías «Próximamente»: `event` y `gastro` comingSoon (preview por rol: eventos → `ADMIN`, `PRODUCER_OWNER`, `PRODUCER_STAFF`; gastro → `ADMIN`, `GASTRO_OWNER`); `rental` y `excursion` públicas. El test `apps/api/scripts/test-category-availability.ts` lo refleja. **NV** si el estado público de gastro cambió después de V3.2 (H §0 E3.1 muestra gastro con locales visibles para usuarios con sesión). | Cerrada (V3.2) / NV vigencia | E «Hotfixes V3.2»; `audits/V3_2_SLICE_10_COMING_SOON_CLOSING.md`; H §0 | Decisión del operador de habilitar Eventos (pendiente en BACKLOG) |
| D-ARQ-6 | Caché: HTML dinámico de `/`, `/home`, `/explore`, `/categoria/*` con `force-dynamic` + `no-store` (V3.2). Fetch públicos del servidor con `PUBLIC_SERVER_FETCH_INIT` y sin Data Cache (V3.4-E3); **no** `no-store` en bloque ni volver todo dinámico; `/_next/static/*` sin cambios. Posible tensión entre ambas decisiones: **NV** cómo conviven hoy. | Cerrada / NV | `audits/V3_2_HOTFIX_PUBLIC_CACHE_CLOSING.md`; `audits/V3_4_E3_CACHE_PWA_UPDATES_CLOSING.md` | — |
| D-ARQ-7 | Rentals: componentes de UX específicos; cambios de rental no alteran detalle de eventos/gastro/excursiones. Rental **sin** signup en el wizard (alta por admin + CTA) — Opción B de producto V2. | Cerrada | E §7; `onboarding/REGISTER_RENTAL_DECISION.md` | — |
| D-ARQ-8 | Copy público «Actividades» con clave técnica `excursion` y rutas `/excursiones/*` sin migrar. | Cerrada | H §10 (Etapa 7) | — |
| D-ARQ-9 | Admin: eliminación de usuarios con preflight; «deep delete» permite eliminar cuentas con actividad tras modal de impacto y **conserva** tickets, órdenes, pagos y auditoría. | Cerrada | `audits/ADMIN_USER_DELETE_AUDIT.md`; `audits/ADMIN_DEEP_DELETE_AUDIT.md` | — |

## 2. Autenticación, autorización y sesión

| ID | Decisión | Estado | Fuente | Reconsiderar si |
|---|---|---|---|---|
| D-AUTH-1 | **Sesión segura (V3.4-E3.2):** `accessToken` con `sid` (15 min Web / 12 h Scanner); refresh opaco rotativo (7 d idle; techo duro 30 d Web / 14 d Scanner); solo hashes SHA-256 en DB (`AuthSession`, `User.sessionsRevokedAt`); rotación multi-instancia con `SELECT … FOR UPDATE` + ventana `graceUntil` 10 s + detección de replay (`TOKEN_REUSE`); permisos/estado verificados en vivo en PostgreSQL. | Cerrada (código local; despliegue NV) | `audits/V3_4_E3_2_SECURE_SESSION_REFRESH_CLOSING.md`; `audits/V3_4_E3_2_AUTH_SESSION_AUDIT.md`; H §0 | — |
| D-AUTH-2 | Nunca guardar/exponer `refreshToken` en texto plano (DB, `session.user`, logs, `localStorage`); nunca reintentar automáticamente mutaciones ya enviadas; no extender `absoluteExpiresAt`; Scanner respeta `isScannerBusy()` y offline. | Cerrada | H §0 (reglas E3.2) | — |
| D-AUTH-3 | Compatibilidad con JWT legacy sin `sid` transitoria, retirada vía `AUTH_LEGACY_JWT_UNTIL` tras la ventana post-deploy; ventana ajustada en commit `0ecfb37`. | Cerrada | H §0; `audits/V3_4_E3_2_SECURITY_PREDEPLOY_REVIEW.md`; git log | Fin de la ventana post-deploy |
| D-AUTH-4 | Endurecimiento pre-deploy: verificación de `id_token` de Google, guards de rutas Scanner, dev-auth fail-closed, límites de rate acotados (commits `78b8842`, `bddd83a`, `4ea1400`). | Cerrada (código local) | git log; `audits/V3_4_E3_2_SECURITY_PREDEPLOY_REVIEW.md` | — |
| D-AUTH-5 | Scanner V3: login `username + password` (`User.username` único global; `User.email` nullable); login legacy por email; bypass de `emailVerified` **solo** para `Role.SCANNER`. | Cerrada | `audits/V3_3_SCANNER_USERNAME_AUTH.md`; H §15 | — |
| D-AUTH-6 | Reenvío de verificación: `POST /auth/resend-verification-email`, respuesta genérica, rate limit 3/email/15 min y 10/IP/15 min (en memoria; se reinicia con la API — aceptado «por ahora»). | Cerrada | E «Hotfixes V3.2»; `audits/AUTH_EMAIL_VERIFICATION_RESEND_CLOSING.md` | Necesidad de rate limit persistente |
| D-AUTH-7 | Sesión web vencida: un 401 no se reintenta; `ApiSessionExpiryWatcher` termina la sesión una sola vez (sin `setInterval`); `OptionalJwtOrDevAuthGuard` no degrada a invitado; un error de carga nunca se muestra como «vacío». | Cerrada | H §0 (reglas E3.1); `audits/V3_4_E3_1_GASTRO_PUBLIC_CACHE_HOTFIX.md` | — |
| D-AUTH-8 | Autorización siempre en servidor: recursos por `discountId → gastroProfileId → assertCanOperateProfile`; `?profileId=` es solo contexto de navegación. | Cerrada | H §14 (hardening `ea79aa6`) | — |

## 3. Gastronomía (multi-local, descuentos, cortesías)

| ID | Decisión | Estado | Fuente | Reconsiderar si |
|---|---|---|---|---|
| D-GAS-1 | `GastroProfile` = unidad operativa/pública independiente (estado, publicación, ubicación, contactos, scanners, descuentos). Una cuenta gestiona N perfiles vía `UserGastroMembership`; **sin** `GastroOrganization`. | Cerrada | `audits/V3_3_STAGE_4_GASTRO_MULTI_LOCAL_ARCHITECTURE.md`, `…_CLOSING.md` | — |
| D-GAS-2 | Perfil nuevo → `PENDING` hasta aprobación admin (→ `ACTIVE` + sync público; rechazo → `REJECTED`). PENDING puede autenticarse y editar; discovery/operación pública exige `ACTIVE`. Notificaciones de aprobación/rechazo cerradas en Etapa 5. | Cerrada | ídem; H §14 | — |
| D-GAS-3 | Copy/snapshot de ubicación y contactos (`copyFromProfileId`) sin vínculo permanente; imágenes/galería no se copian. Create discount: 1 ACTIVE → autoselección; N ACTIVE → `profileId` obligatorio. | Cerrada | H §14 | — |
| D-GAS-4 | Modelo canónico: subcategorías = `EventSubcategory`; tags = `ContentTag`/`EventTag` en el `publicEvent` del perfil; `GastroContent` por `gastroProfileId` con `galleryUrls` Json; público solo `PUBLISHED`; archive = `INACTIVE`. | Cerrada | H «Modelo canónico G2/G3» | — |
| D-GAS-5 | **Lifecycle de descuentos (V3):** descuento publicado `ACTIVE`/`APPROVED` + `pendingUpdate` JSON opcional (sin `GastroDiscountVersion`); edición material (incl. `type`/`value`) no baja el publicado; allowlist server-side de campos; approve = promoción transaccional + audit + notificación; reject limpia pending; archive soft (`archivedAt`); expiry cron `GastroDiscountExpiryService` (`GASTRO_DISCOUNT_EXPIRY_CRON_ENABLED`, ON salvo `"false"`); origen `GASTRO` → `PENDING_REVIEW`, `ADMIN` → `ACTIVE`; admin create por perfil concreto. | Cerrada | `audits/V3_3_STAGE_5_GASTRO_DISCOUNTS_*`; H §12 | — |
| D-GAS-6 | **Cortesías (G8):** extender la arquitectura existente (sin `CourtesyCoupon`); cortesía sin master QR, inmutable, cancelar ⇒ cancela claims; owner ⇒ `PENDING_REVIEW` con claims retenidos; ADMIN aprueba con contrato CURRENT; entrega idempotente por claim (`emailSentAt`); owner no cancela las creadas por ADMIN. Decisiones D1–D5 aprobadas. | Cerrada | `audits/V3_3_G8_COURTESY_DISCOVERY.md`; `…_G8_COURTESIES_CLOSING.md`; H §0 | — |
| D-GAS-7 | **Solicitudes QR sin límite comercial (V3.4-E1):** cada solicitud emite un QR nuevo; dedupe solo por `requestKey`; ventana antiabuso 20 solicitudes/15 min por email (429) es protección técnica, no cupo; no reintroducir único `(discountId, email)`; las solicitudes no crean `GastroDiscountValidation` ni importes. Cortesías y Actividades conservan unicidad por email. | Cerrada (migración 115) | `audits/V3_4_E1_GASTRO_UNLIMITED_QR_CLOSING.md` | — |
| D-GAS-8 | **Mapa gastro (V3.4-E2):** un pin por `GastroProfile`; visible = `ACTIVE` + `publicEventId` + mismo tenant + coordenadas válidas; nunca geocodificar ni inventar coordenadas; un solo loader de Google (`useGoogleMaps`); marcador = PNG oficial; payload sin datos privados; visibilidad de descuentos vía `publicGastroDiscountsVisibleWhere`. | Cerrada | `audits/V3_4_E2_GASTRO_MAP_CLOSING.md`; `components/gastro-map.md` | — |
| D-GAS-9 | Reutilización: eventos publicitarios de locales = `Event` con `gastroProfileId` (sin `GastroEvent`; `category: 'event'`, sin ticketera, moderación admin); «Denunciar» valoración gastro reutiliza `ReviewDisputeRequest`; ubicación de eventos con un único sistema (`EventLocationFields`). | Cerrada | `audits/V3_3_G12_1_*`, `V3_3_G12_2_*`, `V3_3_G12_4_*` | — |
| D-GAS-10 | Horarios gastro: `openingHoursMode` simple/weekly; rango overnight (`20:00→00:00` = cierre al día siguiente). | Cerrada | `audits/V3_1_STAGE_10_GASTRO_HOURS_CLOSING.md`; `audits/V3_2_HOTFIX_GASTRO_OVERNIGHT_HOURS_CLOSING.md` | — |

## 4. QR Studio, Scanner, cupones y actividades

| ID | Decisión | Estado | Fuente | Reconsiderar si |
|---|---|---|---|---|
| D-QR-1 | QR Studio sin Canva.com: `GastroDiscount` 1:0..1 `GastroDiscountTemplate`; **no** se reutilizó `TicketTemplate`; `TicketStudioClient` no se toca. Presentación ≠ seguridad (el template no controla payload, token, ids, `shortCode`, tenant, status). Canónicos obligatorios y visibles (`discountValue`, `discountTitle`, `shortCode` + zona QR). Fallback a `GastroDiscountQrCard`. | Cerrada | `audits/V3_3_STAGE_6_QR_STUDIO_*`; H §10 | — |
| D-QR-2 | Editor admin completo de templates, export PNG/PDF server-side, autosave/versionado, copia de template entre descuentos: no implementados. | Diferida | H §10; BACKLOG | Necesidad concreta |
| D-SCN-1 | Scanner V3: PWA «Yo Te Invito Scanner»; short codes manuales (tickets 8 caracteres `shortTicketCode`; gastro `GastroDiscountClaim.shortCode` 6 caracteres); alcance por `ScannerAccount.parentProfileId`; scanner gastro sigue `ACTIVE`\|`APPROVED`. | Cerrada | `audits/V3_3_STAGE_3_SCANNER_V3_CLOSING.md` | — |
| D-SCN-2 | Scanner offline: snapshot, validación/sync local, conflictos; IndexedDB `ScannerOfflineDB`; formato QR de ticket `yti:v1:`; `TRANSFER_PENDING` rechazado en scanner; `WRONG_OCCURRENCE` en eventos multi-fecha. | Cerrada | `audits/V3_1_STAGE_6_*`, `V3_1_STAGE_7_*` | — |
| D-ACT-1 | **Cupones de Actividades (Etapa 7):** `ActivityCoupon` ≠ `GastroDiscount` (sin `GenericCoupon`); gestión ADMIN-only V1; claim 1 por `(couponId, email)`; QR `yti:activity-coupon:v1:<couponId>:<token>`; short code `XXX-XXX` con lookup solo en `ActivityCouponClaim`; scanner `EXCURSION_OPERATOR` operator-wide (`canScannerAccessActivityCoupon`); sin FK a `EventOccurrence`; fallback `ActivityCouponQrCard`. | Cerrada | `audits/V3_3_STAGE_7_ACTIVITY_COUPONS_*` | — |
| D-ACT-2 | Diferidos: custom QR Studio de Actividades, self-service/memberships de operador, scoping por ocurrencia/turno, reservas/cupos/multi-uso, consumo de crédito de cortesía en Actividades, notificaciones al operador. | Diferida | H §10 | — |

## 5. Tickets, eventos y transferencias

| ID | Decisión | Estado | Fuente | Reconsiderar si |
|---|---|---|---|---|
| D-TIC-1 | Transferencia de entradas **solo personal** (`TicketTransferOffer`, `TicketTransferEligibilityService`, QR nuevo al aceptar); marketplace `/reventa` y módulo API `resale` eliminados. | Cerrada | `audits/V3_1_STAGE_9_TICKET_TRANSFER_CLOSING.md`; E §10 | — |
| D-TIC-2 | Eventos multi-fecha (`EventOccurrence`, `occurrenceId` en checkout/cart); cambio de fecha (`TicketDateChangeRequest`, política en `tickets/TICKET_DATE_CHANGE_POLICY.md`). | Cerrada | `audits/V3_1_STAGE_7_*`, `V3_1_STAGE_8_*` | — |
| D-TIC-3 | Ticketera para usuarios/productoras deshabilitada en UI (`TICKETING_CREATION_ENABLED = false`, **verificado en código**); queda el flujo publicitario. Reactivación depende de nueva pasarela (no definida). | Cerrada (verificado) | `apps/web/lib/producer/ticketing-config.ts`; `dev/Yo_Te_Invito_Checklist_Unificada_Depurada.md` | Definición de proveedor de pagos |

## 6. Acuerdos comerciales, liquidaciones, ledger, métricas

| ID | Decisión | Estado | Fuente | Reconsiderar si |
|---|---|---|---|---|
| D-LIQ-1 | **Modelo (Etapa 9):** uso validado → `BenefitCommercialAgreement` histórico → `BenefitSettlement` mensual (`periodKey` YYYY-MM, zona AR) → allocation CASH o BARTER por validación (`@@unique([validationSource, validationId])`). **Sin** pasarela, **sin** API bancaria, **sin** facturación fiscal. | Cerrada | `audits/V3_3_STAGE_9_SETTLEMENTS_*`; H §6 | — |
| D-LIQ-2 | CASH ≠ BARTER (magnitudes separadas; nunca sumar cash recibido + crédito comercial como «cobrado»). `CLOSED ≠ PAID`: cerrar congela usos, los transfers CASH siguen. Transfers manuales (`BenefitSettlementTransfer`). | Cerrada | H §6 | — |
| D-LIQ-3 | Dinero: `BigInt` en centavos (Prisma), `string` en API, `bigint` en backend, `Decimal` para `barterMultiplier`, redondeo half-up; tests > Int32. Agreements inmutables (cambiar tarifa = cerrar + crear); snapshot en allocation. | Cerrada | H §6 | — |
| D-LIQ-4 | **Ledger de canje:** `CourtesyCreditLedgerEntry` append-only; saldo = `SUM(entries)`; BARTER → `CREDIT_FROM_SETTLEMENT` exactamente una vez (`sourceAllocationId @unique`); funding de cortesía Gastro solo ADMIN (`1 campaña financiada → 1 DEBIT_COURTESY`, `sourceCourtesyCampaignId @unique`). | Cerrada | H §6 | — |
| D-LIQ-5 | **Cortesía financiada = uso operativo, no facturable** (sin allocation, sin CASH/BARTER, sin crédito nuevo); no financiada = facturable. Regla única `resolveGastroValidationSettlementEligibility`. Reversa de `DEBIT_COURTESY` al cancelar: diferida. | Cerrada / reversa Diferida | `audits/V3_3_G8_11_COURTESY_ACCOUNTING_CLOSING.md` | — |
| D-LIQ-6 | **Acuerdos por descuento (G10):** `gastroDiscountId` en `BenefitCommercialAgreement` (filas legacy por perfil solo históricas/read-only); todo camino a ACTIVE exige contrato CURRENT del descuento; financiada sin contrato prohibida; pago CASH exacto por descuento (`gastroDiscountId` obligatorio en transfers GASTRO); CANJE = allocation BARTER (no existe «pago CANJE»); nunca se prorratea un pago sin descuento. D-G10-1…10 cerradas. | Cerrada | `audits/V3_3_G10_*`; H §0 | — |
| D-LIQ-7 | **Release G10 atómico:** A+B+C+D juntos, sin despliegue parcial; rollback de código solo antes del backfill `--confirm`; después, solo forward-fix. | Cerrada (desplegado según operador 2026-11-02) | `audits/V3_3_G10_CLOSING.md`; `runbooks/V3_3_G10_PRODUCTION_DEPLOY.md` | — |
| D-LIQ-8 | Reporting económico read-only (mensual, partners, integridad, auditoría de liquidación); resumen por descuento con `GastroDiscountEconomicSummaryService` único (ADMIN completo / GASTRO redactado); `EXACT` vs `SETTLEMENT_LEVEL`/`PARTNER_LEVEL_LEGACY`; integridad con códigos como `DISCOUNT_CASH_OVERPAYMENT`; vistas por local (`GastroProfileView`). | Cerrada | `audits/V3_3_G10_C_*`; `…_G12_1_*` | — |
| D-LIQ-9 | Diferidos: upload privado de comprobantes (`proofUrl` preparado; GCS público no apto), export CSV, portal de partner, auto-refund, ajuste por validación tardía en settlement CLOSED. | Diferida | H §6; BACKLOG | — |

## 7. Marketing y comunicaciones

| ID | Decisión | Estado | Fuente | Reconsiderar si |
|---|---|---|---|---|
| D-MKT-1 | Transaccional ≠ marketing. Consentimiento `UserMarketingPreference` (EMAIL y WhatsApp independientes; sin fila = no elegible; sin opt-in por defecto ni backfill). Baja por token 64 hex (`GET` solo lectura, `POST` idempotente; `/baja-promos?token=…`). | Cerrada | `audits/V3_3_STAGE_8_CAMPAIGNS_*`; H §8 | — |
| D-MKT-2 | Campañas `AdminCampaign`/`AdminCampaignDelivery`; cola BullMQ `campaign-emails` separada de `emails`; el worker revalida consentimiento/usuario/contenido/cancelación; sin tracking. | Cerrada | ídem | — |
| D-MKT-3 | WhatsApp: provider-ready, **NOT CONFIGURED** (`canSendWhatsAppCampaign()` → false). Digest operativo de vencidos (cron 08:20 `America/Argentina/Buenos_Aires`, flag `ADMIN_EXPIRED_BENEFITS_DIGEST_CRON_ENABLED`) no requiere opt-in. | Cerrada / WhatsApp Diferida | H §8 | Selección de proveedor |
| D-MKT-4 | Notificaciones del portal: in-app + PUSH (VAPID opcional); alertas por seguidores/intereses con throttling `SMART_ALERTS_MAX_PER_USER_HOUR`. | Cerrada | `user/USER_PORTAL.md` | — |
| D-MKT-5 | **Rol `MARKETING` (M1, 2026-12-02):** rol global exclusivamente interno de Yo Te Invito, sin membership. Lo crea, asigna, edita, desactiva y revoca solo ADMIN, dentro de su tenant (derivado de `User.tenantId` cargado desde DB, nunca de body/query). Portal independiente `/marketing`; sin acceso administrativo general, contable ni económico; ningún otro rol accede a las herramientas de Marketing. No se asigna desde el registro público ni desde `PATCH /admin/users/:id/role` (`MARKETING` fuera de `adminRoleSchema`). | Aprobada (M1); **ampliada por D-MKT-8** (ADMIN accede a Marketing; cuentas solo nuevas) | M1 prompt; `docs/audits/` M1 | — |
| D-MKT-6 | **Aprovisionamiento M1 (opción A):** clave temporal aleatoria generada en servidor, mostrada una sola vez al ADMIN y guardada solo como hash; la cuenta nace sin `emailVerified` y el usuario verifica por el flujo actual (sin reutilizar el bypass de Scanner). Sin cambio de clave forzado (limitación conocida; evaluar `passwordChangeRequiredAt` o invitación por token en etapa posterior). Revocación: rol → `USER` + `sessionsRevokedAt`; efectiva en la siguiente request porque el guard recarga rol/estado desde DB. `RolesGuard` no se modifica (fail-open sin metadata): los endpoints de Marketing usan guard propio con denegación por defecto. | Aprobada (M1); **sustituida en parte por D-MKT-8** (verificación de email, contraseñas y revocación) | ídem | Invitación por token / cambio de clave forzado |
| D-MKT-7 | **Migración `20261202120000_marketing_role`:** aditiva (`Role.MARKETING` + 5 `AuditAction` `MARKETING_*`), SQL generado con `migrate diff` sin DB; nunca `migrate dev` (la migración local fantasma `20260324103000_referrer_self_onboarding_fields` provoca drift). Aplicación solo con autorización expresa. | Aprobada (M1) | ídem | — |
| D-MKT-8 | **Cuentas de staff MARKETING (M1-S3, 2026-12-02; sustituye propuestas previas):** (1) MARKETING es una cuenta de **staff interno independiente** de la cuenta personal del empleado (este puede registrarse como usuario público aparte); modelo conceptual = cuentas Scanner: login por **username propio**, `email` null. (2) Solo **cuentas nuevas**; nunca se convierte un usuario existente. (3) Solo ADMIN crea, administra, suspende, reactiva, revoca y elimina; ADMIN **establece y restablece** la contraseña (no hay clave temporal por email ni cambio autónomo: `POST /me/account/change-password` devuelve 403 a MARKETING). (4) ADMIN habilita el acceso **sin SMTP**; la habilitación es administrativa y **no prueba titularidad de un email**. (5) La revocación **no** convierte la cuenta en `USER`: la cuenta de staff conserva su identidad y queda sin acceso efectivo. (6) MARKETING no es consumidor ni contacto comercial: excluido de reclamos, compras, cupones, campañas y del futuro CRM. (7) `MarketingGuard` admite **MARKETING y ADMIN** (ADMIN con acceso completo a Marketing dentro de su tenant); los endpoints de gestión de empleados son solo ADMIN; los demás roles quedan excluidos. | Aprobada (M1-S3) | M1-S3 prompt; `audits/M1_S3_MARKETING_STAFF_ACCOUNTS.md` | — |

## 8. Pagos y Getnet

| ID | Decisión | Estado | Fuente | Reconsiderar si |
|---|---|---|---|---|
| D-PAG-1 | Pago demo (`DEMO`, `demo-confirm`) coexiste y no se elimina. Fulfillment único e idempotente (`OrderFulfillmentService`) invocado por webhook/reconciliación/admin manual. | Cerrada | `payments/GETNET_CLOSING_AUDIT.md`; E §0 | — |
| D-PAG-2 | Getnet Web Checkout **Redirect** (V1): `redirect_url`; iFrame/Lightbox fuera de V1; el estado llega en `payment.result.status` (`Authorized` → aprobado); lookup por `payment_intent_id`/`order_id`; webhook con Basic Auth. | Cerrada (código) | `payments/GETNET_WEBHOOK.md`; `payments/GETNET_WEBCHECKOUT_REDIRECT_CLOSING.md` | — |
| D-PAG-3 | **Contradicción documentada:** `Checklist_Unificada_Depurada`, `AI_ENTRYPOINT` y `CONTEXT_PENDIENTES` indican «Getnet se elimina/abandonado como implementación activa; nueva pasarela TBD»; los documentos de `payments/` describen Getnet integrado con pendientes de deploy y re-prueba. No existe evidencia local para afirmar cuál rige en producción. | **NV** | ver fuentes; `roadmap/STATUS.md` | Confirmación del operador |
| D-PAG-4 | Antifraude Getnet (`Denied`/`Anti-fraud rule achieved`) en operaciones nuevas: escalar con soporte Getnet; separado del recovery histórico. | Cerrada (criterio) | `audits/GETNET_*`; BACKLOG | — |

## 9. Legales, emails y almacenamiento

| ID | Decisión | Estado | Fuente | Reconsiderar si |
|---|---|---|---|---|
| D-LEG-1 | Legales administrables (`/admin/legales`, público `/legal/[slug]`, aceptación `/me/legal/*`: `SIGNUP` tras crear usuario, `CHECKOUT` en carrito). El contenido legal no se modifica desde ingeniería. | Cerrada (módulo) | `legal/LEGAL_ADMIN_MODULE.md`; E §10 | — |
| D-LEG-2 | El registro comercial exige tener publicados `producer_terms`, `gastro_terms`, `hotel_terms`, `referrer_terms` (DRAFT bloquea con `canProceed=false`). En producción hubo **bootstrap temporal** (2026-05) que debe reemplazarse por contenido aprobado. No marcar la redacción legal como cerrada hasta publicar contenido real. | Cerrada / pendiente de contenido | E «Legal Admin»; BACKLOG | Publicación de contenido aprobado |
| D-EML-1 | Emails transaccionales por SMTP DonWeb vía cola BullMQ `emails` (Redis); catálogo de plantillas en `docs/emails/`; avisos «revisá el spam» post-registro y post-QR. | Cerrada | `emails/EMAILS_ARCHITECTURE.md` | — |
| D-STO-1 | Storage en GCS: bucket privado `yti-prod-storage` y público `yti-prod-public-assets`; uploads vía `POST /uploads/public-image` con scope/entityId; HTTPS obligatorio; sin data URLs en avatar. Comprobantes: no en bucket público. | Cerrada | `deploy/GCS_STORAGE_STRATEGY.md`; E §8 | — |
| D-STO-2 | Avatar de usuario en `User.preferences.avatarUrl` (sin migración); GCS scope `user`. | Cerrada | `audits/V3_3_STAGE_2_USER_AVATAR_CLOSING.md` | — |

## 10. Base de datos y migraciones

| ID | Decisión | Estado | Fuente | Reconsiderar si |
|---|---|---|---|---|
| D-DB-1 | Producción solo con `npx prisma migrate deploy`; local con `pnpm db:migrate`. Antes de deploy: backup GCS, `shared` build antes de la API, STOP si `migrate status` muestra migraciones no esperadas. | Cerrada | H §4; runbooks | — |
| D-DB-2 | Preferencia por migraciones aditivas; las relajantes (p. ej. 115, quita único) sin backfill y con rollback de schema = forward-fix. | Cerrada | H §0, §4 | — |
| D-DB-3 | **Estado local verificado (2026-11-30):** `apps/api/prisma/migrations` = 116 directorios + `migration_lock.toml` (117 entradas); última `20261128150000_auth_refresh_sessions`. Estado en producción: **NV** (ver `roadmap/STATUS.md`). El Postgres local del operador registra `20260324103000_referrer_self_onboarding_fields`, ausente del repositorio: no resolver automáticamente. | Verificado localmente | filesystem; H §4 | — |
| D-DB-4 | Migraciones por hito (nombres): `…20260831120000_gastro_claim_short_code`, `…130000_user_scanner_username`, `…140000_gastro_discount_v3_lifecycle`, `…150000_gastro_discount_visual_template`, `…160000_activity_coupon_domain`, `…170000_activity_coupon_claimed_notification`, `…180000_user_marketing_preference`, `…190000_admin_campaign_domain`, `…200000_admin_operational_digest_log`, `20260901120000…200000` (liquidaciones), `20261022120000_gastro_content_gallery_urls`, `20261102120000_benefit_agreement_discount_scope`, `20261102150000_review_dispute_gastro_scope`, `20261102170000_event_gastro_promo_owner`, `20261128120000_gastro_claim_unlimited_requests`, `20261128150000_auth_refresh_sessions`. | Referencia | H §0, §4, §19 | — |

## 11. Producción e infraestructura

| ID | Decisión | Estado | Fuente | Reconsiderar si |
|---|---|---|---|---|
| D-PRD-1 | VPS Ubuntu (DonWeb) con servicios systemd `yti-web` (:3000), `yti-api` (:3001), `yti-scanner` (:3002) tras Nginx; dominios `yoteinvito.club`, `api.` y `scanner.`; Postgres y Redis en el VPS; proyecto GCP para storage/Maps/backups. | Cerrada (documentada; **NV** estado actual) | `deploy/DONWEB_PRODUCTION_RUNBOOK.md`; `context/PROJECT_CONTEXT.md` | — |
| D-PRD-2 | Hardening base (auditoría 2026-05-31): SSH solo por clave (root y password deshabilitados), secretos críticos rotados, `.env` con permisos 600, UFW base, `NODE_ENV=production`, `DEV_AUTH_ENABLED=false`. Detalles de acceso: ver runbook (no se replican aquí). | Cerrada (**NV** hoy) | `audits/PRODUCTION_SECURITY_HARDENING_AUDIT.md` | — |
| D-PRD-3 | Push/deploy los ejecuta el operador (clave SSH con passphrase); el agente no accede al VPS. | Cerrada | H «Deploy»; `rules/PROJECT_INVARIANTS.md` | — |
| D-PRD-4 | Dev local: Postgres Docker (`yo-te-invito-postgres`, `localhost:5433`), API :3001, web :3000, scanner :3002. | Cerrada | H §4; `guides/DEVELOPER_SCRIPTS_GUIDE.md` | — |
| D-PRD-5 | El repositorio del VPS (`/opt/yoteinvito`) sigue la rama `deploy` (upstream `origin/deploy`) desde 2026-11-30 (S5), en el mismo commit `5c854f9`; la rama histórica se conserva. El checkout no equivale a la versión desplegada (`deployed_verified` solo con confirmación del operador). Cambios futuros de commit: `fetch` + fast-forward al SHA autorizado, sin `pull`, `reset`, `rebase` ni `stash`. Reversión de la rama: con working tree limpio y HEAD = rama histórica (mismo SHA), `git switch feat/v1-s03-api-foundation` | Cerrada | `audits/INFRA_S5_PRODUCCION_A_DEPLOY.md`; runbook §26 | Se automatiza el despliegue o cambia el modelo de ramas |

## 12. Datos de desarrollo

| ID | Decisión | Estado | Fuente | Reconsiderar si |
|---|---|---|---|---|
| D-DEV-1 | Sin datos demo automáticos; smokes/E2E con credenciales explícitas; `db:cleanup-content` reemplaza el wipe masivo; `db:reset-dangerous` solo con `--confirm`; usuarios de smoke `*@smoke.yo-te-invito.test` con cleanup automático (`smoke:cleanup`). | Cerrada | E §9, §10; `guides/DEMO_REMOVAL.md` | — |

## 13. Git, ramas, evidencias y permisos (Infraestructura S1–S4, 2026-11-30)

| ID | Decisión | Estado | Fuente | Reconsiderar si |
|---|---|---|---|---|
| D-GIT-1 | Ramas permanentes `staging` (trabajo), `main` y `deploy`; GitHub las protege (sin borrado, force push ni merge commits); sin PR. Promoción solo por fast-forward y SHA, sin cambiar la rama activa; autorización expresa del usuario sobre el SHA completo para `main` y `deploy` | Cerrada | `PROJECT_INVARIANTS` S4, S8–S9 | Se adopta PR/CI obligatorio |
| D-GIT-2 | La publicación en `staging` la hace únicamente `.claude/scripts/git-guard.mjs push-staging <SHA>` (sin hook global; `git push` directo sigue en `ask`): falla cerrado, un solo refspec, sin tags, destino efectivo comprobado, evidencia obligatoria | Cerrada | `audits/INFRA_S4_SKILLS_PERMISOS_GIT.md` | Existe CI que publique |
| D-GIT-3 | La evidencia de validación vive en `.validation/<SHA>.json` (local, ignorada, sin commits adicionales) y se acepta solo si SHA, tree e identidad coinciden y no hay FAIL, pendientes ni omisiones obligatorias; `nx test` no cuenta | Cerrada | `docs/dev/EVIDENCIA_VALIDACION.md` | Hay un CI fiable que la sustituya |
| D-GIT-4 | Producción efectiva (`deployed_verified`, `vps_repo`) solo la registra Claude tras confirmación del operador; el rollback se basa en ella, nunca en `origin/deploy`. Las skills nunca despliegan ni acceden al VPS | Cerrada | `EVIDENCIA_VALIDACION.md` §3 | — |
| D-GIT-5 | Permisos: editar código/config (auth, schema, migraciones, `package.json`…) no pide permiso; ejecutar operaciones sensibles sí. `test:*`: 110 `allow` explícitos y 27 `ask` clasificados por contenido; `.env.example` legible con denegación enumerada de otros `.env*` | Cerrada | idem | Cambia el aislamiento de DB de desarrollo |
| D-GIT-6 | No usar patrones de permisos con sufijo `:*` (en Auto no casan y el clasificador aprueba); `ask`/`deny` explícitos son la única garantía en Auto | Cerrada | idem §2 F1 | La documentación oficial cambie |
