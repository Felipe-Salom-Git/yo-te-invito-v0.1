---
paths:
  - "apps/api/scripts/**"
  - "e2e/**"
  - "playwright.config.ts"
---
# Pruebas, smokes y E2E

Referencia: `docs/guides/SMOKE_TESTS_GUIDE.md`, `docs/dev/SCRIPTS.md`, `docs/rules/PROJECT_INVARIANTS.md` (S6, S7, P2).

- Smokes/E2E exigen credenciales explícitas (`SMOKE_*`, `E2E_*`); sin `@demo.local` ni datos demo por defecto.
- Revisar qué toca cada script antes de ejecutarlo (muchos usan PostgreSQL o escriben datos); nunca contra producción.
- Distinguir PASS por unidad/dispatch de PASS de integración con DB; registrar «NO EJECUTADO» cuando no se corrió.
- `nx test` y `pnpm test` son no-ops: no usarlos como evidencia.
- Playwright escribe en `playwright-report/` y `test-results/` (ignorados por Git).
