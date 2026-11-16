// THE AUTOMATIC EXPOSURE'S CODE, the `autoExposure` family (`session/host/families.ts`): the measure
// of the image — the histogram's and the basic method's programs, setup, texts and pass, the
// measure's buffers and the metering mask's texture —, its programs asked at each frame's entry of a
// view whose exposure is measured, and what the module's stop and a session's close give back, as
// the pass slots call them once the family arrived (`frame/slots/run.ts`); and, lent to the view's
// meter as it loads (`lendExposureMeasure`), the measure itself, which the meter makes and encodes
// where the renderer's exposure measures the image (`post/exposure/frame.ts`, `encodeExposure`).
// What the frame reads of the exposure while this is absent — the meter's exposure buffer, the held
// exposure, the pre-exposure, the copies the composition and the finishing take — is the renderer's
// (`post/exposure/`).
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import { releaseEveryView } from '../../frame/backend/state/view.ts'
import { exposureMeasured, exposureSettings } from '../../post/exposure/frame.ts'
import type { ExposureMeter } from '../../post/exposure/meter.ts'
import { createMeasured } from './measured.ts'
import { askExposurePrograms, exposureProgramsReady } from './meterPrograms.ts'
import { lendExposureMeasure } from './meter/lent.ts'

/** What the view of `gpu` holds of the measure given back, retired with the image that may still
 *  name it (`ExposureMeter.releaseMeasure`): whether it held any. A view with no meter holds none. */
const releaseViewMeasure = (gpu: { viewKey?: object; exposure?: ExposureMeter }) =>
  !!gpu.exposure?.releaseMeasure()

export const passSlot: PassSlotCode = {
  // The measure's programs, where the view's exposure is measured — lit or not yet, the unlit view
  // a host asks itself apart —: the first image of a preparation has them made, a later one draws
  // on at the exposure the CPU knows until they land.
  ask(rt, device) {
    if (rt.lights.store.unlitAsked || !exposureMeasured(rt)) return
    askExposurePrograms(device, exposureSettings(rt).exposureMethod === 'basic', rt.run.gate)
  },
  // The module stopped: each view's measure given back, the meter keeping its exposure buffer,
  // which a held exposure writes. The programs made once on the session's handle of the device
  // stay with it, as before the module.
  release: (rt) => releaseEveryView(rt, releaseViewMeasure),
}

lendExposureMeasure({ measured: createMeasured, ready: exposureProgramsReady })
