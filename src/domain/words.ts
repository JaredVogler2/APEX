/** A list for the middle of a sentence: "a", "a and b", "a, b and c". */
export const inWords = (xs: readonly string[]): string => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)

/** When a change is looked at again: "Checked again in 3 weeks." */
export const checkedAgain = (days: number): string => `Checked again in ${days % 7 ? `${days} days` : days === 7 ? 'a week' : `${days / 7} weeks`}.`

/** For the start of a sentence or a label. */
export const capitalized = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)
