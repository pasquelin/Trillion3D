// What the CPU declares of the changes no placement says: a surface whose alpha moved boxes the
// resident clusters of that surface alone, one box a root, one scan of the resident clusters a call;
// a cell that switched between its placements and its HLOD actor boxes the clusters it draws now
// or no longer (`followChanges.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { refreshWebgpuMaterials } from '../../../frame/io/refreshMaterials.ts'
import type { PageSurface } from '../../../geometry/pages/surface.ts'
import type { PageRec } from '../../../geometry/selection/types.ts'
import {
  shadowsFollowCells,
  shadowsFollowDrawDistance,
  shadowsFollowFiner,
  shadowsFollowSurfaces,
} from './followChanges.ts'
import type { FollowRuntime } from './followChanges.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'

/** The surfaces of a forest: bark, leaves and knots. */
const bark = {} as PageSurface,
  leaves = {} as PageSurface,
  knots = {} as PageSurface

/** A cluster, the unit box about `at` along x, of `material`. */
const record = (material: PageSurface, at: number) =>
  ({ material, min: [at, 0, 0], max: [at + 1, 1, 1] }) as unknown as PageRec

/** The visitor of a cell's switch: its world rank, then the rank of its page in that world. */
type Visit = (world: number, rank: number) => void

/** One root holding bark, leaves and knots clusters, its second a lone knots cluster; a light that
 *  casts, and a spy of the CPU's boxes. `resident` names the packed pages that are. */
function forest(casting = true, resident = [0, 1, 2, 3]) {
  const records = [record(bark, 0), record(leaves, 10), record(knots, 20), record(knots, 100)]
  const boxes: Array<{ box: number[]; moving: boolean }> = []
  const identity = () => {
    const elements = new Float64Array(16)
    for (let k = 0; k < 4; k++) elements[k * 5] = 1
    return { world: { elements }, pages: [] as PageRec[], reach: 0 }
  }
  const roots = [identity(), identity()]
  roots[0].pages = records.slice(0, 3)
  roots[1].pages = records.slice(3)
  const moving = new Set<number>()
  const rt = {
    lights: {
      store: { count: casting ? 1 : 0 },
      mobility: {
        cachedDynamic: (rank: number) => moving.has(rank),
        invalidate: (rank: number) => void moving.add(rank),
      },
      changes: {
        worldChanged: (min: ArrayLike<number>, max: ArrayLike<number>, movingOnly: boolean) =>
          void boxes.push({ box: [...Array.from(min), ...Array.from(max)], moving: movingOnly }),
      },
    },
    layout: {
      clusters: {
        residentPages: () => ({ pages: Int32Array.from(resident), count: resident.length }),
      },
      recordOf: (page: number) => records[page],
      selectionRoots: roots,
      placement: { baseOfRoot: Int32Array.of(0, 3), packedCount: 4 },
    },
    vis: {},
  } as unknown as FollowRuntime
  return { rt, boxes, moving }
}

test('a surface change boxes the clusters of that surface, one box a root', () => {
  const { rt, boxes } = forest()
  shadowsFollowSurfaces(rt, new Set([bark, knots]))
  assert.equal(boxes.length, 2, 'one box a root')
  const first = boxes.find(({ box }) => box[0] <= 0)!.box
  assert.ok(first[0] <= 0 && first[3] >= 21, 'bark and knots in one box of their root')
  assert.ok(boxes.some(({ box }) => box[0] <= 100 && box[3] >= 101 && box[0] > 50))
})

test('a cluster that is not resident is never boxed', () => {
  const { rt, boxes } = forest(true, [2, 3])
  shadowsFollowSurfaces(rt, new Set([bark, knots]))
  assert.equal(boxes.length, 2)
  assert.ok(
    boxes.every(({ box }) => box[0] > 15),
    'the bark cluster, not resident, is left out',
  )
})

test('the boxes of a placement already moving are for its moving casters alone', () => {
  const { rt, boxes, moving } = forest()
  moving.add(1)
  shadowsFollowSurfaces(rt, new Set([knots]))
  assert.deepEqual(boxes.map(({ moving }) => moving).sort(), [false, true])
})

test('with no light declared, a surface change stales nothing', () => {
  const { rt, boxes } = forest(false)
  shadowsFollowSurfaces(rt, new Set([bark]))
  assert.equal(boxes.length, 0)
})

// A page moved a material's alpha: its clusters' shadow pages stale whatever their flags say —
// an opaque surface turned masked has no cutout flag until its cluster record is written again.
test('an alpha change boxes the clusters of its surfaces, the opaque ones too', () => {
  const { rt, boxes } = forest()
  shadowsFollowSurfaces(rt, new Set([leaves]))
  assert.equal(boxes.length, 1)
  assert.ok(boxes[0].box[0] <= 10 && boxes[0].box[3] >= 11 && boxes[0].box[3] < 20)
  shadowsFollowSurfaces(rt, new Set())
  assert.equal(boxes.length, 1, 'no surface, no box')
})

// A cutoff moved in place under a casting light drew a few shadowed pixels off the image of a
// session opened on it: its redrawn shadow pages land in other pool slots, and a shadow read
// depended on the slot. The move is taken in place, the shadow over its clusters drawn again — the
// box of those clusters entered into the world's changes, which the next plan stales.
test('an alpha move is taken in place under a casting light, the shadow over its clusters drawn again', () => {
  const { rt, boxes } = forest()
  const runtime = Object.assign(rt, {
    layout: Object.assign(rt.layout, { clusters: { ...rt.layout.clusters, infoEpoch: 1 } }),
    vis: { materialTable: { deferWrites: () => false } },
    run: { gate: { movedInPlace() {} } },
  }) as unknown as WebgpuPagesRuntime
  const alpha = { surfaces: [bark], from: 'mask', to: 'mask' } as const
  refreshWebgpuMaterials(runtime, true, alpha as never)
  assert.equal(boxes.length, 1, 'the shadow pages over the cutout drawn again')
  assert.ok(boxes[0].box[0] <= 0 && boxes[0].box[3] >= 1)
  assert.equal(runtime.layout.clusters.infoEpoch, 2, 'and its clusters’ records written again')
  refreshWebgpuMaterials(runtime, true)
  assert.equal(boxes.length, 1, 'and stale no shadow')
})

test('a cell that switched boxes the cluster it now draws, in its own root', () => {
  const { rt, boxes } = forest()
  const run = { gpuSelection: { switchedPages: (visit: Visit) => visit(1, 0) } }
  shadowsFollowCells(Object.assign(rt, { run }) as unknown as FollowRuntime)
  assert.equal(boxes.length, 1)
  assert.ok(
    boxes[0].box[0] <= 100 && boxes[0].box[3] >= 101,
    'the knots cluster of the second root',
  )
})

// The box of the coarser cluster: the pages that hold it are those that change. One that casts nothing,
// or whose placement is parked, declares none; more than are named apart are one box, the world's.
test('a cluster whose finer group came in is boxed apart from the world’s changes', () => {
  const { rt, boxes, moving } = forest()
  const finer: { box: number[]; moving: boolean }[] = []
  Object.assign(rt.lights, {
    finer: {
      worldChanged: (min: ArrayLike<number>, max: ArrayLike<number>, movingOnly = false) =>
        void finer.push({ box: [...Array.from(min), ...Array.from(max)], moving: movingOnly }),
      settled: () => void (finer.length = 0),
    },
  })
  let named: [number, number][] = [[1, 0]],
    apart = true
  const take = (visit: Visit) => {
    for (const [world, rank] of named) visit(world, rank)
    named = []
    return apart
  }
  Object.assign(rt, { run: { gpuSelection: { finer: { take } } } })
  moving.add(1)
  shadowsFollowFiner(rt)
  assert.equal(finer.length, 1)
  assert.ok(finer[0].box[0] <= 100 && finer[0].box[3] >= 101 && finer[0].box[0] > 90)
  assert.equal(finer[0].moving, true, 'in the layer its placement casts in')
  assert.deepEqual(
    boxes,
    [],
    'no change of the world: a page that waits for nothing keeps its cache',
  )
  finer.length = 0
  shadowsFollowFiner(rt)
  assert.deepEqual(finer, [], 'named once')
  named = [[1, 0]]
  ;(rt.layout.selectionRoots[1] as { parked?: boolean }).parked = true
  shadowsFollowFiner(rt)
  assert.deepEqual(finer, [], 'a parked placement casts nothing')
  named = [[0, 0]]
  apart = false
  shadowsFollowFiner(rt)
  const world = [-Infinity, -Infinity, -Infinity, Infinity, Infinity, Infinity]
  assert.deepEqual(finer, [{ box: world, moving: false }], 'past the most named apart: the world')
})

test('a root drawn at other distances boxes its world box grown by its reach, and is cached as dynamic', () => {
  const { rt, boxes, moving } = forest()
  const [first, second] = rt.layout.selectionRoots as unknown as Array<{
    worldBox?: Float64Array
    localBox?: Float64Array
    parked?: boolean
    reach?: number
  }>
  first.localBox = second.localBox = Float64Array.of(0, 0, 0, 2, 3, 4)
  first.worldBox = second.worldBox = new Float64Array(6)
  shadowsFollowDrawDistance(rt, 0)
  assert.deepEqual(boxes, [{ box: [0, 0, 0, 2, 3, 4], moving: false }])
  assert.ok(moving.has(0), 'its first update stales both layers, then it is cached as dynamic')
  // Its reach, in its own units, grown by the world's stretch.
  boxes.length = 0
  Object.assign(second, { reach: 0.5 })
  shadowsFollowDrawDistance(rt, 1)
  assert.deepEqual(boxes, [{ box: [-0.5, -0.5, -0.5, 2.5, 3.5, 4.5], moving: false }])
  Object.assign(second, { reach: 0 })
  // A root already moving (this one is, since the update above) stales its moving casters' layer alone.
  boxes.length = 0
  shadowsFollowDrawDistance(rt, 1)
  assert.deepEqual(boxes, [{ box: [0, 0, 0, 2, 3, 4], moving: true }])
  // A root parked is drawn nowhere; a scene with no light casts nowhere.
  boxes.length = 0
  first.parked = true
  shadowsFollowDrawDistance(rt, 0)
  assert.equal(boxes.length, 0, 'parked: nothing to draw again')
  const dark = forest(false)
  const [lone] = dark.rt.layout.selectionRoots as unknown as Array<{ worldBox?: Float64Array }>
  lone.worldBox = Float64Array.of(0, 0, 0, 1, 1, 1)
  shadowsFollowDrawDistance(dark.rt, 0)
  assert.equal(dark.boxes.length, 0, 'no light, no stale')
})
