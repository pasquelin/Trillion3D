// The shader runner's `textureGather` (`shaderRunGather.fixture.ts`) gives what WGSL's does: the four
// texels a bilinear read weighs, left bottom, right bottom, right top, left top, the component asked of
// each — a depth texture's one value —, placed by the sampler's address mode.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from './shaderRun.fixture.ts'

const TEXT = `@group(0) @binding(0) var colour:texture_2d<f32>;
@group(0) @binding(1) var depth:texture_depth_2d;
@group(0) @binding(2) var s:sampler;
fn gatherGreen(uv:vec2f)->vec4f{return textureGather(1,colour,s,uv);}
fn gatherDepth(uv:vec2f)->vec4f{return textureGather(depth,s,uv);}`

/** A 4×4 colour texture whose green is `x + 10·y`, and a depth texture of `x / 10`. */
const COLOUR = { colour: true },
  DEPTH = { depth: true }
const run = (sampler: object) =>
  shaderRun<{
    gatherGreen: (uv: number[]) => number[]
    gatherDepth: (uv: number[]) => number[]
  }>(TEXT, ['gatherGreen', 'gatherDepth'], {
    colour: COLOUR,
    depth: DEPTH,
    s: sampler,
    textureLoad: (texture: object, [x, y]: number[]) =>
      texture === DEPTH ? x / 10 : [x, x + 10 * y, 0, 1],
    textureDimensions: () => [4, 4],
  })

test("a gather reads the bilinear footprint's four texels in WGSL's order, the component asked", () => {
  const clamped = run({})
  // At the texture's centre the footprint is texels 1 and 2 on each axis.
  assert.deepEqual(clamped.gatherGreen([0.5, 0.5]), [21, 22, 12, 11])
  assert.deepEqual(clamped.gatherDepth([0.5, 0.5]), [0.1, 0.2, 0.2, 0.1])
  // Past the last texel, clamped to the edge by default.
  assert.deepEqual(clamped.gatherGreen([1, 1]), [33, 33, 33, 33])
  // A repeating sampler wraps to the first texel.
  const repeated = run({ addressModeU: 'repeat', addressModeV: 'repeat' })
  assert.deepEqual(repeated.gatherGreen([1, 1]), [3, 0, 30, 33])
})
