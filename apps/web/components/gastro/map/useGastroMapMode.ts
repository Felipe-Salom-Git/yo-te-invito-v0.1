'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  INITIAL_GASTRO_MAP_MODE,
  enterGastroMapFullscreen,
  exitGastroMapFullscreen,
  exitGastroMapMode,
  isGastroMapNativeFullscreenAvailable,
  resolveGastroMapEscapeAction,
  toggleGastroMapExpanded,
  type GastroMapModeState,
} from '@/lib/gastro/map/gastroMapMode';
import { resolveGastroMapScrollBehavior } from '@/lib/gastro/map/gastroMapFocus';

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * V3.5-UX S5 — Normal / expanded / fullscreen of the gastro map. The SAME section element (and the
 * same map instance) is used in every mode. Fullscreen uses the native Fullscreen API on that
 * section (so the card, chooser and controls inside it stay visible) and falls back to a fixed,
 * scroll-locked overlay when the API is missing or refused (iPhone Safari, webviews).
 * Modo normal / expandido / pantalla completa sobre un único contenedor y una única instancia.
 */
export function useGastroMapMode(sectionRef: RefObject<HTMLElement | null>) {
  const [state, setState] = useState<GastroMapModeState>(INITIAL_GASTRO_MAP_MODE);
  const stateRef = useRef(state);
  stateRef.current = state;
  const nativeRef = useRef(false);
  const savedScrollRef = useRef(0);
  const previousModeRef = useRef(state.mode);
  const expandButtonRef = useRef<HTMLButtonElement>(null);
  const fullscreenButtonRef = useRef<HTMLButtonElement>(null);
  const [native, setNative] = useState(false);

  const toggleExpanded = useCallback(() => setState((s) => toggleGastroMapExpanded(s)), []);

  const enterFullscreen = useCallback(async () => {
    savedScrollRef.current = window.scrollY;
    setState((s) => enterGastroMapFullscreen(s));
    const el = sectionRef.current;
    if (!isGastroMapNativeFullscreenAvailable(document, el)) return;
    try {
      await el!.requestFullscreen();
      nativeRef.current = true;
      setNative(true);
    } catch {
      // Refused (policy, gesture lost): the CSS fallback already covers the screen.
      nativeRef.current = false;
      setNative(false);
    }
  }, [sectionRef]);

  const exitFullscreen = useCallback(async () => {
    if (nativeRef.current && document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        /* the fullscreenchange listener below reconciles the state */
      }
    }
    nativeRef.current = false;
    setNative(false);
    setState((s) => exitGastroMapFullscreen(s));
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (stateRef.current.mode === 'fullscreen') void exitFullscreen();
    else void enterFullscreen();
  }, [enterFullscreen, exitFullscreen]);

  // The user left native fullscreen with the browser's own Escape / gesture.
  useEffect(() => {
    const onChange = () => {
      if (document.fullscreenElement || !nativeRef.current) return;
      nativeRef.current = false;
      setNative(false);
      setState((s) => exitGastroMapFullscreen(s));
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // Scroll lock while fullscreen; restore scroll + focus when leaving; bring an expanded map into view.
  useEffect(() => {
    const previous = previousModeRef.current;
    previousModeRef.current = state.mode;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    if (state.mode === 'fullscreen') {
      const body = document.body;
      const prevOverflow = body.style.overflow;
      body.style.overflow = 'hidden';
      return () => {
        body.style.overflow = prevOverflow;
      };
    }
    if (previous === 'fullscreen') {
      const y = savedScrollRef.current;
      requestAnimationFrame(() => {
        window.scrollTo({ top: y, behavior: 'auto' });
        fullscreenButtonRef.current?.focus({ preventScroll: true });
      });
    } else if (previous === 'expanded' && state.mode === 'normal') {
      requestAnimationFrame(() => expandButtonRef.current?.focus({ preventScroll: true }));
    } else if (state.mode === 'expanded') {
      const el = sectionRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        const offset = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
        if (rect.top < offset || rect.bottom > window.innerHeight) {
          el.scrollIntoView({ behavior: resolveGastroMapScrollBehavior(reduced), block: 'start' });
        }
      }
    }
    return undefined;
  }, [state.mode, sectionRef]);

  // CSS fallback behaves like a modal: Tab cycles inside the map section.
  useEffect(() => {
    if (state.mode !== 'fullscreen' || native) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const el = sectionRef.current;
      if (!el) return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null);
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      if (!active || !el.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [state.mode, native, sectionRef]);

  const exitMode = useCallback(() => {
    if (stateRef.current.mode === 'fullscreen') void exitFullscreen();
    else setState((s) => exitGastroMapMode(s));
  }, [exitFullscreen]);

  return {
    mode: state.mode,
    state,
    native,
    toggleExpanded,
    toggleFullscreen,
    exitMode,
    expandButtonRef,
    fullscreenButtonRef,
  };
}

/**
 * Single Escape handler for the whole map (card and chooser no longer listen on their own), so the
 * priority is deterministic: close card/chooser → close filters panel → leave the enlarged mode.
 */
export function useGastroMapEscape(input: {
  hasSelection: boolean;
  filtersOpen: boolean;
  mode: GastroMapModeState['mode'];
  onCloseSelection: () => void;
  onCloseFilters: () => void;
  onExitMode: () => void;
}) {
  const ref = useRef(input);
  ref.current = input;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const { hasSelection, filtersOpen, mode, onCloseSelection, onCloseFilters, onExitMode } = ref.current;
      const action = resolveGastroMapEscapeAction({ hasSelection, filtersOpen, mode });
      if (action === 'none') return;
      event.preventDefault();
      if (action === 'close-selection') onCloseSelection();
      else if (action === 'close-filters') onCloseFilters();
      else onExitMode();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
}
