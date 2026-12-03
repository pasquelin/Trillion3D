import { toSpherical } from '../../../../math/src/vector/spherical.ts'
import { length2, normalizeVector2 } from '../../../../math/src/vector/vector.ts'
import { Observed } from '../observed.ts'
import type { XYLike } from './likes.ts'

/** The two numbers `normalize` hands to `normalizeVector2`. */
const plane = /* @__PURE__ */ new Float64Array(2)

/** A point in the plane: texture repeat and offset, lathe profiles, shape outlines. */
export class Vector2 extends Observed {
  /** Always `true`: tells a 2D vector apart from anything else. */
  readonly isVector2 = true as const
  private _x: number
  private _y: number

  // Observed accessors spelled out per public class: `Euler` has the same `x`/`y` pair but a
  // different contract (angles plus an order), and a shared base would change both prototypes.
  constructor(x = 0, y = 0) {
    super()
    this._x = x
    this._y = y
  }
  /** Left to right. */
  get x() {
    return this._x
  }
  set x(value: number) {
    this._x = value
    this._changed()
  }
  /** Bottom to top. */
  get y() {
    return this._y
  }
  set y(value: number) {
    this._y = value
    this._changed()
  }
  /** Sets both numbers. */
  set(x: number, y: number) {
    this._x = x
    this._y = y
    return this._changed()
  }
  /** Takes the numbers of another 2D vector. */
  copy(v: XYLike) {
    return this.set(v.x, v.y)
  }
  /** A new 2D vector with the same numbers. */
  clone() {
    return new Vector2(this._x, this._y)
  }
  /** Adds another 2D vector. */
  add(v: XYLike) {
    return this.set(this._x + v.x, this._y + v.y)
  }
  /** Takes another 2D vector away. */
  sub(v: XYLike) {
    return this.set(this._x - v.x, this._y - v.y)
  }
  /** Multiplies both numbers by `s`. */
  multiplyScalar(s: number) {
    return this.set(this._x * s, this._y * s)
  }
  /** How long the 2D arrow is (`length2`). */
  length() {
    return length2(this._x, this._y)
  }
  /** Keeps the direction, makes the length 1; a zero vector stays zero. */
  normalize() {
    plane[0] = this._x
    plane[1] = this._y
    normalizeVector2(plane)
    return this.set(plane[0], plane[1])
  }
  /** How far it is from another 2D point. */
  distanceTo(v: XYLike) {
    return length2(this._x - v.x, this._y - v.y)
  }
  /** Reads two numbers from a list. */
  fromArray(array: ArrayLike<number>, offset = 0) {
    return this.set(array[offset], array[offset + 1])
  }
  /** The two numbers as a list. */
  toArray(): [number, number] {
    return [this._x, this._y]
  }
}

/** Four numbers: a homogeneous point, a viewport, a plane's coefficients. */
export class Vector4 {
  /** Always `true`: tells a 4D vector apart from anything else. */
  readonly isVector4 = true as const
  /** The first number. */
  x: number
  /** The second number. */
  y: number
  /** The third number. */
  z: number
  /** The fourth number. */
  w: number
  constructor(x = 0, y = 0, z = 0, w = 1) {
    this.x = x
    this.y = y
    this.z = z
    this.w = w
  }
  /** Sets all four numbers. */
  set(x: number, y: number, z: number, w: number) {
    this.x = x
    this.y = y
    this.z = z
    this.w = w
    return this
  }
  /** Takes the numbers of another 4D vector. */
  copy(v: { x: number; y: number; z: number; w: number }) {
    return this.set(v.x, v.y, v.z, v.w)
  }
  /** A new 4D vector with the same numbers. */
  clone() {
    return new Vector4(this.x, this.y, this.z, this.w)
  }
  /** The four numbers as a list. */
  toArray(): [number, number, number, number] {
    return [this.x, this.y, this.z, this.w]
  }
}

/** The point read and the `[radius, theta, phi]` written by `setFromVector3`. */
const offset = /* @__PURE__ */ new Float64Array(3),
  angles = /* @__PURE__ */ new Float64Array(3)

/** A direction and a distance, in the convention of `spherical.ts`. */
export class Spherical {
  /** The distance from the centre. */
  radius: number
  /** The angle down from straight up, in radians. */
  phi: number
  /** The angle around the up axis, in radians. */
  theta: number
  constructor(radius = 1, phi = 0, theta = 0) {
    this.radius = radius
    this.phi = phi
    this.theta = theta
  }
  /** Sets the distance and both angles. */
  set(radius: number, phi: number, theta: number) {
    this.radius = radius
    this.phi = phi
    this.theta = theta
    return this
  }
  /** The distance and angles of a 3D point. */
  setFromVector3(v: { x: number; y: number; z: number }) {
    offset[0] = v.x
    offset[1] = v.y
    offset[2] = v.z
    angles[0] = 0
    angles[1] = this.theta
    angles[2] = this.phi
    const [radius, theta, phi] = toSpherical(angles, offset)
    return this.set(radius, radius === 0 ? 0 : phi, radius === 0 ? 0 : theta)
  }
  /** A new direction with the same numbers. */
  clone() {
    return new Spherical(this.radius, this.phi, this.theta)
  }
}
