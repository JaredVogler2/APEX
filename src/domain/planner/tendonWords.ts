/** How the weekly tendon work of a lift is described, on Resilience and by the coach. Pure. */
import type { TendonStatus } from './tendon'

const ago = (days: number) => (days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`)

export function tendonDetail(r: TendonStatus, plan: { next: string; usualMin: number; dayLabel: (key: string) => string }): string {
  switch (r.state) {
    case 'done':
      return `Last ${ago(r.since!)}.${r.item ? ` Next with ${plan.dayLabel(r.item.dayKey)}.` : ''}`
    case 'next':
      return `In your next workout, ${plan.next}.`
    case 'planned':
      return `With ${plan.dayLabel(r.item!.dayKey)}.`
    case 'no-room':
      return `Your ${Math.round(plan.usualMin)}-minute workouts have no room for it.`
    case 'paused':
      return 'Waits until your symptoms or limits allow it.'
    case 'declined':
      return 'You turned it off.'
    case 'no-exercise':
      return 'None fits your equipment.'
  }
}
