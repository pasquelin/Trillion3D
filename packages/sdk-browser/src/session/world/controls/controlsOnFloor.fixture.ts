import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { worldControlsHandle } from './controlsHandle.ts'
import { floorPhysics } from '../characterSource.fixture.ts'

/** A character standing on the floor fixture, its redraws counted, and `live(seconds)` at 60 Hz. */
export function onFloor() {
  const camera = new Camera('perspective')
  camera.position.set(0, 3, 0)
  const surface = fixtureSurface(400)
  let redraws = 0
  const controls = worldControlsHandle(
    'character',
    () => camera,
    surface.element,
    () => redraws++,
    floorPhysics(),
  )
  const live = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) controls.update(1 / 60)
  }
  live(2)
  return { camera, surface, controls, live, redraws: () => redraws }
}
