import { ceilDiv, nextPow2 } from '../../../../math/src/scalar/integers.ts'
import { RAY_TRACING_NODE_BYTES } from '../../../../sdk-core/src/contracts/rayTracingAbi.ts'
import { startedComputeStagesOver } from '../../gpu/core/computeStages.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'
import { groupWidth, WORKGROUP_THREADS } from '../../gpu/dispatch/grid.ts'
import type { LandingGate } from '../../lighting/deferred/compileLedger.ts'
import {
  posedVertices,
  type PosedInto,
  type PosedMesh,
  type PosedTree,
} from '../../lighting/rays/sceneTrace/poseSource.ts'
import { uniformSlots } from '../../session/memory/pools.ts'
import {
  TRACED_JOB_WORDS,
  TRACED_MESH_BINDING,
  TRACED_MESH_ENTRY,
  TRACED_MESH_WGSL,
  tracedMeshLayoutEntries,
} from './tracedMeshesWgsl.ts'

/**
 * THE PASS THAT POSES THE MESHES THE RAYS MEET (#1867, `tracedMeshesWgsl.ts`): the scene trace asks it, once a placement of the scene deforms a
 * run-time tree, to write the posed meshes of the placements whose pose changed, on the encoder of the image, before any ray is cast
 * (`SceneTrace.copyPoses`): the rays of an image meet that image's poses. Its cost is the vertices and the nodes of what moved, once an
 * image however many rays; a pose that stands costs nothing. Its kernels compile off the frame from the first ask on: until they land
 * the placements are met at rest (`imagePoses.ts`).
 */

const TRACED_MESH_PASS = 'Trillion3D scene trace posing'

const kernels = oncePerDevice((device: GPUDevice) => {
  const layout = device.createBindGroupLayout({ entries: tracedMeshLayoutEntries() })
  const stages = startedComputeStagesOver(device, TRACED_MESH_PASS, [layout], TRACED_MESH_WGSL, [
    TRACED_MESH_ENTRY.vertices,
    TRACED_MESH_ENTRY.boxes,
  ])
  return { layout, stages }
})

const NODE_WORDS = RAY_TRACING_NODE_BYTES / 4
const NODE_MASK_SHIFT = 24
/** Each tree's depths, from the root's: the first node of each, then where the last one ends; the nodes lie breadth first. */
const depthsHeld = new WeakMap<Uint32Array, readonly number[]>()
/** @internal Read by tracedMeshes.test.ts. */
export function depthsOf(nodes: Uint32Array) {
  let depths = depthsHeld.get(nodes) as number[] | undefined
  if (depths) return depths
  depths = [0, 1]
  for (let from = 0, end = 1; ;) {
    let children = 0
    for (let node = from; node < end; node++)
      for (let mask = nodes[node * NODE_WORDS + 3] >>> NODE_MASK_SHIFT; mask; mask &= mask - 1)
        children++
    if (!children) break
    from = end
    depths.push((end += children))
  }
  depthsHeld.set(nodes, depths)
  return depths
}

/** The jobs of a tree, their placement left zero: those of its vertices, then those of each depth of its nodes, from the root's. */
type TreeJobs = { readonly vertices: Uint32Array; readonly depths: readonly Uint32Array[] }
const treeJobsHeld = new WeakMap<PosedTree, TreeJobs>()

/** The jobs of the vertices or nodes from `from` to `end`, a workgroup's each. */
function jobsBetween(from: number, end: number) {
  const jobs = new Uint32Array(ceilDiv(end - from, WORKGROUP_THREADS) * TRACED_JOB_WORDS)
  for (let at = from, w = 0; at < end; at += WORKGROUP_THREADS, w += TRACED_JOB_WORDS) {
    jobs[w + 1] = at
    jobs[w + 2] = Math.min(end - at, WORKGROUP_THREADS)
  }
  return jobs
}

function treeJobsOf(tree: PosedTree) {
  let own = treeJobsHeld.get(tree)
  if (own) return own
  const depths = depthsOf(tree.nodes)
  own = {
    vertices: jobsBetween(0, posedVertices(tree)),
    depths: depths.slice(1).map((end, d) => jobsBetween(depths[d], end)),
  }
  treeJobsHeld.set(tree, own)
  return own
}

type JobRange = { readonly first: number; readonly count: number; readonly vertices: boolean }

/** What the pass runs for `posed`: the jobs, a workgroup's each, laid in `room` where it holds them, their words, and the ranges of
 *  them each dispatch takes, the vertices first, then the nodes of each depth, the deepest first; no range longer than `most`
 *  workgroups. A tree's own are made once: a crowd whose movers change copies them.
 *  @internal Read by tracedMeshes.test.ts. */
export function tracedJobs(
  posed: readonly PosedMesh[],
  most: number,
  room = new Uint32Array(0),
): { jobs: Uint32Array<ArrayBuffer>; words: number; ranges: JobRange[] } {
  const own = posed.map(({ tree }) => treeJobsOf(tree))
  let words = 0,
    deepest = 0
  for (const { vertices, depths } of own) {
    words += vertices.length
    for (const depth of depths) words += depth.length
    deepest = Math.max(deepest, depths.length)
  }
  const jobs = words > room.length ? new Uint32Array(nextPow2(words)) : room,
    ranges: JobRange[] = []
  let at = 0
  const lay = (listOf: (own: TreeJobs) => Uint32Array | undefined, vertices: boolean) => {
    let first = at / TRACED_JOB_WORDS
    own.forEach((tree, k) => {
      const list = listOf(tree)
      if (!list) return
      jobs.set(list, at)
      for (const end = at + list.length; at < end; at += TRACED_JOB_WORDS) jobs[at] = posed[k].rank
    })
    for (const end = at / TRACED_JOB_WORDS; first < end; first += most)
      ranges.push({ first, count: Math.min(end - first, most), vertices })
  }
  lay(({ vertices }) => vertices, true)
  for (let d = deepest - 1; d >= 0; d--) lay(({ depths }) => depths[d], false)
  return { jobs, words, ranges }
}

/** The jobs of one scene trace, held over its table: what they were laid for, their words, their buffers — made again only where they
 *  are too small, so that a crowd whose movers change makes none —, and the pass they were last run by. */
type HeldJobs = {
  posed: readonly PosedMesh[]
  words: Uint32Array<ArrayBuffer>
  ranges: readonly JobRange[]
  jobs: GPUBuffer
  slots: GPUBuffer
  group: GPUBindGroup
  run: number
}

/** The passes a trace's jobs are kept for past their last one: a trace made again leaves its table's behind. */
const JOBS_KEPT = 64

const samePosed = (a: readonly PosedMesh[], b: readonly PosedMesh[]) =>
  a.length === b.length && a.every(({ rank, tree }, k) => rank === b[k].rank && tree === b[k].tree)

/** The buffers of `bytes` bytes of jobs and `slotBytes` of dispatches over one trace's own, and their group. */
function jobBuffers(
  device: GPUDevice,
  { params, geometry, table }: PosedInto,
  bytes: number,
  slotBytes: number,
) {
  const jobs = device.createBuffer({
    label: 'Trillion3D traced mesh jobs',
    size: nextPow2(Math.max(bytes, 16)),
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const slots = uniformBuffer(device, 'Trillion3D traced mesh dispatches', nextPow2(slotBytes)),
    at = TRACED_MESH_BINDING
  const group = device.createBindGroup({
    layout: kernels(device).layout,
    entries: [
      { binding: at.params, resource: { buffer: params } },
      { binding: at.geometry, resource: { buffer: geometry } },
      { binding: at.table, resource: { buffer: table } },
      { binding: at.jobs, resource: { buffer: jobs } },
      { binding: at.slot, resource: { buffer: slots, size: 16 } },
    ],
  })
  return { jobs, slots, group }
}

/** The jobs of `posed` over the buffers `into`, laid at the pass `run` in what `last` holds where that is large enough. As the poses
 *  they follow, they are written once an image: a pose written is posed once (`posesWriter`). */
function jobsOf(
  device: GPUDevice,
  posed: readonly PosedMesh[],
  into: PosedInto,
  run: number,
  last?: HeldJobs,
): HeldJobs {
  const { jobs, words, ranges } = tracedJobs(posed, groupWidth(device.limits), last?.words)
  const slot = uniformSlots(device.limits, Math.max(ranges.length, 1), 4)
  const fits = last && last.jobs.size >= words * 4 && last.slots.size >= slot.bytes
  const buffers = fits ? last : jobBuffers(device, into, words * 4, slot.bytes)
  if (last && !fits) giveBack(device, last)
  device.queue.writeBuffer(buffers.jobs, 0, jobs, 0, words)
  const firsts = new Uint32Array(slot.bytes / 4)
  ranges.forEach(({ first }, k) => (firsts[k * slot.strideWords] = first))
  device.queue.writeBuffer(buffers.slots, 0, firsts)
  const { slots, group } = buffers
  return { posed, words: jobs, ranges, jobs: buffers.jobs, slots, group, run }
}

function giveBack(device: GPUDevice, { jobs, slots }: HeldJobs) {
  retire(device, jobs)
  retire(device, slots)
}

/** The pass over a device, its jobs kept a scene trace: a crowd that moves whole at each image makes them once. */
export function createTracedMeshes(device: GPUDevice) {
  const held = new Map<GPUBuffer, HeldJobs>()
  let runs = 0
  return {
    /** Whether the kernels run: their compile starts at the first ask, and their landing tells `gate`. */
    ready: (gate: LandingGate) => kernels(device).stages.swapped(gate),
    /** Writes on `encoder` the posed meshes of `posed` into the scene trace's table, from the poses it holds. */
    encode(encoder: GPUCommandEncoder, into: PosedInto, posed: readonly PosedMesh[]) {
      const { stages } = kernels(device)
      runs++
      let own = held.get(into.table)
      if (!own || !samePosed(own.posed, posed))
        held.set(into.table, (own = jobsOf(device, posed, into, runs, own)))
      own.run = runs
      for (const [table, jobs] of held)
        if (runs - jobs.run > JOBS_KEPT) {
          giveBack(device, jobs)
          held.delete(table)
        }
      const { stride } = uniformSlots(device.limits, 1, 4)
      const pass = encoder.beginComputePass({ label: TRACED_MESH_PASS })
      own.ranges.forEach(({ count, vertices }, k) => {
        pass.setPipeline(
          stages.pipelineOf(vertices ? TRACED_MESH_ENTRY.vertices : TRACED_MESH_ENTRY.boxes),
        )
        pass.setBindGroup(0, own.group, [k * stride])
        pass.dispatchWorkgroups(count)
      })
      pass.end()
    },
    /** The bytes its buffers hold. */
    get bytes() {
      let bytes = 0
      for (const { jobs, slots } of held.values()) bytes += jobs.size + slots.size
      return bytes
    },
    dispose() {
      for (const jobs of held.values()) giveBack(device, jobs)
      held.clear()
    },
  }
}
