// The own group of the probe cache's trace through the triangles names exactly what the layout of its kernels declares: the marks texture belongs to the kernels that write it, whatever atlas they are given.

import test from 'node:test'
import assert from 'node:assert/strict'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'
import {
  type CacheStorage,
  cacheTracedEntries,
  cacheTracedLayouts,
  type CacheWiring,
  type Queued,
  type TraceAtlas,
} from '../../modules/bounce/kit.fixture.ts'
import type { SceneRays } from '../surfaceAtlas/lighting/surfaceLighting.ts'

/** A stand-in that answers every property with another stand-in: the entries only carry the resources through. */
const anything = (): never => new Proxy<object>(function () {}, { get: () => anything() }) as never

const bindings = (entries: readonly { binding: number }[]) =>
  entries.map((entry) => entry.binding).sort((a, b) => a - b)

const entriesFor = (hitShaded: boolean, marked: boolean) =>
  cacheTracedEntries(
    anything() as CacheWiring,
    { hitShaded },
    anything() as CacheStorage,
    anything() as Queued,
    anything() as SceneRays,
    { view: {}, marks: marked ? {} : undefined } as unknown as TraceAtlas,
  )

test('the kernels that mark the hits are bound with the marks texture, the others without it, whatever the atlas holds', () => {
  for (const hitShaded of [false, true])
    for (const marked of [false, true]) {
      if (hitShaded && !marked) continue
      const layout = cacheTracedLayouts(WORD_LIGHT_FORMAT, hitShaded)[0]
      assert.deepEqual(
        bindings(entriesFor(hitShaded, marked)),
        bindings(layout.map((entry) => ({ binding: entry.binding }))),
        `kernels marking: ${hitShaded}, atlas marked: ${marked}`,
      )
    }
})
