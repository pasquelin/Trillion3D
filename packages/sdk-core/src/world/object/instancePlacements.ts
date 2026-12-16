import { BufferAttribute } from '../buffer/attribute.ts'
import { EngineError } from '../../contracts/cache.ts'
import type { Matrix4 } from '../math/matrix4.ts'
import { noteContentWrite } from '../../scene/core/nodeEdits.ts'

/**
 * THE PLACEMENTS OF AN OBJECT DRAWN AT MANY: one matrix each in the object's own frame, sixteen
 * numbers column after column in one attribute, and the first `count` of them drawn. An instanced
 * mesh (`object.instanced`) and a compiled model's instances (`object.instances`) both hold theirs
 * in an `InstanceMatrices` and answer this interface through it: one check of a run, of a count
 * and of a hand write, one telling of what was written.
 */
export interface InstancePlacements {
  /** One matrix per placement, column after column; its length is the object's capacity. */
  readonly instanceMatrix: BufferAttribute
  /** How many placements are drawn, the first ones: a whole number up to the capacity. */
  count: number
  /** Sets placement `index`'s matrix, in the object's own frame. */
  setMatrixAt(index: number, matrix: Matrix4): void
  /** Copies placement `index`'s matrix into `target`. */
  getMatrixAt(index: number, target: Matrix4): Matrix4
  /** Sets the matrices of placements `start` onward from `matrices`, sixteen numbers each, column
   *  after column: a run written at once. */
  setMatrices(matrices: ArrayLike<number>, start?: number): void
}

/** A refusal of a write `owner` cannot take, by name (`INVALID_INSTANCES`). */
export const invalidInstances = (owner: string, what: string, details: Record<string, unknown>) =>
  new EngineError('INVALID_INSTANCES', `${owner} ${what}`, details)

/**
 * The placements of one object drawn at many (`InstancePlacements`): `capacity` matrices, each the
 * identity at first — its diagonal alone written —, every one drawn; `told(from, to)` hears every
 * run written or drawn otherwise — a write, a hand write (`needsUpdate`, the runs `addUpdateRange`
 * named or every placement), a new count, a placement shown or hidden (`setVisibleAt`) —, and
 * `owner` names the object in a refusal. A capacity, a count, a run, matrices or a visibility it
 * cannot take are refused by name (`INVALID_INSTANCES`), none told. Each of those changes, and each
 * visibility copied (`visibleAs`), is noted a content write of `node`, the object
 * (`noteContentWrite`), whether or not a run is told.
 */
export class InstanceMatrices {
  /** One matrix per placement, column after column: the object's `instanceMatrix`. */
  readonly matrices: BufferAttribute
  readonly #owner: string
  readonly #told: (from: number, to: number) => void
  readonly #node: { readonly index: number }
  #count: number
  /** 1 where a placement is hidden (`setVisibleAt`): made at the first one hidden, `null` while
   *  every one is shown. */
  #hidden: Uint8Array | null = null
  #visibility = 0
  constructor(
    capacity: number,
    owner: string,
    told: (from: number, to: number) => void,
    node: { readonly index: number },
  ) {
    if (!Number.isInteger(capacity) || capacity < 0)
      throw invalidInstances(owner, 'capacity is a whole number of placements', { capacity })
    const values = new Float32Array(capacity * 16)
    for (let at = 0; at < capacity * 16; at += 16)
      values[at] = values[at + 5] = values[at + 10] = values[at + 15] = 1
    this.matrices = new BufferAttribute(values, 16)
    this.matrices._onChange = () => this.#handWritten()
    this.#owner = owner
    this.#told = told
    this.#node = node
    this.#count = capacity
  }
  /** How many placements are drawn, the first ones. */
  get count() {
    return this.#count
  }
  set count(value: number) {
    const was = this.#count
    if (value === was) return
    if (!Number.isInteger(value) || value < 0 || value > this.matrices.count)
      throw invalidInstances(this.#owner, `count is a whole number up to ${this.matrices.count}`, {
        count: value,
      })
    this.#count = value
    noteContentWrite(this.#node)
    this.#told(Math.min(was, value), Math.max(was, value) - 1)
  }
  /** Sets placement `index`'s matrix. */
  setMatrixAt(index: number, matrix: Matrix4) {
    this.setMatrices(matrix.elements, index)
  }
  /** Copies placement `index`'s matrix into `target`. */
  getMatrixAt(index: number, target: Matrix4) {
    this.#within(index, 1)
    return target.fromArray(this.matrices.array, index * 16)
  }
  /** Moves at each placement shown or hidden (`setVisibleAt`, `visibleAs`), which neither the
   *  matrices' version nor the count does: a reader that holds which are shown reads them again
   *  when it moved. */
  get visibility() {
    return this.#visibility
  }
  /** Whether placement `index` is shown (`setVisibleAt`). */
  visibleAt(index: number) {
    this.#within(index, 1)
    return this.#hidden?.[index] !== 1
  }
  /** Shows or hides placement `index`, told as a run of it alone when that changes it. */
  setVisibleAt(index: number, visible: boolean) {
    if (typeof visible !== 'boolean')
      throw invalidInstances(this.#owner, 'visibility is true or false', { visible })
    if (this.visibleAt(index) === visible) return
    ;(this.#hidden ??= new Uint8Array(this.matrices.count))[index] = visible ? 0 : 1
    this.#visibility++
    noteContentWrite(this.#node)
    this.#told(index, index)
  }
  /** Shows and hides the placements as `source` does, any past its capacity shown; told by the
   *  caller's write of every placement. */
  visibleAs(source: InstanceMatrices) {
    const from = source.#hidden
    if (!from && !this.#hidden) return
    const hidden = (this.#hidden ??= new Uint8Array(this.matrices.count))
    hidden.fill(0)
    if (from) hidden.set(from.subarray(0, hidden.length))
    this.#visibility++
    noteContentWrite(this.#node)
  }
  /** Copies `values`, sixteen numbers each, into the placements from `start`, told as one run. */
  setMatrices(values: ArrayLike<number>, start = 0) {
    const placements = values.length / 16
    if (!Number.isInteger(placements))
      throw invalidInstances(this.#owner, 'matrices are sixteen numbers each', {
        length: values.length,
      })
    this.#within(start, placements)
    if (!placements) return
    this.matrices.array.set(values, start * 16)
    this.matrices.version++
    noteContentWrite(this.#node)
    this.#told(start, start + placements - 1)
  }
  /** `placements` from `start` lie within the capacity, or are refused by name. */
  #within(start: number, placements: number) {
    const { count } = this.matrices
    if (Number.isInteger(start) && start >= 0 && start + placements <= count) return
    throw invalidInstances(this.#owner, `placements lie from 0 to ${count - 1}`, {
      start,
      placements,
    })
  }
  /** The array was written by hand: the runs `addUpdateRange` named, every placement when none,
   *  each told once, the ranges then cleared. */
  #handWritten() {
    noteContentWrite(this.#node)
    const { updateRanges, count } = this.matrices
    if (!updateRanges.length && count) this.#told(0, count - 1)
    for (const { start, count: numbers } of updateRanges)
      if (numbers > 0) {
        const to = Math.min(count - 1, Math.floor((start + numbers - 1) / 16))
        this.#told(Math.max(0, Math.floor(start / 16)), to)
      }
    this.matrices.clearUpdateRanges()
  }
}

/** An object drawn at many that holds its placements (`InstanceMatrices`): what the members
 *  `defineInstancePlacements` installs forward to. */
type HoldsPlacements = { readonly _placements: InstanceMatrices }

/**
 * Installs on `proto`, the prototype of an object drawn at many, the members of
 * `InstancePlacements`, each a forward to the placements it holds (`_placements`), as
 * `defineOffsetSwitches` installs a node's switches: an instanced mesh and a model's instances
 * answer them by one definition.
 */
export function defineInstancePlacements(proto: object) {
  const method = (value: (this: HoldsPlacements, ...args: never[]) => unknown) => ({
    configurable: true,
    writable: true,
    value,
  })
  Object.defineProperties(proto, {
    instanceMatrix: {
      configurable: true,
      get(this: HoldsPlacements) {
        return this._placements.matrices
      },
    },
    count: {
      configurable: true,
      get(this: HoldsPlacements) {
        return this._placements.count
      },
      set(this: HoldsPlacements, value: number) {
        this._placements.count = value
      },
    },
    setMatrixAt: method(function (index: number, matrix: Matrix4) {
      this._placements.setMatrixAt(index, matrix)
    }),
    getMatrixAt: method(function (index: number, target: Matrix4) {
      return this._placements.getMatrixAt(index, target)
    }),
    setMatrices: method(function (matrices: ArrayLike<number>, start?: number) {
      this._placements.setMatrices(matrices, start)
    }),
  })
}
