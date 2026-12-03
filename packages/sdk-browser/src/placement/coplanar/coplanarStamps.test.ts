// The stamps of the coplanar layers' marks (`coplanarLayers.ts`): the counts of looks and walks run
// round their words without a placement left holding a stamp of the round before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { placedWorld, quad, stackedQuads, type Placed } from './coplanar.fixture.ts'

test('a move away brings those above it down however many walks the detector has made: its stamps wrap within their words', () => {
  const { placed, w } = stackedQuads()
  assert.deepEqual(w.flush(), [0, 1, 2])
  // The counts of stamps at the last a mark's word holds.
  const { ranks } = w.layers.detector
  ranks.look = ranks.walk = 2 ** 32 - 1
  placed[1].at = [5, 0, 0]
  w.layers.move(1)
  assert.deepEqual(w.flush(), [0, 0, 1])
})

test('a look or a walk whose count ran round finds the placement whose mark holds a stamp of the round before: a poster moved on its wall, a wall set back under its poster', () => {
  // A wall, a poster on it, and a quad far off whose moves take one look and one walk each.
  const scene = () => {
    const placed: Placed[] = [
      { faces: quad(0, 0, 4, 4) },
      { faces: quad(1, 1, 2, 2) },
      { faces: quad(0, 0, 1, 1), at: [50, 0, 0] },
    ]
    const w = placedWorld(placed)
    placed.forEach((_, r) => w.layers.place(r))
    assert.deepEqual(w.flush(), [0, 1, 0])
    const moveTo = (r: number, x: number) => {
      placed[r].at = [x, 0, 0]
      w.layers.move(r)
      return w.flush()
    }
    return { ranks: w.layers.detector.ranks, moveTo }
  }
  // The wall's mark holds the stamp of the poster's last walk, the fourth: the walks' count brought
  // to its last, three moves far off take the first three of the next round, and the poster's next
  // walk takes the fourth.
  const walk = scene()
  walk.ranks.walk = 2 ** 32 - 1
  for (const x of [60, 70, 80]) walk.moveTo(2, x)
  assert.deepEqual(walk.moveTo(1, 0.5), [0, 1, 0], 'the poster moved on its wall')
  // The poster's mark holds the stamp of the look that moved the wall from under it, the fourth:
  // the looks' count brought to its last, the wall's look back under it takes the fourth again.
  const look = scene()
  assert.deepEqual(look.moveTo(0, 10), [0, 0, 0])
  look.ranks.look = 2 ** 32 - 1
  for (const x of [60, 70, 80]) look.moveTo(2, x)
  assert.deepEqual(look.moveTo(0, 0), [0, 1, 0], 'the wall set back under its poster')
})
