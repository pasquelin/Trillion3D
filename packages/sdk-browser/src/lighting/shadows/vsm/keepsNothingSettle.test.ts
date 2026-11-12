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
// for its turn as a cause (`plan.distantOwed`): red without it, where turns given to lamps drawn
// since the change made no cause and a view was held with the stale lamp's old shadow.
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

/** `images` images (`IMAGES` unsaid) of a view of `lights` — those of each image where a function
 *  names them — under the defaults changed by `shadows` (no light distant unless they say so), the
 *  suns given a first-person clipmap where `firstPerson`, its world read as changed on the images
 *  `worldChanged` names (`followDistantWorld`; none: a still world): each
 *  planned, committed, its lights not fully cached marked drawn (`rasterLights`) and ended as the
 *  engine does (`planVsmFrame`, `encodeRasterWork`, `finishVsmFrame`), noted in a settle whose counts
 *  land two images late and in one without counters. What each plan made a cause (`uncachedDrawn`),
 *  the pages of maps drawn uncached, and whether each settle ends settled. */
function stillView(
  lights: readonly SceneLight[] | ((image: number) => readonly SceneLight[]),
  options: {
    shadows?: Partial<ShadowValues>
    firstPerson?: boolean
    cacheEnabled?: boolean
    worldChanged?: (image: number) => boolean
    images?: number
  },
) {
  const { state, camera } = viewSet(options.cacheEnabled ?? true)
  const shadows = { ...VSM_DEFAULT_MAPS.shadows, shadowDistantLightMode: 0, ...options.shadows }
  const firstPerson = { active: options.firstPerson === true }
  const [counted, blind] = [createVsmSettle(), createVsmSettle()]
  const inFlight: { copy: GPUBuffer; kept: number; uncached: number }[] = []
  const causes: boolean[] = [],
    uncached: number[] = []
  for (let image = 1; image <= (options.images ?? IMAGES); image++) {
    state.maps = { ...VSM_DEFAULT_MAPS, shadows, frame: image, firstPerson }
    const changed = options.worldChanged?.(image) ?? false
    state.cache.world.note(state.frameStamp + 1, [0], '', camera.view, changed)
    const asked = (typeof lights === 'function' ? lights(image) : lights).map((light) => ({
      light,
    }))
    const plan = planVirtualShadowFrame(state, asked, camera, { width: 800, height: 600 })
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
    uncached.push(pages.uncached)
  }
  return {
    causes,
    uncached,
    settled: [!vsmUnsettled(counted, true), !vsmUnsettled(blind, false)],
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

test("a still view waits for a stale distant lamp's turn, whatever turns go first to lamps drawn since the change: a lamp owed its turn is a cause", () => {
  const lamp = (id: string): SceneLight => ({ ...SPOT, id })
  const old = [lamp('old'), lamp('other')]
  const made = [1, 2, 3, 4].map((k) => lamp(`made${k}`))
  // The two old lamps take turns from image 3, `old` the even ones. At image 5 the world changes:
  // `other` takes that turn and is drawn, and four lamps are made, drawn uncached then turned cached
  // at image 6 — the last draw. Never scheduled, they take the turns of images 6 to 9, drawing
  // nothing, and `old`, stale since image 5, takes that of image 10.
  const view = (images: number, turns = 1) =>
    stillView((image) => (image < 5 ? old : [...old, ...made]), {
      shadows: { shadowDistantLightMode: 2, shadowMaxDistantUpdatePerFrame: turns },
      worldChanged: (image) => image === 5,
      images,
    })
  assert.deepEqual(view(9).settled, [false, false], 'not held while `old` waits for its turn')
  assert.deepEqual(view(14).settled, [true, true], 'held once its turn drew it')
  // No turn is ever given (0): a lamp is drawn again only where its key changes, stale by the
  // settings' choice, and none is waited for.
  assert.deepEqual(view(14, 0).settled, [true, true], 'held with no turn to wait for')
})
