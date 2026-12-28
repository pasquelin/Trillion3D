// A mesh takes a finer mip of its field: the copies the field holds are composited again, a bounded
// part of them an image, and the others — too small for every clipmap, or out of reach — never.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { WORLD_FIELD_RULES } from '../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import {
  clipmapExtent,
  clipmapResolution,
  minMeshRadius,
  numClipmaps,
} from '../../../../sdk-core/src/lighting/worldField.ts'
import { createObjectTracker } from './objectTracker.ts'
import { atlas, elementsOf, field, rootAt, type Root } from './objectTracker.fixture.ts'
import { MAX_PARTIAL_REGIONS } from './regionBounds.ts'
import { createRegionState, endFrame, planRegions, type RegionPlan } from './updateRegions.ts'

const settings = resolveSettings(WORLD_FIELD_RULES, {})
const clipmaps = numClipmaps(settings)
/** The copies named an image at most, and those looked at. */
const NAMED = 128
const LOOKED = 16_384

/** A copy at (`x`, `z`) metres, `scale` metres from its centre to each side of its box. */
function copyAt(x: number, z: number, scale: number): Root {
  const root = rootAt(x)
  const elements = elementsOf(root)
  elements[0] = elements[5] = elements[10] = scale
  elements[14] = z
  return root
}

/** `count` copies `apart` metres apart in a square about the origin. */
function square(count: number, apart: number, scale: number) {
  const side = Math.ceil(Math.sqrt(count))
  return Array.from({ length: count }, (_, k) =>
    copyAt(((k % side) - side / 2) * apart, (Math.floor(k / side) - side / 2) * apart, scale),
  )
}

/** The field over `roots`, composited whole and at rest: `arrive` gives their mesh a mip, `image` plans one image. */
function standing(roots: Root[]) {
  const tracker = createObjectTracker(new Map([[0, [field]]]), atlas)
  tracker.sync(roots, () => false, 0, 1e9)
  const state = createRegionState()
  let frame = 0
  const image = (): RegionPlan => {
    const plan = planRegions(state, {
      settings,
      clipmaps,
      origin: [0, 0, 0],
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
  return { tracker, image, arrive: () => tracker.noteRefined(new Set([0])) }
}

/** The static cache's regions of each clipmap in `plan`, and whether any clipmap is composited whole. */
const regionsOf = ({ caches }: RegionPlan) => caches[0].map((plan) => plan.updates.length)
const whole = ({ caches }: RegionPlan) => caches.flat().some((plan) => plan.reason)

test('the arrival of a mip composites none of the copies too small for every clipmap', () => {
  const field = standing([...square(20_000, 0.3, 0.1), copyAt(3, 3, 1), copyAt(-4, 2, 1)])
  field.arrive()
  let named = 0
  for (let k = 0; k < 8; k++) {
    const plan = field.image()
    assert.ok(!whole(plan), 'no clipmap is composited whole')
    named += regionsOf(plan)[0]
  }
  assert.equal(named, 2, 'the two boulders alone')
  assert.equal(field.tracker.refined(), undefined, 'all were looked at')
})

test('a copy is composited again in the clipmaps that hold it alone', () => {
  const field = standing([copyAt(3, 3, 0.3)])
  field.arrive()
  const radius = 30 * Math.sqrt(3)
  const holds = Array.from({ length: clipmaps }, (_, index) => {
    const voxel = (2 * clipmapExtent(settings, index)) / clipmapResolution(settings)
    return radius > minMeshRadius(settings, voxel) ? 1 : 0
  })
  assert.ok(holds.includes(1) && holds.includes(0), 'some clipmaps hold it, others not')
  assert.deepEqual(regionsOf(field.image()), holds)
  assert.deepEqual(
    regionsOf(field.image()),
    holds.map(() => 0),
    'once',
  )
})

test('many copies the field holds are composited again a bounded part an image, each once', () => {
  const count = 1500
  const field = standing(square(count, 1, 1))
  field.arrive()
  let images = 0,
    named = 0
  while (field.tracker.refined()) {
    const plan = field.image()
    const regions = regionsOf(plan)
    assert.ok(!whole(plan))
    assert.ok(
      regions.every((count) => count <= NAMED),
      `${regions} regions in one image`,
    )
    named += regions[0]
    images++
  }
  assert.equal(named, count, 'every copy')
  assert.equal(images, Math.floor(count / NAMED) + 1)
  assert.ok(NAMED < MAX_PARTIAL_REGIONS)
})

test('a frame looks at a bounded part of the copies, those out of reach never named', () => {
  const field = standing(
    square(3 * LOOKED, 1, 1).map((root) => ((elementsOf(root)[13] = 1e6), root)),
  )
  field.arrive()
  let images = 0
  while (field.tracker.refined()) {
    assert.deepEqual(new Set(regionsOf(field.image())), new Set([0]))
    images++
  }
  assert.equal(images, 4)
})

test('a second mip while copies wait looks at each once more, never twice for the two', () => {
  const field = standing(square(1500, 1, 1))
  field.arrive()
  assert.equal(regionsOf(field.image())[0], NAMED)
  field.arrive()
  let named = 0
  while (field.tracker.refined()) named += regionsOf(field.image())[0]
  assert.equal(named, 1500)
})

test('a copy that moves while others wait is composited at once where it was and where it went', () => {
  const roots = square(1500, 1, 1) as (Root & { worldAt: number })[]
  const field = standing(roots)
  field.arrive()
  field.image()
  const last = roots.at(-1)!
  elementsOf(last)[13] = 10
  last.worldAt++
  field.tracker.sync(roots, () => false, 0, 1e9)
  assert.equal(regionsOf(field.image())[0], NAMED + 2)
})

test('a small copy that fades is composited again: its bounds are grown about its whole copy', () => {
  const instanceData = new Float32Array(64).fill(1)
  const fading = {
    ...copyAt(3, 3, 0.1),
    placement: { index: 0, rows: { instanceData } },
  } as unknown as Root
  const field = standing([copyAt(-3, 3, 0.1), fading])
  field.arrive()
  assert.equal(regionsOf(field.image())[0], 1)
})
