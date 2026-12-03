import { MARKS_DEFAULTS, type VehicleMarksOptions } from './vehicleMarks.ts'

/** A vehicle's marks, resolved: every field its value, the pitch its kind's where none is given.
 *  Read by the laying and the vehicle sounds' voicing alone, fetched with the physics family: the
 *  core holds the options' check (`vehicleMarksFault`), never their reading. */
export type VehicleMarks = Readonly<Required<Omit<VehicleMarksOptions, 'treadPitch'>>> & {
  readonly treadPitch: number
}

/** A tyre's tread pitch and a track's link pitch, metres. */
const TREAD_PITCH = { tyre: 0.04, links: 0.15 } as const

/** The marks of a vehicle whose options are `options` (none: every default), its prints a track's
 *  links where `links`. The options are held to be checked (`vehicleMarksFault`). */
export function resolveVehicleMarks(
  options: VehicleMarksOptions | undefined,
  links: boolean,
): VehicleMarks {
  return {
    enabled: options?.enabled ?? MARKS_DEFAULTS.enabled,
    slideStart: options?.slideStart ?? MARKS_DEFAULTS.slideStart,
    slideFull: options?.slideFull ?? MARKS_DEFAULTS.slideFull,
    loadRest: options?.loadRest ?? MARKS_DEFAULTS.loadRest,
    contactWidth: options?.contactWidth ?? MARKS_DEFAULTS.contactWidth,
    treadPitch: options?.treadPitch ?? (links ? TREAD_PITCH.links : TREAD_PITCH.tyre),
  }
}
