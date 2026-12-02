/**
 * M5-S4 (D-MKT-41) — Switch of the LEGACY ADMIN campaign engine (`AdminCampaign`). New commercial campaigns are sent ONLY by the
 * Marketing engine. The legacy engine is CLOSED by default and can never be open together with the new one:
 *   open  <=>  LEGACY_CAMPAIGN_ENGINE_ENABLED=true  AND  MARKETING_EMAIL_SENDING_ENABLED is not true.
 * It is checked when a send is requested AND again for every delivery (so jobs left in Redis from before the switch cannot send).
 * Its history (campaigns, deliveries, unsubscribe links) stays readable. Interruptor del motor heredado: cerrado por defecto y
 * nunca abierto a la vez que el nuevo.
 */
export function isLegacyCampaignEngineEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.LEGACY_CAMPAIGN_ENGINE_ENABLED === 'true' && env.MARKETING_EMAIL_SENDING_ENABLED !== 'true';
}

export const LEGACY_ENGINE_DISABLED_REASON = 'LEGACY_ENGINE_DISABLED';
