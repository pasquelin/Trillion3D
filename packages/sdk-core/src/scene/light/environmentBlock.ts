import { joined } from '../../runtime/joined.ts'
import {
  type SceneEnvironment,
  SCENE_ENVIRONMENT_FLOATS,
  packEnvironment,
} from '../core/environment.ts'
import { sameSceneAtmosphere } from '../core/atmosphere.ts'
import { sameSceneFog } from '../core/fog.ts'
import { sameSceneEnvironment } from './equal.ts'

/** What of an environment carries light: neither the fog, the sharpening nor the vignette does,
 *  so a change of theirs alone moves no transport. */
const transportOf = (e: SceneEnvironment) => ({
  ...e,
  fog: undefined,
  sharpness: undefined,
  vignette: undefined,
})

/** Whether the environment `next` differs from the one held (`held`, none before the first) by what
 *  a capture of the sky reads: the fog and the air. The exposure, the curve, the sharpening, the
 *  vignette and the irradiance are laid on the image or on its surfaces, never on the sky's faces. */
export const skyEnvironmentMoved = (held: SceneEnvironment | undefined, next: SceneEnvironment) =>
  !held ||
  !sameSceneFog(held.fog, next.fog) ||
  !sameSceneAtmosphere(held.atmosphere, next.atmosphere)

/** What of an environment is laid on the image alone, after the lighting: the sharpening, the
 *  vignette, the display curve and the exposure. An image drawn with no effect — a cube capture's —
 *  is read as linear light before all four (`ViewOverrides.readLit`). The exposure lights it only
 *  through the lights that blend it out of their strength (`inverseExposureBlend`), and then as the
 *  view is drawn at — its bias, its camera, its lens too —, which the captures' sight follows
 *  itself (`modules/cubeCaptures/sceneSight.ts`). */
const imageAlone = (e: SceneEnvironment) => ({
  ...e,
  sharpness: undefined,
  vignette: undefined,
  toneMapping: undefined,
  exposure: undefined,
})

/** Whether `next` differs from `held` only by what is laid on the image alone (`imageAlone`). */
export const onlyImageAloneMoved = (held: SceneEnvironment, next: SceneEnvironment) =>
  sameSceneEnvironment(imageAlone(held), imageAlone(next))

/** What `set` found: the environment it was given is the one held (`'same'`), differs from it by
 *  what carries no light only (`'untransported'`), or moves light transport (`'transported'`). */
export type EnvironmentChange = 'same' | 'untransported' | 'transported'

/**
 * THE ENVIRONMENT A LIGHT STORE HOLDS: the validated value and the block it is packed into for
 * the GPU, the irradiance's behind the lights (`../core/environment.ts`).
 */
export function createEnvironmentBlock() {
  const packed = new Float32Array(SCENE_ENVIRONMENT_FLOATS)
  let held: SceneEnvironment | undefined
  return joined({
    packed,
    /** The environment held, none until one is set. */
    get current() {
      return held
    },
    /** Holds an environment already validated and packs it, and says what it changed. */
    set(next: SceneEnvironment): EnvironmentChange {
      if (held && sameSceneEnvironment(held, next)) return 'same'
      const untransported = held && sameSceneEnvironment(transportOf(held), transportOf(next))
      held = next
      packEnvironment(held, packed)
      return untransported ? 'untransported' : 'transported'
    },
  })
}
