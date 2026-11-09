import { TAU } from '../../../../math/src/constants.ts'
import { fromSpherical } from '../../../../math/src/vector/spherical.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { ControlBase } from './base.ts'

/**
 * THE ORBIT'S TWO WAYS OF TURNING BESIDE ITS OWN: about a pivot apart from its target (`pivot`), and in place while a button is held, the
 * keys flying it (`gestures.fly`). Both work on the orbit's angles (`math.ts`' convention: `[radius, theta, phi]`, the eye's offset from
 * the target) and its target, `center`, which the orbit then writes as it always does.
 */

/** The keys of the held flight, by `KeyboardEvent.code`: right, up the world's up, forward. */
const FLY_KEYS: Readonly<Record<string, readonly [number, number, number]>> = {
  KeyW: [0, 0, 1],
  KeyS: [0, 0, -1],
  KeyD: [1, 0, 0],
  KeyA: [-1, 0, 0],
  KeyE: [0, 1, 0],
  KeyQ: [0, -1, 0],
}

/** The orbit's frame at azimuth `theta` and polar angle `phi`, into `out` (nine numbers): the unit offset from the target to the eye,
 *  the way the polar angle grows, and the camera's right. */
function orbitFrame(out: Float64Array, theta: number, phi: number) {
  const st = Math.sin(theta),
    ct = Math.cos(theta),
    sp = Math.sin(phi),
    cp = Math.cos(phi)
  out[0] = sp * st
  out[1] = cp
  out[2] = sp * ct
  out[3] = cp * st
  out[4] = -sp
  out[5] = cp * ct
  out[6] = ct
  out[7] = 0
  out[8] = -st
  return out
}

const before = new Float64Array(9),
  after = new Float64Array(9),
  share = new Float64Array(3)

/**
 * Turns the target `center` about `pivot` as the eye turns about the target from `theta`, `phi` to the angles `spherical` holds: the
 * target's offset from the pivot, read in the orbit's frame before the turn, is laid in its frame after it. A turn about the vertical and
 * one about the camera's right turn that frame whole, so eye and target turn rigidly together and the target stays on the line of sight.
 */
export function turnTarget(
  center: Float64Array,
  pivot: Vector3,
  spherical: ArrayLike<number>,
  theta: number,
  phi: number,
) {
  orbitFrame(before, theta, phi)
  orbitFrame(after, spherical[1], spherical[2])
  const x = center[0] - pivot.x,
    y = center[1] - pivot.y,
    z = center[2] - pivot.z
  for (let k = 0; k < 3; k++)
    share[k] = x * before[3 * k] + y * before[3 * k + 1] + z * before[3 * k + 2]
  center[0] = pivot.x
  center[1] = pivot.y
  center[2] = pivot.z
  for (let i = 0; i < 3; i++)
    center[i] += share[0] * after[i] + share[1] * after[3 + i] + share[2] * after[6 + i]
}

/** What the held flight reads and writes of the orbit: its eye, target and offset, its angles and the two steps that read the pose
 *  and write it; its speeds and its height. */
export interface FlightOrbit {
  base: ControlBase
  surface: HTMLElement
  position: Float64Array
  center: Float64Array
  offset: Float64Array
  spherical: Float64Array
  api: { rotateSpeed: number; movementSpeed: number }
  height(): number
  sample(): void
  clamp(): void
  apply(): boolean
}

/**
 * THE HELD FLIGHT (`gestures.fly`): while its button is held, a drag turns the view about the eye — the target put back before it at the
 * distance it kept — and W, S, A, D, E and Q move eye and target together at `movementSpeed`, integrated by `update`; let go, the orbit
 * turns about its pivot again. A key pressed while no flight is held is the page's: it is neither heard nor kept from it.
 */
export function heldFlight(orbit: FlightOrbit) {
  const { base, center, position, offset, spherical, api } = orbit
  const keys = new Set<string>()
  const frame = new Float64Array(9)
  let flying = false
  const document = orbit.surface.ownerDocument
  base.listen<KeyboardEvent>(document, 'keydown', (event) => {
    if (!flying || event.ctrlKey || event.metaKey || !FLY_KEYS[event.code]) return
    event.preventDefault()
    if (keys.has(event.code)) return
    keys.add(event.code)
    base.emit()
  })
  base.listen<KeyboardEvent>(document, 'keyup', (event) => {
    if (keys.delete(event.code)) base.emit()
  })
  const land = () => {
    flying = false
    keys.clear()
  }
  base.onPause(land)
  return {
    actions: {
      press: () => void (flying = true),
      release: land,
      drag(dx: number, dy: number) {
        orbit.sample()
        const step = (TAU * api.rotateSpeed) / orbit.height()
        spherical[1] -= dx * step
        spherical[2] -= dy * step
        orbit.clamp()
        fromSpherical(offset, spherical)
        for (let i = 0; i < 3; i++) center[i] = position[i] - offset[i]
        orbit.apply()
      },
    },
    /** Moves eye and target by the keys held over `dt` seconds, along the camera's view and right and the world's up. */
    move(dt: number) {
      if (!flying || !keys.size || !(dt > 0)) return
      orbitFrame(frame, spherical[1], spherical[2])
      const step = api.movementSpeed * dt
      for (const code of keys) {
        const [right, up, forward] = FLY_KEYS[code]
        for (let i = 0; i < 3; i++)
          center[i] += (right * frame[6 + i] - forward * frame[i] + (i === 1 ? up : 0)) * step
      }
    },
  }
}
