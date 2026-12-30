import { nextPow2 } from '../../../../math/src/scalar/integers.ts'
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

/** What the pass runs for `posed`: the jobs, a workgroup's each, and the ranges of them each dispatch takes, the vertices of every mesh first,
 *  then the nodes of each depth, the deepest first; no range longer than `most` workgroups.
 *  @internal Read by tracedMeshes.test.ts. */
export function tracedJobs(posed: readonly PosedMesh[], most: number) {
  const jobs: number[] = [],
    ranges: { first: number; count: number; vertices: boolean }[] = []
  let first = 0
  const add = (rank: number, from: number, end: number) => {
    for (let at = from; at < end; at += WORKGROUP_THREADS)
      jobs.push(rank, at, Math.min(end - at, WORKGROUP_THREADS), 0)
  }
  const close = (vertices: boolean) => {
    const end = jobs.length / TRACED_JOB_WORDS
    for (; first < end; first += most)
      ranges.push({ first, count: Math.min(end - first, most), vertices })
    first = end
  }
  for (const { rank, tree } of posed) add(rank, 0, posedVertices(tree))
  close(true)
  const depths = posed.map(({ tree }) => depthsOf(tree.nodes))
  for (let d = depths.reduce((most, own) => Math.max(most, own.length), 0) - 2; d >= 0; d--) {
    posed.forEach(({ rank }, k) => {
      if (d < depths[k].length - 1) add(rank, depths[k][d], depths[k][d + 1])
    })
    close(false)
  }
  return { jobs, ranges }
}

/** The jobs of one scene trace, held over its table: what they were made for, their buffers, and the pass they were last run by. */
type HeldJobs = {
  posed: readonly PosedMesh[]
  ranges: ReturnType<typeof tracedJobs>['ranges']
  jobs: GPUBuffer
  slots: GPUBuffer
  group: GPUBindGroup
  run: number
}

/** The passes a trace's jobs are kept for past their last one: a trace made again leaves its table's behind. */
const JOBS_KEPT = 64

const samePosed = (a: readonly PosedMesh[], b: readonly PosedMesh[]) =>
  a.length === b.length && a.every(({ rank, tree }, k) => rank === b[k].rank && tree === b[k].tree)

/** The jobs of `posed` over the buffers of one trace, made at the pass `run`. */
function jobsOf(
  device: GPUDevice,
  posed: readonly PosedMesh[],
  { params, geometry, table }: PosedInto,
  run: number,
): HeldJobs {
  const { jobs, ranges } = tracedJobs(posed, groupWidth(device.limits))
  const words = new Uint32Array(jobs),
    slot = uniformSlots(device.limits, Math.max(ranges.length, 1), 4)
  const jobsBuffer = device.createBuffer({
    label: 'Trillion3D traced mesh jobs',
    size: nextPow2(Math.max(words.byteLength, 16)),
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  device.queue.writeBuffer(jobsBuffer, 0, words)
  const slots = uniformBuffer(device, 'Trillion3D traced mesh dispatches', slot.bytes)
  const firsts = new Uint32Array(slot.bytes / 4)
  ranges.forEach(({ first }, k) => (firsts[k * slot.strideWords] = first))
  device.queue.writeBuffer(slots, 0, firsts)
  const { layout } = kernels(device),
    at = TRACED_MESH_BINDING
  const group = device.createBindGroup({
    layout,
    entries: [
      { binding: at.params, resource: { buffer: params } },
      { binding: at.geometry, resource: { buffer: geometry } },
      { binding: at.table, resource: { buffer: table } },
      { binding: at.jobs, resource: { buffer: jobsBuffer } },
      { binding: at.slot, resource: { buffer: slots, size: 16 } },
    ],
  })
  return { posed, ranges, jobs: jobsBuffer, slots, group, run }
}

/** The pass over a device, its jobs kept a scene trace: a crowd that moves whole at each image makes them once. */
export function createTracedMeshes(device: GPUDevice) {
  const held = new Map<GPUBuffer, HeldJobs>()
  let runs = 0
  const drop = (table: GPUBuffer, { jobs, slots }: HeldJobs) => {
    retire(device, jobs)
    retire(device, slots)
    held.delete(table)
  }
  return {
    /** Whether the kernels run: their compile starts at the first ask, and their landing tells `gate`. */
    ready: (gate: LandingGate) => kernels(device).stages.swapped(gate),
    /** Writes on `encoder` the posed meshes of `posed` into the scene trace's table, from the poses it holds. */
    encode(encoder: GPUCommandEncoder, into: PosedInto, posed: readonly PosedMesh[]) {
      const { stages } = kernels(device)
      runs++
      let own = held.get(into.table)
      if (!own || !samePosed(own.posed, posed)) {
        if (own) drop(into.table, own)
        held.set(into.table, (own = jobsOf(device, posed, into, runs)))
      }
      own.run = runs
      for (const [table, jobs] of held) if (runs - jobs.run > JOBS_KEPT) drop(table, jobs)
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
      for (const [table, jobs] of held) drop(table, jobs)
    },
  }
}
