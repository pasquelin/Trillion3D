// The sources' frame with the camera alone — the world's feed empty or none, no listener — creates
// no object the camera's own frame does not (`sourceSet.ts`): measured as the optimiser compiles
// it, escape analysis off, on a process of its own (`scaleControlAlloc.fixture.ts`, imported
// first), against the same asks of the camera's source alone.
import { grown, SAMPLES } from '../../frame/scale/scaleControlAlloc.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { createStreamingSource } from './source.ts'
import { createSourceSet } from './sourceSet.ts'
import type { LoadingCell } from './loadOrder.ts'
import type { PartitionFeed } from './sourceFeed.ts'

const grids = [
  { range: 100, level: 0, main: true, flat: true },
  { range: 50, level: 1, main: false, flat: true },
]
const WORLD = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
const box = [10, 0, 10, 11, 1, 11]
const EYE = [0, 0, 0],
  AXIS = [0, 0, -1]
const partition = { scheme: 'hashSet' as const, flat: true, hlod: { grids } }
const out: LoadingCell = { key: 0, extent: 0, level: 0, priority: 0, distance: 0, raw: 0 }
let sink = 0

/** What a frame and its plan ask of the camera's source: its pose, its revision and turn, each
 *  grid's reach and a cell's test and rank. */
function cameraFrame(camera: ReturnType<typeof createStreamingSource>) {
  return (i: number) => {
    if (i % 4 === 0) camera.set(EYE, AXIS)
    let read = camera.revision + Number(camera.turns())
    for (let at = 0; at < grids.length; at++)
      read += camera.radius(grids[at]) + camera.farthest(grids[at])
    read += Number(camera.meets(box, 0, grids[0])) + camera.ranked(box, 0, 100, out).distance
    // One number kept a frame, as the set's frame keeps.
    sink = read
  }
}

test("a frame of the sources with the camera alone creates no object the camera's does not", () => {
  const streaming = resolveWorldStreaming()
  const camera = createStreamingSource(streaming, partition)
  const alone = cameraFrame(camera)
  const own = grown(alone, [alone])
  for (const feed of [undefined, { revision: 0 } satisfies PartitionFeed]) {
    const set = createSourceSet(createStreamingSource(streaming, partition), streaming, partition)
    // The same asks of the set, and what it adds: the feed adopted, the members posed, the state
    // asked of the cells, the update's term and the eyes the walks read.
    const frame = (i: number) => {
      set.adopt(feed)
      set.pose(WORLD)
      let read = Number(set.weigh()) + set.moves + set.views + Number(set.others === undefined)
      if (i % 4 === 0) set.set(EYE, AXIS)
      read += set.revision + Number(set.turns())
      for (let at = 0; at < grids.length; at++)
        read += set.radius(grids[at]) + set.farthest(grids[at])
      read += Number(set.meets(box, 0, grids[0])) + set.ranked(box, 0, 100, out, grids[0]).distance
      sink = read
    }
    const bytes = grown(frame, [frame]) - own
    const what = feed ? 'an empty feed' : 'no feed'
    assert.ok(bytes < SAMPLES, `${what}: ${bytes} bytes more than the camera's, ${SAMPLES} frames`)
  }
  assert.ok(Number.isFinite(sink))
})
