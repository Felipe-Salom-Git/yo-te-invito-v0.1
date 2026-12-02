# Portal interno de Marketing — `/marketing` (M1-S4)

Web: `apps/web/app/(marketing)/marketing/`, `apps/web/components/marketing/`, `apps/web/lib/marketing/`. Decisiones: `D-MKT-8`, `D-MKT-11` ([`DECISIONS.md`](../decisions/DECISIONS.md) §7). Acceso y matriz: [`marketing-access.md`](./marketing-access.md) · cuentas: [`marketing-staff-accounts.md`](./marketing-staff-accounts.md).

## Propósito
Portal independiente para el staff `MARKETING` y, dentro de su tenant, el `ADMIN`. En M1 solo contenía el **dashboard inicial**; M4 agregó contactos, segmentos y destinatarios y **M5.1** las campañas Email, plantillas, resultados, calendario y remitentes ([`marketing-campaigns-portal.md`](./marketing-campaigns-portal.md)). Esta sección describe la base de M1 (sin datos ni métricas); el resto de las herramientas figura como «Próximamente» y no se puede abrir.

## Piezas
| Archivo | Responsabilidad |
|---|---|
| `app/(marketing)/marketing/layout.tsx`, `page.tsx` | Grupo de rutas propio, **fuera de `(portal)`**: el `ProtectedLayout` genérico (que redirige a `/login`) no aplica. |
| `components/marketing/MarketingPortalGate.tsx` | Puerta de acceso: pide `GET /marketing/me` (el servidor decide) y no muestra nada hasta tener la respuesta. |
| `lib/marketing/portalGate.ts` | Decisión **pura** (sesión × rol × respuesta del servidor) → `loading` · `redirect-login` · `redirect-home` · `forbidden` · `session-invalid` · `error` · `ready`. |
| `components/marketing/MarketingPortalShell.tsx`, `MarketingNavList.tsx` | Cabecera con identidad y rol, «Cerrar sesión», sidebar de escritorio y panel móvil. ADMIN además ve «← Volver a Administración». |
| `lib/marketing/marketingNavConfig.ts` | Navegación: General · Contactos · Comunicación · Planificación · Análisis. Solo «Dashboard» tiene `href`; las demás son «Próximamente» sin enlace. |
| `components/marketing/MarketingDashboard.tsx` | Saludo y tarjetas deshabilitadas «Próximamente». **Sin contadores, métricas ni datos de ejemplo.** |
| `app/(auth)/marketing/login`, `…/logout` | Acceso con usuario propio y cierre de sesión del staff (vuelve a `/marketing/login`). |
| `lib/marketing/staffChrome.ts` + `components/Navbar*.tsx` | Navbar de staff: sin carro, sin enlaces públicos, sin menú de consumidor, sin consultas `me/*`. |

## Reglas
- **El servidor autoriza:** `GET /marketing/me` pasa por `MarketingGuard` (rol MARKETING|ADMIN, estado ACTIVE, staff no revocado, tenant activo, sesión no revocada). La UI solo evita mostrar datos antes de esa respuesta.
- **Sin bucles de redirección:** no autenticado → `/marketing/login`; rol no permitido → su propio portal (nunca `/marketing`); cuentas suspendidas/revocadas/eliminadas y sesiones rechazadas (401/403) → **pantalla terminal sin redirección**. `/marketing/login` con una sesión de staff/ADMIN presente en el navegador → `/marketing` (el servidor la verifica a continuación; si la rechaza, el gate muestra una pantalla terminal y no vuelve al login).
- **Revocación en vivo:** la consulta no se reintenta y se refresca al volver a la pestaña; ante 403 el contenido desaparece.
- **Staff ≠ consumidor:** el menú de MARKETING solo ofrece «Portal Marketing» y «Cerrar sesión»; no hay navegación a otros portales. Complementa (no sustituye) el rechazo 403 del backend (M1-S3). ADMIN y demás roles conservan su experiencia.
- **Acceso desde ADMIN:** entrada «Portal Marketing» en el nav de `/admin`.
- **Tema:** usa los tokens de color del proyecto (`bg-bg`, `text-text`, `border-border`…). El sitio fuerza hoy el tema oscuro (`<html class="dark">`); el tema claro sigue diferido (BACKLOG).

## Pruebas
`pnpm --filter api run test:web-marketing-portal` — lógica pura (matriz completa del gate, navegación, menús, navbar). Renderizado, responsive y sesión real: **NO EJECUTADO** (ver [`../audits/M1_S4_MARKETING_PORTAL.md`](../audits/M1_S4_MARKETING_PORTAL.md)).
