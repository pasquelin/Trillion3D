// A copy of a model's instances carries its random number and fade group in its placement's record
// (`PlacementInfo.random`, `markedDepth`), made from its row: a row whose copy's data changed marks
// its record and draws the image again, though nothing moved; a row written as it was, or carrying
// none, marks nothing. A new scale of the view's distances sends the fade groups' table again
// (`copyFades.ts`), a few words, and makes no record again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { runtime, selectionRoot } from '../gpu/core/transformShear.fixture.ts'
import { createPlacementRows, growPlacementRows, placementWorld } from './rows/rows.ts'
import { seatInstanceData } from '../session/world/models/copySeat.ts'
import { createCopyMoves } from './copyMoves.ts'
import { updateWebgpuPlacements } from './webgpuPlacements.ts'
import { copyFadesOf, uploadPlacementTables } from '../frame/render/placementTables.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { families } from '../session/host/families.ts'
import { fadeGroupOf } from '../session/world/models/copyFades.ts'
import type { ModelInstances } from '../session/world/models/modelInstances.ts'

test('a row whose copy’s data changed marks its record and draws the image again; no other row does', () => {
  const rows = createPlacementRows(1)
  rows.matrices.set(new Matrix4().elements)
  rows.live[0] = 1
  const root = selectionRoot(new Object3D(), [-1, 0, -1, 1, 1, 1], {
    of: () => placementWorld(rows, 0),
  } as never)
  Object.assign(root, { placement: { rows, index: 0 } })
  const { rt, layout, run } = runtime(new Object3D(), [root])
  Object.assign(rt.blendState, { blendGpu: [] })
  Object.assign(rt.vis, { copyMoves: createCopyMoves() })
  rt.lights.mobility.ensure(1, () => root.world.elements)
  const marked: number[] = []
  Object.assign(layout, {
    clusters: { placementInfo: { mark: (rank: number) => marked.push(rank) } },
  })
  const drawn: number[] = []
  run.gate.engineMovedInPlace = (cause: number) => void drawn.push(cause)
  const follow = () => updateWebgpuPlacements(rt, rows, 0, 0)
  follow()
  assert.deepEqual([marked, drawn.length], [[], 0], 'a row of no copy, still')
  seatInstanceData(rows, 0, 0.25, 2)
  follow()
  assert.deepEqual(marked, [0])
  assert.equal(drawn.length, 1, 'drawn again though nothing moved')
  assert.deepEqual(rt.vis.copyMoves.ranks, [0], 'noted for the scene trace’s copy words')
  seatInstanceData(rows, 0, 0.25, 2)
  follow()
  assert.deepEqual([marked, drawn.length], [[0], 1], 'written as it was: nothing')
  seatInstanceData(rows, 0, 0.25, 5)
  follow()
  assert.deepEqual(marked, [0, 0], 'a new fade group: made again')
})

/** A runtime drawing copies or not (`drawsCopies`), copies that fade or not (`fadesCopies`), whose
 *  records the tables follow, its view distance's scale `context`'s; what each flush made whole, and
 *  the records named to its cut. */
function tablesRuntime(drawsCopies: boolean, fadesCopies = drawsCopies) {
  const wholes: boolean[] = [],
    named: unknown[] = []
  const placementInfo = {
    ensure() {},
    capacity: 1,
    outputWords: 0,
    flush: (_device: unknown, _buffer: unknown, _outputs: unknown, whole: boolean) =>
      void wholes.push(whole),
  }
  const context = { cutViewDistanceScale: 1 }
  const rt = {
    vis: { drawsCopies, fadesCopies },
    run: { gpuSelection: { drawCopies: (records: unknown) => void named.push(records) } },
    layout: { selectionRoots: [], clusters: { placementInfo } },
    context,
  } as unknown as WebgpuPagesRuntime
  const sent: number[] = []
  const device = {
    createBuffer: ({ size }: { size: number }) => ({ size }),
    queue: { writeBuffer: (_: unknown, _at: number, data: Uint32Array) => sent.push(data.length) },
  } as unknown as GPUDevice
  const frames = () => {
    for (const scale of [1, 1, 2, 2]) {
      context.cutViewDistanceScale = scale
      uploadPlacementTables(rt, device)
    }
  }
  return { rt, wholes, sent, named, frames }
}

test('a new scale of the view’s distances sends the fade groups again and makes no record again', async () => {
  globalThis.GPUBufferUsage ??= { STORAGE: 128, COPY_DST: 8 } as never
  await families.modelCopies.load()
  fadeGroupOf({ instanceStartCullDistance: 10, maxDrawDistance: 20 } as ModelInstances)
  const { rt, wholes, sent, named, frames } = tablesRuntime(true)
  frames()
  assert.deepEqual(wholes, [true, false, false, false], 'whole once, at the first image')
  assert.equal(sent.length, 2, 'the fade groups sent at the first image and at the new scale')
  // The cut culls a copy at its whole copy's centre from the records, named at each image.
  assert.deepEqual(named, Array(4).fill(rt.vis.placementGpu!.buffer))
})

test('a session whose copies fade none sends the fade groups and names its cut no records: it culls as before copies', async () => {
  globalThis.GPUBufferUsage ??= { STORAGE: 128, COPY_DST: 8 } as never
  await families.modelCopies.load()
  fadeGroupOf({ instanceStartCullDistance: 10, maxDrawDistance: 20 } as ModelInstances)
  const { named, sent, frames } = tablesRuntime(true, false)
  frames()
  assert.equal(sent.length, 2, 'its copies read their numbers: the fade groups sent')
  assert.deepEqual(named, [], 'its cut, its leaves, its casters and its rays cull as before copies')
})

test('a session that draws no copy holds no table of fade groups and sends none, whatever another holds', async () => {
  globalThis.GPUBufferUsage ??= { STORAGE: 128, COPY_DST: 8 } as never
  await families.modelCopies.load()
  fadeGroupOf({ instanceStartCullDistance: 10, maxDrawDistance: 20 } as ModelInstances)
  const { rt, sent, named, frames } = tablesRuntime(false)
  frames()
  assert.deepEqual([sent.length, rt.vis.placementGpu!.fades], [0, undefined])
  assert.deepEqual(named, [], 'its cut named no records: it culls as before copies')
  assert.equal(copyFadesOf(rt), undefined, 'its table none, though the copies’ code arrived')
})

test('a growth keeps the rows whose copy moved; a blended row’s copies write their items at the next image', () => {
  const rows = createPlacementRows(1)
  seatInstanceData(rows, 0, 0.25, 2)
  const grown = growPlacementRows(rows, 8)
  assert.deepEqual([...grown.instanceMoved!], [0], 'still to make its record from')
  grown.blended = true
  const { rt } = runtime(new Object3D(), [])
  Object.assign(rt.blendState, { blendGpu: [], proxiesMoved: false })
  updateWebgpuPlacements(rt, grown, 0, 0)
  assert.deepEqual([rt.blendState.proxiesMoved, grown.instanceMoved!.size], [true, 0])
})
