// The ground's grain under a closed canopy (`groundCover.ts`): kept about its mean, the canopy's colour,
// the page's textures read again a few levels coarser for it.
import '../../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { MaterialGraph } from '../../../../../sdk-core/src/world/material/graph/api.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { compileGraph } from '../../../materials/graph/compile.ts'
import { COLOR_SAMPLE_WGSL } from '../../../materials/virtual/wgsl.ts'
import { blendLayers } from '../layerBlend.ts'
import {
  coverGraph,
  coverParameter,
  coveredSurface,
  GRAIN_BIAS,
  groundGrain,
  groundMean,
} from './groundCover.ts'
import { maxOf, minOf } from '../../../../../math/src/sequence/lists.ts'
import { near, FOCAL, DEFAULT_VALUES, evaluate, reads } from './groundCover.fixture.ts'

test('a closed canopy keeps the ground’s grain about its mean, which is the canopy’s colour', () => {
  // A soil photo's texels about their mean: dark earth, pale gravel, a tuft, a stone.
  const mean = [0.3, 0.22, 0.14]
  const pattern = [
    [0.18, 0.13, 0.08],
    [0.42, 0.31, 0.2],
    [0.25, 0.24, 0.1],
    [0.35, 0.2, 0.18],
  ]
  const y = (c: readonly number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
  // The pattern's luminance about the mean's is even: the grain's mean ratio is 1.
  const ratios = pattern.map((c) => groundGrain(c, mean))
  const lit = ratios.reduce((s, r) => s + r, 0) / ratios.length
  assert.ok(near(lit, 1, 0.02), `the grain's mean ${lit}`)
  // Near the eye; far off, past the fade, a hill seen at a grazing angle, its canopy near closed.
  for (const w of [1, 0.6])
    for (const [d, facing] of [
      [5, 0.2],
      [150, 0.2],
      [150, 0.03],
    ] as const) {
      const laid = [{ values: DEFAULT_VALUES, w }]
      const plain = coveredSurface({ colour: mean, roughness: 0.9 }, laid, d, facing, FOCAL)
      const seen = pattern.map(
        (colour) => coveredSurface({ colour, mean, roughness: 0.9 }, laid, d, facing, FOCAL).colour,
      )
      const lums = seen.map(y)
      const contrast = (maxOf(lums) - minOf(lums)) / y(plain.colour)
      // The ground's own contrast, about 1.1, kept under any cover: one flat colour before.
      assert.ok(contrast > 0.5, `w ${w}, ${d} m, facing ${facing}: contrast ${contrast}`)
      // Its light and dark follow the ground's, texel for texel.
      for (let i = 0; i < pattern.length; i++)
        for (let j = 0; j < pattern.length; j++)
          if (y(pattern[i]!) > y(pattern[j]!)) assert.ok(lums[i]! > lums[j]!, `${i} over ${j}`)
      // Its mean is the canopy's colour over the ground's mean.
      for (let k = 0; k < 3; k++) {
        const average = seen.reduce((s, c) => s + c[k]!, 0) / seen.length
        assert.ok(
          Math.abs(average - plain.colour[k]) <= 0.03 * plain.colour[k],
          `w ${w}, ${d} m, ${k}: ${average} ≠ ${plain.colour[k]}`,
        )
      }
      if (facing === 0.03 && w === 1) assert.ok(plain.cover > 0.9, `near closed: ${plain.cover}`)
    }
  // Where nothing is laid, the ground is the page's, bit for bit; the mean read for nothing.
  const bare = coveredSurface({ colour: pattern[1]!, mean, roughness: 0.9 }, [], 5, 0.2, FOCAL)
  assert.deepEqual(bare.colour, pattern[1])
  assert.equal(groundGrain([0, 0, 0], [0.9, 0.9, 0.9]) > 0, true, 'black under pale: held above 0')
  assert.equal(groundGrain([1, 1, 1], [0, 0, 0]), 4, 'white over black: held at its most')
})

test('the covered graph reads the page’s textures again a few levels coarser for the grain', () => {
  const photo = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
  const page = new MaterialGraph('surface')
  const soil = page.channel(page.textureSample(photo), 'rgb')
  page.output(
    'baseColor',
    blendLayers(page, [{ name: 'soil' }, { name: 'grass' }], [soil, page.constant(0.1, 0.3, 0.05)]),
  )
  page.output('roughness', page.constant(0.9))
  const g = coverGraph(page, [1])!
  // The photo read twice — at its footprint, then coarser —, the weights once.
  assert.equal(reads(g), reads(page) + 1)
  const coarse = g.nodes.filter((n) => n.kind === 'textureSample' && g.textures.get(n.id) === photo)
  assert.deepEqual(
    coarse.map((n) => [n.props.mipMode, n.props.constMip]),
    [
      ['none', -1],
      ['bias', GRAIN_BIAS],
    ],
  )
  const program = compileGraph(g, { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours' })
  assert.ok(program.functions.baseColor, 'its program compiles')
  // A page of no texture in its colour reads none again.
  assert.equal(groundMean(page, page.outputs.roughness!), undefined)
  for (const part of ['colour', 'reach', 'rings', 'grow', 'light'] as const)
    g.set(coverParameter(0, part), DEFAULT_VALUES[part])
  const mean = [0.3, 0.22, 0.14]
  for (const texel of [
    [0.18, 0.13, 0.08],
    [0.42, 0.31, 0.2],
  ])
    for (const [weights, world] of [
      [
        [0.3, 0.7, 0, 0],
        [3, 0, 4],
      ],
      [
        [0, 1, 0, 0],
        [130, 0, 0],
      ],
    ]) {
      const at = {
        weights: weights!,
        texel,
        coarse: mean,
        eye: [0, 1.7, 0],
        world: world!,
        normal: [0, 1, 0],
        focal: FOCAL,
      }
      const toEye = at.eye.map((e, k) => e - at.world[k]!),
        d = Math.hypot(...toEye)
      const blend = (c: number[]) =>
        c.map((v, k) => v * weights![0]! + [0.1, 0.3, 0.05][k]! * weights![1]!)
      const twin = coveredSurface(
        { colour: blend(texel), mean: blend(mean), roughness: 0.9 },
        [{ values: DEFAULT_VALUES, w: weights![1]! }],
        d,
        toEye[1]! / d,
        FOCAL,
      )
      const colour = evaluate(g, g.outputs.baseColor!, at)
      for (let k = 0; k < 3; k++)
        assert.ok(near(colour[k]!, twin.colour[k], 1e-9), `${d} m: ${colour} ≠ ${twin.colour}`)
    }
})
