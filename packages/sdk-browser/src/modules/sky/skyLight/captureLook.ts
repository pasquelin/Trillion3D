import type { SkyLightInputs } from './captureInputs.ts'

/**
 * WHAT THE FACES OF A REAL-TIME CAPTURE OVER THE BACKDROP READ, held from frame to frame and compared
 * in place, nothing allocated: the backdrop's picture as the frame hands it (one object while it shows
 * the same), the light's part, the cube's side, the pre-exposure, the place, the scene's lights and
 * environment (`lit`: the sun, the atmosphere, the fog), the fog read and shown, the atmosphere, the
 * clouds and their time, the sky meshes' image. A camera that moves moves none of it.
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
      hold(12, input.clouds?.time)
      hold(13, input.skyMeshes?.revision)
      return moved
    },
  }
}
