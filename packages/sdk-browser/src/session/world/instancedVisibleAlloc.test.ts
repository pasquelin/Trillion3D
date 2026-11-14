// A page turning one lamp of many on or off at every call (`setVisibleAt`) creates nothing: the
// mesh's record of the placements shown made at the first one hidden, the world's marks of the
// placements written held from one write to the next (`markInstances`) — measured as the optimiser
// compiles it, escape analysis off, in a process of its own (`heapGrowth.fixture.ts`, imported
// first).
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import type { SceneLink } from '../../../../sdk-core/src/world/object/sceneLink.ts'
import { createWorldPoses } from './poses/poses.ts'

/** The page's signal heads: 219 lamps of one instanced mesh. */
const LAMPS = 219

test('a lamp turned on or off at every call creates nothing, each write told to the world', () => {
  const lamps = object.instanced(geometry.box(1, 1, 1), undefined, LAMPS)
  const poses = createWorldPoses()
  let told = 0
  lamps._link = {
    instances(node: never, from: number, to: number) {
      told++
      poses.instances(node, from, to)
    },
  } as unknown as SceneLink
  // One lamp a call, each round of them the other way from the round before: every call a change.
  const turn = (i: number) => lamps.setVisibleAt(i % LAMPS, ((i / LAMPS) & 1) === 1)
  turn(0)
  const before = told
  const bytes = grown(turn, [turn]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes a write`)
  assert.ok(told - before > SAMPLES, 'the writes reached the world')
  assert.equal(poses.pending, true)
})
