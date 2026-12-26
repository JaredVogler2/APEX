# APEX mobile product and code review

Baseline commit `c5f1689` on `JaredVogler2/APEX` main. The review covered the app shell,
onboarding, workout runner, planner, exercise catalog, analytics, resilience, coach, settings,
Labs, persistence, service worker, reference gateway and release tooling. The primary use case was
an athlete checking a plan or logging a set one-handed on an iPhone with intermittent reception.

## Changes in this pass

- Progress links directly to the muscle map. The dedicated screen lands on Muscle balance, keeps the
  heat-map and front/back figure choices, and opens a detail sheet when you tap a region or ranked
  muscle. The full muscle list exposes labelled controls and expanded state. Both themes use the same
  data-driven colours, and hatching marks weak spots.
- New original artwork includes the welcome banner and squat, bench and conventional deadlift
  illustrations. The four WebPs add about 78 KiB to the offline bundle. Codex refined the shading and fibre directions in the existing interactive vector figures.
- New Anthropic setups use Haiku 5.5 for quick questions and Sonnet 5.5 for analysis, recommendations,
  projections and plans. Saved configurations retain their model selections. The cost-saving preset
  disables provider fallback. APEX still computes numbers, applies training constraints and requests
  approval for program changes locally.
- The workout-resume clock updates its own component. It previously rerendered the app shell and
  the current screen every second even when no workout was running. Loading placeholders now
  pulse in opacity, which keeps them inside the viewport on narrow phones.

## Release priorities

| Priority | Area | Finding and suggested enhancement |
| --- | --- | --- |
| P0 | iPhone workout | Run the full release journey on a physical iPhone in both Safari and the installed PWA. Start a training session with the phone one-handed, background or lock it midway through rest, log and undo offline, then finish and restore a backup. Include VoiceOver, larger text, and permission-denied timer audio. Mobile emulation cannot reproduce iOS app lifecycle or notification behavior. See [SessionRunner](../src/features/session/SessionRunner.tsx), [rest timers](../src/domain/timing/restTimer.ts) and [release checklist](../README.md#release-checklist). |
| P0 | Data durability | Make offline readiness and backup recency visible. Service-worker registration already tracks offline readiness, while an athlete has no persistent indicator that the cache is ready or their last export is old. Test the first launch with a slow connection and recovery from constrained storage on iOS. See [PWA registration](../src/app/pwa.ts) and [Data & backup](../src/features/settings/SettingsData.tsx). |
| P1 | Workout handoff | A lock can arrive after the runner has unmounted because the cleanup only releases a handle that has already resolved. Release late acquisitions and exercise rapid navigation away from and back to a session. Test takeover while a second tab is active. See [workout lock hook](../src/features/session/useWorkoutLock.ts) and [cross-tab coordination](../src/data/tabs.ts). |
| P1 | Home, Train and session review | *Home, Start, rest and Undo: done on 2026-12-25, see [ADR 0023](adr/0023-today-first-and-one-button.md).* Put Resume or Start and the next prescribed load in a stable thumb position. During rest, keep the next load, reps and plates together, with Edit/Undo near the log action. In the review, show the one planned adjustment for next time before the full session breakdown. Verify the flow with iPhone SE sizing and longer exercise names. See [Home](../src/features/home/Home.tsx), [Train](../src/features/train/TrainScreen.tsx), [rest panel](../src/features/session/RestPanel.tsx) and [review](../src/features/session/SessionReview.tsx). |
| P1 | Planning and resilience | Surface the reason for a swap and any changed equipment, working sets or time before the user starts the revised session. Keep symptom check-ins reachable from the runner, and show tendon exposure in a separate view from the muscle-volume proxy. Preserve the current safety-rule precedence and confirm consequential changes. See [planner](../src/domain/planner/generate.ts) and [check-in sheet](../src/features/resilience/CheckinSheet.tsx). |
| P1 | Progress and analytics | Use explicit calendar windows everywhere. The overview currently takes the last four logged week buckets for muscle exposure and intensity, which can span more than four calendar weeks for intermittent lifters. The muscle map already uses full ISO weeks. Mark skipped weeks as gaps, show data coverage on forecasts, and keep verified singles visually distinct from estimated maxima. See [overview](../src/features/progress/Progress.tsx), [weekly metrics](../src/domain/load/metrics.ts) and [muscle balance](../src/domain/body/muscleBalance.ts). |
| P1 | Coach quality and spend | Evaluate Haiku and Sonnet on a fixed set of synthetic histories. Measure verified citation rate, forecast-range fidelity, valid proposals, response latency and cost by intent. Test a gateway that allows both models. The connection check exercises one routed model, and the budget check reserves against the requested model. Keep provider retries off where predictable spend matters, and consider reserving against the configured fallback model when a retry is enabled. See [intents](../src/coach/intents.ts), [client](../src/ai/client.ts), [budget](../src/ai/budget.ts) and [gateway contract](AI_GATEWAY.md). |
| P2 | Exercise library and artwork | Create a consistent, pose-checked start/end series for the most-used movements first. Test the atlas with a strength coach before release, especially shoulder and lower-leg boundaries. Show muscle groups and technique cues for exercises without a dedicated illustration. Keep future large media out of mandatory app-shell precaching. See [catalog](../src/domain/catalog/seed.ts), [artwork](ASSETS.md) and [precache](../vite-plugins/apex-sw.ts). |
| P2 | Settings and Labs | Provide a short path to units, gym equipment and backup. Give optional features clear device capability labels and keep them out of the active workout by default. Treat file import and voice entry as sensitive flows and exercise denied permission and partial-file cases. See [settings](../src/features/settings/Settings.tsx), [Labs](../src/features/settings/SettingsLabs.tsx), [body import](../src/features/body/BodyImport.tsx) and [set entry](../src/features/session/SetEntrySheet.tsx). |
| P2 | Performance and offline updates | On older iPhones, profile a long logged history, repeated navigation, and an app update with two tabs open. The worker reduces analytics computation on the main thread, while the dashboard snapshot still reads whole IndexedDB tables. Measure cold launch and tap-to-log latency before introducing indexes, incremental snapshots, or a more selective asset cache. See [analytics input](../src/data/analyticsInput.ts), [worker client](../src/workers/analyticsClient.ts) and [service worker](../src/sw/service-worker.ts). |

Anthropic’s published base rates per million tokens are $2 input and $10 output for Sonnet 5.5,
$4 and $20 for Opus 5.5, and $0.10 and $0.50 for Haiku 5.5 on prompts up to 100,000 tokens.
[Anthropic pricing](https://platform.claude.com/docs/en/models/pricing)
