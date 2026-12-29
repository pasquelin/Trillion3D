import { CUBE_FACES } from '../sky/read/engine.ts'
import type { CaptureHeld } from './schedule.ts'
import { SEEN_SIDE, seenFromFolded, type Seen } from './seen.ts'
import type { CubeCapturePipelines } from './pipelines.ts'
import type { CaptureTargets } from './targets.ts'

/**
 * THE READ-BACK OF WHAT A CAPTURE SAW (`seen.ts`): the scratch distances of a capture made whole
 * folded on the GPU beside its finish (`seenWgsl.ts`), the six faces' blocks copied into the small
 * buffer of its layer, which the CPU maps once the device is done with it — no image waits for it,
 * 6 KB a capture. A layer's buffer is mapped once at a time: a capture made again while its last
 * read-back is in flight reads none, its reach standing in for its sight (`reach.ts`) until the next.
 */

/** The bytes of a sight's blocks. */
const SEEN_BYTES = CUBE_FACES * SEEN_SIDE * SEEN_SIDE * 4

/** The small buffers the CPU maps, one a layer, and the layers whose buffer is mapped. */
export interface SeenReads {
  readonly buffers: Map<number, GPUBuffer>
  readonly mapping: Set<number>
}

/** The buffer the GPU folds what a capture saw into (`seenWgsl.ts`), and the group of the fold over
 *  the scratch distances `scratch`. */
export function createSeenFold(device: GPUDevice, own: CubeCapturePipelines, scratch: GPUTexture) {
  const buffer = device.createBuffer({
    label: 'Trillion3D cube capture seen fold',
    size: SEEN_BYTES,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  })
  const group = device.createBindGroup({
    layout: own.layouts.seen,
    entries: [
      { binding: 0, resource: scratch.createView({ dimension: '2d-array' }) },
      { binding: 1, resource: { buffer } },
    ],
  })
  return { buffer, group }
}

/** No buffer yet. */
export const noSeenReads = (): SeenReads => ({ buffers: new Map(), mapping: new Set() })

/** Encodes the fold of the scratch distances of `t` and its copy into the buffer of layer `layer`:
 *  that buffer, none where it is still mapped or the fold's program is not there. */
export function encodeSeenRead(
  device: GPUDevice,
  own: CubeCapturePipelines,
  encoder: GPUCommandEncoder,
  t: CaptureTargets,
  reads: SeenReads,
  layer: number,
) {
  const pipeline = own.seen.get()
  if (!pipeline || reads.mapping.has(layer)) return undefined
  let buffer = reads.buffers.get(layer)
  if (!buffer)
    reads.buffers.set(
      layer,
      (buffer = device.createBuffer({
        label: 'Trillion3D cube capture seen distances',
        size: SEEN_BYTES,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      })),
    )
  const pass = encoder.beginComputePass({ label: 'Trillion3D cube capture seen' })
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, t.groups.seen)
  pass.dispatchWorkgroups(1, 1, CUBE_FACES)
  pass.end()
  encoder.copyBufferToBuffer(t.seenFold, 0, buffer, 0, SEEN_BYTES)
  return buffer
}

/** The buffer of layer `layer`, written for the capture held as `at` seen from `eye`, mapped once the
 *  device is done: its sight handed to `landed` where no later read-back of it was asked since and it
 *  is still held (`held`); the buffer unmapped and free again whatever happens. Returns the read,
 *  held once all that is done. */
export function landSeen(
  buffer: GPUBuffer,
  layer: number,
  reads: SeenReads,
  at: CaptureHeld,
  eye: readonly number[],
  held: () => boolean,
  landed: (seen: Seen | undefined) => void,
) {
  const asked = ++at.seenAsked
  reads.mapping.add(layer)
  return (
    buffer
      .mapAsync(GPUMapMode.READ)
      .then(() => {
        if (!held() || at.seenAsked !== asked) return
        const far = seenFromFolded(new Float32Array(buffer.getMappedRange().slice(0)))
        landed(far && { eye, far })
      })
      // Refused — the device lost, the buffer let go —: no sight, the capture's reach standing in.
      .catch(() => {
        if (held() && at.seenAsked === asked) landed(undefined)
      })
      .finally(() => {
        buffer.unmap()
        reads.mapping.delete(layer)
      })
  )
}
