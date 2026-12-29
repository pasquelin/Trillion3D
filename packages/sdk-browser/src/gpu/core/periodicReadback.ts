import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { createReadbackRing } from './readbackRing.ts'

/**
 * Frames between two samples. A sample is a diagnostic: frames in between copy nothing and map
 * nothing, and none ever waits for a sample to return.
 */
const READ_EVERY_IMAGES = 15

/** Whether no sample of `ring` is mapping. One whose copy is still pending at a later frame was copied in an image never
 *  submitted (`submitted` follows each submit): it is let go, its buffer taken again by the next copy. */
const free = (ring: ReturnType<typeof createReadbackRing>) =>
  ring.held() === ring.pending() && ring.available()

/**
 * Periodic sample of counters the GPU wrote, one frame in fifteen. The caller samples a frame,
 * encodes the copy of what it wrote, then signals submission: mapping is requested only after,
 * otherwise that submission would carry a mapped buffer. One sample is in flight at a time, and
 * `read` receives the mapped range, to be read in place before it is unmapped.
 *
 * A device loss or a dispose cancels the mapping: counters keep their last frame, nothing is
 * inferred. The sample buffer, `bytes` long under `label`, is made by the first copy, or at once
 * with `eager`.
 */
export function createGpuPeriodicReadback(
  device: GPUDevice,
  options: { label: string; bytes: number; eager?: boolean },
  read: (mapped: ArrayBuffer) => void,
) {
  let bytes = 0,
    ready = false,
    disposed = false,
    lastSampledFrame = -READ_EVERY_IMAGES
  const ring = createReadbackRing(device, { ...options, count: 1 }, (mapped) => {
    read(mapped)
    ready = true
  })

  return joined({
    /** True once a sample has returned, until dispose. */
    get ready() {
      return ready
    },
    /** The bytes its staging buffers hold (the ring's count): what a retire of its owner whole
     *  declares of it (`retireDisposable`). */
    get bytes() {
      return ring.bytes
    },
    /** True when the interval has elapsed and no sample is still mapping (`free`). */
    due: (frame: number) => frame - lastSampledFrame >= READ_EVERY_IMAGES && free(ring),
    /** Notes the sampled frame: the interval runs from it, and its first copy lands at the buffer's start. */
    sampled(frame: number) {
      lastSampledFrame = frame
      bytes = 0
    },
    /** True while frame `frame`'s sample is encoded and not yet submitted: its copies join it. */
    open(frame: number) {
      return ring.pending() > 0 && frame === lastSampledFrame
    },
    /** Encodes the copy of `size` bytes from `source`, to be mapped once the frame is submitted,
     *  and whether it did. The copies of one sampled frame follow each other in the sample. */
    copy(encoder: GPUCommandEncoder, source: GPUBuffer, offset: number, size: number) {
      // The copies of one frame follow each other in the buffer its first took.
      const at = ring.pending() > 0 ? bytes : 0
      const target = ring.take()
      if (!target) return false
      encoder.copyBufferToBuffer(source, offset, target, at, size)
      bytes = at + size
      return true
    },
    /** Requests mapping of the encoded copy. No effect on a frame that encoded none. */
    submitted() {
      if (disposed) return
      ring.submitted()
    },
    dispose() {
      disposed = true
      ready = false
      ring.destroy()
    },
  })
}
