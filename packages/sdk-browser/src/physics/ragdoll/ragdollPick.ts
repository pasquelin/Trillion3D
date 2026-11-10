/**
 * A ray against a ragdoll's guides (`helper.ragdoll`), as the Physics Asset editor picks a body or
 * a constraint by their hit proxies (`HPhysicsAssetEditorEdBoneProxy`,
 * `HPhysicsAssetEditorEdConstraintProxy`): each capsule met exactly — its cylinder and its two
 * caps —, each joint's cone by the triangles of its drawn surface, open at its base, the nearest met
 * winning, a hidden one passed by. Read in each guide's own frame, its pose as it stands, on the
 * CPU: a few dozen shapes; nothing allocated but the answer.
 */
import { rayTriangle } from '../../../../math/src/geometry/rayTriangle.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { transformAffinePoint, transformDirectionRow } from '../../../../math/src/vector/vector.ts'
import type { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { RagdollPick, RagdollPickKind } from './ragdollTypes.ts'

/** What a pick reads of one part's guides: its capsule's mesh, half height and radius along its
 *  y; its joint's cone's mesh and the triangles of its surface in that mesh's frame, none for the
 *  root. */
export interface PickedPart {
  capsule: Object3D
  half: number
  radius: number
  cone: Object3D | null
  triangles: Float64Array
}

/** The ray in the frame of the guide read now: its origin and its direction, as long as the
 *  world's unit one — its parameter the world's distance in a frame of no scale. */
const inverse = new Float64Array(16),
  origin = new Float64Array(3),
  through = new Float64Array(3)

/** `ray` taken into `node`'s frame as it stands (`origin`, `through`). */
function into(node: Object3D, ray: Ray) {
  invertMatrix4(inverse, node.matrixWorld.elements)
  const { origin: o, direction: d } = ray
  transformAffinePoint(origin, inverse, o.x, o.y, o.z)
  for (let r = 0; r < 3; r++) through[r] = transformDirectionRow(inverse, r, d.x, d.y, d.z)
}

/** The ray parameter where the ray first meets the sphere of `radius` centred at `y` on the y
 *  axis; Infinity for a miss, or a meeting behind its start. */
function sphereAhead(y: number, radius: number) {
  const ox = origin[0],
    oy = origin[1] - y,
    oz = origin[2]
  const dx = through[0],
    dy = through[1],
    dz = through[2]
  const a = dx * dx + dy * dy + dz * dz,
    b = ox * dx + oy * dy + oz * dz
  const disc = b * b - a * (ox * ox + oy * oy + oz * oz - radius * radius)
  if (!(a > 0) || disc < 0) return Infinity
  const t = (-b - Math.sqrt(disc)) / a
  return t >= 0 ? t : Infinity
}

/** The ray parameter where the ray first meets the capsule along y of half height `half` and
 *  `radius`: the first of its cylinder's side, within its length, and its two caps' spheres — the
 *  entry into their union. Infinity for a miss. */
function capsuleAhead(half: number, radius: number) {
  let best = Math.min(sphereAhead(half, radius), sphereAhead(-half, radius))
  const ox = origin[0],
    oz = origin[2],
    dx = through[0],
    dz = through[2]
  const a = dx * dx + dz * dz,
    b = ox * dx + oz * dz
  const disc = b * b - a * (ox * ox + oz * oz - radius * radius)
  if (a > 0 && disc >= 0) {
    const t = (-b - Math.sqrt(disc)) / a
    if (t >= 0 && t < best && Math.abs(origin[1] + t * through[1]) <= half) best = t
  }
  return best
}

/** Whether `node` and every node above it up to `root` are shown. */
function shown(node: Object3D, root: Object3D) {
  for (let at: Object3D | null = node; at && at !== root.parent; at = at.parent)
    if (!at.visible) return false
  return true
}

/** The ray parameter where the ray first meets `triangles` (nine numbers each), below `best`. */
function trianglesAhead(triangles: Float64Array, best: number) {
  for (let at = 0; at < triangles.length; at += 9)
    best = rayTriangle(origin, through, triangles, at, 0, best)
  return best
}

/** The part of `parts` whose shown capsule or cone `ray` (world) meets first, under `root` as it
 *  stands, and how far along the ray; `null` when it meets none. */
export function pickGuides(
  root: Object3D,
  parts: readonly PickedPart[],
  ray: Ray,
): RagdollPick | null {
  root.updateWorldMatrix(true, true)
  let best = Infinity,
    part = -1,
    kind: RagdollPickKind = 'capsule'
  for (let k = 0; k < parts.length; k++) {
    const { capsule, cone, half, radius, triangles } = parts[k]
    if (shown(capsule, root)) {
      into(capsule, ray)
      const t = capsuleAhead(half, radius)
      if (t < best) {
        best = t
        part = k
        kind = 'capsule'
      }
    }
    if (!cone || !shown(cone, root)) continue
    into(cone, ray)
    const t = trianglesAhead(triangles, best)
    if (t < best) {
      best = t
      part = k
      kind = 'cone'
    }
  }
  return part < 0 ? null : { part, kind, distance: best }
}
