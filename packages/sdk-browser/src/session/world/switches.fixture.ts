import assert from 'node:assert/strict'
import type { MeasuredWorld } from '../explorer.ts'
import { sessionOptions } from './options.ts'
import type { worldSwitches } from './switches.ts'

/** A world's runtime with nothing open: asked to renew or redraw, it does nothing. */
export const idleRuntime = () => ({
  explorer: null as MeasuredWorld | null,
  renew() {},
  invalidate() {},
})

/** An open session that takes every switch and records those written through `setter`. */
export function recording(setter: string) {
  const written: unknown[][] = []
  const setters: Record<string, unknown> = {
    [setter]: (...write: unknown[]) => void written.push(write),
  }
  const explorer = new Proxy(setters, {
    get: (held, name) => held[name as string] ?? (() => {}),
  }) as unknown as MeasuredWorld
  return { explorer, written, runtime: idleRuntime() }
}

/** Counts the renewals and redraws a runtime was asked for. */
export function countingRuntime() {
  const counts = { renewed: 0, invalidated: 0 }
  const runtime = {
    explorer: null as MeasuredWorld | null,
    renew: () => void counts.renewed++,
    invalidate: () => void counts.invalidated++,
  }
  return { runtime, counts }
}

/** Opens the recorded session: the page's `field` is written into it once, then the runtime holds it
 *  and the record starts again for the in-place writes. */
export function openOnce(
  switches: ReturnType<typeof worldSwitches>,
  { explorer, written, runtime }: ReturnType<typeof recording>,
  field: string,
  value: unknown,
) {
  switches.apply(explorer, sessionOptions({}, {}))
  assert.deepEqual(
    written.filter(([name]) => name === field),
    [[field, value]],
    'written into the session once it is open',
  )
  written.length = 0
  runtime.explorer = explorer
}
