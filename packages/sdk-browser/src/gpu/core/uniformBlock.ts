import { wordViews } from './wordViews.ts'
import { writeChanged } from './writeChanged.ts'

/** A uniform buffer of `bytes` bytes, written from the CPU; `also` adds usage flags to its own. */
export const uniformBuffer = (device: GPUDevice, label: string, bytes: number, also = 0) =>
  device.createBuffer({
    label,
    size: bytes,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST | also,
  })

/**
 * A uniform buffer of `bytes` bytes and the words it is written from — one image of them, read as
 * unsigned, signed and float (`wordViews`) —: `send` copies to the buffer the words that changed
 * since the last (`writeChanged`), none when none did. A pass that keeps its parameters in one
 * block fills the words it computes each image and sends them; an image allocates nothing. `also`
 * adds usage flags to the buffer's own (`COPY_SRC` for one a pass copies from).
 */
export const uniformBlock = (device: GPUDevice, label: string, bytes: number, also = 0) =>
  blockOver(device, uniformBuffer(device, label, bytes, also), bytes)

/** The words of `bytes` bytes `buffer` is written from, and their `send` (`uniformBlock`): a
 *  block over a buffer made elsewhere. */
export function blockOver(device: GPUDevice, buffer: GPUBuffer, bytes: number) {
  const words = wordViews(new ArrayBuffer(bytes))
  return { buffer, words, send: () => writeChanged(device, buffer, words.u, 0, words.u.length) }
}

/** A uniform block (`uniformBlock`). */
export type UniformBlock = ReturnType<typeof uniformBlock>
