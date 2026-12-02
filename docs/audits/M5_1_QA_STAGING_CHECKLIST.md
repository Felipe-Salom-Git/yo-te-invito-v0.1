# M5.1 — Checklist de QA de navegador e integración (pendiente; NO EJECUTADO)

Complementa [`M5_QA_STAGING_CHECKLIST`](./M5_QA_STAGING_CHECKLIST.md). Requiere un entorno de staging **aislado** con las migraciones acumuladas aplicadas **solo por el operador** (`npx prisma migrate deploy`), cuentas reales de prueba (MARKETING ×2 y ADMIN, dos tenants), un buzón de pruebas (nunca personas reales) y, para F, las compuertas del motor abiertas **solo en ese entorno**. Registrar cada punto como PASS / FAIL / NO EJECUTADO con fecha y evidencia. Nada de esto se ejecutó durante M5.1.

## A. Arranque y permisos (HTTP)
- [ ] La API arranca con el módulo de campañas (el cableado se comprobó solo sobre `dist`).
- [ ] `GET /marketing/campaigns/capabilities`: MARKETING `canWrite=true`, ADMIN `false`; con el entorno cerrado `sendingAvailable=false` y `unavailableReason=DISABLED_BY_CONFIGURATION`; la respuesta no contiene presupuesto ni secretos.
- [ ] ADMIN recibe `FORBIDDEN_ROLE` al crear, editar, programar, reenviar y al pedir la vista previa de contenido de borrador; puede `stop`.
- [ ] Otro tenant: `NOT_FOUND` en detalle, vista previa, calendario, versiones y estimación.
- [ ] Las rutas fijas (`capabilities`, `calendar`, `preview`, `audience-estimate`) no se leen como `:id`.
- [ ] Límites de frecuencia con Redis real: `CAMPAIGN_PREVIEW`, `CAMPAIGN_AUDIENCE_PREVIEW`, `PUBLICATION_SEARCH`; con Redis caído, bloqueo (503), no apertura.

## B. Lista, filtros y plantillas
- [ ] Búsqueda, estado, responsable, fechas y orden con PostgreSQL real (`mode: insensitive`, rangos, orden estable); la URL conserva el estado y el botón «Atrás» funciona.
- [ ] Duplicar crea un borrador propio; plantillas: crear, duplicar, archivar, versiones inmutables, «usar en una campaña».
- [ ] 360 px: filtros y tarjetas sin desbordes.

## C. Editor y vista previa
- [ ] Agregar, editar, eliminar y reordenar cada tipo de bloque solo con teclado; el lector de pantalla anuncia los movimientos.
- [ ] Un enlace o imagen de un sitio no autorizado se señala y el servidor bloquea la confirmación.
- [ ] Aviso al abandonar con cambios sin guardar (cerrar pestaña, enlaces); limitación conocida: botón «Atrás».
- [ ] Editar una campaña confirmada: advertencia, confirmación explícita y vuelta a borrador.
- [ ] **Vista previa:** el iframe no ejecuta scripts, no accede a la sesión, no navega al hacer clic en enlaces, solo carga imágenes https; verificar `sandbox` y CSP en las herramientas del navegador; escritorio/móvil.
- [ ] Texto con `<script>` y `&` se muestra escapado; no hay datos de personas reales en la muestra.
- [ ] `PUBLICATION`: elegir descuento, cupón, evento, excursión y **local gastronómico** (dos locales del mismo dueño aparecen por separado); un local `PENDING`/sin página pública no aparece; «Visitar local» abre `/gastronomicos/:id`.

## D. Audiencia
- [ ] Segmento guardado y filtros: coincidentes ≠ elegibles; motivos de exclusión; un límite superado o cálculo incompleto es un error, nunca una cifra parcial.
- [ ] Filtros por email/teléfono se ignoran con aviso; no hay forma de pegar direcciones.
- [ ] Rendimiento con volumen real (tope 5.000): medir y registrar.

## E. Confirmación, calendario y cancelación
- [ ] El resumen de confirmación muestra los **motivos de exclusión** (conteos) y coinciden con la estimación del editor.
- [ ] Con el entorno cerrado: el resumen se puede revisar y «Confirmar» está deshabilitado con el aviso «Envío no disponible por configuración»; nada aparece como enviado.
- [ ] Con las compuertas abiertas (solo staging): confirmar «ahora» y «en fecha»; un cambio posterior da `STALE_CONFIRMATION` y se pide revisar de nuevo.
- [ ] Calendario: mes y lista, cambio de mes, día seleccionado, zona `America/Argentina/Buenos_Aires` (probar cerca de medianoche), `SCHEDULE_MISSED`, mes incompleto (`truncated`); un borrador no aparece.
- [ ] Cancelar (propia) y detener (ADMIN) en programada y en curso.

## F. Resultados y reenvío (SMTP real a buzón de pruebas)
- [ ] Contadores coherentes con la base; «aceptado por SMTP» nunca se rotula «entregado».
- [ ] Reenvío: solo fallidos/inciertos, máximo 50, advertencia de duplicados, `requestKey` idempotente (repetir = sin cambios), aceptados rechazados, bajas y supresiones respetadas, límites por destinatario y campaña.

## G. Retiro de lo heredado
- [ ] ADMIN: `/admin/campanas` solo lectura; `/admin/campanas/nueva` redirige; sin enlaces obsoletos.
- [ ] **Motor heredado retirado (D-MKT-54):** con y sin `LEGACY_CAMPAIGN_ENGINE_ENABLED=true`, `POST /admin/campaigns`, `PATCH`, `POST :id/send|cancel|archive`, `DELETE`, `GET :id/preview` y `GET content-picker` → **410 `LEGACY_ENGINE_RETIRED`** (con cuenta ADMIN; sin sesión sigue siendo 401); `GET /admin/campaigns`, `:id` y `:id/deliveries` siguen funcionando. Con Redis real: un job `campaign-emails` pendiente deja su entrega `SKIPPED` y **no sale ningún correo** (buzón de pruebas vacío).
- [ ] Consumidor: `PATCH /me/marketing-preferences {emailOptIn:true}` → 409 `LEGACY_OPT_IN_DISABLED`; opt-out sigue funcionando; la tarjeta permite alta y baja (también del opt-in heredado); enlaces históricos de baja funcionan.

## H. Responsive, tema y accesibilidad (navegador)
- [ ] 360 px y escritorio en todas las pantallas nuevas; foco visible; orden de tabulación; contraste (el sitio fuerza el tema oscuro); `aria-live`, roles de pestañas y tabla del calendario con un lector de pantalla.

## I. Privacidad y auditoría
- [ ] Ninguna pantalla muestra correos completos de destinatarios (enmascarados) ni permite descargas.
- [ ] Las acciones de escritura quedan auditadas; las lecturas de solo conteos no (D-MKT-35).

## J. Pendientes aceptados (BACKLOG R-11…R-15)
- [ ] Aviso de cambios sin guardar con «Atrás» del navegador · [ ] navegación del calendario con flechas · [ ] accesibilidad real (teclado y lector de pantalla) · [ ] responsive 360 px · [ ] `sandbox` y CSP del iframe en un navegador real · [ ] QA de integración acumulado M1…M5.1.
