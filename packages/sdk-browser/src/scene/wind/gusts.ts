import { DEG2RAD } from '../../../../math/src/constants.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { mulberry32, type Random } from '../../../../math/src/sequence/random.ts'
import { saturate, smoothstep, wrap } from '../../../../math/src/scalar/reals.ts'
import { WIND_RULES } from '../../../../sdk-core/src/contracts/windOptions.ts'
import type { FamilyValues } from '../../../../sdk-core/src/runtime/settingFamilies.ts'
import { WIND, WIND_PERIOD, WIND_STATE } from './windWgsl.ts'

/** The seed a world's gusts are drawn from unless it names its own: the same gusts every run. */
const WIND_SEED = 0x57494e44

/** The share of a gust's length its rise takes, and its fall: the two never meet. */
const GUST_RAMP = 0.35
/** The shares of the mean period between two gusts' starts (`1 / windGustFrequency`) a gust lasts,
 *  at least and at most, and the mean of the calm before it: the three add to the mean period. */
const GUST_SHORTEST = 0.4,
  GUST_SPREAD = 0.4,
  GUST_MEAN_CALM = 1 - GUST_SHORTEST - GUST_SPREAD / 2
/** The least height of a gust, of 1: each is drawn between it and 1. */
const GUST_LEAST = 0.5
/** The world's seconds a step may leave behind its last gust's end before the gusts between are
 *  skipped, the next drawn from the step's end: a step of hours draws no gust one by one, and only
 *  a step of more than ten minutes — never a frame — makes the gusts hang on how the clock was cut.
 */
const GUSTS_BEHIND = 600
/** The most gusts one step draws: past `GUSTS_BEHIND` at the highest frequency the setting takes,
 *  each gust passes at least `GUST_SHORTEST` of a period, so these draws reach the step's end; past
 *  the seconds a gust's length still adds to, the gusts stop where they are rather than draw
 *  without end. */
const MOST_DRAWS = ceilDiv(GUSTS_BEHIND * WIND_RULES.windGustFrequency.range[1], GUST_SHORTEST) + 1

/**
 * THE GUSTS OF A WORLD'S WIND: a state machine on the CPU, deterministic, that advances by the
 * world's seconds alone — never by the frames —, so its gust at a time is the same whatever steps
 * reached it, short of one of more than `GUSTS_BEHIND` seconds. Each gust is drawn from the
 * seed in turn as the one before ends: the calm before it (exponential, so the gusts come as a
 * Poisson process), its length and its height; it rises and falls by a smooth step over
 * `GUST_RAMP` of its length each, held at its height between. While the frequency is 0 no gust is
 * drawn — one under way ends as drawn —, and the next is drawn from the start of the first step it
 * is above 0 again. A new frequency draws again the gust still to come from the start of the step
 * it is set at — its calm memoryless, the gusts stay a Poisson process —; one under way ends as
 * drawn. A step that passes more than `GUSTS_BEHIND` seconds beyond the last gust skips the
 * gusts between and draws the next from its end: the same gusts for the same steps and settings.
 */
export class WindGusts {
  readonly #random: Random
  /** The world's seconds the gusts lived. */
  #time = 0
  /** No gust is drawn: the frequency was 0. */
  #idle = true
  /** The gust drawn last: its start and end, in the world's seconds, its height and the
   *  frequency it was drawn at. */
  #start = 0
  #end = 0
  #height = 0
  #frequency = 0

  constructor(seed = WIND_SEED) {
    this.#random = mulberry32(seed)
  }

  /** The world's seconds the gusts lived. */
  get time() {
    return this.#time
  }

  /** The gusts moved on by `seconds` of the world's clock, at `frequency` gusts a second. */
  advance(seconds: number, frequency: number) {
    const from = this.#time
    this.#time += seconds
    if (!(frequency > 0)) {
      // A gust under way ends as drawn; one still to come is dropped.
      if (this.#idle || this.#start > this.#time || this.#time >= this.#end) this.#idle = true
      return
    }
    // The first gust after a calm of no frequency is drawn from the step's start, whatever its
    // length: the same gusts however the seconds are cut. So is the gust still to come under a
    // frequency that changed: the new one acts from this step.
    if (this.#idle || (frequency !== this.#frequency && from < this.#start))
      this.#draw(from, frequency)
    if (this.#time - this.#end > GUSTS_BEHIND) this.#draw(this.#time, frequency)
    for (let draws = 0; this.#time >= this.#end && draws < MOST_DRAWS; draws++)
      this.#draw(this.#end, frequency)
  }

  /** The gust under way, from 0 to 1: 0 in a calm, its height between its rise and its fall. */
  get value() {
    if (this.#idle || this.#time <= this.#start || this.#time >= this.#end) return 0
    const ramp = (this.#end - this.#start) * GUST_RAMP
    const up = smoothstep(saturate((this.#time - this.#start) / ramp))
    const down = smoothstep(saturate((this.#end - this.#time) / ramp))
    return this.#height * up * down
  }

  /** The next gust drawn after `from`, at `frequency` gusts a second. */
  #draw(from: number, frequency: number) {
    const period = 1 / frequency
    this.#start = from - Math.log(1 - this.#random()) * GUST_MEAN_CALM * period
    this.#end = this.#start + (GUST_SHORTEST + GUST_SPREAD * this.#random()) * period
    this.#height = GUST_LEAST + (1 - GUST_LEAST) * this.#random()
    this.#frequency = frequency
    this.#idle = false
  }
}

/**
 * A WORLD'S WIND as its shaders read it (`Wind`): its gusts (`WindGusts`) and the drift of its
 * swirls, advanced by the world's seconds, and the state at the image before kept beside this
 * one's, so a shader finds where a moved vertex stood. Its drift is the integral of its speed,
 * so a change of speed or direction moves the swirls on from where they stand.
 */
export class WorldWind {
  readonly #gusts: WindGusts
  /** The drift of the swirls along the wind, in lattice cells, wrapped by `WIND_PERIOD`. */
  #offsetX = 0
  #offsetY = 0
  /** `Wind`'s words: this image's state, then the one before. */
  readonly #words = new Float32Array(WIND.words)
  /** No image was advanced to yet: the first has no image before, its own stands for it. */
  #first = true

  constructor(seed = WIND_SEED) {
    this.#gusts = new WindGusts(seed)
  }

  /**
   * The wind moved on by `seconds` of the world's clock under `values`: the state written last
   * kept as the image before's, then this image's written.
   * @param values - The world's wind settings (`world.wind`).
   * @param clock - Its `seconds`: the world's seconds since the last image, 0 while it is paused,
   *   read here — a number handed to a call is boxed by it, at each image.
   */
  advance(values: FamilyValues<'wind'>, clock: { readonly seconds: number }) {
    const seconds = clock.seconds
    const words = this.#words
    words.copyWithin(WIND.at.prev, WIND.at.now, WIND.at.now + WIND_STATE.words)
    this.#gusts.advance(seconds, values.windGustFrequency)
    const angle = values.windDirection * DEG2RAD
    const dx = Math.cos(angle),
      dy = Math.sin(angle)
    const cells = (values.windSpeed * seconds) / values.windScale
    this.#offsetX = wrap(this.#offsetX + dx * cells, WIND_PERIOD)
    this.#offsetY = wrap(this.#offsetY + dy * cells, WIND_PERIOD)
    const at = WIND.at.now
    words[at + WIND_STATE.at.direction] = dx
    words[at + WIND_STATE.at.direction + 1] = dy
    words[at + WIND_STATE.at.offset] = this.#offsetX
    words[at + WIND_STATE.at.offset + 1] = this.#offsetY
    words[at + WIND_STATE.at.speed] = values.windSpeed
    words[at + WIND_STATE.at.gust] = this.#gusts.value
    words[at + WIND_STATE.at.gustStrength] = values.windGustStrength
    words[at + WIND_STATE.at.invScale] = 1 / values.windScale
    if (this.#first) words.copyWithin(WIND.at.prev, at, at + WIND_STATE.words)
    this.#first = false
  }

  /** `Wind`'s words written into `out` from its word `at`: this image's state, then the one
   *  before — the same at the first image. */
  write(out: Float32Array, at = 0) {
    out.set(this.#words, at)
  }
}
