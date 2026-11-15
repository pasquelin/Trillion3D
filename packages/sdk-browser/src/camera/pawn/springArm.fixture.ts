import type { ArmProbe } from '../../../../sdk-core/src/collision/characterSettings.ts'
import type { SpringArmSettings } from '../../../../sdk-core/src/collision/springArmSettings.ts'
import type { Guides } from '../../modules/guides/guideSet.ts'
import { rotatorQuaternion } from './armRotation.ts'
import { createArmBuffers } from './armMount.ts'
import { createSpringArm, type ArmMount } from './springArm.ts'

/** Radians in a degree. */
const DEGREE = Math.PI / 180

/** A turn of `[pitch, yaw, roll]` degrees, as the arm reads one. */
function turnOf(pitch = 0, yaw = 0, roll = 0) {
  const rotator = Float64Array.of(pitch * DEGREE, yaw * DEGREE, roll * DEGREE)
  return { rotator, quaternion: rotatorQuaternion(new Float64Array(4), rotator) }
}

/** An arm hung at `pivot`, the look turned `lookYaw` degrees and pitched `lookPitch`, its parent
 *  turned as `parent` (`[pitch, yaw, roll]` degrees). */
export const mountAt = (
  pivot: number[],
  lookYaw = 0,
  lookPitch = 0,
  parent: [number, number, number] = [0, 0, 0],
): ArmMount => ({
  pivot: Float64Array.from(pivot),
  look: turnOf(lookPitch, lookYaw),
  parent: turnOf(...parent),
})

/**
 * A spring arm under `settings` on buffers of its own, as a controller holds one: `place` writes the
 * mount given into them and places the arm; `out` is what it wrote. A test that writes a setting
 * tells the arm (`arm.heard`), as the world's controls do.
 */
export function armUnder(
  settings: SpringArmSettings,
  changed: () => void = () => {},
  guides: () => Guides | null = () => null,
) {
  const buffers = createArmBuffers()
  const arm = createSpringArm(settings, buffers, changed, guides)
  const { mount } = buffers
  return {
    arm,
    out: buffers.armPose,
    place(at: ArmMount, delta: number, probe?: ArmProbe) {
      mount.pivot.set(at.pivot)
      for (const turn of ['look', 'parent'] as const) {
        mount[turn].rotator.set(at[turn].rotator)
        mount[turn].quaternion.set(at[turn].quaternion)
      }
      arm.place(delta, probe)
    },
  }
}
