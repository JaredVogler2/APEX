/** Lists of plates and dumbbells as people type them. A comma may separate, or stand for the decimal point. */

const PLATE = /(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+)/gi

/** "45x4, 25x2, 2.5x2" (weight x pairs). Null when anything else stands in the text. */
export function parsePlates(text: string): { weight: number; pairs: number }[] | null {
  if (text.replace(PLATE, '').replace(/[\s,;]/g, '')) return null
  return [...text.matchAll(PLATE)].map((m) => ({ weight: Number(m[1]!.replace(',', '.')), pairs: Number(m[2]) }))
}

/**
 * "10, 12.5, 15", lightest first and each once. Where the sizes are kept apart by spaces, ",5" stuck
 * to a number is a decimal comma: "10 12,5 15". Null when anything but numbers stands in the text.
 */
export function parseSizes(text: string): number[] | null {
  const apart = /\s|;/.test(text.trim()) ? text.replace(/(\d),5(?=[\s,;]|$)/g, '$1.5') : text
  const sizes = apart.split(/[\s,;]+/).filter(Boolean).map((s) => (/^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN))
  return sizes.every((n) => n > 0) ? [...new Set(sizes)].sort((a, b) => a - b) : null
}
