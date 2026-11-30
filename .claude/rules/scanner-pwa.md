---
paths:
  - "apps/scanner/**/*.{ts,tsx}"
---
# Scanner PWA

Referencia: `docs/decisions/DECISIONS.md` §2 y §4, `docs/audits/V3_3_STAGE_3_SCANNER_V3_CLOSING.md`, `V3_4_E3_2_SECURE_SESSION_REFRESH_CLOSING.md`.

- Respetar `isScannerBusy()` / `useReportScannerBusy`: nunca actualizar ni recargar con el scanner ocupado.
- `ScannerOfflineDB` (IndexedDB) se mantiene intacto; la validación offline y la sincronización no pueden perder escaneos.
- Sesión: cookies `HttpOnly`, refresh opaco; nunca exponer el refresh token al cliente ni reintentar mutaciones ya enviadas.
- Formatos QR: ticket `yti:v1:`; cupón de actividad `yti:activity-coupon:v1:<couponId>:<token>`; short codes de lookup separados por dominio (nunca primer match entre gastro y actividad).
- Alcance de cuenta Scanner por `ScannerAccount` (`parentProfileId`); el scanner gastro solo acepta descuentos `ACTIVE`/`APPROVED`.
