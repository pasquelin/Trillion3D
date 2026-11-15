import type { SoundReverb } from '../../../../sdk-core/src/modules/audio/soundSettings.ts'
import { FLAT_Q, MAX_FILTER, REVERB as R, read } from './defaults.ts'
import { SPEED_OF_SOUND } from './attenuation.ts'
import { tailOf, type Tail } from './reverbTail.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'

/**
 * AN AUDIO VOLUME'S REVERB, as the reference editor's plate reverb splits it: early reflections, then
 * the late tail. The early reflections are a feedback delay network of four lines (as
 * `FEarlyReflectionsFast`) whose lengths the engine takes from the volume's own box — its three
 * sizes and their mean, over the speed of sound —, mixed by a Householder matrix, each line
 * through a low-pass of `gainHF`; the tail a convolution with an impulse response drawn off the
 * frame from `decayTime`, `decayHFRatio`, `density`, `diffusion` and `airAbsorptionGainHF`
 * (`reverbTail.ts`). Both are fed `reflectionsDelay` (and `lateDelay` more for the tail) after the
 * direct sound.
 */

/** The share of the tail's decay the early reflections last. */
const EARLY_SHARE = 0.3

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
  /** The tail its convolution plays, or waits for (`reverbTail.ts`). */
  private tail: Tail | null = null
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
   *  again only when the settings' values changed, set once drawn. */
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
    const tail = tailOf(this.context, reverb)
    if (tail === this.tail) return
    this.tail = tail
    if (tail.buffer) this.convolver.buffer = tail.buffer
    else void tail.ready.then((buffer) => this.tail === tail && (this.convolver.buffer = buffer))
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
