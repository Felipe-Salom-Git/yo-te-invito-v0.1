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
- [ ] Baja por enlace sin sesión: ver la sección G (H-12) y verificar `List-Unsubscribe`.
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

## G. H-12 — baja de contactos externos en el libro (PostgreSQL, Redis y navegador reales; datos ficticios)
- [ ] Contacto externo confirmado y elegible: abrir el enlace de baja del correo ⇒ el libro recibe un `REVOKED` con `actorType=SUBJECT`, `actorUserId` y `userId` nulos, sin prueba, canal EMAIL, identidad del destinatario, origen `UNSUBSCRIBE_TOKEN` y `sourceEntityId` = destinatario (verificar con SQL que **el CHECK `actor_rules` y el trigger `before_insert` aceptan el evento sin usuario**).
- [ ] Mismo enlace dos veces (y en dos pestañas a la vez): un solo `REVOKED`; sin errores.
- [ ] El CRM, las estimaciones, las campañas nuevas, las ya materializadas, los reintentos y el reenvío manual excluyen al contacto; evaluador individual y por lotes coinciden (comparar con SQL).
- [ ] Carrera real: baja vs confirmación de doble opt-in vs intento de envío (el bloqueo de fila del contacto serializa; una confirmación posterior a la baja falla); medir la ventana con un correo ya aceptado por SMTP.
- [ ] Solicitud de confirmación pendiente al darse de baja: queda `INVALIDATED` y su enlace ya no confirma.
- [ ] Contacto suprimido o ya revocado: sin evento duplicado; la supresión sigue en vigor.
- [ ] Otro tenant con la misma dirección: intacto.
- [ ] Vinculación posterior con una cuenta: no reactiva; un nuevo doble opt-in legítimo sí vuelve a habilitarlo y la siguiente campaña lo alcanza (la marca `UNSUBSCRIBED_LINK` antigua no lo bloquea).
- [ ] Redis caído: la baja válida se registra igual; un token inválido sigue rechazándose.
- [ ] Fallo del libro (simular un contacto eliminado): la baja se honra (no se envía más), el consentimiento no se muestra como actualizado, solo se registra un código en el log y `reconcile` lo recupera (script explícito, nunca automático).
- [ ] Regresión: usuarios registrados (flag heredado apagado, evento con usuario) y enlaces heredados siguen funcionando; WhatsApp y correos transaccionales no se ven afectados.
- [ ] **Nueva baja tras un consentimiento posterior (requisito aprobado en el cierre):** un contacto externo que dio de baja, volvió a consentir (doble opt-in) y desea darse de baja de nuevo debe disponer de un mecanismo **accesible sin depender de recibir otra campaña** (p. ej. un enlace permanente de baja o una página pública de baja por correo con respuesta uniforme). Hoy el enlace de un correo ya usado no vuelve a revocar (clave idempotente por destinatario) y solo existe el enlace de un correo posterior: verificar la brecha y, si se confirma, registrar el requisito como pendiente de diseño (no implementado en M5.3).
