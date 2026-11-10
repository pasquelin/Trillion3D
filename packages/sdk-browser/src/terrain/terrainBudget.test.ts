// A terrain's builds — a component's load, a level's lists — spread over frames by a time budget:
// no frame spends more than it, the level drawn until the new one is built, every component at
// its level once they are through.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createFrameBudget } from '../geometry/integration/frameBudget.ts'
import { bareTerrain } from './terrainFrame.fixture.ts'
import { hills } from './terrain.fixture.ts'
import type { TerrainOptions } from './terrain.ts'
import { collapseSide, levelLists } from './levelMesh.ts'

const side = 4 * 32 + 1
const heights = Float32Array.from({ length: side * side }, (_, k) =>
  hills(k % side, Math.floor(k / side)),
)
const options: TerrainOptions = { components: [4, 4], grain: 32, heights }
const FAR = [400, 300, 400] as [number, number, number],
  NEAR = [0, 5, 0] as [number, number, number]

/** A budget of `ms` a frame on a fake clock each piece of work moves on by a quarter of it;
 *  `spent` the time each frame opened on it spent. */
function fakeBudget(ms: number) {
  let now = 0,
    opened = 0
  const clock = createFrameBudget(ms, { now: () => now })
  const spent: number[] = []
  const budget = {
    admits: () => clock.admits(),
    spend() {
      now += ms / 4
      clock.spend()
    },
  }
  const open = () => {
    opened = clock.open()
    spent.push(0)
  }
  const close = () => (spent[spent.length - 1] = now - opened)
  return { budget, open, close, spent }
}

/** Each component's level, -1 for none. */
const levelsOf = (state: ReturnType<typeof bareTerrain>['state']) =>
  state.held.map((held) => held?.level ?? -1)

test('a camera cut builds within the budget a frame, drawing the old levels until the new are built', () => {
  const { frame, state } = bareTerrain(options)
  frame(FAR, 30)
  const twin = bareTerrain(options)
  twin.frame(FAR, 30)
  twin.frame(NEAR, 30)
  const coarse = levelsOf(state)
  const { budget, open, close, spent } = fakeBudget(2)
  let frames = 0,
    partial = 0
  do {
    open()
    frame(NEAR, 30, true, budget)
    close()
    frames++
    for (const held of state.held) {
      assert.ok(held!.level >= 0, `${held!.x},${held!.z} drawn at every frame`)
      assert.equal(held!.mesh.geometry, held!.kept[held!.level]!.geometry, 'a level built whole')
      // A piece is a row: a level's lists are left part written where the budget stopped.
      const { build } = held!
      if (build?.kind === 'level' && build.row > 0) partial++
    }
  } while (state.pending && frames < 1000)
  assert.ok(
    spent.every((ms) => ms <= 2),
    `no frame past the budget: ${Math.max(...spent)}`,
  )
  // The finest level of the component under the eye alone is 33 rows of vertices, four a frame.
  assert.ok(frames > 33 / 4, `spread over ${frames} frames`)
  assert.ok(partial >= 33 / 4 - 1, `a level left part built at ${partial} frames`)
  assert.notDeepEqual(coarse, levelsOf(twin.state))
  assert.deepEqual(levelsOf(state), levelsOf(twin.state), 'every component at its level')
})

test('a terrain loading within the budget shows each component once it is whole, at its level', () => {
  const { terrain, frame, state } = bareTerrain(options)
  const twin = bareTerrain(options)
  twin.frame(NEAR, 30)
  const told: string[] = []
  terrain.onStreaming((event) => told.push(`${event.x},${event.z},${event.loaded}`))
  const { budget, open, close, spent } = fakeBudget(2)
  let frames = 0
  do {
    open()
    frame(NEAR, 30, true, budget)
    close()
    frames++
    for (const held of state.held) {
      if (held && held.level >= 0) assert.ok(held.collider?.parent, 'drawn, and solid')
      // A collision in the scene is whole: its last row of heights read.
      const field = held?.collider?.parent && held.collider.physics!.shape
      if (field && field.type === 'heightField')
        assert.deepEqual(
          [...field.heights.slice(32 * 33)],
          [...terrain.readHeights({ x: held.x * 32, z: held.z * 32 + 32, width: 33, depth: 1 })],
        )
    }
  } while (state.pending && frames < 1000)
  assert.ok(spent.every((ms) => ms <= 2))
  assert.ok(frames > 16, `the sixteen loads spread over ${frames} frames`)
  assert.deepEqual(levelsOf(state), levelsOf(twin.state))
  assert.equal(told.length, 16, 'each told loaded once')
  assert.equal(told[0], '0,0,true', 'the nearest first')
})

test('heights written over a level being built land in it as in a level built after them', () => {
  const { terrain, frame, state } = bareTerrain(options)
  frame(FAR, 30)
  const { budget, open, close } = fakeBudget(2)
  const region = { x: 0, z: 0, width: 40, depth: 40 }
  for (let k = 0; k < 1000 && (k < 2 || state.pending); k++) {
    open()
    frame(NEAR, 30, true, budget)
    close()
    // A brush dab at every frame, over the levels the cut builds a row at a time.
    if (k < 20)
      terrain.writeHeights(
        region,
        terrain.readHeights(region).map((h) => h + 0.25),
      )
  }
  for (const held of state.held)
    for (const kept of held!.kept) {
      if (!kept) continue
      const fresh = levelLists(state.data, held!.x, held!.z, kept.level)
      kept.edges.forEach(
        (edge, side) => edge >= 0 && collapseSide(state.data, fresh, kept.place, side, edge),
      )
      assert.deepEqual(kept.lists.positions, fresh.positions, `${held!.x},${held!.z}`)
      assert.deepEqual(kept.lists.normals, fresh.normals)
    }
})
