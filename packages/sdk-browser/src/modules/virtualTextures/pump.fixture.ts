// The pump of the pump tests (`pump.test.ts`, `pumpSettle.test.ts`): a list of requests served as a test says, its asks beside the feedback,
// its counters.
import assert from 'node:assert/strict'
import { createTilePump } from './pump.ts'
import { createTileCounters } from '../../materials/virtual/counters.ts'
import { sessionFrameBudget } from '../../geometry/integration/frameBudget.ts'
import type { TileRequest } from './requests.ts'

/** A pump over `count` requests that every serve lands, or, under `serving`, serves as it says: the
 *  tiles it landed, by their order, how many times it said a colour tile landed and the atlas's
 *  evictions. The requests are of the colour atlas, or with `kind` of the data atlas. */
export function pumpOf(
  count: number,
  serving?: (tx: number, atlas: { evictions: number }, landed: Set<number>) => string,
  level = 2,
  kind: 'color' | 'data' = 'color',
) {
  const landed = new Set<number>(),
    failed: string[] = [],
    said = { colour: 0 }
  const atlas = {
    kind,
    // Texture 1 has three tile levels below its tail: level 2 is its coarsest.
    textures: { 1: { layout: { tail: 3 } } },
    evictions: 0,
    resides: ({ tx }: { tx: number }) => landed.has(tx),
    poolOf: () => ({ tileBytes: 1 }),
  }
  const list = Array.from({ length: count }, (_, tx) => ({
    atlas,
    key: { slot: 1, level, tx, ty: 0 },
    weight: 1,
  })) as unknown as TileRequest[]
  const wanted = { list, from: 0, to: count }
  // The tiles asked beside the feedback for the next pass (`requests.ts`, `ask`).
  const asked: TileRequest[] = []
  const requests = {
    /** The frame of the feedback the list came from: a `take` that hears one (`heard`) moves it on, as a feedback that came back does. */
    frame: 1,
    heard: true,
    /** Whether a feedback is on its way back (`requests.awaiting`). */
    awaiting: true,
    get askedCount() {
      return asked.length
    },
    asked,
    ask(on: typeof atlas, key: TileRequest['key']) {
      asked.push({ atlas: on, key: { ...key }, weight: 0 } as unknown as TileRequest)
      return true
    },
    take() {
      if (requests.heard) requests.frame++
      return wanted
    },
    clearAsked: () => void (asked.length = 0),
    defer: (from: number) => void (wanted.from = Math.min(from, wanted.to)),
    get deferred() {
      return wanted.to - wanted.from
    },
  }
  const sources = {
    serve: (_: unknown, key: { tx: number }) => {
      if (serving) return serving(key.tx, atlas, landed)
      landed.add(key.tx)
      return 'served'
    },
    endPass() {},
  }
  const counters = createTileCounters()
  const pump = createTilePump({
    device: { createCommandEncoder: () => ({}) },
    // A session's clock on a fixed time step: it stands, its passes timed on the CPU's.
    clock: sessionFrameBudget(1 / 60),
    budgetMs: 1e6,
    budgetBytes: Number.MAX_SAFE_INTEGER,
    color: kind === 'color' ? atlas : {},
    sources,
    requests,
    counters,
    tally: createTileCounters(),
    residency: { follow() {} },
    flushAll() {},
    onFailure: (phase: string, error: unknown) => {
      if (!serving) assert.fail(`${phase}: ${String(error)}`)
      failed.push(phase)
    },
    onColorChanged: () => void said.colour++,
  } as unknown as Parameters<typeof createTilePump>[0])
  return { atlas, pump, landed, said, failed, counters, wanted, asked, requests }
}
