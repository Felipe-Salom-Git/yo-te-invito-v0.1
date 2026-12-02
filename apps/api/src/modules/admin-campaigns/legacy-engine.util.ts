import { GoneException } from '@nestjs/common';
import { ErrorCode } from '@yo-te-invito/shared';

/**
 * M5.1 (D-MKT-54) — The LEGACY ADMIN campaign engine (`AdminCampaign` / `AdminCampaignDelivery`) is RETIRED for good. New commercial
 * campaigns are created, scheduled and sent ONLY by the Marketing engine (`modules/marketing-campaigns`). There is no switch left:
 * `LEGACY_CAMPAIGN_ENGINE_ENABLED` is OBSOLETE and ignored (setting it to `true` changes nothing).
 *
 * What stays: the HISTORY (campaigns, deliveries, counters; read-only endpoints) and the historical unsubscribe links
 * (`/public/marketing/unsubscribe`, which keeps testing the legacy token first). Nothing is deleted and no table changes.
 * What is gone: create, edit, preview-for-sending, send, cancel, archive, delete and the content picker (they answer 410) and every
 * delivery of a job that was still waiting in Redis (it is marked SKIPPED and nothing is sent).
 * Motor heredado RETIRADO: sin interruptor; solo queda el historial de lectura y las bajas históricas.
 */
export const LEGACY_ENGINE_RETIRED_CODE = ErrorCode.LEGACY_ENGINE_RETIRED;
export const LEGACY_ENGINE_RETIRED_MESSAGE =
  'El motor de campañas anterior fue retirado. Las campañas comerciales se gestionan desde el portal Marketing.';

/** Reason stored in a legacy delivery that was still queued when the engine was retired. */
export const LEGACY_ENGINE_DISABLED_REASON = LEGACY_ENGINE_RETIRED_CODE;

/** @deprecated The engine can never run again: always `false`. The environment is NOT read (`LEGACY_CAMPAIGN_ENGINE_ENABLED` is obsolete). */
export function isLegacyCampaignEngineEnabled(_env?: Record<string, string | undefined>): false {
  return false;
}

/** The structured, documented answer (HTTP 410 Gone) of every retired legacy operation. */
export function legacyEngineRetired(): GoneException {
  return new GoneException({ code: LEGACY_ENGINE_RETIRED_CODE, message: LEGACY_ENGINE_RETIRED_MESSAGE });
}
