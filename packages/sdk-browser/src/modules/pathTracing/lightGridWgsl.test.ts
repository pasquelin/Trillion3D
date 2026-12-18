// The path tracer's light grid lookup, run in JavaScript from the shipped text: the cell a point of the box reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { PT_LIGHT_GRID_WGSL } from './lightGridWgsl.ts'

type Vec3 = [number, number, number]
const RESOLUTION = 4

/** The lookup over a grid of `RESOLUTION` cells a side on the box from 0 to 1, each count read checked to lie in the grid. */
const lookup = (point: Vec3) => {
  const read: number[][] = []
  const { ptGridLookup } = shaderRun<{
    ptGridLookup: (point: Vec3) => { lights: number; mis: number; offset: number }
  }>(PT_LIGHT_GRID_WGSL, ['ptGridLookup'], {
    ptGridParams: {
      boundMin: [0, 0, 0, 0],
      boundMax: [1, 1, 1, 0],
      resolution: RESOLUTION,
      maxCount: 8,
      axis: 0,
      infinite: 0,
      count: 0,
      visualize: 0,
      visualizeMax: 0,
      visualizeAo: 0,
    },
    ptLightGrid: {},
    ptLightGridData: {},
    textureLoad: (_texture: unknown, texel: number[]) => {
      read.push(texel)
      return [1, 0, 0, 0]
    },
  })
  return { cell: ptGridLookup(point), read }
}

test('a point on the far faces of the box reads the last cell, never one past the grid', () => {
  const { cell, read } = lookup([1, 1, 1])
  for (const [x, y] of read) {
    assert.ok(x >= 0 && x < RESOLUTION, `column ${x} read`)
    assert.ok(y >= 0 && y < RESOLUTION, `row ${y} read`)
  }
  const last = RESOLUTION - 1
  assert.equal(cell.offset, 8 * 3 * (last + last * RESOLUTION))
})

test('a point inside the box reads the cell that holds it', () => {
  const { cell } = lookup([0.6, 0.3, 0.8])
  assert.equal(cell.offset, 8 * 3 * (1 + 3 * RESOLUTION))
  assert.equal(cell.lights, 1)
})
