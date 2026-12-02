# Módulo `rate-limit` — limitador distribuido (M5-S2, D-MKT-46)

Ubicación: `apps/api/src/common/rate-limit/`. Módulo global (`RateLimitModule`), registrado en `AppModule`.

| Pieza | Función |
|---|---|
| `RedisRateLimitStore` | Ventana deslizante atómica en un único script Lua sobre un sorted set; reloj `TIME` de Redis; `ioredis` (ya instalado); sin cola offline (falla rápido) |
| `MemoryRateLimitStore` | Misma semántica en memoria: **solo** pruebas y opt-in local explícito `RATE_LIMIT_DEV_MEMORY=1` (ignorado con `NODE_ENV=production`) |
| `RateLimiterService` | `consume` / `enforce` (429 limitado, **503 si el limitador no responde**) / `release` / `settle` / `consumeBestEffort` |
| `RATE_RULES` | Todas las reglas con ámbito único; reglas M4 migradas y reglas de campañas M5; presupuesto de envío (`sendBudgetRule`) |

Reglas de uso:
- Clave `rl:v1:<tenant>:<ámbito>:<sujeto>`: aislamiento por tenant, operación y usuario. Las claves técnicas públicas usan `hashAbuseKey` (hash unidireccional, TTL de la ventana; **no** es evidencia de consentimiento ni se guarda).
- **Falla cerrado:** sin `REDIS_URL` (y sin opt-in local) o con Redis caído, las operaciones sensibles se bloquean. No existe respaldo en memoria permisivo.
- **Única excepción deliberada:** la baja pública (`consumeBestEffort`): una indisponibilidad del limitador no pierde una revocación válida ni la informa como registrada si no lo fue; se aplica una ventana local por instancia como protección anti-inundación y el resultado se marca `degraded`. El token de baja tiene 256 bits y se busca por hash, de modo que el límite es antiabuso, no el control de acceso.
- Reservas: `consume` devuelve una reserva; `release` la devuelve íntegra (intento fallido), `settle` la ajusta al costo real (p. ej. filas realmente entregadas).
- Migrado a este limitador: listado, ficha, estadísticas, segmentos (lectura, escritura, vista previa) y la cuota de destinatarios de M4 (`MarketingQuota`).

Pruebas: `pnpm --filter api run test:rate-limiter` (almacén en memoria y cliente falso). **NO EJECUTADO:** el script Lua y el comportamiento con un Redis real, multiinstancia y reinicios (checklist M5, sección Redis).
