// A world's loading on what draws it (`follow.ts`, `worldLoadingOf`): the run-time fields its first
// image waits for, as its engine reads them, said from its frames. Each test names the mutant that
// turns it red.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { FrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'
import { worldLoadingOf } from './follow.ts'

test('the run-time fields the engine says the first image waits for reach the world’s loading', async () => {
  // Mutant: `worldLoadingOf` hands the loading no `fields` — the wait is said as the first image.
  let hook = (_frame: { metrics: FrameMetrics }) => {}
  const frames = { add: (heard: typeof hook) => ((hook = heard), () => {}) }
  const canvas = {} as HTMLCanvasElement // no document holds it: no indicator is made
  const device = { ready: Promise.resolve() }
  const loading = worldLoadingOf(
    { canvas, frames, device, fields: () => ({ built: 0, waited: 2 }) },
    {},
    undefined,
  )
  await device.ready
  hook({ metrics: { frameVerdict: 'withheld', pagesLoading: 0, pageLoads: 0 } as FrameMetrics })
  assert.deepEqual(
    [loading.read().step, loading.read().completed, loading.read().total],
    ['fields', 0, 2],
  )
})
