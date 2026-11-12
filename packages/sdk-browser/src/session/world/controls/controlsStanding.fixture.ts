// A character standing at the origin whatever it is asked: what the tests of where its camera hangs
// (`controlsMount.test.ts`, `controlsFirstPerson.test.ts`) stand it on.
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import type { CharacterBody } from '../../../../../sdk-core/src/collision/characterSettings.ts'
import { fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { worldControlsHandle } from './controlsHandle.ts'

/** Numbers rounded to the micrometre. */
export const round = (values: ArrayLike<number>) =>
  Array.from(values, (v) => Math.round(v * 1e6) / 1e6 + 0)

/** A character standing at the origin whatever it is asked, crouched as `posture.crouched` says. */
export function standing() {
  const camera = new Camera('perspective')
  camera.position.set(0, 1.52, 0)
  const surface = fixtureSurface(400)
  const posture = { crouched: false }
  const body = (): CharacterBody => ({
    feet: new Float64Array(3),
    velocity: new Float64Array(3),
    onGround: true,
    get crouched() {
      return posture.crouched
    },
    place() {},
    pressJump() {},
    advance: () => new Float64Array(3),
  })
  const physics = { body: () => body, watch() {} }
  const controls = worldControlsHandle(
    'character',
    () => camera,
    surface.element,
    () => {},
    physics,
  )
  controls.lookSpeed = Math.PI / 200
  controls.update(0)
  return { camera, surface, controls, posture }
}
