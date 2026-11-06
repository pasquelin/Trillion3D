import { BufferAttribute } from '../buffer/attribute.ts'
import { EngineError } from '../../contracts/cache.ts'
import type { Matrix4 } from '../math/matrix4.ts'
import type { Geometry } from '../geometry/geometry.ts'
import type { Material } from '../material/material.ts'
import { drawnCount } from '../math/box3.ts'
import { Mesh } from './mesh.ts'
import type { Object3D } from './object3d.ts'
import { release } from '../../runtime/releasable.ts'

/**
 * A mesh drawn at several placements in one submission: one matrix per placement in
 * `instanceMatrix`, sixteen numbers each, column after column, in the mesh's own frame — each
 * placement stands at the mesh's world times its matrix —, and the first `count` of them drawn.
 * The world draws them all as one object: one material, one shadow and visibility for all, each
 * placement culled and its detail chosen on its own. Write a placement with `setMatrixAt`, a run of
 * them with `setMatrices`, or `instanceMatrix.array` itself then `instanceMatrix.needsUpdate =
 * true` — the runs named by `addUpdateRange`, every placement when none is.
 */
export class InstancedMesh<M extends object = Material> extends Mesh<M> {
  /** Always `true`: tells a mesh drawn at several placements apart. */
  get isInstancedMesh(): true {
    return true
  }
  /** One matrix per placement, column after column; its length is the mesh's capacity. */
  readonly instanceMatrix: BufferAttribute
  #count: number
  constructor(geometry: Geometry, material: M | M[], capacity: number) {
    super(geometry, material)
    if (!Number.isInteger(capacity) || capacity < 0)
      throw invalid('capacity is a whole number of placements', { capacity })
    // Each placement the identity: its diagonal alone written.
    const matrices = new Float32Array(capacity * 16)
    for (let at = 0; at < capacity * 16; at += 16)
      matrices[at] = matrices[at + 5] = matrices[at + 10] = matrices[at + 15] = 1
    this.instanceMatrix = new BufferAttribute(matrices, 16)
    this.instanceMatrix._onChange = () => this.#written()
    this.#count = capacity
  }
  /** How many placements are drawn, the first ones: a whole number up to the capacity. */
  get count() {
    return this.#count
  }
  set count(value: number) {
    const was = this.#count
    if (value === was) return
    if (!Number.isInteger(value) || value < 0 || value > this.instanceMatrix.count)
      throw invalid(`count is a whole number up to ${this.instanceMatrix.count}`, { count: value })
    this.#count = value
    this._link?.instances?.(this, Math.min(was, value), Math.max(was, value) - 1)
  }
  /** Sets placement `index`'s matrix, in the mesh's own frame. */
  setMatrixAt(index: number, matrix: Matrix4) {
    this.#writing(index, 1)
    this.instanceMatrix.array.set(matrix.elements, index * 16)
    this.#told(index, index)
  }
  /** Copies placement `index`'s matrix into `target`. */
  getMatrixAt(index: number, target: Matrix4) {
    this.#writing(index, 1)
    return target.fromArray(this.instanceMatrix.array, index * 16)
  }
  /** Sets the matrices of placements `start` onward from `matrices`, sixteen numbers each, column
   *  after column: a run written at once. */
  setMatrices(matrices: ArrayLike<number>, start = 0) {
    const placements = matrices.length / 16
    if (!Number.isInteger(placements))
      throw invalid('matrices are sixteen numbers each', { length: matrices.length })
    this.#writing(start, placements)
    if (!placements) return
    this.instanceMatrix.array.set(matrices, start * 16)
    this.#told(start, start + placements - 1)
  }
  /** `placements` from `start` lie within the capacity, or are refused by name. */
  #writing(start: number, placements: number) {
    const { count } = this.instanceMatrix
    if (Number.isInteger(start) && start >= 0 && start + placements <= count) return
    throw invalid(`placements lie from 0 to ${count - 1}`, { start, placements })
  }
  /** Placements `from` to `to` were written: their readers told. */
  #told(from: number, to: number) {
    this.instanceMatrix.version++
    this._link?.instances?.(this, from, to)
  }
  /** `instanceMatrix.array` was written by hand: the runs it names, every placement when none. */
  #written() {
    const { updateRanges, count } = this.instanceMatrix
    if (!updateRanges.length && count) this._link?.instances?.(this, 0, count - 1)
    for (const { start, count: numbers } of updateRanges)
      if (numbers > 0) {
        const to = Math.min(count - 1, Math.floor((start + numbers - 1) / 16))
        this._link?.instances?.(this, Math.max(0, Math.floor(start / 16)), to)
      }
    this.instanceMatrix.clearUpdateRanges()
  }
  protected override blank(): this {
    return new InstancedMesh(this.geometry, this.material, this.instanceMatrix.count) as this
  }
  /** The copy: the placements' matrices and their count come along. */
  override copy(source: Object3D, recursive = true) {
    super.copy(source, recursive)
    if (!(source instanceof InstancedMesh)) return this
    const instanced = source as InstancedMesh<M>
    const from = instanced.instanceMatrix.array
    this.instanceMatrix.array.set(from.subarray(0, this.instanceMatrix.array.length))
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

/** A refusal of a write the instanced mesh cannot take, by name. */
const invalid = (what: string, details: Record<string, unknown>) =>
  new EngineError('INVALID_INSTANCES', `An instanced mesh's ${what}`, details)
