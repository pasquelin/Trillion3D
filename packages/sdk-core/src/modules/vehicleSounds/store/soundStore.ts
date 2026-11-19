import { heldByScene } from '../../../world/object/hangsUnder.ts'
import { VEHICLE_SOUNDS_RULES } from '../../../contracts/vehicleSoundsOptions.ts'
import { resolveSettings } from '../../../contracts/settingRules.ts'
import type { FamilyValues } from '../../../runtime/settingFamilies.ts'
import type { SoundAttenuation, SoundBuffer } from '../../audio/engine.ts'

/** What a vehicle's sounds are to its world's store: let go at once — their nodes taken off the
 *  vehicle, its knocks no longer listened for —, by the module's stop or the vehicle's removal. */
export interface HeldVoices {
  release(): void
}

/** Makes the samples `samples`, of `rate` per second, into a buffer a sound plays: the page's
 *  (`AudioBuffer`, the module's life gives it), `null` where none can be made. */
export type BufferMaker = (samples: Float32Array<ArrayBuffer>, rate: number) => SoundBuffer | null

/** Runs a drawing of samples off the physics' tick, step by step to its end (`Drawing`, each step a
 *  few thousand samples): on a page in slices of a task (`runInSlices`), one drawing after
 *  another, so no frame waits on a whole loop. */
export type SampleScheduler = (steps: Iterator<unknown>) => void

/**
 * A world's vehicle sounds: the module's word (`on`, which its life alone writes; off lets every
 * vehicle's sounds go), the world's clock, the settings the vehicles are voiced by and the
 * attenuation they are heard through, the buffer maker the page lends and the task the drawing of
 * samples runs in, and the vehicles heard. Found by the world's scene (`vehicleSoundsOf`).
 */
export interface VehicleSoundsStore {
  on: boolean
  /** The world's time in its first word, seconds (`followWorldVehicleSounds`). */
  clock: Float64Array | undefined
  /** The settings the vehicles are voiced by, read at each tick: read again from the world
   *  (`follow`) at the first read after a write of any of them (`owe`), so a write of several reads
   *  them once and counts the revision once; written (`writeVehicleSoundsSettings`). */
  settings: FamilyValues<'vehicleSounds'>
  /** Reads the settings from `read` at the first read of them after each `owe`, and next. */
  follow(read: () => FamilyValues<'vehicleSounds'>): void
  /** One of the settings followed was written: they are read again at their next read. */
  readonly owe: () => void
  /** How every vehicle sound fades round the listener: the inverse distance law out to
   *  `vehicleSoundsDistance` (`inverseDistance`), made again only when it changes. */
  attenuation: SoundAttenuation
  /** Counted up where the Doppler or the attenuation changed: a vehicle's sounds read them again. */
  revision: number
  readonly makeBuffer: BufferMaker
  readonly schedule: SampleScheduler
  /** The vehicles' sounds heard now in this world: what the module's stop lets go. */
  readonly held: Set<HeldVoices>
}

/** Metres round a vehicle's body heard at full level: half a car's length, so its own driver hears
 *  it whole. */
const NEAR = 2

/** The shares of the falloff the inverse distance law is sampled at: doubling steps, the curve's
 *  bend at the near end drawn finely. */
const SHARES = [0, 0.002, 0.005, 0.01, 0.02, 0.04, 0.08, 0.16, 0.32, 0.64, 1] as const

/**
 * The attenuation a vehicle is heard through out to `distance` metres: full level within `NEAR` of
 * its body, then the inverse distance law of a source in the open air — the level `NEAR / (NEAR +
 * d)` `d` metres past it, 6 dB each time the distance doubles —, sampled along the falloff and
 * silent at its end (`custom` curve); placed round the listener, through the reverb of the room
 * the listener stands in.
 */
function inverseDistance(distance: number): SoundAttenuation {
  const falloff = Math.max(distance - NEAR, 0.01)
  const curve: number[] = []
  for (const share of SHARES) curve.push(share, share < 1 ? NEAR / (NEAR + share * falloff) : 0)
  return Object.freeze({
    radius: NEAR,
    falloffDistance: falloff,
    curve: 'custom',
    customCurve: Object.freeze(curve),
  })
}

/** A world's vehicle sounds at the settings' defaults, on, none heard, their buffers made by
 *  `makeBuffer` in the tasks `schedule` runs. Its word (`on`) turned off lets every vehicle's
 *  sounds go at once. A class, its word behind an accessor on its prototype, every field made at
 *  once: one shape. */
class WorldVehicleSounds implements VehicleSoundsStore {
  readonly makeBuffer: BufferMaker
  readonly schedule: SampleScheduler
  constructor(makeBuffer: BufferMaker, schedule: SampleScheduler) {
    this.makeBuffer = makeBuffer
    this.schedule = schedule
  }
  private running = true
  get on() {
    return this.running
  }
  set on(on: boolean) {
    this.running = on
    // A copy walked: each lets itself go of the set.
    if (!on) for (const voices of [...this.held]) voices.release()
  }
  clock: Float64Array | undefined = undefined
  private values: FamilyValues<'vehicleSounds'> = resolveSettings(VEHICLE_SOUNDS_RULES, {})
  private read: (() => FamilyValues<'vehicleSounds'>) | undefined = undefined
  private owed = false
  get settings() {
    if (this.owed) {
      this.owed = false
      writeVehicleSoundsSettings(this, this.read!())
    }
    return this.values
  }
  set settings(values: FamilyValues<'vehicleSounds'>) {
    this.values = values
  }
  follow(read: () => FamilyValues<'vehicleSounds'>) {
    this.read = read
    this.owed = true
  }
  readonly owe = () => void (this.owed = this.read !== undefined)
  attenuation = inverseDistance(this.values.vehicleSoundsDistance)
  revision = 0
  readonly held = new Set<HeldVoices>()
}

/** A world's vehicle sounds at the settings' defaults, on, none heard (`WorldVehicleSounds`), their
 *  buffers made by `makeBuffer` in the drawings `schedule` runs. */
export const createVehicleSoundsStore = (
  makeBuffer: BufferMaker,
  schedule: SampleScheduler,
): VehicleSoundsStore => new WorldVehicleSounds(makeBuffer, schedule)

/** Each world's vehicle sounds, by its scene: what a vehicle's tick finds them by. */
const stores = heldByScene<VehicleSoundsStore>()

/** `store` is the vehicle sounds of the world whose scene is `scene`. */
export const holdVehicleSounds = stores.hold

/** The vehicle sounds of the world whose scene is the top of `node`'s tree, none out of a world. */
export const vehicleSoundsOf = stores.of

/** The settings `values` written into `store`: its attenuation made again where the distance
 *  changed; its revision counted up where the Doppler or the attenuation changed, so each vehicle's
 *  sounds read them again — the levels and the knocks' speeds are read at each tick and blow. */
export function writeVehicleSoundsSettings(
  store: VehicleSoundsStore,
  values: FamilyValues<'vehicleSounds'>,
) {
  const doppler = store.settings.vehicleSoundsDoppler
  store.settings = values
  const distanced =
    store.attenuation.falloffDistance !== Math.max(values.vehicleSoundsDistance - NEAR, 0.01)
  if (distanced) store.attenuation = inverseDistance(values.vehicleSoundsDistance)
  if (distanced || doppler !== values.vehicleSoundsDoppler) store.revision++
}
