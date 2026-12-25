/** Evaluation runs (docs/TEST_PLAN.md). They are not part of `npm test`: they measure, they don't pass or fail. */
import { availableParallelism } from 'node:os'
import { defineConfig } from 'vitest/config'

/** Processes that share the work; one processor stays free. */
const parts = Math.max(1, availableParallelism() - 1)

const project = (name: string, file: string, groupOrder: number, part = 0) => ({
  extends: true as const,
  test: {
    name,
    include: [`eval/${file}.eval.ts`],
    environment: 'node',
    setupFiles: ['src/test/setup.ts'],
    provide: { part, parts },
    // The report waits for every part.
    sequence: { groupOrder },
  },
})

/** `--mode live` asks a real AI (eval/live.eval.ts). */
export default defineConfig(({ mode }) => ({
  define: { __APP_VERSION__: JSON.stringify('eval') },
  test: {
    disableConsoleIntercept: true,
    maxWorkers: parts,
    projects: mode === 'live' ? [project('live', 'live', 0)] : [...Array.from({ length: parts }, (_, part) => project(`part-${part + 1}`, 'coach', 0, part)), project('report', 'report', 1)],
  },
}))
