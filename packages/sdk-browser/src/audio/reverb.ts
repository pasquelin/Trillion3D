import type { SoundReverb } from '../../../sdk-core/src/world/object/soundSettings.ts'
import { FLAT_Q, MAX_FILTER, REVERB as R, read } from './defaults.ts'
import { SPEED_OF_SOUND } from './attenuation.ts'
import { clamp } from '../../../math/src/scalar/reals.ts'

/**
 * AN AUDIO VOLUME'S REVERB, as the reference editor's plate reverb splits it: early reflections, then
 * the late tail. The early reflections are a feedback delay network of four lines (as
 * `FEarlyReflectionsFast`) whose lengths the engine takes from the volume's own box — its three
 * sizes and their mean, over the speed of sound —, mixed by a Householder matrix, each line
 * through a low-pass of `gainHF`; the tail a convolution with an impulse response drawn from
 * `decayTime`, `decayHFRatio`, `density`, `diffusion` and `airAbsorptionGainHF`. Both are fed
 * `reflectionsDelay` (and `lateDelay` more for the tail) after the direct sound.
 */

/** The longest tail drawn, in seconds: a longer decay is cut where it is 60 dB down already. */
const MAX_TAIL = 8
/** The share of the tail's decay the early reflections last. */
const EARLY_SHARE = 0.3
/** The cutoff in hertz splitting the tail's bass from its trebles, each decaying at its own rate. */
const SPLIT = 2000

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
 * The late tail's impulse response, two channels of decorrelated noise: grains the `density`
 * thins and the `diffusion` smooths into noise, its bass falling 60 dB over `decayTime` and its
 * trebles over `decayTime × decayHFRatio`, the air taking `airAbsorptionGainHF` of them a metre
 * travelled; each channel scaled to unit energy, so the gains alone set the level.
 */
function tailResponse(context: BaseAudioContext, reverb: SoundReverb | null) {
  const rate = context.sampleRate
  const decay = clamp(read(reverb, R, 'decayTime'), 0.1, 20)
  const ratio = clamp(read(reverb, R, 'decayHFRatio'), 0.1, 2)
  const density = clamp(read(reverb, R, 'density'), 0, 1),
    diffusion = clamp(read(reverb, R, 'diffusion'), 0, 1)
  const air = clamp(read(reverb, R, 'airAbsorptionGainHF'), 1e-3, 1)
  const frames = Math.max(1, Math.ceil(Math.min(decay, MAX_TAIL) * rate))
  const buffer = context.createBuffer(2, frames, rate)
  const lowStep = 10 ** (-3 / (decay * rate)),
    highStep = 10 ** (-3 / (decay * ratio * rate)) * air ** (SPEED_OF_SOUND / rate)
  const pole = 1 - Math.exp((-2 * Math.PI * SPLIT) / rate)
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel),
      next = noise(0x9e3779b9 + channel)
    let low = 0,
      lowGain = 1,
      highGain = 1,
      energy = 0
    for (let k = 0; k < frames; k++) {
      const white = next()
      const grain = (next() + 1) / 2 < 0.05 + 0.95 * density ? white : 0
      const sample = diffusion * white + (1 - diffusion) * grain
      low += pole * (sample - low)
      const value = low * lowGain + (sample - low) * highGain
      data[k] = value
      energy += value * value
      lowGain *= lowStep
      highGain *= highStep
    }
    const scale = energy > 0 ? 1 / Math.sqrt(energy) : 0
    for (let k = 0; k < frames; k++) data[k] *= scale
  }
  return buffer
}

/** The four lines' seconds for a box of `sizes` metres: its three sizes and their mean over the
 *  speed of sound, none shorter than one render quantum (a Web Audio cycle needs that delay). */
function lineDelays(sizes: readonly number[], sampleRate: number) {
  const least = 128 / sampleRate + 1e-4
  const mean = (sizes[0] + sizes[1] + sizes[2]) / 3
  return [sizes[0], sizes[1], sizes[2], mean].map((size) => clamp(size / SPEED_OF_SOUND, least, 1))
}

/** One of the early reflections' four lines: its delay, its low-pass and its feedback. */
type Line = { delay: DelayNode; absorb: BiquadFilterNode; back: GainNode }

/** One reverb into `out`, silent (`wet` at 0) until its volume's listener brings it in: what the
 *  sends feed (`input`), its early network and its tail. */
export class ReverbUnit {
  readonly input: GainNode
  readonly wet: GainNode
  private readonly early: GainNode
  private readonly late: GainNode
  private readonly preDelay: DelayNode
  private readonly lateDelay: DelayNode
  private readonly convolver: ConvolverNode
  /** The Householder mix (-1/2 of every line into every line) and the input's quarter. */
  private readonly mix: GainNode
  private readonly scale: GainNode
  private readonly lines: Line[]
  /** The settings the tail was drawn for. */ private drawn: SoundReverb | null | undefined
  private readonly context: BaseAudioContext
  constructor(context: BaseAudioContext, out: AudioNode) {
    this.context = context
    const gain = (value: number) => {
      const node = context.createGain()
      node.gain.value = value
      return node
    }
    this.input = gain(1)
    this.wet = gain(0)
    this.early = gain(1)
    this.late = gain(1)
    this.mix = gain(-0.5)
    this.scale = gain(0.25)
    this.preDelay = context.createDelay(1)
    this.lateDelay = context.createDelay(1)
    this.convolver = context.createConvolver()
    this.convolver.normalize = false
    this.lines = [0, 1, 2, 3].map(() => this.line())
    this.input.connect(this.preDelay).connect(this.scale)
    this.input.connect(this.lateDelay).connect(this.convolver).connect(this.late)
    this.early.connect(this.wet)
    this.late.connect(this.wet)
    this.wet.connect(out)
  }
  /** One line of the early network: fed the input's quarter and the mix, read into the early out,
   *  fed back into itself and the mix through its low-pass. */
  private line(): Line {
    const delay = this.context.createDelay(1),
      absorb = this.context.createBiquadFilter(),
      back = this.context.createGain()
    absorb.type = 'lowpass'
    // Flat, its gain at most 1: each loop's gain stays its feedback's, under 1, and dies away.
    absorb.Q.value = FLAT_Q
    this.scale.connect(delay)
    this.mix.connect(delay)
    delay.connect(absorb).connect(back)
    back.connect(delay)
    back.connect(this.mix)
    delay.connect(this.early)
    return { delay, absorb, back }
  }
  /** Its settings, and the box's sizes its early lines take their lengths from; the tail drawn
   *  again only when the settings are another object. */
  configure(reverb: SoundReverb | null, sizes: readonly number[]) {
    const decay = clamp(read(reverb, R, 'decayTime'), 0.1, 20)
    const delays = lineDelays(sizes, this.context.sampleRate)
    const hf = clamp(read(reverb, R, 'gainHF'), 0, 1)
    this.lines.forEach(({ delay, absorb, back }, k) => {
      delay.delayTime.value = delays[k]
      absorb.frequency.value = Math.max(500, MAX_FILTER * hf ** 3)
      back.gain.value = 10 ** ((-3 * delays[k]) / (decay * EARLY_SHARE))
    })
    const reflections = clamp(read(reverb, R, 'reflectionsDelay'), 0, 0.3)
    this.preDelay.delayTime.value = reflections
    this.lateDelay.delayTime.value = reflections + clamp(read(reverb, R, 'lateDelay'), 0, 0.1)
    const level = clamp(read(reverb, R, 'gain'), 0, 1)
    this.early.gain.value = level * clamp(read(reverb, R, 'reflectionsGain'), 0, 3.16)
    this.late.gain.value = level * clamp(read(reverb, R, 'lateGain'), 0, 10)
    if (this.drawn !== reverb) this.convolver.buffer = tailResponse(this.context, reverb)
    this.drawn = reverb
  }
  /** Let go: nothing feeds it or hears it any more. */
  dispose() {
    const { input, wet, preDelay, lateDelay, convolver, early, late, mix, scale } = this
    for (const node of [input, wet, preDelay, lateDelay, convolver, early, late, mix, scale])
      node.disconnect()
    for (const { delay, absorb, back } of this.lines)
      for (const node of [delay, absorb, back]) node.disconnect()
  }
}
