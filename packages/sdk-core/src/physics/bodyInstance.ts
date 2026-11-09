import { MAX_ANGULAR_VELOCITY } from './layout.ts'
import type { PhysicsBodyOptions } from './options.ts'

/** What a rigid body is made with beyond its shape and matter, as Unreal's `BodyInstance` sets it:
 *  its fastest spin, its centre of mass moved, its inertia scaled, whether it starts awake. */
export interface BodyInstanceSettings {
  /** Fastest spin, rad/s. */ readonly maxAngularVelocity: number
  /** The centre of mass moved off the shape's, metres in the object's frame before its scale. */
  readonly centerOfMassOffset: readonly [number, number, number]
  /** The inertia as if the shape were stretched by these along the object's axes. */
  readonly inertiaScale: readonly [number, number, number]
  /** Whether a dynamic body is simulated from the start. */ readonly startAwake: boolean
}

/** What a body is made with where it names none — 20π rad/s, no offset, scales of 1, awake —: the
 *  one source of these defaults, read by the body, the command that adds it and the schema. */
export const BODY_INSTANCE_DEFAULTS: BodyInstanceSettings = /* @__PURE__ */ Object.freeze({
  maxAngularVelocity: MAX_ANGULAR_VELOCITY,
  centerOfMassOffset: Object.freeze([0, 0, 0] as const),
  inertiaScale: Object.freeze([1, 1, 1] as const),
  startAwake: true,
})

/** Whether `value` is three finite numbers, each above 0 where `positive`. */
const isTriple = (value: readonly number[], positive: boolean) =>
  value.length === 3 && value.every((n) => Number.isFinite(n) && (!positive || n > 0))

/**
 * The settings `options` gives (`PhysicsBodyOptions`), every one left out at its default
 * (`BODY_INSTANCE_DEFAULTS`), frozen. Throws `RangeError` on a spin not above 0, an offset not
 * three finite numbers, a scale not three numbers above 0.
 */
export function bodyInstanceOf(options: PhysicsBodyOptions): BodyInstanceSettings {
  const d = BODY_INSTANCE_DEFAULTS
  const {
    maxAngularVelocity = d.maxAngularVelocity,
    centerOfMassOffset = d.centerOfMassOffset,
    inertiaScale = d.inertiaScale,
    startAwake = d.startAwake,
  } = options
  if (!(maxAngularVelocity > 0 && maxAngularVelocity < Infinity))
    throw new RangeError(`A body's maxAngularVelocity is above 0 rad/s, not ${maxAngularVelocity}.`)
  if (!isTriple(centerOfMassOffset, false))
    throw new RangeError(
      `A body's centerOfMassOffset is three finite numbers: ${centerOfMassOffset}.`,
    )
  if (!isTriple(inertiaScale, true))
    throw new RangeError(`A body's inertiaScale is three numbers above 0: ${inertiaScale}.`)
  return Object.freeze({
    maxAngularVelocity,
    centerOfMassOffset: Object.freeze([...centerOfMassOffset] as [number, number, number]),
    inertiaScale: Object.freeze([...inertiaScale] as [number, number, number]),
    startAwake: startAwake !== false,
  })
}
