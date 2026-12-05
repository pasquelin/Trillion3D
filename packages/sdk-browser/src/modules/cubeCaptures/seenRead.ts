import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { CUBE_FACES } from '../sky/read/engine.ts'
import type { CaptureHeld } from './schedule.ts'
import { seenFrom } from './seen.ts'
import type { CaptureTargets } from './targets.ts'

/**
 * THE READ-BACK OF WHAT A CAPTURE SAW (`seen.ts`): the scratch distances of a capture made whole,
 * copied beside its finish into a buffer the CPU maps once the device is done with it — no image
 * waits for it —, folded into the capture's sight (`CaptureHeld.seen`). Until it lands, and where it
 * fails, the capture's reach stands in for its sight (`reach.ts`).
 */

/** The bytes of a row of a copy to a buffer: a multiple of 256. */
const ROW_ALIGNMENT = 256

/** A read-back encoded: its buffer, the cube's side and the halves of a row. */
export interface SeenRead {
  readonly buffer: GPUBuffer
  readonly side: number
  readonly row: number
}

/** Encodes the copy of the scratch distances of `t` into a buffer the CPU maps. */
export function encodeSeenRead(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  t: CaptureTargets,
): SeenRead {
  const { side } = t
  const bytesPerRow = ceilDiv(side * 2, ROW_ALIGNMENT) * ROW_ALIGNMENT
  const buffer = device.createBuffer({
    label: 'Trillion3D cube capture seen distances',
    size: bytesPerRow * side * CUBE_FACES,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  })
  encoder.copyTextureToBuffer(
    { texture: t.distance.scratch },
    { buffer, bytesPerRow, rowsPerImage: side },
    { width: side, height: side, depthOrArrayLayers: CUBE_FACES },
  )
  return { buffer, side, row: bytesPerRow / 2 }
}

/** The read-back `read` of the capture held as `at`, seen from `eye`, mapped once the device is done:
 *  its sight written where no later capture of it asked one since and it is still held (`held`); the
 *  buffer let go whatever happens. */
export function landSeen(
  read: SeenRead,
  at: CaptureHeld,
  eye: readonly number[],
  held: () => boolean,
) {
  const asked = ++at.seenAsked
  const { buffer, side, row } = read
  buffer
    .mapAsync(GPUMapMode.READ)
    .then(() => {
      if (!held() || at.seenAsked !== asked) return
      const far = seenFrom(new Uint16Array(buffer.getMappedRange()), side, row)
      at.seen = far && { eye, far }
    })
    .catch(() => {})
    .finally(() => buffer.destroy())
}
