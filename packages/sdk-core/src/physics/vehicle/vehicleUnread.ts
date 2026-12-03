import type { VehicleSpec, VehicleSpecs } from './vehicleSpec.ts'

/** The options of a kind of vehicle that it never reads, each with why. */
export type VehicleUnreadOptions = {
  // Over the spec's own keys, never a `Record` of them: each keeps its comment in `VehicleSpec`.
  readonly [K in keyof VehicleSpec]?: string
}

/** `names`, each refused for `why`. */
const unread = (why: string, names: readonly (keyof VehicleSpec)[]) =>
  Object.fromEntries(names.map((name) => [name, why])) as VehicleUnreadOptions

/** A motorcycle's lean controller, and a tracked vehicle's tracks, unread by the other kinds. */
const LEAN = unread('it does not lean', [
  'maxLean',
  'leanFrequency',
  'leanDamping',
  'leanStiffness',
  'leanDampingRate',
  'leanIntegral',
  'leanIntegralDecay',
  'leanSmoothing',
  'leanControl',
  'leanSteerLimit',
])
const TRACKS = unread('it has no tracks', [
  'trackTurn',
  'trackGrip',
  'trackSlide',
  'sprockets',
  'trackInertia',
  'trackDamping',
  'trackBrakeTorque',
])
/** A tyre's own, a tracked vehicle's tracks having none. */
const TYRES = unread('it rolls on tracks, not tyres', [
  'brakeTorque',
  'handbrakeTorque',
  'wheelInertia',
  'wheelDamping',
  'longitudinalGrip',
  'lateralGrip',
])
const NO_DIFFERENTIAL = unread('its engine drives its tracks, through no differential', [
  'differentials',
  'limitedSlip',
  'centreLimitedSlip',
])

/**
 * The options each kind of vehicle never reads (`vehicleSettings.cpp`), and why: what a form leaves
 * out of a kind's fields. A kind given one of its own refuses it by name (`RangeError` from `vehicle.*`, from
 * `vehicle.set`, and in a wheel's `wheelSpecs`), never made with the option silently dropped.
 */
export const VEHICLE_UNREAD_OPTIONS: {
  readonly [K in keyof VehicleSpecs]-?: VehicleUnreadOptions
} = Object.freeze({
  car: Object.freeze({ ...TRACKS, ...LEAN }),
  motorcycle: Object.freeze({
    drive: 'its rear wheel drives',
    steerGrip: 'its lean holds its steering to what its speed allows (leanSteerLimit)',
    ...TRACKS,
    antiRoll: 'its two wheels are in line, on no shared axle',
    antiRollBars: 'its two wheels are in line, on no shared axle',
  }),
  tracked: Object.freeze({
    clutch: 'its engine drives its tracks',
    drive: 'the rearmost wheel of each track drives',
    turnRadius: 'it has no steered wheels, it steers by its tracks',
    maxSteerAngle: 'it has no steered wheels, it steers by its tracks',
    steerGrip: 'it has no steered wheels, it steers by its tracks',
    tractionLimit: 'its tracks grip by their own friction, through no tyre',
    antiLock: 'its tracks brake whole, through no tyre',
    antiRoll: 'its wheels carry no anti-roll bars',
    antiRollBars: 'its wheels carry no anti-roll bars',
    ...NO_DIFFERENTIAL,
    ...TYRES,
    ...LEAN,
  }),
})
