import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { worldControlsHandle } from './controlsHandle.ts'
import { floorPhysics } from '../characterSource.fixture.ts'

/** `world.controls` of `kind` over a camera at `at` and `physics` — the floor fixture's unless
 *  given —, its redraws counted, and `live(seconds)` at 60 Hz. */
export function controlledWorld(
  kind: 'orbit' | 'character',
  at: readonly [number, number, number],
  physics = floorPhysics(),
) {
  const camera = new Camera('perspective')
  camera.position.set(at[0], at[1], at[2])
  const surface = fixtureSurface(400)
  let redraws = 0
  const controls = worldControlsHandle(
    kind,
    () => camera,
    surface.element,
    () => redraws++,
    physics,
  )
  const live = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) controls.update(1 / 60)
  }
  return { camera, surface, controls, live, redraws: () => redraws }
}

/** A character standing on the floor fixture, its redraws counted, and `live(seconds)` at 60 Hz. */
export function onFloor() {
  const world = controlledWorld('character', [0, 3, 0])
  world.live(2)
  return world
}
