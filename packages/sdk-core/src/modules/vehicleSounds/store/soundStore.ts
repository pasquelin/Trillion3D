import type { Object3D } from '../../../world/object/object3d.ts'
import { topOf } from '../../../world/object/hangsUnder.ts'
import { VEHICLE_SOUNDS_RULES } from '../../../contracts/vehicleSoundsOptions.ts'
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
  volume: number
  engineVolume: number
  tyreVolume: number
  impactVolume: number
  impactMinSpeed: number
  impactFullSpeed: number
  doppler: number
  /** How every vehicle sound fades round the listener: the inverse distance law out to
   *  `vehicleSoundsDistance` (`inverseDistance`), made again only when it changes. */
  attenuation: SoundAttenuation
  /** Counted up at each write of the settings: a vehicle's sounds read them again. */
  revision: number
  makeBuffer: BufferMaker | undefined
  /** Runs a drawing of samples off the physics' tick: a task of its own on a page. */
  schedule: (task: () => void) => void
  /** The vehicles' sounds heard now, and each by its vehicle. */
  held: HeldVoices[]
  byOwner: WeakMap<object, HeldVoices>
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

/** The settings' defaults, as a store starts. */
const R = VEHICLE_SOUNDS_RULES

/** A world's vehicle sounds at the settings' defaults, on, none heard. Its word (`on`) turned off
 *  lets every vehicle's sounds go at once. A class, its word behind an accessor on its prototype,
 *  every field made at once: one shape. */
class WorldVehicleSounds implements VehicleSoundsStore {
  private running = true
  get on() {
    return this.running
  }
  set on(on: boolean) {
    this.running = on
    if (!on) for (const voices of [...this.held]) voices.release()
  }
  clock: Float64Array | undefined = undefined
  volume = R.vehicleSoundsVolume.default
  engineVolume = R.vehicleSoundsEngineVolume.default
  tyreVolume = R.vehicleSoundsTyreVolume.default
  impactVolume = R.vehicleSoundsImpactVolume.default
  impactMinSpeed = R.vehicleSoundsImpactMinSpeed.default
  impactFullSpeed = R.vehicleSoundsImpactFullSpeed.default
  doppler = R.vehicleSoundsDoppler.default
  attenuation = inverseDistance(R.vehicleSoundsDistance.default)
  revision = 0
  makeBuffer: BufferMaker | undefined = undefined
  schedule = (task: () => void) => void setTimeout(task, 0)
  held: HeldVoices[] = []
  byOwner = new WeakMap<object, HeldVoices>()
}

/** A world's vehicle sounds at the settings' defaults, on, none heard (`WorldVehicleSounds`). */
export const createVehicleSoundsStore = (): VehicleSoundsStore => new WorldVehicleSounds()

/** Each world's vehicle sounds, by its scene: what a vehicle's tick finds them by. */
const stores = new WeakMap<object, VehicleSoundsStore>()

/** `store` is the vehicle sounds of the world whose scene is `scene`. */
export const holdVehicleSounds = (scene: object, store: VehicleSoundsStore) =>
  void stores.set(scene, store)

/** The vehicle sounds of the world whose scene is the top of `node`'s tree, none out of a world. */
export const vehicleSoundsOf = (node: Object3D) => stores.get(topOf(node))

/** The settings `values` written into `store`: its attenuation made again where the distance
 *  changed, its revision counted up so each vehicle's sounds read them again. */
export function writeVehicleSoundsSettings(
  store: VehicleSoundsStore,
  values: FamilyValues<'vehicleSounds'>,
) {
  store.volume = values.vehicleSoundsVolume
  store.engineVolume = values.vehicleSoundsEngineVolume
  store.tyreVolume = values.vehicleSoundsTyreVolume
  store.impactVolume = values.vehicleSoundsImpactVolume
  store.impactMinSpeed = values.vehicleSoundsImpactMinSpeed
  store.impactFullSpeed = values.vehicleSoundsImpactFullSpeed
  store.doppler = values.vehicleSoundsDoppler
  if (store.attenuation.falloffDistance !== Math.max(values.vehicleSoundsDistance - NEAR, 0.01))
    store.attenuation = inverseDistance(values.vehicleSoundsDistance)
  store.revision++
}
