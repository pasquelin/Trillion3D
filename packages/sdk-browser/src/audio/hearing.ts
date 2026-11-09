import type { AudioVolume } from '../../../sdk-core/src/world/object/audioVolume.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import type { SoundAttenuation } from '../../../sdk-core/src/world/object/soundSettings.ts'
import { ATTENUATION as D, MAX_FILTER, read } from './defaults.ts'
import { clamp } from '../../../math/src/scalar/reals.ts'
import { RAD2DEG } from '../../../math/src/constants.ts'
import { length3 } from '../../../math/src/vector/vector.ts'
import {
  airCutoff,
  dopplerPitch,
  focusFactor,
  focused,
  reverbWet,
  shapeGain,
} from './attenuation.ts'
import type { Rooms, Walls } from './rooms.ts'
import { GLIDE, type Voice } from './voice.ts'

/**
 * WHERE THE EARS ARE: the listener's place, its axes (right, up, back: its node's `x`, `y` and `z`,
 * a camera looking down `-z`), its speed, the world version of its node last read and the audio
 * volume it stands in. One object a world rewrites in place.
 */
export type Ears = {
  /** Its place, its right, up and back axes, unit, and its metres a second. */
  readonly at: Float64Array
  readonly right: Float64Array
  readonly up: Float64Array
  readonly back: Float64Array
  readonly speed: Float64Array
  node: Object3D | null
  version: number
  room: AudioVolume | null
}

export const createEars = (): Ears => ({
  at: new Float64Array(3),
  right: new Float64Array([1, 0, 0]),
  up: new Float64Array([0, 1, 0]),
  back: new Float64Array([0, 0, 1]),
  speed: new Float64Array(3),
  node: null,
  version: -1,
  room: null,
})

/** The unit column `at` (0, 4, 8) of `m` into `out`. */
function axis(out: Float64Array, m: ArrayLike<number>, at: number) {
  const length = length3(m[at], m[at + 1], m[at + 2]) || 1
  out[0] = m[at] / length
  out[1] = m[at + 1] / length
  out[2] = m[at + 2] / length
}

/**
 * Reads where `node` stands into `ears`, `delta` seconds after its last read: whether it moved —
 * another node, or its world version moved. Its speed is what it moved over `delta`, 0 when it did
 * not move or no time passed.
 */
export function readEars(ears: Ears, node: Object3D, delta: number) {
  node.updateWorldMatrix(true, false)
  const version = node._worldVersion
  if (node === ears.node && version === ears.version) {
    ears.speed.fill(0)
    return false
  }
  const m = node.worldMatrix,
    at = ears.at,
    known = node === ears.node
  for (let k = 0; k < 3; k++) {
    ears.speed[k] = known && delta > 0 ? (m[12 + k] - at[k]) / delta : 0
    at[k] = m[12 + k]
  }
  axis(ears.right, m, 0)
  axis(ears.up, m, 4)
  axis(ears.back, m, 8)
  ears.node = node
  ears.version = version
  return true
}

/** The listener minus the sound, metres: the one scratch of every hearing. */
const offset = [0, 0, 0]
/** The walls' answer, written in place (`rooms.walls`). */
const walls: Walls = { level: 1, levelTime: GLIDE, cutoff: MAX_FILTER, cutoffTime: GLIDE }
/** What one hearing comes to, written in place: the level and cutoff with the seconds each eases
 *  over, the reverb share and the priority. */
const heard = { gain: 1, gainTime: GLIDE, cutoff: MAX_FILTER, cutoffTime: GLIDE, wet: 0, weight: 1 }

/** The Doppler multiplier of `voice` standing at `(x, y, z)`, `delta` seconds after its last place,
 *  `offset` metres from the listener: the sound's speed toward the listener less the listener's away. */
function dopplerOf(voice: Voice, ears: Ears, x: number, y: number, z: number, delta: number) {
  const last = voice.last,
    distance = voice.distance
  const intensity = voice.sound.doppler
  if (!intensity || !(delta > 0) || Number.isNaN(last[0]) || !(distance > 0)) return 1
  const nx = offset[0] / distance,
    ny = offset[1] / distance,
    nz = offset[2] / distance
  const towards = ((x - last[0]) * nx + (y - last[1]) * ny + (z - last[2]) * nz) / delta
  const away = ears.speed[0] * nx + ears.speed[1] * ny + ears.speed[2] * nz
  return dopplerPitch(towards - away, intensity)
}

/** The listener's focus on a sound `distance` metres away (`offset`): its factor, 0 in focus, 1 out,
 *  the priority's multiplier folded into `heard.weight`; 0 while the attenuation asks no focus. */
function focusOn(settings: SoundAttenuation, ears: Ears, distance: number) {
  if (!read(settings, D, 'focus') || !(distance > 0)) return 0
  const b = ears.back
  const cosine = (b[0] * offset[0] + b[1] * offset[1] + b[2] * offset[2]) / distance
  const factor = focusFactor(settings, Math.acos(clamp(cosine, -1, 1)) * RAD2DEG)
  heard.weight *= focused(
    read(settings, D, 'focusPriorityScale'),
    read(settings, D, 'nonFocusPriorityScale'),
    factor,
  )
  return factor
}

/** The level the shape, its falloff and the focus leave, and the air's cutoff, into `heard`. */
function shaped(settings: SoundAttenuation, ears: Ears, m: ArrayLike<number>, distance: number) {
  const factor = focusOn(settings, ears, distance)
  const near = read(settings, D, 'focusDistanceScale'),
    far = read(settings, D, 'nonFocusDistanceScale')
  heard.gain = shapeGain(settings, m, offset, factor ? focused(near, far, factor) : 1)
  if (read(settings, D, 'focus')) {
    const volume = read(settings, D, 'focusVolume'),
      outer = read(settings, D, 'nonFocusVolume')
    heard.gain *= focused(volume, outer, factor)
  }
  heard.cutoff = airCutoff(settings, distance)
}

/** What its occlusion does to `voice`, into `heard`: its volume and cutoff while blocked, eased over
 *  the interpolation's seconds the hearing after it changed. */
function occludedBy(settings: SoundAttenuation, voice: Voice) {
  if (!read(settings, D, 'occlusion')) return
  if (voice.occluded) {
    heard.gain *= read(settings, D, 'occlusionVolume')
    heard.cutoff = Math.min(heard.cutoff, read(settings, D, 'occlusionLowPass'))
  }
  if (!voice.occlusionMoved) return
  const seconds = Math.max(GLIDE, read(settings, D, 'occlusionInterpolation') / 3)
  heard.gainTime = heard.cutoffTime = seconds
  voice.occlusionMoved = false
}

/** What the walls between `voice` and the listener do to it, into `heard`, eased over their
 *  seconds where they changed. */
function walled(voice: Voice, ears: Ears, rooms: Rooms, volumes: readonly AudioVolume[]) {
  if (!ears.room && !volumes.length) return
  const m = voice.sound.worldMatrix
  rooms.walls(ears.room, rooms.at(volumes, m[12], m[13], m[14]), walls)
  if (walls.level !== voice.zoneLevel)
    heard.gainTime = Math.max(heard.gainTime, walls.levelTime / 3)
  if (walls.cutoff !== voice.zoneCutoff)
    heard.cutoffTime = Math.max(heard.cutoffTime, walls.cutoffTime / 3)
  voice.zoneLevel = walls.level
  voice.zoneCutoff = walls.cutoff
  heard.gain *= walls.level
  heard.cutoff = Math.min(heard.cutoff, walls.cutoff)
}

/** Places `voice` in the listener's frame (`-offset` along its axes), reads its Doppler from where
 *  it stood, and keeps where it stands now. */
function placeIn(voice: Voice, ears: Ears, m: ArrayLike<number>, delta: number) {
  const r = ears.right,
    u = ears.up,
    b = ears.back
  voice.place(
    -(r[0] * offset[0] + r[1] * offset[1] + r[2] * offset[2]),
    -(u[0] * offset[0] + u[1] * offset[1] + u[2] * offset[2]),
    -(b[0] * offset[0] + b[1] * offset[1] + b[2] * offset[2]),
  )
  voice.doppler = dopplerOf(voice, ears, m[12], m[13], m[14], delta)
  voice.last[0] = m[12]
  voice.last[1] = m[13]
  voice.last[2] = m[14]
}

/**
 * Hears `voice` from `ears` now: its level (volume, shape and falloff, focus, occlusion, walls),
 * its cutoff (the air, occlusion, walls), its reverb share, its place in the listener's frame and its
 * Doppler, written to its nodes where they changed; its distance, priority and loudness kept for the
 * concurrency and the voices' ranks. A sound with no attenuation is heard as it is, in the middle.
 * `delta` is the seconds since its last place, for its speed. Allocates nothing.
 */
export function hear(
  voice: Voice,
  ears: Ears,
  rooms: Rooms,
  volumes: readonly AudioVolume[],
  delta: number,
) {
  const sound = voice.sound,
    settings = sound.attenuation
  heard.gain = 1
  heard.cutoff = MAX_FILTER
  heard.gainTime = heard.cutoffTime = GLIDE
  heard.wet = 0
  heard.weight = sound.priority
  if (settings) {
    const m = sound.worldMatrix
    offset[0] = ears.at[0] - m[12]
    offset[1] = ears.at[1] - m[13]
    offset[2] = ears.at[2] - m[14]
    const distance = (voice.distance = length3(offset[0], offset[1], offset[2]))
    shaped(settings, ears, m, distance)
    occludedBy(settings, voice)
    walled(voice, ears, rooms, volumes)
    heard.wet = reverbWet(settings, distance)
    placeIn(voice, ears, m, delta)
  }
  const volume = Math.max(0, sound.volume)
  voice.weight = heard.weight
  // Its fader left out: a sound fading out is heard to its end, never held silent for it.
  voice.loudness = volume * heard.gain
  voice.write(volume * heard.gain, heard.gainTime, heard.cutoff, heard.cutoffTime, heard.wet)
}
