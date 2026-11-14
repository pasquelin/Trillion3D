import { Vector3 } from '../../world/math/vector3.ts'
import type { Object3D } from '../../world/object/object3d.ts'
import type { Vehicle } from './vehicle.ts'
import { NOT_GIVEN, WHEEL_AT, WHEEL_ROLE, WHEEL_WORDS } from './vehicleLayout.ts'
import { wheelSpecOf, type VehicleWheelsSpec } from './vehicleWheelSpec.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'

const size = new Vector3()

/** A wheel's radius and width: its spec's where it gives them, else read from the wheel's bounds
 *  in the body's frame at the body's scale. */
function sizeOf(wheel: Object3D, scale: Vector3, { wheelRadius, wheelWidth }: VehicleWheelsSpec) {
  if (wheelRadius === null || wheelWidth === null) {
    // The vehicle refused a wheel without bounds where a size is read from them (`vehicle.ts`).
    wheel.localBounds()!.clone().applyMatrix4(wheel.matrix).getSize(size).multiply(scale)
  }
  return { radius: wheelRadius ?? size.y / 2, width: wheelWidth ?? size.x }
}

/** Each wheel's role (`WHEEL_ROLE`) from where it stands on a vehicle of `kind`: the wheels ahead
 *  of the middle of the wheelbase steer, the rear ones take the handbrake, `drive`'s are driven;
 *  on a tracked vehicle, each side's rearmost drives its track. */
function rolesOf({ kind, spec }: Vehicle, placed: readonly { x: number; z: number }[]) {
  const zs = placed.map((wheel) => wheel.z)
  const middle = (minOf(zs) + maxOf(zs)) / 2
  /** Per side, the rearmost wheel's z: a track's sprocket. */
  const sprocket = (x: number) => maxOf(placed.filter((w) => w.x < 0 === x < 0).map((w) => w.z))
  const drives = {
    front: (z: number) => z < middle,
    rear: (z: number) => z >= middle,
    all: () => true,
  }
  return placed.map(({ x, z }) => {
    if (kind === 'tracked') return z === sprocket(x) ? WHEEL_ROLE.sprocket : 0
    const driven = kind === 'motorcycle' ? z >= middle : drives[spec.drive](z)
    const held = z < middle ? WHEEL_ROLE.steers : WHEEL_ROLE.handbrake
    return held | (driven ? WHEEL_ROLE.driven : 0)
  })
}

/** The words of wheel `i` (`WHEEL_AT`, then its grip points), `placed` with its `role`, its own
 *  fields over the vehicle's, the vehicle's lock `lock`. */
function wheelWords(
  { spec, body }: Vehicle,
  i: number,
  placed: { x: number; y: number; z: number; radius: number; width: number },
  role: number,
  lock: number,
) {
  const own = wheelSpecOf(spec, i),
    given = spec.wheelSpecs[i] ?? {},
    { scale } = body
  const words = new Array<number>(WHEEL_WORDS).fill(0)
  const put = (at: number, ...values: number[]) => values.forEach((v, k) => (words[at + k] = v))
  put(WHEEL_AT.x, placed.x, placed.y, placed.z, placed.radius, placed.width, role)
  put(WHEEL_AT.suspensionFrequency, own.suspensionFrequency, own.suspensionDamping)
  put(WHEEL_AT.suspensionStiffness, own.suspensionStiffness ?? NOT_GIVEN)
  put(WHEEL_AT.suspensionDampingRate, own.suspensionDampingRate ?? NOT_GIVEN)
  put(WHEEL_AT.suspensionTravel, own.suspensionTravel, own.suspensionPreload)
  put(WHEEL_AT.suspensionDirection, ...own.suspensionDirection)
  put(WHEEL_AT.steeringAxis, ...own.steeringAxis, own.camber, own.toe)
  const point = own.suspensionForcePoint && new Vector3(...own.suspensionForcePoint).multiply(scale)
  if (point) put(WHEEL_AT.suspensionForcePoint, 1, ...point.toArray())
  // A wheel's own lock steers it whatever its place; the vehicle's, its steered wheels alone.
  const steers = role & WHEEL_ROLE.steers ? lock : 0
  put(WHEEL_AT.maxSteerAngle, given.maxSteerAngle ?? steers)
  const held = (given.handbrakeTorque ?? null) !== null || (role & WHEEL_ROLE.handbrake) !== 0
  put(WHEEL_AT.brakeTorque, own.brakeTorque ?? NOT_GIVEN)
  put(WHEEL_AT.handbrakeTorque, held ? (own.handbrakeTorque ?? NOT_GIVEN) : 0)
  put(WHEEL_AT.wheelInertia, own.wheelInertia, own.wheelDamping, own.grip)
  put(WHEEL_AT.trackGrip, own.trackGrip, own.trackSlide)
  put(WHEEL_AT.longitudinalGrip, own.longitudinalGrip.length, own.lateralGrip.length)
  return [...words, ...own.longitudinalGrip.flat(), ...own.lateralGrip.flat()]
}

/**
 * A vehicle's wheels as the VEHICLE command carries them, each its words (`WHEEL_AT`) then its
 * grip points, in the body's own frame, read from the wheels as they stand now, their fields their
 * own where `wheelSpecs` gives them; and the lock of its steered wheels, the angle its turning
 * radius asks of its wheelbase (`VehicleSpec`). The body faces −z: the wheels ahead of the middle
 * of the wheelbase are the forward ones.
 */
export function wheelsOf(vehicle: Vehicle) {
  const { kind, body, wheels, spec } = vehicle
  const scale = body.scale
  const placed = wheels.map((wheel, i) => {
    wheel.updateMatrix()
    const centre = wheel.position.clone().multiply(scale)
    return { x: centre.x, y: centre.y, z: centre.z, ...sizeOf(wheel, scale, wheelSpecOf(spec, i)) }
  })
  const zs = placed.map((wheel) => wheel.z)
  const wheelbase = maxOf(zs) - minOf(zs)
  const lock = spec.maxSteerAngle ?? Math.asin(Math.min(1, wheelbase / spec.turnRadius))
  const maxSteer = kind === 'tracked' ? 0 : lock
  const roles = rolesOf(vehicle, placed)
  const words = placed.map((wheel, i) => wheelWords(vehicle, i, wheel, roles[i], maxSteer))
  return { words, maxSteer }
}
