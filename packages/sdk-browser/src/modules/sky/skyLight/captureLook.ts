import { cloudMaterialReadsTime } from '../../../../../sdk-core/src/modules/sky/cloudMaterial.ts'
import { capturedClouds } from './captureClouds.ts'
import type { SkyLightInputs } from './captureInputs.ts'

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

/**
 * WHAT THE FACES OF A REAL-TIME CAPTURE OVER THE BACKDROP READ, held from frame to frame and compared
 * in place: the backdrop's picture as the frame hands it (one object while it shows the same), the
 * light's part, the cube's side, the pre-exposure, the place, what the faces read of the lights
 * (`lit`: the air, its suns, the environment, the fog's sun — no lamp), the fog read and shown, the atmosphere, the clouds
 * and, where it changes the faces, their time (`timeRead`), the sky meshes' image. Nothing
 * allocated but the frame's trace of clouds that read the time, asked once a frame and shared with
 * the faces (`capturedClouds`). A camera that moves moves none of it, nor a world's clock under
 * clouds that stand or that the capture does not draw.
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
    /** Whether the look of `input` moved since the frame before, held now. */
    moved(input: SkyLightInputs) {
      moved = false
      hold(0, input.backdrop)
      hold(1, input.part)
      hold(2, input.width)
      hold(3, input.preExposure)
      hold(4, input.position[0])
      hold(5, input.position[1])
      hold(6, input.position[2])
      hold(7, input.lit)
      hold(8, input.fog)
      hold(9, input.fogShown)
      hold(10, input.atmosphere)
      hold(11, input.clouds?.part)
      hold(12, timeRead(input))
      hold(13, input.skyMeshes?.revision)
      return moved
    },
  }
}
