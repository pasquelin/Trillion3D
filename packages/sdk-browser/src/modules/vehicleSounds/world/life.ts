import {
  createVehicleSoundsStore,
  type BufferMaker,
  type VehicleSoundsStore,
} from '../../../../../sdk-core/src/modules/vehicleSounds/store/engine.ts'
import type { VehicleSoundsLife } from '../../../session/world/worldModules.ts'
import { later } from '../../../frame/scheduling.ts'

/** The page's buffers: samples made into an `AudioBuffer` of one channel, which needs no audio
 *  context — the page's one plays it, resampled where its rate differs —; none where the platform
 *  has none (Node). */
const pageBuffer: BufferMaker = (samples, rate) => {
  if (typeof AudioBuffer !== 'function') return null
  const buffer = new AudioBuffer({ numberOfChannels: 1, length: samples.length, sampleRate: rate })
  buffer.copyToChannel(samples, 0)
  return buffer
}

/** A world's vehicle sounds at the settings' defaults, their buffers the page's (`pageBuffer`),
 *  drawn on a timer that holds no Node process open (`later`): what its life turns and its
 *  settings are followed into. */
export const createWorldVehicleSounds = (): VehicleSoundsStore =>
  createVehicleSoundsStore(pageBuffer, (task) => void later(task, 0))

/**
 * The vehicle sounds module's start and stop on a world's vehicle sounds (`store`): the start lets
 * its vehicles be voiced again from their next tick; the stop lets every vehicle's sounds go at
 * once — taken off the vehicles, their knocks no longer listened for —, each harmless where the
 * store already stands so.
 */
export const createVehicleSoundsLife = (store: VehicleSoundsStore): VehicleSoundsLife => ({
  start: () => void (store.on = true),
  stop: () => void (store.on = false),
})
