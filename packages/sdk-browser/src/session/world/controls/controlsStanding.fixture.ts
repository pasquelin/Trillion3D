// A character standing at the origin whatever it is asked: what the tests of where its camera hangs
// (`controlsMount.test.ts`, `controlsFirstPerson.test.ts`) stand it on.
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import type {
  ArmProbe,
  CharacterBody,
} from '../../../../../sdk-core/src/collision/characterSettings.ts'
import { fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { worldControlsHandle } from './controlsHandle.ts'

/** Numbers rounded to the micrometre. */
export const round = (values: ArrayLike<number>) =>
  Array.from(values, (v) => Math.round(v * 1e6) / 1e6 + 0)

/** A sweep the arm asked: its ends, radius, channel and the answer it waits for. */
export type Asked = {
  from: number[]
  to: number[]
  radius: number
  channel: string
  answer(clear: number): void
}

/** A body's probe that notes each sweep in `asked`, answering none. */
export const notedProbe =
  (asked: Asked[]): ArmProbe =>
  (from, to, radius, channel, answer) =>
    void asked.push({ from: Array.from(from), to: Array.from(to), radius, channel, answer })

/** A character standing at the origin whatever it is asked, crouched as `posture.crouched` says; where its body was placed
 *  (`CharacterBody.place`, its feet) kept in `placed`. */
export function standing() {
  const camera = new Camera('perspective')
  camera.position.set(0, 1.52, 0)
  const surface = fixtureSurface(400)
  const posture = { crouched: false }
  const placed: number[][] = []
  const body = (): CharacterBody => ({
    feet: new Float64Array(3),
    velocity: new Float64Array(3),
    onGround: true,
    get crouched() {
      return posture.crouched
    },
    place: (x, y, z) => void placed.push([x, y, z]),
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
  return { camera, surface, controls, posture, placed }
}
