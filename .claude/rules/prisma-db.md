---
paths:
  - "apps/api/prisma/**"
---
# Prisma y base de datos

Referencia: `docs/decisions/DECISIONS.md` §10, `docs/rules/PROJECT_RULES.md` §3.3, `docs/backend/PRISMA_SCHEMA_GENERATION_GUIDE.md`.

- No modificar `schema.prisma` ni crear migraciones sin plan aprobado (explicación, impacto de migración, compatibilidad hacia atrás).
- Preferir migraciones aditivas; una relajante o destructiva exige aprobación explícita y plan de forward-fix. Nunca editar migraciones ya existentes.
- Nunca ejecutar `prisma migrate dev|deploy|reset`, `db:migrate`, `db:seed`, `db:reset-dangerous` ni `db:cleanup-content` sin autorización expresa; contra producción, jamás desde el agente (solo `npx prisma migrate deploy` ejecutado por el operador).
- Seguro y sin DB: `pnpm --filter api exec prisma validate`.
- El Postgres local del operador registra `20260324103000_referrer_self_onboarding_fields`, ausente del repo: no resolver automáticamente.
- Conservar la cuenta maestra del operador en scripts y limpiezas.
