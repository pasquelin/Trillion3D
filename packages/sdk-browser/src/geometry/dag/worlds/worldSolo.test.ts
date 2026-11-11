// One HLOD cell shown whatever its distance (`world.diagnostic.hlodCell`, `../../hlod/hlodSolo.ts`):
// alone, its word draws its stand-in and every other cell's and file's word nothing; over the rest,
// every word the distance rule wrote stays and the cell's stand-in joins its own. The gate's host
// twin (`placementDraws`) reads the words as the descent does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { followedScene } from './worldScene.fixture.ts'
import { CELL_DRAW, placementDraws } from './worldLinks.ts'
import { hlodCellView } from '../../hlod/hlodCellView.ts'
import { standInDraw } from '../../hlod/hlodSolo.ts'

/** The world of three HLOD 0 cells followed (`followedScene`): the distance rule draws the first
 *  cell's placements and the two others' actors. */
function followed() {
  const { placed: world, follower, ...s } = followedScene()
  const leaves = s.world.leaves
  /** The cells' words, the files' words, and whether each placement draws. */
  const words = () => [
    [...world.states.slice(0, leaves)],
    [...world.files.slice(0, leaves)],
    Array.from({ length: leaves }, (_, w) => placementDraws(world, w)),
  ]
  return { follower, words }
}

const { placements, hlod } = CELL_DRAW
const DISTANCE_RULE = [
  [placements, hlod, hlod],
  [1, 1, 1],
  [true, true, true],
]

test('a cell shown alone draws its stand-in, and no other cell nor file draws anything', () => {
  const { follower, words } = followed()
  assert.deepEqual(words(), DISTANCE_RULE)
  const revision = follower.drawRevision
  assert.equal(follower.solo(1, hlod, false), true)
  assert.equal(follower.sync(), true, 'the words moved')
  assert.deepEqual(words(), [
    [0, hlod, 0],
    [0, 0, 0],
    [false, false, false],
  ])
  assert.ok(follower.drawRevision > revision, "cell 2's actor stopped drawing")
  assert.deepEqual(
    [0, 1, 2].map((cell) => follower.draws(0, cell)),
    [false, true, false],
  )
  assert.equal(follower.solo(1, hlod, false), false, 'asked again, nothing moves')
  // An HLOD 0 cell's own rows alone: its placement draws by its cell's word, its file drawing none.
  follower.solo(0, placements, false)
  follower.sync()
  assert.deepEqual(words(), [
    [placements, 0, 0],
    [0, 0, 0],
    [true, false, false],
  ])
  assert.equal(follower.visible(0, 0), true, 'the switches go on beneath')
  follower.solo(-1, 0, false)
  follower.sync()
  assert.deepEqual(words(), DISTANCE_RULE, 'none shown: the distance rule alone again')
})

test('a cell shown over the rest keeps every word the distance rule wrote and adds its stand-in', () => {
  const { follower, words } = followed()
  follower.solo(0, hlod, true)
  follower.sync()
  assert.deepEqual(words(), [
    [placements | hlod, hlod, hlod],
    [1, 1, 1],
    [true, true, true],
  ])
  assert.equal(follower.draws(0, 0), true, 'its actor draws over its own placements')
  follower.solo(0, hlod, false)
  follower.sync()
  assert.deepEqual(words()[0], [hlod, 0, 0], 'alone again')
})

test("a view names the stand-in: an instanced HLOD 0 cell's own rows at level 0, its actor otherwise", () => {
  // Cell 0 an instanced layer's HLOD 0 cell, its actor HLOD 1; cell 1 a layer's HLOD 0 cell whose
  // actor is HLOD 0; cell 2 a cell of HLOD 1 actors, its own HLOD 2.
  const chain = { level: Uint8Array.of(0, 0, 1), actorLevel: Uint16Array.of(1, 0, 2) }
  assert.deepEqual(
    [standInDraw(chain, 0, 0), standInDraw(chain, 0), standInDraw(chain, 0, 1)],
    [placements, hlod, hlod],
  )
  assert.deepEqual([standInDraw(chain, 1, 0), standInDraw(chain, 2, 0)], [hlod, hlod])
  assert.deepEqual(hlodCellView({ cell: 2, over: true }), { cell: 2, over: true })
  assert.deepEqual(hlodCellView({ cell: 2, level: -1 }), { cell: 2, level: -1 }, "a hit's own")
  assert.equal(hlodCellView(null), null)
  for (const [view, field] of [
    [{ cell: -1 }, 'cell'],
    [{ cell: 1.5 }, 'cell'],
    [{ cell: 1, level: -2 }, 'level'],
    [{ cell: 1, over: 1 }, 'over'],
  ] as const)
    assert.throws(() => hlodCellView(view as never), new RegExp(`hlodCell\\.${field}:`))
})
