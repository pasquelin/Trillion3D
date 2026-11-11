import test from 'node:test'
import assert from 'node:assert/strict'
import { PerformanceObserver } from 'node:perf_hooks'
// A world's frame advances its mixers (`advanceMixers`) whether a clip plays or not: with none
// playing and no bank registered, 20 000 frames run no collection and the heap grows by less than
// one boxed number a frame; a walk's record of the views (`holdWalk`) is cleared only when it holds
// one. A walk of an empty registry made an iterator, and the record a new table at each clear: some
// 450 bytes of garbage a frame, in every world.
import { gcOf } from '../../runtime/collect.fixture.ts'
import { Object3D } from '../object/object3d.ts'
import { animation } from './family.ts'
import { advanceMixers } from './mixer.ts'
import { holdWalk } from './mixerHold.ts'

const FRAMES = 20_000

/** The bytes the heap grew by over `FRAMES` runs of `frame` once warm — as many runs first, so the
 *  optimised code runs them on a loaded machine too —, and the collections that ran meanwhile. */
async function allocated(frame: () => void) {
  for (let k = 0; k < FRAMES; k++) frame()
  gcOf()()
  let collections = 0,
    start = Infinity,
    end = -Infinity
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries())
      if (entry.startTime >= start && entry.startTime <= end) collections++
  })
  observer.observe({ entryTypes: ['gc'] })
  const before = process.memoryUsage().heapUsed
  start = performance.now()
  for (let k = 0; k < FRAMES; k++) frame()
  end = performance.now()
  const grown = process.memoryUsage().heapUsed - before
  await new Promise((resolve) => setTimeout(resolve, 50))
  observer.disconnect()
  return { grown, collections }
}

test('a world with no clip playing advances its mixers allocating nothing', async () => {
  const scene = new Object3D(),
    box = new Object3D()
  box.name = 'box'
  scene.add(box)
  // A mixer made and stopped: one a scene holds while nothing plays.
  const clip = animation.clip('slide', 1, [animation.numberTrack('box.position.x', [0, 1], [0, 1])])
  animation.createMixer(scene).clipAction(clip).play().stop()
  let active = false
  const { grown, collections } = await allocated(() => {
    active = advanceMixers(scene, 1 / 60) || active
  })
  assert.equal(active, false, 'nothing played')
  assert.equal(collections, 0, 'no collection while the frames ran')
  assert.ok(grown < 16 * FRAMES, `the heap grew ${grown} bytes over ${FRAMES} frames`)
})

test('a frame’s walk of the mixers that read no view leaves its record as it found it', async () => {
  const { grown, collections } = await allocated(() => {
    holdWalk(true)
    holdWalk(false)
  })
  assert.equal(collections, 0, 'no collection while the walks ran')
  assert.ok(grown < 16 * FRAMES, `the heap grew ${grown} bytes over ${FRAMES} walks`)
})
