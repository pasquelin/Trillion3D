import { SOUND_DEFAULTS, type VehicleSoundOptions } from '../options/vehicleSoundOptions.ts'

/** A vehicle's sound, resolved: every field its value, its cylinders its kind's where none is
 *  given; whether it is heard, read from its options alone (`voiceVehicle`). Read by the voicing
 *  alone, fetched with the physics family: the core holds the options' check (`vehicleSoundFault`),
 *  never their reading. */
export type VehicleSound = Readonly<
  Required<Omit<VehicleSoundOptions, 'cylinders' | 'enabled'>>
> & {
  readonly cylinders: number
}

/** Each kind's cylinders, read from its machine (`VEHICLE_SPECS`): the sports car's 5.7-litre V8,
 *  the street motorcycle's 900 cm³ four, the tank's gas turbine, which has none. */
const CYLINDERS = { car: 8, motorcycle: 4, tracked: 0 } as const

/** The sound of a vehicle of `kind` whose options are `options` (none: every default). The options
 *  are held to be checked (`vehicleSoundFault`). */
export function resolveVehicleSound(
  options: VehicleSoundOptions | undefined,
  kind: keyof typeof CYLINDERS,
): VehicleSound {
  return {
    cylinders: options?.cylinders ?? CYLINDERS[kind],
    strokes: options?.strokes ?? SOUND_DEFAULTS.strokes,
    timbre: options?.timbre ?? SOUND_DEFAULTS.timbre,
    volume: options?.volume ?? SOUND_DEFAULTS.volume,
  }
}
