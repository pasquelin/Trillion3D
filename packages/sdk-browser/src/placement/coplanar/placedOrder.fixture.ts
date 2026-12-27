import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { placedSerial } from './placedSerial.ts'

/** The number `node` was placed with in the scene's order (`placedSerial`), a new one where it holds none. */
export function placedOrder(node: Object3D) {
  const out = new Float64Array(2)
  placedSerial(out, node, undefined, 0, 0, true)
  return out[0]!
}
