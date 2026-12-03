# M7 — Checklist de QA (métricas y análisis de Marketing)

Complementa los checklists M1…M5.3. Todo lo de esta lista está **NO EJECUTADO**: las pruebas de M7 son unitarias/estáticas (Prisma en memoria, fuentes) y no prueban PostgreSQL, Redis, HTTP ni navegador. Marcar cada ítem con PASS/FAIL, fecha y responsable. Entorno aislado (M8: Docker local), sin comunicaciones reales.

## A. Base de datos real (PostgreSQL)
- [ ] `GET /marketing/analytics/<categoría>` responde 200 para las 6 categorías con el esquema migrado (8 migraciones aplicadas en el entorno de prueba).
- [ ] Cada cifra de **contactos** coincide con la lista del CRM a la que enlaza (total, con cuenta, externos, elegibles, nuevos del período).
- [ ] **Demografía:** los rangos de edad suman el total (visibles + grupos pequeños + sin dato); un contacto que cumple años cambia de rango el día exacto; las ciudades «Rosario»/«rosario »/«ROSARIO» son un solo grupo; los grupos < 5 se ocultan.
- [ ] **Consentimientos:** otorgamientos/revocaciones/supresiones del período = eventos del libro (consulta manual); doble opt-in = otorgamientos con origen `DOI_CONFIRM`; un revocado no figura entre los elegibles; una solicitud vencida no figura como vigente.
- [ ] **Campañas:** destinatarios, aceptados SMTP, fallidos, reintentos (Σ intentos−1) y bajas coinciden con `GET /marketing/campaigns/:id/metrics` sumado; los reintentos no aumentan los destinatarios.
- [ ] **Actividad:** favoritos, eventos esperados, seguimientos, descuentos, cupones y valoraciones coinciden con conteos SQL; las cortesías no figuran como solicitudes.
- [ ] Aislamiento: con dos tenants, ninguna cifra incluye datos del otro.
- [ ] Zona horaria: un registro a las 23:30 de Buenos Aires se cuenta en ese día (no en el siguiente UTC); límites del período inclusivos.

## B. Rendimiento y límites (EXPLAIN real)
- [ ] `EXPLAIN (ANALYZE)` de los conteos por fecha sobre `CommercialConsentEvent` (sin índice `(tenantId, occurredAt)`), `UserFavorite`, `GastroDiscountClaim`, `ActivityCouponClaim`, `UserExpectedEvent`, `Review` con un volumen realista; registrar tiempos y decidir (en M8/M9) si hace falta un índice (migración **no** autorizada en M7).
- [ ] Con > 5.000 contactos: los stocks por `resolve` y la demografía por ciudad informan «No calculable», no cifras parciales.
- [ ] Con un período de 12 meses y muchos eventos: tiempos aceptables; > 50.000 eventos ⇒ «No calculable: período con demasiados registros».
- [ ] Redis caído ⇒ 503 (no se permite la lectura); límite `ANALYTICS_READ` (60/min) devuelve 429 al excederse.

## C. Permisos y seguridad (HTTP)
- [ ] MARKETING y ADMIN ven las métricas de su tenant; PRODUCER, GASTRO, usuario y sin sesión ⇒ 401/403.
- [ ] `?tenantId=` u otra clave desconocida ⇒ 400; categoría desconocida ⇒ 400; rango inválido (inverso, futuro, > 366 días, fecha inexistente) ⇒ 400 con el campo.
- [ ] Cabecera `Cache-Control: private, no-store`; ninguna respuesta contiene nombres, correos, teléfonos, identificadores ni importes.
- [ ] No existe ninguna ruta de escritura bajo `/marketing/analytics` (POST/PUT/PATCH/DELETE ⇒ 404).

## D. Navegador (Next.js)
- [ ] `/marketing/metricas`: seis pestañas, período en la URL (recarga y compartir enlace conservan pestaña y período), presets y rango personalizado (validación y error del servidor visibles).
- [ ] Comparación: aparece con historia suficiente; sin ella se explica («Sin comparación…»); variación sobre base cero sin porcentaje.
- [ ] Estados: carga (esqueleto), error con «Reintentar» (nunca como vacío), indicador no calculable/no disponible (nunca como 0), datos anteriores visibles mientras carga otro período, cambio de pestaña sin mostrar datos de otra.
- [ ] Gráficos SVG: evolución de altas y de otorgamientos/revocaciones legibles; tabla alternativa para lector de pantalla; sin desbordes.
- [ ] Enlaces: cada tarjeta con enlace abre el CRM/listado de campañas con los mismos filtros y la misma cifra.
- [ ] Dashboard: resumen de 30 días y enlace «Ver todas las métricas»; «Métricas» activo en el menú; «Historial de comunicaciones» sigue «Próximamente».
- [ ] 360 px: sin desborde horizontal de la página (solo las tablas y las pestañas, dentro de su contenedor); teclado y foco visibles; contraste en tema claro y oscuro.

## E. Regresión
- [ ] Checklists M1…M5.3 pendientes siguen vigentes (incluida la sección G de M5.3 sobre H-12 y la nueva baja tras un consentimiento posterior).
- [ ] `captation-stats` y `stats` del Dashboard devuelven lo mismo que antes de M7 (solo se hizo público `MarketingStatsService.sources`).
