import { createReadbackRing } from '../../gpu/core/readbackRing.ts'
import { LOCAL_AT, READBACK_BYTES } from '../../post/exposure/meterLayout.ts'
import type { MeterInput, MeterRead, MeterRun } from '../../post/exposure/meterRun.ts'
import { createMeterBuffers } from './meterBuffers.ts'
import { createMeasure, encodeMeterPass } from './meterMeasure.ts'
import { meterPrograms } from './meterPrograms.ts'
import { meterWriter } from './meterWriter.ts'

/** Exposures that can be in flight back to the CPU at once: one an image, never a wait. */
const IN_FLIGHT = 3

/** The ring that brings a measured exposure back to the CPU into `read`, a few images late: a copy
 *  taken before the meter's last held exposure (its tag, `holds`) says one no longer the view's. */
const meterReadback = (device: GPUDevice, read: MeterRead) =>
  createReadbackRing(
    device,
    { label: 'Trillion3D exposure readback', bytes: READBACK_BYTES, count: IN_FLIGHT },
    (mapped, _, taken) => {
      const values = new Float32Array(mapped, 0, 3)
      if (taken !== read.holds || !(values[0] > 0 && values[1] > 0)) return
      read.last = values[0]
      read.asked = values[1]
      read.local = values[2] > 0 ? values[2] : 1
    },
  )

/**
 * A VIEW'S MEASURE OF ITS IMAGE, over the meter's exposure buffer `exposure` (the view's meter,
 * `../../post/exposure/meter.ts`): its uniform written for each image from what the meter remembers
 * of the images it saw (`run`), the curves' tables written to the GPU when they are not the ones
 * it holds, the measure of the method — the histogram's, or the basic method's grid — and the
 * update, in one compute pass (`encode`), and the basic method's setup for the scene's chain
 * (`logLuma`); and the readback of what it measured into what the meter reads (`read`, `leave`).
 * Lent to the meter by the module's code as it loads (`./meter/lent.ts`): the meter makes one
 * while the view's exposure is measured, and gives it back at the module's stop (`retire`) or with
 * the view (`dispose`). What the meter copies out of the exposure buffer into the composition and
 * the finishing, and a held exposure's writes, are the meter's.
 */
export function createMeasured(
  device: GPUDevice,
  exposure: GPUBuffer,
  run: MeterRun,
  read: MeterRead,
) {
  const buffers = createMeterBuffers(device, exposure)
  const measure = createMeasure(device, buffers)
  const writeMeter = meterWriter(device, buffers.uniform, run)
  const ring = meterReadback(device, read)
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
    /** The exposure's words copied into a staging buffer of the readback, tagged with the meter's
     *  held exposures (`holds`): none while all are in flight. */
    leave(encoder: GPUCommandEncoder) {
      const staging = ring.take(read.holds)
      if (!staging) return
      encoder.copyBufferToBuffer(exposure, 0, staging, 0, 8)
      encoder.copyBufferToBuffer(exposure, LOCAL_AT, staging, 8, 4)
    },
    /** After the image's submit: its copy maps. */
    submitted: () => ring.submitted(),
    /** The basic method's setup for the scene's chain (`SceneChain.begin`'s `logLuma`). */
    logLuma: measure.logLuma,
    /** All it holds destroyed at once — its buffers and the readback's free staging buffers, the
     *  basic method's image, the mask's texture and a staging buffer still to be submitted
     *  retired —: the view is let go. */
    dispose() {
      ring.destroy()
      measure.dispose()
      buffers.dispose()
    },
    /** All it holds retired with the image that may still name it — the readback's free staging
     *  buffers destroyed, none of them named by an image —: the module stopped while the view lives
     *  on. */
    retire() {
      ring.destroy()
      measure.dispose()
      buffers.retire()
    },
  }
}

/** A view's measure (`createMeasured`). */
export type MeterMeasured = ReturnType<typeof createMeasured>
