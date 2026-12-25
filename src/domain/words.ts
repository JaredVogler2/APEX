/** A list for the middle of a sentence: "a", "a and b", "a, b and c". */
export const inWords = (xs: readonly string[]): string => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)
