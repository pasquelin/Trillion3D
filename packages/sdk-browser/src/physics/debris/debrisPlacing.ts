import { packDoubles } from '../../../../math/src/float/splitDouble.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { autoKernel } from '../../gpu/core/computeStages.ts'
import { sizedBuffer } from '../../gpu/core/sizedBuffer.ts'
import type { ParentWrite } from '../../placement/compose/gpuParents.ts'
import { DEBRIS_PLACE_PARAMS, DEBRIS_PLACE_THREADS, DEBRIS_PLACE_WGSL } from './debrisWgsl.ts'

const LABEL = 'Trillion3D debris places'
const kernel = autoKernel(LABEL, DEBRIS_PLACE_WGSL, 'placeDebris')

/** A flying body as it is drawn: its record in the driver's, and the parent its row follows. */
export type Drawn = { readonly record: number; readonly parent: object }

/** The record and the parent's slot of each of `drawn` the composition holds, into `pairs`; how many. */
function pairUp(pairs: Uint32Array, drawn: readonly Drawn[], slotOf: Parameters<ParentWrite>[2]) {
  let count = 0
  for (const { record, parent } of drawn) {
    const slot = slotOf(parent)
    if (slot === undefined) continue
    pairs[2 * count] = record
    pairs[2 * count + 1] = slot
    count++
  }
  return count
}

/**
 * Where flying debris are drawn, written on the GPU from the driver's `records` with no read of them
 * (`debrisWgsl.ts`). `at` says what the next image draws; `write` encodes it, as the composition asks
 * (`ParentWrite`): again as it stands, whenever a parent of its own moved. `ready` settles once the
 * kernel is compiled.
 */
export function createDebrisPlacing(device: GPUDevice, records: GPUBuffer) {
  const params = device.createBuffer({
    label: `${LABEL} params`,
    size: DEBRIS_PLACE_PARAMS,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const words = new Uint32Array(DEBRIS_PLACE_PARAMS / 4),
    floats = new Float32Array(words.buffer),
    origin = new Uint32Array(6)
  let drawn: readonly Drawn[] = [],
    pairs = new Uint32Array(16),
    list: GPUBuffer | undefined,
    bound: { group: GPUBindGroup; list: GPUBuffer; parents: GPUBuffer } | undefined
  const groupOf = (pipeline: GPUComputePipeline, parents: GPUBuffer, flying: GPUBuffer) => {
    if (bound?.parents === parents && bound.list === flying) return bound.group
    const group = device.createBindGroup({
      label: LABEL,
      layout: pipeline.getBindGroupLayout(0),
      entries: [params, records, flying, parents].map((buffer, binding) => ({
        ...{ binding, resource: { buffer } },
      })),
    })
    bound = { group, list: flying, parents }
    return group
  }
  const write: ParentWrite = (open, parents, slotOf) => {
    const pipeline = kernel(device).get()
    if (!pipeline) return false
    pairs = resized(pairs, 2 * drawn.length)
    const count = pairUp(pairs, drawn, slotOf)
    if (!count) return false
    const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    list = sizedBuffer(device, list, 8 * count, usage, `${LABEL} list`)
    device.queue.writeBuffer(list, 0, pairs, 0, 2 * count)
    words[0] = count
    device.queue.writeBuffer(params, 0, words)
    open.pass.setPipeline(pipeline)
    open.pass.setBindGroup(0, groupOf(pipeline, parents, list))
    open.pass.dispatchWorkgroups(ceilDiv(count, DEBRIS_PLACE_THREADS))
    return true
  }
  return {
    ready: kernel(device).prepare(),
    write,
    /** The next image draws `bodies` at the fraction `t` of a step, their records from `origin`. */
    at(bodies: readonly Drawn[], from: readonly number[], t: number) {
      drawn = bodies
      floats[1] = t
      packDoubles(origin, 0, from, 0, 3)
      for (let a = 0; a < 3; a++) words.set(origin.subarray(2 * a, 2 * a + 2), 4 + 4 * a)
    },
    dispose() {
      params.destroy()
      list?.destroy()
    },
  }
}
