# M8 — Informe de respaldo y restauración

Fecha: 2026‑12‑03. Solo bases Docker desechables de M8 (`yti_m8_test_upgrade` → respaldo → `yti_m8_test_restore`). **No se hizo ningún respaldo ni restauración de producción.** Evidencia completa y comandos: [`M8_INFORME_MIGRACIONES.md`](./M8_INFORME_MIGRACIONES.md) §4; scripts en `docker/m8/sql/` (`fp-gen.sql`, `sums-gen.sql`, `structure-manifest.sql`).

## 1. Procedimiento probado
1. Inventario previo a migrar: huella `md5` por tabla (86 tablas, todas las columnas), conteos, 95 sumas numéricas, manifiesto estructural (2.031 elementos).
2. `pg_dump -Fc -d <base>` (≈ 197 KB; 941 entradas) y copia fuera del contenedor.
3. `pg_restore --no-owner -d <base_nueva_vacía>` **en una base distinta**.
4. Comparación: huellas, sumas y estructura de la restaurada contra el inventario previo ⇒ **idénticas** (PASS).
5. `prisma migrate deploy` sobre la restaurada ⇒ aplica solo las 8 de Marketing; `status` al día (PASS).

## 2. Qué NO demuestra
- Tiempos y tamaños de producción (546 filas de prueba): medir en la ventana real.
- Restauración con roles/propietarios reales (`--no-owner` en M8).
- Coherencia de escrituras concurrentes durante el respaldo (se recomienda detener API y workers).

## 3. Rollback de código ≠ restauración ≠ corrección hacia adelante
| Vía | Qué hace | Cuándo | Riesgo |
|---|---|---|---|
| Rollback de código | Vuelve la aplicación a la versión anterior; **no revierte las migraciones** | Bug sin escrituras nuevas relevantes. Las 8 migraciones son aditivas y el cliente anterior opera sobre el schema nuevo (86/86 modelos) | Las tablas nuevas quedan sin uso; no apto si ya hay datos de Marketing que el código anterior ignora |
| Restauración de la base | Vuelve al estado exacto del respaldo | Corrupción o migración fallida sin escrituras posteriores que conservar | **Pierde todas las escrituras posteriores al respaldo** (órdenes, pagos, tickets, altas, bajas) |
| Corrección hacia adelante | Migración aditiva que arregla el defecto | Ya hubo escrituras | Requiere autorización; no es instantánea |

## 4. Minimizar la pérdida de escrituras
Ventana de mantenimiento anunciada; API y workers detenidos (o modo solo lectura) antes del respaldo; respaldo → verificación en base aparte → migración → verificación → reapertura; conservar el respaldo hasta cerrar el QA del operador; **no restaurar** tras reabrir el tráfico salvo emergencia documentada y con aceptación expresa de la pérdida. Redis (colas y limitadores) **no** es fuente de verdad: configurar persistencia, pero un reinicio sin datos solo retrasa envíos (H‑32 corregido), no pierde consentimientos.
