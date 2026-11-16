import { sequentialEntries } from '../../gpu/core/computeBindings.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { EXPOSURE_CURVE_SAMPLES } from '../../../../sdk-core/src/contracts/exposureCurve.ts'
import type { MeterPrograms } from './meterPrograms.ts'
import {
  EXPOSURE_CURVE_TABLES,
  METER_LABEL,
  METER_PARAMS,
  METER_WORDS,
} from '../../post/exposure/meterLayout.ts'

/** The measure's buffers over the view's exposure buffer `exposure` — its uniform, the measure's
 *  words, the exposure the meter holds, the curves' tables, the compensation's then the two
 *  contrast curves' — and the group of the update, which reads the first, the second and the last
 *  and writes the third (`adaptGroupOf`, made at the first update). The exposure buffer is the
 *  meter's (`../../post/exposure/meter.ts`), which a held exposure writes too: the measure gives
 *  back its own three (`dispose`, `retire`), never the exposure. */
export function createMeterBuffers(device: GPUDevice, exposure: GPUBuffer) {
  const label = METER_LABEL
  const uniform = device.createBuffer({
    label,
    size: METER_PARAMS.words * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const histogram = device.createBuffer({
    label,
    size: METER_WORDS * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const curve = device.createBuffer({
    label,
    size: EXPOSURE_CURVE_TABLES * EXPOSURE_CURVE_SAMPLES * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  let adaptGroup: GPUBindGroup | undefined
  return {
    uniform,
    histogram,
    exposure,
    curve,
    adaptGroupOf: (programs: MeterPrograms) =>
      (adaptGroup ??= device.createBindGroup({
        layout: programs.adaptLayout,
        entries: sequentialEntries([
          { buffer: uniform },
          { buffer: histogram },
          { buffer: exposure },
          { buffer: curve },
        ]),
      })),
    /** The measure's own buffers destroyed at once: the view is let go, no image left to name them. */
    dispose() {
      uniform.destroy()
      histogram.destroy()
      curve.destroy()
    },
    /** The measure's own buffers retired with the image that may still name them: the module
     *  stopped while the view lives on. */
    retire() {
      retire(device, uniform)
      retire(device, histogram)
      retire(device, curve)
    },
  }
}

export type MeterBuffers = ReturnType<typeof createMeterBuffers>
