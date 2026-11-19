// What a volume's skin holds, as the page tells it: the most pressure `softBodyOf` takes for it
// before it refuses one past (`heldPressure`, kept within the module that reckons it).
import type { Geometry } from '../../world/geometry/geometry.ts'
import type { SoftBodyOptions } from './soft.ts'
import { softBodyOf } from './softBody.ts'
import { softSettings } from './softSettings.ts'

type Volume = Omit<Extract<SoftBodyOptions, { type: 'volume' }>, 'type'>

/** The most gauge pressure, Pa, the page takes for `shape`, a volume of `options` at scale one
 *  simulated in fixed steps of `step` s: what its skin holds within a tenth of its rest volume,
 *  found by halving; 0 when it holds none. */
export function heldOf(shape: Geometry, options: Volume, step: number) {
  const one = { x: 1, y: 1, z: 1 }
  const takes = (pressure: number) => {
    try {
      softBodyOf(shape, one, softSettings({ type: 'volume', ...options, pressure }), step)
      return true
    } catch {
      return false
    }
  }
  let [low, high] = [0, 1e6]
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2
    if (takes(mid)) low = mid
    else high = mid
  }
  return low
}
