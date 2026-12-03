# M8‑S4 — Informe de rendimiento e índices (H‑17 / H‑18)

Fecha: 2026‑12‑03. Entorno: PostgreSQL 16.13 en Docker local (contenedor `yti-m8-postgres`, sin límites de CPU/memoria configurados, disco local de un portátil), base desechable `yti_m8_test_perf` con las 124 migraciones. **No extrapolable al VPS de producción**: hardware, `shared_buffers`, concurrencia y caché son distintos. Script: `docker/m8/http/perf-explain.mjs`; datos: `docker/m8/sql/perf-seed.sql` (ficticios; FKs relajadas con `session_replication_role=replica` **solo para sembrar**, los CHECK siguen vigentes).

## 1. Volumen sembrado
2 tenants (80 % / 20 %), fechas repartidas en ~400 días. `Contact` 20.000 · `ContactIdentity` 20.000 · `ContactInteraction` 20.000 · `CommercialConsentEvent` **74.286** (34 MB) · `UserFavorite` 100.000 (26 MB) · `GastroDiscountClaim` 100.000 (68 MB) · `ActivityCouponClaim` 50.000 (25 MB) · `UserExpectedEvent` 100.000 (20 MB) · `Review` 50.000 (17 MB). `ANALYZE` ejecutado.

## 2. Resultados (`EXPLAIN (ANALYZE, BUFFERS)`, ms de ejecución)
| Consulta (tenant `perf-a`) | Sin índice nuevo | Con `(tenantId, fecha)` | Plan sin índice |
|---|---|---|---|
| Libro: conteo 30 días | 22,5 | **0,6** | Seq Scan |
| Libro: conteo 12 meses | 17,1 | 6,1 | Seq Scan → Index Only Scan |
| Libro: eventos por acción, 30 días | 14,8 | 3,8 | HashAggregate / Seq Scan |
| Libro: lectura de fechas del período (tope 50.000) | 20,6 | 17,0 | Seq Scan |
| `UserFavorite` 30 d / 12 m | 18,9 / 13,4 | 3,5 / 14,1 | Seq Scan |
| `GastroDiscountClaim` 30 d / 12 m | 20,9 / 15,4 | 4,4 / 14,8 | Seq Scan |
| `ActivityCouponClaim` 30 d / 12 m | 9,2 / 11,6 | 2,6 / 10,4 | Seq Scan |
| `UserExpectedEvent` 30 d / 12 m | 13,7 / 18,2 | 2,2 / 17,0 | Seq Scan |
| `Review` 30 d / 12 m | 7,5 / 9,9 | 1,8 / 9,0 | Seq Scan |
| Contactos: altas 30 d | 2,1 | 0,8 | usa `Contact_tenantId_createdAt_idx` (ya existe) |
| Contactos: ciudades (GROUP BY, tope 5.001) | 3,8 | 3,3 | HashAggregate |
| CRM: email por prefijo (`LIKE 'perf1%'`) | 4,0 | 1,7 | **Seq Scan** (no usa el índice por la colación; M4‑E2) |
| CRM: nombre `ILIKE '%…%'` | 5,7 | 5,5 | Seq Scan |
| CRM: externos con captura (`EXISTS`) | 11,0 | 7,7 | Seq Scan (hash semi‑join) |
| Elegibilidad por lotes (último evento de 1.000 contactos) | 15,8 | 14,5 | Sort + índice del libro existente |

## 3. Conclusiones
- **Todas las consultas medidas responden en < 25 ms** con ~74 mil eventos y 100 mil filas por tabla de actividad. A este volumen **no hay un problema de rendimiento que bloquee** M7 ni los listados.
- H‑17 (libro sin `(tenantId, occurredAt)`) y H‑18 (tablas de actividad sin índice por fecha): confirmados como **Seq Scan**. El índice reduce los conteos de **30 días entre 4× y 36×**; en **12 meses** casi no ayuda porque el planificador prefiere recorrer la tabla (la ventana cubre la mayor parte de las filas).
- Los topes de M7 (366 días y 50.000 filas del libro; «no calculable» > 5.000 contactos) siguen siendo la protección real; no se encontraron consultas sin acotar.
- **Propuesta (NO aplicada; requiere migración y aprobación):** índice `(tenantId, occurredAt)` en `CommercialConsentEvent` como único candidato razonable (el libro crece sin parar y es append‑only). Para las 5 tablas de actividad el beneficio solo aparece en ventanas cortas y a volúmenes que el producto aún no tiene: **diferir** hasta medir en producción.
  - Tamaño medido: 1,6 MB para 74 mil filas (≈ 22 bytes/fila); creación 250 ms con la tabla vacía de escrituras. En producción, `CREATE INDEX` toma un bloqueo que **impide escrituras** en la tabla mientras dura; con el libro actual (casi vacío) es despreciable, pero con millones de filas debería hacerse `CREATE INDEX CONCURRENTLY` **fuera de una transacción de Prisma** (una migración de Prisma corre en transacción: requeriría decisión específica).
  - Impacto en inserciones: un índice más por escritura del libro; despreciable frente a los triggers y CHECK que ya existen.
- Hallazgo menor (preexistente, ya conocido): `LIKE 'prefijo%'` sobre `valueNormalized` no usa el índice por la colación por defecto; evaluar `text_pattern_ops` solo si la búsqueda por prefijo se vuelve lenta.

## 4. Limitaciones
Un solo cliente, caché caliente, sin carga concurrente de lecturas y escrituras, datos sintéticos de distribución uniforme (no hay sesgo por tenant grande). Las pruebas de importación de 2.000 filas (≈ ver `s3-crm`) y de campaña de 120 destinatarios mostraron tiempos de segundos, pero **no** se midió una campaña de 5.000 destinatarios con la API (se midió la estimación y la materialización por SQL, no el envío); pendiente para el operador con volumen real.
