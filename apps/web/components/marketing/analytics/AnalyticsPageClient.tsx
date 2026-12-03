'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { ActivityAnalytics, AnalyticsCategory, CampaignsAnalytics, CaptationAnalytics, ConsentsAnalytics, ContactsAnalytics, DemographicsAnalytics } from '@yo-te-invito/shared';
import { SectionTitle } from '@/components';
import { ANALYTICS_TABS, DEFAULT_TAB, isAnalyticsCategory, parsePeriodParams, periodToParams, type PeriodState } from '@/lib/marketing/analyticsView';
import { ActivityPanel } from './ActivityPanel';
import { AnalyticsSection } from './AnalyticsSection';
import { CampaignsPanel } from './CampaignsPanel';
import { CaptationPanel } from './CaptationPanel';
import { ConsentsPanel } from './ConsentsPanel';
import { ContactsPanel } from './ContactsPanel';
import { DemographicsPanel } from './DemographicsPanel';
import { PeriodFilter } from './PeriodFilter';

/**
 * Metrics page (M7-S3). The category and the period live in the URL (`?tab=&periodo=` or `?desde=&hasta=`) so a view can be shared
 * or reloaded. Only the active tab asks the server for its data. Read-only: nothing here changes a contact, a consent or a campaign.
 * Métricas: categoría y período en la URL; solo la pestaña activa consulta al servidor; solo lectura.
 */
export function AnalyticsPageClient() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const rawTab = search?.get('tab');
  const tab: AnalyticsCategory = isAnalyticsCategory(rawTab) ? rawTab : DEFAULT_TAB;
  const { query, state } = parsePeriodParams(search);
  const go = (nextTab: AnalyticsCategory, nextPeriod: PeriodState) => {
    const qs = periodToParams(nextPeriod, nextTab).toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname);
  };
  const active = ANALYTICS_TABS.find((t) => t.id === tab) ?? ANALYTICS_TABS[0];

  return (
    <div className="space-y-5">
      <header>
        <SectionTitle>Métricas</SectionTitle>
        <p className="mt-1 max-w-3xl text-sm text-text-muted">
          Análisis agregado de la base de contactos, los consentimientos, las campañas Email y la actividad de la plataforma. Solo se muestran datos
          que existen y se pueden calcular de forma fiable; lo demás se indica como no disponible.
        </p>
      </header>

      <PeriodFilter key={`${state.preset}|${state.from}|${state.to}`} value={state} onChange={(next) => go(tab, next)} />

      <div role="tablist" aria-label="Categorías de métricas" className="flex gap-1 overflow-x-auto border-b border-border">
        {ANALYTICS_TABS.map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            role="tab"
            type="button"
            aria-selected={t.id === tab}
            aria-controls="analytics-panel"
            onClick={() => go(t.id, state)}
            className={`whitespace-nowrap px-4 py-2 text-sm font-medium transition-colors ${t.id === tab ? 'border-b-2 border-accent-muted text-accent-soft' : 'text-text-muted hover:text-text'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div id="analytics-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="space-y-3">
        <p className="text-sm text-text-muted">{active.help}</p>
        {tab === 'contacts' ? <AnalyticsSection<ContactsAnalytics> category="contacts" query={query}>{(env) => <ContactsPanel env={env} />}</AnalyticsSection> : null}
        {tab === 'demographics' ? <AnalyticsSection<DemographicsAnalytics> category="demographics" query={query}>{(env) => <DemographicsPanel env={env} />}</AnalyticsSection> : null}
        {tab === 'captation' ? <AnalyticsSection<CaptationAnalytics> category="captation" query={query}>{(env) => <CaptationPanel env={env} />}</AnalyticsSection> : null}
        {tab === 'consents' ? <AnalyticsSection<ConsentsAnalytics> category="consents" query={query}>{(env) => <ConsentsPanel env={env} />}</AnalyticsSection> : null}
        {tab === 'campaigns' ? <AnalyticsSection<CampaignsAnalytics> category="campaigns" query={query}>{(env) => <CampaignsPanel env={env} />}</AnalyticsSection> : null}
        {tab === 'activity' ? <AnalyticsSection<ActivityAnalytics> category="activity" query={query}>{(env) => <ActivityPanel env={env} />}</AnalyticsSection> : null}
      </div>
    </div>
  );
}
