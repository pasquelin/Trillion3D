import type { BufferAttribute } from '../buffer/attribute.ts'
import type { Matrix4 } from '../math/matrix4.ts'
import type { Geometry } from '../geometry/geometry.ts'
import type { Material } from '../material/material.ts'
import { drawnCount } from '../math/box3.ts'
import { Mesh } from './mesh.ts'
import type { Object3D } from './object3d.ts'
import { release } from '../../runtime/releasable.ts'
import {
  defineInstancePlacements,
  InstanceMatrices,
  type InstancePlacements,
} from './instancePlacements.ts'

/**
 * A mesh drawn at several placements in one submission: one matrix per placement in
 * `instanceMatrix`, sixteen numbers each, column after column, in the mesh's own frame — each
 * placement stands at the mesh's world times its matrix —, and the first `count` of them drawn.
 * The world draws them all as one object: one material, one shadow and visibility for all, each
 * placement culled and its detail chosen on its own. Write a placement with `setMatrixAt`, a run of
 * them with `setMatrices`, or `instanceMatrix.array` itself then `instanceMatrix.needsUpdate =
 * true` — the runs named by `addUpdateRange`, every placement when none is. `setVisibleAt` hides
 * one placement of the `count` drawn, or shows it again: a write of it alone.
 */
export class InstancedMesh<M extends object = Material>
  extends Mesh<M>
  implements InstancePlacements
{
  /** Always `true`: tells a mesh drawn at several placements apart. */
  get isInstancedMesh(): true {
    return true
  }
  /** @internal Its placements, each run written told to its world (`SceneLink.instances`). */
  private readonly _placements: InstanceMatrices
  constructor(geometry: Geometry, material: M | M[], capacity: number) {
    super(geometry, material)
    this._placements = new InstanceMatrices(
      capacity,
      "An instanced mesh's",
      (from, to) => this._link?.instances?.(this, from, to),
      this,
    )
  }
  /** One matrix per placement, column after column; its length is the mesh's capacity. */
  declare readonly instanceMatrix: BufferAttribute
  /** How many placements are drawn, the first ones: a whole number up to the capacity. */
  declare count: number
  /** Sets placement `index`'s matrix, in the mesh's own frame. */
  declare setMatrixAt: (index: number, matrix: Matrix4) => void
  /** Copies placement `index`'s matrix into `target`. */
  declare getMatrixAt: (index: number, target: Matrix4) => Matrix4
  /** Sets the matrices of placements `start` onward from `matrices`, sixteen numbers each, column
   *  after column: a run written at once. */
  declare setMatrices: (matrices: ArrayLike<number>, start?: number) => void
  /** @internal Moves at each placement shown or hidden (`setVisibleAt`): what a reader that holds
   *  which are shown hears it by. */
  get _visibility() {
    return this._placements.visibility
  }
  /** Whether placement `index` is shown: `true` until `setVisibleAt` hides it. */
  getVisibleAt(index: number) {
    return this._placements.visibleAt(index)
  }
  /**
   * Hides placement `index` (`false`) or shows it again (`true`), its matrix kept: hidden, it is
   * culled as one past `count` is — drawn in no view, casting no shadow —, a write of it alone,
   * the rest untouched. A placement past `count` is drawn either way by none.
   */
  setVisibleAt(index: number, visible: boolean) {
    this._placements.setVisibleAt(index, visible)
  }
  protected override blank(): this {
    return new InstancedMesh(this.geometry, this.material, this.instanceMatrix.count) as this
  }
  /** The copy: the placements' matrices, which are shown, and their count come along. */
  override copy(source: Object3D, recursive = true) {
    super.copy(source, recursive)
    if (!(source instanceof InstancedMesh)) return this
    const instanced = source as InstancedMesh<M>
    const from = instanced.instanceMatrix.array
    this.instanceMatrix.array.set(from.subarray(0, this.instanceMatrix.array.length))
    this._placements.visibleAs(instanced._placements)
    this.instanceMatrix.needsUpdate = true
    this.count = drawnCount({ count: instanced.count, instanceMatrix: this.instanceMatrix })
    return this
  }
  /** Called when the matrices are given back: what a renderer's copy of them listens to. */
  readonly released = new Set<() => void>()
  /** Gives the matrices back; the geometry and the surface are released by their owners. */
  dispose() {
    release(this.released)
  }
}

defineInstancePlacements(InstancedMesh.prototype)

/** The placements `mesh` draws, in order: among its first `count`, those shown (`getVisibleAt`). */
export function shownPlacements(mesh: InstancedMesh<object>) {
  const shown: number[] = []
  for (let at = 0; at < mesh.count; at++) if (mesh.getVisibleAt(at)) shown.push(at)
  return shown
}
