import type { SoundBuffer } from '../../audio/engine.ts'
import type { BufferMaker } from '../store/soundStore.ts'
import { drawEngine, drawKnock, drawRoll, drawSqueal, SAMPLE_RATE } from './synth.ts'

/** An engine's two loops, on load and off it, and the revolutions a minute they sound at a
 *  playback rate of 1. */
export type EngineBuffers = { readonly on: SoundBuffer; readonly off: SoundBuffer; rpm: number }

/** The loops every vehicle shares: a tyre's squeal, its roll on hard and on loose ground, and a
 *  body's knock. */
type SharedBuffers = {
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
 *  and the revolutions they are drawn at, rounded. */
export const engineKey = (cylinders: number, strokes: number, timbre: number, rpm: number) =>
  `${cylinders} ${strokes} ${timbre} ${Math.round(rpm)}`

/**
 * The loops of an engine of `cylinders` cylinders and `strokes` strokes as bright as `timbre`,
 * drawn at `rpm` (rounded) and made by `make`: the ones kept for the same drawing (`engineKey`),
 * else drawn now — a few milliseconds, in the task the store schedules, never in a tick. `null`
 * where `make` makes none.
 */
export function engineBuffers(
  make: BufferMaker,
  cylinders: number,
  strokes: number,
  timbre: number,
  rpm: number,
): EngineBuffers | null {
  const { engines } = keptBy(make),
    turns = Math.round(rpm)
  const key = engineKey(cylinders, strokes, timbre, turns)
  let held = engines.get(key)
  if (held) engines.delete(key)
  else {
    const on = drawEngine(cylinders, strokes, timbre, turns, true)
    const off = drawEngine(cylinders, strokes, timbre, turns, false)
    const loaded = make(on.samples, SAMPLE_RATE),
      unloaded = make(off.samples, SAMPLE_RATE)
    if (!loaded || !unloaded) return null
    held = { on: loaded, off: unloaded, rpm: on.rpm }
  }
  engines.set(key, held)
  if (engines.size > KEPT_ENGINES) engines.delete(engines.keys().next().value!)
  return held
}

/** The loops every vehicle shares, made by `make`: drawn at the first asking, then kept; `null`
 *  where `make` makes none. */
export function sharedBuffers(make: BufferMaker): SharedBuffers | null {
  const held = keptBy(make)
  if (held.shared !== undefined) return held.shared
  const squeal = make(drawSqueal(), SAMPLE_RATE),
    hard = make(drawRoll(false), SAMPLE_RATE),
    loose = make(drawRoll(true), SAMPLE_RATE),
    knock = make(drawKnock(), SAMPLE_RATE)
  held.shared = squeal && hard && loose && knock ? { squeal, hard, loose, knock } : null
  return held.shared
}
