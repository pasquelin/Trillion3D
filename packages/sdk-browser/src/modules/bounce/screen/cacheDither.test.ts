// The level of the radiance cache a screen probe's rays trace to and read (`spCacheDither`, `probesWgsl.ts`): drawn by the probe's number this
// image where two levels share the answer, one number for the reach, the read, the lobes and the marks.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import type { Vec3 } from '../../../../../math/src/vector/vectorTuple.ts'
import { traceSceneShader } from './traceSceneWgsl.ts'
import { traceMeshShader } from './traceMeshWgsl.ts'
import { traceTracedShader } from './traceTracedWgsl.ts'
import { raysShader } from './importanceWgsl.ts'
import { MARK_PROBES_SHADER } from '../../../lighting/bounce/pool/poolMarkWgsl.ts'
import { CACHE_DITHER_MOST } from '../../../lighting/bounce/gridWgsl.ts'

test('a probe’s rays trace and read the radiance cache in the one level its number draws this image: the reach and the read take the same number', () => {
  // A point where two levels share the answer: its number (`spCacheDither`, the tile's blue noise) draws either; drawn at nothing for
  // both, the probes took the finer level to its very edge, a line of light round the eye at each level's edge.
  const asked: { reach: number[]; read: number[] } = { reach: [], read: [] }
  const { spSceneRay } = shaderRun<{
    spSceneRay: (
      probe: object,
      d: Vec3,
      missed: number,
      coord: number[],
      side: number,
      dither: number,
    ) => object
  }>(traceSceneShader(8, [4, 4], false, [], undefined, false), ['spSceneRay'], {
    sp: { motion: [0.005, 0, 0, 0.0001], scene: [0.05, 0.01] },
    SP_FLAG_SCENE_TRACES: 1,
    SP_FLAG_CACHE: 4,
    spFlag: (bit: number) => bit === 1 || bit === 4,
    spLocalReachBiased: (_P: Vec3, bias: number, random: number) => (
      asked.reach.push(bias, random),
      20
    ),
    spMarch: () => ({
      lighting: [0, 0, 0],
      hit: false,
      distance: 0,
      point: [0, 0, 0],
      instance: 0xffffffff,
    }),
    spCacheGatherFacing: (_P: Vec3, _N: Vec3, random: number) => void asked.read.push(random),
    spLeavingNormal: () => [0, 1, 0],
    spFarOf: () => ({ radiance: [1, 1, 1], distance: 12, stored: 12 }),
    spHitWord: (distance: number, moving: boolean) => [distance, moving],
    spSkyLeak: () => [0, 0, 0],
  })
  spSceneRay({ P: [1, 1, 1], depth: 10, N: [0, 1, 0], speed: 0 }, [1, 0, 0], 0.5, [3, 4], 8, 0.37)
  assert.deepEqual(asked, { reach: [0, 0.37], read: [0.37] })
})

test('a probe’s number is its tile’s blue noise at the image, held under the most the probes’ marks are made at; every stage that reads or marks the cache takes it', () => {
  const program = traceSceneShader(8, [4, 4], false, [], undefined, false)
  const seen: unknown[][] = []
  const { spCacheDither } = shaderRun<{ spCacheDither: (index: number) => number }>(
    program,
    ['spCacheDither'],
    {
      sp: { mode: [0, 0, 0, 13] },
      probePixels: [0, 0, 0, 7],
      spProbeTile: (index: number, word: number) => [index, word],
      blueNoiseScalar: (tile: number[], frame: number) => (seen.push([tile, frame]), 1),
    },
  )
  assert.equal(spCacheDither(3), CACHE_DITHER_MOST, 'a mask of one held under the most')
  assert.deepEqual(seen, [[[3, 7], 13]], 'the tile of the probe, the frame of its rays')
  assert.match(program, /spRayCone\(ray\.atlas,t\),spCacheDither\(index\),ray\.atlas\);/)
  assert.match(
    program,
    /let far=spFarRay\(ray\.probe,direction,spRayCone\(ray\.atlas,t\),spCacheDither\(index\),ray\.atlas\);/,
  )
  assert.match(
    traceMeshShader(8, [4, 4], false),
    /spLocalReachBiased\(probe\.P,0u,spCacheDither\(index\)\)/,
  )
  assert.match(
    traceTracedShader(8, [4, 4], false),
    /let reach=spLocalReachBiased\(probe\.P,0u,spCacheDither\(index\)\);/,
  )
  const rays = raysShader(8, 8, [4, 4])
  assert.match(rays, /if\(cached\)\{spCacheGather\(under,lane,spCacheDither\(index\)\);\}/)
  assert.match(rays, /let cover=cacheCoverage\(probe\.P,spCacheDither\(index\)\);/)
  assert.match(
    MARK_PROBES_SHADER,
    /markPoint\(record\.xyz\);\n markPointBiased\(record\.xyz,0\.99,0u\);/,
  )
})
