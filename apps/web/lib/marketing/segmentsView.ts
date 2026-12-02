/**
 * M4-S4 — Pure view logic of the Marketing segments, recipients and dashboard UI. No React, no HTTP.
 * Like `contactsView.ts`, it only TRANSLATES what the backend decided; it contains no eligibility, consent or age rule.
 */
import type { ContactFilters, Indicator, SegmentView } from '@yo-te-invito/shared';
import { CONFIRMATION_LABELS, CONSENT_STATUS_LABELS, DECLARED_SOURCE_LABELS, POPULATION_FILTER_OPTIONS, contactsStateToParams, formatDate } from './contactsView';

/** Human description of the filters of a segment (labels only; the server is the authority on what they mean). */
export function describeFilters(f: ContactFilters): string[] {
  const out: string[] = [];
  if (f.name) out.push(`Nombre contiene «${f.name}»`);
  if (f.email) out.push(`Email comienza con «${f.email}»`);
  if (f.phone) out.push(`Teléfono comienza con «${f.phone}»`);
  if (f.city) out.push(`Ciudad contiene «${f.city}»`);
  if (f.ageMin !== undefined || f.ageMax !== undefined) out.push(`Edad ${f.ageMin ?? '0'}–${f.ageMax ?? '120'}`);
  if (f.birthMonth !== undefined) out.push(`Cumple en el mes ${f.birthMonth}`);
  if (f.upcomingBirthdayDays !== undefined) out.push(`Cumpleaños en los próximos ${f.upcomingBirthdayDays} días`);
  if (f.createdFrom || f.createdTo) out.push(`Incorporado ${f.createdFrom ?? '…'} → ${f.createdTo ?? '…'}`);
  if (f.lastInteractionFrom || f.lastInteractionTo) out.push(`Última interacción ${f.lastInteractionFrom ?? '…'} → ${f.lastInteractionTo ?? '…'}`);
  if (f.source) out.push(`Fuente ${f.source}`);
  if (f.population) out.push(POPULATION_FILTER_OPTIONS.find((o) => o.value === f.population)?.label ?? f.population);
  if (f.declaredSource) out.push(`Fuente declarada: ${DECLARED_SOURCE_LABELS[f.declaredSource]}`);
  if (f.confirmation) out.push(CONFIRMATION_LABELS[f.confirmation]);
  if (f.account) out.push(f.account === 'REGISTERED' ? 'Usuarios registrados' : 'Contactos sin cuenta');
  if (f.verification) out.push(f.verification === 'VERIFIED' ? 'Email verificado' : 'Email no verificado');
  if (f.consentStatus) out.push(CONSENT_STATUS_LABELS[f.consentStatus]);
  if (f.eligibleEmail !== undefined) out.push(f.eligibleEmail ? 'Elegible para Email' : 'No elegible para Email');
  if (f.eligibleWhatsapp !== undefined) out.push(f.eligibleWhatsapp ? 'Elegible para WhatsApp' : 'No elegible para WhatsApp');
  return out;
}

/** Link to the contacts base with the filters of a segment. */
export function contactsHrefForFilters(filters: ContactFilters | null): string {
  const qs = filters ? contactsStateToParams({ filters }).toString() : '';
  return qs ? `/marketing/contactos?${qs}` : '/marketing/contactos';
}

/** Link to the recipients view of a saved segment (the server reads its filters; the URL carries only the id). */
export function recipientsHrefForSegment(segmentId: string): string {
  return `/marketing/destinatarios?segmentId=${encodeURIComponent(segmentId)}`;
}

/** Link to the recipients view of ad-hoc filters. */
export function recipientsHrefForFilters(filters: ContactFilters): string {
  const qs = contactsStateToParams({ filters }).toString();
  return qs ? `/marketing/destinatarios?${qs}` : '/marketing/destinatarios';
}

export function creatorLabel(c: SegmentView['createdBy']): string {
  const who = c.isYou ? 'vos' : c.name ?? 'una cuenta que ya no existe';
  return `${who} (${c.role === 'ADMIN' ? 'administrador' : 'Marketing'})`;
}

export function segmentMeta(s: SegmentView): string {
  return `Creado por ${creatorLabel(s.createdBy)} el ${formatDate(s.createdAt)} · modificado el ${formatDate(s.updatedAt)}`;
}

/** Text of a dashboard indicator. A calculation that could not be completed is NEVER shown as a number. */
export function indicatorText(ind: Indicator<number>): { text: string; ok: boolean } {
  if (ind.status === 'OK') return { text: ind.value.toLocaleString('es-AR'), ok: true };
  if (ind.status === 'NOT_COMPUTABLE') return { text: `No calculable (más de ${ind.limit.toLocaleString('es-AR')} contactos a evaluar)`, ok: false };
  return { text: 'No disponible', ok: false };
}

/** Date `YYYY-MM-DD` of `days` before `iso`, in the Argentina calendar (used only to build a link). */
export function calendarDaysBefore(iso: string, days: number): string {
  const d = new Date(new Date(iso).getTime() - days * 86_400_000);
  return d.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
}
