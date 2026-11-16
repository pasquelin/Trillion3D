import type { SoundReverb } from '../../../../sdk-core/src/modules/audio/soundSettings.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import { yieldToEventLoop } from '../../frame/scheduling.ts'
import { SPEED_OF_SOUND } from './attenuation.ts'
import { REVERB as R, read } from './defaults.ts'

/**
 * A REVERB'S LATE TAIL, the impulse response its convolution plays: drawn off the frame, in slices
 * of at most a millisecond of a task each, and kept by its settings' values — volumes of one same
 * reverb share one tail, and a field edited in place draws another.
 */

/** The longest tail drawn, in seconds: a longer decay is cut where it is 60 dB down already. */
const MAX_TAIL = 8
/** The cutoff in hertz splitting the tail's bass from its trebles, each decaying at its own rate. */
const SPLIT = 2000
/** The milliseconds of a task one slice of drawing takes at most: the frame's work goes on. */
const SLICE_MS = 1
/** The samples drawn between two looks at the clock: a power of two. */
const STRIDE = 2048
/** The tails kept for the next asking, the one asked longest ago let go first: a reverb playing
 *  keeps its own in its convolution. */
const KEPT = 8

/** One tail: its samples once drawn, and their promise. */
export type Tail = { buffer: AudioBuffer | null; readonly ready: Promise<AudioBuffer> }

/** What the tail reads of its settings, clamped. */
type Shape = { decay: number; ratio: number; density: number; diffusion: number; air: number }

const tails = new Map<string, Tail>()

/** Every tail kept let go: the page's context closed, nothing plays them any more. */
export function forgetTails() {
  tails.clear()
}

/** A seeded noise in [-1, 1): one settings draw one tail. */
function noise(seed: number) {
  let state = seed >>> 0 || 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 2147483648 - 1
  }
}

/**
 * One channel of decorrelated noise, a step a stride: grains the `density` thins and the
 * `diffusion` smooths into noise, its bass falling 60 dB over `decayTime` and its trebles over
 * `decayTime × decayHFRatio`, the air taking `airAbsorptionGainHF` of them a metre travelled;
 * scaled to unit energy, so the gains alone set the level.
 */
function* channel(data: Float32Array, shape: Shape, rate: number, seed: number) {
  const { decay, ratio, density, diffusion, air } = shape
  const lowStep = 10 ** (-3 / (decay * rate)),
    highStep = 10 ** (-3 / (decay * ratio * rate)) * air ** (SPEED_OF_SOUND / rate)
  const pole = 1 - Math.exp((-2 * Math.PI * SPLIT) / rate),
    next = noise(seed)
  let low = 0,
    lowGain = 1,
    highGain = 1,
    energy = 0
  for (let k = 0; k < data.length; k++) {
    const white = next()
    const grain = (next() + 1) / 2 < 0.05 + 0.95 * density ? white : 0
    const sample = diffusion * white + (1 - diffusion) * grain
    low += pole * (sample - low)
    const value = low * lowGain + (sample - low) * highGain
    data[k] = value
    energy += value * value
    lowGain *= lowStep
    highGain *= highStep
    if ((k & (STRIDE - 1)) === STRIDE - 1) yield
  }
  const scale = energy > 0 ? 1 / Math.sqrt(energy) : 0
  for (let k = 0; k < data.length; k++) {
    data[k] *= scale
    if ((k & (STRIDE - 1)) === STRIDE - 1) yield
  }
}

/** `buffer`'s two channels drawn for `shape`, a task given back each millisecond. */
async function draw(buffer: AudioBuffer, shape: Shape) {
  for (let k = 0; k < 2; k++) {
    const steps = channel(buffer.getChannelData(k), shape, buffer.sampleRate, 0x9e3779b9 + k)
    let start = cpuNow()
    while (!steps.next().done)
      if (cpuNow() - start >= SLICE_MS) {
        await yieldToEventLoop()
        start = cpuNow()
      }
  }
  return buffer
}

/** The tail of `reverb` at `context`'s rate: the one kept for equal settings, else one drawn from
 *  now on across tasks — `buffer` stays `null` until its `ready` settles. */
export function tailOf(context: BaseAudioContext, reverb: SoundReverb | null): Tail {
  const shape: Shape = {
    decay: clamp(read(reverb, R, 'decayTime'), 0.1, 20),
    ratio: clamp(read(reverb, R, 'decayHFRatio'), 0.1, 2),
    density: clamp(read(reverb, R, 'density'), 0, 1),
    diffusion: clamp(read(reverb, R, 'diffusion'), 0, 1),
    air: clamp(read(reverb, R, 'airAbsorptionGainHF'), 1e-3, 1),
  }
  const rate = context.sampleRate
  const key = `${rate} ${shape.decay} ${shape.ratio} ${shape.density} ${shape.diffusion} ${shape.air}`
  let tail = tails.get(key)
  if (tail) tails.delete(key)
  else {
    const frames = Math.max(1, Math.ceil(Math.min(shape.decay, MAX_TAIL) * rate))
    const made: Tail = { buffer: null, ready: draw(context.createBuffer(2, frames, rate), shape) }
    void made.ready.then((buffer) => (made.buffer = buffer))
    tail = made
  }
  tails.set(key, tail)
  if (tails.size > KEPT) tails.delete(tails.keys().next().value!)
  return tail
}
