import type { ChannelEligibilityView, ContactConfirmationState, ContactPopulation } from '@yo-te-invito/shared';
import {
  CHANNEL_LABELS,
  CONSENT_STATUS_LABELS,
  CONFIRMATION_LABELS,
  CONFIRMATION_TONE,
  CONSENT_STATUS_TONE,
  POPULATION_LABELS,
  ELIGIBILITY_REASON_LABELS,
  accountLabel,
} from '@/lib/marketing/contactsView';

const chip = 'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium';

export function AccountBadge({ hasAccount }: { hasAccount: boolean }) {
  return (
    <span className={`${chip} ${hasAccount ? 'border-sky-500/40 bg-sky-500/10 text-sky-300' : 'border-border bg-bg-muted/40 text-text-muted'}`}>
      {accountLabel(hasAccount)}
    </span>
  );
}

/** Registered user / external contact / external contact converted into a user (M5.3). Falls back to the account label. */
export function PopulationBadge({ population, hasAccount }: { population: ContactPopulation | null; hasAccount: boolean }) {
  if (!population) return <AccountBadge hasAccount={hasAccount} />;
  const tone = population === 'EXTERNAL' ? 'border-violet-500/40 bg-violet-500/10 text-violet-300' : 'border-sky-500/40 bg-sky-500/10 text-sky-300';
  return <span className={`${chip} ${tone}`}>{POPULATION_LABELS[population]}</span>;
}

/** Double opt-in request state. Shown for external contacts and whenever a request exists; never implies consent by itself. */
export function ConfirmationBadge({ confirmation, population }: { confirmation: ContactConfirmationState; population: ContactPopulation | null }) {
  if (confirmation === 'NOT_REQUESTED' && population !== 'EXTERNAL') return null;
  return <span className={`${chip} ${CONFIRMATION_TONE[confirmation]}`}>{CONFIRMATION_LABELS[confirmation]}</span>;
}

export function VerificationBadge({ verified }: { verified: boolean }) {
  return (
    <span className={`${chip} ${verified ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-amber-500/40 bg-amber-500/10 text-amber-300'}`}>
      {verified ? 'Email verificado' : 'Identidad no verificada'}
    </span>
  );
}

/**
 * Consent status + eligibility of ONE channel. Everything shown was decided by the backend: this component only translates codes.
 * «Coincide» (it matches the filters) and «elegible» (it can receive a communication) are different things and are shown apart.
 */
export function ChannelBadges({ view, compact = false }: { view: ChannelEligibilityView; compact?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {compact ? null : <span className="text-xs font-medium text-text-muted">{CHANNEL_LABELS[view.channel]}</span>}
      <span className={`${chip} ${CONSENT_STATUS_TONE[view.consentStatus]}`}>{CONSENT_STATUS_LABELS[view.consentStatus]}</span>
      <span
        className={`${chip} ${view.eligible ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300' : 'border-border bg-bg-muted/40 text-text-muted'}`}
      >
        {view.eligible ? 'Elegible' : 'No elegible'}
      </span>
    </div>
  );
}

/** Why a contact is not eligible (all reasons, in the order given by the backend). */
export function ReasonList({ reasons }: { reasons: ChannelEligibilityView['reasons'] }) {
  if (reasons.length === 0) return <p className="text-sm text-emerald-300">Sin motivos de inelegibilidad.</p>;
  return (
    <ul className="list-disc space-y-0.5 pl-5 text-sm text-text-muted">
      {reasons.map((r) => (
        <li key={r}>{ELIGIBILITY_REASON_LABELS[r]}</li>
      ))}
    </ul>
  );
}
