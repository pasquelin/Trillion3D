import { cloudMaterialReadsTime } from '../../../../../sdk-core/src/modules/sky/cloudMaterial.ts'
import { capturedClouds } from './captureClouds.ts'
import type { SkyLightInputs } from './captureInputs.ts'
import type { CubeDebt } from './schedule.ts'

/** The clouds' time `input` hands where it changes the faces: the capture traces the clouds
 *  (`capturedClouds`) and they read it (`cloudMaterialReadsTime`: a drift or a storm); none where
 *  it changes nothing in the cube — clouds that stand, or that the capture does not draw. The
 *  clouds' rule is asked first: clouds that stand ask no trace. */
function timeRead(input: SkyLightInputs) {
  const { clouds } = input
  return clouds && cloudMaterialReadsTime(clouds.part.material) && capturedClouds(input)
    ? clouds.time
    : undefined
}

/** How the look of a frame moved (`createSkyLook`): not at all; only by what the images themselves
 *  renew at each — the clouds' time under the clock (their drift), the pre-exposure the eye's
 *  adaptation moves — (`renewed`); or by anything else, a setting or the scene (`change`). */
export type LookMove = 'still' | CubeDebt

/**
 * WHAT THE FACES OF A REAL-TIME CAPTURE OVER THE BACKDROP READ, held from frame to frame and compared
 * in place: the backdrop's picture as the frame hands it (one object while it shows the same), the
 * light's part, the cube's side, the pre-exposure, the place, what the faces read of the lights
 * (`lit`: the air, its suns, the environment, the fog's sun — no lamp), the fog read and shown, the atmosphere, the clouds
 * and, where it changes the faces, their time (`timeRead`), the sky meshes' image. Nothing
 * allocated but the frame's trace of clouds that read the time, asked once a frame and shared with
 * the faces (`capturedClouds`). A camera that moves moves none of it, nor a world's clock under
 * clouds that stand or that the capture does not draw. The clouds' time read, or no longer, is a
 * change; one read time after another, a drift.
 */
export function createSkyLook() {
  const held: unknown[] = []
  let moved = false
  const hold = (at: number, value: unknown) => {
    if (held[at] === value) return
    held[at] = value
    moved = true
  }
  return {
    /** How the look of `input` moved since the frame before (`LookMove`), held now. */
    moved(input: SkyLightInputs): LookMove {
      moved = false
      hold(0, input.backdrop)
      hold(1, input.part)
      hold(2, input.width)
      hold(4, input.position[0])
      hold(5, input.position[1])
      hold(6, input.position[2])
      hold(7, input.lit)
      hold(8, input.fog)
      hold(9, input.fogShown)
      hold(10, input.atmosphere)
      hold(11, input.clouds?.part)
      hold(13, input.skyMeshes?.revision)
      const time = timeRead(input),
        drifting = time !== undefined && held[12] !== undefined
      if (!drifting) hold(12, time)
      const changed = moved
      moved = false
      hold(3, input.preExposure)
      if (drifting) hold(12, time)
      return changed ? 'change' : moved ? 'renewed' : 'still'
    },
  }
}
