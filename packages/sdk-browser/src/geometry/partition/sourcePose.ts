/**
 * WHERE A PAGE'S STREAMING SOURCE'S SHAPE STANDS IN THE WORLD: its centre, its node's world
 * position carried by the shape's `location`, and the axis its sector opens along, the shape's
 * `axis` — both in the node's frame turned as the node turns, never scaled, as the reference's
 * shape is placed (`FStreamingSourceShapeHelper::ForEachShape`: the source's rotation and
 * location, no scale). On a grid that lies flat the reference projects the shape in 2D
 * (`bProjectIn2D`): the node turned by its yaw alone, the shape's own rotation by its yaw alone, its
 * location's up part dropped — the shape stands at its node's height, its axis on the ground, the
 * way it heads there, the node's forward for one pointing straight up or down. The one pose the
 * partitions' sources (`sourceSet.ts`) and the terrains'
 * (`../../modules/terrain/terrainCode.ts`) read.
 *
 * Cost: O(1), nothing allocated.
 */
import type { StreamingSourceShapeValues } from '../../../../sdk-core/src/contracts/streamingSourceOptions.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { resolveCameraWorld } from '../../camera/world.ts'

const ORIGIN = [0, 0, 0],
  FORWARD = [0, 0, -1]
/** The node's turned axes, unit: right, up and back (its `x`, `y`, `z`). */
const right = [0, 0, 0],
  upward = [0, 0, 0],
  back = [0, 0, 0]

/** `axis` of the world matrix `m`, column `at`, made unit into `out`. */
function unitColumn(m: ArrayLike<number>, at: number, out: number[]) {
  const x = m[4 * at],
    y = m[4 * at + 1],
    z = m[4 * at + 2]
  const length = Math.sqrt(x * x + y * y + z * z) || 1
  out[0] = x / length
  out[1] = y / length
  out[2] = z / length
}

/** The node's axes from its world matrix `m`, unscaled; `flat`, turned by its yaw alone: its
 *  forward on the ground — its up's there for a node looking straight down or up. */
function axesOf(m: ArrayLike<number>, flat: boolean) {
  if (!flat) {
    unitColumn(m, 0, right)
    unitColumn(m, 1, upward)
    unitColumn(m, 2, back)
    return
  }
  let fx = -m[8],
    fz = -m[10]
  if (fx * fx + fz * fz < 1e-12) {
    fx = m[4]
    fz = m[6]
  }
  const length = Math.sqrt(fx * fx + fz * fz) || 1
  fx /= length
  fz /= length
  right[0] = -fz
  right[1] = 0
  right[2] = fx
  upward[0] = back[1] = 0
  upward[1] = 1
  upward[2] = 0
  back[0] = -fx
  back[2] = -fz
}

/** The shape `shape` of a source at `object` — none, its node itself — posed in the world,
 *  projected on the ground when `flat` (`bProjectIn2D`): its centre into `point`, its axis into
 *  `way`. */
export function shapePose(
  object: Object3D,
  shape: StreamingSourceShapeValues | undefined,
  flat: boolean,
  point: number[] | Float64Array,
  way: number[] | Float64Array,
) {
  const m = resolveCameraWorld(object).worldMatrix
  axesOf(m, flat)
  const [x, y, z] = shape?.location ?? ORIGIN
  let [ax, ay, az] = shape?.axis ?? FORWARD
  if (flat) {
    // Its location without its up part, its axis turned by its yaw alone: the way it heads.
    if (ax * ax + az * az < 1e-12) {
      ax = FORWARD[0]
      az = FORWARD[2]
    }
    ay = 0
  }
  const up = flat ? 0 : y
  for (let k = 0; k < 3; k++) {
    point[k] = right[k] * x + upward[k] * up + back[k] * z + m[12 + k]
    way[k] = right[k] * ax + upward[k] * ay + back[k] * az
  }
}
