import { assetUrl } from '../../ui/AssetSlot'
import { BrandLockup } from '../../ui/Brand'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import styles from './Welcome.module.css'

const heroUrl = assetUrl('onboarding-hero')

export function Welcome({
  onStart,
  onDemo,
  onRestore,
  exploring,
}: {
  onStart: () => void
  onDemo: () => void
  onRestore: () => void
  exploring: boolean
}) {
  return (
    <section className={styles.landing} aria-labelledby="welcome-heading">
      <div className={styles.frame}>
        <div className={styles.visual}>
          {heroUrl ? (
            <img
              src={heroUrl}
              alt="Strength athlete gripping a loaded barbell"
              width={1200}
              height={900}
              fetchPriority="high"
              decoding="async"
              className={styles.photo}
            />
          ) : null}
        </div>

        <header className={styles.brand}>
          <BrandLockup tone="light" />
        </header>

        <div className={styles.intro}>
          <div className={styles.copy}>
            <h1 id="welcome-heading" className={styles.title}>
              Get stronger. <span>On your time.</span>
            </h1>
            <p>Build your plan, log each lift, and see what to train next.</p>
          </div>
          <div className={styles.actions}>
            <Button variant="primary" block className={styles.start} onClick={onStart}>
              Get started
              <Icon name="arrowRight" size={21} />
            </Button>
            <Button variant="secondary" block onClick={onDemo} loading={exploring}>
              Explore with demo data
            </Button>
            <Button variant="ghost" block icon="upload" onClick={onRestore}>
              Restore from a backup
            </Button>
            <p className={styles.privacy}>
              <Icon name="lock" size={14} /> No account needed. Works offline.
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
