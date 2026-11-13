// The images a reflection's history holds at most (`temporalMostImages`, through `temporalPixel`, run in JavaScript by `shaderRun`): a
// near mirror's history read from its hit holds the setting's; one read from its surface, and a true mirror's, two lerped up to the
// setting's by the roughness over the mirror's; a block of pixels a ray and a rough lobe, the setting's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'
import { temporalPixelOf } from './temporalPixel.fixture.ts'

const IDENTITY = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) < 1e-5, `${what}: ${a} against ${b}`)

/** The images a pixel of roughness `rough` counts, traced at full resolution, the setting twelve images: the history read from its
 *  hit holds `hit` (in red), the one read from its surface `surface`, each of eleven images, the neighbourhood centred on 0.5 with an
 *  extent of 0.1. */
const counted = (rough: number, hit: number, surface: number) =>
  temporalPixelOf(rough, {
    reflectionView: {
      traced: [1, 0, 0, 0],
      temporal: [0, 0, 0, 0],
      denoise: [12, 1, 0.03, 10],
      radianceViewProj: IDENTITY,
      viewProj: IDENTITY,
    },
    reflectionDone: () => true,
    view: { preExposure: [1, 0, 0, 0] },
    interleavedGradientNoise: () => 0.5,
    temporalOwnMotion: () => [0, 0],
    temporalOwnDepth: () => 0,
    temporalIn: {},
    textureLoad: () => [0, 0, 0, 0],
    freshHit: () => 20,
    temporalHistory: (_clip: number[], _own: number[], fromSurface: boolean) => ({
      radiance: [fromSurface ? surface : hit, 0, 0],
      moment: 0,
      count: 11,
      valid: true,
    }),
    reflectionBlock: () => [1, 1],
    reflectionJitter: () => [0, 0],
    temporalWindow: () => ({ centre: [0.5, 0, 0], extent: [0.1, 0.1, 0.1] }),
  }).count

test('a near mirror’s history read from its hit, where that one matches, holds the setting’s twelve images; read from its surface, two lerped by the roughness; a true mirror’s two whichever it carries', () => {
  // Roughness 0.02, the hit's history at the neighbourhood's centre: its eleven images and this one, the setting's twelve, not
  // the 2 + 10 · 0.02 / 0.05 = 6 the history read from its surface keeps.
  assert.equal(counted(0.02, 0.5, 0.9), 12)
  // The surface's history at the centre: 0.8 of it and a fifth of the hit's, 0.58, held to 0.52 by the extent, trusted at
  // 0.75 · (1 − 0.06 / 0.1) + 0.25 = 0.55: 11 · 0.55 + 1 = 7.05 images, held to 6.
  near(counted(0.02, 0.9, 0.5), 6, 'read from its surface')
  // A true mirror: two, though its hit's history matches.
  assert.equal(counted(0, 0.5, 0.9), 2)
})

test('a block of pixels a ray and a lobe past the mirror’s roughness hold the setting’s images, whichever history they carry', () => {
  const most = (rough: number, fromHit: boolean, block: number[]) =>
    shaderRun<{ temporalMostImages: (rough: number, fromHit: boolean) => number }>(
      wgslModule(REFLECTION_TEMPORAL_WGSL),
      ['temporalMostImages'],
      { reflectionView: { denoise: [12, 1, 0.03, 10] }, reflectionBlock: () => block },
    ).temporalMostImages(rough, fromHit)
  for (const fromHit of [false, true]) {
    assert.equal(most(0, fromHit, [2, 2]), 12, 'a block of 2 × 2 pixels')
    assert.equal(most(0.02, fromHit, [2, 1]), 12, 'the checkerboard')
    assert.equal(most(0.4, fromHit, [1, 1]), 12, 'a rough lobe')
  }
})
