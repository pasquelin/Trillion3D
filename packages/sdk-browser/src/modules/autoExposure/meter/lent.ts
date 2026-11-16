// The automatic exposure's measure as the view's meter makes it (`post/exposure/meter.ts`): lent by
// the `autoExposure` family's code as it loads (`../autoExposureCode.ts`), none before. Read side,
// always loaded: while the code is absent no meter holds a measure and none is ready, so the image
// is shown at the exposure the CPU knows over its pre-exposure, as while the measure's programs
// compile (`encodeExposure`).
import type { MeterRead, MeterRun } from '../../../post/exposure/meterRun.ts'
import type { createMeasured } from '../measured.ts'
import type { exposureProgramsReady } from '../meterPrograms.ts'

/** What the code lends: the maker of a view's measure and whether its programs are compiled. */
type MeasureCode = { measured: typeof createMeasured; ready: typeof exposureProgramsReady }

/** What the code lent, none before it arrived. */
let lent: MeasureCode | undefined

/** Lends the code's measure: told once, by the code as its family loads it. */
export const lendExposureMeasure = (code: MeasureCode) => void (lent = code)

/** A view's measure over its exposure buffer `exposure`, made by the code (`createMeasured`), `run`
 *  what the meter remembers of the images it saw and `read` what its readback says: none while
 *  the code is absent. */
export const exposureMeasureOf = (
  device: GPUDevice,
  exposure: GPUBuffer,
  run: MeterRun,
  read: MeterRead,
) => lent?.measured(device, exposure, run, read)

/** Whether the programs of the method `basic` or not are compiled: never while the code is absent. */
export const exposureMeasureReady = (device: GPUDevice, basic: boolean) =>
  !!lent?.ready(device, basic)
