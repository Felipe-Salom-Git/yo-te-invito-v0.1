# M5.3 Integración comercial de contactos externos — Checklist de QA de integración (pendiente; NO EJECUTADO)

Todo lo de M5.3 se probó con Prisma en memoria, limitador en memoria, cola y correo simulados y análisis de fuentes. **Nada de esto se ejecutó contra PostgreSQL, Redis, BullMQ, SMTP, HTTP ni un navegador.** Este checklist es para staging **con datos ficticios** (nunca datos reales mientras R-17 siga abierta) y se suma a los de M1…M5.2. M5.3 **no añade migraciones**: requiere las ocho acumuladas aplicadas por el operador.

## A. Filtros nuevos (PostgreSQL real)
- [ ] `population=EXTERNAL|REGISTERED|CONVERTED`: contrastar el listado con una consulta SQL independiente sobre `Contact`, `ContactInteraction.sourceChannel` y `linkedAt`. `CONVERTED` exige una captura **anterior** a `linkedAt`.
- [ ] `declaredSource` y `confirmation` (`NOT_REQUESTED`, `PENDING` vigente, `EXPIRED` incluida una `PENDING` con `expiresAt` pasado y sin marcar, `CONFIRMED`): verificar con solicitudes reales, vencidas e invalidadas por cambio de identidad.
- [ ] Rendimiento de `interactions some` y `confirmationRequests none/some` con volúmenes realistas (índices existentes: `[tenantId, contactId]`, `[status, expiresAt]`); revisar `EXPLAIN`.
- [ ] Más de 5.000 candidatos: «no calculable», nunca un número parcial ni cero.
- [ ] Combinación contradictoria (`population=EXTERNAL&account=REGISTERED`) ⇒ 400.
- [ ] Un segmento guardado antes de M5.3 sigue abriéndose; uno con filtros nuevos se guarda, se comparte y se usa en una campaña.

## B. Objetivo comercial (navegador)
- [ ] Crear, editar un borrador, duplicar (copia el objetivo), filtrar (incluido «Sin clasificar») y ver en listado, detalle, calendario y resultados.
- [ ] Una campaña programada: cambiar solo el objetivo **no** invalida la confirmación; cambiar el asunto sí.
- [ ] Campañas anteriores a M5.2 aparecen «Sin clasificar».
- [ ] Mismo `estimate` con y sin objetivo.

## C. CRM y audiencias (navegador)
- [ ] Filtros «Tipo de contacto», «Fuente declarada» y «Confirmación del titular»; insignias de la lista y la ficha equivalen al filtro que las selecciona.
- [ ] Atajos de audiencia (externos / usuarios / mixta elegibles): editables, estimación coherente con el CRM, el objetivo `CAPTACION` solo resalta el atajo.
- [ ] 360 px, teclado y lector de pantalla en filtros, atajos y calendario.

## D. Campañas de captación (SMTP en buzón de pruebas, solo con interruptores abiertos por el operador)
- [ ] Destinatarios externos por `contactId`/`identityId`; no se crean cuentas; sin duplicados; máximo 5.000.
- [ ] `{{firstName}}` con y sin nombre; enlaces públicos, registro y bloques `PUBLICATION` (evento, local gastronómico, descuento, cupón de actividad); encabezado y pie; vista previa.
- [ ] Baja por enlace sin sesión (**H-12**: verificar que el contacto no recibe nada más y revisar el libro) y `List-Unsubscribe`.
- [ ] Revocación entre la materialización y el envío ⇒ omitido; reintentos, cancelación y presupuesto con Redis; reenvío manual de un fallido.
- [ ] «Aceptado por SMTP» nunca se presenta como entregado; sin aperturas, clics ni conversiones.

## E. Indicadores de captación
- [ ] Cada tarjeta coincide con la lista a la que enlaza (7/30/90 días); períodos que cruzan fin de mes y zona horaria `America/Argentina/Buenos_Aires`.
- [ ] Contadores de importaciones iguales a los informes de cada importación.
- [ ] Un tenant ve solo lo suyo; MARKETING y ADMIN leen, otros roles reciben 403; respuesta `private, no-store`; límite `CONTACTS_STATS` con Redis (sin Redis ⇒ 503).
- [ ] «No disponible» para la conversión atribuida a campañas.

## F. Seguridad operativa
- [ ] Con `MARKETING_EMAIL_SENDING_ENABLED` apagado y presupuestos en 0: nada se envía; preparar borradores, segmentos y previsualizaciones sigue funcionando.
- [ ] ADMIN no crea ni ejecuta campañas; MARKETING no otorga consentimiento, no levanta supresiones y no exporta.
