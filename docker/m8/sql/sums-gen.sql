-- M8: sumas de control económicas/numéricas por columna (int, bigint, numeric, double) de las tablas existentes.
SELECT format($q$SELECT %L, %L, coalesce(sum(%I)::numeric, 0)::text FROM %I.%I;$q$, c.table_name, c.column_name, c.column_name, 'public', c.table_name)
FROM information_schema.columns c
JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
WHERE c.table_schema = 'public' AND c.table_name <> '_prisma_migrations'
  AND c.data_type IN ('integer', 'bigint', 'numeric', 'double precision', 'smallint')
ORDER BY c.table_name, c.ordinal_position;
