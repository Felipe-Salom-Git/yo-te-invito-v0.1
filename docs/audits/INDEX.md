# Índice de auditorías e informes de cierre

Localizador de `docs/audits/` (190 archivos; las 189 auditorías previas se conservan sin mover). **Consulta bajo demanda; no es documento de lectura obligatoria.** Estado vigente: [`../roadmap/STATUS.md`](../roadmap/STATUS.md) · decisiones: [`../decisions/DECISIONS.md`](../decisions/DECISIONS.md).

Convención de nombres: `*_CLOSING` = cierre de etapa (resultado, tests, pendientes, deploy) · `*_AUDIT`/`*_DISCOVERY` = análisis previo · `*_QA*`/`*_SMOKE*`/`*_CHECKLIST` = verificación · `*_REGRESSION`/`*_RELEASE_READINESS` = preparación de release. Los títulos de abajo son los encabezados de cada archivo.

## Búsqueda rápida por tema

| Tema | Empezar por |
|---|---|
| Sesión segura, refresh, seguridad de auth | [V3_4_E3_2_SECURE_SESSION_REFRESH_CLOSING](./V3_4_E3_2_SECURE_SESSION_REFRESH_CLOSING.md), [V3_4_E3_2_AUTH_SESSION_AUDIT](./V3_4_E3_2_AUTH_SESSION_AUDIT.md), [V3_4_E3_2_SECURITY_PREDEPLOY_REVIEW](./V3_4_E3_2_SECURITY_PREDEPLOY_REVIEW.md), [V3_3_SCANNER_USERNAME_AUTH](./V3_3_SCANNER_USERNAME_AUTH.md) |
| Seguridad y estado de producción | [PRODUCTION_SECURITY_HARDENING_AUDIT](./PRODUCTION_SECURITY_HARDENING_AUDIT.md), [PREPRODUCTION_DEPLOY_AUDIT](./PREPRODUCTION_DEPLOY_AUDIT.md), [V3_3_G10_RELEASE_READINESS](./V3_3_G10_RELEASE_READINESS.md), runbook [`../runbooks/V3_3_G10_PRODUCTION_DEPLOY.md`](../runbooks/V3_3_G10_PRODUCTION_DEPLOY.md) |
| Marketing: rol MARKETING (M1) | [M1_S1_MARKETING_ROLE](./M1_S1_MARKETING_ROLE.md) |
| Marketing: guard y revocación (M1-S2) | [M1_S2_MARKETING_GUARD](./M1_S2_MARKETING_GUARD.md), [módulo](../modules/marketing-access.md) |
| Marketing: cuentas de staff y separación consumidor (M1-S3) | [M1_S3_MARKETING_STAFF_ACCOUNTS](./M1_S3_MARKETING_STAFF_ACCOUNTS.md) |
| Marketing: portal `/marketing` (M1-S4) | [M1_S4_MARKETING_PORTAL](./M1_S4_MARKETING_PORTAL.md), [módulo](../modules/marketing-portal.md) |
| Marketing M1 — cierre, auditoría integral y QA de staging | [M1_CIERRE](./M1_CIERRE.md), [M1_AUDITORIA_INTEGRAL](./M1_AUDITORIA_INTEGRAL.md), [M1_QA_STAGING_CHECKLIST](./M1_QA_STAGING_CHECKLIST.md) |
| Marketing M1.1 — hardening de staff y plan de defensa en profundidad de auth | [M1_1_HARDENING_CIERRE](./M1_1_HARDENING_CIERRE.md), [M1_1_S4_AUTH_DEFENSA_PROFUNDIDAD_PLAN](./M1_1_S4_AUTH_DEFENSA_PROFUNDIDAD_PLAN.md) |
| Hotfix: registro tradicional de consumidores bloqueado en «Tus datos» (HOTFIX-01) | [HOTFIX_01_REGISTRO_CONSUMIDOR](./HOTFIX_01_REGISTRO_CONSUMIDOR.md) |
| Marketing M3 — registro de consumidores, Completá tu perfil y captación de contactos (plan, cierre y QA de integración) | [M3_S1_PLAN](./M3_S1_PLAN.md), [M3_CIERRE](./M3_CIERRE.md), [M3_QA_STAGING_CHECKLIST](./M3_QA_STAGING_CHECKLIST.md), [módulo](../modules/consumer-profile.md) |
| Marketing M4 — CRM, contactos y segmentación (plan, cierre y QA de integración/rendimiento) | [M4_S1_PLAN](./M4_S1_PLAN.md), [M4_CIERRE](./M4_CIERRE.md), [M4_QA_STAGING_CHECKLIST](./M4_QA_STAGING_CHECKLIST.md), [módulo](../modules/marketing-contacts.md) |
| Marketing M8 — Auditoría integral con Docker local (plan, matriz, migraciones, respaldo, rendimiento, hallazgos, checklist de producción y cierre con dictámenes) | [M8_S1_PLAN](./M8_S1_PLAN.md), [M8_CIERRE](./M8_CIERRE.md), [M8_QA_MATRIX](./M8_QA_MATRIX.md), [M8_INFORME_MIGRACIONES](./M8_INFORME_MIGRACIONES.md), [M8_INFORME_RESPALDO](./M8_INFORME_RESPALDO.md), [M8_INFORME_RENDIMIENTO](./M8_INFORME_RENDIMIENTO.md), [M8_HALLAZGOS](./M8_HALLAZGOS.md), [M8_CHECKLIST_PRODUCCION](./M8_CHECKLIST_PRODUCCION.md), [M9_HANDOFF](../context/M9_HANDOFF.md) |
| Marketing M7 — Métricas y análisis (plan, cierre y QA de integración) | [M7_S1_PLAN](./M7_S1_PLAN.md), [M7_CIERRE](./M7_CIERRE.md), [M7_QA_STAGING_CHECKLIST](./M7_QA_STAGING_CHECKLIST.md), [módulo](../modules/marketing-analytics.md), [handoff M8](../context/M8_HANDOFF.md) |
| Marketing M5.3 — Integración comercial de contactos externos (plan, cierre y QA de integración) | [M5_3_S1_PLAN](./M5_3_S1_PLAN.md), [M5_3_CIERRE](./M5_3_CIERRE.md), [M5_3_QA_STAGING_CHECKLIST](./M5_3_QA_STAGING_CHECKLIST.md), [módulo](../modules/marketing-external-integration.md), [handoff M6](../context/M6_HANDOFF.md) |
| Marketing M5.2 — Captación y contactos externos (plan, cierre y QA de integración) | [M5_2_S1_PLAN](./M5_2_S1_PLAN.md), [M5_2_CIERRE](./M5_2_CIERRE.md), [M5_2_QA_STAGING_CHECKLIST](./M5_2_QA_STAGING_CHECKLIST.md), [contactos externos](../modules/marketing-external-contacts.md), [doble opt-in](../modules/double-opt-in.md), [portal](../modules/marketing-captation-portal.md), [handoff M5.3](../context/M5_3_HANDOFF.md) |
| Marketing M5.1 — Portal visual de campañas Email (plan, cierre y QA de navegador) | [M5_1_S1_PLAN](./M5_1_S1_PLAN.md), [M5_1_CIERRE](./M5_1_CIERRE.md), [M5_1_QA_STAGING_CHECKLIST](./M5_1_QA_STAGING_CHECKLIST.md), [módulo](../modules/marketing-campaigns-portal.md), [handoff M5.2](../context/M5_2_HANDOFF.md) |
| Marketing M5 — Campañas Email (plan, cierre y QA de integración) | [M5_S1_PLAN](./M5_S1_PLAN.md), [M5_CIERRE](./M5_CIERRE.md), [M5_QA_STAGING_CHECKLIST](./M5_QA_STAGING_CHECKLIST.md), [módulo](../modules/marketing-campaigns.md), [limitador](../modules/rate-limiter.md), [handoff M5.1](../context/M5_1_HANDOFF.md) |
| Marketing M2.1 — libro centralizado de consentimientos (plan, cierre y QA de integración) | [M2_1_S1_PLAN_CONSENTIMIENTOS](./M2_1_S1_PLAN_CONSENTIMIENTOS.md), [M2_1_CIERRE](./M2_1_CIERRE.md), [M2_1_QA_STAGING_CHECKLIST](./M2_1_QA_STAGING_CHECKLIST.md) |
| Marketing M2 — base centralizada de contactos (plan, cierre y QA de integración) | [M2_S1_PLAN_CONTACTOS](./M2_S1_PLAN_CONTACTOS.md), [M2_CIERRE](./M2_CIERRE.md), [M2_QA_STAGING_CHECKLIST](./M2_QA_STAGING_CHECKLIST.md) |
| Gastro multi-local | [V3_3_STAGE_4_GASTRO_MULTI_LOCAL_ARCHITECTURE](./V3_3_STAGE_4_GASTRO_MULTI_LOCAL_ARCHITECTURE.md), [V3_3_STAGE_4_GASTRO_MULTI_LOCAL_CLOSING](./V3_3_STAGE_4_GASTRO_MULTI_LOCAL_CLOSING.md) |
| Lifecycle de descuentos | [V3_3_STAGE_5_GASTRO_DISCOUNTS_AUDIT](./V3_3_STAGE_5_GASTRO_DISCOUNTS_AUDIT.md), [V3_3_STAGE_5_GASTRO_DISCOUNTS_CLOSING](./V3_3_STAGE_5_GASTRO_DISCOUNTS_CLOSING.md) |
| QR Studio | [V3_3_STAGE_6_QR_STUDIO_AUDIT](./V3_3_STAGE_6_QR_STUDIO_AUDIT.md), [V3_3_STAGE_6_QR_STUDIO_CLOSING](./V3_3_STAGE_6_QR_STUDIO_CLOSING.md) |
| Scanner | [V3_3_STAGE_3_SCANNER_V3_CLOSING](./V3_3_STAGE_3_SCANNER_V3_CLOSING.md), [V3_1_STAGE_5_CLOSING](./V3_1_STAGE_5_CLOSING.md), [V3_1_STAGE_6_SCANNER_OFFLINE_CLOSING](./V3_1_STAGE_6_SCANNER_OFFLINE_CLOSING.md) |
| Cupones y actividades | [V3_3_STAGE_7_ACTIVITY_COUPONS_AUDIT](./V3_3_STAGE_7_ACTIVITY_COUPONS_AUDIT.md), [V3_3_STAGE_7_ACTIVITY_COUPONS_CLOSING](./V3_3_STAGE_7_ACTIVITY_COUPONS_CLOSING.md) |
| Cortesías | [V3_3_G8_COURTESY_DISCOVERY](./V3_3_G8_COURTESY_DISCOVERY.md), [V3_3_G8_COURTESIES_CLOSING](./V3_3_G8_COURTESIES_CLOSING.md), [V3_3_G8_11_COURTESY_ACCOUNTING_CLOSING](./V3_3_G8_11_COURTESY_ACCOUNTING_CLOSING.md) |
| Acuerdos, liquidaciones, ledger, métricas económicas | [V3_3_STAGE_9_SETTLEMENTS_AUDIT](./V3_3_STAGE_9_SETTLEMENTS_AUDIT.md), [V3_3_STAGE_9_SETTLEMENTS_CLOSING](./V3_3_STAGE_9_SETTLEMENTS_CLOSING.md), [V3_3_G10_CLOSING](./V3_3_G10_CLOSING.md), [V3_3_G10_C_DISCOUNT_ECONOMIC_SUMMARY_CLOSING](./V3_3_G10_C_DISCOUNT_ECONOMIC_SUMMARY_CLOSING.md) |
| Marketing y campañas | [V3_3_STAGE_8_CAMPAIGNS_AUDIT](./V3_3_STAGE_8_CAMPAIGNS_AUDIT.md), [V3_3_STAGE_8_CAMPAIGNS_CLOSING](./V3_3_STAGE_8_CAMPAIGNS_CLOSING.md) |
| Getnet / pagos | [GETNET_PAYMENTS_AUDIT en `payments/`](../payments/GETNET_PAYMENTS_AUDIT.md), [GETNET_CHANGE_COMPARISON_AUDIT](./GETNET_CHANGE_COMPARISON_AUDIT.md), [GETNET_WEBHOOK_PERIOD_CHANGE_AUDIT](./GETNET_WEBHOOK_PERIOD_CHANGE_AUDIT.md) |
| Mapas y GEO | [GEO_MAPS_STAGE_CLOSING](./GEO_MAPS_STAGE_CLOSING.md), [MAPS_LOCATION_AUDIT](./MAPS_LOCATION_AUDIT.md), [V3_4_E2_GASTRO_MAP_CLOSING](./V3_4_E2_GASTRO_MAP_CLOSING.md) |
| Caché y PWA | [V3_4_E3_CACHE_PWA_UPDATES_CLOSING](./V3_4_E3_CACHE_PWA_UPDATES_CLOSING.md), [V3_2_HOTFIX_PUBLIC_CACHE_CLOSING](./V3_2_HOTFIX_PUBLIC_CACHE_CLOSING.md) |
| Legales | [LEGAL_*](./) y [`../legal/LEGAL_ADMIN_MODULE.md`](../legal/LEGAL_ADMIN_MODULE.md) |
| QA pendiente | [V3_3_G10_MANUAL_QA_CHECKLIST](./V3_3_G10_MANUAL_QA_CHECKLIST.md), [V3_3_G8_MANUAL_QA_CHECKLIST](./V3_3_G8_MANUAL_QA_CHECKLIST.md), [V3_2_QA_CLOSING](./V3_2_QA_CLOSING.md) y la sección «Cierres» de cada etapa V3.4 |

## Listado por etapa o dominio

### V3.4 (2026-11) (10)

- [V3_4_E1_GASTRO_QR_LIMITS_AUDIT](./V3_4_E1_GASTRO_QR_LIMITS_AUDIT.md) — V3.4 — Etapa 1 · Slice 1 — Auditoría de límites de QR gastronómicos
- [V3_4_E1_GASTRO_UNLIMITED_QR_CLOSING](./V3_4_E1_GASTRO_UNLIMITED_QR_CLOSING.md) — V3.4 — Etapa 1 — QR gastronómicos sin límite comercial — CIERRE
- [MAPA_UX_CIERRE](./MAPA_UX_CIERRE.md) — Mapa gastronómico (mejoras UX, S1–S5) — Cierre de etapa
- [MAPA_UX_AUDITORIA_ETAPA](./MAPA_UX_AUDITORIA_ETAPA.md) — Mapa gastronómico (mejoras UX) — Auditoría de etapa
- [MAPA_UX_S1_PORTADAS](./MAPA_UX_S1_PORTADAS.md) — Mapa gastronómico (mejoras UX) — Slice 1 — Portadas de locales
- [MAPA_UX_S2_MARCADOR](./MAPA_UX_S2_MARCADOR.md) — Mapa gastronómico (mejoras UX) — Slice 2 — Marcador personalizado
- [MAPA_UX_S3_SELECCION](./MAPA_UX_S3_SELECCION.md) — Mapa gastronómico (mejoras UX) — Slice 3 — Selección y scroll automático
- [MAPA_UX_S4_AVISO_LAYOUT](./MAPA_UX_S4_AVISO_LAYOUT.md) — Mapa gastronómico (mejoras UX) — Slice 4 — Aviso de locales sin ubicación y layout responsive
- [MAPA_UX_S5_MODOS](./MAPA_UX_S5_MODOS.md) — Mapa gastronómico (mejoras UX) — Slice 5 — Modos de visualización (normal, expandido, pantalla completa)
- [V3_4_E2_GASTRO_MAP_CLOSING](./V3_4_E2_GASTRO_MAP_CLOSING.md) — V3.4 — Etapa 2 — Mapa gastronómico interactivo con pins personalizados — CIERRE
- [V3_4_E2_GASTRO_MAP_DISCOVERY](./V3_4_E2_GASTRO_MAP_DISCOVERY.md) — V3.4 — Etapa 2 — Slice 1 — Discovery y contrato público del mapa gastronómico
- [V3_4_E3_1_GASTRO_PUBLIC_CACHE_HOTFIX](./V3_4_E3_1_GASTRO_PUBLIC_CACHE_HOTFIX.md) — V3.4 — Hotfix E3.1 — Locales gastronómicos ausentes / caché público — CIERRE
- [V3_4_E3_2_AUTH_SESSION_AUDIT](./V3_4_E3_2_AUTH_SESSION_AUDIT.md) — V3.4 — E3.2 — Slice 1: Auditoría integral de autenticación y diseño de renovación segura
- [V3_4_E3_2_SECURE_SESSION_REFRESH_CLOSING](./V3_4_E3_2_SECURE_SESSION_REFRESH_CLOSING.md) — V3.4 — Etapa 3.2: Renovación Segura del Token y Continuidad de Sesión (Cierre)
- [V3_4_E3_2_SECURITY_PREDEPLOY_REVIEW](./V3_4_E3_2_SECURITY_PREDEPLOY_REVIEW.md) — YO TE INVITO — V3.4 E3.2
- [V3_4_E3_CACHE_PWA_AUDIT](./V3_4_E3_CACHE_PWA_AUDIT.md) — V3.4 — Etapa 3 — Slice 1 — Auditoría de caché, PWA y actualizaciones
- [V3_4_E3_CACHE_PWA_UPDATES_CLOSING](./V3_4_E3_CACHE_PWA_UPDATES_CLOSING.md) — V3.4 — Etapa 3 — Caché, actualizaciones PWA y experiencia de instalación — CIERRE

### V3.3 — Expansión Gastro y liquidaciones G1–G12 (35)

- [V3_3_G10_A_DISCOUNT_AGREEMENTS_CLOSING](./V3_3_G10_A_DISCOUNT_AGREEMENTS_CLOSING.md) — V3.3 G10.A — Schema + agreements por descuento + backfill (cierre)
- [V3_3_G10_B_DISCOUNT_AGREEMENT_APPROVAL_UI_CLOSING](./V3_3_G10_B_DISCOUNT_AGREEMENT_APPROVAL_UI_CLOSING.md) — V3.3 G10.B — Approval + UI de contrato por descuento (cierre)
- [V3_3_G10_CLOSING](./V3_3_G10_CLOSING.md) — V3.3 G10 — Contrato, liquidación y pagos por descuento (cierre)
- [V3_3_G10_C_DISCOUNT_ECONOMIC_SUMMARY_CLOSING](./V3_3_G10_C_DISCOUNT_ECONOMIC_SUMMARY_CLOSING.md) — V3.3 G10.C — Resumen económico por descuento (cierre)
- [V3_3_G10_DISCOUNT_COMMERCIAL_ACCOUNTING_DISCOVERY](./V3_3_G10_DISCOUNT_COMMERCIAL_ACCOUNTING_DISCOVERY.md) — V3.3 G10.0 — Discovery: contratos, liquidaciones y pagos por descuento
- [V3_3_G10_D_EXACT_DISCOUNT_PAYMENTS_CLOSING](./V3_3_G10_D_EXACT_DISCOUNT_PAYMENTS_CLOSING.md) — V3.3 G10.D — Pagos exactos CASH / CANJE por descuento (cierre)
- [V3_3_G10_E2_REGRESSION](./V3_3_G10_E2_REGRESSION.md) — V3.3 G10.E2 — Regresión global G10 (A + B + C + D + E1)
- [V3_3_G10_E3_DB_REHEARSAL](./V3_3_G10_E3_DB_REHEARSAL.md) — V3.3 G10.E3 — DB integration + ensayo de release (PostgreSQL local)
- [V3_3_G10_MANUAL_QA_CHECKLIST](./V3_3_G10_MANUAL_QA_CHECKLIST.md) — V3.3 G10 — Checklist de QA manual (post-deploy)
- [V3_3_G10_RELEASE_READINESS](./V3_3_G10_RELEASE_READINESS.md) — V3.3 G10 — Release readiness
- [V3_3_G11_VISUAL_UX_CLOSING](./V3_3_G11_VISUAL_UX_CLOSING.md) — V3.3 — G11 Visual / UX follow-ups after G10 (closing)
- [V3_3_G12_1_UX_REVIEWS_METRICS_CLOSING](./V3_3_G12_1_UX_REVIEWS_METRICS_CLOSING.md) — V3.3 — G12.1 QR loading UX, ficha mobile, denunciar valoraciones y vistas por local (closing)
- [V3_3_G12_2_GASTRO_PROMOTIONAL_EVENTS_CLOSING](./V3_3_G12_2_GASTRO_PROMOTIONAL_EVENTS_CLOSING.md) — V3.3 — G12.2 Eventos publicitarios creados por locales gastro (closing)
- [V3_3_G12_4_EVENT_LOCATION_PICKER_CLOSING](./V3_3_G12_4_EVENT_LOCATION_PICKER_CLOSING.md) — V3.3 — G12.4 Selector moderno de ubicación para eventos (closing)
- [V3_3_G4_ANALYTICS_DISCOVERY](./V3_3_G4_ANALYTICS_DISCOVERY.md) — V3.3 G4.1 — Analytics discovery (Gastro)
- [V3_3_G7_10_QA_FIXES_CLOSING](./V3_3_G7_10_QA_FIXES_CLOSING.md) — V3.3 G7.10 — QA fixes + onboarding refinement (closing)
- [V3_3_G7_11_POST_QA_FIXES_CLOSING](./V3_3_G7_11_POST_QA_FIXES_CLOSING.md) — V3.3 G7.11 — Post-QA fixes / UX Gastronomía (closing)
- [V3_3_G7_12_SETTLEMENT_OPERATIONS_CLOSING](./V3_3_G7_12_SETTLEMENT_OPERATIONS_CLOSING.md) — V3.3 G7.12 — Operación completa de Liquidaciones (closing)
- [V3_3_G7_12_SETTLEMENT_OPERATIONS_DISCOVERY](./V3_3_G7_12_SETTLEMENT_OPERATIONS_DISCOVERY.md) — V3.3 G7.12.0 — Discovery operativo de Liquidaciones
- [V3_3_G7_BUILD_STATUS](./V3_3_G7_BUILD_STATUS.md) — V3.3 G7.8 — Build status
- [V3_3_G7_DB_INTEGRATION_STATUS](./V3_3_G7_DB_INTEGRATION_STATUS.md) — V3.3 G7.2 / Release readiness — DB integration status
- [V3_3_G7_MANUAL_QA_CHECKLIST](./V3_3_G7_MANUAL_QA_CHECKLIST.md) — V3.3 G7.3–G7.7 — Manual QA checklist (Gastro expansion)
- [V3_3_G7_SETTLEMENT_UNIQUE_REVIEW](./V3_3_G7_SETTLEMENT_UNIQUE_REVIEW.md) — V3.3 G7.1 — BenefitSettlement unique constraint review
- [V3_3_G8_11_COURTESY_ACCOUNTING_CLOSING](./V3_3_G8_11_COURTESY_ACCOUNTING_CLOSING.md) — V3.3 — G8.11 — Accounting de cortesías (cierre)
- [V3_3_G8_11_COURTESY_ACCOUNTING_DISCOVERY](./V3_3_G8_11_COURTESY_ACCOUNTING_DISCOVERY.md) — V3.3 — G8.11.0 — Accounting de cortesías (discovery / audit de trazabilidad)
- [V3_3_G8_1_G8_2_COURTESY_HARDENING_CLOSING](./V3_3_G8_1_G8_2_COURTESY_HARDENING_CLOSING.md) — V3.3 G8.1 + G8.2 — Hardening y lifecycle de cortesías (closing)
- [V3_3_G8_3_G8_4_COURTESY_APPROVAL_DELIVERY_CLOSING](./V3_3_G8_3_G8_4_COURTESY_APPROVAL_DELIVERY_CLOSING.md) — V3.3 — G8.3 + G8.4 — Aprobación de cortesías, gate de acuerdo comercial y entrega post-aprob…
- [V3_3_G8_5_G8_8_COURTESY_COUPON_EXPERIENCE_CLOSING](./V3_3_G8_5_G8_8_COURTESY_COUPON_EXPERIENCE_CLOSING.md) — V3.3 — G8.5 → G8.8 — Experiencia del cupón de cortesía (cierre)
- [V3_3_G8_9_G8_10_COURTESY_PORTAL_ADMIN_CLOSING](./V3_3_G8_9_G8_10_COURTESY_PORTAL_ADMIN_CLOSING.md) — V3.3 — G8.9 + G8.10 — Portal Gastro y Admin de cortesías (cierre)
- [V3_3_G8_COURTESIES_CLOSING](./V3_3_G8_COURTESIES_CLOSING.md) — V3.3 — G8 — Cortesías Gastro — Cierre completo
- [V3_3_G8_COURTESY_DISCOVERY](./V3_3_G8_COURTESY_DISCOVERY.md) — V3.3 G8.0 — Discovery de Cortesías Gastro
- [V3_3_G8_MANUAL_QA_CHECKLIST](./V3_3_G8_MANUAL_QA_CHECKLIST.md) — V3.3 — G8 — Checklist de QA manual
- [V3_3_G8_RELEASE_READINESS](./V3_3_G8_RELEASE_READINESS.md) — V3.3 — G8 — Release readiness
- [V3_3_G9_UX_CLOSING](./V3_3_G9_UX_CLOSING.md) — V3.3 G9 — Cierre UX final
- [V3_3_G9_UX_DISCOVERY](./V3_3_G9_UX_DISCOVERY.md) — V3.3 G9.0 — Discovery UX final

### V3.3 — Etapas 0–9 (funcional y operativa) (21)

- [V3_3_FUNCTIONAL_OPERATIONS_DISCOVERY_AUDIT](./V3_3_FUNCTIONAL_OPERATIONS_DISCOVERY_AUDIT.md) — V3.3 — Auditoría funcional y operativa (Discovery)
- [V3_3_GASTRO_EXPANSION_CLOSING](./V3_3_GASTRO_EXPANSION_CLOSING.md) — V3.3 — Expansión Gastronomía — CIERRE
- [V3_3_GASTRO_EXPANSION_DISCOVERY_AUDIT](./V3_3_GASTRO_EXPANSION_DISCOVERY_AUDIT.md) — V3.3 — Gastronomía Expansion Discovery Audit
- [V3_3_GASTRO_EXPANSION_RELEASE_READINESS](./V3_3_GASTRO_EXPANSION_RELEASE_READINESS.md) — RELEASE READINESS GASTRO V3.3
- [V3_3_SCANNER_USERNAME_AUTH](./V3_3_SCANNER_USERNAME_AUTH.md) — V3.3 — Scanner username authentication
- [V3_3_STAGE_1_PUBLIC_MOBILE_CLOSING](./V3_3_STAGE_1_PUBLIC_MOBILE_CLOSING.md) — V3.3 — Etapa 1: UX pública / mobile — cierre técnico
- [V3_3_STAGE_2_AVATAR_AUDIT](./V3_3_STAGE_2_AVATAR_AUDIT.md) — V3.3 — Etapa 2: Avatar de usuario — auditoría
- [V3_3_STAGE_2_USER_AVATAR_CLOSING](./V3_3_STAGE_2_USER_AVATAR_CLOSING.md) — V3.3 — Etapa 2: Perfil de usuario / Avatar — cierre técnico
- [V3_3_STAGE_3_SCANNER_V3_CLOSING](./V3_3_STAGE_3_SCANNER_V3_CLOSING.md) — V3.3 Etapa 3 — Scanner V3 — Cierre técnico
- [V3_3_STAGE_4_GASTRO_MULTI_LOCAL_ARCHITECTURE](./V3_3_STAGE_4_GASTRO_MULTI_LOCAL_ARCHITECTURE.md) — V3.3 — Etapa 4 — Arquitectura Gastro Multi-local
- [V3_3_STAGE_4_GASTRO_MULTI_LOCAL_CLOSING](./V3_3_STAGE_4_GASTRO_MULTI_LOCAL_CLOSING.md) — V3.3 — Etapa 4 — Cierre Gastro Multi-local
- [V3_3_STAGE_5_GASTRO_DISCOUNTS_AUDIT](./V3_3_STAGE_5_GASTRO_DISCOUNTS_AUDIT.md) — V3.3 — Etapa 5 — Auditoría Descuentos Gastro V3
- [V3_3_STAGE_5_GASTRO_DISCOUNTS_CLOSING](./V3_3_STAGE_5_GASTRO_DISCOUNTS_CLOSING.md) — V3.3 — Etapa 5 — Cierre técnico Descuentos Gastro V3
- [V3_3_STAGE_6_QR_STUDIO_AUDIT](./V3_3_STAGE_6_QR_STUDIO_AUDIT.md) — V3.3 — Etapa 6 — Auditoría QR Studio (Descuentos Gastro)
- [V3_3_STAGE_6_QR_STUDIO_CLOSING](./V3_3_STAGE_6_QR_STUDIO_CLOSING.md) — V3.3 — Etapa 6 — Cierre técnico QR Studio (Descuentos Gastro)
- [V3_3_STAGE_7_ACTIVITY_COUPONS_AUDIT](./V3_3_STAGE_7_ACTIVITY_COUPONS_AUDIT.md) — V3.3 — Etapa 7 — Auditoría Actividades + Cupones QR
- [V3_3_STAGE_7_ACTIVITY_COUPONS_CLOSING](./V3_3_STAGE_7_ACTIVITY_COUPONS_CLOSING.md) — V3.3 — Etapa 7 — Cierre técnico Actividades + Cupones QR
- [V3_3_STAGE_8_CAMPAIGNS_AUDIT](./V3_3_STAGE_8_CAMPAIGNS_AUDIT.md) — V3.3 — Etapa 8 — Auditoría Campañas Admin Email / WhatsApp
- [V3_3_STAGE_8_CAMPAIGNS_CLOSING](./V3_3_STAGE_8_CAMPAIGNS_CLOSING.md) — V3.3 — Etapa 8 — Cierre Campañas Admin Email / WhatsApp
- [V3_3_STAGE_9_SETTLEMENTS_AUDIT](./V3_3_STAGE_9_SETTLEMENTS_AUDIT.md) — V3.3 — Etapa 9 — Auditoría Liquidaciones, Transferencias y Canjes
- [V3_3_STAGE_9_SETTLEMENTS_CLOSING](./V3_3_STAGE_9_SETTLEMENTS_CLOSING.md) — V3.3 — Etapa 9 — Cierre Liquidaciones, Transferencias, Canjes y Reporting

### V3.2 — Mejoras visuales y hotfixes (14)

- [V3_2_HOTFIX_GASTRO_OVERNIGHT_HOURS_CLOSING](./V3_2_HOTFIX_GASTRO_OVERNIGHT_HOURS_CLOSING.md) — V3.2 Hotfix — Horarios gastro nocturnos (cierre)
- [V3_2_HOTFIX_PUBLIC_CACHE_CLOSING](./V3_2_HOTFIX_PUBLIC_CACHE_CLOSING.md) — V3.2 Hotfix — Caché anual en páginas públicas (cierre)
- [V3_2_QA_CLOSING](./V3_2_QA_CLOSING.md) — V3.2 — Cierre QA / documentación (Slice 11)
- [V3_2_SLICE_10_COMING_SOON_CLOSING](./V3_2_SLICE_10_COMING_SOON_CLOSING.md) — V3.2 Slice 10 — Categorías Próximamente + preview por rol (cierre + hotfix)
- [V3_2_SLICE_1_BANNERS_FOOTER_CLOSING](./V3_2_SLICE_1_BANNERS_FOOTER_CLOSING.md) — V3.2 Slice 1 — Banners, subcategorías y footer (cierre)
- [V3_2_SLICE_2_CONTENT_CARDS_CLOSING](./V3_2_SLICE_2_CONTENT_CARDS_CLOSING.md) — V3.2 Slice 2 — Cards públicas por vertical (cierre)
- [V3_2_SLICE_3_GASTRO_CARDS_CLOSING](./V3_2_SLICE_3_GASTRO_CARDS_CLOSING.md) — V3.2 Slice 3 — Cards gastronómicas / descuentos (cierre)
- [V3_2_SLICE_4_CITY_COMBOBOX_CLOSING](./V3_2_SLICE_4_CITY_COMBOBOX_CLOSING.md) — V3.2 Slice 4 — Selector de ciudad buscable (cierre)
- [V3_2_SLICE_5_SEARCH_SUGGESTIONS_CLOSING](./V3_2_SLICE_5_SEARCH_SUGGESTIONS_CLOSING.md) — V3.2 Slice 5 — Búsqueda predictiva Explore (cierre)
- [V3_2_SLICE_6_REVIEWS_FACES_CLOSING](./V3_2_SLICE_6_REVIEWS_FACES_CLOSING.md) — V3.2 Slice 6 — Valoraciones con caritas (cierre)
- [V3_2_SLICE_7_MINI_MAP_CLOSING](./V3_2_SLICE_7_MINI_MAP_CLOSING.md) — V3.2 Slice 7 — Mini mapa lazy (cierre)
- [V3_2_SLICE_8_ADMIN_PENDING_CLOSING](./V3_2_SLICE_8_ADMIN_PENDING_CLOSING.md) — V3.2 Slice 8 — Admin pendientes consolidados (cierre)
- [V3_2_SLICE_9_GASTRO_BANNER_DISCOUNTS_CLOSING](./V3_2_SLICE_9_GASTRO_BANNER_DISCOUNTS_CLOSING.md) — V3.2 Slice 9 — Banner gastro + descuentos (cierre)
- [V3_2_VISUAL_DISCOVERY_AUDIT](./V3_2_VISUAL_DISCOVERY_AUDIT.md) — V3.2 — Auditoría técnica y matriz visual (Slice 0)

### V3.1 — Mejoras cliente (etapas 0–16) (83)

- [V3_1_FUNCTIONAL_AUDIT](./V3_1_FUNCTIONAL_AUDIT.md) — V3.1 Functional Audit — Mejoras cliente
- [V3_1_HOTFIX_ADMIN_GASTRO_DISCOVERY_SMOKE](./V3_1_HOTFIX_ADMIN_GASTRO_DISCOVERY_SMOKE.md) — V3.1 Hotfix — Admin Gastro Public Discovery Smoke
- [V3_1_HOTFIX_GASTRO_PUBLIC_LINKS](./V3_1_HOTFIX_GASTRO_PUBLIC_LINKS.md) — V3.1 Hotfix — Links públicos gastronómicos
- [V3_1_HOTFIX_PUBLIC_DESCRIPTION_CLASSNAME](./V3_1_HOTFIX_PUBLIC_DESCRIPTION_CLASSNAME.md) — V3.1 Hotfix — className visible en descripciones públicas
- [V3_1_PRE_DEPLOY_QA_CLOSING](./V3_1_PRE_DEPLOY_QA_CLOSING.md) — V3.1 Pre-Deploy QA Closing — Slice 14
- [V3_1_SLICE_10_CATEGORY_BANNERS_SMOKE](./V3_1_SLICE_10_CATEGORY_BANNERS_SMOKE.md) — V3.1 Slice 10 — Category editorial banners smoke
- [V3_1_SLICE_11_PRODUCER_EVENT_WIZARD_SMOKE](./V3_1_SLICE_11_PRODUCER_EVENT_WIZARD_SMOKE.md) — V3.1 Slice 11 — Producer event wizard smoke
- [V3_1_SLICE_12_EVENT_PUBLICATION_LEGAL_SMOKE](./V3_1_SLICE_12_EVENT_PUBLICATION_LEGAL_SMOKE.md) — V3.1 Slice 12 — Event publication legal (Caso B)
- [V3_1_SLICE_13_PUBLIC_CARDS_RATINGS_SMOKE](./V3_1_SLICE_13_PUBLIC_CARDS_RATINGS_SMOKE.md) — V3.1 Slice 13 — Public cards + ratings 5/5 smoke
- [V3_1_SLICE_7_5_STABILIZATION_SMOKE](./V3_1_SLICE_7_5_STABILIZATION_SMOKE.md) — V3.1 Slice 7.5 — Stabilization smoke (post Slice 6 + 7)
- [V3_1_SLICE_8_5_SUBCATEGORIES_SMOKE](./V3_1_SLICE_8_5_SUBCATEGORIES_SMOKE.md) — V3.1 Slice 8.5 — Validación DB y smoke post-subcategorías
- [V3_1_SLICE_9_ADMIN_ARCHIVE_SMOKE](./V3_1_SLICE_9_ADMIN_ARCHIVE_SMOKE.md) — V3.1 Slice 9 — Admin archivar/dar de baja publicaciones y locales
- [V3_1_STAGE_0_DEPLOY_CLOSING](./V3_1_STAGE_0_DEPLOY_CLOSING.md) — V3.1 Etapa 0 — Deploy técnico y cierre pre-QA
- [V3_1_STAGE_0_MANUAL_QA_SERVER_CHECKLIST](./V3_1_STAGE_0_MANUAL_QA_SERVER_CHECKLIST.md) — V3.1 Etapa 0 — QA manual en servidor (checklist Euge)
- [V3_1_STAGE_10_GASTRO_HOURS_AUDIT](./V3_1_STAGE_10_GASTRO_HOURS_AUDIT.md) — V3.1 Etapa 10 — Slice 10.1 — Auditoría horarios gastronómicos
- [V3_1_STAGE_10_GASTRO_HOURS_CLOSING](./V3_1_STAGE_10_GASTRO_HOURS_CLOSING.md) — V3.1 Etapa 10 — Gastronomía: horarios avanzados — Cierre
- [V3_1_STAGE_10_GASTRO_HOURS_COPY_SMOKE](./V3_1_STAGE_10_GASTRO_HOURS_COPY_SMOKE.md) — V3.1 Etapa 10 — Slice 10.5 — Copiar horarios entre días (smoke)
- [V3_1_STAGE_10_GASTRO_HOURS_INTERVALS_SMOKE](./V3_1_STAGE_10_GASTRO_HOURS_INTERVALS_SMOKE.md) — V3.1 Etapa 10 — Slice 10.4 — Múltiples franjas por día (smoke)
- [V3_1_STAGE_10_GASTRO_HOURS_LEGACY_FALLBACK](./V3_1_STAGE_10_GASTRO_HOURS_LEGACY_FALLBACK.md) — V3.1 Etapa 10 — Slice 10.7 — Fallback horario legacy
- [V3_1_STAGE_10_GASTRO_PUBLIC_OPEN_STATUS_SMOKE](./V3_1_STAGE_10_GASTRO_PUBLIC_OPEN_STATUS_SMOKE.md) — V3.1 Etapa 10 — Slice 10.6 — Abierto/cerrado ficha pública (smoke)
- [V3_1_STAGE_10_GASTRO_WEEKLY_HOURS_FORM_SMOKE](./V3_1_STAGE_10_GASTRO_WEEKLY_HOURS_FORM_SMOKE.md) — V3.1 Etapa 10 — Slice 10.3 — Formulario horario por día (smoke)
- [V3_1_STAGE_10_GASTRO_WEEKLY_HOURS_MODEL_SMOKE](./V3_1_STAGE_10_GASTRO_WEEKLY_HOURS_MODEL_SMOKE.md) — V3.1 Etapa 10 — Slice 10.2 — Modelo horario semanal (smoke)
- [V3_1_STAGE_11_EVENT_PUBLICATION_LEGAL_ACCEPTANCE](./V3_1_STAGE_11_EVENT_PUBLICATION_LEGAL_ACCEPTANCE.md) — V3.1 Etapa 11 — Slice 11.3 — Aceptación EVENT_PUBLICATION
- [V3_1_STAGE_11_EVENT_PUBLICATION_LEGAL_BLOCKING](./V3_1_STAGE_11_EVENT_PUBLICATION_LEGAL_BLOCKING.md) — V3.1 Etapa 11 — Slice 11.4 — Bloqueo duro publicación evento
- [V3_1_STAGE_11_LEGAL_CLOSING](./V3_1_STAGE_11_LEGAL_CLOSING.md) — V3.1 Etapa 11 — Cierre Legales pendientes
- [V3_1_STAGE_11_LEGAL_PUBLICATION_AUDIT](./V3_1_STAGE_11_LEGAL_PUBLICATION_AUDIT.md) — V3.1 Etapa 11 — Slice 11.1 — Auditoría publicación documentos legales
- [V3_1_STAGE_11_PRODUCER_TERMS_PUBLICATION](./V3_1_STAGE_11_PRODUCER_TERMS_PUBLICATION.md) — V3.1 Etapa 11 — Slice 11.2 — Verificación producer_terms
- [V3_1_STAGE_12_ADMIN_HOTEL_ARCHIVE_SMOKE](./V3_1_STAGE_12_ADMIN_HOTEL_ARCHIVE_SMOKE.md) — V3.1 Etapa 12 — Slice 12.2 — Admin archivar/restaurar hoteles
- [V3_1_STAGE_12_BRAND_SEO_SMOKE](./V3_1_STAGE_12_BRAND_SEO_SMOKE.md) — V3.1 Etapa 12 — Slice 12.6 — Marca / SEO técnico
- [V3_1_STAGE_12_EXCURSION_CARD_SCHEDULE_SMOKE](./V3_1_STAGE_12_EXCURSION_CARD_SCHEDULE_SMOKE.md) — V3.1 Etapa 12 — Slice 12.3 — Horario en cards excursiones
- [V3_1_STAGE_12_EXCURSION_MAPS_SMOKE](./V3_1_STAGE_12_EXCURSION_MAPS_SMOKE.md) — V3.1 Etapa 12 — Slice 12.4 — Maps excursiones
- [V3_1_STAGE_12_EXTRAS_CLOSING](./V3_1_STAGE_12_EXTRAS_CLOSING.md) — V3.1 Etapa 12 — Cierre extras no bloqueantes
- [V3_1_STAGE_12_GALLERY_DRAG_DROP_SMOKE](./V3_1_STAGE_12_GALLERY_DRAG_DROP_SMOKE.md) — V3.1 Etapa 12 — Slice 12.1 — Drag & drop galería
- [V3_1_STAGE_12_RELATED_LINKS_SMOKE](./V3_1_STAGE_12_RELATED_LINKS_SMOKE.md) — V3.1 Etapa 12 — Slice 12.5 — Links relacionados seguros
- [V3_1_STAGE_13_FORCE_DARK_MODE_SMOKE](./V3_1_STAGE_13_FORCE_DARK_MODE_SMOKE.md) — V3.1 Etapa 13 — Slice 13.1 — Force dark visual theme
- [V3_1_STAGE_13_GASTRO_CARD_SUBTITLE_SMOKE](./V3_1_STAGE_13_GASTRO_CARD_SUBTITLE_SMOKE.md) — V3.1 Etapa 13 — Slice 13.2 — Gastro card subtitles
- [V3_1_STAGE_13_VISUAL_HOTFIX_CLOSING](./V3_1_STAGE_13_VISUAL_HOTFIX_CLOSING.md) — V3.1 Etapa 13 — Hotfix visual final pre-QA — Cierre
- [V3_1_STAGE_14_QA_HOTFIXES_CLOSING](./V3_1_STAGE_14_QA_HOTFIXES_CLOSING.md) — V3.1 Etapa 14 — Hotfixes QA Manual post-deploy — Cierre
- [V3_1_STAGE_15_TICKET_OPERATIONS_CLOSING](./V3_1_STAGE_15_TICKET_OPERATIONS_CLOSING.md) — V3.1 Etapa 15 — Pulido operativo entradas/scanner (cierre)
- [V3_1_STAGE_16_BANNERS_CITIES_NAVBAR_CLOSING](./V3_1_STAGE_16_BANNERS_CITIES_NAVBAR_CLOSING.md) — V3.1 Etapa 16 — Banners, ciudades y navbar (cierre)
- [V3_1_STAGE_16_BANNERS_CITY_FILTER_CLOSING](./V3_1_STAGE_16_BANNERS_CITY_FILTER_CLOSING.md) — V3.1 Hotfix — Banners admin + selector «¿Dónde estás?» (cierre)
- [V3_1_STAGE_16_BANNERS_RENDERING_CLOSING](./V3_1_STAGE_16_BANNERS_RENDERING_CLOSING.md) — V3.1 Etapa 16 — Banners editoriales sin reemplazar publicaciones (cierre)
- [V3_1_STAGE_16_EXPLORE_CITY_FILTER_CLOSING](./V3_1_STAGE_16_EXPLORE_CITY_FILTER_CLOSING.md) — V3.1 Hotfix — Filtro de ciudad en Explore (cierre)
- [V3_1_STAGE_1_PROFILES_NAVIGATION_CLOSING](./V3_1_STAGE_1_PROFILES_NAVIGATION_CLOSING.md) — V3.1 Etapa 1 — Limpieza /profiles + navegación por rol
- [V3_1_STAGE_2_PUBLIC_UX_CLOSING](./V3_1_STAGE_2_PUBLIC_UX_CLOSING.md) — V3.1 Etapa 2 — Cierre UX pública
- [V3_1_STAGE_3_CARDS_RATINGS_CLOSING](./V3_1_STAGE_3_CARDS_RATINGS_CLOSING.md) — V3.1 Etapa 3 — Cierre cards editoriales y ratings 5/5
- [V3_1_STAGE_4_TAGS_CLOSING](./V3_1_STAGE_4_TAGS_CLOSING.md) — V3.1 Etapa 4 — Etiquetas / Tags — Cierre
- [V3_1_STAGE_4_TAGS_MODEL_SMOKE](./V3_1_STAGE_4_TAGS_MODEL_SMOKE.md) — V3.1 Etapa 4 — Slice 4.1 — Content tags model smoke
- [V3_1_STAGE_5_CLOSING](./V3_1_STAGE_5_CLOSING.md) — V3.1 Etapa 5 — Scanner PWA — Cierre
- [V3_1_STAGE_5_SCANNER_ACCOUNTS_SMOKE](./V3_1_STAGE_5_SCANNER_ACCOUNTS_SMOKE.md) — V3.1 Etapa 5 — Slice 5.1 — Scanner account ownership smoke
- [V3_1_STAGE_5_SCANNER_USERS_SMOKE](./V3_1_STAGE_5_SCANNER_USERS_SMOKE.md) — V3.1 Etapa 5 — Slice 5.2 — Scanner users from portals smoke
- [V3_1_STAGE_6_SCANNER_OFFLINE_CLOSING](./V3_1_STAGE_6_SCANNER_OFFLINE_CLOSING.md) — V3.1 Etapa 6 — Cierre Scanner PDF y offline
- [V3_1_STAGE_6_SCANNER_OFFLINE_CONFLICTS](./V3_1_STAGE_6_SCANNER_OFFLINE_CONFLICTS.md) — V3.1 Etapa 6 Slice 6.6 — Offline sync conflicts
- [V3_1_STAGE_6_SCANNER_OFFLINE_SNAPSHOT_SMOKE](./V3_1_STAGE_6_SCANNER_OFFLINE_SNAPSHOT_SMOKE.md) — V3.1 Etapa 6 Slice 6.3 — Scanner offline snapshot
- [V3_1_STAGE_6_SCANNER_OFFLINE_SYNC_SMOKE](./V3_1_STAGE_6_SCANNER_OFFLINE_SYNC_SMOKE.md) — V3.1 Etapa 6 Slice 6.5 — Scanner offline sync
- [V3_1_STAGE_6_SCANNER_OFFLINE_UX_SMOKE](./V3_1_STAGE_6_SCANNER_OFFLINE_UX_SMOKE.md) — V3.1 Etapa 6 Slice 6.7 — Scanner offline UX
- [V3_1_STAGE_6_SCANNER_OFFLINE_VALIDATION_SMOKE](./V3_1_STAGE_6_SCANNER_OFFLINE_VALIDATION_SMOKE.md) — V3.1 Etapa 6 Slice 6.4 — Scanner offline validation
- [V3_1_STAGE_6_TICKET_LIST_PDF_PERMISSIONS](./V3_1_STAGE_6_TICKET_LIST_PDF_PERMISSIONS.md) — V3.1 Etapa 6 Slice 6.2 — Ticket list PDF permissions
- [V3_1_STAGE_6_TICKET_LIST_PDF_SMOKE](./V3_1_STAGE_6_TICKET_LIST_PDF_SMOKE.md) — V3.1 Etapa 6 Slice 6.1 — Ticket list PDF smoke
- [V3_1_STAGE_7_ADMIN_MULTI_DATE_EVENTS_SMOKE](./V3_1_STAGE_7_ADMIN_MULTI_DATE_EVENTS_SMOKE.md) — V3.1 Etapa 7 Slice 7.4 — Admin Multi-Date Events Smoke
- [V3_1_STAGE_7_EVENT_OCCURRENCES_MODEL_SMOKE](./V3_1_STAGE_7_EVENT_OCCURRENCES_MODEL_SMOKE.md) — V3.1 Etapa 7 Slice 7.1 — Event Occurrences Model Smoke
- [V3_1_STAGE_7_MULTI_DATE_CHECKOUT_SMOKE](./V3_1_STAGE_7_MULTI_DATE_CHECKOUT_SMOKE.md) — V3.1 Etapa 7 Slice 7.6 — Multi-Date Checkout Smoke
- [V3_1_STAGE_7_MULTI_DATE_EVENTS_CLOSING](./V3_1_STAGE_7_MULTI_DATE_EVENTS_CLOSING.md) — V3.1 Etapa 7 — Eventos con múltiples fechas (cierre)
- [V3_1_STAGE_7_MULTI_DATE_SCANNER_SMOKE](./V3_1_STAGE_7_MULTI_DATE_SCANNER_SMOKE.md) — V3.1 Etapa 7 Slice 7.8 — Multi-Date Scanner Smoke
- [V3_1_STAGE_7_MULTI_DATE_TICKETS_SMOKE](./V3_1_STAGE_7_MULTI_DATE_TICKETS_SMOKE.md) — V3.1 Etapa 7 Slice 7.7 — Multi-Date Tickets Display Smoke
- [V3_1_STAGE_7_OCCURRENCE_TICKET_TYPES_SMOKE](./V3_1_STAGE_7_OCCURRENCE_TICKET_TYPES_SMOKE.md) — V3.1 Etapa 7 Slice 7.3 — Ticket Types per Occurrence Smoke
- [V3_1_STAGE_7_PRODUCER_OCCURRENCES_SMOKE](./V3_1_STAGE_7_PRODUCER_OCCURRENCES_SMOKE.md) — V3.1 Etapa 7 Slice 7.2 — Producer Occurrences Smoke
- [V3_1_STAGE_7_PUBLIC_DATE_SELECTOR_SMOKE](./V3_1_STAGE_7_PUBLIC_DATE_SELECTOR_SMOKE.md) — V3.1 Etapa 7 Slice 7.5 — Public Date Selector Smoke
- [V3_1_STAGE_7_SIMPLE_EVENT_REGRESSION](./V3_1_STAGE_7_SIMPLE_EVENT_REGRESSION.md) — V3.1 Etapa 7 Slice 7.9 — Simple Event Regression
- [V3_1_STAGE_8_DATE_CHANGE_APPLY_SMOKE](./V3_1_STAGE_8_DATE_CHANGE_APPLY_SMOKE.md) — Slice 8.5 — Aplicación cambio de fecha
- [V3_1_STAGE_8_DATE_CHANGE_APPROVAL_SMOKE](./V3_1_STAGE_8_DATE_CHANGE_APPROVAL_SMOKE.md) — Slice 8.4 — Aprobación cambio de fecha
- [V3_1_STAGE_8_DATE_CHANGE_ELIGIBILITY_SMOKE](./V3_1_STAGE_8_DATE_CHANGE_ELIGIBILITY_SMOKE.md) — Slice 8.3 — Elegibilidad cambio de fecha
- [V3_1_STAGE_8_DATE_CHANGE_HISTORY_SMOKE](./V3_1_STAGE_8_DATE_CHANGE_HISTORY_SMOKE.md) — Slice 8.7 — Historial cambio de fecha
- [V3_1_STAGE_8_DATE_CHANGE_NOTIFICATIONS_SMOKE](./V3_1_STAGE_8_DATE_CHANGE_NOTIFICATIONS_SMOKE.md) — Slice 8.6 — Notificaciones cambio de fecha
- [V3_1_STAGE_8_DATE_CHANGE_POLICY](./V3_1_STAGE_8_DATE_CHANGE_POLICY.md) — V3.1 Etapa 8 Slice 8.1 — Auditoría política cambio de fecha
- [V3_1_STAGE_8_DATE_CHANGE_REQUEST_SMOKE](./V3_1_STAGE_8_DATE_CHANGE_REQUEST_SMOKE.md) — Slice 8.2 — Solicitud cambio de fecha
- [V3_1_STAGE_8_TICKET_DATE_CHANGE_CLOSING](./V3_1_STAGE_8_TICKET_DATE_CHANGE_CLOSING.md) — V3.1 Etapa 8 — Cambio de fecha de entrada (cierre)
- [V3_1_STAGE_9_TICKET_TRANSFER_AUDIT](./V3_1_STAGE_9_TICKET_TRANSFER_AUDIT.md) — V3.1 Etapa 9 — Transferencia de entradas (auditoría Slice 9.1)
- [V3_1_STAGE_9_TICKET_TRANSFER_CLOSING](./V3_1_STAGE_9_TICKET_TRANSFER_CLOSING.md) — V3.1 Etapa 9 — Transferencia de entradas (cierre)
- [V3_1_STAGE_9_TICKET_TRANSFER_EMAILS_SMOKE](./V3_1_STAGE_9_TICKET_TRANSFER_EMAILS_SMOKE.md) — V3.1 Etapa 9 — Emails transferencia (Slice 9.4)
- [V3_1_STAGE_9_TICKET_TRANSFER_FLOW_SMOKE](./V3_1_STAGE_9_TICKET_TRANSFER_FLOW_SMOKE.md) — V3.1 Etapa 9 — Smoke flujo emisor/receptor (Slice 9.2)
- [V3_1_STAGE_9_TICKET_TRANSFER_QR_SMOKE](./V3_1_STAGE_9_TICKET_TRANSFER_QR_SMOKE.md) — V3.1 Etapa 9 — QR y scanner transferencia (Slice 9.5)
- [V3_1_STAGE_9_TICKET_TRANSFER_RESTRICTIONS](./V3_1_STAGE_9_TICKET_TRANSFER_RESTRICTIONS.md) — V3.1 Etapa 9 — Restricciones transferencia (Slice 9.3)

### Producción, pre-producción y pagos (Getnet) (4)

- [GETNET_CHANGE_COMPARISON_AUDIT](./GETNET_CHANGE_COMPARISON_AUDIT.md) — GETNET_CHANGE_COMPARISON_AUDIT
- [GETNET_WEBHOOK_PERIOD_CHANGE_AUDIT](./GETNET_WEBHOOK_PERIOD_CHANGE_AUDIT.md) — GETNET_WEBHOOK_PERIOD_CHANGE_AUDIT
- [PREPRODUCTION_DEPLOY_AUDIT](./PREPRODUCTION_DEPLOY_AUDIT.md) — Auditoría de preproducción y Producción técnica
- [PRODUCTION_SECURITY_HARDENING_AUDIT](./PRODUCTION_SECURITY_HARDENING_AUDIT.md) — Production Security Hardening Audit — VPS DonWeb

### Dominios V2 (GEO/Maps, Gastro, Navbar, Footer, Admin, SEO, Legal, Registro, Auth) (21)

- [ADMIN_DEEP_DELETE_AUDIT](./ADMIN_DEEP_DELETE_AUDIT.md) — Admin Deep Delete — Auditoría de impacto
- [ADMIN_GASTRO_LOCATIONS_AUDIT](./ADMIN_GASTRO_LOCATIONS_AUDIT.md) — Auditoría Admin Gastro Locations
- [ADMIN_GASTRO_SCANNER_HOTFIX_AUDIT](./ADMIN_GASTRO_SCANNER_HOTFIX_AUDIT.md) — Admin / Gastro / Scanner — hotfix operativo (2026-06-23)
- [ADMIN_USER_DELETE_AUDIT](./ADMIN_USER_DELETE_AUDIT.md) — Auditoría — Eliminación segura de usuarios (Admin)
- [AUTH_EMAIL_VERIFICATION_RESEND_CLOSING](./AUTH_EMAIL_VERIFICATION_RESEND_CLOSING.md) — Auth — Reenvío de email de validación (cierre)
- [GASTRO_DISCOUNTS_QR_COURTESY_CLOSING](./GASTRO_DISCOUNTS_QR_COURTESY_CLOSING.md) — Gastro discounts QR courtesy — closing audit
- [GASTRO_HOTELES_V2_AUDIT](./GASTRO_HOTELES_V2_AUDIT.md) — Auditoría Gastro y Hoteles — V2 Producción
- [GASTRO_QR_COURTESIES_AUDIT](./GASTRO_QR_COURTESIES_AUDIT.md) — Gastro QR / Cortesías V2 — cierre
- [GEO_ADDRESS_MAP_PIN_CLOSING](./GEO_ADDRESS_MAP_PIN_CLOSING.md) — GEO — Dirección a Maps + pin editable — closing audit
- [GEO_MAPS_STAGE_AUDIT](./GEO_MAPS_STAGE_AUDIT.md) — GEO / Maps Stage — Auditoría inicial
- [GEO_MAPS_STAGE_CLOSING](./GEO_MAPS_STAGE_CLOSING.md) — GEO / Maps Stage Closing
- [LEGAL_ADMIN_AUDIT](./LEGAL_ADMIN_AUDIT.md) — Auditoría Legal Admin — Slice 1
- [MAPS_LOCATION_AUDIT](./MAPS_LOCATION_AUDIT.md) — Auditoría Maps / Ubicación — Yo Te Invito (Maps 3)
- [NAVBAR_RESPONSIVE_AUDIT](./NAVBAR_RESPONSIVE_AUDIT.md) — Auditoría Navbar y Navegación Responsive
- [NAVBAR_RESPONSIVE_SMOKE](./NAVBAR_RESPONSIVE_SMOKE.md) — Smoke responsive — Navbar y navegación
- [PUBLIC_DISCOVERY_AUDIT](./PUBLIC_DISCOVERY_AUDIT.md) — Public Discovery Audit
- [PUBLIC_FOOTER_AUDIT](./PUBLIC_FOOTER_AUDIT.md) — Auditoría Footer Público
- [PUBLIC_FOOTER_CLOSING_AUDIT](./PUBLIC_FOOTER_CLOSING_AUDIT.md) — Auditoría de cierre — Footer público completo
- [PUBLIC_FOOTER_SMOKE](./PUBLIC_FOOTER_SMOKE.md) — Smoke Footer Público
- [REGISTER_ONBOARDING_AUDIT](./REGISTER_ONBOARDING_AUDIT.md) — Register & Onboarding Audit
- [SEO_TECHNICAL_AUDIT](./SEO_TECHNICAL_AUDIT.md) — Auditoría SEO técnica — Yo Te Invito (SEO 1)

### Migración a Claude Code (Etapa 3) (4)

- [ETAPA3_SLICE1_AUDITORIA_DOCUMENTAL](./ETAPA3_SLICE1_AUDITORIA_DOCUMENTAL.md) — Etapa 3 · Slice 1 — Auditoría del repositorio e inventario documental
- [ETAPA3_SLICE3_PERFIL_CLAUDE_CODE](./ETAPA3_SLICE3_PERFIL_CLAUDE_CODE.md) — Etapa 3 · Slice 3 — Perfil de Claude Code y medición de contexto
- [ETAPA3_SLICE4_HERRAMIENTAS_PERMISOS](./ETAPA3_SLICE4_HERRAMIENTAS_PERMISOS.md) — Etapa 3 · Slice 4 — Herramientas, permisos y controlador de consumo
- [ETAPA3_CIERRE](./ETAPA3_CIERRE.md) — Etapa 3 — Cierre: migración a Claude Code y reorganización
- [INFRA_S4_SKILLS_PERMISOS_GIT](./INFRA_S4_SKILLS_PERMISOS_GIT.md) — Infraestructura S4 — Skills de Git, evidencias de validación, `git-guard.mjs` y permisos (PASS/FAIL/NV)

### Infraestructura (S5) (1)

- [INFRA_S5_PRODUCCION_A_DEPLOY](./INFRA_S5_PRODUCCION_A_DEPLOY.md) — Infraestructura S5 — Migración del repositorio del VPS de producción a `deploy` (evidencias del operador, PASS/NV)
