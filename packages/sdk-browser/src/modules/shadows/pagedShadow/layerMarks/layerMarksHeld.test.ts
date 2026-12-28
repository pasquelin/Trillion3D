// The pages the blended layers and the water asked, held between the images that draw their marks (`holdsLayerPages`, `heldPagesWgsl.ts`):
// which images draw them, and the kernels that hold a page, run over a made-up pool.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEG2RAD } from '../../../../../../math/src/constants.ts'
import type { SceneLight } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import { PAGED_SHADOW_DEFAULT_MAPS } from '../../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { PAGED_SHADOW_PAGE_LAYER } from '../../../../lighting/shadows/pagedShadow/layerPageWgsl.ts'
import { SUNS_LAYOUT } from '../../../../lighting/shadows/pagedShadow/layout.fixture.ts'
import {
  commitPagedShadowMaps,
  finishPagedShadowMaps,
  markPagedShadowMapsRendered,
  planPagedShadowMaps,
} from '../frameSetup.ts'
import { SPOT, SUN, sunSet } from '../sunSet.fixture.ts'
import { pagedShadowPoolPageKernels } from '../poolPagesWgsl.ts'
import { HELD_PAGES_ENTRY, pagedShadowHeldPagesWgsl } from './heldPagesWgsl.ts'
import { holdsLayerPages } from './layerMarksPass.ts'
import { ready } from './layerMarksSession.fixture.ts'

/** The world matrix of a camera turned by `degrees` about the vertical, `metres` along its first axis from the origin. */
const place = (degrees: number, metres: number) => {
  const [c, s] = [Math.cos(degrees * DEG2RAD), Math.sin(degrees * DEG2RAD)]
  return Float64Array.of(c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, metres, 0, 0, 1)
}

/** A session whose images are drawn one after the other: each says whether it drew the marks. */
async function images() {
  const made = await ready()
  const { rt, res, marking, image, draw } = made
  const cache = { mapsDropped: false, pressureBias: 0 }
  const gate = { temporalRevision: 0 }
  const cam = { world: place(0, 0), perspective: 1 }
  const run = Object.assign(rt.run, { viewFrames: 0, gate: Object.assign(rt.run.gate ?? {}, gate) })
  Object.assign(res, { prevFrameKept: true })
  assert.equal(marking.holdsPages(), false, 'its program is asked')
  await new Promise((done) => setTimeout(done))
  const next = (more: object = {}) => {
    run.viewFrames++
    Object.assign(image, { throttled: false }, more)
    image.holdsLayers = holdsLayerPages(rt, { marking, res, state: { cache } } as never, image, cam)
    return draw() > 0
  }
  // The first image has nothing to hold.
  assert.equal(next(), true)
  return { ...made, cache, run, cam, next }
}

test('the marks are drawn one image in eight once two are drawn, and at once after an image that asked none', async () => {
  const { next, run } = await images()
  // `images` drew the first, which leaves nothing to compare with: the next draws too.
  const drawn = Array.from({ length: 16 }, () => next())
  assert.deepEqual(
    drawn.flatMap((marks, k) => (marks ? [k + 1] : [])),
    [1, 9],
  )
  run.viewFrames++
  assert.equal(next(), true)
})

test('the marks are drawn as soon as the camera has gone from where they were, at each image of a fast turn and no sooner in a slow one', async () => {
  const drawn = async (degrees: number, metres: number) => {
    const { next, cam } = await images()
    next()
    return Array.from({ length: 8 }, (_, k) => {
      cam.world = place(degrees * (k + 1), metres * (k + 1))
      return next() ? 1 : 0
    }).join('')
  }
  assert.equal(await drawn(7, 0), '11111111', 'a fast turn')
  assert.equal(await drawn(0, 0.3), '11111111', 'a fast move')
  assert.equal(await drawn(0.75, 0), '00100100', 'two degrees gone')
  assert.equal(await drawn(0.1, 0.0125), '00000001', 'a slow pan')
})

test('an image that draws the marks and one that holds their pages are one work to the frame’s signature', async () => {
  const { next, run } = await images()
  const signed = () => {
    Object.assign(run, { gpuDrawCalls: 0, postDrawCalls: 0 })
    const marks = next()
    return { marks, draws: run.gpuDrawCalls - run.postDrawCalls }
  }
  assert.deepEqual(
    [signed(), signed()],
    [
      { marks: true, draws: 0 },
      { marks: false, draws: 0 },
    ],
  )
})

test('the marks are drawn at once where the pages held would not be those the layers ask', async () => {
  const causes: Record<string, (s: Awaited<ReturnType<typeof images>>) => object | void> = {
    'a light new or moved': ({ cache }) => void (cache.mapsDropped = true),
    'another resolution bias': ({ cache }) => void (cache.pressureBias = 0.5),
    'a layer less': ({ rt }) => void rt.blendState.runCount--,
    'another view': ({ rt }) => void Object.assign(rt.gpu, { viewKey: rt.gpu.viewKey && {} }),
    'a cut of the view': ({ rt }) => void Object.assign(rt.run.gate, { temporalRevision: 1 }),
    'no table kept of the last image': ({ res }) =>
      void Object.assign(res, { prevFrameKept: false }),
    'throttled maps': () => ({ throttled: true }),
  }
  for (const [name, move] of Object.entries(causes)) {
    const made = await images()
    assert.deepEqual([made.next(), made.next()], [true, false])
    const image = move(made) ?? {}
    const { rt } = made
    if (name === 'another view') {
      const views = rt.blendState.viewGroups as WeakMap<object, unknown>
      views.set(rt.gpu.viewKey!, { identity: { slot: 0 }, sharedGroups: [], filteredGroups: [] })
    }
    // Throttled maps have a stage of their own, which this session did not make: what is held is asked alone.
    if (name === 'throttled maps') {
      made.next(image)
      assert.equal(made.image.holdsLayers, false, name)
    } else assert.equal(made.next(image), true, name)
  }
})

test('a map of a light new or moved is told as dropped, a still one’s is not', () => {
  const { state, camera } = sunSet()
  const maps = { ...PAGED_SHADOW_DEFAULT_MAPS, frame: 0, sceneFrame: 0 }
  state.maps = maps
  const image = (...lights: SceneLight[]) => {
    maps.frame++
    maps.sceneFrame++
    const records = lights.map((light) => ({ light }))
    const plan = planPagedShadowMaps(state, records, camera, { width: 800, height: 600 })
    commitPagedShadowMaps(state, plan)
    markPagedShadowMapsRendered(plan, plan.lights)
    finishPagedShadowMaps(state, plan)
    return state.cache.mapsDropped
  }
  // New maps take a few images to settle: drawn uncached, then cached.
  const still = (...lights: SceneLight[]) => {
    for (let k = 0; k < 4; k++) image(...lights)
    return !image(...lights)
  }
  assert.equal(image(SUN), true, 'the first image')
  assert.ok(still(SUN))
  assert.equal(image(SUN, SPOT), true, 'a spot comes')
  assert.ok(still(SUN, SPOT))
  assert.equal(image(SUN, { ...SPOT, position: [0.5, 3, -4] }), true, 'it moves')
  assert.ok(still(SUN))
})

const LAYER = PAGED_SHADOW_PAGE_LAYER

test('a held page is asked again where the carry put it, as the layers asked it, over its whole cover; a page the layers did not ask, or of an unseen light, is not', () => {
  const code = pagedShadowHeldPagesWgsl(SUNS_LAYOUT)
  const { PAGED_SHADOW_PAGE_WANTED: WANTED, PAGED_SHADOW_PAGE_FINE: FINE } = wgslConstants(code)
  const page = (flags: number, mapId: number) => ({
    ...{ flags, mapId, mipLevel: 2, pageAddress: [mapId, 7] },
  })
  const pool = [page(LAYER | 1, 0), page(1, 1), page(LAYER | 1, 2), page(LAYER | 1, 3)]
  const asked: unknown[] = [],
    covered: unknown[] = []
  const run = shaderRun<Record<string, (index: { x: number }) => void>>(code, [HELD_PAGES_ENTRY], {
    pagedShadow: { poolPages: pool.length },
    pagedShadowPoolPageInfo: pool,
    pagedShadowHandleFromId: (id: number) => ({ id }),
    pagedShadowProjectionOf: ({ id }: { id: number }) => ({
      lightUnseen: id === 2,
      useCover: id === 3,
    }),
    pagedShadowTableEntryOf: ({ id }: { id: number }, mip: number, at: number[]) => [
      id,
      mip,
      ...at,
    ],
    pagedShadowRequestPage: (at: unknown, flags: number) => void asked.push([at, flags]),
    pagedShadowFillCover: (at: unknown) => void covered.push(at),
  })
  for (let x = 0; x < 5; x++) run[HELD_PAGES_ENTRY]!({ x })
  assert.deepEqual(asked, [
    [[0, 2, 0, 7], WANTED! | FINE! | LAYER],
    [[3, 2, 3, 7], WANTED! | FINE! | LAYER],
  ])
  assert.deepEqual(covered, [[3, 2, 3, 7]])
})

/** A pool of one page under the maps' two rules, `LAYERS_KEEP` images its age at most: an image that draws the layers' marks (`asks`, whether
 *  they ask the page; `opaque`, whether the opaque surfaces do) or that holds their pages (`null`). Tells what the page is after it. */
const LAYERS_KEEP = 3
function onePagePool() {
  const { code } = pagedShadowPoolPageKernels(SUNS_LAYOUT, { stats: false }).keepPages
  const hold = pagedShadowHeldPagesWgsl(SUNS_LAYOUT)
  const K = wgslConstants(code)
  const ASKED = K.PAGED_SHADOW_PAGE_WANTED! | K.PAGED_SHADOW_PAGE_FINE!
  const pool = [{ flags: ASKED, mapId: 1, pageAddress: [0, 0], mipLevel: 0, lastWantedStamp: 99 }]
  let frameStamp = 99
  return (asks: boolean | null, opaque = false) => {
    let request = opaque ? ASKED : 0
    const shared = {
      pagedShadow: {
        poolPages: 1,
        frameStamp: ++frameStamp,
        pageKeepFrames: LAYERS_KEEP,
        deferredBudget: 0,
      },
      pagedShadowPoolPageInfo: pool,
      pagedShadowHandleFromId: () => ({ id: 1 }),
      pagedShadowTableEntryOf: () => ({ tableXY: [0, 0] }),
      pagedShadowProjectionOf: () => ({ lightUnseen: false, useCover: false }),
    }
    if (asks) request |= ASKED | LAYER
    if (asks === null)
      shaderRun<Record<string, (index: { x: number }) => void>>(hold, [HELD_PAGES_ENTRY], {
        ...shared,
        pagedShadowRequestPage: (_at: unknown, flags: number) => void (request |= flags),
        pagedShadowFillCover: () => {},
      })[HELD_PAGES_ENTRY]!({ x: 0 })
    const previous = new Array<number>(8).fill(0)
    previous[K.PM_LIST_REQUESTED! * 2 + 1] = 1
    const lists = new Array<number>(8).fill(0)
    shaderRun<{ pagedShadowKeepPages: (index: { x: number }) => void }>(
      code,
      ['pagedShadowKeepPages'],
      {
        ...shared,
        pagedShadowPm: { hasPrevFrame: 1, lruAllocation: 1, skipDynamicInvalidation: 0 },
        pagedShadowFreePages: lists,
        pagedShadowPrevFreePages: previous,
        pagedShadowTableIndex: () => 0,
        pagedShadowPageMarkIndex: () => 0,
        pagedShadowPageRequestsLoad: () => request,
        pagedShadowPageMarksStore: () => {},
        pagedShadowPageTableStore: () => {},
        pagedShadowPackTableEntry: () => 0,
        pagedShadowPoolPageOf: () => 0,
        pagedShadowCount: () => {},
      },
    ).pagedShadowKeepPages({ x: 0 })
    return { layers: (pool[0]!.flags & LAYER) !== 0, freed: lists[K.PM_LIST_EMPTY! * 2 + 1] === 1 }
  }
}

test('a page the layers alone ask outlives the seven images that draw no marks, whatever the age the pool keeps pages', () => {
  const image = onePagePool()
  assert.deepEqual(image(true), { layers: true, freed: false })
  for (let k = 0; k < 7; k++)
    assert.deepEqual(image(null), { layers: true, freed: false }, `held ${k}`)
  assert.deepEqual(image(true), { layers: true, freed: false }, 'asked again')
})

test('a page the layers no longer ask leaves their pages at the next marks and the pool at its age: the hold asks it no more', () => {
  const image = onePagePool()
  image(true)
  image(null)
  assert.deepEqual(image(false), { layers: false, freed: false }, 'the marks ask it no more')
  const freed = Array.from({ length: LAYERS_KEEP + 1 }, () => image(null).freed)
  assert.ok(freed.includes(true), 'held images do not keep it')
})

test('a page the opaque surfaces go on asking is told as theirs alone once the layers leave it', () => {
  const image = onePagePool()
  assert.equal(image(true, true).layers, true)
  assert.equal(image(null, true).layers, true, 'both ask it')
  assert.equal(image(false, true).layers, false)
  assert.deepEqual(image(null, true), { layers: false, freed: false })
})

test('the bit of the layers’ pages is none of the page marks, the pool page info’s or the prefiltered requests’', () => {
  const constants = wgslConstants(
    pagedShadowPoolPageKernels(SUNS_LAYOUT, { stats: false }).keepPages.code,
  )
  assert.equal(LAYER, 1 << 18)
  for (const [name, value] of Object.entries(constants))
    if (/^PAGED_SHADOW_(META|PAGE_(WANTED|FINE|ANY|MARK|TEST|DYNAMIC|STATIC))/.test(name))
      assert.equal(value! & LAYER, 0, name)
})
