import { engineCameraAt } from '../../camera/engineCamera.ts'
import { translation } from '../../../../math/src/matrix/matrix4.fixture.ts'

/** An engine camera at `eye` looking down −z, 90° wide and square. */
export function cameraAt(eye: number[]) {
  return engineCameraAt(translation(eye[0], eye[1], eye[2]), {
    fov: 90,
    aspect: 1,
    near: 0.5,
    far: 1000,
    zoom: 1,
  })
}
