import { Link } from '../app/router'
import { EmptyState } from '../ui/primitives'

export function NotFound() {
  return (
    <div className="mx-auto max-w-xl px-4 pt-16">
      <EmptyState
        icon="route"
        title="Page not found"
        action={
          <Link to={{ name: 'home' }} className="font-semibold text-accent-ink underline">
            Go to Home
          </Link>
        }
      >
        This link doesn't match anything in APEX.
      </EmptyState>
    </div>
  )
}
