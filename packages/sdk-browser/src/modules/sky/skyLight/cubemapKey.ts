import { lowerHemisphereOf } from '../../../../../sdk-core/src/modules/sky/skyLight.ts'
import type { SkyLightInputs } from './captureInputs.ts'
import type { SkyLightTargets } from './targets.ts'

/** The key a cube's capture is made again by: the cube (or the backdrop's picture it is made of), its
 *  turn — the light's angle, or the backdrop's sine and cosine, one object while they hold —, the
 *  side, the lower hemisphere (the flag, the colour, the coverage) and the scale the light is given. */
export const cubemapKey = (
  cubemap: GPUTexture | GPUTextureView,
  turn: number | readonly [number, number],
  t: SkyLightTargets,
  input: SkyLightInputs,
  scale: number,
) => [
  cubemap,
  turn,
  t.width,
  input.part.light.lowerHemisphereIsSolidColor,
  ...lowerHemisphereOf(input.part.light),
  scale,
]
