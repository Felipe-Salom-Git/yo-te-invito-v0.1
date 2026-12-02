# Portal de campañas Email — `/marketing/campanas…` (M5.1)

Web: `apps/web/app/(marketing)/marketing/`, `apps/web/components/marketing/{campaigns,editor,templates,calendar,senders}/`, `apps/web/lib/marketing/`, `apps/web/lib/query/marketing-campaigns.ts`. Backend: [`marketing-campaigns.md`](./marketing-campaigns.md) §8. Decisiones: D-MKT-48…53. Cierre: [`../audits/M5_1_CIERRE.md`](../audits/M5_1_CIERRE.md). Portal base: [`marketing-portal.md`](./marketing-portal.md).

## Propósito
Interfaz operativa del equipo de Marketing sobre el motor único de M5. **No** contiene reglas de negocio ni un segundo renderizador: la previsualización, la estimación de audiencia, la confirmación, los reenvíos y los permisos los resuelve el servidor; la interfaz solo decide qué ofrecer.

## Piezas
| Archivo | Responsabilidad |
|---|---|
| `lib/marketing/campaignsView.ts` | Estados (los del backend, ninguno inventado), permisos de interfaz (`campaignActions`), estado de la URL del listado, fechas en la zona de la campaña |
| `lib/marketing/blockEditor.ts` | Mover/insertar/eliminar bloques, validación con `campaignBlockSchema`, cambios sin guardar, cuerpo estricto del PATCH, audiencia sin direcciones sueltas |
| `lib/marketing/previewFrame.ts` | Aislamiento de la vista previa (`sandbox=""`, CSP, sin navegación) |
| `lib/marketing/calendarGrid.ts` | Cuadrícula mensual y lista cronológica por zona horaria; solo fechas reales; neutra al canal (WhatsApp, M6) |
| `lib/marketing/confirmView.ts` | Advertencias del resumen, fecha de envío local→instante, cancelación, reglas de reenvío |
| `components/marketing/editor/*` | `BlockEditorList` («Subir/Bajar», anuncios `aria-live`), `BlockFields`, `PublicationPicker`, `AudiencePanel`, `EmailPreviewPane`, `CampaignEditorClient` |
| `components/marketing/campaigns/*` | Lista, nueva, detalle, `ConfirmationPanel`, `CancelPanel`, `ResultsPanel` (métricas reales + destinatarios enmascarados + reenvío) |

## Reglas
- **Permisos:** MARKETING gestiona sus campañas; ADMIN solo supervisa (lee, ve resultados, detiene, gestiona remitentes). La interfaz no sustituye al servidor (A5).
- **Estados reales:** `DRAFT … SCHEDULE_MISSED` del backend. «Aceptado por SMTP» nunca se rotula «entregado»; no hay aperturas, clics ni conversiones.
- **Envío deshabilitado:** `GET /marketing/campaigns/capabilities` (booleanos) gobierna el aviso «Envío no disponible por configuración»; se pueden preparar borradores, plantillas, audiencias y vistas previas; confirmar queda deshabilitado.
- **Vista previa:** HTML del servidor en `iframe` aislado; saludo de muestra «Nombre»; enlace de baja de muestra sin token; no se envía ni se guarda nada.
- **Editor:** bloques aprobados (título, párrafo, imagen, botón, separador, `PUBLICATION`); encabezado, pie y baja fijos; solo `{{firstName}}`; sin HTML libre; reordenamiento con botones; aviso al salir con cambios.
- **Audiencia:** segmento guardado o filtros de la campaña; coincidentes ≠ elegibles; incompleto = error; email/teléfono descartados; máximo 5.000.
- **Calendario:** `America/Argentina/Buenos_Aires` por defecto; solo fechas reales (un borrador no aparece); sin recurrencia ni bibliotecas.
- **Reenvío:** solo `FAILED`/`UNCERTAIN` sin reintento en curso ni baja ni rechazo permanente; ≤ 50 por solicitud; advertencia de duplicados y confirmación explícita; `requestKey` idempotente.

## Pruebas
`pnpm --filter api run test:web-marketing-{campaigns,editor,preview,planning,static}` (lógica pura y guardianes estáticos) y `test:marketing-campaigns-portal-api` (servicios con Prisma en memoria). **NO EJECUTADO:** renderizado, responsive, accesibilidad real, `sandbox`/CSP en un navegador, HTTP, PostgreSQL, Redis (ver [`../audits/M5_1_QA_STAGING_CHECKLIST.md`](../audits/M5_1_QA_STAGING_CHECKLIST.md)).
