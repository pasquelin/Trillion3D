// The first image waits only for the cells and files wished and not shown that hold it
// (`holdsVeil`, `worldFollowState.ts`): one ahead within the veil's reach, or ahead past it with no
// stand-in drawn over it — its own actor or one up the chain, resident. One beside or behind holds
// nothing (decision 3: the veil falls once band 1 is ready); one far ahead under a stand-in holds
// nothing either (decision 7: the HLOD first, then the detail). On the world the gate's proofs cut,
// followed (`worldFileSwap.fixture.ts`).
// Mutant: `holdsVeil` back to `true` for every slot, red: a cell beside the view held the image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { followed } from './worldFileSwap.fixture.ts'
import { CELL_TOLD } from './worldFollow.ts'

/** The world with cells 0 and 2 in cell 1, a top whose actor is always loaded; cell 0 wished and
 *  placed, its placement's page away: it never shows meanwhile. */
function waiting(where: number) {
  const f = followed((world) => {
    world.parent[0] = world.parent[2] = 1
  })
  f.away.add(0)
  f.reach()
  f.follower.placeInCell(0, 0, 0, 0, true)
  f.follower.show(0, 0, CELL_TOLD.wished | CELL_TOLD.placed | where)
  f.follower.sync()
  assert.equal(f.follower.visible(0, 0), false, 'its content not resident, cell 0 is not shown')
  return f
}

test('a cell ahead within the veil reach, not shown, holds the first image', () => {
  assert.equal(waiting(0).follower.shown, false)
})

test('a cell beside or behind the view holds no first image', () => {
  assert.equal(waiting(CELL_TOLD.aside).follower.shown, true)
})

test('a cell far ahead holds the first image only while no stand-in is drawn over it', () => {
  const f = waiting(CELL_TOLD.far)
  assert.equal(f.follower.shown, true, 'the top actor over it, resident, stands in')
  f.away.add(f.rootOf(1))
  f.reach()
  f.follower.sync()
  assert.equal(f.follower.shown, false, 'the stand-in not resident: a hole would show')
  f.away.delete(f.rootOf(1))
  f.away.delete(0)
  f.reach()
  f.follower.sync()
  assert.equal(f.follower.visible(0, 0), true)
  assert.equal(f.follower.shown, true, 'shown in its own detail')
})

test('a file whose cell is beside the view holds no first image; one ahead does', () => {
  for (const [where, shown] of [
    [CELL_TOLD.aside, true],
    [0, false],
  ] as const) {
    const f = followed()
    f.follower.placeInCell(0, 0, 0, 0, true)
    f.follower.show(0, 0, CELL_TOLD.wished | where)
    f.follower.sync()
    assert.equal(f.follower.fileShown(0, 0), false, 'its cell not placed, the file waits')
    assert.equal(f.follower.shown, shown)
  }
})
