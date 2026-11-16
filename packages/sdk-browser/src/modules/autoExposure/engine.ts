/**
 * The automatic exposure's door to the renderer: its row of the pass slots
 * (`AUTO_EXPOSURE_SLOT`), what a frame reads of it while its code may be absent. Its code — the
 * measure of the image, its programs, buffers and pass — is the `autoExposure` family's
 * (`./autoExposureCode.ts`), fetched by the first image whose exposure is measured; the view's
 * meter reads the measure the code lends as it loads through `meter/engine.ts`, the core the
 * module's word on a world's images through `world/engine.ts`. The read side the
 * composition, the finishing and the lit passes read whatever the measure does — the meter's
 * exposure buffer, the held exposure, the pre-exposure — is the renderer's (`post/exposure/`), and
 * none of it reaches the code (`check:module-borders`). Tests read the rest through the kit
 * (`./kit.fixture.ts`).
 */
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { exposureMeasureWanted } from '../../post/exposure/frame.ts'

/** The automatic exposure's row of the pass slots: wanted where the view may measure its exposure
 *  (`exposureMeasureWanted`: the module runs, the exposure is the automatic one and its method
 *  measures the image, the view is not shown in raw values and its host did not ask the unlit
 *  view), read from the module's word, the scene's exposure, the settings and the view's mode
 *  alone, allocation-free — a SUPERSET of what the code measures, which a lit view alone draws, and of the
 *  programs it asks (`ask`). It stands at no point: the renderer's exposure encodes the measure the
 *  code lends the view's meter (`encodeExposure`, `meter/engine.ts`). No lit resource, switch,
 *  history nor metric: while the code is absent the image is shown at the exposure the CPU knows
 *  over its pre-exposure, as while the measure's programs compile. */
export const AUTO_EXPOSURE_SLOT: PassSlot = {
  family: 'autoExposure',
  points: [],
  wanted: exposureMeasureWanted,
}
