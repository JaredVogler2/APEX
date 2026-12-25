/**
 * A number as people type it: "82.5", "82,5", "1,000", "1 000". Null when the text isn't one number.
 *
 * A comma before every group of exactly three digits separates thousands, which is how APEX writes
 * them ("1,000 lb"). Any other comma is a decimal comma: many phone keypads offer nothing else.
 */
export function parseNumber(text: string): number | null {
  const typed = text.replace(/[\s'’]/g, '')
  const plain = /^[+-]?[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(typed)
    ? typed.replaceAll(',', '')
    : /^[+-]?[1-9]\d{0,2}(\.\d{3})+,\d*$/.test(typed)
      ? typed.replaceAll('.', '').replace(',', '.')
      : typed.replace(',', '.')
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : null
}

/** What can stand in a number field while someone types: digits and separators, up to `max` characters. */
export const numberChars = (text: string, max: number): string => text.replace(/[^\d.,]/g, '').slice(0, max)
