// The visible law's command line, read before the bench lock (#1618, `args.ts`), and the verdict on
// a path: a path that judged nothing, left too much unjudged or showed a stale image never holds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { UNPAIRED_MOST, dumpFramesOf, failuresOf, regimesOf, seedsOf } from './args.ts'
import type { PathResult } from './play.ts'

test('the seeds are a range or a list of whole numbers, refused by name otherwise', () => {
  assert.deepEqual(seedsOf('1-3'), [1, 2, 3])
  assert.deepEqual(seedsOf('2,5'), [2, 5])
  for (const wrong of ['', '3-1', 'a', '1,,2', '1.5', '-2', '1-1000'])
    assert.throws(() => seedsOf(wrong), /--seeds/, wrong)
  assert.deepEqual(regimesOf('fast,still'), ['fast', 'still'])
  assert.throws(() => regimesOf('fast,slow'), /no regime slow/)
})

test('a range of frames to dump writes under a dump folder alone, and is a range', () => {
  assert.equal(dumpFramesOf(undefined, undefined), undefined)
  assert.equal(dumpFramesOf('58-64', 'out'), '58-64')
  assert.throws(() => dumpFramesOf('58-64', undefined), /--dump <dir>/)
  assert.throws(() => dumpFramesOf('64-58', 'out'), /--dump-frames/)
})

/** A path played to its end, every frame judged, holding. */
const held = (): PathResult => ({
  ...{ seed: 1, regime: 'fast', frames: 180, agreement: 1, missing: [], thin: [] },
  ...{ unpaired: [], retried: 0, staleShown: [] },
})

test('a path holds only having judged its frames, none stale, no object missing', () => {
  assert.deepEqual(failuresOf(held()), [])
  assert.deepEqual(failuresOf({ ...held(), frames: 0 }), ['no frame judged'])
  const unpaired = (n: number) => Array.from({ length: n }, (_, k) => k)
  assert.deepEqual(failuresOf({ ...held(), unpaired: unpaired(UNPAIRED_MOST) }), [])
  assert.deepEqual(failuresOf({ ...held(), unpaired: unpaired(UNPAIRED_MOST + 1) }), [
    `${UNPAIRED_MOST + 1} frames unjudged, past ${UNPAIRED_MOST}`,
  ])
  assert.deepEqual(failuresOf({ ...held(), staleShown: [61] }), ['1 stale images shown'])
  assert.deepEqual(failuresOf({ ...held(), ended: 'ended 3' }), ['ended 3'])
})
