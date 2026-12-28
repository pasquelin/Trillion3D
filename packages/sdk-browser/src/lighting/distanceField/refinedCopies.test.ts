// A mesh takes a finer mip of its field: the cells of the field that hold a copy of it are composited
// again, a few an image, each once however many copies it holds; the copies no clipmap holds — too
// small, or out of reach — cost nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { WORLD_FIELD_RULES } from '../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import {
  clipmapExtent,
  clipmapResolution,
  minMeshRadius,
  numClipmaps,
} from '../../../../sdk-core/src/lighting/worldField.ts'
import type { RayTracingTree } from '../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { holdRefined, type HeldBox } from './heldBox.ts'
import { createObjectTracker } from './objectTracker.ts'
import { atlas, elementsOf, field, rootAt, type Root } from './objectTracker.fixture.ts'
import { placedAt, type Vec3 } from './regionBounds.ts'
import { createRegionState, endFrame, planRegions, type RegionPlan } from './updateRegions.ts'

const settings = resolveSettings(WORLD_FIELD_RULES, {})
const clipmaps = numClipmaps(settings)
/** The cells an image composites again at most, and the copies it looks at. */
const CELLS = 64
const COPIES = 32_768
const LOOKED = 8192

/** A copy at (`x`, `z`) metres, `scale` metres from its centre to each side of its box. */
function copyAt(x: number, z: number, scale: number): Root {
  const root = rootAt(x)
  const elements = elementsOf(root)
  elements[0] = elements[5] = elements[10] = scale
  elements[14] = z
  return root
}

/** `count` copies in a square `wide` metres wide about the origin. */
function square(count: number, wide: number, scale: number) {
  const side = Math.ceil(Math.sqrt(count))
  const at = (k: number) => (k / (side - 1) - 0.5) * wide
  return Array.from({ length: count }, (_, k) =>
    copyAt(at(k % side), at(Math.floor(k / side)), scale),
  )
}

/** The field over `roots` about `origin`, centimetres, composited whole and at rest: `arrive` gives their mesh a mip, `image`
 *  plans one image, `rest` the images until none waits. */
function standing(roots: Root[], origin: Vec3 = [0, 0, 0]) {
  const tracker = createObjectTracker(new Map([[0, [field]]]), atlas)
  tracker.sync(roots, () => false, 0, 1e9)
  const state = createRegionState()
  let frame = 0
  const image = (): RegionPlan => {
    const plan = planRegions(state, {
      settings,
      clipmaps,
      origin,
      view: IDENTITY_MATRIX4,
      frame,
      delta: 1 / 60,
      modified: tracker.takeModified(),
      refined: tracker.refined(),
      token: 0,
      reallocated: false,
    })
    endFrame(state, frame++, true)
    return plan
  }
  image()
  image()
  const waiting = () => !!tracker.refined() || state.refining
  const rest = () => {
    const plans: RegionPlan[] = []
    while (waiting()) plans.push(image())
    return plans
  }
  return { tracker, state, image, rest, waiting, arrive: () => tracker.noteRefined(new Set([0])) }
}

/** The static cache's regions of each clipmap in `plan`, and whether any clipmap is composited whole. */
const regionsOf = ({ caches }: RegionPlan) => caches[0].map((plan) => plan.updates.length)
const sum = (counts: number[]) => counts.reduce((a, b) => a + b, 0)
const whole = ({ caches }: RegionPlan) => caches.flat().some((plan) => plan.reason)

const voxelOf = (index: number) =>
  (2 * clipmapExtent(settings, index)) / clipmapResolution(settings)

/** Asserts that `plans` composite again every page of each clipmap a copy at `x`, `z` metres, `scale` metres to a side, reaches. */
function assertCovers(
  plans: RegionPlan[],
  state: ReturnType<typeof createRegionState>,
  [x, z, scale]: number[],
) {
  for (let index = 0; index < clipmaps; index++) {
    if (scale * 100 * Math.sqrt(3) <= minMeshRadius(settings, voxelOf(index))) continue
    const { min, max, pageSize, influence } = placedAt(
      settings,
      index,
      state.clipmaps[index].lastOrigin,
    )
    const updates = plans.flatMap(({ caches }) => caches[1][index].updates)
    const apart = (
      page: number[],
      centre: readonly number[],
      extent: readonly number[],
      wider: number,
    ) =>
      Math.hypot(
        ...page.map((c, k) =>
          Math.max(0, Math.abs(c - centre[k]) - extent[k] - pageSize / 2 - wider),
        ),
      )
    const copy = [x * 100, 0, z * 100],
      half = [scale * 100, scale * 100, scale * 100]
    const near = min.map((low, k) =>
      Math.max(0, Math.floor((copy[k] - half[k] - influence - low) / pageSize) - 1),
    )
    let reached = 0
    for (let a = near[0]; a < near[0] + 12; a++)
      for (let b = near[1]; b < near[1] + 12; b++)
        for (let c = near[2]; c < near[2] + 12; c++) {
          const page = [a, b, c].map((at, k) => min[k] + (at + 0.5) * pageSize)
          if (page.some((at, k) => at > max[k])) continue
          if (apart(page, copy, half, voxelOf(index) / 2) > influence) continue
          reached++
          assert.ok(
            updates.some(({ center, extent }) => apart(page, center, extent, 0) <= influence),
            `the page at ${page} of clipmap ${index}`,
          )
        }
    assert.ok(reached > 0)
  }
}

test('the arrival of a mip composites nothing again for the copies too small for every clipmap', () => {
  const field = standing(square(20_000, 40, 0.1))
  field.arrive()
  for (let k = 0; k < 40; k++) {
    const plan = field.image()
    assert.ok(!whole(plan), 'no clipmap is composited whole')
    assert.equal(sum(regionsOf(plan)), 0)
  }
  assert.ok(!field.waiting())
})

test('a copy is composited again in the clipmaps that hold it alone', () => {
  const field = standing([copyAt(3, 3, 0.3)])
  field.arrive()
  const plans = field.rest()
  const holds = Array.from(
    { length: clipmaps },
    (_, index) => 30 * Math.sqrt(3) > minMeshRadius(settings, voxelOf(index)),
  )
  assert.ok(holds.includes(true) && holds.includes(false), 'some clipmaps hold it, others not')
  assert.deepEqual(
    holds.map((_, index) => plans.some((plan) => regionsOf(plan)[index] > 0)),
    holds,
  )
  assertCovers(plans, field.state, [3, 3, 0.3])
  assert.equal(sum(regionsOf(field.image())), 0, 'once')
})

test('an image composites a few cells again, as many images for ten times the copies', () => {
  const images = [2_000, 20_000].map((count) => {
    const field = standing(square(count, 200, 0.5))
    field.arrive()
    if (count > LOOKED) field.image()
    const plans = field.rest()
    for (const plan of plans) {
      assert.ok(!whole(plan))
      assert.ok(sum(regionsOf(plan)) <= CELLS, `${regionsOf(plan)} regions in one image`)
    }
    assert.ok(
      sum(plans.flatMap(regionsOf)) > CELLS,
      'the copies hold more cells than an image takes',
    )
    return plans.length
  })
  assert.ok(images[1] <= images[0] + 3, `${images} images`)
})

test('where cells are crowded an image composites the copies of its budget, whatever the cells', () => {
  const field = standing(square(90_000, 40, 0.5))
  field.arrive()
  while (field.tracker.refined()) field.image()
  const left = () =>
    field.state.clipmaps.flatMap(({ refined }) => [...(refined as Map<number, number>).values()])
  let images = 0
  for (let before = left(); before.length; images++) {
    field.image()
    const after = left()
    const taken = sum(before) - sum(after)
    assert.ok(taken > 0 && taken < COPIES + maxOf(before), `${taken} copies in one image`)
    before = after
  }
  assert.ok(images > 2, `${images} images`)
})

test('the cells ahead of the camera are composited first, the nearest before the others', () => {
  const field = standing(square(10_000, 160, 0.5))
  field.arrive()
  // The camera looks along -Z.
  const images = field
    .rest()
    .map(({ caches }) =>
      caches[0].flatMap(({ updates }, index) =>
        updates.map(({ center }) => ({ index, apart: Math.hypot(...center), z: center[2] })),
      ),
    )
  const size = 4 * placedAt(settings, 0, [0, 0, 0]).pageSize
  const behind = images.map((image) => image.filter(({ index, z }) => z > size * 2 ** index).length)
  const first = behind.findIndex((count) => count > 0)
  assert.ok(first >= 2, 'several images hold cells ahead alone')
  assert.ok(images.slice(first + 1).every((image, k) => image.length === behind[first + 1 + k]))
  for (let k = 1; k < first; k++) {
    const of = (image: (typeof images)[0]) =>
      image.filter(({ index }) => index === 0).map(({ apart }) => apart)
    const [before, after] = [of(images[k - 1]), of(images[k])]
    if (after.length) assert.ok(maxOf(before) <= minOf(after) + 1e-6, `image ${k}`)
  }
})

test('far from the origin the cells named are those the copy lies in', () => {
  const field = standing([copyAt(-7003, 9111, 1)], [-700_000, 0, 910_000])
  field.arrive()
  assertCovers(field.rest(), field.state, [-7003, 9111, 1])
})

test('a frame looks at a bounded part of the copies, those out of reach never composited', () => {
  const roots = square(3 * LOOKED, 100, 1)
  for (const root of roots) elementsOf(root)[13] = 1e6
  const field = standing(roots)
  field.arrive()
  const plans = field.rest()
  assert.equal(plans.length, 4)
  assert.equal(sum(plans.flatMap(regionsOf)), 0)
})

test('a second mip while cells wait has every copy composited again after it', () => {
  const field = standing(square(1500, 40, 1))
  field.arrive()
  field.image()
  field.arrive()
  const plans = field.rest()
  for (const at of [-20, 20]) assertCovers(plans, field.state, [at, at, 1])
})

test('a copy that moves while others wait is composited at once where it was and where it went', () => {
  const roots = square(1500, 160, 1) as (Root & { worldAt: number })[]
  const field = standing(roots)
  field.arrive()
  field.image()
  const last = roots[760]
  const x = elementsOf(last)[12] * 100
  elementsOf(last)[13] = 10
  last.worldAt++
  field.tracker.sync(roots, () => false, 0, 1e9)
  const { updates } = field.image().caches[0][0]
  const heights = updates
    .filter(({ center, extent }) => Math.abs(center[0] - x) < 1 && extent[0] < 400)
    .map(({ center }) => center[1])
  assert.ok(field.waiting(), 'the others wait')
  assert.deepEqual(heights, [0, 1000])
})

test('a small copy that fades is composited again: its bounds are grown about its whole copy', () => {
  const instanceData = new Float32Array(64).fill(1)
  const placement = { index: 0, rows: { instanceData } }
  const field = standing([{ ...copyAt(3, 3, 0.1), placement } as unknown as Root])
  field.arrive()
  assert.ok(sum(field.rest().flatMap(regionsOf)) > 0)
})

test('the first field of a mesh lands as a mip: its copies are composited a few cells an image, and the field grows to them', () => {
  const tree = {} as RayTracingTree
  const roots = square(142 ** 2, 40, 0.5).map((root) => ({
    ...root,
    runtime: true,
    rayTracing: tree,
  }))
  const landed = { version: 0 }
  const tracker = createObjectTracker(
    new Map(),
    atlas,
    () => (landed.version ? field : undefined),
    {
      get version() {
        return landed.version
      },
      endedSince: () => [tree],
      readTo: () => undefined,
    },
  )
  tracker.sync(roots, () => false, 0, 1e9, 0)
  assert.equal(tracker.objects.length, 0)
  landed.version++
  tracker.sync(roots, () => false, 0, 1e9, 0)
  assert.equal(tracker.objects.length, roots.length)
  assert.deepEqual(
    tracker.takeModified().map((boxes) => boxes.length / 6),
    [16, 0],
    'a few regions are named at once, whatever the copies',
  )
  const held: HeldBox = { box: undefined, grew: false }
  let handed = 0
  while (tracker.refined()) holdRefined(held, tracker.refined())!(() => void handed++)
  assert.equal(handed, roots.length)
  assert.deepEqual([...held.box!], [-2050, -50, -2050, 2050, 50, 2050])
})
