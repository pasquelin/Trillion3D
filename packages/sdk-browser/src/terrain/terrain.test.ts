// A terrain's frame with no world: levels that drop with distance and stitched sides whatever the
// levels and the hand-overs, nothing done for a still view, components held by distance and by
// presence, writes rewriting every kept level in place.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertStitched, bareTerrain } from './terrainFrame.fixture.ts'
import { hills } from './terrain.fixture.ts'
import { collapseSide, levelLists } from './levelMesh.ts'
import type { TerrainStreamingEvent } from './state.ts'

const heightsOf = (count: number, grain: number) => {
  const side = count * grain + 1,
    out = new Float32Array(side * side)
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) out[j * side + i] = hills(i, j)
  return out
}
const options = { components: [4, 4] as [number, number], grain: 32, heights: heightsOf(4, 32) }

test('levels drop with distance, and every shared side meets whatever the two levels', () => {
  const { terrain, frame, state } = bareTerrain(options)
  frame([0, 5, 0], 30)
  const levels = state.held.map((held) => held!.level)
  assert.equal(levels[0], 0, 'under the eye')
  assert.ok(levels[15] > levels[0], 'the far corner coarser')
  assert.ok(new Set(levels).size >= 3, `levels ${levels}`)
  assert.ok(
    state.held.every((held) => held!.previous === -1),
    'a first level waits on nothing',
  )
  assert.equal(assertStitched(terrain), 2 * 2 * 4 * 3)
  assert.equal(terrain.levelOf(3, 3), levels[15])
})

test('a level switch waits on its hand-over, the sides drawn for both levels meanwhile', () => {
  const { terrain, frame, state, waiting } = bareTerrain(options)
  frame([0, 20, 0], 30)
  for (const held of state.held) waiting.add(held!.mesh)
  frame([128, 60, 128], 30)
  const moved = state.held.filter((held) => held!.previous >= 0)
  assert.ok(moved.length > 4, 'components switched')
  assertStitched(terrain)
  frame([128, 60, 128], 30)
  assert.equal(
    state.held.filter((held) => held!.previous >= 0).length,
    moved.length,
    'still waiting',
  )
  waiting.clear()
  frame([128, 60, 128], 30)
  assert.ok(
    state.held.every((held) => held!.previous === -1),
    'handed over',
  )
  assertStitched(terrain)
  for (const held of state.held)
    held!.kept.forEach((kept, level) =>
      assert.equal(!!kept, level >= held!.level - 1, `${held!.x},${held!.z} keeps ${level}`),
    )
})

test('a still view does nothing: no level, side or measure', () => {
  const { frame, state } = bareTerrain(options)
  frame([10, 30, 10], 400)
  frame([10, 30, 10], 400)
  const versions = state.held.flatMap((held) => held!.kept.map((kept) => kept?.geometry.version))
  for (const held of state.held) held!.written.set([0, 0, 1, 1])
  frame([10, 30, 10], 400)
  assert.ok(
    state.held.every((held) => held!.written[0] === 0),
    'not measured again',
  )
  const after = state.held.flatMap((held) => held!.kept.map((kept) => kept?.geometry.version))
  assert.deepEqual(after, versions)
  assert.equal(state.pending, false)
})

test('components load within the range from above, go past it and its margin, and are told', () => {
  const { terrain, frame, state } = bareTerrain({ ...options, loadingRange: 40 })
  const told: TerrainStreamingEvent[] = []
  terrain.onStreaming((event) => told.push(event))
  frame([16, 500, 16], 400)
  const held = () => state.held.flatMap((h, rank) => (h ? [rank] : []))
  assert.deepEqual(held(), [0, 1, 4, 5], 'within 40 m on the ground, whatever the height')
  assert.deepEqual(told.map((e) => [e.x, e.z, e.loaded]).slice(0, 2), [
    [0, 0, true],
    [1, 0, true],
  ])
  told.length = 0
  frame([16, 500, 66], 400)
  frame([16, 500, 74], 400)
  assert.ok(held().includes(0), 'component 0 42 m off: past the range, within its margin')
  assert.ok(!held().includes(2), 'component 2, 48 m off, never held')
  frame([16, 500, 86], 400)
  assert.ok(!held().includes(0), 'past the range and its margin')
  assert.ok(told.some((e) => e.x === 0 && e.z === 0 && !e.loaded))
  assert.equal(terrain.children.filter((c) => c.visible).length, held().length)
  assertStitched(terrain)
})

test('an absent component is neither held nor drawn, its neighbours drawn at their own sides', () => {
  const { terrain, frame, state } = bareTerrain(options)
  frame([60, 20, 60], 400)
  terrain.setComponent(1, 1, false)
  assert.equal(state.held[5], undefined, 'let go at once')
  frame([60, 20, 60], 400)
  assert.equal(state.held[5], undefined)
  assert.equal(terrain.hasComponent(1, 1), false)
  assert.ok(!terrain.children.some((child) => child.name.includes('1,1')), 'no mesh of it')
  assertStitched(terrain)
  terrain.setComponent(1, 1, true)
  frame([60, 20, 60], 400)
  assert.ok(state.held[5], 'present again: held')
  assertStitched(terrain)
  assert.throws(() => terrain.setComponent(4, 0, false), { code: 'INVALID_TERRAIN' })
})

test('a hole written leaves its quads out of every kept level over it, solid again puts them back', () => {
  const { terrain, frame, state } = bareTerrain(options)
  frame([0, 5, 0], 30)
  const counts = () => state.held[0]!.kept.map((kept) => kept?.lists.indices.length)
  const before = counts()
  terrain.writeHoles({ x: 4, z: 4, width: 2, depth: 2 }, [1, 1, 1, 1])
  const holed = counts()
  assert.equal(holed[0], before[0]! - 4 * 6, 'four quads out of level 0')
  assert.equal(holed[1], before[1]! - 6, 'the level-1 quad over them all')
  assert.equal(state.held[0]!.kept[0]!.geometry.index!.count, holed[0], 'a new list worn')
  assert.deepEqual([...state.held[0]!.written], [4, 4, 6, 6], 'its errors to read again there')
  terrain.writeHoles({ x: 4, z: 4, width: 2, depth: 2 }, [0, 0, 0, 0])
  assert.deepEqual(counts(), before)
})

test('a write of heights rewrites every kept level in place, its sides collapsed again', () => {
  const { terrain, frame, state } = bareTerrain(options)
  frame([0, 5, 0], 30)
  const region = { x: 20, z: 10, width: 30, depth: 20 }
  const raised = terrain.readHeights(region).map((h) => h + 2)
  terrain.writeHeights(region, raised)
  frame([0, 20, 0], 400)
  assert.deepEqual(terrain.readHeights(region), raised)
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
  assertStitched(terrain)
  assert.throws(() => terrain.writeHeights({ ...region, x: 120 }, raised), {
    code: 'INVALID_TERRAIN',
  })
})
