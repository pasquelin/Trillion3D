// A cell promoted up its grid (`rung`) beside its siblings: the far-field tile of the coastal city
// (`hlodPromotedCell.fixture.ts`). Whatever the view and wherever it moves, every point of the tile
// is drawn by one actor exactly. Seen from 3 km up, the ground of three such tiles went missing —
// the sky through it — while their trees stood drawn.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ABOVE,
  HINTERLAND,
  LEGS,
  SETTLE,
  drawers,
  followed,
  miscovered,
  settled,
} from './hlodPromotedCell.fixture.ts'

// Behaviour: from above the city, then from the hinterland view, every point of the tile is drawn
// by one actor carrying its ground and one carrying its trees, at every frame of the move — the
// switches settling each on its own as their loads end —, and in the end by the tile's HLOD 2
// cell's own actor alone.
test('a tile promoted up its grid keeps its ground drawn once, beside its trees, as the view leaves it', async () => {
  const { frame, covers, follower } = followed()
  for (let k = 0; k < SETTLE; k++) await frame(ABOVE)
  assert.deepEqual(miscovered(covers()), [], 'above the city')
  follower.firstImageShown()
  for (let k = 0; k < SETTLE; k++) {
    await frame(HINTERLAND)
    assert.deepEqual(miscovered(covers()), [], `from the hinterland view, frame ${k}`)
  }
  assert.deepEqual(
    drawers(covers()),
    ['HLOD 2 actor'],
    'settled: the tile drawn by its HLOD 2 cell actor alone',
  )
})

// Behaviour: opened at the hinterland view, no move before it, the tile is drawn by its HLOD 2
// cell's actor alone once every hold has landed.
test('a tile promoted up its grid seen first from afar is drawn by the actor of the cell around it', async () => {
  const { frame, covers } = followed()
  for (let k = 0; k < SETTLE; k++) await frame(HINTERLAND)
  assert.deepEqual(miscovered(covers()), [])
  assert.deepEqual(drawers(covers()), ['HLOD 2 actor'])
})

// Behaviour: the actors' root pages arriving frames after their holds land — and gone with them —,
// the cells loading one, four or all at a time, every point of the tile is drawn by one actor
// carrying its ground and one carrying its trees at every frame of a move away from the city, back,
// to and fro at every frame and away again: the actor that stands for a cell takes over from what
// the cell drew only once its pages are resident, a swap, never a hole while they are on their way.
test('a promoted tile keeps its ground drawn once while the pages of the actor taking over are on their way', async () => {
  for (const lag of [1, 4])
    for (const loadingCells of [undefined, 1, 4]) {
      const { frame, covers, follower } = followed({ lag, loadingCells })
      const what = `pages ${lag} frames late, ${loadingCells ?? 'all'} loading at once`
      for (let k = 0; k < settled(lag); k++) await frame(ABOVE)
      assert.deepEqual(miscovered(covers()), [], `${what}: above the city`)
      follower.firstImageShown()
      for (const [name, eye] of LEGS)
        for (let k = 0; k < settled(lag); k++) {
          await frame(eye(k))
          assert.deepEqual(miscovered(covers()), [], `${what}: ${name}, frame ${k}`)
        }
      assert.deepEqual(drawers(covers()), ['HLOD 2 actor'], what)
    }
})
