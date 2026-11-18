import { isFiniteNumber, isShare } from '../../../../../math/src/scalar/reals.ts'
import { isRecord, unknownFieldOf } from '../../../contracts/nameMatch.ts'

/**
 * WHAT A VEHICLE'S TYRES MARK THE GROUND WITH (`vehicle.set({ marks })`, `VehicleSpec.marks`), each
 * field live: read at the vehicle's next step, the vehicle never made again.
 */
export interface VehicleMarksOptions {
  /** Whether its tyres mark the ground at all. @defaultValue true */
  enabled?: boolean
  /** The sliding speed over the ground, m/s, under which a tyre lays no rubber: the slide's
   *  hypotenuse along and across the tyre. @defaultValue 1.5 @unit metresPerSecond */
  slideStart?: number
  /** The sliding speed, m/s, past which a tyre lays all its rubber (`marksMaxOpacity` on its rest
   *  load); between `slideStart` and it, a smooth step. @defaultValue 6 @unit metresPerSecond */
  slideFull?: number
  /** The load, N, a tyre lays its full share on: a tyre loaded `k` times it lays `2k / (1 + k)` of
   *  its share — half the load, two thirds of it; twice the load, four thirds. `null`, the mean
   *  load of its wheels on the ground at each step: the vehicle's weight shared. @defaultValue null
   *  @unit newtons */
  loadRest?: number | null
  /** The share of a wheel's width that touches the ground and marks it (`wheelWidth`), 0 to 1;
   *  a strip's ends reach half of it ahead and behind, the contact's length taken as its width.
   *  @defaultValue 0.85 */
  contactWidth?: number
  /** Metres between two blocks of a tyre's tread, or two links of a track: the pattern its print
   *  leaves on soft ground. `null`, the kind's own: 0.04 for a tyre, 0.15 for a track.
   *  @defaultValue null @unit metres */
  treadPitch?: number | null
}

/** A vehicle's marks, resolved: every field its value, the pitch its kind's where none is given. */
export type VehicleMarks = Readonly<Required<Omit<VehicleMarksOptions, 'treadPitch'>>> & {
  readonly treadPitch: number
}

/** The marks' defaults but the pitch. */
const DEFAULTS = {
  enabled: true,
  slideStart: 1.5,
  slideFull: 6,
  loadRest: null,
  contactWidth: 0.85,
} as const

/** The fields a vehicle's marks hold. */
const FIELDS: readonly string[] = [...Object.keys(DEFAULTS), 'treadPitch']

/** A tyre's tread pitch and a track's link pitch, metres. */
const TREAD_PITCH = { tyre: 0.04, links: 0.15 } as const

/** A positive finite number. */
const positive = (value: unknown): value is number => isFiniteNumber(value) && value > 0

/** The first fault of `options` (`VehicleMarksOptions`), in words; none for options a vehicle
 *  takes. An unknown field is one. */
export function vehicleMarksFault(options: VehicleMarksOptions | undefined): string | undefined {
  if (options === undefined) return undefined
  if (!isRecord(options)) return 'marks is an object'
  const unknown = unknownFieldOf(options, FIELDS)
  if (unknown !== undefined) return `marks has no field ${unknown}`
  const { enabled, slideStart, slideFull, loadRest, contactWidth, treadPitch } = options
  if (enabled !== undefined && typeof enabled !== 'boolean') return 'marks.enabled is a boolean'
  // Read as the page gave them: any value, a number checked as one.
  const start = slideStart ?? DEFAULTS.slideStart,
    full = slideFull ?? DEFAULTS.slideFull
  if (!(isFiniteNumber(start) && start >= 0 && positive(full) && full > start))
    return 'marks.slideStart is at least 0 and below marks.slideFull, a finite number'
  if (loadRest != null && !positive(loadRest)) return 'marks.loadRest is above 0, or null'
  const width = contactWidth ?? DEFAULTS.contactWidth
  if (!(isShare(width) && width > 0)) return 'marks.contactWidth lies in (0, 1]'
  if (treadPitch != null && !positive(treadPitch)) return 'marks.treadPitch is above 0, or null'
  return undefined
}

/** The marks of a vehicle whose options are `options` (none: every default), its prints a track's
 *  links where `links`. The options are held to be checked (`vehicleMarksFault`). */
export function resolveVehicleMarks(
  options: VehicleMarksOptions | undefined,
  links: boolean,
): VehicleMarks {
  return {
    enabled: options?.enabled ?? DEFAULTS.enabled,
    slideStart: options?.slideStart ?? DEFAULTS.slideStart,
    slideFull: options?.slideFull ?? DEFAULTS.slideFull,
    loadRest: options?.loadRest ?? DEFAULTS.loadRest,
    contactWidth: options?.contactWidth ?? DEFAULTS.contactWidth,
    treadPitch: options?.treadPitch ?? (links ? TREAD_PITCH.links : TREAD_PITCH.tyre),
  }
}
