# Etapa 3 · Slice 3 — Perfil de Claude Code y medición de contexto

**Rama:** `chore/claude-code-workspace` · **Base:** Slice 2 `05ba9d6`. Claude Code v2.1.326, Sonnet 5.5.

## Componentes del perfil

| Componente | Tamaño | Carga |
|---|---|---|
| `CLAUDE.md` (raíz) | 56 líneas, 5,4 KB | Al inicio |
| `.claude/settings.json` | `autoMemoryEnabled: false` | Al inicio |
| `.claude/rules/*.md` (7: api-nestjs, prisma-db, web-nextjs, scanner-pwa, auth-security, shared-contracts, tests-qa) | 6,5 KB en total | Condicionada por `paths:` al leer/editar archivos coincidentes |
| Skills / agentes del proyecto | 0 | — |

Sintaxis de `paths:` y de `autoMemoryEnabled` contrastada con la documentación oficial de Claude Code (memory, settings, claude-directory).

## Medición de contexto inicial (sesión limpia, mismo modelo)

| Métrica | Línea base (Slice 1) | Con perfil | Variación | Origen |
|---|---|---|---|---|
| Contexto inicial | 37.900 tokens | 39.800 tokens | +1.900 | Medida por el usuario con `/context` |
| Memory files | 678 tokens (1 archivo) | 3.200 tokens (2 archivos) | +2.522 | Medida por el usuario |
| Skills | 2.600 tokens (17) | 17, sin variación | 0 | Medida por el usuario |
| MCP tools | 707 tokens (10) | 10, sin variación | 0 | Medida por el usuario |

Observación: el aumento de memory files (+2.522) supera el del total (+1.900); la diferencia (~600 tokens) no está explicada por los datos disponibles (posible redondeo del desglose o categorías que se compensan). No se especula más.

## Comprobaciones reportadas por el usuario (no automatizadas)

- `CLAUDE.md` global y del proyecto reconocidos.
- Auto-memory desactivada.
- `prisma-db.md` se cargó al leer `schema.prisma` (carga condicional por ruta).
- Sin modificaciones ni operaciones contra la base de datos.

## No verificado

Carga condicional del resto de rules (solo se comprobó `prisma-db.md`); tokens individuales por rule.
