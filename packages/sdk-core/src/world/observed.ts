import { createListeners } from '../runtime/listeners.ts'

/**
 * The one change channel every engine-owned value shares. A vector, a rotation or a colour held by
 * a scene object tells its owner when it is written, so a page that moves an object never has to
 * name the frame it wants redrawn: the world hears the write and schedules one. A value nobody
 * holds carries no listener, and a write then costs one null test.
 */
export class Observed {
  /** Who hears every write, once an owner listens (`listen`); never the page. */
  _changes: ReturnType<typeof createListeners<[]>> | null = null
  /** The owner the value is a part of, told first by `heard` (`own`): a scene node's pose, one
   *  function for every node, where a listener of its own made a closure and a set per value. */
  _owner: object | null = null
  _heard: ((owner: never) => void) | null = null

  /** Tells its owner, then the others, when there are any, making nothing (`notify`): a page writes
   *  values at each image. */
  protected _changed(): this {
    this._heard?.(this._owner as never)
    this._changes?.notify()
    return this
  }
}

/** Numbers kept in `elements`, the first three read and written as `x`, `y`, `z`. */
export class ObservedComponents extends Observed {
  readonly elements: Float64Array
  constructor(elements: Float64Array) {
    super()
    this.elements = elements
  }
  /**
   * The numbers live in `store` from now on, the current ones copied in: an owner writing values
   * by the thousand (the physics' drawn poses) keeps them in one flat array, with no object on
   * the way. `store` is as long as `elements`; sharing a fresh copy gives the numbers back.
   */
  _share(store: Float64Array) {
    store.set(this.elements)
    ;(this as { elements: Float64Array }).elements = store
  }
  get x() {
    return this.elements[0]
  }
  set x(value: number) {
    this.elements[0] = value
    this._changed()
  }
  get y() {
    return this.elements[1]
  }
  set y(value: number) {
    this.elements[1] = value
    this._changed()
  }
  get z() {
    return this.elements[2]
  }
  set z(value: number) {
    this.elements[2] = value
    this._changed()
  }
}

/** Hears `value`'s writes after the ones it already tells, so two owners both hear it. A
 *  listener already held is not held twice. */
export function listen(value: Observed, listener: () => void) {
  ;(value._changes ??= createListeners()).subscribe(listener)
}

/** `owner`, of which `value` is a part, is told every write first, by `heard` — one function for
 *  every owner of its kind, no closure made (#1677) —, before the listeners (`listen`). One owner
 *  a value: a scene node's position, quaternion, rotation and scale (`bindPose`). */
export function own<O extends object>(value: Observed, owner: O, heard: (owner: O) => void) {
  value._owner = owner
  value._heard = heard as (owner: never) => void
}

/** Takes `listener` off the value, the other owners kept. */
export function unlisten(value: Observed, listener: () => void) {
  value._changes?.unsubscribe(listener)
}
