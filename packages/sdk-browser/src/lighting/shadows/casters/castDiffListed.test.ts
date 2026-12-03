// The diff of the boxes and the instances' state per view walk the placements the CPU lists (`castDiffList.ts`), and
// leave the memory, the list of shadow changes and the placements' words as the walk of every placement leaves them, word
// for word (`castDiffWgsl.ts` run in JavaScript): over sequences of frames where placements move, move back, are
// carried far, are removed, move and are removed in one frame, turn their words or their worlds under the same box,
// arrive, and the placements, their words' count and the views grow, and images are dropped after their walk was
// taken — and with a list of changes too small, which overflows the same. The other kernel of each pair walks fewer
// placements on most frames: the proof walks lists.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { ChangedRuns } from '../../../geometry/residency/ranges.ts'
import { movedList, noteMovedRank, takeMoved } from '../../../placement/roots/rootMoves.ts'
import { diffKernel } from './castDiffKernel.fixture.ts'
import { rootWordsTwin } from './rootWords.fixture.ts'
import { playWalks, walkFrames } from './castWalk.fixture.ts'
import {
  askCasts,
  castsWalked,
  createCastFollow,
  noteWords,
  takeCastWalk,
  walkSubmitted,
} from './castDiffList.ts'

const CAPACITY = 40,
  FRAMES = 160

for (const [seed, records] of [
  [1, 256],
  [7, 256],
  [23, 256],
  [5, 6],
] as const)
  test(`seed ${seed}, ${records} records: the listed walk leaves what the walk of every placement leaves`, async () => {
    const full = diffKernel(CAPACITY, records),
      listed = diffKernel(CAPACITY, records)
    let frames = 0,
      fewer = 0,
      named = 0
    await playWalks(walkFrames(seed, CAPACITY, FRAMES), full, listed, (f, ask, walked) => {
      assert.deepEqual(listed.castState, full.castState, `frame ${f}: the memory`)
      assert.deepEqual(listed.rootWords, full.rootWords, `frame ${f}: the words, the state`)
      assert.deepEqual(listed.castChanges, full.castChanges, `frame ${f}: the list`)
      frames++
      if (walked < ask.roots) fewer++
      named += full.castChanges[0]!
    })
    // A proof over walks of every placement, or over frames that name no box, proves nothing.
    assert.ok(fewer * 2 > frames, `${fewer} of ${frames} frames walked fewer placements`)
    assert.ok(named > 0, 'boxes were named')
  })

test('the words’ upload names what it wrote: every placement with a buffer made anew, a word that moved, the placements its count moved over', () => {
  const { rt, roots, upload } = rootWordsTwin(4)
  const follow = createCastFollow()
  follow.named.whole = follow.stateNamed.whole = false
  ;(rt.lights as { casts?: unknown }).casts = follow
  /** What the diff's list and the state's name, taken. */
  const named = () => [follow.named, follow.stateNamed].map((list) => takeMoved(list) ?? 'every')
  upload()
  assert.deepEqual(named(), ['every', 'every'], 'a buffer made anew')
  rt.lights.mobility.move(2, roots[2]!.world.elements, true)
  upload()
  assert.deepEqual(named().map(String), ['2', '2'], 'it starts moving: its word')
  upload()
  assert.deepEqual(named().map(String), ['', ''], 'a still upload')
  const root = () => ({ world: { elements: new Float64Array(16) }, pages: [{ material: {} }] })
  roots.push(root())
  upload()
  assert.deepEqual(named(), ['every', 'every'], 'past the room: a buffer made anew')
  roots.push(root())
  upload()
  assert.deepEqual(named().map(String), ['5', '5'], 'within it: the placement the count reaches')
})

test('a walk takes the boxes derived and the words written, keeps the state’s list for its two runs, and walks every placement once a list names them all or an image was dropped, a dropped state run owed again', () => {
  const f = createCastFollow(),
    derived = movedList()
  type Frame = { roots: number; written: number; views?: number; fresh?: boolean; wrote?: boolean }
  /** A frame of `roots` placements, `written` the roots pass's writes, `arrival` a placement that
   *  arrived: whether the diff and the state run, and what they walk, encoded as `encodeCastDiff`
   *  does — `every` placement, or those listed; none where neither runs —, its command buffer
   *  submitted unless `dropped`. */
  const frame = (at: Frame, arrival = -1, dropped = false) => {
    const { roots, written, views = 1 } = at
    const diff = askCasts(f, !!at.fresh, !!at.wrote, roots, written, views)
    const ask = { roots, diff, state: f.stateOwed > 0 }
    if (!diff && !ask.state) return [false, false, 'none']
    const walk = takeCastWalk(f, derived, ask, (into: ChangedRuns) => {
      if (arrival >= 0) into.mark(arrival)
    })
    castsWalked(f, ask, written)
    if (!dropped) walkSubmitted(f)
    return [diff, ask.state, walk ? [...walk] : 'every']
  }
  derived.whole = false
  assert.deepEqual(frame({ roots: 8, written: 0, fresh: true }), [true, true, 'every'], 'anew')
  noteMovedRank(derived, 5)
  const second = frame({ roots: 8, written: 1 })
  assert.deepEqual(second, [true, true, 'every'], 'the state’s second run: every placement')
  noteMovedRank(derived, 6)
  assert.deepEqual(frame({ roots: 8, written: 1 }), [false, false, 'none'], 'nothing asked')
  assert.deepEqual(frame({ roots: 8, written: 2 }), [true, false, [6]], 'the box derived since')
  noteWords(f, 3, 1)
  const word = frame({ roots: 8, written: 2, wrote: true }, 1)
  assert.deepEqual(word, [true, true, [1, 3]], 'a word written, an arrival')
  const again = frame({ roots: 8, written: 2 })
  assert.deepEqual(again, [false, true, [3]], 'the state’s second run walks the word again')
  const grown = frame({ roots: 10, written: 2 })
  assert.deepEqual(grown, [true, true, [8, 9]], 'the placements the state starts to track')
  frame({ roots: 10, written: 2 })
  const views = frame({ roots: 10, written: 2, views: 2 })
  assert.deepEqual(views, [false, true, 'every'], 'views of another count')
  frame({ roots: 10, written: 2, views: 2 })
  noteMovedRank(derived, 2)
  const lost = frame({ roots: 10, written: 3, views: 2 }, -1, true)
  assert.deepEqual(lost, [true, false, [2]], 'a walk whose image is dropped')
  noteMovedRank(derived, 4)
  const after = frame({ roots: 10, written: 4, views: 2 })
  assert.deepEqual(after, [true, false, 'every'], 'the next walk: every placement')
  // A state run whose image is dropped is owed again: the run, then the one that clears its transitions.
  noteWords(f, 7, 1)
  frame({ roots: 10, written: 4, views: 2, wrote: true }, -1, true)
  const owed = [1, 2, 3].map(() => frame({ roots: 10, written: 4, views: 2 })[1])
  assert.deepEqual(owed, [true, true, false], 'a state run whose image is dropped, owed again')
})
