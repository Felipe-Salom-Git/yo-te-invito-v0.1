---
paths:
  - "apps/api/src/auth/**"
  - "apps/api/src/common/guards/**"
  - "apps/web/lib/auth/**"
  - "apps/web/app/api/auth/**"
  - "apps/scanner/lib/auth/**"
  - "apps/scanner/app/api/scanner-auth/**"
---
# Autenticación y sesión (V3.4-E3.2)

Referencia: `docs/decisions/DECISIONS.md` §2 (D-AUTH-1…8) y `docs/audits/V3_4_E3_2_SECURE_SESSION_REFRESH_CLOSING.md`. Cualquier cambio aquí requiere plan y autorización explícitos.

- Nunca guardar ni exponer `refreshToken` en texto plano (DB, `session.user`, logs, `localStorage`); en DB solo hashes SHA-256.
- Nunca reintentar automáticamente mutaciones `POST/PUT/PATCH/DELETE` ya enviadas.
- En guards y refresh verificar en DB usuario activo y rol/tenant vigentes; no extender `absoluteExpiresAt`.
- Mantener rotación con `SELECT … FOR UPDATE`, ventana `graceUntil` y detección de replay (`TOKEN_REUSE`).
- `OptionalJwtOrDevAuthGuard` no degrada a invitado; dev-auth falla cerrado en producción (`DEV_AUTH_ENABLED=false`).
- La compatibilidad con JWT legacy sin `sid` se retira vía `AUTH_LEGACY_JWT_UNTIL`.
- Respuestas genéricas y rate limits en reenvío de verificación.
