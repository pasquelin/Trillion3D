// An image dropped between its shadow plan and its frame end — a mirrored view's encode that threw,
// caught — forgets the frame as it is dropped (`pagedShadowImageDropped`): its plan and every view's pages
// forgotten, every light drawn uncached at the next image — red at the base, where its marks stood
// for pages the GPU never drew —; one dropped before it plans leaves the cache its frame. It lets
// go of what its frame named, as a frame end does (`pagedShadowFrameEnd.fixture.ts`).
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { families } from '../../../../session/host/families.ts'
import { abandonFrameEncoder, openFrameEncoder } from '../../../../frame/render/encoder.ts'
import { makerDevice, submitting } from '../../../../frame/render/encoder.fixture.ts'
import { PagedShadowCacheManager } from '../cacheManager.ts'
import { createPagedShadowProjectionHold } from './pagedShadowProjectionHold.ts'
import type { EnginePagedShadow } from './enginePagedShadow.ts'
import { pagedShadowImageDropped } from './pagedShadowFrameEnd.ts'
import {
  drawnRaster,
  drawnScratch,
  imageInputs,
  LET_GO,
  namedBy,
} from './pagedShadowFrameEnd.fixture.ts'

// The shadows' code held, as a session that planned a frame holds it: an image dropped reaches its
// frame end's drop through the family (`shadowsCode`, `abandonFrameEncoder`).
const shadowsFamily = families.shadows
const table = families as Record<'shadows', unknown>
before(() => void (table.shadows = { ...shadowsFamily, held: () => ({ pagedShadowImageDropped }) }))
after(() => void (table.shadows = shadowsFamily))

test('an image dropped between its shadow plan and its frame end lets go of what its frame named, as a frame end does', () => {
  const encoder = {} as GPUCommandEncoder
  const scratch = drawnScratch(encoder),
    raster = drawnRaster(scratch)
  const pagedShadow = {
    plan: {},
    renderedStamp: 2,
    state: { cache: new PagedShadowCacheManager() },
    projectionHold: createPagedShadowProjectionHold(),
    res: { layout: { cacheEnabled: true }, prevFrameKept: true },
    frameScratch: scratch,
    rasterScene: raster,
  } as unknown as EnginePagedShadow
  pagedShadowImageDropped({ lights: { pagedShadow } } as unknown as Parameters<
    typeof pagedShadowImageDropped
  >[0])
  assert.deepEqual(namedBy(scratch, raster), LET_GO)
})

/** A cache whose main view kept a frame of its sun's and a lamp's maps, then a mirrored view
 *  planned its own — its raster marking its sun and the lamp every view shares drawn —, the image of
 *  `pagedShadow`'s set dropped as `encodeImage` drops any image whose encode threw (`abandonFrameEncoder`):
 *  `planned` false, before any plan of its own. What the next image finds. */
function mirrorDropped(planned: boolean) {
  const cache = new PagedShadowCacheManager()
  cache.beginFrame(1)
  const sun = cache.lightEntryFor('sun', 1, ''),
    lamp = cache.lightEntryFor('lamp', 6)
  sun.markRendered(1)
  lamp.markRendered(1)
  cache.keepFrameForNext({ mapCount: 7, sunBase: 6 })
  cache.beginFrame(2, 'view1')
  const mirrored = cache.lightEntryFor('sun', 1, 'view1')
  for (const marked of [mirrored, cache.lightEntryFor('lamp', 6)]) marked.markRendered(2)
  const hold = createPagedShadowProjectionHold()
  const mask = {}
  hold.held(mask)
  hold.keep()
  const plan = planned
    ? { frameStamp: 2, projectionCount: 8, sunBase: 6, overflow: false }
    : undefined
  const pagedShadow = {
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
  } as unknown as EnginePagedShadow
  const device = makerDevice('takes'),
    rt = submitting(device)
  Object.assign(rt.lights, { pagedShadow })
  openFrameEncoder(rt, device)
  abandonFrameEncoder(rt)
  return {
    previous: [cache.prevFrame, cache.hasPreviousFrame(''), cache.hasPreviousFrame('view1')],
    uncached: [sun, lamp, mirrored].map((entry) => entry.isInvalidated()),
    kept: [pagedShadow.res.prevFrameKept, hold.held(mask)],
    plan: [pagedShadow.plan, pagedShadow.renderedStamp, pagedShadow.frameScratch!.projecting],
  }
}

for (const { name, planned, left } of [
  {
    name: "a mirrored view's image that throws between its shadow plan and its frame end, caught and dropped, leaves no frame the GPU never ran: its plan and every view's pages are forgotten",
    planned: true,
    left: { previous: [null, false, false], uncached: [true, true, true], kept: [false, false] },
  },
  {
    name: 'an image dropped before it plans leaves the shadows’ cache its frame',
    planned: false,
    left: {
      previous: [{ mapCount: 7, sunBase: 6 }, true, false],
      uncached: [false, false, false],
      kept: [true, true],
    },
  },
])
  test(name, () => {
    assert.deepEqual(mirrorDropped(planned), { ...left, plan: [undefined, 0, false] })
  })
