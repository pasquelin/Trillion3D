// The glow's dirt mask is read at the pixel's place, by the finishing and by the bloom's own
// composite alike. And what the glow adds to a pixel: its keep, its dirt, the alpha it keeps.
import test from 'node:test'
import assert from 'node:assert/strict'
import { near } from '../../../../math/src/float/near.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { BLOOM_COMPOSITE_WGSL } from '../../modules/effects/bloom/kit.fixture.ts'
import { filmRun } from './finishScope.fixture.ts'
import type { FinishInput } from './finishParams.ts'
import { GLOWED_PIXEL_WGSL } from './finishWgsl.ts'

/** Where the finishing reads the dirt mask for the pixel at `uv`. */
function finishingReads(uv: number[]) {
  const at: number[][] = []
  const scope = {
    glowImage: 'glow',
    dirtImage: 'dirt',
    finishSampler: 'sampler',
    textureSampleLevel: (image: string, _: string, where: number[]) => {
      if (image === 'dirt') at.push(where)
      return [0.5, 0.5, 0.5, 0.25]
    },
  }
  filmRun<{ finished: (source: number[], uv: number[], gain: number) => number[] }>(
    {},
    ['finished'],
    scope,
    { vignette: 0, local: false, glow: true, dirt: [2, 2, 2] },
  ).finished([0.2, 0.4, 0.8, 1], uv, 1)
  return at[0]
}

/** Where the bloom's composite reads the dirt mask for the pixel at (2.5, 1.5) of an image 8 × 4. */
function compositeReads() {
  const at: number[][] = []
  const { composite } = shaderRun<{ composite: (pixel: number[]) => number[] }>(
    BLOOM_COMPOSITE_WGSL,
    ['composite'],
    {
      scene: 'scene',
      glow: 'glow',
      reader: 'reader',
      dirtImage: 'dirt',
      look: { keep: [0, 0, 0, 0], dirt: [2, 2, 2, 1] },
      textureDimensions: () => [8, 4],
      textureLoad: () => [1, 2, 3, 0.75],
      textureSampleLevel: (image: string, _: string, where: number[]) => {
        if (image === 'dirt') at.push(where)
        return [0.5, 0.25, 1, 1]
      },
    },
  )
  composite([2.5, 1.5, 0, 1])
  return at[0]
}

test('the finishing and the bloom’s composite read the dirt mask at the pixel’s place', () => {
  assert.deepEqual(finishingReads([0.3, 0.6]), [0.3, 0.6])
  assert.deepEqual(compositeReads(), [0.3125, 0.375])
  assert.deepEqual(compositeReads(), finishingReads([2.5 / 8, 1.5 / 4]))
})

test('the glow comes with the dirt its mask shows and the light it left the image, each a word the shader tests once', () => {
  const reads: unknown[] = []
  const textureSampleLevel = (image: unknown) => (
    reads.push(image),
    image === 'dirt' ? [0.5, 0.25, 1, 1] : [0.5, 0.5, 0.5, 0.25]
  )
  const scope = {
    glowImage: 'glow',
    dirtImage: 'dirt',
    finishSampler: 'sampler',
    textureSampleLevel,
  }
  const run = (input: Partial<FinishInput>) =>
    filmRun<{ finished: (source: number[], uv: number[], gain: number) => number[] }>(
      {},
      ['finished'],
      scope,
      {
        ...{ vignette: 0, local: false, glow: true },
        ...input,
      },
    ).finished([0.2, 0.4, 0.8, 1], [0.3, 0.6], 1)
  const near3 = (got: number[], want: number[]) =>
    want.forEach((value, c) => near(got[c], value, `channel ${c}`, 1e-6))
  near3(run({}), [0.7, 0.9, 1.3]) // the light and the glow, added
  assert.deepEqual(reads, ['glow'], 'no mask: no read of it')
  near3(run({ keep: [0.5, 0.25, 1] }), [0.6, 0.6, 1.3]) // the light the glow took, gone
  reads.length = 0
  near3(run({ dirt: [2, 2, 2] }), [1.2, 1.15, 2.3]) // glow × (1 + mask × dirt)
  assert.deepEqual(reads, ['glow', 'dirt'])
})

test('one function adds a glow to a pixel, for the finishing and for the bloom’s own composite: its keep, its dirt, the alpha kept', () => {
  type Glowed = { glowedPixel: (...args: number[][]) => number[] }
  const { glowedPixel } = shaderRun<Glowed>(GLOWED_PIXEL_WGSL, ['glowedPixel'], {})
  const [none, glow, mask] = [
    [0, 0, 0, 0],
    [0.5, 0.5, 0.5, 0.25],
    [0.5, 0.25, 1],
  ]
  const is = (got: number[], want: number[], label: string) => near(got, want, label, 1e-6)
  const added = (base: number[], keep = none, dirt = none) =>
    glowedPixel(base, keep, glow, mask, dirt)
  is(added([0.2, 0.4, 0.8, 0.5]), [0.7, 0.9, 1.3, 0.5], 'the light and the glow, added')
  is(added([0.2, 0.4, 0.8, 1]), [0.7, 0.9, 1.3, 1], 'the alpha kept')
  is(added([0.2, 0.4, 0.8, 0.5], [0.5, 0.25, 1, 1]), [0.6, 0.6, 1.3, 0.5], 'what the glow left')
  is(added([0.2, 0.4, 0.8, 0.5], none, [2, 2, 2, 1]), [1.2, 1.15, 2.3, 0.5], 'the dirt')
})
