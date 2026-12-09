// THE BAND'S MODEL (`pressureBand.test.ts`): views of a page planned frame after frame at the bias
// each frame starts with, their pool feedbacks landing after, each tagged with its view, and the
// images each settle asks (`PagedShadowCacheManager.readPoolFeedback`, `noteBias`).
import {
  PAGED_SHADOW_POOL_PAGES,
  PAGED_SHADOW_PRESSURE_CALM_FRAMES,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import { PagedShadowCacheManager } from './cacheManager.ts'
import type { PagedShadowFramePlan } from './frameSetup.ts'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../lighting/shadows/pagedShadow/mapSettings.ts'
import {
  createPagedShadowViewSettles,
  notePagedShadowFrame,
  stampPagedShadowStats,
  pagedShadowUnsettled,
} from '../../../frame/backend/state/pagedShadowSettle.ts'

/** A plan with maps, none drawn uncached, no distant light owed. */
const PLAN = {
  ...{ uncachedDrawn: false, distantOwed: false, overflow: false, projectionCount: 1 },
} as PagedShadowFramePlan
/** Twenty calm windows, and the frame before them. */
const FRAMES = 20 * (PAGED_SHADOW_PRESSURE_CALM_FRAMES + 1) + 1

/** A view of the model: its name in the cache (`WebgpuView.id`), the settle its images read
 *  (`settleKeyOf`: a page view its own, a planar reflection the main view's), the share of the
 *  pool its plan asks at a bias at a frame — none where it plans nothing that frame —, and, for a
 *  view beside the main one, whether the page asks it at a frame, drawn or held at rest
 *  (`renderWebgpuView`: its `drawnBeside`), at every frame where unsaid. */
export interface ModelView {
  id: string
  settle: string
  asks: (bias: number, frame: number) => number | undefined
  asked?: (frame: number) => boolean
}

/** What the engine does to a view at a frame, before the frame plans: lets it go (its cache
 *  records and its settle, as `releaseWebgpuView`), parks it (`WebgpuView.parked`, read at each
 *  plan: `followParked`), or lands a feedback of a frame of it drawn before (`share` of the pool
 *  asked at the bias the frame starts with). */
interface Engine {
  release(view: ModelView): void
  park(view: ModelView): void
  land(view: ModelView, share: number): void
}

/** A view beside the main one as a plan reads it (`followParked`): the main image the page last asked it beside, and the main
 *  images between its last two asks. */
type Beside = { view: ModelView; id: string; drawnBeside?: number; every?: number }

/** The page's ask of `asked` at main image `frame`, where it asks it (`renderWebgpuView`'s stamps). */
function askedAt(asked: Beside, frame: number) {
  if (!(asked.view.asked?.(frame) ?? true)) return
  asked.every = frame - (asked.drawnBeside ?? frame - 1)
  asked.drawnBeside = frame
}

/** The free pages of a frame that asked `share` of the pool. */
export const freeOf = (share: number) =>
  PAGED_SHADOW_POOL_PAGES - Math.round(share * PAGED_SHADOW_POOL_PAGES)

/** A cache whose pool overflowed at frame 1, raising the bias (`risen`), then whose asks dropped at
 *  frame 2, at the overflow's own bias, to leave `free` pages: a real change, the band lets the bias
 *  fall. */
export function risenThenDropped(free: number) {
  const cache = new PagedShadowCacheManager()
  cache.frameStamp = 1
  const risen = cache.readPoolFeedback(-PAGED_SHADOW_POOL_PAGES, 0)
  cache.frameStamp = 2
  cache.readPoolFeedback(free, 0)
  return { cache, risen }
}

/**
 * `views` over `frames` frames. Each frame, every view that plans reads the bias the frame starts
 * with, and their feedbacks land after, in turn, each tagged with its view: views drawn for any
 * cause, the band's worst case. A bias that moved wakes every settle (`noteBias`). The images
 * counted are those the shadows' settle asks: a view awake is drawn, planned at the bias, its count
 * landed with no page drawn; one at rest is asked none. `event` runs at each frame's start.
 * Returns the bias after each frame, its moves, the images of each settle and the frames they were
 * drawn at.
 */
export function run(
  views: readonly ModelView[],
  event?: (frame: number, engine: Engine) => void,
  shadows = PAGED_SHADOW_DEFAULT_SHADOWS,
) {
  const cache = new PagedShadowCacheManager()
  cache.shadows = shadows
  let drawn = ''
  const settles = createPagedShadowViewSettles(() => drawn)
  const keys = new Set(views.map((view) => view.settle))
  const drawnAt: Record<string, number[]> = Object.fromEntries([...keys].map((key) => [key, []]))
  const biases: number[] = []
  let stamp = 0
  const land = (view: ModelView, share: number) =>
    settles.noteBias(cache.readPoolFeedback(freeOf(share), cache.pressureBias, view.id))
  const release = (view: ModelView) => {
    cache.dropView(view.id)
    settles.drop(view.settle)
    keys.delete(view.settle)
  }
  const park = (view: ModelView) => cache.followParked([{ id: view.id, parked: true }], 0)
  // The views beside the main one as the plans read them: the main image the page last asked each beside, and its rhythm.
  const beside = views.filter((view) => view.id).map((view) => ({ view, id: view.id }))
  for (let frame = 1; frame <= FRAMES; frame++) {
    event?.(frame, { release, park, land })
    // The main view's plan reads them first; the page asks the views beside it after the main image, as the engine draws them.
    cache.followParked(beside, frame)
    for (const asked of beside) askedAt(asked, frame)
    const at = cache.pressureBias
    for (const view of views) {
      const share = view.asks(at, frame)
      if (share === undefined) continue
      cache.beginFrame(++stamp, view.id)
      settles.noteBias(cache.readPoolFeedback(freeOf(share), at, view.id))
    }
    biases.push(cache.pressureBias)
    for (const key of keys) {
      drawn = key
      const settle = settles.current
      if (!pagedShadowUnsettled(settle, true)) continue
      drawnAt[key].push(frame)
      const copy = {} as GPUBuffer
      notePagedShadowFrame(settle, frame, PLAN, 0, cache.pressureBias, true)
      stampPagedShadowStats(settle, copy, frame)
      settles.land(copy, 0)
    }
  }
  const images = Object.fromEntries(Object.entries(drawnAt).map(([key, at]) => [key, at.length]))
  return { biases, images, drawnAt, moves: movesOf(biases) }
}

/** The frames whose bias differs from the frame before's (0 before the first). */
const movesOf = (biases: readonly number[]) =>
  biases.filter((bias, k) => bias !== (biases[k - 1] ?? 0))

/** The moves of `biases` from index `from` on, the first read against the one before it. */
export const movesFrom = (biases: readonly number[], from: number) =>
  biases.filter((bias, k) => k > from && bias !== biases[k - 1]).length

/** Asks that sit at the load (0.85): past it at the finest bias, under its margin once a little
 *  coarser — a clipmap level that a small bias drops. */
export const atTheLoad = (bias: number) => (bias < 0.05 ? 0.87 : 0.78)
/** Asks past the load until a whole level coarser, under its margin from there. */
export const heavy = (bias: number) => (bias < 1 ? 0.95 : 0.78)
/** A view whose asks take three tenths of the pool, at every bias. */
export const SMALL = 0.3

/** A page view whose plans ask `larger`, and the main view asking less, drawn on every frame. */
export const pair = (larger: ModelView['asks']): ModelView[] => [
  { id: 'view1', settle: 'view1', asks: larger },
  { id: '', settle: '', asks: () => SMALL },
]

/** The frame the larger view stops being drawn at, in the cases that let it go. */
export const GONE = 100

/** Whether `biases` fell at frame `from` — under the bias the frame before left — and never rose
 *  after. */
export function fallsFrom(biases: readonly number[], from: number) {
  const after = biases.slice(from - 2)
  return after.every((bias, k) => k === 0 || bias <= after[k - 1]) && after.at(-1)! < after[0]
}

/** The main view's asks halving a level coarser, past the load at none: it rests at the bias its
 *  overflow raised the bias to, under the load. */
export const halving = (bias: number) => 0.9 * 2 ** -bias
/** A page view asking little until frame 50, then asks that raise the bias some 1.5 levels at the
 *  frames `drawn` says it is drawn at, none at the others. */
export const spiking =
  (drawn: (frame: number) => boolean) =>
  (bias: number, frame: number): number | undefined =>
    frame < 50 ? SMALL : drawn(frame) ? 2.4 * 2 ** -bias : undefined
