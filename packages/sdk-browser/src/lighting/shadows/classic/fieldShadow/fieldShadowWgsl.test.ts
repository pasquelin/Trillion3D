// The cascade's programs over the scene and over the water: the water's read its own depth and run over the listed tiles.

import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { WATER_TILE_PIXELS } from '../../../../modules/water/kit.fixture.ts'
import {
  FIELD_SHADOW_GROUP,
  fieldShadowTraceProgram,
  fieldShadowUpsampleProgram,
} from './fieldShadowWgsl.ts'

test('a workgroup of the water upsample is one tile of the water list', () => {
  assert.equal(FIELD_SHADOW_GROUP, WATER_TILE_PIXELS)
})

test('the scene programs read the depth pyramid and the water programs the water depth', () => {
  for (const program of [fieldShadowTraceProgram(), fieldShadowUpsampleProgram()]) {
    assert.match(program, /hizOpaqueDepth\(pixel\)/)
    assert.doesNotMatch(program, /waterDepth/)
  }
  for (const program of [fieldShadowTraceProgram('water'), fieldShadowUpsampleProgram('water')]) {
    assert.match(program, /textureLoad\(waterDepth,pixel,0\)/)
  }
})

test('the water upsample walks the list of tiles in rows and writes its layer outright', () => {
  const water = fieldShadowUpsampleProgram('water')
  assert.match(water, /flatIndex\(group,groups,1u\)/)
  assert.match(water, /rank>=waterCount\.x/)
  assert.match(water, /write>;/)
  assert.doesNotMatch(water, /min\(held/)
  assert.match(fieldShadowUpsampleProgram(), /min\(held,visibility\)/)
})

test('the water trace walks the list of tiles in rows and reaches the texel past a tile where the traced image is smaller than the window', () => {
  const water = fieldShadowTraceProgram('water')
  assert.match(water, /flatIndex\(group,groups,1u\)/)
  assert.match(water, /rank>=waterCount\.x/)
  assert.match(water, /8u\/factor\+1u/)
  const scene = fieldShadowTraceProgram()
  assert.match(scene, /global_invocation_id/)
  assert.doesNotMatch(scene, /waterTiles/)
})

test('the cascade’s visibility fades out to the light from the sun shadow’s fade-out depth to the cascade’s end, none where they meet', () => {
  const at = (depth: number, fadeNear: number) =>
    shaderRun<{ fieldVisibilityAt: (pixel: number[]) => number }>(
      fieldShadowUpsampleProgram(),
      ['fieldVisibilityAt'],
      {
        fieldDepthAt: () => depth,
        fieldTexel: () => [0.2, 0],
        params: {
          sizes: [0, 0, 1, 0],
          window: [0, 0, 8, 8],
          range: [0, 100, 0, 0],
          forward: [0, 0, 1, fadeNear],
          fade: [1000, 0, -1, 1],
        },
      },
    ).fieldVisibilityAt([1, 1])
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ${b}`)
  near(at(95, 100), 0.2)
  near(at(80, 90), 0.2)
  near(at(95, 90), 0.6)
  near(at(100, 90), 1)
})
