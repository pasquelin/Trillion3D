// The view the CPU raster's tests draw: a 96-pixel square seen by a camera five metres back on +z,
// looking at the origin.
import { engineCamera } from '../../../../packages/sdk-browser/src/camera/camera.fixture.ts'
import { cameraAt } from '../../../../tests/fixtures/hiz.ts'

export const VIEW: [number, number] = [96, 96]

/** The engine's camera of a 60° view, square, from (0, 0, 5) toward the origin. */
export function camera() {
  return engineCamera(cameraAt(5, 0.1, 60))
}
