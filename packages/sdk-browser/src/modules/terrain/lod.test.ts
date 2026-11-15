// The level a component is drawn at: the coarsest whose error, measured against level 0, covers
// under a pixel at its nearest point; a coarser level taken only past a margin; holes and offsets
// counted in the error; components held by distance from above.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { measureRow, remeasure, takeErrors, unmeasured } from './levelErrors.ts'
import { levelAt, lodScale } from './lod.ts'
import { holdsAt } from './streaming.ts'
import { samplesOf } from './terrain.fixture.ts'
import type { TerrainSamples } from './samples.ts'

/** The errors of component `(cx, cz)` measured as its load measures them, a row at a time. */
function levelErrors(data: TerrainSamples, cx: number, cz: number) {
  const measured = unmeasured(data.grid)
  for (let level = 1; level < data.grid.levels; level++)
    for (let row = 0; row < data.grid.grain >> level; row++)
      measureRow(data, cx, cz, measured, level, row)
  takeErrors(measured)
  return measured
}

test('a flat component errs by nothing at any level; a bump by its height from level 1', () => {
  const flat = samplesOf([1, 1], 16, 1, () => 2)
  assert.deepEqual([...levelErrors(flat, 0, 0).errors], [0, 0, 0, 0, 0])
  // One sample raised 0.5 m, at an odd place: every coarser level drops it.
  const bump = samplesOf([1, 1], 16, 1, (i, j) => (i === 5 && j === 7 ? 0.5 : 0))
  const errors = levelErrors(bump, 0, 0).errors
  assert.equal(errors[0], 0)
  for (let level = 1; level < 5; level++) assert.equal(errors[level], 0.5, `level ${level}`)
})

test('the errors never fall from a level to the next, and a mixed hole costs its quad', () => {
  const data = samplesOf([2, 2], 32)
  const errors = levelErrors(data, 1, 1).errors
  for (let level = 1; level < 6; level++) assert.ok(errors[level] >= errors[level - 1])
  const flat = samplesOf([1, 1], 16, 0.5, () => 0)
  flat.holes[0] = 1
  flat.holeCount = 1
  const holed = levelErrors(flat, 0, 0).errors
  assert.equal(holed[0], 0)
  for (let level = 1; level < 5; level++)
    assert.ok(Math.abs(holed[level] - (1 << level) * 0.5 * Math.SQRT2) < 1e-6, `level ${level}`)
})

test('an offset a coarser level drops is its error', () => {
  const data = samplesOf([1, 1], 16, 1, () => 0)
  data.offsets = new Float32Array(2 * 17 * 17)
  data.offsets[2 * (7 * 17 + 5)] = 0.3
  data.offsets[2 * (7 * 17 + 5) + 1] = 0.4
  const errors = levelErrors(data, 0, 0).errors
  assert.ok(Math.abs(errors[1] - 0.5) < 1e-6)
})

test('a write measures again the quads it touched alone, as a whole measure would', () => {
  const data = samplesOf([2, 2], 32)
  const measured = levelErrors(data, 1, 0)
  // Written at the component's edge and at a level quad's corner: both quads beside it read it.
  for (const [x0, z0, x1, z1] of [
    [30, 4, 33, 7],
    [40, 16, 40, 16],
    [63, 31, 64, 32],
  ]) {
    for (let j = z0; j <= z1; j++)
      for (let i = x0; i <= x1; i++) data.heights[j * data.grid.samplesX + i] += 1.5
    remeasure(data, 1, 0, measured, [x0, z0, x1, z1])
    const whole = levelErrors(data, 1, 0)
    assert.deepEqual(measured.errors, whole.errors, `after ${x0},${z0}`)
    assert.deepEqual(measured.quads, whole.quads)
  }
})

test('the coarsest level whose error shows under a pixel; a coarser one past the margin only', () => {
  const errors = [0, 0.01, 0.04, 0.2, 1]
  const scale = lodScale(1080, Math.tan(Math.PI / 6), 1)
  assert.ok(Math.abs(scale - 540 / Math.tan(Math.PI / 6)) < 1e-9)
  const at = (level: number) => errors[level] * scale
  assert.equal(levelAt(errors, at(1) * 0.99, scale, -1), 0)
  assert.equal(levelAt(errors, at(1), scale, -1), 1)
  assert.equal(levelAt(errors, at(3) * 1.01, scale, -1), 3)
  assert.equal(levelAt(errors, 1e9, scale, -1), 4)
  // Drawn at 2, a distance just past level 3's own stays at 2 until the margin is crossed.
  assert.equal(levelAt(errors, at(3) * 1.01, scale, 2), 2)
  assert.equal(levelAt(errors, at(3) * 1.1, scale, 2), 3)
  // A finer level is taken at once.
  assert.equal(levelAt(errors, at(2) * 0.99, scale, 3), 1)
  assert.equal(levelAt(errors, 1e9, lodScale(1080, 0.5, 0), -1), 0, 'pixelError 0: level 0')
})

test('a component is held within the range of a source seen from above, let go past its margin', () => {
  const box = [0, -50, 0, 10, 50, 10]
  const within = (reach: number) => [20, 5, reach, -100, -100, reach]
  assert.equal(holdsAt(box, 0, within(10), 2, 10, false), true, 'at 10 m from the first')
  assert.equal(holdsAt(box, 0, within(9.99), 2, 9.99, false), false)
  const held = within(9.99)
  assert.equal(holdsAt(box, 0, held, 2, 9.99, true), true, 'held: past the range by the margin')
  assert.equal(holdsAt(box, 0, within(10 / 1.1 - 0.01), 2, 10, true), false)
  assert.equal(holdsAt(box, 0, within(1), 1, Infinity, false), true)
  assert.equal(holdsAt(box, 0, [5, 5, 0.5], 1, 0.5, false), true, 'a source over it')
  // Each source reaches its own way: the far one with a reach of its own.
  assert.equal(holdsAt(box, 0, [20, 5, 1, -100, -100, 200], 2, 10, false), true)
})
