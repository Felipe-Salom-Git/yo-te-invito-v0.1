-- M8: manifiesto estructural (solo lectura) para comparar antes/después.
SELECT 'col|' || table_name || '|' || column_name || '|' || data_type || '|' || is_nullable || '|' || coalesce(column_default,'') FROM information_schema.columns WHERE table_schema='public' ORDER BY 1;
SELECT 'con|' || conrelid::regclass::text || '|' || conname || '|' || contype::text || '|' || pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY 1;
SELECT 'idx|' || tablename || '|' || indexname || '|' || indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY 1;
SELECT 'trg|' || tgrelid::regclass::text || '|' || tgname FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1;
SELECT 'enm|' || t.typname || '|' || string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder) FROM pg_type t JOIN pg_enum e ON e.enumtypid=t.oid GROUP BY t.typname ORDER BY 1;
SELECT 'fn|' || proname FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY 1;
