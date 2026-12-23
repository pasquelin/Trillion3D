// The test of a water against the frustum of an image: its box at rest grown by what its waves move, a hidden surface never seen, one
// without a box always.
import test from 'node:test'
import assert from 'node:assert/strict'
import { surfaceInView } from './waterShown.ts'
import { sheet, wavesAt } from './caustics/plan.fixture.ts'
import type { WaterItem } from './waterWaves.ts'

/** A frustum of one plane that cuts: what lies past `at` along `axis`; the five others keep all. */
function past(axis: number, at: number) {
  const planes = new Float64Array(24)
  for (let p = 3; p < 24; p += 4) planes[p] = 1
  planes[axis] = 1
  planes[3] = -at
  return planes
}
const BOX = [0, 2, 0, 10, 2, 10]

test('waves reach the image before the water at rest does', () => {
  const waves = wavesAt(2, 0.4),
    still = sheet(BOX, null),
    waved = sheet(BOX, waves)
  assert.ok(surfaceInView(still, past(1, 1.9)))
  assert.ok(!surfaceInView(still, past(1, 2.1)))
  assert.ok(surfaceInView(waved, past(1, 2 + waves.crest - 0.01)), 'their crest')
  assert.ok(!surfaceInView(waved, past(1, 2 + waves.crest + 0.01)))
  assert.ok(!surfaceInView(still, past(0, 10.01)))
  assert.ok(surfaceInView(waved, past(0, 10.01)), 'pushed aside')
})

test('a surface without a box is in every image; a hidden one in none', () => {
  const waved = sheet(BOX, wavesAt(2))
  assert.ok(surfaceInView({ ...waved, bounds: undefined } as WaterItem, past(1, 1e9)))
  assert.ok(!surfaceInView({ ...waved, hidden: true } as WaterItem, past(1, 0)))
})

test('a surface moved by more than its waves, past any box known of it, is in every image', () => {
  const still = sheet(BOX, null),
    far = past(1, 1e9),
    node = (fields: object) =>
      ({ ...still, drawSource: { node: { waves: null, ...fields } } }) as unknown as WaterItem
  assert.ok(!surfaceInView(still, far))
  assert.ok(surfaceInView(node({ skeleton: {} }), far), 'bones')
  assert.ok(surfaceInView(node({ morphTargetInfluences: [1] }), far), 'a morph')
  assert.ok(surfaceInView(node({ softSource: {} }), far), 'a soft body')
  assert.ok(!surfaceInView(node({ morphTargetInfluences: [] }), far))
  const rewritten = { ...still, drawSource: { ...still.drawSource, dynamic: true } } as WaterItem
  assert.ok(surfaceInView(rewritten, far), 'vertices the page rewrites')
  const offset = { graph: { outputs: { worldPositionOffset: 1 } } }
  assert.ok(surfaceInView({ ...still, surface: offset } as unknown as WaterItem, far), 'an offset')
})
