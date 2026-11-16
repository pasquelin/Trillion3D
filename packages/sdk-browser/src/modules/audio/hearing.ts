import type { AudioVolume } from '../../../../sdk-core/src/modules/audio/audioVolume.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { SoundAttenuation } from '../../../../sdk-core/src/modules/audio/soundSettings.ts'
import { ATTENUATION as D, MAX_FILTER, read } from './defaults.ts'
import { clamp, lerp } from '../../../../math/src/scalar/reals.ts'
import { RAD2DEG } from '../../../../math/src/constants.ts'
import { length3, lengthVector3 } from '../../../../math/src/vector/vector.ts'
import { airCutoff, dopplerPitch, focusFactor, reverbWet, shapeGain } from './attenuation.ts'
import type { Rooms, Walls } from './rooms.ts'
import { GLIDE, type Voice } from './voice.ts'

/**
 * WHERE THE EARS ARE: the listener's place, its axes (right, up, back: its node's `x`, `y` and `z`,
 * a camera looking down `-z`), its speed and its place and node at the last frame, the world version
 * of its node last read and the audio volume it stands in. One object a world rewrites in place.
 */
export type Ears = {
  /** Its place, its right, up and back axes, unit, and its metres a second. */
  readonly at: Float64Array
  readonly right: Float64Array
  readonly up: Float64Array
  readonly back: Float64Array
  readonly speed: Float64Array
  /** Its place at the last frame, and its node then (`null` for none to read a speed from). */
  readonly framed: Float64Array
  framedNode: Object3D | null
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
  framed: new Float64Array(3),
  framedNode: null,
  node: null,
  version: -1,
  room: null,
})

/** The unit column `at` (0, 4, 8) of `m` into `out`. */
function axis(out: Float64Array, m: ArrayLike<number>, at: number) {
  const length = lengthVector3(m, at) || 1
  out[0] = m[at] / length
  out[1] = m[at + 1] / length
  out[2] = m[at + 2] / length
}

/** Reads where `node` stands into `ears`, frame or not: whether it moved — another node, or its
 *  world version moved. Its speed is left to the frames (`paceEars`). */
export function readEars(ears: Ears, node: Object3D) {
  node.updateWorldMatrix(true, false)
  const version = node._worldVersion
  if (node === ears.node && version === ears.version) return false
  const m = node.worldMatrix,
    at = ears.at
  for (let k = 0; k < 3; k++) at[k] = m[12 + k]
  axis(ears.right, m, 0)
  axis(ears.up, m, 4)
  axis(ears.back, m, 8)
  ears.node = node
  ears.version = version
  return true
}

/** At a frame `delta` seconds after the last, the listener's speed: what it moved since it stood
 *  there, 0 for another node or no time; its place kept for the next frame. A read between two
 *  frames moves nothing of it. */
export function paceEars(ears: Ears, delta: number) {
  const known = ears.node === ears.framedNode && delta > 0
  for (let k = 0; k < 3; k++) {
    ears.speed[k] = known ? (ears.at[k] - ears.framed[k]) / delta : 0
    ears.framed[k] = ears.at[k]
  }
  ears.framedNode = ears.node
}

/** The listener minus the sound, metres: the one scratch of every hearing. */
const offset = [0, 0, 0]
/** The walls' answer, written in place (`rooms.walls`). */
const walls: Walls = { level: 1, levelTime: GLIDE, cutoff: MAX_FILTER, cutoffTime: GLIDE }
/** What one hearing comes to, written in place: the level and cutoff with the seconds each eases
 *  over, the reverb share and the priority. */
const heard = { gain: 1, gainTime: GLIDE, cutoff: MAX_FILTER, cutoffTime: GLIDE, wet: 0, weight: 1 }

/**
 * At a frame `delta` seconds after the last, the Doppler multiplier of `voice`: the sound's speed
 * toward the listener less the listener's away, each from where it stood at the last frame; its
 * place kept for the next. 1 at its first hearing (`delta` NaN), and for a sound heard as it is.
 */
export function paced(voice: Voice, ears: Ears, delta: number) {
  const m = voice.sound.worldMatrix,
    last = voice.last
  const x = m[12],
    y = m[13],
    z = m[14]
  const intensity = voice.sound.attenuation ? voice.sound.doppler : 0
  const dx = ears.at[0] - x,
    dy = ears.at[1] - y,
    dz = ears.at[2] - z
  const distance = length3(dx, dy, dz)
  let doppler = 1
  if (intensity && delta > 0 && !Number.isNaN(last[0]) && distance > 0) {
    const towards = ((x - last[0]) * dx + (y - last[1]) * dy + (z - last[2]) * dz) / delta
    const s = ears.speed
    doppler = dopplerPitch((towards - (s[0] * dx + s[1] * dy + s[2] * dz)) / distance, intensity)
  }
  voice.doppler = doppler
  last[0] = x
  last[1] = y
  last[2] = z
}

/** The listener's focus on a sound `distance` metres away (`offset`): its factor, 0 in focus, 1 out,
 *  the priority's multiplier folded into `heard.weight`. */
function focusOn(settings: SoundAttenuation, ears: Ears, distance: number) {
  if (!(distance > 0)) return 0
  const b = ears.back
  const cosine = (b[0] * offset[0] + b[1] * offset[1] + b[2] * offset[2]) / distance
  const factor = focusFactor(settings, Math.acos(clamp(cosine, -1, 1)) * RAD2DEG)
  heard.weight *= lerp(
    read(settings, D, 'focusPriorityScale'),
    read(settings, D, 'nonFocusPriorityScale'),
    factor,
  )
  return factor
}

/** The level the shape, its falloff and the focus leave, and the air's cutoff, into `heard`: in
 *  focus or out of it, the distance scaled by the focus's scales mixed by its factor
 *  (`GetFocusDistanceScale`), 1 while the attenuation asks no focus. */
function shaped(settings: SoundAttenuation, ears: Ears, m: ArrayLike<number>, distance: number) {
  if (!read(settings, D, 'focus')) {
    heard.gain = shapeGain(settings, m, offset)
  } else {
    const factor = focusOn(settings, ears, distance)
    const near = read(settings, D, 'focusDistanceScale'),
      far = read(settings, D, 'nonFocusDistanceScale')
    heard.gain = shapeGain(settings, m, offset, Math.max(0, lerp(near, far, factor)))
    heard.gain *= lerp(
      read(settings, D, 'focusVolume'),
      read(settings, D, 'nonFocusVolume'),
      factor,
    )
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

/** Places `voice` in the listener's frame: `-offset` along its axes. */
function placeIn(voice: Voice, ears: Ears) {
  const r = ears.right,
    u = ears.up,
    b = ears.back
  voice.place(
    -(r[0] * offset[0] + r[1] * offset[1] + r[2] * offset[2]),
    -(u[0] * offset[0] + u[1] * offset[1] + u[2] * offset[2]),
    -(b[0] * offset[0] + b[1] * offset[1] + b[2] * offset[2]),
  )
}

/**
 * Hears `voice` from `ears` now: its level (volume, shape and falloff, focus, occlusion, walls),
 * its cutoff (the air, occlusion, walls), its reverb share and its place in the listener's frame,
 * written to its nodes where they changed; its distance, priority and loudness kept for the
 * concurrency and the voices' ranks. A sound with no attenuation is heard as it is, in the middle;
 * one not placed round the listener stands in the listener's zone, as the reference hears a sound
 * that does not allow spatialization: no wall between them. Its Doppler is the frames' (`paced`).
 * Allocates nothing.
 */
export function hear(voice: Voice, ears: Ears, rooms: Rooms, volumes: readonly AudioVolume[]) {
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
    if (voice.panner) walled(voice, ears, rooms, volumes)
    heard.wet = reverbWet(settings, distance)
    placeIn(voice, ears)
  }
  const volume = Math.max(0, sound.volume)
  voice.weight = heard.weight
  // Its fader left out: a sound fading out is heard to its end, never held silent for it.
  voice.loudness = volume * heard.gain
  voice.write(volume * heard.gain, heard.gainTime, heard.cutoff, heard.cutoffTime, heard.wet)
}
