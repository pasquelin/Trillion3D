import { rotateByQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import type { FixtureCamera } from './controls.fixture.ts'

/** Where the camera looks: its local -Z, turned by its orientation. */
export const facing = ({ quaternion: q }: Pick<FixtureCamera, 'quaternion'>) =>
  rotateByQuaternion(new Float64Array(3), [q.x, q.y, q.z, q.w], 0, 0, -1)
