// A packing that follows the world's chain keeps room as any other: later placements append in
// place, each with a link slot to the world, rather than a growth packing and sending the whole cut
// again, its cost following the world. On the cook's world.
import test from 'node:test'
import { ACTOR_ROW, LINK_WORDS } from './worldLinks.ts'
import assert from 'node:assert/strict'
import { worldScene } from './worldScene.fixture.ts'
import { packDagSelection } from '../pack/pack.ts'
import { dagRootCounts } from '../pack/packCapacity.ts'
import { appendDagRoots } from '../pack/packAppend.ts'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { translation } from '../../../../../math/src/matrix/matrix4.fixture.ts'

test("a packing of the world's actors keeps room: placements append in place, linked as the others", () => {
  const { roots: before, world } = worldScene()
  // Placements, then the actors, then two more placements of the first one's primitive, which
  // a growth brings.
  const cells = world.leaves,
    placements = before.slice(0, cells),
    later = [5, 6].map((x) => ({
      ...placements[0],
      world: { elements: translation(x, 1) },
    })),
    after = [...before, ...later]
  const counts = dagRootCounts(after),
    capacity = { pages: 2 * counts.pages, nodes: 2 * counts.nodes, worlds: 2 * after.length }
  const grown = packDagSelection(before, capacity, world.chain),
    whole = packDagSelection(after, capacity, world.chain)
  const added = appendDagRoots(grown, later)
  assert.ok(added, 'appended in place')
  assert.deepEqual(added.worlds, [before.length, after.length])
  for (const table of ['clusters', 'nodes', 'coldWords', 'worlds', 'levelSizes'] as const)
    assert.deepEqual(grown[table], whole[table], table)
  assert.deepEqual([...grown.world!.actorAt], [3, 4, 5], 'the actors where they were packed')
  assert.equal(
    grown.world!.links.length,
    LINK_WORDS * capacity.worlds,
    'a link slot per placement slot',
  )
  const linked = [0, 1, 2].flatMap((cell) => [(cell | ACTOR_ROW) >>> 0, 0, NO_INDEX])
  const none = (slots: number) => new Array(LINK_WORDS * slots).fill(NO_INDEX)
  assert.deepEqual(
    [...grown.world!.links],
    [...none(cells), ...linked, ...none(capacity.worlds - 2 * cells)],
    'no placement in a cell yet; each actor its cell and instance',
  )
})
