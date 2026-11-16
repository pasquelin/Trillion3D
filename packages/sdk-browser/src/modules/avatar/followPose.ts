import { controlPose, type ControlPose } from '../../camera/controls/pose.ts'
import type { ControlCamera } from '../../camera/controls/types.ts'

/** The world's camera changed: `pose` reads and writes `camera` from now on, its `object`
 *  included — the one pose every part of a controller holds (its head, its arm), its members made
 *  again over the new camera. */
export const followPose = (pose: ControlPose, camera: ControlCamera) =>
  Object.assign(pose, controlPose(camera))
