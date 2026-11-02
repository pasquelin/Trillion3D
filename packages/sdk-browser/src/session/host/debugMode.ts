import { addressFlag } from './addressFlag.ts'
import { families } from './families.ts'
import { createCadence, READER_EVERY } from '../../diagnostic/time/gpu/cadence.ts'

/** Whether a world or the page turned the debug mode on (`setDebugMode`). */
let asked = false
/** Whether the page's address carries `?profile`; the stats module's profile reads it too. */
export const profileAsked = addressFlag((params) => params.has('profile'))

/**
 * The engine's debug mode, a development build's tools against a shipping build: the frames are
 * filed into the CPU step profile and the engine profiler's report only in it, and the
 * measurement's code (`families.measurement`) is fetched only once it turns on, or by what reads it
 * — a listened diagnostic channel, an A/B layout. A page that never asks for it — a world's `debug`
 * option or setter, `?profile` in its address — files no frame into a profile. It
 * is the page's: every world reads it.
 */
export function debugMode() {
  return asked || profileAsked()
}

/** What debug mode asks of the GPU timers while a world or the page turned it on: one image in
 *  `READER_EVERY` (`../../diagnostic/time/gpu/cadence.ts`); every session follows it. */
export const debugCadence = createCadence()
let releaseDebug: (() => void) | undefined

/** Turns the page's debug mode on or off, from the next frame; on, fetches the debug code, and
 *  asks the GPU timers their readers' cadence (`debugCadence`). */
export function setDebugMode(on: boolean) {
  asked = on
  if (on) {
    families.measurement.get()
    releaseDebug ??= debugCadence.ask(READER_EVERY)
  } else {
    releaseDebug?.()
    releaseDebug = undefined
  }
}
