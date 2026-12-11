// A terrain in a world: its components cut once, a write of heights uploaded as the vertices it
// moved alone with no cut, a level switch handed over once the world draws it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dynamicWorld } from '../../session/world/dynamic/dynamic.fixture.ts'
import { Terrain, stateOf } from './terrain.ts'
import { terrainFrame } from './frame.ts'
import { hills } from './terrain.fixture.ts'
import { assertStitched, VIEWS_ONLY } from './terrainFrame.fixture.ts'
import { createFrameBudget } from '../../geometry/integration/frameBudget.ts'
import { stepUntil } from '../../../../../tests/kit/turns.ts'

const unbounded = createFrameBudget(Infinity)

/** A terrain of 2 × 2 components of 32 quads in a world on a session stand-in. */
async function terrainWorld() {
  const world = dynamicWorld({ grows: true })
  const side = 2 * 32 + 1,
    heights = new Float32Array(side * side)
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) heights[j * side + i] = hills(i, j)
  const terrain = new Terrain({ components: [2, 2], grain: 32, heights }, (mesh) =>
    world.runtime.drawnFrom(mesh),
  )
  world.scene.add(terrain)
  const frame = async (eye: [number, number, number], scale = 30) => {
    terrainFrame(stateOf(terrain), [{ eye, scale, perspective: true }], VIEWS_ONLY, unbounded)
    return world.frame()
  }
  return { world, terrain, frame }
}

test('a write of heights uploads the vertices it moved, in place, and cuts nothing', async () => {
  const { world, terrain, frame } = await terrainWorld()
  for (let k = 0; k < 4; k++) await frame([1, 2, 1])
  const served = world.served.count,
    sent = world.rewrites.length
  const region = { x: 10, z: 12, width: 4, depth: 3 }
  terrain.writeHeights(
    region,
    terrain.readHeights(region).map((h) => h + 0.5),
  )
  await frame([1, 2, 1])
  world.end()
  assert.equal(world.served.count, served, 'no page cut or served again')
  const ranges = world.rewrites.slice(sent).flat()
  assert.ok(ranges.length > 0, 'uploaded')
  const level0 = 33 * 33
  for (const range of ranges)
    assert.ok(range.count < level0 / 2, `${range.name}: ${range.count} of ${level0} vertices`)
})

test('a level switched to is handed over once the world draws it, the sides stitched throughout', async () => {
  const { world, terrain, frame } = await terrainWorld()
  const state = stateOf(terrain)
  for (let k = 0; k < 4; k++) await frame([1, 2, 1])
  const near = state.held.map((held) => held!.level)
  await frame([200, 120, 200])
  assert.ok(
    state.held.some((held, rank) => held!.level !== near[rank]),
    'a level switched',
  )
  assertStitched(terrain)
  await stepUntil(
    () => !state.held.some((held) => held!.previous >= 0),
    8,
    () => frame([200, 120, 200]),
  )
  world.end()
  assert.ok(
    state.held.every((held) => held!.previous === -1),
    'handed over',
  )
  assertStitched(terrain)
})
