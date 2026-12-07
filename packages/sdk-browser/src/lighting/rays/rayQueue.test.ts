// The ray query's queue on the kit's device (`createRayQueue`): a cast answers a promise and does
// nothing on the caller's path — no command, no staging, no wait —; every ray cast in one tick is
// traced by one dispatch, in one command buffer, after the deformation index; the hits come back
// through a mapping no caller awaits, and no queue fence is ever asked; the trace binds the cut's
// nodes, frame words, worlds and placement tree as the culling's record tables, at its bindings,
// beside three storage buffers whatever the world's size.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { FakeDeviceOptions } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import type { ComputeBind } from '../../../../../tests/kit/fakeDevice/fakeCompute.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { VIS_TRIANGLE_BITS } from '../../visibility/visWords.ts'
import { RAY_PARAMS } from './deformIndexWgsl.ts'
import { HIT_FOUND, RAY_HIT, RAY_RECORD } from './rayRecord.ts'
import { rayFilterRanks } from './rayFilter.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createRayQueue } from './rayQueue.ts'
import { dagBindingOf } from '../../geometry/dag/shader/bindings.fixture.ts'

/** A session's tables on the kit's device, as the queue reads them: `placements` placements, two
 *  rows, the cut's record tables one texel each; `kernel`, a test's double of a kernel. */
function rig(
  placements = 1,
  {
    kernel,
    selectionRoots = [],
    context = {},
  }: Pick<FakeDeviceOptions, 'kernel'> & { selectionRoots?: unknown[]; context?: object } = {},
) {
  const gpu = fakeDevice({ kernel, deferred: true })
  const buffer = (label: string) =>
    gpu.device.createBuffer({
      label,
      size: 4096,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    })
  // The culling's record tables, read where they lie.
  const view = (label: string, format: GPUTextureFormat) =>
    gpu.device
      .createTexture({ label, size: [1, 1, 1], format, usage: GPUTextureUsage.TEXTURE_BINDING })
      .createView({ dimension: '2d-array' })
  const tables = {
    views: {
      nodes: view('nodes', 'rgba32uint'),
      frames: view('frames', 'r32uint'),
      worlds: view('worlds', 'rgba32uint'),
      tree: view('tree', 'r32uint'),
    },
    treeRoot: NO_INDEX,
    placements,
    cutLinks: [],
    shares: [],
    recordShift: new Uint32Array(placements),
    recordCount: 1,
  }
  const rt = {
    run: {
      lost: false,
      gpuSelection: { cutTables: () => tables, visible: buffer('visible'), visibleCap: 2 },
    },
    gpu: { cache: { buffer: buffer('pool') } },
    vis: { pageTable: buffer('pages'), concatPos: buffer('positions'), zeroRows: buffer('zero') },
    layout: {
      clusters: { offsetOf: () => -1 },
      selectionRoots,
      rootIndex: { revision: 0 },
      packedPages: [],
      recordOf: () => undefined,
    },
    blendState: {},
    context,
  } as unknown as WebgpuPagesRuntime
  return { gpu, queue: createRayQueue(rt, gpu.device) }
}

const ray = (x: number) => new Ray(new Vector3(x, 0, 5), new Vector3(0, 0, -1))

/** The roots a filter is resolved over, as the session's layout holds them. */
const layoutOf = (selectionRoots: unknown[]) =>
  ({ selectionRoots, rootIndex: { revision: 0 } }) as unknown as Parameters<
    typeof rayFilterRanks
  >[0]
const landed = () => new Promise((settled) => setTimeout(settled, 0))

test('a cast answers a promise and leaves the caller at once: no command, no staging, no wait', async () => {
  const { gpu, queue } = rig()
  const submits = gpu.submits.length,
    buffers = gpu.buffers.length
  const answer = queue.cast(ray(0))
  assert.ok(answer instanceof Promise)
  assert.equal(gpu.submits.length, submits, 'nothing submitted on the caller’s path')
  assert.equal(gpu.buffers.length, buffers, 'no staging made on the caller’s path')
  assert.equal(await answer, null, 'a hit record the GPU left empty answers none')
  assert.equal(gpu.fences(), 0, 'no queue fence asked')
  queue.dispose()
})

test('every ray of a tick is traced by one dispatch, after the row index, in one command buffer', async () => {
  const { gpu, queue } = rig()
  const answers = [queue.cast(ray(0)), queue.cast(ray(1)), queue.cast(ray(2))]
  assert.deepEqual(await Promise.all(answers), [null, null, null])
  const entries = gpu.dispatches.map(({ entryPoint }) => entryPoint)
  assert.deepEqual(entries, ['indexDeformed', 'traceRays'], 'one index, one trace, for three rays')
  assert.equal(gpu.submits.length, 1, 'one command buffer')
  assert.equal(gpu.fences(), 0)
  queue.dispose()
})

test('a filter that lists no object answers none at once, and a dispose answers what is queued', async () => {
  const { gpu, queue } = rig()
  assert.equal(await queue.cast(ray(0), { objects: [] }), null)
  const queued = queue.cast(ray(0))
  queue.dispose()
  assert.equal(await queued, null)
  await landed()
  assert.equal(gpu.submits.length, 0, 'nothing traced for a disposed queue')
})

test("a world of any size is traced by one dispatch, its tables at the culling's bindings", async () => {
  const { gpu, queue } = rig(40_000)
  assert.equal(await queue.cast(ray(0)), null)
  const traces = gpu.dispatches.filter(({ entryPoint }) => entryPoint === 'traceRays')
  assert.equal(traces.length, 1, 'one dispatch whatever the placements')
  // A view names its texture (`tests/kit/fakeDevice/fakeResources.ts`), a binding its buffer.
  const labelOf = (entry: GPUBindGroupEntry) =>
    (entry.resource as { texture?: { label?: string } }).texture?.label ??
    (entry.resource as Partial<GPUBufferBinding>).buffer?.label
  const tables = gpu.bindGroups.find((group) =>
    [...group.entries].some((e) => labelOf(e) === 'nodes'),
  )!
  const culling = dagBindingOf()
  assert.deepEqual(
    Object.fromEntries([...tables.entries].map((e) => [labelOf(e), e.binding])),
    { nodes: culling.nodes, frames: culling.frames, worlds: culling.worlds, tree: culling.tree },
    "the four record tables, each at the culling's binding",
  )
  // The trace's own group: its uniform, then its four storage buffers — the answers, the indices, the positions and the placements,
  // whose coplanar layers the walk lifts its distances by (`rqLift`).
  assert.equal([...gpu.bindGroups.at(-1)!.entries].length, 5)
  queue.dispose()
})

/** The trace's double: ray 0 meets triangle 1 of page 0 of placement 0, 8 along, facing +z — the
 *  words the shipped kernel writes at the ray's rank (`rqAnswer`). */
const traceDouble = (entry: string, bind: unknown) => {
  if (entry !== 'traceRays') return undefined
  return () => {
    const data = (binding: number) =>
      (bind as ComputeBind).entries.find((e) => e.binding === binding)!.resource.buffer.data
    const params = data(0),
      query = data(1)
    const words = new Uint32Array(query.buffer, query.byteOffset, query.byteLength / 4),
      floats = new Float32Array(query.buffer, query.byteOffset, query.byteLength / 4)
    const at = new Uint32Array(params.buffer, params.byteOffset, RAY_PARAMS.words)[
      RAY_PARAMS.at.hitWord
    ]
    words[at + RAY_HIT.at.flags] = HIT_FOUND
    words[at + RAY_HIT.at.placement] = 0
    words[at + RAY_HIT.at.page] = 0
    words[at + RAY_HIT.at.triangle] = 1
    floats.set([0, 0, 1], at + RAY_HIT.at.normal)
    floats[at + RAY_HIT.at.distance] = 8
  }
}

test('a cast hands the trace how near a line it meets one, the cone a pointer’s pixels open, and the view its sprites face', async () => {
  const seen: number[] = []
  const reading = (entry: string, bind: unknown) => {
    if (entry !== 'traceRays') return undefined
    return () => {
      const data = (binding: number) =>
        (bind as ComputeBind).entries.find((e) => e.binding === binding)!.resource.buffer.data
      const [params, query] = [data(0), data(1)]
      const floats = new Float32Array(query.buffer, query.byteOffset, query.byteLength / 4)
      const at = new Uint32Array(params.buffer, params.byteOffset, 4)[RAY_PARAMS.at.rayWord]!
      seen.push(floats[at + RAY_RECORD.at.lineReach]!, floats[at + RAY_RECORD.at.lineSlope]!)
      seen.push(floats[at + RAY_RECORD.at.facing]!, floats[at + RAY_RECORD.at.facing + 5]!)
    }
  }
  const { queue } = rig(1, { kernel: reading })
  const facing = [2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  await queue.cast(ray(0), undefined, { lineReach: 0.5, lineSlope: 0.25, facing })
  assert.deepEqual(seen, [0.5, 0.25, 2, 3], 'and the view its sprites face')
  queue.dispose()
})

test('a cast answers the mesh whose instance row places the placement the trace met', async () => {
  // A world's batch and a loaded model's meshes are placed by rows: the root's pages name no node,
  // its row's owner is the mesh (`rootSource`) — the one a hit names and a filter lists.
  const mesh = new Object3D()
  const root = { pages: [], placement: { rows: { sources: [mesh] }, index: 0 } }
  const { queue } = rig(1, { kernel: traceDouble, selectionRoots: [root] })
  const hit = await queue.cast(ray(0))
  assert.ok(hit, 'the hit the trace wrote')
  assert.equal(hit.object, mesh)
  assert.equal(hit.distance, 8)
  assert.deepEqual(hit.point.toArray(), [0, 0, -3])
  assert.deepEqual(hit.normal.toArray(), [0, 0, 1])
  assert.equal(hit.face, 1, `page 0, triangle 1 (${VIS_TRIANGLE_BITS} bits a page)`)
  assert.deepEqual(rayFilterRanks(layoutOf([root]), { objects: [mesh] }), {
    ranks: [0],
    include: true,
  })
  queue.dispose()
})

test('a batch over the same buffers binds the groups the last one made: none made again', async () => {
  const { gpu, queue } = rig()
  assert.equal(await queue.cast(ray(0)), null)
  const made = gpu.bindGroups.length
  assert.equal(made, 3, 'the index, the tables and the trace')
  assert.equal(await queue.cast(ray(1)), null)
  assert.equal(gpu.dispatches.length, 4, 'the second batch traced')
  assert.equal(gpu.bindGroups.length, made, 'its three groups held')
  queue.dispose()
})

test('a batch the device refuses answers none, never the hits an older batch left in its staging', async () => {
  const mesh = new Object3D()
  const root = { pages: [], placement: { rows: { sources: [mesh] }, index: 0 } }
  const { gpu, queue } = rig(1, { kernel: traceDouble, selectionRoots: [root] })
  assert.ok(await queue.cast(ray(0)), 'the first batch lands its hit in a staging buffer')
  // The next batch's command buffer is refused: its copy never ran, its staging holds the old hit.
  const pop = gpu.device.popErrorScope.bind(gpu.device)
  gpu.device.popErrorScope = async () => (await pop(), { message: 'refused' } as GPUError)
  assert.equal(await queue.cast(ray(0)), null, 'a refused batch answers no hit')
  queue.dispose()
})

test('a hit names the placement its row draws: a loaded model’s row its rank, a partition’s row its cells’ (`RowCell.instance`, `source`)', async () => {
  const mesh = new Object3D(),
    cell = new Object3D()
  // A loaded model's mesh at its second placement's row; a partition's host mesh, drawn by its
  // pages, at a row its second placement's cells placed.
  const model = { pages: [], placement: { rows: { sources: [mesh, mesh] }, index: 1 } }
  const cells = [{ cell: 0, node: 0, instance: 1, hlod: 0, proxy: false, source: 3 }]
  const partition = {
    pages: [{ drawSource: { node: cell } }],
    placement: { rows: { cells }, index: 0 },
  }
  // An HLOD actor's row places no source node: the cell's row says none (-1).
  const actors = [{ cell: -1, node: 0, instance: 1, hlod: 0, proxy: true, actor: 0 }]
  const actor = {
    pages: [{ drawSource: { node: cell } }],
    placement: { rows: { cells: actors }, index: 0 },
  }
  // The HLOD cell each lies in and the level it draws as: none for a model's row, the object
  // itself (-1) in HLOD 0 cell 0 for the partition's, cell 0's HLOD 0 actor (0) for the actor's.
  for (const [root, object, source, hlod] of [
    [model, mesh, undefined, undefined],
    [partition, cell, 3, { cell: 0, level: -1 }],
    [actor, cell, -1, { cell: 0, level: 0 }],
  ] as const) {
    const { queue } = rig(1, { kernel: traceDouble, selectionRoots: [root] })
    const hit = await queue.cast(ray(0))
    assert.equal(hit?.object, object, 'the node as the engine holds it: nothing built')
    assert.equal(hit?.placement, 1)
    assert.equal(hit?.source, source, 'the source node a cell’s row places, none for a model’s')
    assert.deepEqual(hit?.hlod, hlod, 'the HLOD cell it lies in and the level it draws as')
    queue.dispose()
  }
  // A world actor's page: its chain cell, at its actor's level — HLOD 3 of a cell of HLOD 2
  // actors —, as the HLOD view paints it.
  const world = {
    pages: [{ drawSource: { node: cell }, hlodLayer: 3 }],
    placement: { rows: { sources: [cell] }, index: 0 },
    packedBase: 0,
    hlod: { cells: Int32Array.of(4), layer: Uint8Array.of(0, 0, 0, 0, 2) },
  }
  const { queue } = rig(1, { kernel: traceDouble, selectionRoots: [world] })
  assert.deepEqual((await queue.cast(ray(0)))?.hlod, { cell: 4, level: 3 })
  queue.dispose()
})

test('a cast names a loaded model its filter holds as the world lends it (`EngineContext.placedTargets`)', async () => {
  // The page's group holds a model whose row draws the graph its placements share: alone, the
  // group names no root and the cast answers none at once; lent, it names the graph's row.
  const graph = new Object3D(),
    mesh = new Object3D(),
    actor = new Object3D()
  graph.add(mesh)
  const root = { pages: [], placement: { rows: { sources: [mesh] }, index: 0 } }
  const placedTargets = {
    of: (nodes: readonly Object3D[]) =>
      nodes.includes(actor) ? [...nodes, { graph, placement: 0 }] : nodes,
    revision: 0,
  }
  for (const [context, traced] of [
    [{}, 0],
    [{ placedTargets }, 1],
  ] as const) {
    const { gpu, queue } = rig(1, { selectionRoots: [root], context })
    await queue.cast(ray(0), { objects: [actor] })
    const traces = gpu.dispatches.filter(({ entryPoint }) => entryPoint === 'traceRays')
    assert.equal(traces.length, traced)
    queue.dispose()
  }
})
