import type { Vehicle } from '../../../physics/vehicle/engine.ts'
import { vehicleSoundsOf } from '../store/soundStore.ts'
import { VehicleVoices } from './vehicleVoices.ts'

/** Each vehicle's sounds, whatever world they stand in, so its removal finds them once its body
 *  left its world (`dropVehicleVoices`). */
const voicesOf = new WeakMap<Vehicle, VehicleVoices>()

/** `voices` let go: the vehicle is heard no more. */
const forget = (voices: VehicleVoices) => {
  if (voicesOf.get(voices.vehicle) === voices) voicesOf.delete(voices.vehicle)
}

/**
 * The sounds `vehicle` makes after a physics tick, read from its state and its tyres' words
 * (`words`, `floats` the same words) from word `first` (`WHEEL_TYRE_AT`): played on the vehicle in
 * its world while the vehicle sounds module runs (`vehicleSoundsOf`, by its body's scene) and its
 * own sound is on (`VehicleSoundOptions.enabled`), let go else — and where its body moved to
 * another world, made there again. Its sounds are made at its first tick, their loops drawn in a
 * task of their own (`VehicleVoices`); past that, nothing is allocated but at a `vehicle.set` of
 * its sound, a write of the world's settings and a knock heard — a contact under the least knock is
 * made into no event (`ObjectPhysics.on`'s `leastImpulse`). Its cost is bounded by its wheels: a few
 * operations a wheel and at most ten writes of a sound's level or pitch a tick.
 */
export function voiceVehicle(
  vehicle: Vehicle,
  words: Uint32Array,
  floats: Float32Array,
  first: number,
) {
  const store = vehicleSoundsOf(vehicle.body)
  let voices = voicesOf.get(vehicle)
  if (voices && voices.store !== store) {
    voices.release()
    voices = undefined
  }
  if (!store?.on || vehicle.spec.sound?.enabled === false) return voices?.release()
  if (!voices) voicesOf.set(vehicle, (voices = new VehicleVoices(store, vehicle, forget)))
  voices.tick(words, floats, first)
}

/** `vehicle` taken out of the simulation for good: its sounds taken off it at once, its knocks no
 *  longer listened for. */
export function dropVehicleVoices(vehicle: Vehicle) {
  voicesOf.get(vehicle)?.release()
}
