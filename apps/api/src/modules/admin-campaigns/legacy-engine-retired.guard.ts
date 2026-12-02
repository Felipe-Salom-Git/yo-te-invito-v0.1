import { CanActivate, Injectable } from '@nestjs/common';
import { legacyEngineRetired } from './legacy-engine.util';

/**
 * M5.1 (D-MKT-54) — First line of defence of the retired legacy engine: every write/preview/picker route of `admin/campaigns` answers
 * 410 `LEGACY_ENGINE_RETIRED` BEFORE any validation or lookup. The service refuses the same operations by itself (a direct call
 * cannot get around the controller). Guard de ruta del motor heredado retirado.
 */
@Injectable()
export class LegacyEngineRetiredGuard implements CanActivate {
  canActivate(): never {
    throw legacyEngineRetired();
  }
}
