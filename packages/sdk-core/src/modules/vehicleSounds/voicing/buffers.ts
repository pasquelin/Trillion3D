import type { SoundBuffer } from '../../audio/engine.ts'
import type { BufferMaker } from '../store/soundStore.ts'
import { drawEngine, drawKnock, drawRoll, drawSqueal, SAMPLE_RATE, type Drawing } from './synth.ts'

/** An engine's two loops, on load and off it, and the revolutions a minute they sound at a
 *  playback rate of 1. */
export type EngineBuffers = { readonly on: SoundBuffer; readonly off: SoundBuffer; rpm: number }

/** The loops every vehicle shares: a tyre's squeal, its roll on hard and on loose ground, and a
 *  body's knock. */
export type SharedBuffers = {
  readonly squeal: SoundBuffer
  readonly hard: SoundBuffer
  readonly loose: SoundBuffer
  readonly knock: SoundBuffer
}

/** The engines kept for the next asking, the one asked longest ago let go first: a vehicle playing
 *  one keeps it in its sounds. */
const KEPT_ENGINES = 8

/** What one maker of buffers holds drawn: its engines by their drawing's key, and the shared loops
 *  (`null` where it made none). */
type Kept = { engines: Map<string, EngineBuffers>; shared: SharedBuffers | null | undefined }

/** Each maker's buffers: the page's one, or a test's. */
const kept = new WeakMap<BufferMaker, Kept>()

function keptBy(make: BufferMaker) {
  let held = kept.get(make)
  if (!held) kept.set(make, (held = { engines: new Map(), shared: undefined }))
  return held
}

/** The drawing of an engine's loops, the key they are kept by: its cylinders, strokes and timbre,
 *  and the whole revolutions a minute they are drawn at. */
export const engineKey = (cylinders: number, strokes: number, timbre: number, rpm: number) =>
  `${cylinders} ${strokes} ${timbre} ${rpm}`

/** The samples `samples` made into a buffer by `make`, a step of their own: a page copies them into
 *  an `AudioBuffer`. */
function* made(make: BufferMaker, samples: Float32Array<ArrayBuffer>) {
  yield
  return make(samples, SAMPLE_RATE)
}

/**
 * The loops of an engine of `cylinders` cylinders and `strokes` strokes as bright as `timbre`,
 * drawn at `rpm`, whole revolutions a minute, and made by `make`: the ones kept for the same
 * drawing (`engineKey`), else drawn — in slices, in the task the store schedules, never in a tick.
 * `null` where `make` makes none.
 */
export function* engineBuffers(
  make: BufferMaker,
  cylinders: number,
  strokes: number,
  timbre: number,
  rpm: number,
): Drawing<EngineBuffers | null> {
  const { engines } = keptBy(make)
  const key = engineKey(cylinders, strokes, timbre, rpm)
  let held = engines.get(key)
  if (held) engines.delete(key)
  else {
    const on = yield* drawEngine(cylinders, strokes, timbre, rpm, true)
    const off = yield* drawEngine(cylinders, strokes, timbre, rpm, false)
    const loaded = yield* made(make, on.samples),
      unloaded = yield* made(make, off.samples)
    if (!loaded || !unloaded) return null
    held = { on: loaded, off: unloaded, rpm: on.rpm }
  }
  engines.set(key, held)
  if (engines.size > KEPT_ENGINES) engines.delete(engines.keys().next().value!)
  return held
}

/** The loops every vehicle shares, made by `make`: drawn in slices at the first asking, then kept;
 *  `null` where `make` makes none. */
export function* sharedBuffers(make: BufferMaker): Drawing<SharedBuffers | null> {
  const held = keptBy(make)
  if (held.shared !== undefined) return held.shared
  const squeal = yield* made(make, yield* drawSqueal()),
    hard = yield* made(make, yield* drawRoll(false)),
    loose = yield* made(make, yield* drawRoll(true)),
    knock = yield* made(make, yield* drawKnock())
  held.shared = squeal && hard && loose && knock ? { squeal, hard, loose, knock } : null
  return held.shared
}
