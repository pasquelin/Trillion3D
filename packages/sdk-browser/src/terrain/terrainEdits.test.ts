// Writes into a terrain: every kept level and every side collapsed onto a coarser neighbour read
// again wherever a written sample reaches them, positions and normals, and nothing else redone.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertStitched, bareTerrain } from './terrainFrame.fixture.ts'
import { hills } from './terrain.fixture.ts'
import { collapseSide, levelLists } from './levelMesh.ts'
import { drawEdges, wearLevel } from './switching.ts'
import type { TerrainOptions } from './terrain.ts'

const strip = (count: number): TerrainOptions => {
  const width = count * 32 + 1
  return {
    components: [count, 1],
    grain: 32,
    heights: Float32Array.from({ length: width * 33 }, (_, k) =>
      hills(k % width, Math.floor(k / width)),
    ),
  }
}

/** A bare terrain of `count` × 1 components, each worn at its level of `levels`, its sides drawn. */
function wornAt(levels: number[]) {
  const bare = bareTerrain(strip(levels.length))
  bare.frame([0, 1, 0], 1e9) // level 0 everywhere: every level kept
  bare.state.held.forEach((held, rank) => wearLevel(bare.state, held!, levels[rank]))
  for (const held of bare.state.held) held!.previous = -1
  drawEdges(bare.state)
  return bare
}

/** Asserts every kept level of `state` holds the lists built anew with its sides as collapsed. */
function assertFresh(state: ReturnType<typeof bareTerrain>['state']) {
  for (const held of state.held)
    for (const kept of held!.kept) {
      if (!kept) continue
      const fresh = levelLists(state.data, held!.x, held!.z, kept.level)
      kept.edges.forEach(
        (edge, side) => edge >= 0 && collapseSide(state.data, fresh, kept.place, side, edge),
      )
      const where = `${held!.x},${held!.z} level ${kept.level}`
      assert.deepEqual(kept.lists.positions, fresh.positions, where)
      assert.deepEqual(kept.lists.normals, fresh.normals, where)
    }
}

test('a write past a level grid reach but within a collapsed side normals collapses it again', () => {
  const { terrain, state } = wornAt([0, 2, 2, 3])
  // Sample (36, 8) lies four past component 0's side, which it collapses onto level 2: a normal there
  // reads it, though no vertex of level 0 does.
  terrain.writeHeights({ x: 36, z: 8, width: 1, depth: 1 }, [5])
  assertFresh(state)
  assertStitched(terrain)
})

test('writes anywhere along the strip leave every level as built anew, sides stitched', () => {
  const { terrain, state } = wornAt([0, 2, 1, 3, 0])
  for (const x of [3, 28, 33, 36, 40, 60, 68, 72, 92, 100, 124, 130, 159])
    for (const z of [0, 1, 8, 16, 31, 32]) {
      terrain.writeHeights({ x, z, width: 1, depth: 1 }, [hills(x, z) + 1.5])
      assertFresh(state)
    }
  assertStitched(terrain)
})

test('holes written at a border recut the component holding the quads, never its neighbour', () => {
  const { terrain, state } = wornAt([0, 0])
  const lists = (rank: number) => state.held[rank]!.kept.map((kept) => kept?.lists.indices)
  const [left, right] = [lists(0), lists(1)]
  // Quads 31 and 32 lie each side of the border sample 32: the first is component 0's last.
  terrain.writeHoles({ x: 31, z: 4, width: 1, depth: 2 }, [1, 1])
  // A new list of triangles is cut anew by the world, however alike.
  const same = (now: unknown[], before: unknown[]) => now.every((list, k) => list === before[k])
  assert.ok(same(lists(1), right), "the neighbour's triangles untouched: nothing cut again")
  assert.ok(Number.isNaN(state.held[1]!.written[0]), 'nor measured again')
  assert.notDeepEqual(lists(0), left)
  const holed = lists(0)
  terrain.writeHoles({ x: 32, z: 4, width: 1, depth: 1 }, [1])
  assert.ok(same(lists(0), holed), "component 1's first quad: component 0 untouched")
  assert.notEqual(lists(1)[0], right[0], 'its own first quad: cut again')
  assert.deepEqual(state.held[1]!.written.slice(0, 2), Float64Array.of(32, 4))
})

test('a height or an offset that is no finite number is refused by name, nothing written', () => {
  const options = strip(1)
  for (const bad of [NaN, Infinity, -Infinity]) {
    const heights = Float32Array.from(options.heights!)
    heights[40] = bad
    assert.throws(() => bareTerrain({ ...options, heights }), { code: 'INVALID_TERRAIN' })
  }
  const { terrain } = bareTerrain(options)
  const region = { x: 3, z: 4, width: 2, depth: 1 }
  const before = terrain.readHeights(region)
  for (const bad of [NaN, Infinity]) {
    assert.throws(() => terrain.writeHeights(region, [1, bad]), { code: 'INVALID_TERRAIN' })
    assert.throws(() => terrain.writeOffsets(region, [0, 0, bad, 0]), { code: 'INVALID_TERRAIN' })
  }
  assert.deepEqual(terrain.readHeights(region), before, 'nothing written')
})
