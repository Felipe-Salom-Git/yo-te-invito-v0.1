/**
 * V3.4-E3 — "Is the user editing something?" before applying an update.
 * Detecta formularios con cambios sin guardar para no recargar encima de ellos.
 *
 * A page is dirty after the user types in a field inside a <form> or in any <textarea> / contenteditable.
 * Search boxes and filters (role=search, type=search) do not count. Submitting, resetting or changing route
 * clears the flag.
 */
export type EditableFieldDescriptor = {
  tagName: string;
  type?: string | null;
  isContentEditable?: boolean;
  insideForm: boolean;
  insideSearch: boolean;
};

const NON_DATA_INPUT_TYPES = new Set(['search', 'button', 'submit', 'reset', 'image', 'hidden']);

export function isTrackedEditableField(field: EditableFieldDescriptor): boolean {
  if (field.insideSearch) return false;
  const tag = field.tagName.toUpperCase();
  if (field.isContentEditable) return true;
  if (tag === 'TEXTAREA') return true;
  if (!field.insideForm) return false;
  if (tag === 'SELECT') return true;
  if (tag !== 'INPUT') return false;
  return !NON_DATA_INPUT_TYPES.has((field.type ?? 'text').toLowerCase());
}

let dirty = false;

export function hasUnsavedChanges(): boolean {
  return dirty;
}

export function clearUnsavedChanges(): void {
  dirty = false;
}

function describe(target: EventTarget | null): EditableFieldDescriptor | null {
  if (!(target instanceof HTMLElement)) return null;
  return {
    tagName: target.tagName,
    type: target instanceof HTMLInputElement ? target.type : null,
    isContentEditable: target.isContentEditable,
    insideForm: target.closest('form') !== null,
    insideSearch: target.closest('[role="search"]') !== null,
  };
}

/** Starts listening on the document. Returns the cleanup. */
export function trackUnsavedChanges(doc: Document): () => void {
  const onInput = (e: Event) => {
    const field = describe(e.target);
    if (field && isTrackedEditableField(field)) dirty = true;
  };
  const onClear = () => {
    dirty = false;
  };
  doc.addEventListener('input', onInput, true);
  doc.addEventListener('change', onInput, true);
  doc.addEventListener('submit', onClear, true);
  doc.addEventListener('reset', onClear, true);
  return () => {
    doc.removeEventListener('input', onInput, true);
    doc.removeEventListener('change', onInput, true);
    doc.removeEventListener('submit', onClear, true);
    doc.removeEventListener('reset', onClear, true);
  };
}
