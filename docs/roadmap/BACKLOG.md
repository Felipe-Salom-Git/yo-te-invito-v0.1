# Backlog vigente — Yo Te Invito

Reemplaza el uso cotidiano de `CONTEXT_PENDIENTES.md` (ahora histórico: [`../archive/context/CONTEXT_PENDIENTES_HISTORICO.md`](../archive/context/CONTEXT_PENDIENTES_HISTORICO.md), 850 ítems: 618 marcados, 232 abiertos al 2026-11-30). Consolidado en la Etapa 3 (Slice 2). Estado general: [`STATUS.md`](./STATUS.md).

Reglas de uso:
- Ningún ítem se da por cerrado por antigüedad. Los ítems de versiones anteriores sin evidencia de cierre figuran como **NV** (no verificado) y se conservan.
- «Fuente» = sección de `CONTEXT_PENDIENTES_HISTORICO.md` (abreviada «CP §») o cierre de auditoría. Detalle por ítem en esa fuente.
- Este documento no inicia trabajo: priorizar es decisión del operador/ChatGPT.

## A. Deploy y operación pendientes (los ejecuta el operador)

| ID | Pendiente | Fuente |
|---|---|---|
| A1 | Deploy de Hotfix E3.1 (solo web) y Etapa 3.2 (migración #116, orden `shared → api → web → scanner`, `migrate deploy`). Antes de E3.1: confirmar `/public/events` → 401 en DevTools de prod | `audits/V3_4_E3_2_SECURE_SESSION_REFRESH_CLOSING.md` §6; `V3_4_E3_1_GASTRO_PUBLIC_CACHE_HOTFIX.md` §8 |
| A2 | Antes del deploy web de E3: `rm -rf apps/web/.next/cache/fetch-cache` una vez + curls del cierre §8; confirmar que no hay CDN/caché delante de Nginx | `V3_4_E3_CACHE_PWA_UPDATES_CLOSING.md` §8; CP §V3.4 E3 |
| A3 | Consulta read-only de drift en prod (perfiles ACTIVE sin evento público aprobado) | `V3_4_E3_1…` §8 |
| A4 | Verificar en prod el estado real de E1/E2/E3 y de las migraciones #115/#116 (`migrate status`): **NV** | `STATUS.md` §2 |
| A5 | Deploy V3.2 y hotfixes (`15f2776`…`920c5d7`) «si no están en prod» **NV**; migraciones antiguas condicionales (`20260615120000`, `20260625120000`, `20260623140000`, `20260624140000`) «si no aplicadas» **NV** | CP §Hotfixes V3.2, §Jornada 2026-06-15 |

## B. QA manual pendiente (acumulada)

| ID | Alcance | Fuente |
|---|---|---|
| B4 | Mapa gastro mejoras UX (S1–S5): smoke con Google Maps real (pin/ancla, re-medición del contenedor, gestos, selección + scroll, modos expandido/pantalla completa), iOS real (alternativa CSS), movimiento reducido | `audits/MAPA_UX_CIERRE.md` |
| B1 | V3.4: E1 (cierre §7), E2 con Google Maps real, E3 en dispositivos reales (cierre §9), E3.2 continuidad >15 min / logout entre pestañas / reconexión offline en Scanner | cierres V3.4 |
| B2 | G10 (checklist único `audits/V3_3_G10_MANUAL_QA_CHECKLIST.md`), G11, G12.1, G12.2, G12.4 post-deploy; G8 + G7.11 + G7.12 | cierres V3.3 G7–G12 |
| B3 | V3.3 Etapas 1–9 (UX mobile/desktop, avatar, scanner, multi-local, descuentos, QR Studio, Actividades, campañas, liquidaciones) | CP §V3.3 Mejoras funcionales |
| B4 | QA prod de hotfixes V3.2 (caché `curl -I`, roles Próximamente, auth resend, horarios overnight) y QA manual V3.2/V3.1 | CP §Hotfixes V3.2, §P |
| B5 | Rails secundarios (QA 4): pendiente por falta de datos (no es bug) | CP §Expansión Gastro |
| B6 | QA de puerta real (móvil, offline, multi-fecha, gastro QR) y banners editoriales en prod | CP §Jornada 2026-06-15 |

## C. Verificaciones técnicas «NO EJECUTADO»

| ID | Pendiente | Fuente |
|---|---|---|
| C1 | DB integration: lifecycle/scanner/portal/emails/Studio/shortCode de cortesías (solo Prisma falso); Scanner DB de Actividades; escenario seed de `test:benefit-settlement-operations` y `test:benefit-commercial-agreements` | CP §Expansión Gastro, §Etapas 7/9 |
| C2 | Concurrencia de funding/crédito/materialización BARTER; scripts `benefit-settlements:materialize-barter-credits`/`audit-integrity` en datos reales | CP §Etapa 9 |
| C3 | Redis end-to-end del worker `campaign-emails`; SMTP live (a propósito no ejecutado) | CP §Etapa 8 |
| C4 | `smoke:reviews` HTTP con credenciales; `smoke:v31-scanner-accounts`/`scope`; fixtures de `test:door-scan`/legales; assert previo de `test:auth-resend-verification` | CP §Expansión Gastro, §Etapa 3 |
| C5 | Test `subcategoryRailThreshold.test.ts` preparado sin runner (web sin Vitest); `tsc` suelto de web con error preexistente (`vitest`) | CP §Etapa 1; H §0 |

## D. Decisiones pendientes del operador

| ID | Decisión | Fuente |
|---|---|---|
| D1 | Habilitar Eventos al público (`event` «comingSoon») | CP §G12 |
| D2 | **Pasarela de pagos:** definir proveedor y reactivar ticketera; resolver la contradicción Getnet (ver `STATUS.md` §5) | CP §Hotfixes V3.2, §B |
| D3 | Qué hacer con el cambio previo local en `packages/shared/src/benefit-settlement-operations.assert.ts` (fuera de esta etapa) | Etapa 3 |
| D4 | Retiro de endpoints legacy `RoleApplication`/`/admin/applications` y `POST /me/commissions/request` (opcional) | CP §Perfiles, §J |

## E. Deuda técnica y hallazgos (no corregidos)

| ID | Ítem | Fuente |
|---|---|---|
| E1 | `/public/category-banners` sin filtro de perfil ACTIVE ni gate «Próximamente» (preexistente) | CP §Hotfix E3.1 |
| E2 | Chips de subcategorías muestran «Todavía no hay subcategorías» cuando `/public/subcategories` falla | idem |
| E3 | Rail «Nuevos» de la home: `dateFrom=YYYY-MM-DD` → API 400 `Invalid datetime` (`lib/query/home.ts`) | CP §E3 |
| E9 | Portadas del mapa: diagnóstico de `bannerUrl` (https / `data:` / relativa / nula) en staging; si hay `data:` o relativas, migrar a GCS (propuesta aparte). Convertir el arnés de QA (Playwright + SDK simulado) en spec `e2e/` | `audits/MAPA_UX_CIERRE.md` |
| E4 | `google.maps.Marker` deprecado → `AdvancedMarkerElement` (requiere `mapId`); altura de tarjeta del mapa en ≤568 px | CP §E2 |
| E5 | `ScannerAccountsService.getManagedGastroProfileIds` duplica lógica de ownership; `cleanup-content.ts` sin guard de allocations (solo dev) | CP §Etapas 4, 9 |
| E6 | Rate limit del reenvío de verificación en memoria; rate limiting Nginx/Nest, health check extendido | CP §Hotfixes V3.2, §A |
| E7 | Artefactos versionados retirados del índice en esta etapa (`apps/web/ts_*.txt`, `playwright-report/`, `test-results/`); confirmar que ya no se regeneran en rutas versionadas | Etapa 3 |
| E10 | HOTFIX-01 implementado solo en local (M8): falta publicarlo y hacer QA manual del registro tradicional de consumidores en staging/producción (autorización del operador) | `audits/HOTFIX_01_REGISTRO_CONSUMIDOR.md` |
| E11 | `test:auth-resend-verification` falla (preexistente): `shouldIssueVerificationEmail({ emailVerified: null })` no devuelve `true`; sin relación con HOTFIX-01 | idem |
| E12 | `tsc --noEmit` de `apps/web`: `lib/categories/subcategoryRailThreshold.test.ts` importa `vitest`, que no está instalado (preexistente) | idem |
| E13 | `docker/m8/m8.env` no define `APP_URL`: los enlaces de los correos apuntan a `http://localhost:3000`; `test:legal-documents` y `test:me-legal-acceptance` (smokes HTTP) no se ejecutaron | idem |
| E8 | Información operativa de acceso al VPS (host/puerto/usuario SSH) presente en documentos versionados (`archive/context/*`, `deploy/*`): evaluar depuración con el operador | Hallazgo Etapa 3 |

## F. Funcionalidad diferida (documentada, no iniciada)

QR Studio: editor admin completo, export PNG/PDF server-side, autosave/versionado, copiar template entre descuentos · Actividades: Studio custom, self-service/memberships de operador, scoping por ocurrencia, reservas/cupos/multi-uso, consumo de crédito de cortesía · Campañas: adaptador WhatsApp (Meta/Twilio/BSP), test-send admin, imagen custom en GCS, audit `CAMPAIGN_COMPLETED` · Liquidaciones: upload privado de comprobantes, export CSV, portal de partner, auto-refund, ajuste por validación tardía, reversa de `DEBIT_COURTESY` · Avatar: cropper, lifecycle de huérfanos GCS · E2: «Cerca de mí» (solo con interacción explícita) · E3: SW offline para la web (descartado; reevaluar solo con necesidad) · UI de preferencias de email granulares · «Guardar para después» · Tema claro · Sidebar móvil de portales. Fuentes: CP §V3.3, §G, §H.

**Marketing — alcance futuro del portal `/marketing` (registrado en M1-S3, sin implementar; etapas M2+):** base centralizada de contactos · buscador y filtros · segmentación avanzada · segmentos guardados · listados de emails autorizados · segmentación por cumpleaños · gestión de campañas Email · plantillas de comunicaciones · campañas WhatsApp (proveedor pendiente, D-MKT-3) · calendario de Marketing · métricas e historial de comunicaciones. Reglas: mínimo privilegio y denegación por defecto; MARKETING **no** elimina contactos, **no** modifica arbitrariamente datos personales ni consentimientos; permisos de exportación y de envío efectivo se definen en sus etapas. Ver `D-MKT-8..10`.

## G. Infraestructura y operación no bloqueantes (NV de estado actual)

Budget alerts GCP; auditoría/migración de data-URL legacy (`storage:audit-data-urls`, `storage:migrate-data-urls`); huérfanos GCS; CDN fase 2; signed URLs `private/*`; GSC (cobertura, CWV, Rich Results); bind de `yti-*` a `127.0.0.1`; revisión de `postfix`/`snmpd`; monitoreo/alertas (disco, servicios, TLS); `certbot renew --dry-run` documentado; plantilla de variables de entorno por app. Fuentes: CP §A, §Getnet Web Checkout, §Jornada 2026-06-15.

## H. Legales y contenido

Publicar en `/admin/legales` los documentos `producer_terms`, `gastro_terms`, `hotel_terms`, `referrer_terms` y reemplazar el bootstrap temporal por contenido aprobado; aclaraciones productor↔referido; disclaimers hardcodeados (transferencia, referidos) a documentos publicados; bloqueos duros por vertical. Fuente: CP §Legal Admin; `legal/`.

## I. Pagos, emails y facturación (dependen de D2)

Proveedor de pago real, webhooks/reconciliación, política de reembolsos, facturación; plantillas de checkout/pagos/factura, `AUTH_PASSWORD_RESET`, `REVIEW_PENDING_REMINDER`, `OperationalAlertsEmailService`, `EmailOutboundLog`; Getnet: re-prueba de pago y antifraude (si Getnet sigue vigente). Fuente: CP §B, §Emails, §Getnet.

## J. Checklists históricos con ítems abiertos — NV

Conservados en `docs/dev/` sin cambios (conteo crudo de `[ ]`, **no** equivale a trabajo pendiente verificado; muchos se solapan con A–I):

| Archivo | Abiertos | Marcados |
|---|---|---|
| `Yo_Te_Invito_Checklist_Unificada_Depurada.md` | 90 | 101 |
| `Yo_Te_Invito_Checklist_V2_2_Pendientes_Produccion.md` | 181 | 47 |
| `Yo_Te_Invito_Checklist_V2_Produccion.md` | 161 | 252 |
| `Yo_Te_Invito_Checklist_V3_1_Mejoras_Cliente.md` | 135 | 403 |
| `Yo_Te_Invito_Checklist_V3_2_Mejoras_Visuales.md` | 118 | 358 |
| `Yo_Te_Invito_Checklist_V3_3_Funcional_Operativa.md` | 90 | 194 |

Secciones de `CONTEXT_PENDIENTES_HISTORICO.md` con ítems abiertos de baja actualidad, aún sin reclasificar (conteo crudo): «Jornada 2026-06-15» 43 · «P. Mejoras visuales V3.2» 17 · «A. Infraestructura» 17 · «Getnet Web Checkout» 9 · «Emails transaccionales» 7 · «Legal Admin» 6.
Propuesta: reclasificarlos en una pasada dedicada con el operador, no en esta etapa.

## K. Entorno Claude Code (Etapa 3, pendientes operativos)

| ID | Pendiente | Fuente |
|---|---|---|
| K1 | ~~Integrar `chore/claude-code-workspace`~~ hecho localmente (fast-forward). Pendiente: push de `feat/v1-s03-api-foundation` (decisión del operador, no el agente) y conservar/eliminar la rama `chore` | `ETAPA3_CIERRE.md` |
| K2 | Decidir qué hacer con el cambio previo en `packages/shared/src/benefit-settlement-operations.assert.ts` y con `.cursorignore` (sin commitear) | D3 |
| K3 | Verificaciones LSP no hechas: Scanner, diagnósticos, versión efectiva de `tsserver`; coste de contexto del plugin | `ETAPA3_SLICE4_HERRAMIENTAS_PERMISOS.md` §8 |
| K4 | ~~Probar reglas `ask` sobre `Edit(...)`~~ superado por S4.4/S4.5 (edición de código ya no pide permiso; ver L). Pendiente: notificaciones | idem |
| K5 | Cada clon nuevo debe ejecutar `claude plugin install typescript-lsp@claude-plugins-official --scope project` y tener `typescript-language-server` global | idem §3 |

## L. Infraestructura Git y permisos (S4, pendientes)

| ID | Pendiente | Fuente |
|---|---|---|
| L1 | ~~Reinstalar la corrección F1~~ **hecho**: instalada por el operador y verificada idéntica a `settings.project.s45.proposed.json`. **NV:** su efecto con la configuración ya instalada no se volvió a probar (sí con overlay `--settings` en Auto antes de instalar) | `audits/INFRA_S4_SKILLS_PERMISOS_GIT.md` §2 |
| L2 | ~~Publicar los commits de S4 en `staging`~~ **hecho** (`origin/staging` = `3455c63`) | idem §4 |
| L7 | **NV:** verificar qué SHA ejecutan realmente los servicios del VPS (build en `dist/` y `.next/` frente a `origin/deploy`) y registrarlo en `deployed_verified` solo con confirmación del operador; hasta entonces el rollback de aplicación es NV | `audits/INFRA_S5_PRODUCCION_A_DEPLOY.md` §4, §7 |
| L8 | **NV:** descartar automatizaciones externas al VPS que reaccionen a `deploy` (webhooks, runners, panel del proveedor); direcciones de correo `@yoteinvito.com` del runbook sin confirmar frente al dominio `.club` | idem §7 |
| L3 | Configurar el VPS de staging y registrar validaciones `env: vps-staging` (solo con confirmación del operador); mantener restricciones de DB/producción hasta verificar su aislamiento | `EVIDENCIA_VALIDACION.md` |
| L4 | Probar `/promover-main` y `/preparar-release` en un repo desechable antes del primer uso real; rellenar `.validation/production.json` solo con lo que confirme el operador | idem |
| L5 | Mantener la clasificación de `test:*`: todo test nuevo con DB real, servidor o efecto externo debe añadirse a `ask` (en Auto lo no listado lo decide el clasificador); no usar sufijo `:*` en patrones | idem §3 |
| L6 | NV: 27 `ask` de tests sensibles en Auto, fetch con refspec real, protecciones reales del ruleset de GitHub, hooks `pre-push` en otros clones | idem §2 |

## M. Marketing M1 — pendientes tras el cierre local (2026-12-02)

M1 está **CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN PENDIENTE** ([`audits/M1_CIERRE.md`](../audits/M1_CIERRE.md)). Pendientes **independientes**:

| # | Pendiente | Fuente |
|---|---|---|
| M-1 | `RolesGuard` global **fail-open** sin metadata: decidir si se corrige globalmente (no se tocó en M1) | M0, `audits/M1_AUDITORIA_INTEGRAL` I-1 |
| M-2 | Migración histórica ausente `20260324103000_referrer_self_onboarding_fields` (solo en el Postgres local; no resolver automáticamente; no bloquea `migrate deploy`) | `DECISIONS` D-DB-3 |
| M-3 | Error preexistente de `vitest` en `apps/web/lib/categories/subcategoryRailThreshold.test.ts` (rompe `web:lint`/`tsc`) | `NEXT_CHAT_HANDOFF` §5 |
| M-4 | Auditar reclamos y compras públicos para SCANNER (M1 solo lo excluyó de `POST /public/orders`); ver también hooks `me/*` de páginas públicas para MARKETING (A-5) | `M1_AUDITORIA_INTEGRAL` A-5 |
| M-5 | Tema claro (el sitio fuerza `<html class="dark">`) | §F |
| M-6 | **Pruebas de integración en VPS staging** de M1 (migraciones, HTTP, sesiones, tenants, navegador, accesibilidad): ejecutar `audits/M1_QA_STAGING_CHECKLIST.md` cuando el entorno esté operativo | `M1_CIERRE` |
| M-7 | Hallazgos abiertos de la auditoría: `NotStaffAccountGuard` en uploads/geo (A-9), vistas públicas con auth opcional (A-10), auditoría fallida tras el commit (A-12), defensa en profundidad en `auth/` contra cuentas REVOKED (A-14, resuelta en M1.1-S4), `RoleSchema` web desactualizado y flash de navbar (A-15), foco en paneles inline, `<main>` anidado y colores no tokenizados (A-8) | `M1_AUDITORIA_INTEGRAL` |
| M-8 | Siguiente etapa: **M2 — base centralizada de contactos** (sin iniciar): ver `context/M2_HANDOFF_CONTACTOS.md` | handoff |

### M.1 Marketing M1.1 — seguimiento (2026-12-02)

Resueltos en M1.1 (`audits/M1_1_HARDENING_CIERRE.md`): hooks `me/*` de páginas públicas para MARKETING, uploads/geo, métricas de visitas y auditoría fuera de transacción (M-7 parcial). Pendientes:

| # | Pendiente | Fuente |
|---|---|---|
| M-9 | ~~Autorizar o descartar M1.1-S4~~ **HECHO** (`145469e`): defensa en profundidad en `auth/` implementada y probada con pruebas unitarias; falta verificarla en staging (checklist §B, B2 y B8) | A-14 |
| M-10 | **Requisitos bloqueantes del QA de staging (sección B del checklist):** checkout con Bearer, `refreshSession` con staff revocada, atomicidad real, pruebas reales de autenticación/aislamiento/revocación y concurrencia real | `M1_QA_STAGING_CHECKLIST` §B |
| M-11 | Accesibilidad residual del portal y de la gestión de staff (foco en paneles inline, `<main>` anidado, colores no tokenizados), `RoleSchema` web desactualizado y flash de navbar: diferidos al QA visual | A-8, A-15 |

## N. Marketing M2 — pendientes tras el cierre local (2026-12-02)

M2 (base de contactos, solo servicios internos) está **CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN PENDIENTE** ([`audits/M2_CIERRE.md`](../audits/M2_CIERRE.md)).

| # | Pendiente | Fuente |
|---|---|---|
| N-1 | **QA de integración de M2 en VPS staging:** aplicar `20261202140000_contact_base` con `migrate deploy` (el SQL y los `CHECK` nunca se ejecutaron), concurrencia real, vinculación y consultas de integridad. Bloqueante: A1 | `audits/M2_QA_STAGING_CHECKLIST.md` |
| N-2 | ~~**M2.1 — consentimientos centralizados**~~ (cerrada en local; ver O) (libro único con evidencia, base legal para contactos sin cuenta, supresión comercial, compatibilidad con `UserMarketingPreference`). Sin iniciar; requiere aprobación | `context/M2_1_HANDOFF.md` |
| N-3 | **Política de retención, anonimización y supresión** (D-MKT-17): aprobarla antes de captar datos reales; el esquema ya la admite, la lógica no existe | D-MKT-17 |
| N-4 | **Edad mínima y elegibilidad comercial de menores** (D-MKT-16): resolver antes del registro público y los consentimientos | D-MKT-16 |
| N-5 | M3: registro con nombre, email, teléfono, ciudad y fecha de nacimiento obligatorios + «Completá tu perfil» (invocará `syncFromAccount`; sin backfill de cuentas existentes) | `audits/M2_CIERRE.md` |
| N-6 | M4: lectura/listados/fichas de contactos y permisos de MARKETING (hoy denegado por defecto); formularios de Actividades/Rentals (D-ACT-2) | D-MKT-17 |
| N-7 | Requisitos de seguridad para cualquier endpoint futuro que use los servicios de contactos: respuesta uniforme anti-enumeración, `requestKey` atada al servidor, rate limit/captcha, `tenantId` desde el servidor | `modules/contacts.md`, hallazgos H-3/H-4 |

## O. Marketing M2.1 — pendientes tras el cierre local (2026-12-02)

M2.1 (libro de consentimientos, servicios internos sin integrar) está **CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN PENDIENTE** ([`audits/M2_1_CIERRE.md`](../audits/M2_1_CIERRE.md)). Resuelve N-2, N-3 (contratos, no ejecución) y N-4 (D-MKT-19/20).

| # | Pendiente | Fuente |
|---|---|---|
| O-1 | **QA de integración de M2.1 en VPS staging:** aplicar `20261202150000_commercial_consent_ledger` con `migrate deploy` (CHECK, triggers, `sha256` en CHECK y FK compuestas nunca se ejecutaron), concurrencia real y consultas de integridad. Bloqueante: A1 | `audits/M2_1_QA_STAGING_CHECKLIST.md` |
| O-2 | ~~**M3:**~~ (hecho en local; ver P) registro público con 18+, «Completá tu perfil» y reconfirmación del consentimiento (texto versionado + `grantConsent`); registrar `ConsentModule` con el primer consumidor | `context/M3_HANDOFF.md` |
| O-3 | **M5 — integración con campañas:** escritura doble del libro y de `UserMarketingPreference`, baja por token en el libro, traducción autorizada de bajas heredadas, worker y audiencia sobre `CommercialEligibilityService`. Plan aparte con aprobación expresa; ninguna campaña nueva sin la nueva evaluación | `modules/consent.md` §5 |
| O-4 | **Doble opt-in operativo:** tabla de tokens (solo hashes), endpoints públicos con rate limit y respuesta uniforme, email de confirmación; baja para contactos sin cuenta, `List-Unsubscribe` y bounces (campañas Email) | `modules/consent.md` §4 |
| O-5 | **Retención/anonimización (D-MKT-19):** revisión jurídica, procedimiento ADMIN auditado, resolver la «información mínima de la baja» tras anonimizar (H-6) y la comprobación de registros económicos (H-7); sin eliminaciones automáticas hasta aprobar su implementación | `audits/M2_1_CIERRE.md` |
| O-6 | ~~Decidir si las acciones de ADMIN sobre el libro se duplican en `AuditLog` (H-5)~~ (resuelto en M3: `CONSENT_*` en la misma transacción) y fijar el texto legal del consentimiento (pendiente: revisión jurídica) | `audits/M2_1_CIERRE.md` |

## P. Marketing M3 — pendientes tras el cierre local (2026-12-02)

M3 (registro de consumidores, onboarding Google, «Completá tu perfil», consentimiento del titular) está **CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN PENDIENTE** ([`audits/M3_CIERRE.md`](../audits/M3_CIERRE.md)). Resuelve O-2 y parte de O-6.

| # | Pendiente | Fuente |
|---|---|---|
| P-1 | **QA de integración de M3 en VPS staging:** aplicar `20261202160000_m3_consumer_onboarding` (`migrate deploy`); CHECK, triggers y unicidades nunca se ejecutaron; flujo Google real, fragmento de URL y segundo `signIn` en navegador; concurrencia real | `audits/M3_QA_STAGING_CHECKLIST.md` |
| P-2 | **Revisión jurídica** del texto de consentimiento (preliminar para desarrollo local) y de las políticas de privacidad antes de habilitar el registro con usuarios reales; publicar el texto con `POST /admin/consent/text-versions` | `DECISIONS.md` D-MKT-29 |
| P-3 | **M4 — CRM y segmentación:** lectura/fichas de contactos con permisos de MARKETING, segmentación y exportación, formularios de Actividades/Rentals (D-ACT-2); panel de gestión de consentimientos | `context/M4_HANDOFF.md` |
| P-4 | **M5 — campañas sobre el libro:** audiencia y worker sobre `CommercialEligibilityService`; traducción autorizada de bajas heredadas; retirar la sección heredada «Comunicaciones» de `/me/account` (hoy convive con la tarjeta nueva) | `modules/consent.md` §5 |
| P-5 | Endurecer el registro público: captcha / limitador persistente (hoy en memoria por instancia); `applyRole` sigue tomando `tenantId` del body (preexistente, fuera de M3) | `audits/M3_CIERRE.md` H-3 |
| P-6 | Barrido de intenciones vencidas (hoy se resuelven al tocarlas) y de tickets de Google vencidos (hoy se limpian al emitir uno nuevo) | `audits/M3_CIERRE.md` |
| P-7 | Teléfonos anteriores quedan como identidades históricas del contacto (máx. 5); decidir si se retiran al cambiar el teléfono de la cuenta | `modules/contacts.md` |

## Q. Marketing M4 — pendientes tras el cierre local (2026-12-02)

M4 (CRM, contactos y segmentación) está **CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN Y RENDIMIENTO PENDIENTES** ([`audits/M4_CIERRE.md`](../audits/M4_CIERRE.md)).

| # | Pendiente | Fuente |
|---|---|---|
| Q-1 | **QA de integración y rendimiento de M4 en VPS staging:** aplicar `20261202170000_marketing_segments`; permisos con cuentas reales de dos tenants; auditoría; cuotas; `EXPLAIN` de filtros y del camino de candidatos con 1.000/5.000/20.000 contactos | `audits/M4_QA_STAGING_CHECKLIST.md` |
| Q-2 | Decidir tras medir: tope de 5.000 candidatos, `text_pattern_ops` para prefijos de email/teléfono, `pg_trgm` para nombre/ciudad, índice `(tenantId, contactId, occurredAt)` de interacciones, índices sobre `Contact` (nada de esto está autorizado hoy) | D-MKT-36, D-MKT-37 |
| Q-3 | Limitador **persistente/distribuido** para las cuotas de destinatarios y los límites de lectura de Marketing (hoy en memoria por instancia) | `audits/M4_CIERRE.md` H-6 |
| Q-4 | **Exportación** (CSV/Excel) y **audiencia de campaña**: requieren aprobación funcional específica (campos, quién, límites, auditoría) — M5 | D-MKT-34 |
| Q-5 | Confirmar con asesoría legal qué ve Marketing de contactos sin consentimiento (nombre, ciudad, edad; email y teléfono enmascarados) | `audits/M4_CIERRE.md` H-7 |
| Q-6 | Panel administrativo de consentimientos/supresiones, formularios de Actividades/Rentals (D-ACT-2), doble opt-in operativo y bajas de contactos sin cuenta (fuera de M4) | `context/M5_HANDOFF.md` |

## R. Marketing M5 — pendientes tras el cierre local (2026-12-02)

M5 (campañas Email, backend) está **CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN PENDIENTE; ENVÍO REAL DESHABILITADO** ([`audits/M5_CIERRE.md`](../audits/M5_CIERRE.md)). Resuelve Q-3 (limitador persistente) y Q-4 (audiencia de campaña) y O-3/P-4 en lo que toca al motor (la retirada visual queda en M5.1).

| # | Pendiente | Fuente |
|---|---|---|
| R-1 | **QA de integración de M5** (migración `20261202180000_marketing_campaigns`, Redis/Lua/BullMQ, SMTP real, carreras baja↔envío, recuperación ante caída del worker): ejecutar `audits/M5_QA_STAGING_CHECKLIST.md` A–I antes de activar `MARKETING_EMAIL_SENDING_ENABLED` | `M5_CIERRE` §9 |
| R-2 | ~~**M5.1 — portal visual:**~~ **HECHO en local** (`audits/M5_1_CIERRE.md`); pendiente QA de navegador (`audits/M5_1_QA_STAGING_CHECKLIST.md`). Antes: lista/detalle, editor de bloques, selector de publicaciones, previsualización (falta un endpoint que exponga `renderCampaignEmail`), plantillas, calendario, confirmación, resultados, botón de reenvío | `context/M5_1_HANDOFF.md` |
| R-3 | ~~**Retiro visual**~~ **HECHO en local** (D-MKT-51/53/54). Antes: de la creación de campañas de ADMIN (`/admin/campanas` solo historial) y de la sección heredada «Comunicaciones» de `/me/account`; decidir si se rechaza el opt-in heredado de `PATCH /me/marketing-preferences`; el motor heredado queda **cerrado por defecto** (`LEGACY_CAMPAIGN_ENGINE_ENABLED`) | D-MKT-41 |
| R-4 | Configuración del operador (todo cerrado por defecto): `MARKETING_EMAIL_SENDING_ENABLED`, presupuesto diario, remitentes autorizados, `MARKETING_UNSUBSCRIBE_SECRET`, `API_PUBLIC_URL`, límites; verificar SPF/DKIM/DMARC y los límites reales de DonWeb/Ferozo | `apps/api/.env.example` |
| R-5 | Rebotes asíncronos, quejas y entrega efectiva **no son observables con SMTP**: etapa de entregabilidad (contratos ya extensibles, sin webhooks); métricas avanzadas (M7) | D-MKT-42 |
| R-6 | Medir el rendimiento del tope de 5.000 destinatarios y del reconciliador (lote de 500) con datos reales | D-MKT-45 |
| R-7 | Error preexistente: `scripts/smoke-user-portal.ts(635)` (sintaxis) impide `tsc -p tsconfig.scripts.json` global; `web:lint` por `vitest` | `M5_CIERRE` §9 |
| R-8 | ~~Locales gastronómicos~~ **HECHO** (`GASTRO_LOCATION`, D-MKT-49). Pendiente: WhatsApp (M6); doble opt-in y baja de contactos sin cuenta; exportación (sin aprobar) | D-MKT-44, D-MKT-34 |
| R-9 | ~~**M5.2**: objetivo comercial (columna + migración), contactos externos, importación CSV/Excel, doble opt-in, captación, vinculación posterior~~ **HECHO en local** (D-MKT-55…69; migración octava sin aplicar). **M5.3 HECHO en local** (D-MKT-70…79): objetivos en la interfaz, segmentación avanzada, audiencias mixtas, campañas de captación e indicadores; ver `audits/M5_3_CIERRE.md` | `context/M5_3_HANDOFF.md` |
| R-10 | ~~**H-1 de M5.1**~~ **CERRADO en local** (D-MKT-54, `test:legacy-campaign-engine-retired`): motor heredado retirado; `LEGACY_CAMPAIGN_ENGINE_ENABLED` obsoleta | `audits/M5_1_CIERRE.md` §10 |
| R-11 | Aviso de cambios sin guardar también con el botón «Atrás» del navegador (hoy: cierre/recarga y enlaces) | `audits/M5_1_CIERRE.md` H-4 |
| R-12 | Calendario: navegación con flechas del teclado (hoy un botón por día) | `audits/M5_1_CIERRE.md` H-5 |
| R-13 | QA real de accesibilidad (teclado y lector de pantalla) y QA responsive (360 px) del portal de campañas | `audits/M5_1_QA_STAGING_CHECKLIST.md` H |
| R-14 | Validación real del `sandbox` y la CSP del iframe de vista previa en un navegador | `audits/M5_1_QA_STAGING_CHECKLIST.md` C |
| R-15 | QA de integración acumulado M1…M5.1 (PostgreSQL, Redis, SMTP, HTTP, navegador; migraciones solo por el operador) | `audits/M*_QA_STAGING_CHECKLIST.md` |
| R-16 | **QA de integración de M5.2** (PostgreSQL: CHECK y triggers de la octava migración; Redis: limitadores y cuotas; BullMQ/SMTP: correo de confirmación a un buzón de pruebas; HTTP multipart real; ZIP bomb real y memoria; navegador: asistente, `/suscribirme` y `/confirmar-suscripcion`) | `audits/M5_2_QA_STAGING_CHECKLIST.md` |
| R-17 | **Revisión jurídica bloqueante antes de datos reales:** texto de consentimiento, correo de confirmación (¿mensaje transaccional o comercial?), retención D-MKT-19, qué ve Marketing de contactos sin consentimiento, solicitud a contactos con evidencia de solicitud previa | `audits/M5_2_CIERRE.md` §10 |
| R-18 | Limitaciones de M5.2: estado «pendiente» del libro tras solicitudes vencidas (sin tarea de limpieza), importaciones simultáneas por tenant de mejor esfuerzo, tiempos de respuesta del alta pública (enumeración por temporización), token en el trabajo de la cola transaccional, sin CAPTCHA (D3) | `audits/M5_2_CIERRE.md` §10 |
| R-19 | ~~**H-12:** la baja por enlace de un contacto externo sin cuenta no escribía `REVOKED` en el libro~~ **HECHO en local** (D-MKT-80: `revokeConsent` SUBJECT sin usuario, misma transacción, `UNSUBSCRIBED_LINK` conservada). **Pendiente:** verificación real con PostgreSQL/Redis (checklist sección G) | `audits/M5_3_CIERRE.md` §16 |
| R-20 | **QA de integración de M5.3** (SQL real de `population`/`confirmation`/`declaredSource`, rendimiento, campañas de captación a un buzón de pruebas, indicadores contra la lista, navegador, 360 px, accesibilidad) | `audits/M5_3_QA_STAGING_CHECKLIST.md` |
| R-21 | **M6 (WhatsApp) postergada** tras M7→M8→M9→M9.1 (decisión del usuario 2026-12-03); atribución y métricas avanzadas siguen fuera de M7 | `context/M6_HANDOFF.md`, D-MKT-81 |
| R-22 | **M7 diferidos (D-MKT-82):** contactos/usuarios activos, género y provincia, tickets/órdenes e importes, desgloses por productor/local, aperturas, clics, entrega efectiva, conversión atribuida, historial de comunicaciones, índice `(tenantId, occurredAt)` del libro (medir con EXPLAIN en M8) | `audits/M7_S1_PLAN.md` |
| R-23 | **QA de integración de M7** (SQL real de los 6 endpoints, coincidencia con el CRM y los resultados de campañas, `EXPLAIN` de los conteos por fecha H-17/H-18, límites y Redis, permisos HTTP, navegador, 360 px, accesibilidad, comparación y zona horaria) | `audits/M7_QA_STAGING_CHECKLIST.md` |
| R-25 | **M8 cerrada (2026-12-03):** pendientes para M9: **H-34** (baja permanente accesible tras un consentimiento posterior; bloquea el Dictamen B), **H-25** (comandos de solo lectura sobre producción y decisión sobre una migración aditiva), H-29/H-30/H-36, índice `(tenantId, occurredAt)` del libro (opcional) y los casos NO EJECUTADOS de la matriz (compra/pago DEMO, scanner PWA, XLSX, campaña de 5.000, accesibilidad) | `audits/M8_CIERRE.md`, `context/M9_HANDOFF.md` |
| R-24 | **M8** (auditoría integral con Docker local, riesgos de migración e integridad) → M9 (producción) → M9.1 (QA operador/cliente), sin iniciar | `context/M8_HANDOFF.md` |

## S. Mapa gastronómico — ajustes finales y lanzamiento de Gastronomía (2026-12-08)

| # | Pendiente | Referencia |
|---|---|---|
| S-1 | **Infraestructura local:** la base de desarrollo (`yo-te-invito-postgres`, `:5433`) está **desincronizada** del repo (8 migraciones de Marketing sin aplicar y una migración registrada que ya no existe en `prisma/migrations`). No se tocó; las suites de integración corren en el entorno aislado M8 (`docker/m8`). Resolver por separado (sin reset sin autorización). | este informe |
| S-2 | **QA manual:** F3 en escritorio con Google real (modo expandido, pantalla completa, modo normal), F2 sin sesión en producción, F1 (icono del botón) en móvil/escritorio, claro/oscuro. | `context/NEXT_CHAT_MAPA_UX_HANDOFF.md` §10 |
| S-3 | Deploy de F2/F3 (build shared → API → web; sin migraciones) solo con autorización del operador sobre el SHA completo. | `PROJECT_INVARIANTS.md` S3–S4 |
