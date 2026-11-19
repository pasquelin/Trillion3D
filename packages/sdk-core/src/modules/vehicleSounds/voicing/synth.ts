/**
 * THE VEHICLES' SAMPLES, drawn by the engine from no file: an engine's cycle at one speed, on load
 * and off it; a tyre's squeal; a tyre's roll on hard and on loose ground; a body's knock. Each
 * loop holds a whole number of its periods, so it plays round without a seam, and is pitched by the
 * sound's playback rate — an engine's at its revolutions over those it was drawn at. An engine's
 * sample is a few multiplications: its decays and oscillations are carried from one sample to the
 * next, no exponential nor sine computed per sample; the squeal alone, a second drawn once a page,
 * computes its wavering note's. Drawn once a page for each engine and kept (`./buffers.ts`), off
 * the physics' tick and in slices: each drawing is a generator that yields every `STRIDE` samples,
 * which the store's scheduler runs a slice of a task at a time (`SampleScheduler`), so no frame
 * waits on a whole loop. Peaks at `PEAK`, the levels set by the voicing alone.
 */

import { lerp } from '../../../../../math/src/scalar/reals.ts'
import { xorshiftRandom } from '../../../../../math/src/sequence/random.ts'

/** Samples a second the loops are drawn at: the rate most audio hardware runs at, the page's
 *  context resampling them where its own differs. */
export const SAMPLE_RATE = 48000

/** The level of a loop's loudest sample: room left under full scale. */
const PEAK = 0.9

/** The samples a drawing goes between two yields: a power of two, some tens of microseconds. */
const STRIDE = 2048
/** A sample's index masked by it is `SLICE_MASK` at each stride's last sample. */
const SLICE_MASK = STRIDE - 1
/** A drawing's steps: each a slice of it, its loop at the end. */
export type Drawing<T> = Generator<void, T, void>

/** Seconds an engine's loop lasts, about: long enough that the cycle-to-cycle variation of its
 *  firings is heard as an engine's, not as a loop's beat. */
const ENGINE_LOOP = 1.5

/**
 * The cycle-to-cycle variation of the firings' strength, a share: a spark-ignition engine's peak
 * pressure varies by a few percent from one cycle to the next at load, and by more with the
 * throttle closed, where it burns a thinner charge (the coefficient of variation of the indicated
 * mean effective pressure, 2 to 5 % at load, up to 10 % and more at light load).
 */
const VARIATION = { loaded: 0.04, unloaded: 0.1 } as const

/** The exhaust's resonance at the loop's speed, hertz, from a muffled pipe to an open one
 *  (`timbre` 0 to 1): the band a car's exhaust note is heard in, some 100 to 400 Hz. */
const RESONANCE = { low: 100, high: 400 } as const

/** A gas turbine's whine, as an order of its output shaft's turn: its compressor's blades passing,
 *  declared as a game's choice — no measure of the tank's turbine's spectrum is at hand. */
const WHINE_ORDER = 30

/** A tyre's squeal's note, hertz: a sliding tyre's tread squeals about 1 kHz, the band its
 *  measured squeal peaks in (0.5 to 1.5 kHz). */
const SQUEAL_HZ = 1000

/** The tyre/road noise's band, hertz: a rolling tyre's noise peaks at 800 to 1000 Hz on a road
 *  (close-proximity measurements). */
const ROLL_HZ = 900

/** A seeded noise in [-1, 1) (`xorshiftRandom`): one seed draws one loop. */
function noise(seed: number) {
  const next = xorshiftRandom(seed)
  return () => 2 * next() - 1
}

/** `data` brought to `PEAK` at its loudest, its mean taken out first: a loop holds no offset. */
function* normalise(data: Float32Array<ArrayBuffer>): Drawing<Float32Array<ArrayBuffer>> {
  let mean = 0
  for (let k = 0; k < data.length; k++) {
    mean += data[k]
    if ((k & SLICE_MASK) === SLICE_MASK) yield
  }
  mean /= data.length || 1
  let most = 0
  for (let k = 0; k < data.length; k++) {
    most = Math.max(most, Math.abs((data[k] -= mean)))
    if ((k & SLICE_MASK) === SLICE_MASK) yield
  }
  const scale = most > 0 ? PEAK / most : 0
  for (let k = 0; k < data.length; k++) {
    data[k] *= scale
    if ((k & SLICE_MASK) === SLICE_MASK) yield
  }
  return data
}

/** `data` through a band-pass of `hz` and quality `q` (the audio cookbook's biquad, its gain 1 at
 *  the centre), in place. */
function* bandPass(data: Float32Array, hz: number, q: number): Drawing<void> {
  const w = (2 * Math.PI * hz) / SAMPLE_RATE,
    alpha = Math.sin(w) / (2 * q),
    a0 = 1 + alpha
  const b0 = alpha / a0,
    a1 = (-2 * Math.cos(w)) / a0,
    a2 = (1 - alpha) / a0
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0
  for (let k = 0; k < data.length; k++) {
    const x = data[k],
      y = b0 * x - b0 * x2 - a1 * y1 - a2 * y2
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
    data[k] = y
    if ((k & SLICE_MASK) === SLICE_MASK) yield
  }
}

/** `length` samples of `next`'s noise through a band-pass of `hz` and quality `q` (`bandPass`). */
function* noiseBand(
  length: number,
  next: () => number,
  hz: number,
  q: number,
): Drawing<Float32Array<ArrayBuffer>> {
  const data = new Float32Array(length)
  for (let k = 0; k < length; k++) {
    data[k] = next()
    if ((k & SLICE_MASK) === SLICE_MASK) yield
  }
  yield* bandPass(data, hz, q)
  return data
}

/** The one-pole low-pass's share a sample of a cutoff at `hz`. */
const pole = (hz: number) => 1 - Math.exp((-2 * Math.PI * hz) / SAMPLE_RATE)

/** An engine's loop: its samples, and the revolutions a minute it holds them at — the speed a
 *  playback rate of 1 sounds, close to the one asked, the loop holding whole cycles. */
type EngineLoop = { samples: Float32Array<ArrayBuffer>; rpm: number }

/**
 * An engine of `cylinders` cylinders (0, a gas turbine) and `strokes` strokes turning at `rpm` —
 * or, where a cycle at `rpm` outlasts `ENGINE_LOOP`, at the speed one cycle fills it —, its
 * exhaust as bright as `timbre` (0 to 1), on load or off it. A piston engine fires `cylinders`
 * times a cycle of `strokes / 2` turns, evenly: each firing a pressure pulse — a raised cosine over
 * half the gap between two firings on load, four fifths of it off load, the rounder — ringing the
 * exhaust at its resonance and decaying before the next, with the rush of the gas, a burst of noise
 * that decays faster; on load sharper, brighter and noisier, each firing varying as a real one does
 * (`VARIATION`). A turbine fires none: its whine (`WHINE_ORDER`) and the roar of its flow, both
 * stronger on load.
 */
export function* drawEngine(
  cylinders: number,
  strokes: number,
  timbre: number,
  rpm: number,
  loaded: boolean,
): Drawing<EngineLoop> {
  const turns = cylinders > 0 ? strokes / 2 : 1
  // A cycle never longer than the loop: an engine turning a few revolutions a minute is drawn
  // faster, the loop saying the speed it holds.
  const cycle = Math.min(ENGINE_LOOP, (60 / rpm) * turns)
  const cycles = Math.max(1, Math.round(ENGINE_LOOP / cycle))
  const length = Math.max(1, Math.round(cycles * cycle * SAMPLE_RATE))
  // The speed the loop holds exactly: its cycles' turns of the crank over its length's minutes.
  const held = (cycles * turns * SAMPLE_RATE * 60) / length
  const data = new Float32Array(length)
  if (cylinders > 0) yield* firings(data, cycles * cylinders, timbre, loaded)
  else yield* turbine(data, cycles, loaded)
  return { samples: yield* normalise(data), rpm: held }
}

/** `count` evenly spaced firings drawn over `data` (`drawEngine`). */
function* firings(
  data: Float32Array,
  count: number,
  timbre: number,
  loaded: boolean,
): Drawing<void> {
  const next = noise(loaded ? 0x51ed2701 : 0x0ff10ad5)
  const gap = data.length / count,
    duty = gap * (loaded ? 0.5 : 0.8)
  const resonance = lerp(RESONANCE.low, RESONANCE.high, timbre)
  const ring = (2 * Math.PI * resonance) / SAMPLE_RATE
  const ringCos = Math.cos(ring),
    ringSin = Math.sin(ring)
  const swell = (2 * Math.PI) / duty,
    swellCos = Math.cos(swell),
    swellSin = Math.sin(swell)
  // The ring decays over a share of the gap: shorter, brighter, on load and with a bright timbre.
  const ringFall = Math.exp(-1 / (gap * (loaded ? 0.35 - 0.2 * timbre : 0.6)))
  const rushFall = Math.exp(-1 / (gap * 0.15))
  const rushLevel = loaded ? 0.35 + 0.25 * timbre : 0.1
  const ringLevel = loaded ? 0.6 : 0.25
  const smooth = pole(loaded ? 2500 + 2500 * timbre : 1500)
  const variation = loaded ? VARIATION.loaded : VARIATION.unloaded
  let fired = -1,
    strength = 1,
    rc = 1,
    rs = 0,
    sc = 1,
    ss = 0,
    ringAmp = 0,
    rushAmp = 0,
    hiss = 0
  for (let k = 0; k < data.length; k++) {
    const firing = Math.floor(k / gap)
    if (firing !== fired) {
      fired = firing
      strength = 1 + variation * next()
      rc = sc = 1
      rs = ss = 0
      ringAmp = ringLevel * strength
      rushAmp = rushLevel * strength
    }
    const into = k - firing * gap
    // The raised cosine's swell, `(1 − cos)/2`, over the duty, then nothing.
    const pressure = into < duty ? (strength * (1 - sc)) / 2 : 0
    hiss += smooth * (next() * rushAmp - hiss)
    data[k] = pressure + ringAmp * rs + hiss
    const r = rc * ringCos - rs * ringSin
    rs = rs * ringCos + rc * ringSin
    rc = r
    const s = sc * swellCos - ss * swellSin
    ss = ss * swellCos + sc * swellSin
    sc = s
    ringAmp *= ringFall
    rushAmp *= rushFall
    if ((k & SLICE_MASK) === SLICE_MASK) yield
  }
}

/** A gas turbine's `turns` turns of its shaft drawn over `data` (`drawEngine`): its whine at
 *  `WHINE_ORDER` and its second harmonic, over the roar of its flow, a low-passed noise. */
function* turbine(data: Float32Array, turns: number, loaded: boolean): Drawing<void> {
  const next = noise(loaded ? 0x7a5b1e01 : 0x7a5b1e02)
  const w = (2 * Math.PI * WHINE_ORDER * turns) / data.length,
    wc = Math.cos(w),
    ws = Math.sin(w)
  const roar = pole(600)
  const whine = loaded ? 0.5 : 0.3,
    flow = loaded ? 1 : 0.6
  let c = 1,
    s = 0,
    low = 0
  for (let k = 0; k < data.length; k++) {
    low += roar * (next() * flow - low)
    data[k] = whine * (s + 0.3 * 2 * s * c) + 3 * low
    const r = c * wc - s * ws
    s = s * wc + c * ws
    c = r
    if ((k & SLICE_MASK) === SLICE_MASK) yield
  }
}

/** A second of a sliding tyre's squeal: a note at `SQUEAL_HZ` and its second and third harmonics,
 *  its pitch wavering by 2 % and 1 % at 3 and 7 Hz as the tread grips and lets go, over a band of
 *  noise about it. Every waver a whole number of periods in the second: it loops without a seam. */
export function* drawSqueal(): Drawing<Float32Array<ArrayBuffer>> {
  const data = new Float32Array(SAMPLE_RATE),
    band = yield* noiseBand(SAMPLE_RATE, noise(0x5a9ea1), 2000, 0.7)
  let phase = 0
  for (let k = 0; k < data.length; k++) {
    const t = k / SAMPLE_RATE
    const hz =
      SQUEAL_HZ * (1 + 0.02 * Math.sin(2 * Math.PI * 3 * t) + 0.01 * Math.sin(2 * Math.PI * 7 * t))
    const s = Math.sin(phase),
      c = Math.cos(phase)
    data[k] = s + 0.35 * 2 * s * c + 0.15 * s * (3 - 4 * s * s) + 0.3 * band[k]
    phase += (2 * Math.PI * hz) / SAMPLE_RATE
    if ((k & SLICE_MASK) === SLICE_MASK) yield
  }
  return yield* normalise(data)
}

/** A second of a tyre rolling: on hard ground its noise in the tyre/road band (`ROLL_HZ`) over a
 *  low rumble; on loose ground (`loose`) the crunch of grains under the tread — short bursts some
 *  six hundred a second, bright — over a deeper rumble. */
export function* drawRoll(loose: boolean): Drawing<Float32Array<ArrayBuffer>> {
  const next = noise(loose ? 0x6a7e1 : 0x40ad)
  let data: Float32Array<ArrayBuffer>
  if (!loose) data = yield* noiseBand(SAMPLE_RATE, next, ROLL_HZ, 0.7)
  else {
    data = new Float32Array(SAMPLE_RATE)
    const fall = Math.exp(-1 / (0.0015 * SAMPLE_RATE)),
      chance = 600 / SAMPLE_RATE
    let grain = 0
    for (let k = 0; k < data.length; k++) {
      if ((next() + 1) / 2 < chance) grain = 0.5 + 0.5 * Math.abs(next())
      data[k] = grain * next()
      grain *= fall
      if ((k & SLICE_MASK) === SLICE_MASK) yield
    }
    yield* bandPass(data, 2500, 0.9)
  }
  const rumble = pole(loose ? 200 : 150)
  let low = 0
  for (let k = 0; k < data.length; k++) {
    low += rumble * (next() - low)
    data[k] += (loose ? 3 : 2) * low
    if ((k & SLICE_MASK) === SLICE_MASK) yield
  }
  return yield* normalise(data)
}

/** A body's knock, 0.8 s, played once: the thump of its mass at 60 Hz, the ring of its panels — a
 *  narrow band of noise at 500 Hz — and the crack of the blow, each decaying at its own rate. */
export function* drawKnock(): Drawing<Float32Array<ArrayBuffer>> {
  const length = Math.round(0.8 * SAMPLE_RATE)
  const data = new Float32Array(length),
    next = noise(0x6b0c)
  const panel = yield* noiseBand(length, next, 500, 4)
  const w = (2 * Math.PI * 60) / SAMPLE_RATE,
    wc = Math.cos(w),
    ws = Math.sin(w)
  const thumpFall = Math.exp(-1 / (0.12 * SAMPLE_RATE)),
    ringFall = Math.exp(-1 / (0.2 * SAMPLE_RATE)),
    crackFall = Math.exp(-1 / (0.015 * SAMPLE_RATE))
  let c = 1,
    s = 0,
    thump = 1,
    ring = 3,
    crack = 0.6
  for (let k = 0; k < length; k++) {
    data[k] = thump * s + ring * panel[k] + crack * next()
    const r = c * wc - s * ws
    s = s * wc + c * ws
    c = r
    thump *= thumpFall
    ring *= ringFall
    crack *= crackFall
    if ((k & SLICE_MASK) === SLICE_MASK) yield
  }
  return yield* normalise(data)
}
