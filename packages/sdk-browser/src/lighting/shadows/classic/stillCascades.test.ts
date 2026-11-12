// A classic sun without `shadowCsmCaching` (`stillCascades.ts`): its cascades are drawn whole on each frame anything
// they show moved — the view, its size, the sun, its moving bias, a light, a setting, a caster — and kept as drawn on a
// frame nothing did, so a still classic world's shadows settle; a sun that keeps no page for another reason is drawn
// whole every frame as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { VsmCacheManager } from '../vsm/cacheManager.ts'
import { VSM_MAP_UNCACHED, VSM_NEXT_KEEPS_PAGES } from '../vsm/constants.ts'
import { createVsmClipmap } from '../vsm/clipmap.ts'
import { mapsOf, PROJECTION, SUN, VIEW } from '../vsm/clipmap.fixture.ts'
import type { VsmShadowMoves } from '../vsm/mapSettings.ts'
import {
  markVirtualShadowRendered,
  type VsmFramePlan,
  type VsmLightAllocation,
} from '../vsm/frameSetup.ts'
import { noteShadowMoves, vsmMapSettings } from '../vsm/frame/vsmFarShadow.ts'
import {
  createVsmSettle,
  landVsmStats,
  noteVsmFrame,
  stampVsmStats,
  vsmUnsettled,
} from '../../../frame/backend/state/vsmSettle.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { trackSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'

type Shadows = Parameters<typeof mapsOf>[0]
/** One frame's inputs: the view, the sun, the settings and what the plan says moved. */
type Inputs = {
  eye: number[]
  view: number[]
  projection: number[]
  width: number
  direction: number[]
  movable: boolean
  shadows: Shadows
  moves: VsmShadowMoves | undefined
}

const CLASSIC: Shadows = { shadowVirtualEnable: false }
const still = (shadows: Shadows = CLASSIC): Inputs => ({
  ...{ eye: [1, 2, 3], view: VIEW, projection: PROJECTION, width: 1024 },
  ...{ direction: SUN.direction, movable: false, shadows },
  moves: { lights: 4, settings: 7, casters: false },
})

/** A sun set up frame after frame in one cache, each frame's lights marked rendered as the raster does: whether the
 *  frame drew it whole (`plan.uncachedDrawn`), its first level's flags, next-map flags and depths, and the plan. */
function sun(cache = new VsmCacheManager()) {
  let n = 0
  return (inputs: Inputs) => {
    cache.frameStamp = n
    const clipmap = createVsmClipmap(
      cache,
      { ...SUN, direction: inputs.direction, movable: inputs.movable },
      { view: inputs.view, projection: inputs.projection, perspective: true, eye: inputs.eye },
      { width: inputs.width, height: 768 },
      { ...mapsOf(inputs.shadows, n), moves: inputs.moves },
    )
    const plan = { frameStamp: n++, uncachedDrawn: false, overflow: false, projectionCount: 1 }
    markVirtualShadowRendered(plan as VsmFramePlan, [
      { entry: clipmap.cacheEntry } as VsmLightAllocation,
    ])
    const level = clipmap.cacheEntry.mapCaches[0]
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
  assert.ok(drawn[0]!.flags & VSM_MAP_UNCACHED, 'the first frame draws it uncached')
  for (const f of drawn.slice(2)) {
    assert.equal(f.flags & VSM_MAP_UNCACHED, 0, 'no record uncached')
    assert.equal(f.keeps, VSM_NEXT_KEEPS_PAGES, 'its pages carried to the next frame')
    assert.deepEqual(f.toClip, drawn[0]!.toClip, 'the depths of the frame that drew it uncached')
  }
})

const TURNED = [0.8, 0, -0.6, 0, 0, 1, 0, 0, 0.6, 0, 0.8, 0, 0, 0, 0, 1]
const WIDER = [0.8, 0, 0, 0, 0, 0.8, 0, 0, 0, 0, -1, -1, 0, 0, -0.1, 0]
const MOVES: [string, (inputs: Inputs) => void][] = [
  ['the eye', (i) => void (i.eye = [1, 2, 3.001])],
  ['the view’s turn', (i) => void (i.view = TURNED)],
  ['the projection', (i) => void (i.projection = WIDER)],
  ['the view’s width', (i) => void (i.width = 800)],
  ['the sun’s direction', (i) => void (i.direction = [0.31, -0.9, 0.2])],
  ['a light', (i) => void (i.moves!.lights = 5)],
  ['a setting', (i) => void (i.moves!.settings = 8)],
  ['a caster', (i) => void (i.moves!.casters = true)],
]
for (const [name, move] of MOVES)
  test(`a still classic sun is drawn whole uncached on the frame ${name} moved, then kept again`, () => {
    const frame = sun()
    for (let k = 0; k < 4; k++) frame(still())
    const moved = still()
    move(moved)
    const changed = frame(moved)
    assert.ok(changed.whole && changed.flags & VSM_MAP_UNCACHED, 'drawn whole and uncached at once')
    const after = () => ({ ...moved, moves: { ...moved.moves!, casters: false } })
    assert.deepEqual([frame(after()).whole, frame(after()).whole], [true, false])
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

test('a sun that keeps no page for another reason, or no plan saying what moved, is drawn whole every frame', () => {
  const forced = { ...CLASSIC, shadowForceInvalidateDirectional: true }
  assert.deepEqual(
    wholes(4, () => still(forced)),
    [true, true, true, true],
  )
  assert.deepEqual(
    wholes(4, () => ({ ...still(), moves: undefined })),
    [true, true, true, true],
  )
  const untracked = () => ({ ...still(), moves: { lights: 4, settings: NaN, casters: false } })
  assert.deepEqual(wholes(4, untracked), [true, true, true, true])
  // The cascades `shadowCsmCaching` keeps, and the virtual maps, follow the cache as before.
  const cached = { ...CLASSIC, shadowCsmCaching: true }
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
  const frame = sun(),
    settle = createVsmSettle()
  const LATE = 3
  const inFlight: { staging: GPUBuffer; pages: number }[] = []
  const unsettled: boolean[] = []
  for (let n = 0; n < 10; n++) {
    const { plan, whole } = frame(still())
    noteVsmFrame(settle, n, plan as VsmFramePlan, 0, 0, true)
    const staging = {} as GPUBuffer
    stampVsmStats(settle, staging, n)
    inFlight.push({ staging, pages: whole ? 64 : 0 })
    if (inFlight.length > LATE) {
      const landed = inFlight.shift()!
      landVsmStats(settle, landed.staging, landed.pages)
    }
    unsettled.push(vsmUnsettled(settle, true))
  }
  assert.deepEqual(unsettled, [true, true, true, true, true, false, false, false, false, false])
})

test('the plan notes what moved: the light store’s epoch, the settings’ revision and a caster changed', () => {
  const context = trackSettings({})
  let boxes = 0
  const changes = { count: () => boxes }
  // The list's room is asked each frame (`reserveCasts`): its flag says no caster changed.
  const lights = { store: { epoch: 9 }, changes, casts: { appended: true } }
  const runtime = { context, run: { frame: 3 }, lights } as unknown as WebgpuPagesRuntime
  const casters = (ask: { diff: boolean; state: boolean } | null) => {
    noteShadowMoves(runtime, ask)
    return vsmMapSettings(runtime).moves!.casters
  }
  const still = { diff: false, state: false }
  assert.deepEqual([casters(null), casters(still)], [false, false], 'a still world')
  assert.equal(casters({ diff: true, state: false }), true, 'the diff runs')
  assert.equal(casters({ diff: false, state: true }), true, 'the state per view runs')
  boxes = 1
  assert.equal(casters(still), true, 'a box the world declared')
  const first = { ...vsmMapSettings(runtime).moves! }
  assert.equal(first.lights, 9)
  assert.ok(Number.isFinite(first.settings), 'a tracked context’s revision')
  lights.store.epoch = 10
  boxes = 0
  noteShadowMoves(runtime, still)
  assert.deepEqual(vsmMapSettings(runtime).moves, { ...first, lights: 10, casters: false })
})
