---
paths:
  - "packages/shared/src/**"
---
# Contratos compartidos (`packages/shared`)

- Fuente única de Zod, enums y contratos. Compilar (`pnpm --filter shared run build`) antes de la API y las apps.
- No versionar salidas de `tsc` bajo `src/` (`.js`, `.js.map`, `.d.ts`): la emisión va a `packages/shared/dist`.
- Cambiar un contrato afecta a api, web y scanner: validar cada build afectado.
- Dinero: ver `docs/rules/PROJECT_INVARIANTS.md` A7.
