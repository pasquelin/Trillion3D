// A shadow frame end stands only once the queue takes the part of the image that carries it: an
// image dropped after its plan — abandoned, its encode thrown, refused by the queue — ran none of
// the frame, so the cache keeps no frame of it, its pages forgotten and every light drawn uncached
// at the next frame; one the queue took is kept as it always was. An image dropped between its plan
// and its frame end — a mirrored view's encode that threw, caught — forgets them as it is dropped
// (`vsmImageDropped`): red at the base, where its marks stood for pages the GPU never drew. Either
// lets go of what the frame named: red where the projection context kept the device, the depth
// pyramid and the camera's view, the raster's list its lights, or the raster's frame its device,
// lights, throttle and atlas past the frame — the list keeping its length, its store reused —, or
// where the projection's source and target and the marking's view kept the image's targets, light
// lists, grid and masks, the strands', the water's, the front layer's and the samples' inputs; red
// where the view passes' lists kept the lights of a frame that drew more than the next; and red
// where the projection's image kept its context, masks, source, grid, the strands', the self
// shadow's and the rays' inputs, or its denoise the image's depth, normals and camera.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from '../../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { families } from '../../../../session/host/families.ts'
import { commitSubmitted, dropSubmitted } from '../../../../gpu/core/frameRetire.ts'
import { abandonFrameEncoder, openFrameEncoder } from '../../../../frame/render/encoder.ts'
import { makerDevice, submitting } from '../../../../frame/render/encoder.fixture.ts'
import { VsmCacheManager } from '../cacheManager.ts'
import { createVsmViewSettles } from '../../../../frame/backend/state/vsmSettle.ts'
import { createVsmProjectionHold } from './vsmProjectionHold.ts'
import { createVsmEngineStats } from '../../../../lighting/shadows/vsm/frame/vsmStats.ts'
import type { EngineVsm } from './engineVsm.ts'
import { finishVsmFrame, vsmImageDropped } from './vsmFrameEnd.ts'
import { vsmViewPasses } from '../../../../lighting/shadows/vsm/render/renderViewPasses.ts'
import { projectionDenoise, projectionImage } from './projectionImage.ts'
import type { VsmViewLight } from '../../../../lighting/shadows/vsm/mapViews.ts'

// The shadows' code held, as a session that planned a frame holds it: an image dropped reaches its
// frame end's drop through the family (`shadowsCode`, `abandonFrameEncoder`).
const shadowsFamily = families.shadows
const table = families as Record<'shadows', unknown>
before(() => void (table.shadows = { ...shadowsFamily, held: () => ({ vsmImageDropped }) }))
after(() => void (table.shadows = shadowsFamily))

/** The views the feedback copies of the frame ends were tagged with, in turn. */
const tagged: string[] = []

/** What the projection's source and target and the marking's view of an image that drew name
 *  (`fillOpaqueSource`, `fillTarget`, `fillMarkingView`): an object a field. */
const imageInputs = () => {
  const named = (fields: readonly string[]) =>
    Object.fromEntries(fields.map((field) => [field, {} as object | undefined]))
  const view = named(OF_MARKING_VIEW)
  return {
    opaque: named(OF_OPAQUE),
    target: named(OF_TARGET),
    markingView: view,
    marking: { view: view as object | undefined },
  }
}
const OF_OPAQUE = [
  ...['depth', 'normalRough', 'flags', 'subsurface', 'lobes'],
  ...['deferredView', 'directLights', 'tileLights'],
]
const OF_TARGET = ['suns', 'locals', 'lightGrid', 'capsule', 'hairShadow']
const OF_MARKING_VIEW = [
  ...['depth', 'normalRough', 'flags', 'view', 'directLights', 'tileLights', 'lightGrid'],
  ...['lightVsmIds', 'sunMapIds', 'front', 'water', 'hair', 'samples', 'frontSamples'],
]

/** A set's frame scratch as an image that drew into `encoder` leaves it (`vsmFrameOf`,
 *  `encodeVsmFrame`, `projectionContext`): its frame naming the encoder, a camera and the plan, its
 *  projection held, its context the device, the depth pyramid and the camera's view, its raster's
 *  list the lights drawn, its projection's source and target and its marking's view the image's
 *  inputs. */
function drawnScratch(encoder: GPUCommandEncoder) {
  const frame = { encoder, cam: {}, plan: {} }
  const holding = { frame, views: [{}] }
  const context = { device: {}, hizDepth: {}, camera: { view: [1] as number[] | undefined } }
  const raster: ({ id: string } | undefined)[] = [{ id: 'sun' }, { id: 'lamp' }]
  return {
    ...{ projecting: true, frame, holding, held: holding as typeof holding | undefined },
    ...{ context, raster },
    ...imageInputs(),
  }
}

/** The raster's frame of the image that drew `scratch`'s lights (`encodeVsmRaster`). */
const drawnRaster = (scratch: ReturnType<typeof drawnScratch>) => ({
  frame: {
    ...{ device: {} as object | undefined, lights: scratch.raster as unknown },
    ...{ throttle: {} as object | undefined, atlas: {} as object | undefined },
  },
})

/** What `scratch` and the raster's frame `raster` still name of the frame that drew, whether it is
 *  still projecting, and the length of the raster's list. */
const namedBy = (
  scratch: ReturnType<typeof drawnScratch>,
  raster: ReturnType<typeof drawnRaster>,
) => [
  ...[scratch.frame.encoder, scratch.frame.cam, scratch.frame.plan],
  ...[scratch.held, scratch.holding.frame, scratch.holding.views, scratch.projecting],
  ...[scratch.context.device, scratch.context.hizDepth, scratch.context.camera.view],
  ...[...scratch.raster, scratch.raster.length],
  ...[raster.frame.device, raster.frame.lights, raster.frame.throttle, raster.frame.atlas],
  ...OF_OPAQUE.map((field) => scratch.opaque[field]),
  ...OF_TARGET.map((field) => scratch.target[field]),
  ...OF_MARKING_VIEW.map((field) => scratch.markingView[field]),
  scratch.marking.view,
]

/** What `namedBy` reads once the frame let go: nothing, the raster's list two entries long still. */
const LET_GO = [
  ...[undefined, undefined, undefined],
  ...[undefined, undefined, undefined, false],
  ...[undefined, undefined, undefined],
  ...[undefined, undefined, 2],
  ...[undefined, undefined, undefined, undefined],
  ...[...OF_OPAQUE, ...OF_TARGET, ...OF_MARKING_VIEW].map(() => undefined),
  undefined,
]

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
  const cache = new VsmCacheManager()
  const sun = cache.lightEntryFor('sun', 1)
  sun.markRendered(1)
  cache.keepFrameForNext({ mapCount: 4, sunBase: 0 })
  const hold = createVsmProjectionHold()
  const mask = {}
  hold.held(mask)
  hold.keep()
  let swaps = 0
  const settles = createVsmViewSettles(() => '')
  const plan = {
    ...{ frameStamp: 2, projectionCount: 4, sunBase: 0, overflow: false },
    ...{ lights: [{ entry: sun }], uncachedDrawn: false },
  }
  const shadows = { shadowAccumulateStats: 0, shadowPrefilteredDistantHistoryBlendFactor: 0 }
  const vsm = {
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
    stats: createVsmEngineStats(),
    overflow: { drain() {} },
    projectionHold: hold,
    frameScratch: scratch,
    rasterScene: raster,
  } as unknown as EngineVsm
  const views = { main: { id: '' }, active: { id: active }, persistent: [] }
  const rt = { lights: { vsm }, run: { frame: 2 }, views, diag: { engineDiagnostic() {} } }
  const end = () => finishVsmFrame(rt as never, encoder)
  if (throws) assert.throws(end, /ACCUMULATE_ENCODE/)
  else end()
  return () => ({
    previous: cache.prevFrame,
    uncached: sun.isInvalidated(),
    kept: vsm.res.prevFrameKept,
    held: hold.held(mask),
    swaps,
  })
}

test('a frame end the queue takes is kept: its frame is the previous one, its pages and mask held', () => {
  const encoder = {} as GPUCommandEncoder
  const found = endedFrame(encoder)
  commitSubmitted(encoder)
  assert.deepEqual(found(), {
    previous: { mapCount: 4, sunBase: 0 },
    uncached: false,
    kept: true,
    held: true,
    swaps: 1,
  })
})

test("a frame end reads the plan drawn by its stamp: a stamp a frame before left, its end never run, is not its own, though every frame's plan is the same record — its raster skipped, its lights start uncached", () => {
  const encoder = {} as GPUCommandEncoder
  const found = endedFrame(encoder, false, '', 1)
  commitSubmitted(encoder)
  assert.deepEqual(found(), {
    previous: { mapCount: 4, sunBase: 0 },
    uncached: true,
    kept: true,
    held: true,
    swaps: 1,
  })
})

test("a frame end lets go of what its frame named, written again by the next that draws: the encoder, the camera and the plan of the scratch's frame, a projection it held, never encoded, the device, the depth pyramid and the camera's view its projection context read, and the lights its raster drew", () => {
  const encoder = {} as GPUCommandEncoder
  const scratch = drawnScratch(encoder),
    raster = drawnRaster(scratch)
  endedFrame(encoder, false, '', 2, scratch, raster)
  commitSubmitted(encoder)
  assert.deepEqual(namedBy(scratch, raster), LET_GO)
})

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

test("a frame end tags its pool feedback with the view whose plan it measures: a page view's frame, its own name", () => {
  tagged.length = 0
  const encoder = {} as GPUCommandEncoder
  endedFrame(encoder, false, 'view3')
  commitSubmitted(encoder)
  assert.deepEqual(tagged, ['view3'])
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

test('a frame end whose image is dropped unsubmitted leaves no frame the GPU never ran: its pages are forgotten', () => {
  const encoder = {} as GPUCommandEncoder
  const found = endedFrame(encoder)
  dropSubmitted(encoder)
  assert.deepEqual(
    found(),
    { previous: null, uncached: true, kept: false, held: false, swaps: 1 },
    'no previous frame, every light uncached, no buffer read as the previous frame, the mask projected again',
  )
})

test('a frame end whose own encode throws, its image then dropped, is forgotten: it stands on the queue from its first step', () => {
  const encoder = {} as GPUCommandEncoder
  const found = endedFrame(encoder, true)
  dropSubmitted(encoder)
  assert.deepEqual(
    found(),
    { previous: null, uncached: true, kept: false, held: false, swaps: 0 },
    'its hooks were set before the encode that threw: the pages are forgotten, nothing swapped',
  )
})

/** A frame whose view passes took twenty lights, past the run the sort merges through its scratch
 *  (`sortStable`), out of the order of their ids, then a frame of another light alone: the twenty,
 *  removed, held weakly. */
function drawnThenRemoved() {
  const lights = Array.from({ length: 20 }, (_, k): VsmViewLight => ({
    kind: 'point',
    count: 1,
    firstId: 20 - k,
  }))
  vsmViewPasses(lights, Infinity)
  vsmViewPasses([{ kind: 'point', count: 1, firstId: 0 }], Infinity)
  return lights.map((light) => new WeakRef(light))
}

test('the lights a frame’s view passes were taken in, removed since, are let go at the frame end: neither the list of the lights in the order of their ids nor the sort’s scratch keeps them', async () => {
  const removed = drawnThenRemoved()
  finishVsmFrame({ lights: {} } as never, {} as GPUCommandEncoder)
  assert.ok(
    await collectUntil(() => removed.every((light) => !light.deref())),
    'every light the frame of twenty took collected',
  )
})

/** An image that projected and denoised (`encodeVsmProjection`): the projection's image naming its
 *  context and camera, its masks, its source with the image's depth and normals, the shadowed lights'
 *  grid, the strands' shadow, the self shadow's views and the rays' plan, and the denoise over them;
 *  every one held weakly. */
function projectedImage() {
  const image = projectionImage
  const view = [1],
    projection = [1],
    depth = {},
    normals = {}
  image.context = { camera: { view, projection }, width: 8, height: 8 } as never
  image.source = { depth, normalRough: normals } as never
  image.mask = {} as never
  image.grid = {} as never
  image.hairShadow = {} as never
  image.selfLocals = [{}] as never
  image.traced = {} as never
  image.iterations.locals = 2
  image.denoise = projectionDenoise(image)
  const { context, source, mask, grid, hairShadow, selfLocals, traced } = image
  const named: object[] = [context, source, mask, grid!, hairShadow!, selfLocals!, traced!]
  return [...named, view, projection, depth, normals].map((held) => new WeakRef(held))
}

test('a frame end lets go of what the projection’s image named, written again by the next image that projects: its context, masks, source, grid, the strands’ shadow, the self shadow’s views, the rays’ plan, and the depth, normals and camera its denoise read', async () => {
  const named = projectedImage()
  assert.ok(projectionImage.denoise, 'the image denoised')
  finishVsmFrame({ lights: {} } as never, {} as GPUCommandEncoder)
  assert.deepEqual(
    [projectionImage.denoise, projectionImage.iterations.locals],
    [undefined, 2],
    'no denoise named, its passes kept',
  )
  assert.ok(await collectUntil(() => named.every((held) => !held.deref())), 'every one collected')
})
