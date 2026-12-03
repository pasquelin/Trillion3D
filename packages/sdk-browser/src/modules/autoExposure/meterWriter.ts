import { METER_PARAMS } from '../../post/exposure/meterLayout.ts'
import type { MeterInput, MeterRun } from '../../post/exposure/meterRun.ts'
import { writeMeterParams, type MeterUniform } from './meterUniform.ts'

/**
 * The writer of the meter's uniform of each image, sent to its buffer `uniform`: the seconds of the
 * world's time since the last image noted (0 for the first), whether the exposure jumps (the first
 * image or a cut), the pre-exposure the image holds its light multiplied by. It answers the rows of
 * half-resolution pixels the histogram's measure dispatches. The image is noted once it is submitted
 * (`noteImage`), not here.
 */
export function meterWriter(device: Pick<GPUDevice, 'queue'>, uniform: GPUBuffer, run: MeterRun) {
  const words = new Float32Array(METER_PARAMS.words),
    ints = new Uint32Array(words.buffer)
  const written = {} as MeterUniform
  return (input: MeterInput) => {
    const first = run.images === 0
    written.settings = input.settings
    written.size = input.size
    written.seconds = first ? 0 : input.clock - run.clock
    written.jumps = first || input.cut !== run.seen
    written.preExposure = input.preExposure
    written.masked = input.mask !== undefined
    written.curved = input.curved
    writeMeterParams(words, ints, written)
    // The update this image runs rewrites the exposure buffer: what a held exposure wrote is no longer in it.
    run.inBuffer = false
    device.queue.writeBuffer(uniform, 0, words)
    return ints[METER_PARAMS.at.size + 3]
  }
}
