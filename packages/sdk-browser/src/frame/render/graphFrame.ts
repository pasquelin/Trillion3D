import type { GraphClocks } from '../../materials/graph/clocks.ts'
import { GRAPH_FRAME_AT, GRAPH_FRAME_BYTES } from '../../visibility/shader/graphFrameWgsl.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/**
 * THE GRAPH FRAME'S WRITER (`graphFrameWgsl.ts`): the buffer the passes bind and the words it holds.
 * `write` sets the clocks and the camera of an image, the ones before being those of the image it
 * last wrote — the first image's own, so that nothing moves by what no image has seen —, and sends
 * them up once an image. The buffer is made at the first ask (`bufferOn`) and holds the last words.
 */
export function createGraphFrame() {
  const words = new Float32Array(GRAPH_FRAME_BYTES / 4)
  // The same words as whole numbers: the image's number is one, not a float.
  const ints = new Uint32Array(words.buffer)
  let buffer: GPUBuffer | undefined,
    seen = false
  return {
    /** The buffer, made at the first ask on `device`, holding the words written so far. */
    bufferOn(device: GPUDevice) {
      if (buffer) return buffer
      buffer = uniformBuffer(device, 'Trillion3D graph frame', GRAPH_FRAME_BYTES)
      device.queue.writeBuffer(buffer, 0, words)
      return buffer
    },
    /** The image's clocks and camera taken, whether the blue noise is bound (`noise`) and a temporal pass averages it
     *  (`averaged`), the view's image number (`frame`, which the dither of a cutout walks the noise by), and whether
     *  the image dithers the rows that arrive (`arrive`, `../../visibility/arrival.ts`), sent where the buffer is made.
     *  The eye's fourth word says the noise: 0 none, 1 bound, 2 bound and averaged. */
    write(
      device: GPUDevice | undefined,
      clocks: GraphClocks,
      eye: ArrayLike<number>,
      noise: boolean,
      frame: number,
      averaged = false,
      arrive = false,
    ) {
      const { clock, eye: now, before, arrive: arriving } = GRAPH_FRAME_AT
      for (let a = 0; a < 3; a++) words[before + a] = seen ? words[now + a]! : eye[a]!
      words[clock + 2] = seen ? words[clock]! : clocks.time
      words[clock + 3] = seen ? words[clock + 1]! : clocks.realTime
      words[clock] = clocks.time
      words[clock + 1] = clocks.realTime
      for (let a = 0; a < 3; a++) words[now + a] = eye[a]!
      words[now + 3] = noise ? (averaged ? 2 : 1) : 0
      ints[before + 3] = frame >>> 0
      words[arriving] = arrive ? 1 : 0
      seen = true
      if (buffer && device) device.queue.writeBuffer(buffer, 0, words)
    },
    /** The words, as last written. */
    words: () => words,
    /** The buffer destroyed, at the session's teardown (`disposeVis`); a later ask makes another. */
    dispose() {
      buffer?.destroy()
      buffer = undefined
    },
  }
}

export type GraphFrame = ReturnType<typeof createGraphFrame>

/** The graph frame's buffer on the runtime's device, read live (`liveResources`): none while it has
 *  no device. Every group that binds the graph frame reads it so. */
export const liveGraphFrame = (rt: WebgpuPagesRuntime) => () =>
  rt.gpu.device && rt.vis.graphFrame.bufferOn(rt.gpu.device)
