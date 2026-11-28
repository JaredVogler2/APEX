import male from './male.webp'
import female from './female.webp'

export const FIGURE_ARTWORK = { male, female }
export type Figure = keyof typeof FIGURE_ARTWORK
