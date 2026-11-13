// The regions the placements name are composited in every clipmap they reach the frame they are
// named, whatever the clipmap's turn: a ray that leaves a moving car never meets the place it left,
// which a clipmap waiting for its turn still held (the car's face facing the camera black on the images
// a coarse clipmap had not caught up). The camera's step alone waits for the turn. An update that
// leaves a clipmap where it stood propagates the coarse mip over the voxels its pages can change, the
// whole mip after a step or a whole composite. Red at the base: off its turn a clipmap composited
// nothing, and every mip was propagated whole.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { GLOBAL_DISTANCE_FIELD_RULES } from '../../../../sdk-core/src/contracts/globalDistanceFieldOptions.ts'
import {
  clipmapMipResolution,
  clipmapResolution,
  numClipmaps,
  pageTableClipmapResolution,
  sizeForTraces,
  updatesThisFrame,
  GLOBAL_DISTANCE_FIELD_INFLUENCE_RANGE_IN_VOXELS as INFLUENCE_VOXELS,
  GLOBAL_DISTANCE_FIELD_MIP_PROPAGATION_STEPS as MIP_STEPS,
} from '../../../../sdk-core/src/lighting/globalDistanceField.ts'
import { CACHE_FULL, CACHE_STATIC } from './objectTracker.ts'
import { pageSizeOf, reaches, type UpdateBound, type Vec3 } from './regionBounds.ts'
import { createRegionState, endFrame, planRegions, type ClipmapPlan } from './updateRegions.ts'

// The field's sizes while rays are marched through it, as the probes' traces ask: six clipmaps.
const settings = resolveSettings(GLOBAL_DISTANCE_FIELD_RULES, {})
sizeForTraces(settings)
const clipmaps = numClipmaps(settings)
const EYE: Vec3 = [0, 170, 0]
/** The frame the camera steps, and how far: three pages of the coarsest clipmap, so each scrolls. */
const STEP_FRAME = 20
const STEP = 3 * pageSizeOf(settings, clipmaps - 1)
const FRAMES = 40
/** The frame a placement settles, still, its box in the static meshes' cache. */
const SETTLED_FRAME = 10
const SETTLED = [1500, 0, 500, 1950, 150, 680]

/** A car's box, 4.5 m long, its back at `x` centimetres along the street. */
const car = (x: number) => [x, 0, -90, x + 450, 150, 90]
/** Where the car's back is at frame `f`: 10 m ahead, half a metre a frame. */
const carAt = (f: number) => 1000 + 50 * f
/** The region the car's move of frame `f` names: the box that holds both its places. */
const moved = (f: number) => [carAt(f - 1), 0, -90, carAt(f) + 450, 150, 90]

/** The frames planned, the car moving each frame from the first on, the camera still until
 *  `STEP_FRAME`; for each frame its plans and the clipmaps whose turn it is. */
function run() {
  const state = createRegionState()
  const frames: { plans: ReturnType<typeof planRegions>; turns: boolean[] }[] = []
  for (let f = 0; f < FRAMES; f++) {
    const origin: Vec3 = f < STEP_FRAME ? EYE : [EYE[0] + STEP, EYE[1], EYE[2]]
    const plans = planRegions(state, {
      settings,
      clipmaps,
      origin,
      frame: f,
      delta: 1 / 30,
      modified: [f === SETTLED_FRAME ? SETTLED : [], f > 0 ? moved(f) : []],
      token: 0,
      reallocated: false,
    })
    const turns = Array.from({ length: clipmaps }, (_, index) =>
      updatesThisFrame(settings, index, clipmaps, state.updateIndex),
    )
    frames.push({ plans, turns })
    endFrame(state, f, true)
  }
  return frames
}

/** The influence range of clipmap `plan`, centimetres. */
const influenceOf = (plan: ClipmapPlan) =>
  (INFLUENCE_VOXELS * 2 * plan.extent) / clipmapResolution(settings)

/** Whether `box` reaches clipmap `plan` where it stands. */
const reachesPlan = (box: number[], plan: ClipmapPlan) =>
  reaches(
    box,
    0,
    [...plan.center.map((c) => c - plan.extent), ...plan.center.map((c) => c + plan.extent)],
    influenceOf(plan),
  )

/** Whether `updates` holds the region of `box`, grown by the influence range as a placement's is. */
const holds = (updates: readonly UpdateBound[], box: number[]) =>
  updates.some(
    ({ center, extent, expand }) =>
      expand &&
      center.every((c, k) => c === 0.5 * (box[k] + box[3 + k])) &&
      extent.every((e, k) => e === 0.5 * (box[3 + k] - box[k])),
  )

const frames = run()

test('a moving car is composited in every clipmap it reaches the frame it moves, whatever the clipmap turn', () => {
  let offTurn = 0
  for (let f = 1; f < FRAMES; f++) {
    const { plans, turns } = frames[f]
    for (const plan of plans.caches[CACHE_FULL]) {
      if (!reachesPlan(moved(f), plan)) continue
      if (!turns[plan.index]) offTurn++
      assert.equal(plan.reason, '', `frame ${f}, clipmap ${plan.index}`)
      assert.ok(holds(plan.updates, moved(f)), `frame ${f}, clipmap ${plan.index}`)
    }
  }
  // The car reaches coarse clipmaps on frames that are not their turn: the stagger is exercised.
  assert.ok(offTurn > FRAMES, `${offTurn} frames off a clipmap's turn`)
})

test("a placement that settles is composited at once in the static meshes' clipmap and the movable one over it", () => {
  const { plans } = frames[SETTLED_FRAME]
  for (let index = 0; index < clipmaps; index++) {
    const still = plans.caches[CACHE_STATIC][index]
    if (!reachesPlan(SETTLED, still)) continue
    assert.ok(holds(still.updates, SETTLED), `static, clipmap ${index}`)
    assert.ok(holds(plans.caches[CACHE_FULL][index].updates, SETTLED), `movable, clipmap ${index}`)
  }
  // On another frame the static clipmaps off their turn composite nothing.
  for (const plan of frames[SETTLED_FRAME + 1].plans.caches[CACHE_STATIC])
    if (!frames[SETTLED_FRAME + 1].turns[plan.index]) assert.deepEqual(plan.updates, [])
})

test("the camera's step waits for each clipmap's turn: off it the clipmap stays where it stood", () => {
  for (let index = 0; index < clipmaps; index++) {
    const before = frames[STEP_FRAME - 1].plans.caches[CACHE_FULL][index].center
    let stepped = false
    for (let f = STEP_FRAME; f < FRAMES && !stepped; f++) {
      const { plans, turns } = frames[f]
      const plan = plans.caches[CACHE_FULL][index]
      const slabs = plan.updates.filter(({ expand }) => !expand)
      if (!turns[index]) {
        assert.deepEqual(plan.center, before, `frame ${f}, clipmap ${index}`)
        assert.deepEqual(slabs, [], `frame ${f}, clipmap ${index}`)
        continue
      }
      assert.notDeepEqual(plan.center, before, `clipmap ${index} steps at its turn`)
      assert.ok(slabs.length > 0, `clipmap ${index}: the slab its step uncovered`)
      assert.equal(plan.mipBox, undefined, `clipmap ${index}: its mip propagated whole`)
      stepped = true
    }
    assert.ok(stepped, `clipmap ${index} took its turn`)
  }
})

/** The box of the mip's voxels clipmap `plan`'s update of `box` can change, mirrored from the passes:
 *  the pages the tile pass marks (`cullWgsl.ts`: a page whose box, half a voxel wider, lies within the
 *  influence range of the region), the mip's voxels whose centre lies in them, grown by a voxel at
 *  each of the propagation's steps, held to the mip. Six numbers, first then end. */
function changedMip(plan: ClipmapPlan, box: number[]) {
  const pages = pageTableClipmapResolution(settings)
  const size = clipmapMipResolution(settings)
  const voxel = (2 * plan.extent) / clipmapResolution(settings)
  const pageSize = (2 * plan.extent) / pages
  const mipVoxel = (2 * plan.extent) / size
  const min = plan.center.map((c) => c - plan.extent)
  const influence = influenceOf(plan)
  const out = [size, size, size, 0, 0, 0]
  const page = [0, 0, 0]
  for (page[0] = 0; page[0] < pages; page[0]++)
    for (page[1] = 0; page[1] < pages; page[1]++)
      for (page[2] = 0; page[2] < pages; page[2]++) {
        let apart = 0
        for (let k = 0; k < 3; k++) {
          const centre = min[k] + (page[k] + 0.5) * pageSize
          const gap = Math.abs(centre - 0.5 * (box[k] + box[3 + k]))
          apart += Math.max(gap - 4 * voxel - 0.5 * (box[3 + k] - box[k]), 0) ** 2
        }
        if (apart > influence * influence) continue
        for (let k = 0; k < 3; k++) {
          // The mip's voxels whose centre lies in the page.
          const first = Math.ceil((page[k] * pageSize) / mipVoxel - 0.5)
          const last = Math.floor(((page[k] + 1) * pageSize) / mipVoxel - 0.5)
          out[k] = Math.min(out[k], Math.max(0, first - MIP_STEPS))
          out[3 + k] = Math.max(out[3 + k], Math.min(size, last + 1 + MIP_STEPS))
        }
      }
  return out
}

test('an update that leaves a clipmap where it stood propagates its mip over the voxels its pages can change', () => {
  const size = clipmapMipResolution(settings)
  for (const plan of frames[0].plans.caches[CACHE_FULL])
    assert.equal(plan.mipBox, undefined, `clipmap ${plan.index}: its first composite, whole`)
  let parts = 0
  for (let f = 1; f < STEP_FRAME; f++)
    for (const plan of frames[f].plans.caches[CACHE_FULL]) {
      if (!plan.updates.length) continue
      const box = plan.mipBox
      assert.ok(box, `frame ${f}, clipmap ${plan.index}: a part of the mip`)
      assert.ok(
        [0, 1, 2].some((k) => box[3 + k] - box[k] < size),
        `frame ${f}, clipmap ${plan.index}: less than the whole mip, ${box}`,
      )
      for (const named of [moved(f), ...(f === SETTLED_FRAME ? [SETTLED] : [])]) {
        if (!reachesPlan(named, plan)) continue
        const changed = changedMip(plan, named)
        for (let k = 0; k < 3; k++) {
          if (changed[k] >= changed[3 + k]) continue
          assert.ok(
            box[k] <= changed[k] && box[3 + k] >= changed[3 + k],
            `frame ${f}, clipmap ${plan.index}, axis ${k}: ${box} holds ${changed}`,
          )
        }
      }
      parts++
    }
  assert.ok(parts > FRAMES, `${parts} updates in part`)
})
