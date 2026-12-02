# Portal de captación — `/marketing/nuevo-contacto`, `/marketing/importaciones…` (M5.2-S4)

Web: `apps/web/app/(marketing)/marketing/{nuevo-contacto,importaciones}`, `apps/web/components/marketing/captation/`, `apps/web/lib/marketing/captation.ts`, `apps/web/lib/query/marketing-captation.ts`. Backend: [`marketing-external-contacts`](./marketing-external-contacts.md) y [`double-opt-in`](./double-opt-in.md). Decisiones: D-MKT-55…63. **Renderizado, responsive, accesibilidad real y navegador: NO EJECUTADO** (solo lógica pura y escaneo de fuentes).

## Propósito
Interfaz del equipo para captar contactos externos. **No contiene reglas de negocio**: no decide consentimiento, elegibilidad, deduplicación ni permisos (el servidor autoriza todo otra vez); solo prepara entradas y traduce lo que el servidor decidió. Ninguna pantalla puede otorgar ni afirmar consentimiento: cada punto de entrada lo dice.

## Pantallas
| Ruta | Rol | Qué hace |
|---|---|---|
| `/marketing/nuevo-contacto` | MARKETING, ADMIN | Alta manual: email obligatorio; nombre, apellido, teléfono y ciudad opcionales; fuente declarada y referencia opcional (código). Sin fecha de nacimiento (la declara el titular al confirmar). Una clave de idempotencia por envío. |
| `/marketing/contactos/:id` (ficha) | ambos | Panel «Corregir datos»: solo si el contacto no tiene cuenta ni identidad verificada (pista de interfaz; el servidor decide). Corrige nombre y ciudad; cambia email o teléfono **reemplazándolo** (el anterior queda retirado en el historial). |
| `/marketing/importaciones` | ambos | Historial (estado, evidencia, fuente, cantidades, responsable); filtros y paginación. |
| `/marketing/importaciones/nueva` | MARKETING | Asistente: **1 Archivo** (+ plantilla vacía, fuente y base declaradas, evidencia estructurada) → **2 Columnas** (mapeo sugerido por el servidor, confirmado por la persona) → **3 Vista previa** (nuevos, existentes, duplicados, inválidos, conflictos, suprimidos, omitidos; sin escribir nada) → confirmación (con reconocimiento explícito si habrá filas sin incorporar) → **4 Informe**. ADMIN ve un aviso y el historial. |
| `/marketing/importaciones/:id` | ambos | Cantidades, procedencia declarada, evidencia, incidencias por fila (códigos y números, **solo quien importó y ADMIN**), revisión de evidencia (**solo ADMIN**, definitiva) y solicitudes de confirmación (**solo MARKETING**, solo con evidencia aprobada: contadores, botón «Pedir confirmación» y resultado por motivo). |

## Reglas de la interfaz
- **Archivo en memoria:** el navegador no lo lee ni lo guarda; se reenvía al servidor en la vista previa y en la confirmación (el servidor revalida). La plantilla descargable es una fila de encabezados generada en el navegador (no hay exportación de contactos).
- **Honestidad:** una importación con problemas se llama **parcial** y exige un reconocimiento; «interrumpida» explica cómo reanudar (confirmar el mismo archivo con las mismas opciones). Nunca se muestra «éxito» si hubo filas sin incorporar.
- **Procedencia:** la base «el titular lo solicitó» y la fuente «suscripción pública» no se ofrecen al equipo; una declaración no es prueba (la evidencia la revisa un ADMIN, que **autoriza pedir**, no es consentimiento).
- **Sin reintentos automáticos:** consultas y mutaciones con `retry: false`; claves de caché por usuario; el estado de la evidencia y de las solicitudes se refresca al terminar cada acción.
- **Cerrado por configuración:** si los correos de confirmación no están habilitados, el panel lo dice y el botón queda deshabilitado (sin exponer presupuestos).

## Pruebas
`pnpm --filter api run test:web-marketing-captation` (lógica pura, etiquetas completas, escaneo de fuentes: sin red/almacenamiento directo, sin lectura del archivo en el navegador, sin exportación, sin otorgar consentimiento, claves de idempotencia, roles) y los existentes `test:web-marketing-portal` / `test:web-marketing-contacts` (navegación actualizada). **NO EJECUTADO:** renderizado, 360 px, teclado y lector de pantalla, HTTP real con archivos, navegador.
