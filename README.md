# Yo Te Invito

Ticketing platform monorepo — Nx + pnpm.

## Documentación

No hace falta leer toda la documentación antes de trabajar: se consulta lo relevante a cada tarea.

- Índice de documentación: [docs/README.md](docs/README.md)
- Estado actual y pendientes: [docs/roadmap/STATUS.md](docs/roadmap/STATUS.md) · [docs/roadmap/BACKLOG.md](docs/roadmap/BACKLOG.md)
- Reglas del proyecto: [docs/rules/](docs/rules/) (permanentes: [PROJECT_INVARIANTS.md](docs/rules/PROJECT_INVARIANTS.md))
- Decisiones cerradas: [docs/decisions/DECISIONS.md](docs/decisions/DECISIONS.md)
- Handoff activo: [docs/context/NEXT_CHAT_HANDOFF.md](docs/context/NEXT_CHAT_HANDOFF.md)
- Arquitectura: [docs/architecture/](docs/architecture/) · Contratos de API: [docs/api/API_CONTRACTS.md](docs/api/API_CONTRACTS.md)

## Quick start

```bash
# Install dependencies
pnpm install

# Start development servers
pnpm dev
# OR run individually:
# pnpm dev:api     (http://localhost:3001)
# pnpm dev:web     (http://localhost:3000)
# pnpm dev:scanner (http://localhost:3002)
```

## Database

Postgres runs on host port **5433** (HOST:5433 → CONTAINER:5432).

```bash
pnpm db:up       # Start Postgres (Docker)
pnpm db:migrate  # Run Prisma migrations
pnpm db:reset-dangerous -- --confirm  # Wipes entire DB (dangerous)
pnpm db:studio   # Open Prisma Studio (optional)
pnpm db:down     # Stop containers
```

## Slice 01 Smoke Tests

Checklist histórico (legacy): [docs/archive/legacy/guides/slices-smoke/BOOTSTRAP_SMOKE_TEST.md](docs/archive/legacy/guides/slices-smoke/BOOTSTRAP_SMOKE_TEST.md). Guías vigentes: [docs/guides/README.md](docs/guides/README.md).
