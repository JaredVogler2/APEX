import type { ReactNode } from 'react'
import { formatLocalDate, type LocalDate } from '../../domain/time/time'
import { assetUrl } from '../../ui/AssetSlot'
import { Skeleton } from '../../ui/primitives'
import styles from './Today.module.css'

const photo = assetUrl('onboarding-hero')

/** The frame of today's card. It shows at once; the workout is worked out right after. */
export function TodayShell({ today, title, sub, children }: { today: LocalDate; title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <section className={styles.card} aria-labelledby="today-heading" data-testid="today">
      <div className={styles.hero}>
        {photo ? <img src={photo} alt="" className={styles.photo} /> : null}
        <div className={styles.kicker}>
          <h1 id="today-heading">Today's training</h1>
          <span className="num">{formatLocalDate(today, { withWeekday: true })}</span>
        </div>
        <div className={styles.title}>{title}</div>
        {sub ? <p className={styles.sub}>{sub}</p> : null}
      </div>
      {children}
    </section>
  )
}

export function TodayLoading({ today }: { today: LocalDate }) {
  return (
    <TodayShell today={today} title={<span className={styles.waiting} />} sub={<span className={styles.waitingSub} />}>
      <div className="space-y-3 p-4" role="status" aria-label="Working out today’s training">
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
        <Skeleton className="h-56" />
        <Skeleton className="h-16" />
      </div>
    </TodayShell>
  )
}
