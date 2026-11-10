import { multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { maxStretch } from '../../../../math/src/projection/projectionOracles.ts'
import {
  length3,
  transformDirectionRowOf,
  transformPointRowOf,
} from '../../../../math/src/vector/vector.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { linearPartIdentityDistanceSq } from '../../../../math/src/matrix/singular.ts'
import type { Object3D } from '../object/object3d.ts'

/** Floats of one joint of a palette: the three rows of its affine matrix. */
export const PALETTE_FLOATS = 12

const meshInverse = new Float64Array(16),
  joint = new Float64Array(16)

/**
 * The bones a skinned mesh bends by, and each bone's inverse bind matrix: what takes the mesh from
 * the pose it was modelled in into the bone's frame. A vertex's joint index is a rank in `bones`.
 * Without inverse bind matrices, the bones' poses when the skeleton is made are the bind pose.
 */
export class Skeleton {
  /** Always `true`: tells a skeleton apart. */ readonly isSkeleton = true as const
  /** The nodes that are its joints, in joint order. */ readonly bones: Object3D[]
  /** Sixteen numbers a bone, column-major: the inverse of its world matrix in the bind pose. */
  readonly boneInverses: Float64Array
  /** Each bone's sixteen numbers of `boneInverses`, in joint order, as views made once. */
  readonly inverses: readonly Float64Array[]
  /** Each bone's rank in the file it was read from — a glTF skin's `joints`, a compiled model's
   *  (`ModelBone.index`) —, in joint order: what a ragdoll's part names it by when it names no
   *  bone (`RagdollPart.bone`). `null`: its rank in `bones`. */
  readonly ranks: readonly number[] | null
  constructor(
    bones: Object3D[],
    boneInverses?: ArrayLike<number> | null,
    ranks?: ArrayLike<number> | null,
  ) {
    this.bones = bones
    this.ranks = ranks ? Array.from(ranks) : null
    this.boneInverses = new Float64Array(bones.length * 16)
    if (boneInverses) this.boneInverses.set(Array.from(boneInverses).slice(0, bones.length * 16))
    else
      bones.forEach((bone, j) => {
        bone.updateMatrixWorld(true)
        invertMatrix4(joint, bone.matrixWorld.elements)
        this.boneInverses.set(joint, j * 16)
      })
    this.inverses = bones.map((_, j) => this.boneInverses.subarray(j * 16, j * 16 + 16))
  }

  /**
   * Writes the palette of a mesh placed at `meshWorld` into `out` from `at`: for each joint, the
   * rows of `meshWorld⁻¹ · boneWorld · boneInverse`, which take a bind-pose vertex of the mesh to
   * where its bone carries it, in the mesh's own frame — so the mesh's placement, applied after,
   * draws it where the bone stands whatever the mesh node's own pose. Each bone's world is the
   * one its node holds (`matrixWorld`).
   */
  palette(meshWorld: ArrayLike<number>, out: Float32Array, at = 0) {
    const m = invertMatrix4(meshInverse, meshWorld)
    const m0 = m[0],
      m1 = m[1],
      m2 = m[2],
      m4 = m[4],
      m5 = m[5],
      m6 = m[6],
      m8 = m[8],
      m9 = m[9],
      m10 = m[10],
      m12 = m[12],
      m13 = m[13],
      m14 = m[14]
    for (let j = 0; j < this.bones.length; j++) {
      // Each bone's `elements` read once and multiplied at once: it may compose on read.
      multiplyMatrix4(joint, this.bones[j].matrixWorld.elements, this.inverses[j])
      const x0 = joint[0],
        y0 = joint[1],
        z0 = joint[2],
        w0 = joint[3],
        x1 = joint[4],
        y1 = joint[5],
        z1 = joint[6],
        w1 = joint[7],
        x2 = joint[8],
        y2 = joint[9],
        z2 = joint[10],
        w2 = joint[11],
        x3 = joint[12],
        y3 = joint[13],
        z3 = joint[14],
        w3 = joint[15]
      // `meshInverse · joint` for its three upper rows only — the fourth is never read —, each term
      // `multiplyMatrix4`'s sum (`transformDirectionRowOf` of the column, plus its fourth product),
      // rounded once into the palette; column by column.
      const base = at + j * PALETTE_FLOATS
      out[base] = transformDirectionRowOf(m0, m4, m8, x0, y0, z0) + m12 * w0
      out[base + 4] = transformDirectionRowOf(m1, m5, m9, x0, y0, z0) + m13 * w0
      out[base + 8] = transformDirectionRowOf(m2, m6, m10, x0, y0, z0) + m14 * w0
      out[base + 1] = transformDirectionRowOf(m0, m4, m8, x1, y1, z1) + m12 * w1
      out[base + 5] = transformDirectionRowOf(m1, m5, m9, x1, y1, z1) + m13 * w1
      out[base + 9] = transformDirectionRowOf(m2, m6, m10, x1, y1, z1) + m14 * w1
      out[base + 2] = transformDirectionRowOf(m0, m4, m8, x2, y2, z2) + m12 * w2
      out[base + 6] = transformDirectionRowOf(m1, m5, m9, x2, y2, z2) + m13 * w2
      out[base + 10] = transformDirectionRowOf(m2, m6, m10, x2, y2, z2) + m14 * w2
      out[base + 3] = transformDirectionRowOf(m0, m4, m8, x3, y3, z3) + m12 * w3
      out[base + 7] = transformDirectionRowOf(m1, m5, m9, x3, y3, z3) + m13 * w3
      out[base + 11] = transformDirectionRowOf(m2, m6, m10, x3, y3, z3) + m14 * w3
    }
    return out
  }
}

/**
 * The most a vertex moves under `palette` (`joints` joints from `at`): a vertex of joint `j`'s
 * rest ball — centre `c`, radius `r`, `reach[4j..4j+4]` — goes to `M·v`, which lies within
 * `|M·c − c| + ‖L − I‖·r` of it (`L` the linear part, its norm bounded by the Frobenius norm),
 * and a blend of joints moves it by at most the largest of them. Zero-radius balls still
 * contain a vertex, including at the origin, and must retain their translation reach.
 */
export function paletteReach(
  palette: Float32Array,
  at: number,
  joints: number,
  reach: ArrayLike<number>,
) {
  let most = 0
  for (let j = 0; j < joints && j * 4 + 3 < reach.length; j++) {
    const m = at + j * PALETTE_FLOATS,
      q = j * 4,
      cx = reach[q],
      cy = reach[q + 1],
      cz = reach[q + 2]
    // Each row summed left to right, the centre as read: `distanceVector3`'s reads are its other
    // callers' too, and once they have seen their kinds of array, a joint costs 19 ns, not 12.
    const moved = length3(
      transformPointRowOf(palette[m], palette[m + 1], palette[m + 2], palette[m + 3], cx, cy, cz) -
        cx,
      transformPointRowOf(
        palette[m + 4],
        palette[m + 5],
        palette[m + 6],
        palette[m + 7],
        cx,
        cy,
        cz,
      ) - cy,
      transformPointRowOf(
        palette[m + 8],
        palette[m + 9],
        palette[m + 10],
        palette[m + 11],
        cx,
        cy,
        cz,
      ) - cz,
    )
    // The joint's rows sit where a column-major matrix keeps its columns: the same squares.
    const frobenius = linearPartIdentityDistanceSq(palette, m)
    most = Math.max(most, moved + Math.sqrt(frobenius) * reach[q + 3])
  }
  return most
}

/** The most a joint's linear part stretches a vector (`maxStretch`, its rows read as columns: a
 *  matrix and its transpose share it), one at rest: how far a morph's displacement moves once the
 *  joints carry it. */
export function paletteStretch(palette: Float32Array, at: number, joints: number) {
  let most = 1
  for (let j = 0; j < joints; j++)
    most = Math.max(most, maxStretch(palette, at + j * PALETTE_FLOATS))
  return most
}
