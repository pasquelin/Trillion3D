// A shadow frame end stands only once the queue takes the part of the image that carries it: an
// image dropped after its plan — abandoned, its encode thrown, refused by the queue — ran none of
// the frame, so the cache keeps no frame of it, its pages forgotten and every light drawn uncached
// at the next frame; one the queue took is kept as it always was. It lets go of what the frame
// named: red where the projection context kept the device, the depth pyramid and the camera's
// view, the raster's list its lights, or the raster's frame its device, lights, throttle and atlas
// past the frame — the list keeping its length, its store reused —, or where the projection's
// source and target and the marking's view kept the image's targets, light lists, grid and masks,
// the strands', the water's, the front layer's and the samples' inputs (`pagedShadowFrameEnd.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { commitSubmitted, dropSubmitted } from '../../../../gpu/core/frameRetire.ts'
import { PagedShadowCacheManager } from '../cacheManager.ts'
import { createPagedShadowViewSettles } from '../../../../frame/backend/state/pagedShadowSettle.ts'
import { createPagedShadowProjectionHold } from './pagedShadowProjectionHold.ts'
import { createPagedShadowEngineStats } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowStats.ts'
import type { EnginePagedShadow } from './enginePagedShadow.ts'
import { finishPagedShadowFrame } from './pagedShadowFrameEnd.ts'
import { drawnRaster, drawnScratch, LET_GO, namedBy } from './pagedShadowFrameEnd.fixture.ts'

/** The views the feedback copies of the frame ends were tagged with, in turn. */
const tagged: string[] = []

/** A set that kept a frame of its sun's maps and projected its mask from it, then planned another
 *  frame of the view named `active`, of stamp 2, whose raster drew the plan of stamp `drawn`, and
 *  recorded its end into `encoder` — `throws`: the end's own encode threw midway (its stats'
 *  accumulation) —, its frame scratch `scratch`; what the next frame finds of the cache. */
function endedFrame(
  encoder: GPUCommandEncoder,
  throws = false,
  active = '',
  drawn = 2,
  scratch?: ReturnType<typeof drawnScratch>,
  raster?: ReturnType<typeof drawnRaster>,
) {
  const cache = new PagedShadowCacheManager()
  const sun = cache.lightEntryFor('sun', 1)
  sun.markRendered(1)
  cache.keepFrameForNext({ mapCount: 4, sunBase: 0 })
  const hold = createPagedShadowProjectionHold()
  const mask = {}
  hold.held(mask)
  hold.keep()
  let swaps = 0
  const settles = createPagedShadowViewSettles(() => '')
  const plan = {
    ...{ frameStamp: 2, projectionCount: 4, sunBase: 0, overflow: false },
    ...{ lights: [{ entry: sun }], uncachedDrawn: false },
  }
  const shadows = { shadowAccumulateStats: 0, shadowPrefilteredDistantHistoryBlendFactor: 0 }
  const pagedShadow = {
    plan,
    renderedStamp: drawn,
    state: { cache, maps: { shadows } },
    res: { layout: { cacheEnabled: true }, prevFrameKept: true, swapFrames: () => void swaps++ },
    feedback: {
      encode: (_encoder: unknown, _feedback: unknown, _stats: unknown, view: string) =>
        void tagged.push(view),
    },
    accumulate: {
      encode() {
        if (throws) throw new Error('ACCUMULATE_ENCODE')
      },
    },
    countersOn: false,
    ...{ settles, settle: settles.current },
    stats: createPagedShadowEngineStats(),
    overflow: { drain() {} },
    projectionHold: hold,
    frameScratch: scratch,
    rasterScene: raster,
  } as unknown as EnginePagedShadow
  const views = { main: { id: '' }, active: { id: active }, persistent: [] }
  const rt = { lights: { pagedShadow }, run: { frame: 2 }, views, diag: { engineDiagnostic() {} } }
  const end = () => finishPagedShadowFrame(rt as never, encoder)
  if (throws) assert.throws(end, /ACCUMULATE_ENCODE/)
  else end()
  return () => ({
    previous: cache.prevFrame,
    uncached: sun.isInvalidated(),
    kept: pagedShadow.res.prevFrameKept,
    held: hold.held(mask),
    swaps,
  })
}

// Each case: the frame end's arguments (whether its encode throws, its view, the stamp its raster
// drew), whether the queue takes it or its image is dropped unsubmitted, and what it leaves.
type Ended = readonly [throws: boolean, active: string, drawn: number]
const KEPT = { previous: { mapCount: 4, sunBase: 0 }, kept: true, held: true, swaps: 1 }
for (const { name, ended, submitted, left, why } of [
  {
    name: 'a frame end the queue takes is kept: its frame is the previous one, its pages and mask held',
    ended: [false, '', 2] as const satisfies Ended,
    submitted: true,
    left: { ...KEPT, uncached: false },
  },
  {
    name: "a frame end reads the plan drawn by its stamp: a stamp a frame before left, its end never run, is not its own, though every frame's plan is the same record — its raster skipped, its lights start uncached",
    ended: [false, '', 1] as const satisfies Ended,
    submitted: true,
    left: { ...KEPT, uncached: true },
  },
  {
    name: 'a frame end whose image is dropped unsubmitted leaves no frame the GPU never ran: its pages are forgotten',
    ended: [false, '', 2] as const satisfies Ended,
    submitted: false,
    left: { previous: null, uncached: true, kept: false, held: false, swaps: 1 },
    why: 'no previous frame, every light uncached, no buffer read as the previous frame, the mask projected again',
  },
  {
    name: 'a frame end whose own encode throws, its image then dropped, is forgotten: it stands on the queue from its first step',
    ended: [true, '', 2] as const satisfies Ended,
    submitted: false,
    left: { previous: null, uncached: true, kept: false, held: false, swaps: 0 },
    why: 'its hooks were set before the encode that threw: the pages are forgotten, nothing swapped',
  },
])
  test(name, () => {
    const encoder = {} as GPUCommandEncoder
    const [throws, active, drawn] = ended
    const found = endedFrame(encoder, throws, active, drawn)
    if (submitted) commitSubmitted(encoder)
    else dropSubmitted(encoder)
    assert.deepEqual(found(), left, why)
  })

test("a frame end lets go of what its frame named, written again by the next that draws: the encoder, the camera and the plan of the scratch's frame, a projection it held, never encoded, the device, the depth pyramid and the camera's view its projection context read, and the lights its raster drew", () => {
  const encoder = {} as GPUCommandEncoder
  const scratch = drawnScratch(encoder),
    raster = drawnRaster(scratch)
  endedFrame(encoder, false, '', 2, scratch, raster)
  commitSubmitted(encoder)
  assert.deepEqual(namedBy(scratch, raster), LET_GO)
})

test("a frame end tags its pool feedback with the view whose plan it measures: a page view's frame, its own name", () => {
  tagged.length = 0
  const encoder = {} as GPUCommandEncoder
  endedFrame(encoder, false, 'view3')
  commitSubmitted(encoder)
  assert.deepEqual(tagged, ['view3'])
})
