import { isFiniteNumber, isShare } from '../../../../../math/src/scalar/reals.ts'
import { isRecord, unknownFieldOf } from '../../../contracts/nameMatch.ts'

/**
 * What a vehicle sounds like (`vehicle.set({ sound })`, `VehicleSpec.sound`), each field live:
 * read at the vehicle's next tick, its engine's samples drawn again where its cylinders, strokes or
 * timbre changed.
 */
export interface VehicleSoundOptions {
  /** Whether the vehicle is heard at all. @defaultValue true */
  enabled?: boolean
  /** Its engine's cylinders, 0 to 16, each firing once every `strokes / 2` turns of the crank: the
   *  engine's firing note is `rpm / 60 × cylinders × 2 / strokes` hertz. 0 is a gas turbine, which
   *  fires no pulse: its whine and its roar. `null`, its kind's engine (`VEHICLE_SPECS`): the car's
   *  V8, 8; the motorcycle's four, 4; the tank's gas turbine, 0. @defaultValue null */
  cylinders?: number | null
  /** The strokes of its engine's cycle: 4, a crank's two turns a cycle, or 2, one.
   *  @defaultValue 4 */
  strokes?: 2 | 4
  /** How bright its engine sounds, 0 to 1: 0 a muffled exhaust, its pulses round and low, 1 an
   *  open one, sharp and rich in harmonics. @defaultValue 0.5 */
  timbre?: number
  /** Its every sound's level, engine, tyres and knocks, 0 or more. @defaultValue 1 */
  volume?: number
}

/** A vehicle's sound, resolved: every field its value, its cylinders its kind's where none is
 *  given; whether it is heard, read from its options alone (`voiceVehicle`). */
export type VehicleSound = Readonly<
  Required<Omit<VehicleSoundOptions, 'cylinders' | 'enabled'>>
> & {
  readonly cylinders: number
}

/** The sound's defaults but the cylinders and its word. */
const DEFAULTS = { strokes: 4, timbre: 0.5, volume: 1 } as const

/** The fields a vehicle's sound holds. */
const FIELDS: readonly string[] = [...Object.keys(DEFAULTS), 'cylinders', 'enabled']

/** The most cylinders an engine is given: the sixteen of the largest production car engines. */
const MOST_CYLINDERS = 16

/** Each kind's cylinders, read from its machine (`VEHICLE_SPECS`): the sports car's 5.7-litre V8,
 *  the street motorcycle's 900 cm³ four, the tank's gas turbine, which has none. */
const CYLINDERS = { car: 8, motorcycle: 4, tracked: 0 } as const

/** The first fault of `options` (`VehicleSoundOptions`), in words; none for options a vehicle
 *  takes. An unknown field is one. */
export function vehicleSoundFault(options: VehicleSoundOptions | undefined): string | undefined {
  if (options === undefined) return undefined
  if (!isRecord(options)) return 'sound is an object'
  const unknown = unknownFieldOf(options, FIELDS)
  if (unknown !== undefined) return `sound has no field ${unknown}`
  const { enabled, cylinders, strokes, timbre, volume } = options
  if (enabled !== undefined && typeof enabled !== 'boolean') return 'sound.enabled is a boolean'
  if (
    cylinders != null &&
    !(
      isFiniteNumber(cylinders) &&
      Number.isInteger(cylinders) &&
      cylinders >= 0 &&
      cylinders <= MOST_CYLINDERS
    )
  )
    return `sound.cylinders is a whole number from 0 to ${MOST_CYLINDERS}, or null`
  if (strokes !== undefined && strokes !== 2 && strokes !== 4) return 'sound.strokes is 2 or 4'
  if (timbre !== undefined && !isShare(timbre)) return 'sound.timbre lies in [0, 1]'
  if (volume !== undefined && !(isFiniteNumber(volume) && volume >= 0))
    return 'sound.volume is a finite number of at least 0'
  return undefined
}

/** The sound of a vehicle of `kind` whose options are `options` (none: every default). The options
 *  are held to be checked (`vehicleSoundFault`). */
export function resolveVehicleSound(
  options: VehicleSoundOptions | undefined,
  kind: keyof typeof CYLINDERS,
): VehicleSound {
  return {
    cylinders: options?.cylinders ?? CYLINDERS[kind],
    strokes: options?.strokes ?? DEFAULTS.strokes,
    timbre: options?.timbre ?? DEFAULTS.timbre,
    volume: options?.volume ?? DEFAULTS.volume,
  }
}
