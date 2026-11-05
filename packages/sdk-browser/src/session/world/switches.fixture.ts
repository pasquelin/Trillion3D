import type { MeasuredWorld } from '../explorer.ts'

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
