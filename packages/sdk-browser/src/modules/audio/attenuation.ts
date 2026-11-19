import type { SoundAttenuation } from '../../../../sdk-core/src/modules/audio/soundSettings.ts'
import { ATTENUATION as D, MAX_FILTER, MIN_FILTER, read } from './defaults.ts'
import { clamp, saturate } from '../../../../math/src/scalar/reals.ts'
import { RAD2DEG } from '../../../../math/src/constants.ts'
import { length3, lengthVector3 } from '../../../../math/src/vector/vector.ts'

/**
 * HOW LOUD AND HOW MUFFLED A SOUND REACHES THE LISTENER, from where the two stand: the attenuation, its air absorption,
 * its listener focus and its reverb send, in metres and degrees. Pure: the voices read it whenever the sound or the listener moved; nothing here allocates.
 */

/** The fewest metres a falloff spans, and the fewest degrees a cone's falloff does. */
const MIN_FALLOFF = 0.01,
  MIN_ANGLE_FALLOFF = 1
/** What keeps a distance off zero under a logarithm or a division. */
const SMALL = 1e-6
/** The share of its falloff a point source fades to silence over, at the falloff's end. */
const POINT_FADE = 0.1

const decibels = (db: number) => 10 ** (db / 20)

/** The `custom` curve's level at `share` of the falloff: its points joined by straight lines. */
function customAt(points: readonly number[], share: number) {
  if (points.length < 2) return 1
  if (share <= points[0]) return points[1]
  for (let k = 2; k + 1 < points.length; k += 2) {
    const x0 = points[k - 2],
      x1 = points[k]
    if (share <= x1) {
      const y0 = points[k - 1]
      return x1 > x0 ? y0 + ((points[k + 1] - y0) * (share - x0)) / (x1 - x0) : points[k + 1]
    }
  }
  return points[points.length - 1]
}

/** The `naturalSound` curve at `share` of the falloff, by its decibels at the end and its mode. */
function naturalAt(settings: SoundAttenuation | null, share: number) {
  const db = Math.min(read(settings, D, 'dbAtMax'), 0)
  const mode = read(settings, D, 'falloffMode')
  if (mode === 'continues') return decibels(share * db)
  const along = saturate(share)
  return mode === 'silent' && along >= 1 ? 0 : decibels(along * db)
}

/**
 * The level left `distance` into a falloff of `falloff`, its curve read from
 * `settings`, the distance scaled by `scale` first; from 0 to 1. A distance under the falloff's
 * start reads the curve there (a negative one gives an inverse curve its full level), past its end
 * the curve's end.
 * @param angular - The falloff is a cone's, in degrees: it spans a degree at least, and the point
 * source's law, which falls from a radius in metres, falls there in a straight line.
 */
function curveGain(
  settings: SoundAttenuation | null,
  distance: number,
  falloff: number,
  scale = 1,
  angular = false,
) {
  const span = Math.max(falloff, angular ? MIN_ANGLE_FALLOFF : MIN_FALLOFF)
  const d = distance * scale
  switch (read(settings, D, 'curve')) {
    case 'logarithmic':
      return saturate(0.5 * -Math.log(Math.max(d, SMALL) / span))
    case 'inverse':
      return saturate(0.02 / (Math.max(d, SMALL) / span))
    case 'logReverse':
      return d > span ? 0 : saturate(1 + 0.5 * Math.log(Math.max(1 - d / span, SMALL)))
    case 'naturalSound':
      return saturate(naturalAt(settings, d / span))
    case 'pointSource': {
      if (angular) return saturate(1 - d / span)
      // The inverse distance law heard from the shape's edge, `radius` from its centre: 1 there and
      // inside, faded to silence over the falloff's last tenth.
      const reference = Math.max(read(settings, D, 'radius'), SMALL)
      const past = Math.max(d, 0)
      return (reference / (reference + past)) * saturate((span - past) / (POINT_FADE * span))
    }
    case 'custom':
      return saturate(customAt(read(settings, D, 'customCurve'), d / span))
    default:
      return saturate(1 - d / span)
  }
}

/** Metres from the listener, `(dx, dy, dz)` from the sound, to its box: the offset read along the
 *  node's unscaled axes against the half sizes. */
function boxDistance(settings: SoundAttenuation | null, m: ArrayLike<number>, d: number[]) {
  const extent = read(settings, D, 'extent')
  let squared = 0
  for (let axis = 0; axis < 3; axis++) {
    const at = axis * 4
    const along = (d[0] * m[at] + d[1] * m[at + 1] + d[2] * m[at + 2]) / (lengthVector3(m, at) || 1)
    const out = Math.max(Math.abs(along) - extent[axis], 0)
    squared += out * out
  }
  return Math.sqrt(squared)
}

/** Metres from the listener to the capsule standing along the node's up, past its radius, 0
 *  inside it: a capsule no taller than its radius is a sphere. */
function capsuleDistance(settings: SoundAttenuation | null, m: ArrayLike<number>, d: number[]) {
  const radius = read(settings, D, 'radius'),
    half = read(settings, D, 'halfHeight')
  if (half <= radius) return Math.max(length3(d[0], d[1], d[2]) - radius, 0)
  const length = lengthVector3(m, 4) || 1
  const ux = m[4] / length,
    uy = m[5] / length,
    uz = m[6] / length
  const reach = half - radius
  const along = clamp(d[0] * ux + d[1] * uy + d[2] * uz, -reach, reach)
  return Math.max(length3(d[0] - ux * along, d[1] - uy * along, d[2] - uz * along) - radius, 0)
}

/** The cone's level: its sphere of reach from the apex, `coneOffset` behind the node along its
 *  forward (`-z`), times the angle's falloff off that forward; its own sphere round the apex heard
 *  whatever the angle, the louder of the two kept. */
function coneGain(
  settings: SoundAttenuation | null,
  m: ArrayLike<number>,
  d: number[],
  scale: number,
) {
  const length = lengthVector3(m, 8) || 1
  const fx = -m[8] / length,
    fy = -m[9] / length,
    fz = -m[10] / length
  const offset = read(settings, D, 'coneOffset')
  const vx = d[0] + fx * offset,
    vy = d[1] + fy * offset,
    vz = d[2] + fz * offset
  const reach = length3(vx, vy, vz)
  const sphereRadius = read(settings, D, 'coneSphereRadius')
  const sphere =
    sphereRadius !== 0
      ? curveGain(
          settings,
          Math.max(reach - sphereRadius, 0),
          read(settings, D, 'coneSphereFalloff'),
          scale,
        )
      : 0
  const radius = read(settings, D, 'radius')
  if (sphereRadius >= radius) return sphere
  let gain = curveGain(
    settings,
    Math.max(reach - radius, 0),
    read(settings, D, 'falloffDistance'),
    scale,
  )
  if (gain > 0 && reach > SMALL) {
    const cosine = clamp((vx * fx + vy * fy + vz * fz) / reach, -1, 1)
    const angle = Math.acos(cosine) * RAD2DEG - read(settings, D, 'coneAngle')
    gain *= curveGain(settings, angle, read(settings, D, 'coneFalloffAngle'), 1, true)
  }
  return Math.max(gain, sphere)
}

/**
 * The level the sound's shape and falloff leave at the listener, 1 when it is not attenuated.
 * @param m - The sound's world matrix, column-major. @param d - The listener minus the sound, in
 * metres. @param scale - The distance's multiplier (the listener's focus).
 */
export function shapeGain(
  settings: SoundAttenuation | null,
  m: ArrayLike<number>,
  d: number[],
  scale = 1,
) {
  if (!read(settings, D, 'attenuate')) return 1
  const falloff = read(settings, D, 'falloffDistance')
  switch (read(settings, D, 'shape')) {
    case 'box': {
      const distance = boxDistance(settings, m, d)
      return distance < SMALL || distance < falloff
        ? curveGain(settings, distance, falloff, scale)
        : 0
    }
    case 'capsule':
      return curveGain(settings, capsuleDistance(settings, m, d), falloff, scale)
    case 'cone':
      return coneGain(settings, m, d, scale)
    default: {
      const distance = Math.max(length3(d[0], d[1], d[2]) - read(settings, D, 'radius'), 0)
      return curveGain(settings, distance, falloff, scale)
    }
  }
}

/** The shape's first extent, which the air's distances are measured from: a sphere's or a cone's
 *  radius, a capsule's half height, a box's half size along `x`. */
function firstExtent(settings: SoundAttenuation | null) {
  const shape = read(settings, D, 'shape')
  if (shape === 'capsule') return read(settings, D, 'halfHeight')
  if (shape === 'box') return read(settings, D, 'extent')[0]
  return read(settings, D, 'radius')
}

/** `value` within `[from0, from1]` mapped onto `[to0, to1]`, clamped to its ends. */
function mapped(value: number, from0: number, from1: number, to0: number, to1: number) {
  if (from1 === from0) return value > from0 ? to1 : to0
  return to0 + (to1 - to0) * saturate((value - from0) / (from1 - from0))
}

/**
 * The air's cutoff in hertz `distance` metres from the sound's centre: the distance past the
 * shape's first extent mapped from `lpfDistanceMin`–`lpfDistanceMax` onto the two frequencies, in
 * a straight line or along their log scale; open while the air absorbs nothing.
 */
export function airCutoff(settings: SoundAttenuation | null, distance: number) {
  if (!read(settings, D, 'airAbsorption')) return MAX_FILTER
  const near = read(settings, D, 'lpfFrequencyAtMin'),
    far = read(settings, D, 'lpfFrequencyAtMax')
  const past = Math.max(distance - firstExtent(settings), 0)
  const from0 = read(settings, D, 'lpfDistanceMin'),
    from1 = read(settings, D, 'lpfDistanceMax')
  const cutoff = read(settings, D, 'logFrequencyScaling')
    ? Math.exp(
        mapped(
          past,
          from0,
          from1,
          Math.log(Math.max(near, MIN_FILTER)),
          Math.log(Math.max(far, MIN_FILTER)),
        ),
      )
    : mapped(past, from0, from1, near, far)
  return clamp(cutoff, MIN_FILTER, MAX_FILTER)
}

/** How far out of the listener's focus a sound `azimuth` degrees off its forward stands: 0 in
 *  focus, 1 out of it. */
export function focusFactor(settings: SoundAttenuation | null, azimuth: number) {
  const inner = clamp(read(settings, D, 'focusAzimuth'), 0, 180)
  const outer = clamp(read(settings, D, 'nonFocusAzimuth'), 0, 180)
  if (inner !== outer) return saturate((azimuth - inner) / (outer - inner))
  return azimuth >= inner ? 1 : 0
}

/** The two distances the reverb's share runs between: those the settings name, else the shape's
 *  first extent and that plus the falloff. */
export function reverbDistances(settings: SoundAttenuation | null) {
  const extent = firstExtent(settings)
  return {
    near: settings?.reverbDistanceMin ?? extent,
    far: settings?.reverbDistanceMax ?? extent + read(settings, D, 'falloffDistance'),
  }
}

/** The reverb's share of the sound `distance` metres from the listener, 0 when it sends none:
 *  from `reverbWetLevelMin` to `reverbWetLevelMax` between the two distances, which default to
 *  the shape's first extent and that plus the falloff. */
export function reverbWet(settings: SoundAttenuation | null, distance: number) {
  if (!read(settings, D, 'reverbSend')) return 0
  const { near, far } = reverbDistances(settings)
  return mapped(
    distance,
    near,
    far,
    read(settings, D, 'reverbWetLevelMin'),
    read(settings, D, 'reverbWetLevelMax'),
  )
}

/** Metres a second sound crosses the air at. */
export const SPEED_OF_SOUND = 330

/**
 * The pitch's multiplier of the Doppler effect: `towards` the metres a second
 * the sound moves toward the listener less those the listener moves away from it, weighed by
 * `intensity` (0 none, 1 the air's). Bounded so a source at the speed of sound stays finite.
 */
export function dopplerPitch(towards: number, intensity: number) {
  if (intensity === 0) return 1
  const pitch = 1 / Math.max(0.1, 1 - towards / SPEED_OF_SOUND)
  return Math.max(0.1, (pitch - 1) * intensity + 1)
}
