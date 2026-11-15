// The presence law's references (`references.ts`), with no GPU: a play reads each instant at the
// motion's pose of its image, at the share of scale that image is drawn at, on the cadence's step,
// and the rest whole; a run draws a reference once a place, serves it to a second reader, lets it go
// after its last, and serves one drawn already without drawing it.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { ChartMotion, ChartPose } from '../../../bench/kit/charts/chart.ts'
import { readsOf, referenceStore, type ReferenceAt } from './references.ts'

const REST: ChartPose = { mover: [1, 0, 0], eye: [0, 0, 5], target: [0, 0, 0] }
/** A motion of a second, its mover from 0 to 1 along x. */
const MOTION: ChartMotion = { seconds: 1, at: (t) => ({ ...REST, mover: [Math.min(t, 1), 0, 0] }) }
/** A grey image of 3 × 3 pixels: smooth round its middle alone. */
const GREY = new Uint8Array(4 * 9).fill(100)

// Mutant: an instant past the motion's middle drawn whole (`share: 1`), red on the second.
test('a play reads each instant at its image’s pose and share of scale, on its step, and the rest', () => {
  // 0.2 s and 0.7 s at 10 images a second: images 2 and 7 of 10, the scale stepped from 5 to 9.
  const reads = readsOf(MOTION, 10, [0.2, 0.7], 0.9, REST)
  assert.deepEqual(
    [...reads.at],
    [
      [2, { pose: MOTION.at(0.2), share: 1, stepMs: 100 }],
      [7, { pose: MOTION.at(0.7), share: 0.9, stepMs: 100 }],
    ],
  )
  assert.deepEqual(reads.rest, { pose: REST, share: 1, stepMs: 100 })
})

// Mutant: a reference kept past its last reader (`left > -1`), red on the third take.
test('a reference is drawn at its first take, serves its second reader, and is let go after its last', async () => {
  const a: ReferenceAt = { pose: REST, share: 1, stepMs: 100 }
  const b: ReferenceAt = { ...a, share: 0.9 }
  const drawnAt: ReferenceAt[] = []
  const open = async (at: ReferenceAt) => {
    drawnAt.push(at)
    return { holds: true, image: GREY }
  }
  const store = referenceStore(open, [a, a, b], 3)
  const first = await store.take(a)
  assert.equal(await store.take(a), first, 'the second reader is served the first’s')
  await store.take(b)
  assert.deepEqual(drawnAt, [a, b])
  assert.deepEqual([...first.smooth], [0, 0, 0, 0, 1, 0, 0, 0, 0], 'smooth round its middle')
  await store.take(a)
  assert.equal(store.opened(), 3, 'let go after its last reader, drawn again')
})

test('a reference drawn already serves its readers, none drawn', async () => {
  const rest: ReferenceAt = { pose: REST, share: 1, stepMs: 100 }
  const open = async () => assert.fail('a reference drawn already was drawn again')
  const store = referenceStore(open, [rest, rest], 3, { at: rest, holds: false, image: GREY })
  assert.equal((await store.take(rest)).holds, false)
  await store.take(rest)
  assert.equal(store.opened(), 0)
})
