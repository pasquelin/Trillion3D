// An image dropped between its shadow plan and its frame end — a mirrored view's encode that
// threw, caught — forgets the pages the cache would keep of it as it is dropped
// (`vsmImageDropped`): red at the base, where its marks stood for pages the GPU never drew. It
// lets go of what the frame named, as a frame end does (`vsmFrameEnd.test.ts`); one dropped
// before it plans leaves the cache its frame.
import test from 'node:test'
import assert from 'node:assert/strict'
import { abandonFrameEncoder, openFrameEncoder } from '../../../../frame/render/encoder.ts'
import { makerDevice, submitting } from '../../../../frame/render/encoder.fixture.ts'
import { VsmCacheManager } from '../cacheManager.ts'
import { createVsmProjectionHold } from './vsmProjectionHold.ts'
import type { EngineVsm } from './engineVsm.ts'
import { vsmImageDropped } from './vsmFrameEnd.ts'
import { LET_GO, drawnRaster, drawnScratch, imageInputs, namedBy } from './vsmFrameEnd.fixture.ts'

test('an image dropped between its shadow plan and its frame end lets go of what its frame named, as a frame end does', () => {
  const encoder = {} as GPUCommandEncoder
  const scratch = drawnScratch(encoder),
    raster = drawnRaster(scratch)
  const vsm = {
    plan: {},
    renderedStamp: 2,
    state: { cache: new VsmCacheManager() },
    projectionHold: createVsmProjectionHold(),
    res: { layout: { cacheEnabled: true }, prevFrameKept: true },
    frameScratch: scratch,
    rasterScene: raster,
  } as unknown as EngineVsm
  vsmImageDropped({ lights: { vsm } })
  assert.deepEqual(namedBy(scratch, raster), LET_GO)
})

/** A cache whose main view kept a frame of its sun's and a lamp's maps, then a mirrored view
 *  planned its own — its raster marking its sun and the lamp every view shares drawn —, the image of
 *  `vsm`'s set dropped as `encodeImage` drops any image whose encode threw (`abandonFrameEncoder`):
 *  `planned` false, before any plan of its own. What the next image finds. */
function mirrorDropped(planned: boolean) {
  const cache = new VsmCacheManager()
  cache.beginFrame(1)
  const sun = cache.lightEntryFor('sun', 1, ''),
    lamp = cache.lightEntryFor('lamp', 6)
  sun.markRendered(1)
  lamp.markRendered(1)
  cache.keepFrameForNext({ mapCount: 7, sunBase: 6 })
  cache.beginFrame(2, 'view1')
  const mirrored = cache.lightEntryFor('sun', 1, 'view1')
  for (const marked of [mirrored, cache.lightEntryFor('lamp', 6)]) marked.markRendered(2)
  const hold = createVsmProjectionHold()
  const mask = {}
  hold.held(mask)
  hold.keep()
  const plan = planned
    ? { frameStamp: 2, projectionCount: 8, sunBase: 6, overflow: false }
    : undefined
  const vsm = {
    plan,
    renderedStamp: plan ? plan.frameStamp : 0,
    state: { cache },
    projectionHold: hold,
    res: { layout: { cacheEnabled: true }, prevFrameKept: true },
    frameScratch: {
      ...{ projecting: planned, holding: {}, frame: {} },
      ...{ context: { camera: {} }, raster: [] },
      ...imageInputs(),
    },
  } as unknown as EngineVsm
  const device = makerDevice('takes'),
    rt = submitting(device)
  Object.assign(rt.lights, { vsm })
  openFrameEncoder(rt, device)
  abandonFrameEncoder(rt)
  return {
    previous: [cache.prevFrame, cache.hasPreviousFrame(''), cache.hasPreviousFrame('view1')],
    uncached: [sun, lamp, mirrored].map((entry) => entry.isInvalidated()),
    kept: [vsm.res.prevFrameKept, hold.held(mask)],
    plan: [vsm.plan, vsm.renderedStamp, vsm.frameScratch!.projecting],
  }
}

test("a mirrored view's image that throws between its shadow plan and its frame end, caught and dropped, leaves no frame the GPU never ran: its plan and every view's pages are forgotten", () => {
  assert.deepEqual(mirrorDropped(true), {
    previous: [null, false, false],
    uncached: [true, true, true],
    kept: [false, false],
    plan: [undefined, 0, false],
  })
})

test('an image dropped before it plans leaves the shadows’ cache its frame', () => {
  assert.deepEqual(mirrorDropped(false), {
    previous: [{ mapCount: 7, sunBase: 6 }, true, false],
    uncached: [false, false, false],
    kept: [true, true],
    plan: [undefined, 0, false],
  })
})
