// A classic sun without `shadowCascadeCaching` (`stillCascades.ts`): its cascades are drawn whole on each frame anything
// they show moved — the view, its size, its target, the camera's kind, the sun, its own light, its far shadow's edge,
// its moving bias, the lights added or removed, a setting, a caster, a texture atlas's texels, the casters' cut — and
// kept as drawn on a frame nothing did, another light's change among them, so a still classic world's shadows settle:
// each frame that draws them whole is a cause of the maps' settle (`plan.uncachedDrawn`). A sun that keeps no page for
// another reason is drawn uncached every frame for its own image, no cause (`keepsNothingSettle.test.ts`). What the
// plan notes of a frame, a page's canvas copied in among it: `stillCascadesNotes.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PagedShadowCacheManager } from '../pagedShadow/cacheManager.ts'
import {
  PAGED_SHADOW_MAP_UNCACHED,
  PAGED_SHADOW_NEXT_KEEPS_PAGES,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import { createPagedShadowClipmap } from '../pagedShadow/clipmap.ts'
import { mapsOf, PROJECTION, SUN, VIEW } from '../pagedShadow/clipmap.fixture.ts'
import type { PagedShadowMapMoves } from '../../../lighting/shadows/pagedShadow/mapSettings.ts'
import {
  markPagedShadowMapsRendered,
  type PagedShadowFramePlan,
  type PagedShadowLightAllocation,
} from '../pagedShadow/frameSetup.ts'
import { followCacheContent } from '../pagedShadow/frame/cacheContent.ts'
import {
  createPagedShadowViewSettles,
  notePagedShadowFrame,
  stampPagedShadowStats,
  pagedShadowUnsettled,
} from '../../../frame/backend/state/pagedShadowSettle.ts'
import { orthographicProjection } from '../../../../../math/src/projection/camera.ts'

/** A light store of a still world, the sun in slot 0 and a lamp in slot 1. */
const storeOf = () => ({
  slotOf: (id: string) => ['sun', 'lamp'].indexOf(id),
  ...{ revision: [3, 5], membersEpoch: 2, epoch: 9 },
})
type Store = ReturnType<typeof storeOf>
/** The light of `slot` changed as the store's `setLight` changes one: its revision and the epoch. */
const changeLight = (store: Store, slot: number) => {
  store.revision[slot] = (store.revision[slot] ?? 0) + 1
  store.epoch++
}
/** A light added as the store's `addLight` adds one: the count of the lights added and removed, and the epoch. */
const addLight = (store: Store) => {
  store.membersEpoch++
  store.epoch++
}

type Shadows = Parameters<typeof mapsOf>[0]
/** One frame's inputs: the view, the sun, the settings and what the plan says moved. */
type Inputs = {
  eye: number[]
  view: number[]
  projection: number[]
  perspective: boolean
  viewTarget?: number[]
  width: number
  height: number
  minScreenWidth?: number
  direction: number[]
  edge: number
  movable: boolean
  firstPerson?: boolean
  shadows: Shadows
  moves: (Omit<PagedShadowMapMoves, 'lights'> & { lights: Store }) | undefined
}

const CLASSIC: Shadows = { shadowVirtualEnable: false }
const still = (shadows: Shadows = CLASSIC): Inputs => ({
  ...{ eye: [1, 2, 3], view: VIEW, projection: PROJECTION, perspective: true },
  ...{ width: 1024, height: 768, direction: SUN.direction, edge: 0, movable: false, shadows },
  moves: { lights: storeOf(), settings: 7, casters: false, texels: 0 },
})

/** A sun set up frame after frame in one cache, each frame's lights marked rendered as the raster does: whether the
 *  frame drew it whole for a change, a cause of the maps' settle (`plan.uncachedDrawn`), its first level's flags,
 *  next-map flags and depths, and the plan. */
function sun(cache = new PagedShadowCacheManager()) {
  let n = 0
  return (i: Inputs) => {
    cache.frameStamp = n
    const clipmap = createPagedShadowClipmap(
      cache,
      {
        ...{ ...SUN, direction: i.direction, movable: i.movable },
        ...{ cascades: { edge: i.edge }, firstPerson: i.firstPerson },
      },
      {
        ...{ view: i.view, projection: i.projection, perspective: i.perspective, eye: i.eye },
        viewTarget: i.viewTarget,
      },
      { width: i.width, height: i.height, minScreenWidth: i.minScreenWidth },
      { ...mapsOf(i.shadows, n), moves: i.moves },
    )
    const entry = clipmap.cacheEntry
    const plan = { frameStamp: n++, uncachedDrawn: false, overflow: false, projectionCount: 1 }
    markPagedShadowMapsRendered(plan as PagedShadowFramePlan, [
      { entry } as PagedShadowLightAllocation,
    ])
    const level = entry.mapCaches[0]
    const { flags, lightViewToClip } = level.projectionData
    return {
      whole: plan.uncachedDrawn,
      flags,
      keeps: level.nextMaps.flags,
      plan,
      toClip: [...lightViewToClip],
    }
  }
}
/** Whether each of `frames` frames of `inputs` drew the sun whole. */
const wholes = (frames: number, inputs: () => Inputs) => {
  const frame = sun()
  return Array.from({ length: frames }, () => frame(inputs()).whole)
}

test('a still classic sun is drawn whole, then once more as it turns cached, then kept as drawn', () => {
  const frame = sun()
  const drawn = Array.from({ length: 6 }, () => frame(still()))
  assert.deepEqual(
    drawn.map((f) => f.whole),
    [true, true, false, false, false, false],
  )
  assert.ok(drawn[0]!.flags & PAGED_SHADOW_MAP_UNCACHED, 'the first frame draws it uncached')
  for (const f of drawn.slice(2)) {
    assert.equal(f.flags & PAGED_SHADOW_MAP_UNCACHED, 0, 'no record uncached')
    assert.equal(f.keeps, PAGED_SHADOW_NEXT_KEEPS_PAGES, 'its pages carried to the next frame')
    assert.deepEqual(f.toClip, drawn[0]!.toClip, 'the depths of the frame that drew it uncached')
  }
})

const TURNED = [0.8, 0, -0.6, 0, 0, 1, 0, 0, 0.6, 0, 0.8, 0, 0, 0, 0, 1]
const WIDER = [0.8, 0, 0, 0, 0, 0.8, 0, 0, 0, 0, -1, -1, 0, 0, -0.1, 0]
/** An orthographic view 20 m wide, its clipmaps centred on its target 5 m before its eye. */
const framed = (i: Inputs): Inputs => ({
  ...i,
  ...{ projection: [...orthographicProjection(new Float64Array(16), -10, 10, -10, 10, 0.1, 100)] },
  ...{ perspective: false, viewTarget: [0, 0, -5] },
})
/** A move of one input, and the view it is made from where it is not `still`'s. */
const MOVES: [string, (inputs: Inputs) => void, ((inputs: Inputs) => Inputs)?][] = [
  ['the eye', (i) => void (i.eye = [1, 2, 3.001])],
  ['the view’s turn', (i) => void (i.view = TURNED)],
  ['the projection', (i) => void (i.projection = WIDER)],
  // Its projection kept, the view's first level and resolution bias stand: the kind's word alone moves.
  ['the camera’s kind', (i) => void (i.perspective = false)],
  ['the view’s width', (i) => void (i.width = 800)],
  ['the view’s height', (i) => void (i.height = 600)],
  ['the floor of the view’s width', (i) => void (i.minScreenWidth = 512)],
  ['an orthographic view’s target', (i) => void (i.viewTarget = [0, 0, -4]), framed],
  ['the far shadow’s edge', (i) => void (i.edge = 40)],
  ['the sun’s direction', (i) => void (i.direction = [0.31, -0.9, 0.2])],
  ['the sun’s own light', (i) => changeLight(i.moves!.lights, 0)],
  ['a light added or removed', (i) => addLight(i.moves!.lights)],
  ['a setting', (i) => void (i.moves!.settings = 8)],
  ['a caster', (i) => void (i.moves!.casters = true)],
  ['a texture atlas’s texels', (i) => void (i.moves!.texels = 1)],
]
for (const [name, move, from = (i: Inputs) => i] of MOVES)
  test(`a still classic sun is drawn whole uncached on the frame ${name} moved, then kept again`, () => {
    const frame = sun()
    for (let k = 0; k < 4; k++) frame(from(still()))
    const moved = from(still())
    move(moved)
    const changed = frame(moved)
    assert.ok(
      changed.whole && changed.flags & PAGED_SHADOW_MAP_UNCACHED,
      'drawn whole and uncached at once',
    )
    const after = () => ({ ...moved, moves: { ...moved.moves!, casters: false } })
    assert.deepEqual([frame(after()).whole, frame(after()).whole], [true, false])
  })

test('a still classic sun is kept on the frames another light changes, a lamp flickering elsewhere', () => {
  const frame = sun()
  for (let k = 0; k < 4; k++) frame(still())
  const lamp = still()
  const flicker = () => {
    changeLight(lamp.moves!.lights, 1)
    return frame(lamp).whole
  }
  assert.deepEqual([flicker(), flicker(), flicker()], [false, false, false])
})

test('a still classic sun is drawn whole again, then kept, once the host’s pixel error moves the casters’ cut', () => {
  const cache = new PagedShadowCacheManager()
  const frame = sun(cache)
  const rt = {
    ...{ context: {}, gpu: {}, services: { residency: { qualityScale: 1 } } },
    vis: { materialTable: { displaced: { count: 0, ints: new Uint32Array(0) } } },
    run: { frame: 0, gate: { pixelError: 1 } },
    lights: { pagedShadow: { state: { cache } } },
  }
  const drawn = () => {
    rt.run.frame++
    followCacheContent(rt as never, mapsOf({}).shadows)
    return frame(still()).whole
  }
  assert.deepEqual([drawn(), drawn(), drawn(), drawn()], [true, true, false, false])
  rt.run.gate.pixelError = 4
  assert.deepEqual([drawn(), drawn(), drawn()], [true, true, false])
})

test('a movable sun is drawn whole while its moving bias falls, then kept', () => {
  const shadows = {
    ...CLASSIC,
    ...{ shadowResolutionLodBiasDirectionalMoving: 1, shadowLightActiveFrameCount: 2 },
  }
  const resting = wholes(5, () => still(shadows))
  const moving = wholes(5, () => ({ ...still(shadows), movable: true }))
  assert.deepEqual(resting, [true, true, false, false, false])
  assert.deepEqual(moving, [true, true, true, true, false])
})

test('a sun with no plan saying what moved is drawn whole every frame; one that keeps no page for another reason is drawn uncached every frame, no cause', () => {
  const EVERY = [true, true, true, true]
  assert.deepEqual(
    wholes(4, () => ({ ...still(), moves: undefined })),
    EVERY,
    'no plan',
  )
  // A forced sun, a classic sun's first-person clipmap and its prefiltered distant shadow keep no page, still or not.
  const forced = { ...CLASSIC, shadowForceInvalidateDirectional: true }
  const prefiltered = { ...CLASSIC, shadowPrefilteredDistant: true }
  const keepNothing: [string, () => Inputs][] = [
    ['forced', () => still(forced)],
    ['a first-person clipmap', () => ({ ...still(), firstPerson: true })],
    ['a prefiltered distant shadow', () => still(prefiltered)],
  ]
  for (const [name, inputs] of keepNothing) {
    const frame = sun()
    const drawn = Array.from({ length: 4 }, () => frame(inputs()))
    const uncached = drawn.map((f) => (f.flags & PAGED_SHADOW_MAP_UNCACHED) !== 0)
    assert.deepEqual(uncached, EVERY, `${name}: drawn uncached`)
    assert.deepEqual(
      drawn.map((f) => f.whole),
      [false, false, false, false],
      `${name}: no cause`,
    )
  }
  // The cascades `shadowCascadeCaching` keeps, and the virtual maps, follow the cache as before.
  const cached = { ...CLASSIC, shadowCascadeCaching: true }
  assert.deepEqual(
    wholes(4, () => still(cached)),
    [true, true, false, false],
  )
  assert.deepEqual(
    wholes(4, () => still({})),
    [true, true, false, false],
  )
})

test('a still classic sun lets its shadows settle once a count read back late says nothing was drawn', () => {
  // The main view's settle as the engine makes it, whose counts its settles land (`createPagedShadowViewSettles`).
  const frame = sun(),
    settles = createPagedShadowViewSettles(() => ''),
    settle = settles.current
  const LATE = 3
  const inFlight: { staging: GPUBuffer; pages: number; uncached: boolean }[] = []
  const unsettled: boolean[] = []
  for (let n = 0; n < 10; n++) {
    const { plan, whole, flags } = frame(still())
    notePagedShadowFrame(settle, n, plan as PagedShadowFramePlan, 0, 0, true)
    const staging = {} as GPUBuffer
    stampPagedShadowStats(settle, staging, n)
    // A map drawn uncached counts its pages apart, the version's alone (`PAGED_SHADOW_COUNT_CLEARED_UNCACHED`).
    inFlight.push({
      staging,
      pages: whole ? 64 : 0,
      uncached: (flags & PAGED_SHADOW_MAP_UNCACHED) !== 0,
    })
    if (inFlight.length > LATE) {
      const { staging: landing, pages, uncached } = inFlight.shift()!
      settles.land(landing, uncached ? 0 : pages, uncached ? pages : 0)
    }
    unsettled.push(pagedShadowUnsettled(settle, true))
  }
  assert.deepEqual(unsettled, [true, true, true, true, true, false, false, false, false, false])
})
