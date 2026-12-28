// The bed read at the nearest texel of the scene's copy (`waterNearest`, `waterBedColor`, `waterCommonWgsl.ts`): the light of that texel alone, and how far
// from the place asked it lies; nothing where the read does not keep it, as an object before the water.
// Mutants, each red here: the place's sign, the rows' order of the four texels, the kept texel not asked.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { WATER_COMMON_WGSL } from './waterCommonWgsl.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'

const SIZE = [64, 48]
type Behind = { depth: number; weights: number[]; found: boolean }
const { waterBedColor } = shaderRun<{
  waterBedColor: (
    uv: number[],
    behind: Behind,
    sole: number,
  ) => { color: number[]; place: number[] }
}>(wgslProgram('', [WATER_COMMON_WGSL]), ['waterBedColor'], {
  water: { scene: [...SIZE, 1 / SIZE[0]!, 1 / SIZE[1]!] },
  waterColor: 'colour',
  waterPoint: null,
  // The four texels about the place, in a gather's order, each coloured by where it is.
  textureGather: (channel: number, _: unknown, __: unknown, at: number[]) => {
    const [x, y] = at.map((v, axis) => Math.floor(v * SIZE[axis]! - 0.5)) as [number, number]
    return [[x, x + 1, x + 1, x], [y + 1, y + 1, y, y], ALL.map(() => 0)][channel]
  },
})
const ALL = [0.25, 0.25, 0.25, 0.25]
const read = (at: number[], weights = ALL) =>
  waterBedColor(
    at.map((v, axis) => v / SIZE[axis]!),
    { depth: 1, weights, found: true },
    1,
  )

test('the nearest texel is read alone, and says how far off the place its centre lies', () => {
  for (const at of [
    [10.5, 20.5],
    [10.7, 20.9],
    [10.2, 20.3],
    [10.9, 20.1],
  ]) {
    const { color, place } = read(at)
    const texel = at.map(Math.floor)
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
    // The place told says which read was made: off the centre at the texel kept, at the place asked where it is left out.
    const only = ALL.map((_, i) => Number(i === slot))
    const others = only.map((v) => (1 - v) / 3)
    assert.ok(
      read(at, only).place.some((v) => Math.abs(v) > 0.1),
      `slot ${slot}`,
    )
    assert.deepEqual(read(at, others).place, [0, 0], `slot ${slot} left out`)
    // The weights hold each texel's share of the refraction: what the four read between them let through.
    const { color } = read(
      at,
      ALL.map((v) => v * 0.5),
    )
    assert.deepEqual(color.slice(0, 2), [Math.floor(at[0]!) / 2, Math.floor(at[1]!) / 2])
  })
})
