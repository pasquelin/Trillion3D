// The sources' frame with the camera alone — the world's feed empty or none, no listener — creates
// no object the camera's own frame does not (`sourceSet.ts`): measured as the optimiser compiles
// it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first). Each
// ask is measured on its own, the set's against the same ask of the camera's source alone, which
// makes none either, and what the set alone asks against nothing: a whole frame is past the
// optimiser's inlining budget, and a call it then leaves out of one frame and not of the other
// boxes the number it returns — bytes of the compiler, not of the code, that would read on one
// side alone. An ask on its own stays within that budget; the two sides' asks share their call
// sites (`asksOf`), which the set's then make polymorphic — two shapes, which the optimiser still
// inlines — measured red with a real 16 bytes and green 10/10 under load.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { createStreamingSource, type StreamingSource } from './source.ts'
import { createSourceSet } from './sourceSet.ts'
import type { LoadingCell } from './loadOrder.ts'
import type { PartitionFeed } from './sourceFeed.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

const grids = [
  { range: 100, level: 0, main: true, flat: true },
  { range: 50, level: 1, main: false, flat: true },
]
const WORLD = Float64Array.from(IDENTITY_MATRIX4)
const box = [10, 0, 10, 11, 1, 11]
const EYE = [0, 0, 0],
  AXIS = [0, 0, -1]
const partition = { scheme: 'hashSet' as const, flat: true, hlod: { grids } }
const out: LoadingCell = { key: 0, extent: 0, level: 0, priority: 0, distance: 0, raw: 0 }
/** One number kept an ask, in a typed array: a number stored there is not boxed. */
const sink = new Float64Array(1)

/** What a frame and its plan ask of a source, each ask a run of its own: its pose, its revision
 *  and turn, each grid's reach, and a cell's test and rank. */
const asksOf = (source: StreamingSource) => ({
  pose: (i: number) => {
    if (i % 4 === 0) source.set(EYE, AXIS)
  },
  turn: () => {
    sink[0] = source.revision + Number(source.turns())
  },
  reach: (i: number) => {
    const grid = grids[i & 1]
    sink[0] = source.radius(grid) + source.farthest(grid)
  },
  meets: () => {
    sink[0] = Number(source.meets(box, 0, grids[0]))
  },
  ranked: () => {
    sink[0] = source.ranked(box, 0, 100, out, grids[0]).distance
  },
})

test("a frame of the sources with the camera alone creates no object the camera's does not", () => {
  const streaming = resolveWorldStreaming()
  const camera = asksOf(createStreamingSource(streaming, partition))
  const own = new Map<string, number>()
  for (const [name, ask] of Object.entries(camera)) {
    const bytes = grown(ask, [ask])
    assert.ok(bytes < SAMPLES, `the camera's ${name}: ${bytes} bytes, ${SAMPLES} frames`)
    own.set(name, bytes)
  }
  for (const feed of [undefined, { revision: 0 } satisfies PartitionFeed]) {
    const what = feed ? 'an empty feed' : 'no feed'
    const set = createSourceSet(createStreamingSource(streaming, partition), streaming, partition)
    // What the set adds: the feed adopted, the members posed, the state asked of the cells, the
    // update's term and the eyes the walks read — the camera asks none of it.
    const adds = () => {
      set.adopt(feed)
      set.pose(WORLD)
      sink[0] = Number(set.weigh()) + set.moves + set.views + Number(set.others === undefined)
    }
    adds()
    const added = grown(adds, [adds])
    assert.ok(added < SAMPLES, `${what}: the set's own asks, ${added} bytes, ${SAMPLES} frames`)
    for (const [name, ask] of Object.entries(asksOf(set))) {
      const bytes = grown(ask, [ask]) - own.get(name)!
      assert.ok(bytes < SAMPLES, `${what}: ${name}, ${bytes} bytes more than the camera's`)
    }
  }
  assert.ok(Number.isFinite(sink[0]))
})
