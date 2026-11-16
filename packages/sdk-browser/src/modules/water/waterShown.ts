// The single-layer water's surface an image shaded, handed from its passes (the `water` family's
// code, at the pass slots' `inTransparents` point) to the composition of what the image held back
// for it — the sky, the fog, the haze and the clouds (`encodeAfterWater`), which read its alpha as
// the water's flag. Read side, always loaded: the frame takes it after the point whether the code
// arrived or not, none where the passes drew none.
import { frameRecord } from '../../frame/frameRecord.ts'

/** The surface the water's passes shaded since the last take, none before: one record, written in
 *  place by the passes and read once by the frame (`takeWaterShown`). */
const shown = frameRecord({ surface: undefined as GPUTextureView | undefined })

/** The water's passes shaded the image's water: `surface`, its reflectance and flag
 *  (`WaterTargets.views.specular`), is what the held-back clouds are composed against. */
export function showWater(surface: GPUTextureView) {
  shown.surface = surface
}

/** The surface the water's passes shaded at the point just encoded, taken: none where they drew
 *  none — their code absent, or nothing of the water drawn —, so the next image starts with none.
 *  */
export function takeWaterShown() {
  const surface = shown.surface
  shown.surface = undefined
  return surface
}
