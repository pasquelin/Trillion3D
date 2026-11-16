import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { ATTENUATION as D, read } from './defaults.ts'
import type { Ears } from './hearing.ts'
import type { Tracer } from './trace.ts'
import type { Voice } from './voice.ts'

/** The node a sound's line passes through: the one it hangs on, as the reference ignores a sound's
 *  owner — none for a sound on the scene itself, which would pass through everything. */
const ownerOf = (voice: Voice): Object3D | null => {
  const parent = voice.sound.parent
  return parent?.parent ? parent : null
}

/**
 * THE OCCLUSION'S TRACES OF ONE FRAME, spread over frames under a budget: each audible voice whose
 * attenuation asks occlusion is traced once its `occlusionInterval` has passed since its last, from
 * the sound to the listener (`CheckOcclusion`), at most `budget` of them a frame, taken in turn from
 * where the last frame stopped so none waits for ever; all of them go in the tracer's one batch.
 * A trace answers a frame or so later: the voice's state flips then, and `heard` hears it again,
 * eased over its interpolation's seconds — but for its first answer, heard at once.
 * @returns Where the next frame starts looking.
 */
export function traceOcclusion(
  voices: readonly Voice[],
  from: number,
  ears: Ears,
  tracer: Tracer,
  budget: number,
  now: number,
  heard: (voice: Voice) => void,
) {
  const count = voices.length
  let asked = 0,
    k = 0
  for (; k < count && asked < budget; k++) {
    const voice = voices[(from + k) % count]
    if (voice.tracing || voice.ended || !(voice.loudness > 0 || voice.occluded)) continue
    if (now - voice.tracedAt < voice.sound.occlusionInterval) continue
    const first = voice.tracedAt === -Infinity
    // A sound that asks no occlusion is looked at again an interval later, not each frame.
    voice.tracedAt = now
    const settings = voice.sound.attenuation
    if (!settings || !read(settings, D, 'occlusion')) continue
    voice.tracing = true
    asked++
    const m = voice.sound.worldMatrix
    const at = { x: m[12], y: m[13], z: m[14] }
    const ear = { x: ears.at[0], y: ears.at[1], z: ears.at[2] }
    void tracer.line(at, ear, ownerOf(voice)).then(
      (hit) => {
        voice.tracing = false
        if (voice.ended || voice.occluded === !!hit) return
        voice.occluded = !!hit
        voice.occlusionMoved = !first
        heard(voice)
      },
      () => (voice.tracing = false), // its world let go before the answer
    )
  }
  return count ? (from + k) % count : 0
}
