import { describe, expect, it } from 'vitest'
import { estimatedTotalSeries } from './estimatedTotalSeries'

describe('estimated total trend on Home', () => {
  const recent = { localDate: '2026-11-24', e1rm: 100 }
  const improved = { localDate: '2026-12-05', e1rm: 110 }
  it('shows recent weekly estimates when there is less than eight weeks of history', () => {
    expect(estimatedTotalSeries([[recent, improved], [recent], [recent]], '2026-12-06')).toEqual([
      300, 310,
    ])
  })
  it('omits the trend if one lift only has old or future estimates', () => {
    expect(
      estimatedTotalSeries(
        [
          [recent],
          [recent],
          [
            { localDate: '2026-08-01', e1rm: 100 },
            { localDate: '2026-12-09', e1rm: 105 },
          ],
        ],
        '2026-12-06',
      ),
    ).toEqual([])
  })
})
