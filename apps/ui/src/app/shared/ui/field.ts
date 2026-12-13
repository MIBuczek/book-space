/**
 * The ids a field's hint and error contribute to `aria-describedby` (#213).
 *
 * One function rather than the same expression in five controls: the association is what makes
 * an error audible, and a control that composed it slightly differently would be silent to a
 * screen reader while looking correct on the screen.
 *
 * Returns `null` when there is neither a hint nor an error, so the attribute is absent rather
 * than empty — an empty `aria-describedby` points at nothing and is the kind of markup a
 * validator reports and a reader ignores.
 */
export function fieldDescribedBy(id: string, hint: string, error: string | null): string | null {
  const ids: string[] = [];
  if (hint !== '') {
    ids.push(`${id}-hint`);
  }
  if (error) {
    ids.push(`${id}-error`);
  }
  return ids.length === 0 ? null : ids.join(' ');
}
