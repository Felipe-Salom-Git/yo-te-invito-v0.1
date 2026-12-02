# Módulo `marketing-contacts` — CRM de solo lectura para Marketing (M4)

Estado: **S2 implementado en local** (listado, ficha e historial); segmentos, destinatarios e indicadores llegan en S4. Decisiones: D-MKT-32…38 ([`DECISIONS.md`](../decisions/DECISIONS.md)). Plan: [`M4_S1_PLAN`](../audits/M4_S1_PLAN.md). Migración `20261202170000_marketing_segments` **sin aplicar**. Todo lo que requiere PostgreSQL/HTTP/navegador es **NO EJECUTADO**.

## 1. Piezas
| Pieza | Ubicación | Función |
|---|---|---|
| Contratos | `packages/shared/src/marketing/` | `contactFiltersSchema`, paginación, máscaras (`maskEmail`/`maskPhone`), cotas de edad y cumpleaños, tipos de respuesta, estado de consentimiento a mostrar, segmentos |
| `ContactEligibilityBatchService` | `apps/api/src/modules/marketing-contacts/` | Elegibilidad por lotes (≤ 1.000 ids por `IN`), mismas funciones puras que el evaluador individual; sin N+1 |
| `MarketingContactsService` | ídem | Listado, ficha, historial; camino SQL y camino de candidatos |
| `MarketingAudit` | ídem | Auditoría sin PII (`AuditLog`) |
| `MarketingContactsController` | ídem | `GET /marketing/contacts`, `/:id`, `/:id/interactions`; `JwtOrDevAuthGuard` + `MarketingGuard` |

## 2. Reglas
- **Solo lectura:** ningún método escribe contactos, identidades, interacciones, consentimientos, preferencias ni usuarios (verificado por `test:marketing-contacts-static` y `test:marketing-contacts`).
- **Tenant** siempre del guard (base de datos); un id de otro tenant responde `NOT_FOUND`, igual que uno inexistente.
- **Listado:** email y teléfono enmascarados en backend; sin fecha de nacimiento, ids internos, tokens ni datos económicos. Tope de 50 por página y profundidad 5.000; 90 consultas/min por usuario (memoria por instancia).
- **Ficha e historial:** datos completos; la auditoría (`MARKETING_CONTACT_VIEWED`, `MARKETING_CONTACT_HISTORY_VIEWED`) se escribe **antes** de devolverlos: si falla, no se entregan. Metadatos: ids y rol, nunca PII.
- **Filtros SQL:** nombre, ciudad, cuenta, incorporación, edad (rango de `birthDate`), verificación, email/teléfono por prefijo. **Candidatos (≤ 5.000):** consentimiento, elegibilidad, cumpleaños, fuente, última interacción; por encima del tope la respuesta es `calculation.complete=false`, `total=null`, sin ítems.
- **Precondiciones SQL necesarias:** `GRANTED` (elegibles/otorgado), `REVOKED`, `SUPPRESSED`; los filtros negativos (`eligibleEmail=false`, `NONE`, `PENDING`, `LEGACY_UNVERIFIED`) no usan precondición.
- **Origen** = `sourceChannel` de la primera interacción (sin interacciones → «sin dato»); **última interacción** = máximo `occurredAt`. No hay intereses, conversiones ni fuentes inventadas.
- La intención pendiente del registro y la preferencia heredada se muestran como informativas; **nunca** habilitan.

## 3. Pruebas
`test:marketing-shared` (contratos puros), `test:marketing-eligibility-batch` (equivalencia con el evaluador individual: matriz + 3 historiales aleatorios reproducibles + presupuesto de consultas), `test:marketing-contacts` (servicio con Prisma en memoria), `test:marketing-contacts-static` (guards, solo lectura, sin exportación, forma de la migración). Ninguna prueba mide rendimiento real de PostgreSQL.

## 4. Interfaz (M4-S3)
- Rutas del portal `(marketing)`: `/marketing/contactos` (listado) y `/marketing/contactos/[id]` (ficha); «Base de contactos» activa en la navegación.
- El estado (filtros, orden, página) vive en la URL; los parámetros desconocidos (incl. `tenantId`) o inválidos se descartan antes de pedir datos. Los filtros se aplican con «Aplicar» (sin una petición por tecla).
- `ContactsPageClient`: tarjetas responsivas, estados de carga, vacío, error (nunca «vacío» ante un error) y «cálculo no completado» (más de 5.000 candidatos: sin lista ni total).
- `ContactDetailClient`: datos personales, identidades, consentimiento y motivos por canal, intención pendiente y preferencia heredada informativas, últimas 20 interacciones y «Ver historial completo» (auditado, bajo demanda). La ficha no se refresca al enfocar la pestaña (cada apertura se audita).
- La UI solo traduce códigos del backend (`lib/marketing/contactsView.ts`); no contiene reglas de elegibilidad, consentimiento ni edad. Prueba: `test:web-marketing-contacts` (lógica pura + escaneo de fuentes; **sin renderizado ni navegador**: NO EJECUTADO).
