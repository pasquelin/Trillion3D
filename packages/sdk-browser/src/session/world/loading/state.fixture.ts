// A world's loading as its tests drive it (`state.ts`): a drawing world whose frames a test draws,
// and numbers drawn the same for one seed.
import type { FrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'
import { createWorldLoading, type FirstImageFields, type WorldLoading } from './state.ts'
import { lcgRandom } from '../../../../../math/src/sequence/random.ts'

/** A drawing world's loading, its frames' hook kept to be called, every state it told kept; `inputs`,
 *  the fields its first image waits for, its clock and whether it draws its frames now. */
export function drawing(
  inputs: { fields?: () => FirstImageFields; now?: () => number; drawing?: () => boolean } = {},
) {
  const hooks = new Set<(frame: { metrics: FrameMetrics }) => void>()
  const onFrame = (hook: (frame: { metrics: FrameMetrics }) => void) => (
    hooks.add(hook),
    () => void hooks.delete(hook)
  )
  const loading = createWorldLoading({ draws: true, onFrame, ...inputs })
  const told: WorldLoading[] = []
  loading.listen((state) => told.push(state))
  /** A frame drawn with `verdict`, `flying` pages in flight, `owedShown` the image drawn for its
   *  slot an earlier frame owed that went on the canvas at this one, none when absent. */
  const frame = (verdict: string, flying = 0, owedShown: number | null = null) => {
    const metrics = {
      frameVerdict: verdict,
      pagesLoading: flying,
      pageLoads: 5,
      owedShown,
    } as FrameMetrics
    for (const hook of [...hooks]) hook({ metrics })
  }
  return { loading, told, frame, hooks }
}

/** A generator of numbers in [0, 1), the same for one `seed`. */
export function seeded(seed: number) {
  return lcgRandom(seed >>> 0 || 1)
}
