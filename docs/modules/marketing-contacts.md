# Módulo `marketing-contacts` — CRM de solo lectura para Marketing (M4)

Estado: **S2–S4 implementados en local** (listado, ficha e historial; segmentos compartidos, destinatarios elegibles e indicadores). Decisiones: D-MKT-32…38 ([`DECISIONS.md`](../decisions/DECISIONS.md)). Plan: [`M4_S1_PLAN`](../audits/M4_S1_PLAN.md). Migración `20261202170000_marketing_segments` **sin aplicar**. Todo lo que requiere PostgreSQL/HTTP/navegador es **NO EJECUTADO**.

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

## 5. Segmentos, destinatarios e indicadores (M4-S4)
| Endpoint | Función |
|---|---|
| `GET/POST /marketing/segments`, `GET/PATCH/DELETE /marketing/segments/:id` | Segmentos **compartidos** y **dinámicos** (solo filtros JSON versionados; sin cantidades persistidas) |
| `GET /marketing/segments/:id/preview` | Cantidades de hoy: coincidentes y elegibles para Email (`null` si el cálculo no se completa) |
| `GET /marketing/contacts/recipients` | **Vista** paginada (≤ 50) de destinatarios elegibles por filtros o `segmentId`; enmascarada; sin descarga |
| `GET /marketing/contacts/stats` | Indicadores del dashboard; los no calculables lo dicen (`NOT_COMPUTABLE`), nunca un cero |

- **Permisos (D-MKT-33):** todo el equipo lee y usa cualquier segmento del tenant; ADMIN edita/elimina cualquiera; MARKETING solo los suyos (`SEGMENT_FORBIDDEN` en el servidor). Un segmento de otro tenant responde `SEGMENT_NOT_FOUND`, igual que un id inexistente.
- **Ciclo de vida de la cuenta creadora:** `createdByUserId` es `ON DELETE SET NULL` con instantánea de rol y nombre; suspender/revocar/eliminar a la persona no afecta al segmento ni bloquea su baja.
- **Eliminación lógica:** `deletedAt/deletedByUserId`, `activeNameKey = NULL` (libera el nombre); una edición nunca resucita un segmento eliminado (`updateMany ... deletedAt: null`).
- **Auditoría transaccional:** alta, edición y baja escriben su `AuditLog` en la misma transacción; si falla, se revierte. Metadatos: ids, rol y nombres de campos/filtros, nunca valores.
- **Destinatarios (D-MKT-34):** auditoría `MARKETING_RECIPIENTS_VIEWED` **antes** de entregar las filas; cuota por persona (30 consultas/10 min y 1.000 filas/hora, en memoria por instancia: limitador persistente pendiente); el intento fallido no consume cuota. `matchingTotal` (coinciden) y `total` (elegibles) van separados. Sin CSV, Excel, portapapeles ni envío.
- **Indicadores:** totales y vinculados/sin cuenta (conteos exactos), nuevos en 30 días, elegibles, sin consentimiento (= total − otorgado − revocado − suprimido), revocados, cumpleaños elegibles próximos (30 días) y origen. «Contactos capturados» **no** es el total de usuarios. WhatsApp: no disponible.
- **Interfaz:** dashboard con indicadores reales y enlaces filtrados; `/marketing/segmentos` (crear desde la base de contactos con «Guardar como segmento», calcular cantidades a pedido, editar, eliminar con confirmación) y `/marketing/destinatarios` (carga explícita; cada lectura se audita).
- **Pruebas:** `test:marketing-segments` (permisos, tenant, auditoría transaccional, eliminación lógica, ciclo de vida del creador, vista previa dinámica, cuota, indicadores, tope de 5.000), `test:web-marketing-contacts` y `test:web-marketing-portal`. Build web y `tsc` de `api` PASS. PostgreSQL/HTTP/navegador **NO EJECUTADOS**.

## 6. Endurecimientos de la auditoría (M4-S5)
- Un segmento **no puede guardar `email` ni `phone`** (identificadores directos compartidos con todo el equipo); el botón «Guardar como segmento» no aparece con esos filtros.
- `GET /marketing/contacts` rechaza `segmentId` (400): el segmento solo se aplica en `/recipients` (evita mostrar «todos» como si fuera el segmento).
- Todas las rutas responden `Cache-Control: private, no-store`.
- Informe: [`M4_CIERRE`](../audits/M4_CIERRE.md) · QA y rendimiento pendientes: [`M4_QA_STAGING_CHECKLIST`](../audits/M4_QA_STAGING_CHECKLIST.md).
