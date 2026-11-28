import { Component, type ErrorInfo, type ReactNode } from 'react'

interface State {
  error: Error | null
}

/**
 * Catches render errors. Shows a recovery screen without echoing error details that could contain
 * user data; nothing is reported anywhere (no telemetry).
 */
export class ErrorBoundary extends Component<
  { children: ReactNode; fallback?: (reset: () => void) => ReactNode },
  State
> {
  override state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Intentionally no logging/telemetry: errors may contain personal training data.
  }

  reset = () => this.setState({ error: null })

  override render() {
    if (this.state.error) {
      if (this.props.fallback) return this.props.fallback(this.reset)
      return (
        <div
          role="alert"
          className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center gap-3 px-6 text-center"
        >
          <p className="text-xl font-bold">This screen hit a problem</p>
          <p className="text-[15px] text-text-2">
            Your data is stored on this device and was not affected. Try again, or go back to Home.
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              className="min-h-12 rounded-2xl bg-accent px-5 font-semibold text-on-accent"
              onClick={this.reset}
            >
              Try again
            </button>
            <a
              href="/"
              className="flex min-h-12 items-center rounded-2xl border border-line px-5 font-semibold"
            >
              Home
            </a>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
