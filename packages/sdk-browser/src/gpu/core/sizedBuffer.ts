import { grownLength } from '../../../../math/src/sequence/resized.ts'
import { clampLowWins } from '../../../../math/src/scalar/reals.ts'
import { grownByCopy } from './tableGrowth.ts'

/** Makes a buffer, in place of `old` when it replaces one: a cut's (`../../geometry/dag/cut/cutBuffers.ts`,
 *  `cutBuffer`), which may refuse. */
export type BufferMaker = (descriptor: GPUBufferDescriptor, old?: GPUBuffer) => GPUBuffer

/** The size a buffer of `held` bytes grows to so as to hold `bytes`: the engine's growth rule (`grownLength`, twice `held` at least),
 *  held to the device's largest buffer (`maxBufferSize`), never under `bytes` — which past that largest no buffer holds, and the device
 *  refuses. The one sizing of a buffer grown by the CPU: `sizedBuffer`'s, the guides' (`../../modules/guides/guidePass.ts`). */
export const grownBufferSize = (device: Pick<GPUDevice, 'limits'>, held: number, bytes: number) =>
  clampLowWins(grownLength(held, bytes), bytes, device.limits.maxBufferSize)

/**
 * The engine's one rule for a GPU list or table grown by the CPU: `held` itself when it holds
 * `bytes`, else a buffer of `usage` made at the grown size (`grownBufferSize`, twice `held`'s at
 * least, the device's largest at most), then `held` released by the one growth's release (`grownByCopy`): retired, since the
 * image being encoded may still name it. What it held is not copied: the caller tells a buffer
 * made anew by identity. One order whatever makes it — the device, or `make` (a cut's, which may
 * refuse: a refusal throws with `held` whole) —: made first, released after. `exact`: a buffer the
 * size of a screen — a debug view's —, which no growth amortises and the next image asks the same of:
 * `held` kept only at `bytes` exactly, made again at `bytes` where the need moved, up or down, so it
 * holds no room past the image's.
 */
export function sizedBuffer(
  device: GPUDevice,
  held: GPUBuffer | undefined,
  bytes: number,
  usage: GPUBufferUsageFlags,
  label: string,
  make?: BufferMaker,
  exact = false,
) {
  if (held && (exact ? held.size === bytes : held.size >= bytes)) return held
  const size = exact ? bytes : grownBufferSize(device, held ? held.size : 0, bytes)
  const descriptor = { label, size, usage }
  const made = make ? make(descriptor, held) : device.createBuffer(descriptor)
  if (held) grownByCopy(device, [held])
  return made
}

/** Makes buffers of `min` bytes at least, `usage` unless told otherwise, each pushed into `into` as
 *  soon as it is made: a setup that fails part-way destroys those it made. */
export function trackedBuffers(
  device: GPUDevice,
  into: GPUBuffer[],
  min: number,
  usage?: GPUBufferUsageFlags,
) {
  return (label: string, size: number, use = usage!) => {
    const buffer = device.createBuffer({ label, size: Math.max(min, size), usage: use })
    into.push(buffer)
    return buffer
  }
}
