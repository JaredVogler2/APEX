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
        <header className={styles.brand}>
          <BrandLockup />
        </header>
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
        <div className={styles.intro}>
          <div className={styles.copy}>
            <p className={styles.category}>Strength training</p>
            <h1 id="welcome-heading" className={styles.title}>
              Get stronger. <span>On your time.</span>
            </h1>
            <p className={styles.description}>
              Plan a session around the time you have. Log your lifts and see where your strength is
              growing.
            </p>
          </div>
          <div className={styles.actions}>
            <Button variant="primary" className={styles.start} onClick={onStart}>
              Get started
              <Icon name="arrowRight" size={19} />
            </Button>
            <Button variant="secondary" onClick={onDemo} loading={exploring}>
              Explore with demo data
            </Button>
          </div>
          <Button variant="ghost" icon="upload" className={styles.restore} onClick={onRestore}>
            Restore from a backup
          </Button>
        </div>
        <p className={styles.privacy}>
          <Icon name="lock" size={15} /> Your training log stays in this browser. Works offline.
        </p>
      </div>
    </section>
  )
}
