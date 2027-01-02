// A post skinned by two joints and swollen by one morph target, and its rigid twin: what the proofs of the rays that meet a deformed
// mesh draw (`pathTracedDeformPage.ts`, `../reflections/deformedReflectionPage.ts`). The deformed post is at its bind pose
// (`deformed-rest`) or posed (`deformed-posed`: its upper joint carried by `MOVE`, its target at weight 1); its twin (`twin-rest`,
// `twin-posed`) is the same post, no skin and no target, its vertices where the pose puts them, computed on the CPU as the stage
// computes them — the target's move, then the joints' blend —, its normals the post's own, which neither a translation nor a target
// without normals changes.
import { invertMatrix4 } from '../../../packages/math/src/matrix/matrix4Inverse.ts'
import { multiplyMatrix4 } from '../../../packages/math/src/matrix/matrix4.ts'
import { animation } from '../../../packages/sdk-core/src/world/animation/engine.ts'
import { BufferAttribute } from '../../../packages/sdk-core/src/world/buffer/attribute.ts'
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import type { Object3D } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import type { Geometry } from '../../../packages/sdk-core/src/world/geometry/geometry.ts'

type Material = Parameters<typeof object.mesh>[1]

export type PostKind = 'deformed-rest' | 'twin-rest' | 'deformed-posed' | 'twin-posed'

/** The post: its radius and half height, where it stands, how far its upper joint is carried when posed, and its target's
 *  swelling of a vertex (a share of its offset from the axis, and of its height). */
const RADIUS = 0.45,
  HALF = 1.3,
  CENTRE: [number, number, number] = [0, HALF + 0.05, 0],
  MOVE: [number, number, number] = [0.8, 0, 0.35],
  SWELL = { side: 0.5, height: 0.15 }
/** The target's move of the vertex at `(x, y, z)`, in the post's frame. */
const swell = (x: number, y: number, z: number) => [
  SWELL.side * x,
  SWELL.height * y,
  SWELL.side * z,
]
/** The weight of the upper joint on a vertex at height `y`: linear from the foot (0) to the top (1). */
const upper = (y: number) => (y + HALF) / (2 * HALF)

/** The post, skinned and with its target where `deformed`, else rigid with its vertices where the pose puts them (`posed`). */
function postGeometry(deformed: boolean, posed: boolean): Geometry {
  const g = geometry.cylinder(RADIUS, RADIUS, 2 * HALF, 24, 8)
  const at = g.getAttribute('position')!
  if (deformed) {
    const index = new Uint16Array(at.count * 4),
      weight = new Float32Array(at.count * 4),
      delta = new Float32Array(at.count * 3)
    for (let k = 0; k < at.count; k++) {
      const up = upper(at.getY(k))
      index[k * 4 + 1] = 1
      weight[k * 4] = 1 - up
      weight[k * 4 + 1] = up
      delta.set(swell(at.getX(k), at.getY(k), at.getZ(k)), 3 * k)
    }
    g.setAttribute('skinIndex', new BufferAttribute(index, 4))
    g.setAttribute('skinWeight', new BufferAttribute(weight, 4))
    g.morphTargetsRelative = true
    g.morphAttributes.position = [new BufferAttribute(delta, 3)]
    return g
  }
  if (posed)
    for (let k = 0; k < at.count; k++) {
      const [x, y, z] = [at.getX(k), at.getY(k), at.getZ(k)]
      const [dx, dy, dz] = swell(x, y, z),
        up = upper(y)
      at.setXYZ(k, x + dx + up * MOVE[0], y + dy + up * MOVE[1], z + dz + up * MOVE[2])
    }
  return g
}

/** The skeleton of `bones` bound to `mesh` where both stand now: each inverse takes a vertex of the mesh, in its own frame, to its bone's — the bones' own
 *  inverses alone would take the mesh's frame for the world's, and draw it off by its place. */
export function boundSkeleton(mesh: Object3D, bones: Object3D[]) {
  const inverses = new Float64Array(16 * bones.length)
  mesh.updateMatrixWorld(true)
  bones.forEach((bone, j) => {
    bone.updateMatrixWorld(true)
    const bind = inverses.subarray(16 * j, 16 * j + 16)
    invertMatrix4(bind, bone.matrixWorld.elements)
    multiplyMatrix4(bind, bind.slice(), Float64Array.from(mesh.matrixWorld.elements))
  })
  return animation.skeleton(bones, inverses)
}

/** The post of `kind` in `world`, drawn with `surface`: a deformed one's two joints at its centre, the upper carried by `MOVE` and
 *  its target at weight 1 where posed. */
export function deformedPost(
  world: ReturnType<typeof createWorld>,
  kind: PostKind,
  surface: Material,
) {
  const deformed = kind.startsWith('deformed'),
    posed = kind.endsWith('posed')
  const mesh = object.mesh(postGeometry(deformed, posed), surface)
  mesh.position.set(...CENTRE)
  if (!deformed) return mesh
  const bones = [object.group(), object.group()]
  for (const bone of bones) {
    bone.position.set(...CENTRE)
    world.scene.add(bone)
  }
  mesh.skeleton = boundSkeleton(mesh, bones)
  if (posed) {
    bones[1].position.set(CENTRE[0] + MOVE[0], CENTRE[1] + MOVE[1], CENTRE[2] + MOVE[2])
    mesh.morphTargetInfluences![0] = 1
  }
  return mesh
}
