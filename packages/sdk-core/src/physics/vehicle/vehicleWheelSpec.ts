/*
 * What each wheel of a vehicle is made of: its spring and damper, its travel and its axes, its
 * size, its lock, its brakes, its spin and its tyre. The vehicle gives every wheel the same
 * (`VehicleSpec`); `wheelSpecs[i]` overrides any of them for its wheel `i`, in the order of
 * `wheels`. The defaults are the physics module's own, but
 * where a machine of `VEHICLE_SPECS` says otherwise (`vehicleSpec.ts`).
 */

/** A point or a direction in the body's own frame: x, y, z. */
export type VehicleVector = readonly [number, number, number]
/** A curve's points, `[x, y]`, x rising. */
export type VehicleCurve = readonly (readonly [number, number])[]

/** The fields of every wheel of a vehicle; `wheelSpecs[i]` overrides each for its wheel `i`. */
export interface VehicleWheelsSpec {
  /** Ride frequency, Hz. @unit hertz */ suspensionFrequency: number
  /** Damping ratio, 0 (none) to 1 (critical). */ suspensionDamping: number
  /** Each wheel's spring rate, N/m, in place of `suspensionFrequency` and `suspensionDamping`,
   *  which may not be given beside it, and given with `suspensionDampingRate`; `null` hangs the
   *  springs by their frequency, as stiff as it asks of the mass each wheel carries.
   *  @defaultValue null */
  suspensionStiffness: number | null
  /** Each wheel's damper, N·s/m, given with `suspensionStiffness`; `null` with it.
   *  @defaultValue null */
  suspensionDampingRate: number | null
  /** Wheel travel from full droop to full bump, m; longer than the sag of the ride frequency on
   *  Earth, `9.81 / (2π suspensionFrequency)²`, or refused: past it the body rests on its bump
   *  stops. Changed, the vehicle is made again. @unit metres */
  suspensionTravel: number
  /** How far each spring is already compressed at full droop, metres, 0 and up: it rests that much
   *  lower, and leaves the ground later. @defaultValue 0 @unit metres */
  suspensionPreload: number
  /** The way each wheel moves as its spring stretches, in the body's frame, pointing down (y below
   *  0), of any length. Changed, the vehicle is made again. @defaultValue [0, -1, 0] */
  suspensionDirection: VehicleVector
  /** Where each wheel's spring and tyre push the body, a point in its frame in metres, its scale
   *  applied; `null` pushes where the tyre touches, the truest with bodies under the wheels.
   *  @defaultValue null @unit metres */
  suspensionForcePoint: VehicleVector | null
  /** The axis a steered wheel turns about, in the body's frame, pointing up (y above 0), of any
   *  length. @defaultValue [0, 1, 0] */
  steeringAxis: VehicleVector
  /** Each wheel's tilt about its forward axis at rest, radians, in (−π/2, π/2): its top out
   *  positive, a left wheel's mirrored. @defaultValue 0 @unit radians */
  camber: number
  /** Each wheel's turn about the vertical at rest, radians, in (−π/2, π/2): its front in (toe-in)
   *  positive, a left wheel's mirrored. @defaultValue 0 @unit radians */
  toe: number
  /** Every wheel's radius, m; `null` reads each wheel's from its bounds (half its height).
   *  Changed, the vehicle is made again. @unit metres */
  wheelRadius: number | null
  /** Every wheel's width, m; `null` reads each wheel's from its bounds (its size along x).
   *  Changed, the vehicle is made again. @unit metres */
  wheelWidth: number | null
  /** The steered wheels' greatest angle, radians, in (0, π/2): the lock, in place of `turnRadius`,
   *  which may not be given beside it; `null` reads the lock from
   *  `turnRadius` and the wheelbase. A wheel's own (`wheelSpecs`) steers that wheel whatever its
   *  place, in [−π/2, π/2]: negative turns it against the wheel (a rear wheel's counter-steer).
   *  Refused on a tracked vehicle. @defaultValue null @unit radians */
  maxSteerAngle: number | null
  /** Each wheel's brake at full pedal, N·m; `null` locks the wheel at `brakeGrip` under its share
   *  of the weight. Refused on a tracked vehicle (`trackBrakeTorque`). @defaultValue null
   *  @unit newtonMetres */
  brakeTorque: number | null
  /** The handbrake on each wheel it holds — the rear ones, or a wheel whose own it is —, N·m;
   *  `null` holds the rear wheels with twice their brake's locking torque. Refused on a tracked
   *  vehicle. @defaultValue null @unit newtonMetres */
  handbrakeTorque: number | null
  /** Each wheel's moment of inertia about its axle, kg·m², above 0: what its engine and its
   *  brakes spin up and slow; a road wheel and its tyre's, 0.9 a car's, 0.6 a motorcycle's.
   *  Refused on a tracked vehicle. @unit kilogramSquareMetres */
  wheelInertia: number
  /** The share of its spin each wheel loses each second to its own drag, 0 and up: its bearings',
   *  seals' and brake pads' rubbing, its tyre's rolling being `rollingResistance`'s. Refused on a
   *  tracked vehicle. @defaultValue 0.04 */
  wheelDamping: number
  /** Each tyre's friction along it by its slip ratio (0 rolling, 1 locked): 1 to
   *  `VEHICLE_LIST_LIMITS.longitudinalGrip` points `[slip, friction]`, slips from 0 rising,
   *  frictions 0 and up; the physics module's 1.2 at
   *  0.06 and 1 from 0.2 by default. Below the slip of its highest friction the tyre grips up to
   *  it — the module holds its wheel rolling —, past it it slides as the curve falls. Refused on a
   *  tracked vehicle. */
  longitudinalGrip: VehicleCurve
  /** Each tyre's friction across it by its slip angle: 1 to `VEHICLE_LIST_LIMITS.lateralGrip`
   *  points `[angle, friction]`, angles in radians from 0 rising; the physics module's 1.2 at 3° and 1 from 20° by default. Refused
   *  on a tracked vehicle. */
  lateralGrip: VehicleCurve
  /** A scale on each tyre's or track's grip, 0 and up: what rain, ice or worn tyres leave of it
   *  (0.7 on a wet road). Set while driving (`vehicle.grip`), the vehicle drives on, its engine,
   *  gear and spin kept. @defaultValue 1 */
  grip: number
  /** A track's friction along itself on firm ground, 0 and up; a tracked vehicle's only.
   *  @defaultValue 1 */
  trackGrip: number
  /** A track's friction across itself on firm ground, 0 and up; a tracked vehicle's only.
   *  @defaultValue 0.5 */
  trackSlide: number
}

/** What a vehicle's wheel `i` overrides of the vehicle's (`VehicleSpec.wheelSpecs`), each field
 *  the vehicle's of the same name for that wheel alone. */
export type WheelSpec = { readonly [K in keyof VehicleWheelsSpec]?: VehicleWheelsSpec[K] }

/** The wheels' fields, by name: what `wheelSpecs[i]` may override. */
const WHEEL_FIELDS: readonly (keyof VehicleWheelsSpec)[] = Object.freeze([
  'suspensionFrequency',
  'suspensionDamping',
  'suspensionStiffness',
  'suspensionDampingRate',
  'suspensionTravel',
  'suspensionPreload',
  'suspensionDirection',
  'suspensionForcePoint',
  'steeringAxis',
  'camber',
  'toe',
  'wheelRadius',
  'wheelWidth',
  'maxSteerAngle',
  'brakeTorque',
  'handbrakeTorque',
  'wheelInertia',
  'wheelDamping',
  'longitudinalGrip',
  'lateralGrip',
  'grip',
  'trackGrip',
  'trackSlide',
])

/** Wheel `i`'s fields: its own where `wheelSpecs[i]` gives them, else the vehicle's. */
export function wheelSpecOf(
  spec: Readonly<VehicleWheelsSpec> & { readonly wheelSpecs: readonly WheelSpec[] },
  i: number,
): Readonly<VehicleWheelsSpec> {
  const own = spec.wheelSpecs[i]
  const resolved = {} as Record<keyof VehicleWheelsSpec, unknown>
  for (const name of WHEEL_FIELDS) {
    const value = own?.[name]
    resolved[name] = value !== undefined ? value : spec[name]
  }
  return resolved as VehicleWheelsSpec
}
