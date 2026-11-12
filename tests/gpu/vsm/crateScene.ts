// The editor's crate under its sun, generated for the self-shadow proof (`crate-self-shadow.gpu.ts`):
// a crate of one metre — a core box 0.9 on a side, five planks 0.14 high and 0.05 thick on each
// side and on the top with gaps of 0.04 between them, four corner posts: 30 boxes, 180 squares,
// 360 triangles (the editor's crate has 5952; no fixture of it exists, and its shadow is cast the
// same way, planks over the gaps between them) — under the editor's sun, set at [3, 6, 4] and
// shining toward the origin at intensity 3, and the editor's view, 1000 × 800, from 1.7, 1.2 and
// 0.9 metres. The boxes are kept as numbers too: the proof finds the point of the crate a pixel
// shows by a ray, and whether another camera sees that point.
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { clamp, clampLowWins } from '../../../packages/math/src/scalar/reals.ts'
import { length3 } from '../../../packages/math/src/vector/vector.ts'
import type { SceneLight } from '../../../packages/sdk-core/src/scene/light/contracts.ts'
import { Vector3 } from '../../../packages/sdk-core/src/world/math/vector3.ts'
import { batisseur, square } from '../../kit/device/sharedSceneProof.ts'

type Triple = [number, number, number]
/** A box of the crate: its centre and its size along x, y and z, metres. */
export type Box = { centre: Triple; size: Triple }

/** The editor's view: its size in pixels, and the camera distances from the crate's centre. */
export const SIZE: [number, number] = [1000, 800]
export const DISTANCES = [1.7, 1.2, 0.9] as const
/** The camera's side of the crate: in front, a little right and above, as the editor's view. */
const TOWARD = new Vector3(0.5, 0.45, 1).normalize()
/** Where the editor's sun stands; it shines toward the origin. */
const SUN_AT: Triple = [3, 6, 4]

/** The crate's boxes: the core, the planks of the four sides and of the top, the corner posts. */
export function crateBoxes(): Box[] {
  const boxes: Box[] = [{ centre: [0, 0, 0], size: [0.9, 0.9, 0.9] }]
  for (const at of [-0.36, -0.18, 0, 0.18, 0.36]) {
    boxes.push({ centre: [0, at, 0.475], size: [0.84, 0.14, 0.05] })
    boxes.push({ centre: [0, at, -0.475], size: [0.84, 0.14, 0.05] })
    boxes.push({ centre: [0.475, at, 0], size: [0.05, 0.14, 0.84] })
    boxes.push({ centre: [-0.475, at, 0], size: [0.05, 0.14, 0.84] })
    boxes.push({ centre: [at, 0.475, 0], size: [0.14, 0.05, 0.84] })
  }
  for (const x of [-0.46, 0.46])
    for (const z of [-0.46, 0.46]) boxes.push({ centre: [x, 0, z], size: [0.08, 1, 0.08] })
  return boxes
}

/** The six faces of `box`, each a unit square (built in the xy plane, facing +z) placed, turned and
 *  stretched onto it. */
function boxFaces({ centre: [x, y, z], size: [sx, sy, sz] }: Box) {
  return [
    { at: [x, y, z + sz / 2], turn: [0, 0, 0], width: sx, height: sy },
    { at: [x, y, z - sz / 2], turn: [0, Math.PI, 0], width: sx, height: sy },
    { at: [x + sx / 2, y, z], turn: [0, HALF_PI, 0], width: sz, height: sy },
    { at: [x - sx / 2, y, z], turn: [0, -HALF_PI, 0], width: sz, height: sy },
    { at: [x, y + sy / 2, z], turn: [-HALF_PI, 0, 0], width: sx, height: sz },
    { at: [x, y - sy / 2, z], turn: [HALF_PI, 0, 0], width: sx, height: sz },
  ]
}

/** The crate as a prepared scene: one opaque, double-sided square a face, each its own surface. */
export function crateScene() {
  const builder = batisseur()
  for (const box of crateBoxes())
    for (const { at, turn, width, height } of boxFaces(box)) {
      const surface = G.standardSurface({ color: 0xa0784a, roughness: 0.8, side: G.DOUBLE_SIDE })
      const mesh = G.mesh(square(0.5), surface)
      mesh.position.set(at[0]!, at[1]!, at[2]!)
      mesh.rotation.set(turn[0]!, turn[1]!, turn[2]!)
      mesh.scale.set(width, height, 1)
      builder.source.add(mesh)
      builder.add(mesh, 'exact-clusters', 0.5)
    }
  return builder.fini()
}

/** The editor's sun, its shadow cast or not. */
export function crateSun(castsShadow: boolean): SceneLight {
  const length = length3(...SUN_AT)
  return {
    id: 'crate-sun',
    kind: 'directional',
    direction: SUN_AT.map((v) => -v / length) as Triple,
    color: [1, 1, 1],
    intensity: 3,
    castsShadow,
  }
}

/** The editor's camera `distance` metres from the crate's centre, looking at it, 50° high. */
export function crateCamera(distance: number) {
  const camera = G.perspectiveCamera(50, SIZE[0] / SIZE[1], 0.02, 50)
  camera.position.copy(TOWARD).multiplyScalar(distance)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld(true)
  return camera
}

/** How far along the ray from `origin` along the unit `direction` it first meets a box of
 *  `boxes`: the slab test of each, `Infinity` for none. */
export function firstHit(origin: Vector3, direction: Vector3, boxes: readonly Box[]) {
  let nearest = Infinity
  const o = [origin.x, origin.y, origin.z],
    d = [direction.x, direction.y, direction.z]
  for (const { centre, size } of boxes) {
    let near = -Infinity,
      far = Infinity
    for (let k = 0; k < 3; k++) {
      const low = centre[k]! - size[k]! / 2,
        high = centre[k]! + size[k]! / 2
      if (Math.abs(d[k]!) < 1e-12) {
        if (o[k]! < low || o[k]! > high) far = -Infinity
        continue
      }
      const a = (low - o[k]!) / d[k]!,
        b = (high - o[k]!) / d[k]!
      // The slab entered at the nearer of `a` and `b`, left at the farther: `near` raised to the
      // one, `far` lowered to the other.
      near = clampLowWins(a, near, b)
      far = clamp(a, b, far)
    }
    if (far >= near && near > 0 && near < nearest) nearest = near
  }
  return nearest
}
