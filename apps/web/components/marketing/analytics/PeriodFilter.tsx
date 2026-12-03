'use client';

import { useState } from 'react';
import { Button, Input } from '@/components';
import { PRESET_OPTIONS, type PeriodState } from '@/lib/marketing/analyticsView';

const todayInBuenosAires = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });

/**
 * Period selector shared by every tab: four presets and a custom range. The server validates the range (up to 366 days, not in the
 * future); here only the obvious mistakes are blocked so the user gets an immediate hint.
 * Selector de período común a todas las pestañas.
 */
export function PeriodFilter({ value, onChange }: { value: PeriodState; onChange: (next: PeriodState) => void }) {
  const [open, setOpen] = useState(value.preset === null);
  const [from, setFrom] = useState(value.from);
  const [to, setTo] = useState(value.to);
  const max = todayInBuenosAires();
  const invalid = from === '' || to === '' || from > to || to > max;
  return (
    <div className="space-y-3" role="group" aria-label="Período de análisis">
      <div className="flex flex-wrap gap-2">
        {PRESET_OPTIONS.map((o) => (
          <Button key={o.value} type="button" size="sm" variant={value.preset === o.value ? 'primary' : 'outline'} aria-pressed={value.preset === o.value} onClick={() => { setOpen(false); onChange({ preset: o.value, from: '', to: '' }); }}>
            {o.label}
          </Button>
        ))}
        <Button type="button" size="sm" variant={value.preset === null ? 'primary' : 'outline'} aria-pressed={value.preset === null} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          Personalizado
        </Button>
      </div>
      {open ? (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!invalid) onChange({ preset: null, from, to });
          }}
        >
          <Input label="Desde" type="date" value={from} max={max} onChange={(e) => setFrom(e.target.value)} />
          <Input label="Hasta" type="date" value={to} max={max} onChange={(e) => setTo(e.target.value)} />
          <Button type="submit" size="sm" disabled={invalid}>Aplicar</Button>
          <p className="basis-full text-xs text-text-muted">
            {from !== '' && to !== '' && from > to ? 'La fecha inicial no puede ser posterior a la final.' : 'Hasta 366 días, sin fechas futuras. Los días se cuentan en hora de Buenos Aires.'}
          </p>
        </form>
      ) : null}
    </div>
  );
}
