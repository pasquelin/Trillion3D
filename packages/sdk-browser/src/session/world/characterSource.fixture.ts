import type {
  CharacterBody,
  CharacterSettings,
} from '../../../../sdk-core/src/collision/characterSettings.ts'
import { GRAVITY_PRESETS } from '../../../../sdk-core/src/physics/options.ts'
import type { CharacterSource } from './controls/controlTargets.ts'

/** A physics body reduced to what the controller reads: an endless floor at y = 0, a walk at
 *  the wished speed, a jump at `jumpSpeed`, a fall under Earth's gravity times `gravityScale`;
 *  its arm's sweeps, where given, asked of `probe`. */
function floorBody(settings: CharacterSettings, probe?: CharacterBody['probe']): CharacterBody {
  const feet = new Float64Array(3),
    velocity = new Float64Array(3)
  let grounded = false,
    jumped = false
  return {
    feet,
    velocity,
    probe,
    get onGround() {
      return grounded
    },
    place(x, y, z) {
      feet.set([x, y, z])
      velocity.fill(0)
      grounded = false
    },
    pressJump() {
      if (!grounded) return
      velocity[1] = settings.jumpSpeed
      grounded = false
      jumped = true
    },
    advance(delta, input, events) {
      const speed = settings.walkSpeed
      velocity[0] = input.wishX * speed
      velocity[2] = input.wishZ * speed
      if (jumped) events?.onJump?.()
      jumped = false
      if (!grounded) velocity[1] -= GRAVITY_PRESETS.earth * settings.gravityScale * delta
      for (let k = 0; k < 3; k++) feet[k] += velocity[k] * delta
      grounded = feet[1] <= 0 && velocity[1] <= 0
      if (grounded) [feet[1], velocity[1]] = [0, 0]
      return feet
    },
  }
}

/** The world's physics as the controls see it: running, with a floor body whose arm sweeps are
 *  asked of `probe`, or not running. */
export function floorPhysics(running = true, probe?: CharacterBody['probe']) {
  let listener = () => {}
  const made = (settings: CharacterSettings) => floorBody(settings, probe)
  const source: CharacterSource & { running: boolean; start(): void } = {
    running,
    body: () => (source.running ? made : null),
    watch: (next) => void (listener = next),
    start() {
      source.running = true
      listener()
    },
  }
  return source
}
