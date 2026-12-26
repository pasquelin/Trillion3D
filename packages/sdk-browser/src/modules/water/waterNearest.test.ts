// The bed read at the nearest texel of the scene's copy (`waterNearest`, `waterCommonWgsl.ts`): the light of that texel alone, and how far
// from the place asked it lies; nothing where the read does not keep it, as an object before the water.
// Mutants, each red here: the place's sign, the rows' order of the four texels, the kept texel not asked.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { WATER_COMMON_WGSL } from './waterCommonWgsl.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'

const SIZE = [64, 48]
type Behind = { depth: number; weights: number[]; mask: number[] }
const { waterNearest } = shaderRun<{
  waterNearest: (
    uv: number[],
    behind: Behind,
  ) => { color: number[]; place: number[]; found: boolean }
}>(wgslProgram('', [WATER_COMMON_WGSL]), ['waterNearest'], {
  water: { scene: [...SIZE, 1 / SIZE[0]!, 1 / SIZE[1]!] },
  waterColor: 'colour',
  textureLoad: (_: unknown, [x, y]: number[]) => [x, y, 0, 1],
})
const ALL = [0.25, 0.25, 0.25, 0.25]
const read = (at: number[], weights = ALL) =>
  waterNearest(
    at.map((v, axis) => v / SIZE[axis]!),
    { depth: 1, weights, found: true },
  )

test('the nearest texel is read alone, and says how far off the place its centre lies', () => {
  for (const at of [
    [10.5, 20.5],
    [10.7, 20.9],
    [10.2, 20.3],
    [10.9, 20.1],
  ]) {
    const { color, place, found } = read(at)
    const texel = at.map(Math.floor)
    assert.ok(found)
    assert.deepEqual(color, [...texel, 0])
    place.forEach((v, axis) => assert.ok(Math.abs(v - (texel[axis]! + 0.5 - at[axis]!)) < 0.003))
  }
})

test('a texel the read leaves out is not read, and the mask takes its share', () => {
  // The four in a gather's order: the row below first, left then right, then the row above from the right.
  const places = [
    [10.7, 20.4],
    [11.3, 20.4],
    [11.3, 20.6 - 1],
    [10.7, 20.6 - 1],
  ]
  places.forEach((at, slot) => {
    const only = ALL.map((_, i) => Number(i === slot))
    assert.ok(read(at, only).found, `slot ${slot}`)
    assert.ok(
      !read(
        at,
        only.map((v) => (1 - v) / 3),
      ).found,
      `slot ${slot} left out`,
    )
    // The weights hold each texel's share of the refraction: what the four read between them let through.
    const { color } = read(
      at,
      ALL.map((v) => v * 0.5),
    )
    assert.deepEqual(color.slice(0, 2), [Math.floor(at[0]!) / 2, Math.floor(at[1]!) / 2])
  })
})
