import {
  createVehicleSoundsStore,
  type BufferMaker,
  type VehicleSoundsStore,
} from '../../../../../sdk-core/src/modules/vehicleSounds/store/soundStore.ts'
import type { VehicleSoundsLife } from '../../../session/world/worldModules.ts'
import { later, runInSlices } from '../../../frame/scheduling.ts'
import { reportUncaught } from '../../../session/thrown.ts'

/** The page's buffers: samples made into an `AudioBuffer` of one channel, which needs no audio
 *  context — the page's one plays it, resampled where its rate differs —; none where the platform
 *  has none (Node). */
const pageBuffer: BufferMaker = (samples, rate) => {
  if (typeof AudioBuffer !== 'function') return null
  const buffer = new AudioBuffer({ numberOfChannels: 1, length: samples.length, sampleRate: rate })
  buffer.copyToChannel(samples, 0)
  return buffer
}

/** A world's vehicle sounds at the settings' defaults, their buffers the page's (`pageBuffer`): what
 *  its life turns and its settings are followed into. Each drawing of its loops runs off the tick
 *  in slices of a task (`runInSlices`), one after another — a vehicle's first, its shared loops
 *  drawn once for those after —, from a timer that holds no Node process open (`later`); what one
 *  throws is reported (`reportUncaught`), the next drawings run all the same. A sound's end waits on
 *  the same timer. */
export function createWorldVehicleSounds(): VehicleSoundsStore {
  let queue = Promise.resolve()
  return createVehicleSoundsStore(
    pageBuffer,
    (steps) => {
      queue = queue
        .then(() => new Promise<void>((done) => void later(done, 0)))
        .then(() => runInSlices(steps))
        .catch((error: unknown) =>
          reportUncaught("A vehicle's sound loops failed to draw; the others went on", error),
        )
    },
    (seconds, run) => void later(run, seconds * 1000),
  )
}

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
