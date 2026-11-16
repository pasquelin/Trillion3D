import type { MeterInput, MeterRun } from '../../post/exposure/meterRun.ts'
import { createMeterBuffers } from './meterBuffers.ts'
import { createMeasure, encodeMeterPass } from './meterMeasure.ts'
import { meterPrograms } from './meterPrograms.ts'
import { meterWriter } from './meterWriter.ts'

/**
 * A VIEW'S MEASURE OF ITS IMAGE, over the meter's exposure buffer `exposure` (the view's meter,
 * `../../post/exposure/meter.ts`): its uniform written for each image from what the meter remembers
 * of the images it saw (`run`), the curves' tables written to the GPU when they are not the ones
 * it holds, the measure of the method — the histogram's, or the basic method's grid — and the
 * update, in one compute pass (`encode`), and the basic method's setup for the scene's chain
 * (`logLuma`). Lent to the meter by the module's code as it loads (`./meter/lent.ts`): the meter
 * makes one while the view's exposure is measured, and gives it back at the module's stop
 * (`retire`) or with the view (`dispose`). What the meter copies out of the exposure buffer, a held
 * exposure's writes and the readback are the meter's.
 */
export function createMeasured(device: GPUDevice, exposure: GPUBuffer, run: MeterRun) {
  const buffers = createMeterBuffers(device, exposure)
  const measure = createMeasure(device, buffers)
  const writeMeter = meterWriter(device, buffers.uniform, run)
  // The curve table the GPU holds, which is not the one the last image saw when that was a held one.
  let uploaded: Float32Array | undefined
  return {
    /** Encodes the measure and the update of the image `input` hands, in one compute pass, the
     *  curve's table written to the GPU when it is not the one the measure holds. */
    encode(encoder: GPUCommandEncoder, input: MeterInput) {
      if (input.curve !== uploaded) {
        device.queue.writeBuffer(buffers.curve, 0, input.curve as Float32Array<ArrayBuffer>)
        uploaded = input.curve
      }
      const rows = writeMeter(input)
      encodeMeterPass(encoder, meterPrograms(device), buffers, measure.of(encoder, input, rows))
    },
    /** The basic method's setup for the scene's chain (`SceneChain.begin`'s `logLuma`). */
    logLuma: measure.logLuma,
    /** All it holds destroyed at once — its buffers, the basic method's image, the mask's texture
     *  retired —: the view is let go. */
    dispose() {
      measure.dispose()
      buffers.dispose()
    },
    /** All it holds retired with the image that may still name it: the module stopped while the
     *  view lives on. */
    retire() {
      measure.dispose()
      buffers.retire()
    },
  }
}

/** A view's measure (`createMeasured`). */
export type MeterMeasured = ReturnType<typeof createMeasured>
