# M1-S4 — Portal interno de Marketing

Fecha: 2026-12-02 · Rama: `staging` · Estado: **cerrado localmente. Lógica verificada con pruebas unitarias; renderizado en navegador, sesión real y PostgreSQL NO EJECUTADOS.** Sin push, sin deploy, migraciones **no aplicadas**.
Módulo: [`../modules/marketing-portal.md`](../modules/marketing-portal.md) · Decisión `D-MKT-11`.

## 1. Implementado
- **`/marketing`** en un grupo de rutas propio `(marketing)` (fuera de `(portal)`), con puerta de acceso que consulta `GET /marketing/me` y no muestra nada de la cuenta antes de la respuesta del servidor.
- **Chrome:** cabecera con nombre y rol, «Cerrar sesión», sidebar de escritorio, panel móvil, ADMIN con «← Volver a Administración»; entrada «Portal Marketing» en el nav de `/admin`.
- **Navegación** General · Contactos · Comunicación · Planificación · Análisis: solo «Dashboard» disponible; el resto «Próximamente», deshabilitado y sin enlace. **Sin datos ficticios, métricas ni endpoints nuevos** (solo se consume el `GET /marketing/me` de M1-S2).
- **Separación visual del staff:** navbar sin carro, sin enlaces públicos ni menú de consumidor, sin consultas `me/*`; menú de MARKETING = «Portal Marketing» + «Cerrar sesión» (`/marketing/logout` → `/marketing/login`); sin footer público; `/me` redirige a MARKETING al portal (S3); sin opciones de contraseña propia.
- **Login:** `/marketing/login` redirige al portal si ya hay sesión de staff/ADMIN; el cierre de sesión de staff vuelve al acceso interno.
- No se tocó `RolesGuard`, `auth/`, `common/guards/` ni `apps/web/lib/auth/`; sin cambios de backend ni de schema.

## 2. Archivos
Nuevos: `apps/web/app/(marketing)/marketing/{layout,page}.tsx`, `app/(auth)/marketing/logout/page.tsx`, `components/marketing/*` (7), `lib/marketing/{portalGate,marketingNavConfig,staffChrome,marketingPortal.assert}.ts`, `lib/query/marketing.ts`. Modificados (acotados): `components/Navbar.tsx`, `components/NavbarUserMenu.tsx`, `lib/navigation/{portalNavConfig,userNavConfig,footerVisibility}.ts`, `app/(auth)/marketing/login/page.tsx`, `lib/query/keys.ts`, `repositories/{interfaces,ApiRepository}.ts`, `apps/api/package.json` (script de prueba).

## 3. Verificaciones de seguridad y navegación
| Verificación | Cómo | Resultado |
|---|---|---|
| Acceso directo a `/marketing` sin sesión → `/marketing/login?callbackUrl=…` | Matriz del gate (3 estados de sesión × 11 roles × 6 respuestas = 198 combinaciones) | PASS (unitaria) |
| Acceso mediante `/marketing/login` → `/marketing` o callback seguro | `resolvePostLoginHref` + test de home por rol | PASS (unitaria) |
| ADMIN accede y vuelve a `/admin` | Matriz + nav ADMIN | PASS (unitaria); navegación real NO EJECUTADA |
| Otros roles no entran (USER, SCANNER, PRODUCER_*, GASTRO, HOTEL, REFERRER, desconocido) | Matriz: `redirect-home` para toda respuesta del servidor; nunca `ready` | PASS (unitaria) |
| Suspendida/revocada/eliminada/rol removido/otro tenant | El servidor responde 401/403 (`MarketingGuard`, M1-S2/S3) → pantalla terminal | Lógica PASS; respuesta real del servidor NO EJECUTADA (requiere PostgreSQL migrado) |
| Expiración o revocación de sesión | 401 → `session-invalid` (el watcher global cierra la sesión); 403 → `forbidden`; refetch al enfocar la pestaña | Lógica PASS; comportamiento en navegador NO EJECUTADO |
| Ausencia de bucles | Los redirects solo van a `/marketing/login` (no redirige si no hay sesión) o al portal propio del rol; las denegaciones son terminales; el login solo redirige cuando hay una sesión de staff/ADMIN presente y, si el servidor la rechaza, el gate no vuelve al login | PASS (unitaria, propiedad verificada por la matriz) |
| Sin exposición de datos durante la carga | Todas las decisiones salvo `ready` renderizan solo un loader neutro o una pantalla de denegación | PASS (revisión + matriz); no verificado visualmente |

## 4. Pruebas
| Comando | Resultado |
|---|---|
| `test:web-marketing-portal` (245 aserciones, lógica pura) + mutación de control (el gate dejaba pasar un `forbidden` → el test falla; restaurado) | PASS |
| Regresión: `test:marketing-access` 73, `test:marketing-staff-admin` 112, `test:marketing-consumer-separation` 80, `test:web-e32-auth-refresh` 43, `test:web-public-freshness` 65 | PASS |
| `pnpm --filter web run build` (genera `/marketing`, `/marketing/login`, `/marketing/logout`, `/admin/marketing-staff`) | PASS |
| builds api/scanner/shared, `nx lint` shared/api/scanner | PASS |
| `web` `tsc --noEmit` | FAIL **preexistente**: solo `vitest` en `subcategoryRailThreshold.test.ts` (sin corregir) |

### NO EJECUTADAS
Renderizado y estilos (claro/oscuro, responsive 400 px, panel móvil, foco y teclado); login real por username y redirecciones en navegador; respuestas reales de `/marketing/me` con cada rol y estado; expiración/revocación de sesión en un navegador; PostgreSQL con las 2 migraciones; accesibilidad con lector de pantalla.

## 5. Incidencias y límites
- **Tema claro:** el sitio fuerza `<html class="dark">` y el tema claro está diferido (BACKLOG); el portal usa los tokens del proyecto para adaptarse cuando exista. No se implementó selector de tema.
- **Primera carga:** el portal depende de la sesión de NextAuth y de `/marketing/me`; hasta que respondan se ve un loader (diseño intencional).
- Un MARKETING con sesión válida que visita rutas públicas escribiendo la URL las ve (el backend no las restringe); lo que se aplicó es la ocultación de navegación y las restricciones de backend de S3.
- Diagnósticos del editor sobre props de función en componentes `use client` (patrón ya existente en el repo; sin efecto en build).
- `web:lint`: error de `vitest` preexistente documentado.
- `repositories/interfaces.ts` sigue por encima del límite de tamaño por historia previa (+6 líneas).

## 6. Pendiente para S5
Pruebas finales de integración en staging (PostgreSQL, HTTP, navegador), checklist de QA y handoff de M2.
