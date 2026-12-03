-- M8: genera (solo lectura) las consultas de huella por tabla con las columnas EXISTENTES en este momento.
-- Salida: una consulta por tabla -> `tabla|filas|md5` ; y una de sumas por columna numérica. Se ejecuta ANTES de migrar
-- y se reutiliza TAL CUAL después (mismas columnas) para detectar cualquier alteración del contenido preexistente.
SELECT format(
  $q$SELECT %L AS tabla, count(*)::text AS filas, md5(coalesce(string_agg(r, E'\n' ORDER BY r), '')) AS huella FROM (SELECT concat_ws('|', %s) AS r FROM %I.%I) s;$q$,
  c.table_name,
  string_agg(format($f$coalesce(%I::text, '<NULL>')$f$, c.column_name), ', ' ORDER BY c.ordinal_position),
  'public', c.table_name)
FROM information_schema.columns c
JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
WHERE c.table_schema = 'public' AND c.table_name <> '_prisma_migrations'
GROUP BY c.table_name ORDER BY c.table_name;
