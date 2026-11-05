import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { rayTriangle } from '../../../../math/src/geometry/rayTriangle.ts'
import { transformAffinePoint, transformDirectionRow } from '../../../../math/src/vector/vector.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { meshTriangles } from '../guideObject.ts'
import type { TransformPart } from './transformHandles.ts'
import type { TransformHandle, TransformMode } from './transformMath.ts'

const inverse = new Float64Array(16),
  local = new Float64Array(16),
  origin = new Float64Array(3),
  through = new Float64Array(3)

/**
 * THE HANDLE UNDER THE POINTER, picked on the handles alone, as Unreal's editor picks its widget
 * before the world (`HWidgetAxis`, at `HPP_UI` above `HPP_World`): the ray against the triangles of
 * the shown parts of the mode drawn, the nearest met winning, whatever of the world stands in
 * front — the handles are drawn over it (`Guides.add`, `foreground`). Synchronous, on the CPU: a few
 * thousand triangles, read once in the handles' own frame (`meshTriangles`, as their guide draws
 * them), the ray taken into it.
 */
export function createHandlePick(parts: readonly TransformPart[], root: Object3D) {
  root.updateWorldMatrix(true, true)
  invertMatrix4(inverse, root.matrixWorld.elements)
  const picked = parts.map((part) => {
    // root⁻¹ · mesh: the mesh's pose under the root.
    multiplyMatrix4(local, inverse, part.mesh.matrixWorld.elements)
    return { part, triangles: meshTriangles(part.mesh, local) }
  })
  return (ray: Ray, mode: TransformMode): TransformHandle | null => {
    root.updateWorldMatrix(true, false)
    invertMatrix4(inverse, root.matrixWorld.elements)
    const { origin: o, direction: d } = ray
    transformAffinePoint(origin, inverse, o.x, o.y, o.z)
    for (let r = 0; r < 3; r++) through[r] = transformDirectionRow(inverse, r, d.x, d.y, d.z)
    let best = Infinity,
      found: TransformHandle | null = null
    for (const { part, triangles } of picked) {
      if (part.mode !== mode || !part.mesh.visible) continue
      for (let at = 0; at < triangles.length; at += 9) {
        const t = rayTriangle(origin, through, triangles, at, 0, best)
        if (t < best) {
          best = t
          found = part.handle
        }
      }
    }
    return found
  }
}
