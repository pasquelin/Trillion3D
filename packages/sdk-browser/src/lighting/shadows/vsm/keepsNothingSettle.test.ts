// A map that keeps no page from one frame to the next — a sun's first-person clipmap, every map with
// the cache off, a sun's clipmap under `shadowPrefilteredDistant` or
// `shadowForceInvalidateDirectional`, a lamp's under `shadowForceInvalidateLocal` — is drawn uncached
// on every frame, whole, for the image that shows it: it is no cause of the maps' settle, its pages
// counted apart (`VSM_COUNT_CLEARED_UNCACHED`), and a still view is held once the maps that keep
// theirs are drawn. Red at the base: with the cache on, such a map's draw of every frame was a cause
// (`plan.uncachedDrawn`), so a still view under a sun with a first-person stand-in, or under any of
// those settings, was drawn again on every frame for ever. So was one with a distant lamp: its turn
// in the schedule drew it again on every frame, a cause, where a still world's turn now draws nothing
// (`distantWorld.ts`) — red at the parent of that cure. A distant lamp left stale by a change waits
// for its turn as a cause (`plan.distantOwed`), in every plan that holds it: red without it, where a
// view was held with the stale lamp's old shadow. Turns go to the lamps each view's plan draws
// (`giveDistantTurns`): red where one schedule turned at each image over every lamp, and two views
// drawn in turn, each with its own lamp, never rested.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import type { ShadowValues } from '../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { perspectiveProjection } from '../../../../../math/src/projection/camera.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  createVsmSettle,
  landVsmStats,
  noteVsmFrame,
  stampVsmStats,
  vsmUnsettled,
} from '../../../frame/backend/state/vsmSettle.ts'
import { createVsmResources } from './resources.ts'
import { createVsmFrameState } from './frameState.ts'
import { VSM_DEFAULT_MAPS } from './mapSettings.ts'
import { vsmCacheKey } from './lightCache.ts'
import {
  commitVirtualShadowFrame,
  finishVirtualShadowFrame,
  markVirtualShadowRendered,
  planVirtualShadowFrame,
  type VsmFramePlan,
} from './frameSetup.ts'

const SUN: SceneLight = {
  ...{ id: 'sun', kind: 'directional', direction: [0, -1, 0.2], color: [1, 1, 1] },
  ...{ intensity: 1, castsShadow: true },
}
const SPOT: SceneLight = {
  ...{ id: 'spot', kind: 'spot', position: [0, 3, -4], direction: [0, -1, 0], range: 10 },
  ...{ outerConeAngle: 0.6, innerConeAngle: 0.2, color: [1, 1, 1] },
  ...{ intensity: 1, castsShadow: true },
}
const IMAGES = 8

/** The pages the raster draws for the plan's lights as the clears count them (`listClears`), a page
 *  a map: a map drawn uncached (`VSM_MAP_UNCACHED`) apart, a map that keeps its pages where it
 *  starts invalidated, none where it keeps them. Read before the lights are marked rendered. */
function countedPages(plan: VsmFramePlan) {
  let kept = 0,
    uncached = 0
  for (const { entry } of plan.lights)
    if (entry.isUncached) uncached += entry.mapCaches.length
    else if (entry.isInvalidated()) kept += entry.mapCaches.length
  return { kept, uncached }
}

/** What a still view needs to be planned: a sun's set on the kit's fake device, the shadow cache on
 *  unless `cacheEnabled` is false, and the camera. */
function viewSet(cacheEnabled: boolean) {
  const { device } = fakeDevice({
    limits: { maxStorageBufferBindingSize: 1 << 27, maxBufferSize: 1 << 27 },
  })
  const res = createVsmResources(device, {
    coverMode: 'suns',
    fullMapCapacity: 127,
    sunMapCapacity: 35,
    poolPages: 256,
    cacheEnabled,
  })
  const camera = {
    ...{ view: new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -2, 0, 1]) },
    ...{ projection: perspectiveProjection(new Float64Array(16), 60, 4 / 3, 0.1, 1) },
    ...{ eye: [0, 2, 0], perspective: true },
  }
  return { state: createVsmFrameState(device, res), camera }
}

/** The lights of a view's images: the same for each, or those a function names for each. */
type Lights = readonly SceneLight[] | ((image: number) => readonly SceneLight[])
type ViewOptions = {
  shadows?: Partial<ShadowValues>
  firstPerson?: boolean
  cacheEnabled?: boolean
  worldChanged?: (image: number) => boolean
  images?: number
  /** The view each image is of (`''` unsaid), its scene frame (its own image unsaid) and the
   *  lights it does not see (`VsmFrameLight.visible`). */
  viewAt?: (image: number) => string
  sceneAt?: (image: number) => number
  unseen?: (image: number) => readonly string[]
}

/** The plan of image `image` of the view `set`, as `stillView` reads `lights` and `options`. */
function planImage(
  set: ReturnType<typeof viewSet>,
  lights: Lights,
  options: ViewOptions,
  image: number,
) {
  const { state, camera } = set
  const shadows = { ...VSM_DEFAULT_MAPS.shadows, shadowDistantLightMode: 0, ...options.shadows }
  const firstPerson = { active: options.firstPerson === true }
  const sceneFrame = options.sceneAt?.(image) ?? image
  state.maps = { ...VSM_DEFAULT_MAPS, shadows, frame: image, sceneFrame, firstPerson }
  const changed = options.worldChanged?.(image) ?? false
  state.cache.world.note(state.frameStamp + 1, [0], '', camera.view, changed)
  const unseen = options.unseen?.(image) ?? []
  const asked = (typeof lights === 'function' ? lights(image) : lights).map((light) => ({
    light,
    visible: !unseen.includes(light.id),
  }))
  const seen = { ...camera, viewId: options.viewAt?.(image) ?? '' }
  return planVirtualShadowFrame(state, asked, seen, { width: 800, height: 600 })
}

/** `images` images (`IMAGES` unsaid) of a view of `lights` under the defaults changed by `shadows`
 *  (no light distant unless they say so), the suns given a first-person clipmap where `firstPerson`,
 *  its world read as changed on the images `worldChanged` names (`followDistantWorld`; none: a still
 *  world), each of the view and scene frame `viewAt` and `sceneAt` name: each planned, committed, its
 *  lights not fully cached marked drawn (`rasterLights`) and ended as the engine does
 *  (`planVsmFrame`, `encodeRasterWork`, `finishVsmFrame`), noted in a settle whose counts land two
 *  images late and in one without counters. What each plan made a cause (`uncachedDrawn`) and owed
 *  (`distantOwed`), the pages of maps drawn uncached, and whether each settle ends settled. */
function stillView(lights: Lights, options: ViewOptions) {
  const set = viewSet(options.cacheEnabled ?? true),
    { state } = set
  const [counted, blind] = [createVsmSettle(), createVsmSettle()]
  const inFlight: { copy: GPUBuffer; kept: number; uncached: number }[] = []
  const causes: boolean[] = [],
    owed: boolean[] = [],
    uncached: number[] = []
  for (let image = 1; image <= (options.images ?? IMAGES); image++) {
    const plan = planImage(set, lights, options, image)
    assert.equal(plan.overflow, false, 'the tables hold the plan')
    commitVirtualShadowFrame(state, plan)
    const pages = countedPages(plan)
    markVirtualShadowRendered(
      plan,
      plan.lights.filter((light) => !light.entry.isFullyCached()),
    )
    const copy = {} as GPUBuffer
    stampVsmStats(counted, copy, image)
    inFlight.push({ copy, ...pages })
    for (const settle of [counted, blind]) noteVsmFrame(settle, image, plan, 0, 0, true)
    finishVirtualShadowFrame(state, plan)
    if (inFlight.length > 2) {
      const landed = inFlight.shift()!
      landVsmStats(counted, landed.copy, landed.kept, landed.uncached)
    }
    causes.push(plan.uncachedDrawn)
    owed.push(plan.distantOwed)
    uncached.push(pages.uncached)
  }
  return {
    causes,
    owed,
    uncached,
    settled: [!vsmUnsettled(counted, true), !vsmUnsettled(blind, false)],
    /** Whether the light `id` was drawn since the world last changed. */
    drawnSince: (id: string) =>
      state.cache.entries.get(vsmCacheKey(id))!.drawnSince(state.cache.world.changedAt),
  }
}

/** The causes of a view whose regular sun keeps its pages: drawn uncached at its first image, then
 *  invalidated as it turns cached, then kept. */
const SUN_KEPT = [true, true, ...new Array<boolean>(IMAGES - 2).fill(false)]

test("a sun's first-person clipmap, drawn uncached on every image beside the sun's kept maps, is no cause: a still view is held", () => {
  const view = stillView([SUN], { firstPerson: true })
  assert.ok(
    view.uncached.every((pages) => pages > 0),
    'the first-person clipmap drawn uncached on every image',
  )
  assert.deepEqual(view.causes, SUN_KEPT, 'the regular maps alone are causes, as they turn cached')
  assert.deepEqual(view.settled, [true, true], 'held: with the counters and without')
})

test('every other map that keeps no page is no cause either: the cache off, the prefiltered distant shadow, the forced invalidations', () => {
  const views = {
    cacheOff: stillView([SUN, SPOT], { cacheEnabled: false, firstPerson: true }),
    prefiltered: stillView([SUN], { shadows: { shadowPrefilteredDistant: true } }),
    sunForced: stillView([SUN], { shadows: { shadowForceInvalidateDirectional: true } }),
    lampForced: stillView([SUN, SPOT], { shadows: { shadowForceInvalidateLocal: 2 } }),
    // A distant lamp drawn whole on every image is never kept: owed no turn.
    distantForced: stillView([SUN, SPOT], {
      shadows: { shadowForceInvalidateLocal: 2, shadowDistantLightMode: 2 },
    }),
  }
  const none = new Array<boolean>(IMAGES).fill(false)
  const expected = {
    ...{ cacheOff: none, prefiltered: none, sunForced: none },
    ...{ lampForced: SUN_KEPT, distantForced: SUN_KEPT },
  }
  for (const [name, view] of Object.entries(views)) {
    assert.ok(
      view.uncached.every((pages) => pages > 0),
      `${name}: drawn uncached on every image`,
    )
    assert.deepEqual(view.causes, expected[name as keyof typeof views], name)
    assert.deepEqual(view.settled, [true, true], `${name}: held`)
  }
})

test("a distant lamp's turns in a still world draw nothing, count no page and are no cause: a still view is held; a world that changes keeps them", () => {
  const distant = { shadowDistantLightMode: 2 }
  const still = stillView([SPOT], { shadows: distant })
  assert.deepEqual(
    still.causes,
    SUN_KEPT,
    'drawn uncached, turned cached, then its turns draw nothing',
  )
  assert.deepEqual(still.settled, [true, true], 'held')
  // A world that changes on every image: its turn draws it on every image, as it always did.
  const moving = stillView([SPOT], { shadows: distant, worldChanged: () => true })
  assert.deepEqual(moving.causes, new Array<boolean>(IMAGES).fill(true))
  assert.deepEqual(moving.settled, [false, false])
})

/** Distant lamps of the spot's shape, by name. */
const lamp = (id: string): SceneLight => ({ ...SPOT, id })
/** Two images a scene frame: the main view and one drawn beside it, or one view drawn twice. */
const sceneOfTwo = (image: number) => Math.ceil(image / 2)

test('a lamp a change left stale is a cause in every plan that holds it until its turn draws it, a plan that gives no turn too', () => {
  const lamps = [lamp('l1'), lamp('l2'), lamp('l3')]
  // One view drawn twice a scene frame, one turn a scene frame: after the change at image 5 its
  // first plans draw `l1`, `l2`, `l3` (images 5, 7, 9), its second plans draw none.
  const view = (turns: number) =>
    stillView(lamps, {
      shadows: { shadowDistantLightMode: 2, shadowMaxDistantUpdatePerFrame: turns },
      ...{ worldChanged: (image: number) => image === 5, sceneAt: sceneOfTwo, images: 14 },
    })
  const one = view(1)
  assert.deepEqual(one.owed.slice(4, 10), [true, true, true, true, false, false])
  assert.deepEqual(one.settled, [true, true], 'held once the last turn drew its lamp')
  assert.ok(['l1', 'l2', 'l3'].every(one.drawnSince), 'each lamp drawn since the change')
  // No turn is ever given (0): a lamp is drawn again only where its key changes, stale by the
  // settings' choice, and none is waited for.
  const none = view(0)
  assert.ok(
    none.owed.every((owed) => !owed),
    'none owed',
  )
  assert.deepEqual(none.settled, [true, true], 'held with no turn to wait for')
})

test('two views drawn in turn, each with a distant lamp of its own, both rest after a change: each view turns the lamps its own plans draw', () => {
  // The main view (odd images) sees `a` from image 3, the view beside it (even images) `b`; the
  // world changes at image 9, a plan of the main view. One schedule over both lamps, turned at each
  // image, gave `a`'s turns to the side view's plans and `b`'s to the main one's: neither was drawn
  // again, each owed for ever, and neither view rested.
  const main = (image: number) => image % 2 === 1
  const two = stillView([lamp('a'), lamp('b')], {
    shadows: { shadowDistantLightMode: 2 },
    ...{ worldChanged: (image: number) => image === 9, images: 14, sceneAt: sceneOfTwo },
    viewAt: (image) => (main(image) ? '' : 'pane'),
    unseen: (image) => (main(image) ? (image >= 3 ? ['b'] : ['a', 'b']) : ['a']),
  })
  assert.deepEqual(two.settled, [true, true], 'both rest')
  assert.ok(two.drawnSince('a') && two.drawnSince('b'), 'each lamp drawn again, once')
})

test('three views, the main one drawing nothing and two page views drawn after it each with a distant lamp of its own: both rest after each change, the scene frame moving with every main image, held or drawn', () => {
  // The main view is held: it plans nothing, its own lamp is planned by no view. Its image still
  // counts a scene frame at each world frame (`countMainImage`, at the image's entry, before its
  // hold); the page views (odd and even images) see `b` and `c` alone; the world changes twice.
  const left = (image: number) => image % 2 === 1
  const changes = (image: number) => image === 9 || image === 15
  const three = stillView([lamp('b'), lamp('c')], {
    shadows: { shadowDistantLightMode: 2 },
    ...{ worldChanged: changes, images: 22, sceneAt: sceneOfTwo },
    viewAt: (image) => (left(image) ? 'left' : 'right'),
    unseen: (image) => (left(image) ? ['c'] : ['b']),
  })
  assert.deepEqual(three.settled, [true, true], 'both rest')
  assert.ok(three.drawnSince('b') && three.drawnSince('c'), 'each lamp drawn since the last change')
})
