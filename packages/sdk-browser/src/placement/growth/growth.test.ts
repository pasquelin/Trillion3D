// A growth rebinds the blended copies and items that read a row of the old buffer onto the same row
// of the new one — a root and the copy of its placement onto one view (`growRowItems`); a new row's
// copy comes with its root (`pagedBlendCopiesOf`), none is cloned. The rows' optional columns grow
// with them, and a cut short of nodes asks for another.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createBlendCopyRecord } from '../../geometry/cluster/blendCopyRecord.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import { growRowItems, growRowRoots, type Rebound } from './growth.ts'
import {
  createPlacementRows,
  growPlacementRows,
  placementWorld,
  rowColumn,
  rowRootParent,
  seatRootParent,
} from '../rows/rows.ts'
import { askNodeRoom } from './growthOf.ts'
import { DRAW_DISTANCE_STRIDE } from '../../geometry/dag/drawDistance.ts'
import { startGrownCut } from './grownCutStart.ts'
import { leafKernel } from '../tree/treeLeaves.ts'
import { treeRefitKernel } from '../../geometry/dag/tree/treeRefit.ts'
import { startRootPasses } from '../roots/rootPasses.ts'
import { growing } from './growthOf.ts'
import { placedSession } from './webgpuGrowth.fixture.ts'
import { session as appendSession } from '../append/appendSession.fixture.ts'
import { noBudget, settled } from '../../geometry/partition/cells.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { heldCompiles } from '../../lighting/deferred/compileLedger.ts'
import { TREE_LEAVES_PASS, TREE_REFIT_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import type { GpuSelection } from '../../gpu/core/selection.ts'
import type { GrowthInFlight } from './webgpuGrowth.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

const source = { geometry: {} } as unknown as DrawSource
const surface = {} as PageSurface

test('copies and items of a buffer read the larger one, on one view, and none is cloned', () => {
  const from = createPlacementRows(2),
    to = growPlacementRows(from, 5)
  const copies = [0, 1].map((index) =>
    createBlendCopyRecord(source, 7, placementWorld(from, index), surface, { rows: from, index }),
  )
  const items = copies.map((copy) => ({ matrix: copy.matrix, placement: copy.placement }))
  const rebound: Rebound = new Map()
  growRowItems(copies, from, to, rebound)
  growRowItems(items, from, to, rebound)
  assert.equal(copies.length, 2, 'no copy cloned')
  copies.forEach((copy, index) => {
    assert.equal(copy.placement?.rows, to)
    assert.equal(
      (copy.matrix.elements as Float64Array).buffer,
      to.matrices.buffer,
      'a view on the larger buffer',
    )
    assert.equal(items[index].matrix, copy.matrix, 'its item stands on the same view')
  })
})

test('a new row places a parked root of every HLOD actor its buffer places, one of any other', () => {
  const from = createPlacementRows(1),
    to = growPlacementRows(from, 3)
  const root = (cell?: number) =>
    ({
      ...{ pages: [], world: placementWorld(from, 0), placement: { rows: from, index: 0 } },
      ...(cell !== undefined && { hlod: { cell, layer: 0 } }),
    }) as unknown as ClusterRoot<PageRec>
  const grown = (roots: ClusterRoot<PageRec>[]) =>
    growRowRoots(roots, from, to).map((one) => [one.hlod?.cell, one.placement!.index, one.parked])
  assert.deepEqual(grown([root(4), root(7)]), [
    [4, 1, true],
    [4, 2, true],
    [7, 1, true],
    [7, 2, true],
  ])
  assert.deepEqual(grown([root()]), [
    [undefined, 1, true],
    [undefined, 2, true],
  ])
})

test('the optional columns of the rows grow with them: copied where they exist, every new row unset', () => {
  const from = createPlacementRows(2)
  assert.equal(growPlacementRows(from, 5).tracks, undefined, 'a column no row named stays absent')
  rowColumn(from, 'tracks')[1] = 3
  rowColumn(from, 'drawDistance').set([2, 50], 2)
  rowColumn(from, 'farField')[0] = 1
  seatRootParent(from, 1, { error: 6.5, sphere: [1.25, -2, 3, 40] })
  const to = growPlacementRows(from, 5)
  // Each column holds its stride in values for every row of the buffer, no more.
  const rows = to.capacity
  assert.deepEqual(
    [to.tracks!.length, to.drawDistance!.length, to.farField!.length, to.rootParent!.length],
    [rows, DRAW_DISTANCE_STRIDE * rows, rows, 5 * rows],
  )
  assert.deepEqual(Array.from(to.tracks!), [-1, 3, -1, -1, -1].slice(0, to.capacity), 'unset: -1')
  assert.deepEqual(Array.from(to.drawDistance!.subarray(0, 6)), [0, 0, 2, 50, 0, 0])
  assert.equal(to.farField![0], 1)
  assert.deepEqual(rowRootParent({ rows: to, index: 1 }), {
    error: 6.5,
    sphere: [1.25, -2, 3, 40],
  })
  assert.equal(rowRootParent({ rows: to, index: 4 }), undefined, 'a new row names none')
})

test('a group the running cut has no node for asks for a cut with room, and no root joins in place', async () => {
  let appended = 0
  const refused: string[] = []
  const rt = {
    run: {
      gpuSelection: { growing: false, appendRoots: () => (appended++, true) },
      movedWorlds: {},
    },
    layout: { selectionRoots: [], packedPages: [] },
    gpu: {},
    signal: new AbortController().signal,
    context: { onContentRefused: (what: string) => refused.push(what) },
  } as never as WebgpuPagesRuntime
  askNodeRoom(rt)
  assert.deepEqual([rt.growth?.asked, rt.growth?.starved], [true, true])
  startGrownCut(rt)
  assert.equal(appended, 0, 'the running cut takes none in place')
  assert.ok(rt.growth?.making, 'a cut with room is made')
  assert.equal(rt.growth?.starved, undefined, 'asked once')
  await rt.growth?.making
  assert.equal(
    refused.length,
    1,
    "the cut was attempted over the roots it holds, and the device's refusal told",
  )
})

/** Each making of a cut beside the running one `growth` holds, and whether the cut was ready for
 *  its adoption the moment that making settled, before any later task ran. */
function readyAtSettle(growth: GrowthInFlight) {
  const seen: boolean[] = [],
    makings: Promise<void>[] = []
  let making: Promise<void> | undefined
  Object.defineProperty(growth, 'making', {
    get: () => making,
    set: (next: Promise<void> | undefined) => {
      making = next
      if (next)
        makings.push(next.then(() => void seen.push(!!growth.ready && !growth.ready.inPlace)))
    },
  })
  return { seen, settled: () => Promise.all(makings) }
}

/** `session`'s core shrunk so its rows outgrow it: the frame entry that hears it makes a cut beside
 *  the running one, each making watched (`readyAtSettle`). */
async function madeBeside(session: Awaited<ReturnType<typeof placedSession>>) {
  const { rt, cells, core, io, draw } = session
  const made = readyAtSettle(growing(rt))
  core.scale.set(1e-3, 1e-3, 1e-3)
  await settled(cells, [0, 0, 0], io, noBudget)
  await draw()
  return made
}

/** The labels of the tree's kernels, its leaves' and its refit's (`startTreeKernels`). */
const TREE_KERNELS = new Set([TREE_LEAVES_PASS, TREE_REFIT_PASS])

test('a cut a frame entry makes beside the running one is ready for its adoption the moment it is made, waiting on no compile', async () => {
  const session = await placedSession(5)
  try {
    const made = await madeBeside(session)
    await made.settled()
    assert.ok(made.seen.length > 0, 'a cut made beside it')
    assert.ok(
      made.seen.every((ready) => ready),
      'each ready at once',
    )
  } finally {
    await session.dispose()
  }
})

test('a cut made beside the running one whose tree’s kernels never land is made and ready all the same', async () => {
  // The fixture's device compiles at the call (`BACKEND`), which nothing holds in flight: here it
  // compiles off the thread, as a browser's does (`buildComputePipeline`), and from the session's
  // open on every compile of the tree's kernels stays in flight while the others land.
  const { rt, dispose } = await appendSession(2, (device) => {
    const compile = device.createComputePipeline.bind(device)
    device.createComputePipelineAsync = (descriptor) =>
      TREE_KERNELS.has(descriptor.label ?? '')
        ? new Promise(() => undefined)
        : Promise.resolve(compile(descriptor))
  })
  try {
    // A cut with room for the groups above the roots, asked (`askNodeRoom`): made beside the
    // running one at a grown capacity, its room laid out for a tree (`placementRoom`). A cut of
    // `placedSession` is made without room on its device's small binding, too few for a tree.
    askNodeRoom(rt)
    startGrownCut(rt)
    const making = rt.growth?.making
    assert.ok(making, 'a cut made beside it')
    const late = new Promise<'late'>((resolve) => setTimeout(() => resolve('late'), 2000))
    assert.notEqual(await Promise.race([making, late]), 'late', 'its making waits on none')
    const ready = rt.growth?.ready
    assert.ok(ready && !ready.inPlace, 'ready at once, beside the running one')
    assert.equal(ready.cut.treeFollowed, true, 'a cut whose tree binds them')
  } finally {
    await dispose()
  }
})

test('the kernels of the tree a cut made beside the running one follows are started ahead, of its width, by the frame entries, and none is waited for', () => {
  const device = fakeDevice().device as unknown as GPUDevice
  // No compile lands: the kernels its tree binds stay in flight.
  device.createComputePipelineAsync = () => new Promise(() => undefined)
  const rt = { layout: { selectionRoots: [{}] }, run: {} } as unknown as WebgpuPagesRuntime,
    cut = { treeFollowed: true, treeParented: true } as never as GpuSelection
  growing(rt).ready = { cut, roots: 2 }
  startRootPasses(rt, device)
  const kernels = [leafKernel(true)(device), treeRefitKernel(device, true)]
  assert.deepEqual(
    kernels.map((kernel) => kernel.pending),
    [true, true],
    'its leaves’ and its refit’s, started before its adoption',
  )
  assert.deepEqual(
    heldCompiles(device).filter((label) => TREE_KERNELS.has(label)),
    [],
    'no frame waits for them',
  )
})
