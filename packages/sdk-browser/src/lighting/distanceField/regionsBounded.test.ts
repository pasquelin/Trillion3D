// A frame that moves a forest: the regions the tracker names and a clipmap holds stay bounded
// however many placements moved, a full list keeps what still reaches the clipmap, and a frame of
// few regions is planned as each was named.
import test from 'node:test'
import assert from 'node:assert/strict'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { WORLD_FIELD_RULES } from '../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import { numClipmaps } from '../../../../sdk-core/src/lighting/worldField.ts'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'
import { disposeDistanceFields } from './frame.ts'
import { rig } from './frameRig.fixture.ts'
import { CACHE_FULL, CACHE_STATIC, createObjectTracker } from './objectTracker.ts'
import { atlas, field, rootAt } from './objectTracker.fixture.ts'
import {
  holdBox,
  keepReaching,
  MAX_PARTIAL_REGIONS,
  placeAt,
  reachingRegions,
  type Vec3,
} from './regionBounds.ts'
import { createRegionState, endFrame, planRegions, type ClipmapPlan } from './updateRegions.ts'

const settings = resolveSettings(WORLD_FIELD_RULES, {})
const clipmaps = numClipmaps(settings)
const FOREST = 96_000
const EYE: Vec3 = [0, 170, 0]

/** The box a tree 5 m wide and 9 m tall names about (`x`, `z`) metres, in centimetres. */
const tree = (x: number, z: number) => [
  x * 100 - 250,
  0,
  z * 100 - 250,
  x * 100 + 250,
  900,
  z * 100 + 250,
]

/** `count` trees 4 m apart in a square about (`x`, `z`) metres, one flat list. */
function forest(count: number, x = 0, z = 0) {
  const side = Math.ceil(Math.sqrt(count))
  const boxes: number[] = []
  for (let k = 0; k < count; k++)
    for (const value of tree(
      x + ((k % side) - side / 2) * 4,
      z + (Math.floor(k / side) - side / 2) * 4,
    ))
      boxes.push(value)
  return boxes
}

/** The plans of `frames` frames, frame `f` naming `named(f)` to the full cache, the camera at
 *  `eye(f)`, still by default. */
function planned(frames: number, named: (frame: number) => number[], eye = (_: number) => EYE) {
  const state = createRegionState()
  const plans = []
  for (let frame = 0; frame < frames; frame++) {
    const modified = [[], named(frame)] as const
    plans.push(
      planRegions(state, {
        settings,
        clipmaps,
        origin: eye(frame),
        view: IDENTITY_MATRIX4,
        frame,
        delta: 1 / 60,
        modified,
        token: 0,
        reallocated: false,
      }),
    )
    endFrame(state, frame, true)
  }
  return { state, plans }
}

/** Clipmap `index`'s plan in the full cache at its first update after frame `after`, and its frame. */
function nextUpdate(plans: ReturnType<typeof planned>['plans'], index: number, after: number) {
  for (let frame = after + 1; frame < plans.length; frame++) {
    const found = plans[frame].caches[CACHE_FULL].find((clip: ClipmapPlan) => clip.index === index)
    if (found?.updates.length) return Object.assign(found, { frame })
  }
  assert.fail(`clipmap ${index} never updated after frame ${after}`)
}

/** The regions of `boxes` that reach clipmap `index` with the camera at `EYE`, in their order. */
function reaching(boxes: readonly number[], index: number) {
  const where = placeAt(settings, index, EYE)
  return reachingRegions(boxes, [...where.min, ...where.max], where.influence)
}

test('a list held to a bound grows its last box to hold all that came past it', () => {
  const list: number[] = []
  for (const box of [
    [0, 0, 0, 1, 1, 1],
    [5, 5, 5, 6, 6, 6],
    [-3, 2, 2, 4, 3, 3],
    [1, -8, 1, 2, 9, 2],
  ])
    holdBox(list, 2, box, 0)
  assert.deepEqual(list, [0, 0, 0, 1, 1, 1, -3, -8, 1, 6, 9, 6])
  const kept = [0, 0, 0, 1, 1, 1, 50, 0, 0, 51, 1, 1, 2, 0, 0, 3, 1, 1]
  keepReaching(kept, [0, 0, 0, 1, 1, 1], 5)
  assert.deepEqual(kept, [0, 0, 0, 1, 1, 1, 2, 0, 0, 3, 1, 1], 'the far one let go, in order')
})

test('a frame of few regions is planned as each was named: those reaching each clipmap, in order', () => {
  const named = [...forest(40), ...tree(10_000, 0)]
  const { plans } = planned(12, (frame) => (frame === 3 ? named : []))
  for (let index = 0; index < clipmaps; index++) {
    const { reason, updates } = nextUpdate(plans, index, 2)
    assert.equal(reason, '')
    assert.deepEqual(updates, reaching(named, index), `clipmap ${index}`)
  }
})

test('a clipmap holds at most MAX_PARTIAL_REGIONS regions whatever a frame names, and past them is composited whole', () => {
  const trees = forest(FOREST)
  const { state, plans } = planned(120, () => trees)
  for (const memory of state.clipmaps)
    for (const held of memory.modified) assert.ok(held.length <= MAX_PARTIAL_REGIONS * 6)
  // The rule on the regions named since its last update that reach it: past 1024, whole.
  const wholes = []
  for (let index = 0; index < clipmaps; index++) {
    const before = nextUpdate(plans, index, 60).frame
    const plan = nextUpdate(plans, index, before)
    const named = (plan.frame - before) * reaching(trees, index).length
    if (named >= MAX_PARTIAL_REGIONS) wholes.push(index)
    assert.equal(plan.reason, named >= MAX_PARTIAL_REGIONS ? 'TooManyUpdateBounds' : '', `${index}`)
    if (named < MAX_PARTIAL_REGIONS) assert.equal(plan.updates.length, named, `clipmap ${index}`)
  }
  assert.ok(wholes.length > 0 && wholes.length < clipmaps, `the forest's clipmaps: ${wholes}`)
})

test('a region named out of reach of a clipmap that then moves over it is composited with it', () => {
  // Beyond the reach of clipmap 0 where it was composited, within it once the camera stepped on:
  // a list that is not full holds it, as the unbounded list did.
  const at = placeAt(settings, 0, EYE)
  const x = at.max[0] + at.influence + 100
  const beyond = [x, 0, -100, x + 200, 200, 100]
  const eye = (frame: number): Vec3 => (frame < 3 ? EYE : [at.extent, EYE[1], 0])
  const { plans } = planned(12, (frame) => (frame === 3 ? beyond : []), eye)
  const { updates } = nextUpdate(plans, 0, 2)
  assert.ok(
    updates.some(({ expand, center }) => expand && center[0] === x + 100),
    'the region named among the slabs the step uncovered',
  )
})

test('a full list keeps the regions within reach of where its clipmap was last composited', () => {
  const far = forest(MAX_PARTIAL_REGIONS, 10_000, 0)
  const near = tree(3, 2)
  const { plans } = planned(12, (frame) => (frame === 3 ? [...far, ...near] : []))
  const plan = nextUpdate(plans, 0, 2)
  assert.equal(plan.reason, '', 'composited in part')
  assert.equal(plan.updates.length, 1, 'the near region alone, the far ones let go')
  assert.deepEqual(plan.updates[0].center, [300, 450, 200])
})

test('the tracker names at most four times MAX_PARTIAL_REGIONS boxes a take, the last one holding the rest', () => {
  const tracker = createObjectTracker(new Map([[0, [field]]]), atlas)
  const roots = Array.from({ length: FOREST }, (_, k) => rootAt(k * 3))
  tracker.sync(roots, () => false, 0, 1e9)
  const boxes = tracker.takeModified()[CACHE_STATIC]
  assert.equal(boxes.length, 4 * MAX_PARTIAL_REGIONS * 6)
  // The last box is the one of the root of that rank, grown to the box of the last root.
  const first = 3 * (4 * MAX_PARTIAL_REGIONS - 1),
    end = 3 * (FOREST - 1)
  assert.deepEqual(boxes.slice(-6), [(first - 1) * 100, -100, -100, (end + 1) * 100, 100, 100])
  assert.equal(tracker.objects.length, FOREST, 'every placement kept')
})

test('96,000 placements moved every frame for 120 frames through the frame wiring: no throw', async (t) => {
  const side = Math.ceil(Math.sqrt(FOREST))
  const seen = rig(FOREST, (k) => [
    ((k % side) - side / 2) * 4,
    0,
    (Math.floor(k / side) - side / 2) * 4,
  ])
  t.after(() => disposeDistanceFields(seen.rt))
  for (let frame = 0; frame < 120; frame++) {
    seen.gpu.writes.length = 0
    for (let k = 0; k < FOREST; k++) {
      ;(seen.roots[k].world.elements as Float64Array)[4] = 0.02 * Math.sin(0.3 * frame + k)
      worldMoved(seen.roots[k], k)
    }
    await seen.image()
  }
  assert.ok(seen.rt.distanceFields?.scene.meshes.count === FOREST, 'every placement placed')
  assert.ok(seen.gpu.writes.length > 0, 'the last frame wrote the field')
})
