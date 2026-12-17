// The ground under a meadow of blades (`groundCover.ts`): the cover's colour is the blades' mean
// colour over the covered ground, shaded at the layer's weight; the rings' share it completes is the
// one the seeding keeps in the view that draws it; the blades drawn and the cover make the whole
// canopy at every distance and weight — no edge at the rings nor at the fade —; the covered graph
// computes the twin's arithmetic; the copy follows the page's material without a new program for
// what it can write in place, and nothing of it is left once its blades or its terrain go.
import '../../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { MaterialGraph } from '../../../../../sdk-core/src/world/material/graph/api.ts'
import { outputMasks } from '../../../../../sdk-core/src/world/material/graph/nodeSpecs.ts'
import type { Pin } from '../../../../../sdk-core/src/world/material/graph/graph.ts'
import type { GraphOutput } from '../../../../../sdk-core/src/world/material/graph/outputs.ts'
import {
  Material,
  materialParameters,
} from '../../../../../sdk-core/src/world/material/material.ts'
import { material as materials } from '../../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { World } from '../../../session/world/world.ts'
import { compileGraph } from '../../../materials/graph/compile.ts'
import { isProgram, programOf } from '../../../materials/graph/surfaceProgram.ts'
import { hostSurface } from '../../../session/world/materials/surface.ts'
import { shadeGraph } from '../../../visibility/shader/shadeGraphWgsl.ts'
import { CANOPY_SHADING_MODEL } from '../../../materials/surface/canopy.ts'
import { COLOR_SAMPLE_WGSL } from '../../../materials/virtual/wgsl.ts'
import { followCover } from '../component.ts'
import { blendLayers } from '../layerBlend.ts'
import { terrainState, type TerrainState } from '../state.ts'
import { releaseTerrain } from '../terrain.ts'
import type { GrassBladesEntry } from './bladesStore.ts'
import { bladeColour, bladeLeafArea, bladeOcclusion, type BladeDrawValues } from './blades/blade.ts'
import { hillsTerrain } from './blades/groundClipmap.fixture.ts'
import {
  GROUND_CLIPMAP_LEVELS,
  GROUND_CLIPMAP_SIDE as SIDE,
  GROUND_RANGE_SIDE,
} from './blades/groundClipmapWgsl.ts'
import { bladeLevelSeed, bladeSeed, bladeSeedValues, type GroundRead } from './blades/seed.ts'
import { leaves, SEED, variety, view } from './blades/seed.fixture.ts'
import {
  COVER_HEIGHT,
  coverColour,
  coverGraph,
  coverParameter,
  coverShade,
  coveredSurface,
  fineDepth,
  fineLit,
  coverValues,
  GRAIN_BIAS,
  groundGrain,
  groundMean,
  drawnShare,
  fadeShare,
  holdGroundCover,
  missingDepth,
  ringRadiusAt,
  ringShare,
  viewCotangent,
  type CoverValues,
} from './groundCover.ts'

const near = (a: number, b: number, tolerance = 1e-9) => Math.abs(a - b) <= tolerance

/** A blade's colour as the raster draws it (`bladeColour`), its tone the mean, its dryness the
 *  variety's, over `tint` — the ground drawn at its root —, at `COVER_HEIGHT`, shaded at weight
 *  `w`. */
function bladeMean(
  blades: ReturnType<typeof variety>,
  tint: readonly number[],
  w: number,
  t = COVER_HEIGHT,
) {
  const draw = { ...blades.blades, leafArea: bladeLeafArea(blades) } as unknown as BladeDrawValues
  return bladeColour(
    draw,
    { height: 0, yaw: 0, width: 0, dry: blades.blades.dryness, tone: 0.5 },
    [...tint, 0],
    t,
    bladeOcclusion(draw, t, w),
  )
}

test('the cover is the colour the blades show on average over the ground, shaded at its weight', () => {
  for (const blades of [
    variety(),
    variety({ density: 8000 }, { dryness: 0.6, groundTint: 0.2, tipColor: [0.3, 0.4, 0.1] }),
  ]) {
    const [a, b] = coverColour(blades)
    const values = coverValues(blades, 1)
    for (const w of [1, 0.5, 0.1]) {
      assert.equal(
        coverShade(values, w),
        bladeOcclusion({ leafArea: bladeLeafArea(blades) }, COVER_HEIGHT, w),
      )
      for (const ground of [
        [0.2, 0.12, 0.05],
        [0.5, 0.45, 0.3],
      ]) {
        const blade = bladeMean(blades, ground, w)
        for (let k = 0; k < 3; k++)
          assert.ok(
            near((a[k]! + b * ground[k]!) * coverShade(values, w), blade[k]!, 1e-12),
            `w ${w}, ${k}: ${blade[k]}`,
          )
      }
    }
  }
})

/** A flat ground the layer weighs 1 on everywhere, about `(x, z)` (`seedDensity.test.ts`), its
 *  height layer weighing `tall` 255ths. */
function meadowAround(x: number, z: number, tall = 255): GroundRead {
  const texels = GROUND_CLIPMAP_LEVELS * SIDE * SIDE,
    words = new Uint8Array(4 * texels)
  for (let t = 0; t < texels; t++) words.set([255, 0, 255, tall], 4 * t)
  return {
    texels: {
      heights: new Float32Array(texels),
      words,
      ranges: new Float32Array(2 * GROUND_CLIPMAP_LEVELS * GROUND_RANGE_SIDE ** 2),
    },
    origins: Array.from(
      { length: 2 * GROUND_CLIPMAP_LEVELS },
      (_, i) => Math.floor((i & 1 ? z : x) / 2 ** (i >> 1)) - SIDE / 2,
    ),
    grid: { quad: 1, samplesX: 100_001, samplesZ: 100_001 },
  }
}

test('the share of the blades the cover completes is the one the seeding keeps, rings and fade', () => {
  // The rings' first radius at 60 m on a small view: a sparse lattice, every leaf walked.
  const blades = variety({ density: 178, startCullDistance: 60, endCullDistance: 100 })
  const eye: [number, number, number] = [50_000, 1.7, 50_000]
  const uni = bladeSeedValues(blades, 1, SEED, view(eye), [0, 0])!
  const values = coverValues(blades, 1)
  const focal = view(eye).focal
  assert.equal(ringRadiusAt(values, focal), uni.d0)
  assert.ok(near(uni.d0, 60, 1), `d0 ${uni.d0}`)
  // The near rings (`nearCover`) sow more than the canopy nearer than the bins: none walked here.
  assert.equal(uni.fine, 0)
  const ground = meadowAround(eye[0], eye[2])
  const bins = [
    [12, 26],
    [34, 44],
    [44, 58],
    [64, 78],
    [78, 92],
  ]
  const counted = bins.map(() => 0)
  for (const [x, z, k] of leaves(uni)) {
    const s = bladeSeed(uni, ground, x, z, k)
    if (!s.kept) continue
    const b = bins.findIndex(([lo, hi]) => s.distance >= lo! && s.distance < hi!)
    if (b >= 0) counted[b]++
  }
  const perMetre = blades.density / 100,
    lift = 1.7
  bins.forEach(([lo, hi], b) => {
    // The blades the twin keeps over the bin: its share over each thin ring of ground.
    let expected = 0
    for (let d = lo!; d < hi!; d += 0.01) {
      const r0 = Math.sqrt(d * d - lift * lift),
        r1 = Math.sqrt((d + 0.01) ** 2 - lift * lift)
      expected += Math.PI * (r1 * r1 - r0 * r0) * perMetre * drawnShare(values, 1, d + 0.005, focal)
    }
    const spread = 4 * Math.sqrt(expected) + 0.01 * expected
    assert.ok(
      Math.abs(counted[b]! - expected) <= spread,
      `${lo}–${hi} m: ${counted[b]} blades kept, ${expected.toFixed(0)} expected`,
    )
  })
})

test('the rings the cover completes are the seeding’s in each view, whatever its focal length', () => {
  for (const blades of [variety(), variety({ density: 178 }), variety({ density: 40000 })]) {
    const values = coverValues(blades, 1)
    // A small view, a 1080-line one, a 4K one, a narrow zoom: each its own first radius.
    for (const focal of [200, 771, 1543, 9000]) {
      const uni = bladeSeedValues(blades, 1, SEED, view([0, 1.7, 0], undefined, focal), [0, 0])!
      assert.ok(near(ringRadiusAt(values, focal), uni.d0, 1e-9), `focal ${focal}: ${uni.d0}`)
    }
  }
})

/** The focal length of a 1080-line view of 70° (`d0` some 60 m at the default density). */
const FOCAL = 540 / Math.tan((35 * Math.PI) / 180)
/** The cover's values of the default variety. */
const DEFAULT_VALUES = coverValues(variety(), 1)

test('with no fine grass the blades drawn and the cover make the whole canopy, bit for bit as before', () => {
  const values = coverValues(variety({ groundCover: 0 }), 1)
  for (const focal of [FOCAL, FOCAL / 2, 3 * FOCAL]) {
    const d0 = ringRadiusAt(values, focal)
    for (const facing of [0.05, 0.3, 0.9])
      for (const w of [1, 0.8, 0.6, 0.35, 0.2, 0.05]) {
        const cot = viewCotangent(facing)
        const whole = values.reach[0] * cot * w
        for (const d of [5, 20, d0 / 2, 30, 45, d0, 60, 80, 99.99, 100, 150]) {
          const drawn = values.reach[0] * cot * drawnShare(values, w, d, focal),
            missing = missingDepth(values, w, d, cot, focal)
          assert.ok(near(drawn + missing, whole, 1e-12), `${d} m, w ${w}: ${drawn} + ${missing}`)
          assert.equal(missing + fineDepth(values, w), missing, 'no fine grass: none added')
          // The ground still seen through the blades drawn, then through the cover, is the canopy's.
          const seen = coveredSurface(
            { colour: [0.3, 0.2, 0.1], roughness: 0.9 },
            [{ values, w }],
            d,
            facing,
            focal,
          )
          assert.equal(seen.cover, 1 - Math.exp(-missing), 'the cover of before, bit for bit')
          assert.ok(near(Math.exp(-drawn) * (1 - seen.cover), Math.exp(-whole), 1e-12), `${d} m`)
        }
      }
    // No edge: the share drawn is continuous across the rings and the fade.
    for (const d of [d0 / 2, d0, 2 * d0, values.reach[1], values.reach[2]])
      assert.ok(
        near(drawnShare(values, 1, d - 1e-6, focal), drawnShare(values, 1, d + 1e-6, focal), 1e-5),
        `edge at ${d} m`,
      )
    assert.equal(ringShare(d0 / 4, d0), 1)
    assert.ok(near(ringShare(d0, d0), 1 / 4) && near(ringShare(2 * d0, d0), 1 / 16))
  }
  assert.equal(fadeShare(values.reach[2], values.reach[1], values.reach[2]), 1)
  assert.equal(drawnShare(values, 1, 100, FOCAL), 0, 'none drawn past the end: all covered')
})

test('the fine grass hides its share of the ground under the blades at every distance, no edge', () => {
  for (const fine of [0.85, 0.5, 1]) {
    const values = coverValues(variety({ groundCover: fine }), 1)
    assert.equal(values.rings[2], fine)
    for (const focal of [FOCAL, 3 * FOCAL]) {
      const d0 = ringRadiusAt(values, focal)
      for (const facing of [0.05, 0.3, 0.9])
        for (const w of [1, 0.6, 0.2]) {
          const cot = viewCotangent(facing)
          const coverAt = (d: number) =>
            coveredSurface(
              { colour: [0.3, 0.2, 0.1], roughness: 0.9 },
              [{ values, w }],
              d,
              facing,
              focal,
            ).cover
          for (const d of [5, 20, d0 / 2, 30, 45, d0, 60, 80, 99.99, 100, 150]) {
            const missing = missingDepth(values, w, d, cot, focal)
            const expected = 1 - Math.max(1 - fine * w, 1e-6) * Math.exp(-missing)
            assert.ok(near(coverAt(d), expected, 1e-12), `${fine}, ${d} m, w ${w}: ${coverAt(d)}`)
          }
          // Near the eye, every blade drawn: the fine grass's share of the layer alone.
          assert.ok(near(coverAt(5), Math.min(fine * w, 1 - 1e-6), 1e-12), `near the eye, w ${w}`)
          // No edge at the rings nor at the fade.
          for (const d of [d0 / 2, d0, 2 * d0, values.reach[1], values.reach[2]])
            assert.ok(near(coverAt(d - 1e-6), coverAt(d + 1e-6), 1e-5), `edge at ${d} m`)
          // Past the end, no blade drawn: the fine grass and the whole canopy over it.
          const whole = values.reach[0] * cot * w
          assert.ok(near(coverAt(150), 1 - Math.max(1 - fine * w, 1e-6) * Math.exp(-whole), 1e-12))
        }
    }
  }
  assert.equal(variety().groundCover, 0.85, 'the default')
})

test('the cover is one canopy’s colour with the blades drawn over it, who read it at their root', () => {
  const thin = coverValues(variety({ density: 900 }, { tipColor: [0.3, 0.35, 0.1] }), 1)
  const kinds = [variety(), variety({ density: 900 }, { tipColor: [0.3, 0.35, 0.1] })]
  const laidOf = (w: number) => [
    { values: DEFAULT_VALUES, w },
    { values: thin, w },
  ]
  for (const w of [1, 0.5, 0.15])
    for (const d of [40, 80, 140]) {
      const ground = [0.3, 0.2, 0.1]
      const cot = viewCotangent(0.2)
      const seen = coveredSurface({ colour: ground, roughness: 0.9 }, laidOf(w), d, 0.2, FOCAL)
      // The blades' mean colour over the covered ground, each variety by its share of the depth:
      // the canopy not drawn shaded as the blades at `COVER_HEIGHT`, the fine grass by its own
      // depth (`fineLit`), the colour unshaded the blades' over the same ground.
      const parts = laidOf(w).map(({ values }) => {
        const missing = missingDepth(values, w, d, cot, FOCAL),
          fine = fineDepth(values, w)
        return { depth: missing + fine, missing, fine: fineLit(values, w, fine), values }
      })
      const depth = parts[0]!.depth + parts[1]!.depth
      const mean = [0, 1, 2].map(
        (k) =>
          kinds.reduce((sum, blades, v) => {
            const { missing, fine, values } = parts[v]!
            const shade = coverShade(values, w),
              shaded = bladeMean(blades, seen.colour, w)[k]!
            return sum + missing * shaded + (fine * shaded) / shade
          }, 0) / depth,
      )
      for (let k = 0; k < 3; k++)
        assert.ok(
          near(seen.colour[k], ground[k]! + (mean[k]! - ground[k]!) * seen.cover, 1e-12),
          `w ${w}, ${d} m: ${seen.colour} is the canopy's over itself`,
        )
    }
})

test('the cover follows the world density, the weights grown at and its own share', () => {
  const blades = variety({ allowedDensityRange: [0.2, 0.8] })
  const half = coverValues(blades, 0.5),
    whole = coverValues(blades, 1)
  // Half the blades drawn near the eye: the cover lays the other half.
  assert.ok(near(missingDepth(half, 0.8, 5, 1, FOCAL), whole.reach[0] * 0.4))
  assert.equal(missingDepth(whole, 0.8, 5, 1, FOCAL), 0, 'all drawn: nothing laid')
  assert.equal(missingDepth(whole, 0.1, 150, 1, FOCAL), 0, 'under the weights it grows at')
  assert.equal(missingDepth(whole, 0.2, 150, 1, FOCAL), 0, 'the least weight excluded, as sown')
  assert.ok(missingDepth(whole, 0.8, 150, 1, FOCAL) > 0, 'the most included')
  assert.equal(missingDepth(whole, 0.9, 150, 1, FOCAL), 0, 'over them')
  assert.equal(fineDepth(whole, 0.1), 0, 'no fine grass where it grows not')
  assert.ok(fineDepth(whole, 0.5) > 0, 'its fine grass where it grows')
  const fixed = coverValues(variety({ enableDensityScaling: false }), 0.5)
  assert.equal(fixed.grow[0], 1, 'a variety that does not scale draws all its blades')
  assert.equal(coverValues(variety({ groundCover: 0 }), 1).reach[0], whole.reach[0], 'the canopy')
  assert.equal(coverValues(variety({ groundCover: 0.5 }), 1).rings[2], 0.5, 'the fine grass')
})

test('a height layer shortens the blades, not the canopy: the cover lays what they no longer hold', () => {
  // The site's meadow: 0.3 to 0.8 m, 20 000 blades per 100 m², its lawn mown to a tenth.
  const values = coverValues(
    variety({ density: 20000 }, { height: [0.3, 0.8], heightLayer: 'rock' }),
    1,
  )
  const ground = { colour: [0.3, 0.2, 0.1], roughness: 0.9 }
  for (const focal of [FOCAL, 3 * FOCAL]) {
    const d0 = ringRadiusAt(values, focal)
    for (const facing of [0.05, 0.3, 0.9])
      for (const w of [1, 0.6, 0.2])
        for (const h of [1, 0.5, 0.1, 0]) {
          const cot = viewCotangent(facing),
            whole = values.reach[0] * cot * w
          const at = (d: number, tall: number) => {
            const drawn = values.reach[0] * cot * tall * drawnShare(values, w, d, focal)
            const { cover } = coveredSurface(ground, [{ values, w, h: tall }], d, facing, focal)
            return { drawn, cover, left: Math.exp(-drawn) * (1 - cover) }
          }
          for (const d of [
            2,
            5,
            20,
            d0 / 2,
            d0,
            2 * d0,
            values.reach[1],
            90,
            values.reach[2],
            150,
          ]) {
            const { drawn, left } = at(d, h)
            const missing = missingDepth(values, w, d, cot, focal, h)
            assert.ok(near(drawn + missing, whole, 1e-12), `h ${h}, ${d} m: ${drawn} + ${missing}`)
            // The ground the short blades and the cover leave seen is the uncut meadow's: a lawn
            // as closed as the grass it was mown from, at every distance.
            assert.ok(near(left, at(d, 1).left, 1e-12), `h ${h}, ${d} m, w ${w}: ${left}`)
          }
          for (const d of [d0 / 2, d0, 2 * d0, values.reach[1], values.reach[2]])
            assert.ok(near(at(d - 1e-6, h).left, at(d + 1e-6, h).left, 1e-5), `edge at ${d} m`)
        }
  }
  // At 5 m from an eye 1.7 m up, the lawn hides 93 % of the ground, the meadow's share — where
  // the cover laid the fine grass alone, 86 %.
  const facing = 1.7 / 5,
    cot = viewCotangent(facing)
  const lawn = coveredSurface(ground, [{ values, w: 1, h: 0.1 }], 5, facing, FOCAL).cover
  const drawn = values.reach[0] * cot * 0.1 * drawnShare(values, 1, 5, FOCAL)
  assert.ok(1 - Math.exp(-drawn) * (1 - lawn) > 0.93, `${lawn}`)
})

test('a height layer sows no more blades: the lawn draws as many as the meadow, none past it', () => {
  const blades = variety({}, { height: [0.3, 0.8], heightLayer: 'rock' })
  const eye: [number, number, number] = [50_000, 1.7, 50_000]
  const uni = bladeSeedValues(blades, 1, SEED, view(eye), [0, 0])!
  const count = (tall: number) => {
    const ground = meadowAround(eye[0], eye[2], tall)
    let kept = 0
    for (const [x, z, k] of leaves(uni)) if (bladeLevelSeed(uni, ground, x, z, k).kept) kept++
    return kept
  }
  const meadow = count(255)
  assert.ok(meadow > 0)
  for (const tall of [128, 26]) assert.ok(count(tall) <= meadow, `a weight of ${tall} 255ths`)
})

/** A pixel a covered graph is computed at: the terrain's weights there, the page's texture at the
 *  pixel's footprint (`texel`) and `GRAIN_BIAS` levels coarser (`coarse`), the eye, the point, its
 *  normal, the view's focal length. */
type At = {
  weights: number[]
  texel?: number[]
  coarse?: number[]
  eye: number[]
  world: number[]
  normal: number[]
  focal: number
}

/** The value of `pin` in `g` at a pixel: its node computed as the program does, for the kinds a
 *  covered graph holds. */
function evaluate(g: MaterialGraph, pin: Pin, at: At): number[] {
  const node = g.nodes[pin.node]!
  const p = node.props as Record<string, unknown>
  const input = (name: string) => {
    const wired = node.inputs[name]
    if (wired) return evaluate(g, wired, at)
    const constant = p[`const${name[0]!.toUpperCase()}${name.slice(1)}`]
    return constant === undefined ? undefined : [constant as number]
  }
  const each = (f: (...v: number[]) => number, ...args: number[][]) => {
    const width = args.reduce((most, a) => Math.max(most, a.length), 1)
    return Array.from({ length: width }, (_, k) =>
      f(...args.map((a) => (a.length === 1 ? a[0]! : a[k]!))),
    )
  }
  const a = () => input('a')!,
    b = () => input('b')!,
    x = () => input('input') ?? input('x')!
  const toEye = at.eye.map((e, k) => e - at.world[k]!)
  let value: number[]
  switch (node.kind) {
    case 'constant':
      value = [...(p.value as number[])]
      break
    case 'vectorParameter': {
      const held = g.values.get(p.name as string) as number[] | undefined
      value = [...(held ?? (p.value as number[]))]
      break
    }
    case 'scalarParameter': {
      const held = g.values.get(p.name as string) as number | undefined
      value = [held ?? (p.value as number)]
      break
    }
    case 'textureSample':
      // The terrain's weights, read through their parameter; the page's own texture, at its level.
      value = node.inputs.texture
        ? at.weights
        : p.mipMode === 'bias' && p.constMip === GRAIN_BIAS
          ? at.coarse!
          : at.texel!
      break
    case 'cameraPosition':
      value = at.eye
      break
    case 'worldPosition':
      value = at.world
      break
    case 'cameraVector': {
      const l = Math.hypot(...toEye)
      value = toEye.map((v) => v / l)
      break
    }
    case 'viewFocal':
      value = [at.focal]
      break
    case 'vertexNormal':
      value = at.normal
      break
    case 'add':
      value = each((u, v) => u + v, a(), b())
      break
    case 'subtract':
      value = each((u, v) => u - v, a(), b())
      break
    case 'multiply':
      value = each((u, v) => u * v, a(), b())
      break
    case 'divide':
      value = each((u, v) => u / v, a(), b())
      break
    case 'max':
      value = each(Math.max, a(), b())
      break
    case 'min':
      value = each(Math.min, a(), b())
      break
    case 'lerp':
      value = each((u, v, t) => u + (v - u) * t, a(), b(), input('alpha')!)
      break
    case 'length':
      value = [Math.hypot(...x())]
      break
    case 'dot':
      value = [a().reduce((s, v, k) => s + v * b()[k]!, 0)]
      break
    case 'appendVector':
      value = [...a(), ...b()]
      break
    case 'if': {
      const greater = input('aGreaterThanB')!,
        less = input('aLessThanB')!
      value = a()[0]! >= b()[0]! ? greater : less
      break
    }
    default: {
      const unary: Record<string, (v: number) => number> = {
        sqrt: Math.sqrt,
        oneMinus: (v) => 1 - v,
        log2: Math.log2,
        log: Math.log,
        exp2: (v) => 2 ** v,
        exp: Math.exp,
        floor: Math.floor,
        frac: (v) => v - Math.floor(v),
        saturate: (v) => Math.min(Math.max(v, 0), 1),
      }
      const f = unary[node.kind]
      assert.ok(f, `a covered graph holds no ${node.kind}`)
      value = x().map(f)
    }
  }
  const mask = outputMasks(node.kind, node.props)[pin.output] ?? ''
  if (!mask) return value
  return [...mask].map((c) => value['rgba'.indexOf(c)]!)
}

/** The page's graph: two layers blended by `blendLayers`, a roughness of its own. */
function pageGraph() {
  const g = new MaterialGraph('surface')
  const layers = [{ name: 'soil' }, { name: 'grass' }]
  g.output(
    'baseColor',
    blendLayers(g, layers, [g.constant(0.35, 0.25, 0.15), g.constant(0.1, 0.3, 0.05)]),
  )
  g.output('roughness', g.constant(0.9))
  return g
}

const reads = (g: MaterialGraph) => g.nodes.filter((n) => n.kind === 'textureSample').length

test('the covered graph computes the twin’s cover over the page’s own surface, in each view', () => {
  const page = pageGraph()
  const g = coverGraph(page, [1, 1])!
  assert.equal(reads(g), reads(page), 'the weights the page reads, read again by none')
  const program = compileGraph(g, { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours' })
  assert.ok(program.functions.baseColor && program.functions.roughness, 'its program compiles')
  // A layer the page reads no weights of — a mask — is read by the cover itself.
  assert.equal(reads(coverGraph(page, [5])!), reads(page) + 1)
  const thin = coverValues(
    variety({ density: 900 }, { tipColor: [0.3, 0.35, 0.1], transmission: 0.8, opacity: 0.3 }),
    1,
  )
  const laid: CoverValues[] = [DEFAULT_VALUES, thin]
  laid.forEach((values, slot) => {
    for (const part of ['colour', 'reach', 'rings', 'grow', 'light'] as const)
      g.set(coverParameter(slot, part), values[part])
  })
  // One material for every view: each view's own focal length, its own rings.
  for (const focal of [FOCAL, FOCAL / 3, 4 * FOCAL])
    for (const [weights, eye, world] of [
      [
        [0.2, 0.8, 0, 0],
        [0, 1.7, 0],
        [3, 0, 4],
      ],
      [
        [0, 1, 0, 0],
        [0, 1.7, 0],
        [40, 0, 20],
      ],
      [
        [0, 1, 0, 0],
        [0, 25, 0],
        [5, 0, 1],
      ],
      [
        [0.5, 0.5, 0, 0],
        [0, 2, 0],
        [80, 0, 30],
      ],
      [
        [0.7, 0.3, 0, 0],
        [0, 2, 0],
        [55, 0, 10],
      ],
      [
        [0, 1, 0, 0],
        [0, 1.7, 0],
        [130, 0, 0],
      ],
    ]) {
      const at = { weights: weights!, eye: eye!, world: world!, normal: [0, 1, 0], focal }
      const toEye = at.eye.map((e, k) => e - at.world[k]!),
        d = Math.hypot(...toEye)
      const ground = [0.35, 0.25, 0.15].map(
        (soil, k) => soil * weights![0]! + [0.1, 0.3, 0.05][k]! * weights![1]!,
      )
      const twin = coveredSurface(
        { colour: ground, roughness: 0.9 },
        laid.map((values) => ({ values, w: weights![1]! })),
        d,
        toEye[1]! / d,
        focal,
      )
      const colour = evaluate(g, g.outputs.baseColor!, at),
        rough = evaluate(g, g.outputs.roughness!, at)
      for (let k = 0; k < 3; k++)
        assert.ok(near(colour[k]!, twin.colour[k], 1e-9), `${d} m: ${colour} ≠ ${twin.colour}`)
      assert.ok(near(rough[0]!, twin.roughness, 1e-9), `${d} m roughness`)
      // The canopy's light: its model, and its share, transmission and opacity as the twin's.
      assert.deepEqual(evaluate(g, g.outputs.shadingModel!, at), [CANOPY_SHADING_MODEL])
      const sheet = evaluate(g, g.outputs.subsurfaceColor!, at)
      const want = [twin.cover, twin.transmission, twin.opacity]
      for (let k = 0; k < 3; k++)
        assert.ok(near(sheet[k]!, want[k]!, 1e-9), `${d} m sheet: ${sheet} ≠ ${want}`)
      // Two varieties of their own light: each weighs by its depth, within the two.
      assert.ok(twin.transmission > 0.5 && twin.transmission < 0.8, `${twin.transmission}`)
      assert.ok(twin.opacity > 0.3 && twin.opacity < 0.6, `${twin.opacity}`)
      // The fine grass covers its share of the layer at every distance.
      assert.ok(twin.cover > 0, `${d} m covers, focal ${focal}`)
    }
})

test('the covered graph shortens the blades drawn by their height layer’s weight, as its twin', () => {
  const page = pageGraph()
  // The height layer read with the page's weights; one of another four read by the cover.
  const g = coverGraph(page, [1], false, [2])!
  assert.equal(reads(g), reads(page))
  assert.equal(reads(coverGraph(page, [1], false, [5])!), reads(page) + 1)
  const values = coverValues(variety({ density: 20000 }, { heightLayer: 'rock' }), 1)
  for (const part of ['colour', 'reach', 'rings', 'grow', 'light'] as const)
    g.set(coverParameter(0, part), values[part])
  for (const h of [1, 0.5, 0.1, 0])
    for (const world of [
      [3, 0, 4],
      [20, 0, 9],
      [130, 0, 0],
    ]) {
      const at = { weights: [0, 1, h, 0], eye: [0, 1.7, 0], world, normal: [0, 1, 0], focal: FOCAL }
      const toEye = at.eye.map((e, k) => e - world[k]!),
        d = Math.hypot(...toEye)
      const twin = coveredSurface(
        { colour: [0.1, 0.3, 0.05], roughness: 0.9 },
        [{ values, w: 1, h }],
        d,
        toEye[1]! / d,
        FOCAL,
      )
      const colour = evaluate(g, g.outputs.baseColor!, at)
      for (let k = 0; k < 3; k++)
        assert.ok(near(colour[k]!, twin.colour[k], 1e-9), `h ${h}, ${d} m: ${colour}`)
    }
})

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
      const contrast = (Math.max(...lums) - Math.min(...lums)) / y(plain.colour)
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

/** A world that runs its steps when asked, and counts what asks it to draw again. */
function standIn() {
  const steps: (() => void)[] = []
  let asked = 0
  const world = {
    beforeFrame: (step: () => void) => (
      steps.push(step),
      () => void steps.splice(steps.indexOf(step), 1)
    ),
    invalidate: () => void asked++,
  } as unknown as World
  return {
    world,
    steps,
    asked: () => asked,
    /** An image: its steps, then the terrain's dressing (`followCover`, its frame). */
    image(state: TerrainState) {
      for (const step of [...steps]) step()
      followCover(state)
    },
  }
}

/** A terrain's state wearing `material`, and a variety of blades on its layer 1. */
function covered(material: Material) {
  const state = terrainState(hillsTerrain(), {} as Object3D, material, () => undefined)
  const entry = { layer: 1, variety: variety() } as GrassBladesEntry
  return { state, entry }
}

test('with no blades nothing is covered: the page’s material is worn, its graph untouched', () => {
  const page = pageGraph()
  const g = coverGraph(page, [])!
  const at = {
    weights: [0.3, 0.7, 0, 0],
    eye: [0, 1.7, 0],
    world: [3, 0, 4],
    normal: [0, 1, 0],
    focal: FOCAL,
  }
  const plain = evaluate(page, page.outputs.baseColor!, at)
  assert.deepEqual(evaluate(g, g.outputs.baseColor!, at), plain)
  // A slot whose values are not written yet covers nothing.
  const unwritten = coverGraph(page, [1])!
  assert.deepEqual(evaluate(unwritten, unwritten.outputs.baseColor!, at), plain)
  assert.equal(coverGraph(new MaterialGraph('surface'), [1]), undefined, 'no base colour, no cover')

  const material = new Material('meshStandard')
  material.graph = page
  const { state, entry } = covered(material)
  const { world, steps, image } = standIn()
  assert.equal(state.worn, material)
  holdGroundCover(world, state, undefined, [])()
  assert.equal(state.worn, material, 'no variety of blades: the page’s material itself')
  assert.equal(state.cover, null)
  const release = holdGroundCover(world, state, undefined, [entry])
  image(state)
  assert.notEqual(state.worn, material)
  assert.ok(state.worn.graph!.nodes.length > page.nodes.length, 'the copy covers')
  assert.equal(page.nodes.length, pageGraph().nodes.length, 'the page’s graph untouched')
  assert.deepEqual(state.worn.graph!.values.get(coverParameter(0, 'rings')), [
    ...coverValues(entry.variety, 1).rings,
  ])
  release()
  image(state)
  assert.equal(state.worn, material, 'the blades gone: the page’s material again')
  assert.equal(state.cover, null)
  assert.equal(steps.length, 0, 'no image followed')
})

test('the copy follows the page in place: a colour, a number, a texture told, a graph value', () => {
  const texture = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
  const g = pageGraph()
  g.output('roughness', g.scalarParameter('rough', 0.9))
  const material = new Material('meshStandard', { map: texture })
  material.graph = g
  const { state, entry } = covered(material)
  const { world, image, asked } = standIn()
  holdGroundCover(world, state, undefined, [entry])
  image(state)
  const copy = state.worn
  const told = asked()
  material.color.setRGB(0.25, 0.5, 0.75)
  assert.ok(asked() > told, 'a change of the page draws the world again')
  material.metalness = 0.5
  texture.needsUpdate = true
  g.set('rough', 0.4)
  image(state)
  assert.equal(state.worn, copy, 'no copy made again, no program compiled again')
  assert.deepEqual(copy.color.toArray(), [0.25, 0.5, 0.75])
  assert.equal(copy.metalness, 0.5)
  assert.equal(copy.map, texture, 'the texture shared, told by itself')
  assert.equal(copy.graph!.values.get('rough'), 0.4)
  // Another texture, another program: the copy made again.
  material.map = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
  image(state)
  image(state)
  assert.notEqual(state.worn, copy)
  assert.equal(state.worn.map, material.map)
})

test('a graph the page wears after its blades grow is covered', () => {
  // Tinted by its vertices, which no graph of its fields reads: not covered.
  const material = new Material('meshStandard', { vertexColors: true })
  const { state, entry } = covered(material)
  const { world, image } = standIn()
  holdGroundCover(world, state, undefined, [entry])
  image(state)
  assert.equal(state.worn, material, 'no graph, none of its fields: nothing to cover')
  assert.equal(entry.covered, false, 'and no fine grass to lay')
  material.graph = pageGraph()
  image(state)
  image(state)
  assert.notEqual(state.worn, material, 'its graph covered')
  assert.ok(state.worn.graph!.nodes.length > material.graph.nodes.length)
})

test('a variety given another height layer dresses the terrain again, its graph reading it', () => {
  const material = new Material('meshStandard')
  material.graph = pageGraph()
  const { state, entry } = covered(material)
  const { world, image } = standIn()
  holdGroundCover(world, state, undefined, [entry])
  image(state)
  const copy = state.worn
  entry.variety = variety({ density: 900 })
  image(state)
  image(state)
  assert.equal(state.worn, copy, 'another density: written in place')
  entry.variety = variety({ density: 900 }, { heightLayer: 'rock' })
  image(state)
  image(state)
  assert.notEqual(state.worn, copy, 'another height layer: another graph')
  const made = state.worn
  entry.variety = variety({ density: 2500 }, { heightLayer: 'rock' })
  image(state)
  image(state)
  assert.equal(state.worn, made, 'the same height layer: in place')
})

test('a plain material is covered as the graph of its fields, the same where no grass grows', () => {
  const material = materials.meshStandard({
    color: '#6b5a45',
    roughness: 0.95,
    metalness: 0.1,
    emissive: '#102030',
    emissiveIntensity: 2,
  })
  const { state, entry } = covered(material)
  const { world, image } = standIn()
  const release = holdGroundCover(world, state, undefined, [entry])
  image(state)
  const copy = state.worn
  assert.notEqual(copy, material, 'covered')
  assert.equal(material.graph, undefined, 'the page left plain')
  assert.equal(entry.covered, true, 'its fine grass there to lay')
  const g = copy.graph!
  const at = (w: number) => ({
    weights: [0, w, 0, 0],
    eye: [0, 1.7, 0],
    world: [3, 0, 4],
    normal: [0, 1, 0],
    focal: FOCAL,
  })
  const read = (name: GraphOutput, w = 0) => evaluate(g, g.outputs[name]!, at(w))
  // Where no grass grows, its fields, exactly.
  const { color: c, emissive: e } = material
  assert.deepEqual(read('baseColor'), [c.r, c.g, c.b])
  assert.deepEqual(read('roughness'), [0.95])
  assert.deepEqual(read('metallic'), [0.1])
  assert.deepEqual(read('emissive'), [2 * e.r, 2 * e.g, 2 * e.b])
  // Where it grows, covered as a page with a graph is.
  assert.notDeepEqual(read('baseColor', 1), [c.r, c.g, c.b])
  // Its fields followed in place.
  material.color.setRGB(0.3, 0.2, 0.1)
  material.roughness = 0.6
  image(state)
  image(state)
  assert.equal(state.worn, copy, 'no copy made again')
  assert.deepEqual(read('baseColor'), [0.3, 0.2, 0.1])
  assert.deepEqual(read('roughness'), [0.6])
  release()
  image(state)
  assert.equal(state.worn, material)
  assert.equal(entry.covered, false)
})

test('a plain material’s map is read at its own coordinate set; a field no graph of its fields reads leaves it bare', () => {
  const map = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
  map.channel = 1
  const material = materials.meshStandard({ map })
  const { state, entry } = covered(material)
  const { world, image } = standIn()
  holdGroundCover(world, state, undefined, [entry])
  image(state)
  const g = state.worn.graph!
  const sample = g.nodes.find((n) => n.kind === 'textureSample' && g.textures.get(n.id) === map)
  assert.ok(sample, 'its map sampled')
  assert.equal((sample.props as { constCoordinate: number }).constCoordinate, 1)
  for (const fields of [
    { normalMap: map },
    { aoMap: map },
    { vertexColors: true },
    { transparent: true, opacity: 0.5 },
    { alphaTest: 0.5 },
    { ior: 1.8 },
    { specularIntensity: 0.5 },
  ]) {
    const bare = materials.meshPhysical(fields)
    const held = covered(bare)
    holdGroundCover(world, held.state, undefined, [held.entry])
    image(held.state)
    assert.equal(held.state.worn, bare, `${Object.keys(fields)} left bare`)
    assert.equal(held.entry.covered, false)
  }
  const lambert = materials.meshLambert({})
  const held = covered(lambert)
  holdGroundCover(world, held.state, undefined, [held.entry])
  image(held.state)
  assert.equal(held.state.worn, lambert, 'another surface model, left bare')
})

test('a plain material’s field that holds nothing holds nothing in its copy, followed in place', () => {
  const map = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
  const material = materials.meshStandard({ map, emissiveMap: null })
  const { state, entry } = covered(material)
  const { world, image } = standIn()
  holdGroundCover(world, state, undefined, [entry])
  image(state)
  // Its map taken away: the copy made again, without it.
  material.map = null
  image(state)
  image(state)
  const copy = state.worn
  assert.notEqual(copy, material, 'covered')
  for (const [key, value] of materialParameters(copy))
    if (key !== 'graph') assert.notEqual(value, copy.graph, `${key} holds no graph`)
  assert.equal(copy.map, material.map)
  assert.equal(copy.emissiveMap, material.emissiveMap)
  // A change after it is written in place: no copy made again, no program compiled again.
  material.roughness = 0.5
  image(state)
  image(state)
  assert.equal(state.worn, copy, 'no copy made again')
  assert.equal(copy.roughness, 0.5)
})

test('a plain material’s map read at another coordinate set is read there by its copy', () => {
  const map = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
  const material = materials.meshStandard({ map })
  const { state, entry } = covered(material)
  const { world, image } = standIn()
  holdGroundCover(world, state, undefined, [entry])
  image(state)
  const coordinate = () => {
    const g = state.worn.graph!
    const sample = g.nodes.find((n) => n.kind === 'textureSample' && g.textures.get(n.id) === map)
    return (sample?.props as { constCoordinate: number } | undefined)?.constCoordinate
  }
  assert.equal(coordinate(), 0)
  const copy = state.worn
  map.channel = 1
  image(state)
  image(state)
  assert.notEqual(state.worn, copy, 'the copy made again')
  assert.equal(coordinate(), 1, 'its map read at its new set')
  // Told again at the same set: nothing made again.
  const now = state.worn
  map.needsUpdate = true
  image(state)
  image(state)
  assert.equal(state.worn, now)
})

test('blades that come and go, and a terrain that leaves, leave no listener on the page', () => {
  const field = new Texture({ data: new Uint8Array(4), width: 1, height: 1 }),
    read = new Texture({ data: new Uint8Array(4), width: 1, height: 1 }),
    called = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
  const g = pageGraph()
  // A function of the page's that samples a texture: the copy's own copy of it hears it.
  const fn = materials.function('Speckle')
  fn.output('colour', fn.channel(fn.textureSample(called, { uv: fn.texCoord(0) }), 'rgb'))
  g.output(
    'emissive',
    g.add(g.channel(g.textureSample(read, { uv: g.texCoord(0) }), 'rgb'), g.call(fn).colour!),
  )
  const material = new Material('meshStandard', { map: field })
  material.graph = g
  const { state, entry } = covered(material)
  const { world, image } = standIn()
  const before = [field, read, called, material, fn].map((held) => held._listeners.size)
  for (let cycle = 0; cycle < 5; cycle++) {
    const release = holdGroundCover(world, state, undefined, [entry])
    image(state)
    assert.notEqual(state.worn, material)
    release()
    image(state)
  }
  assert.deepEqual(
    [field, read, called, material, fn].map((held) => held._listeners.size),
    before,
    'as many listeners as before',
  )
  // Gone with its terrain before an image dresses it again: nothing made, nothing held.
  holdGroundCover(world, state, undefined, [entry])
  image(state)
  const release = holdGroundCover(world, state, undefined, [{ ...entry }])
  release()
  releaseTerrain(state)
  assert.equal(state.cover, null)
  assert.equal(state.coverMoved, false, 'no dressing left for a terrain gone')
  assert.equal(state.worn, material)
  assert.deepEqual(
    [field, read, called, material, fn].map((held) => held._listeners.size),
    before,
  )
})

test('a page’s material disposed then worn again is heard as ever', () => {
  const page = new Material('meshStandard')
  page.dispose()
  let told = 0
  page._listeners.subscribe(() => void told++)
  page.color.setRGB(0.1, 0.2, 0.3)
  assert.ok(told > 0, 'its colour written in place repaints its wearers')
})

test('a texture the page no longer holds explains no change: the next is followed', () => {
  const video = new Texture({ data: new Uint8Array(4), width: 1, height: 1 }),
    other = new Texture({ data: new Uint8Array(4), width: 1, height: 1 })
  // (a) a video its graph read, replaced by another texture.
  const g = pageGraph()
  g.output(
    'emissive',
    g.channel(
      g.textureSample(undefined, { texture: g.textureParameter('tex', other), uv: g.texCoord(0) }),
      'rgb',
    ),
  )
  // The video a value of the graph, over the parameter's own texture: let go once replaced.
  g.set('tex', video)
  const read = new Material('meshStandard')
  read.graph = g
  const a = covered(read)
  const first = standIn()
  holdGroundCover(first.world, a.state, undefined, [a.entry])
  first.image(a.state)
  g.set('tex', other)
  first.image(a.state)
  for (let k = 0; k < 3; k++) {
    video.needsUpdate = true
    if (k === 2) read.roughness = 0.25
    first.image(a.state)
  }
  assert.equal(a.state.worn.roughness, 0.25, 'the page’s roughness followed')
  // (b) a video in a field taken away.
  const before = video._listeners.size
  const field = new Material('meshStandard', { map: video })
  field.graph = pageGraph()
  const b = covered(field)
  const second = standIn()
  holdGroundCover(second.world, b.state, undefined, [b.entry])
  second.image(b.state)
  field.map = null
  video.needsUpdate = true
  second.image(b.state)
  second.image(b.state)
  assert.equal(b.state.worn.map, null, 'the copy holds the map no more')
  assert.equal(video._listeners.size, before, 'and nothing of the cover hears the video')
  for (let k = 0; k < 3; k++) {
    video.needsUpdate = true
    if (k === 2) field.metalness = 0.75
    second.image(b.state)
  }
  assert.equal(b.state.worn.metalness, 0.75, 'and follows the page after')
})

test('the fine grass is seen as a canopy of its depth, shaded by the blades’ own law', () => {
  for (const blades of [variety(), variety({ density: 40000 }, { height: [0.5, 0.9] })])
    for (const fine of [0.3, 0.85, 1])
      for (const w of [1, 0.5]) {
        const values = coverValues(blades, 1)
        values.rings[2] = fine
        const mu = fineDepth(values, w)
        // What is seen from above at the depth τ, `e^−τ dτ`, shaded as a blade's root under the
        // blades' canopy and the fine grass above it (`bladeOcclusion`), summed by Simpson's rule.
        const steps = 20000,
          h = mu / steps
        let sum = 0
        for (let i = 0; i <= steps; i++) {
          const tau = i * h,
            weight = i === 0 || i === steps ? 1 : i % 2 ? 4 : 2
          const shade = bladeOcclusion({ leafArea: bladeLeafArea(blades) * w + tau }, 0)
          sum += weight * Math.exp(-tau) * shade
        }
        const mean = (sum * h) / 3 / (1 - Math.exp(-mu))
        assert.ok(
          near(fineLit(values, w, mu) / mu, mean, 1e-6),
          `L ${bladeLeafArea(blades)}, g ${fine}, w ${w}: ${fineLit(values, w, mu) / mu} ≠ ${mean}`,
        )
      }
  // None where it has no depth: the cover of before, bit for bit.
  assert.equal(fineLit(DEFAULT_VALUES, 1, 0), 0)
})

test('near the eye the fine grass reads darker than the blades over it, as their shaded foot does', () => {
  const blades = variety()
  const values = coverValues(blades, 1)
  const luminance = (c: readonly number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
  for (const w of [1, 0.6]) {
    const ground = [0.3, 0.2, 0.1]
    const seen = coveredSurface({ colour: ground, roughness: 0.9 }, [{ values, w }], 5, 0.3, FOCAL)
    // The fine grass alone near the eye, every blade drawn: its colour the blades' mean at
    // `COVER_HEIGHT`, seen through its own depth.
    const under = seen.colour.map((c, k) => (c - ground[k]! * (1 - seen.cover)) / seen.cover)
    // The blades over it, their colour along their height over the ground they stand on, each
    // shaded by their canopy at its height.
    let mean = 0
    for (let i = 0; i < 100; i++)
      mean += luminance(bladeMean(blades, seen.colour, w, (i + 0.5) / 100))
    mean /= 100
    const ratio = luminance(under) / mean
    assert.ok(ratio <= 1 && ratio > 0.5, `w ${w}: the fine grass ${ratio} of the blades`)
  }
})

test('a page that picks its own shading model or thin sheet keeps them: its cover is lit as a level ground', () => {
  for (const output of ['shadingModel', 'subsurfaceColor'] as const) {
    const page = pageGraph()
    const own = output === 'shadingModel' ? page.constant(1) : page.constant(0.2, 0.3, 0.1)
    page.output(output, own)
    const g = coverGraph(page, [1])!
    assert.deepEqual(g.outputs[output], page.outputs[output], `its own ${output}`)
    assert.equal(
      output === 'shadingModel' ? g.outputs.subsurfaceColor : g.outputs.shadingModel,
      undefined,
      'no canopy laid beside it',
    )
  }
  // A page of neither lays the canopy.
  const g = coverGraph(pageGraph(), [1])!
  assert.ok(g.outputs.shadingModel && g.outputs.subsurfaceColor)
})

test('the canopy a terrain’s material wears is lit as one by its surface, whatever model it names or not', () => {
  /** What the resolve of the surface the terrain wears does of its graph's model (`shadeGraph`),
   *  the surface declared as the session declares it (`hostSurface`). */
  const resolved = (state: TerrainState) => {
    const surface = hostSurface(state.worn)
    const program = programOf(surface)
    assert.ok(isProgram(program), 'the covered graph compiles')
    return { surface, model: shadeGraph(program.compiled).model }
  }
  const lays = `mgModel==${CANOPY_SHADING_MODEL}`
  for (const shadingModel of [undefined, 'fromMaterialExpression'] as const) {
    const material = new Material('meshStandard', shadingModel ? { shadingModel } : {})
    material.graph = pageGraph()
    const { state, entry } = covered(material)
    const { world, image } = standIn()
    holdGroundCover(world, state, undefined, [entry])
    image(state)
    const { surface, model } = resolved(state)
    assert.equal(surface.modelFromGraph, true, `${shadingModel}: its graph picks the model`)
    assert.ok(model.includes(lays), `${shadingModel}: the canopy lit as the far blades`)
  }
  // A material that names its model keeps it: no canopy, nor a thin sheet read from its values.
  const material = new Material('meshStandard', { shadingModel: 'defaultLit' })
  material.graph = pageGraph()
  const { state, entry } = covered(material)
  const { world, image } = standIn()
  holdGroundCover(world, state, undefined, [entry])
  image(state)
  assert.equal(state.worn.graph!.outputs.shadingModel, undefined)
  assert.equal(state.worn.graph!.outputs.subsurfaceColor, undefined)
  assert.equal(resolved(state).surface.modelFromGraph, false)
  // Naming none afterwards lays it: the copy made again.
  material.shadingModel = undefined
  image(state)
  image(state)
  assert.ok(resolved(state).model.includes(lays), 'named none since: the canopy laid')
})
