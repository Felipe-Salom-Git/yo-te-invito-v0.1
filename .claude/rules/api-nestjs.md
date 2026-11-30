---
paths:
  - "apps/api/src/**/*.ts"
---
# API NestJS

Reglas completas: `docs/rules/PROJECT_INVARIANTS.md` (A1–A7) y `PROJECT_RULES.md` §5.

- Controllers solo HTTP + validación Zod (body, query y params); la lógica va en services; Prisma solo persistencia.
- Autorización siempre en servidor (rol, tenant, membership). `?profileId=` es contexto de navegación, no autorización: resolver recurso → perfil → `assertCanOperateProfile`.
- No inventar modelos Prisma: leer `apps/api/prisma/schema.prisma`. Estados y valores repetidos como enums/constantes.
- Dinero: `BigInt` en centavos, `string` en la API, `Decimal` para multiplicadores, redondeo half-up. CASH y BARTER nunca se suman como «cobrado».
- Transaccional ≠ marketing: no mezclar `EmailQueueService`/notificaciones con campañas.
- Tickets/órdenes pagadas solo se emiten vía `OrderFulfillmentService`.
- Reutilizar antes de crear; archivos de ~300–400 líneas como máximo.
- Decisiones de dominio (gastro, cupones, liquidaciones, marketing): `docs/decisions/DECISIONS.md`; no reabrirlas sin evidencia técnica.
