// Which pixels and lobes the reflections trace: the roughness bars, the clear coat, the roughness the rays take and the tile jitter of a block.
import test from 'node:test'
import assert from 'node:assert/strict'
import { reflectionTraceShader } from './trace/trace.ts'
import { SUBSURFACE_FLAG } from '../../materials/surface/subsurface.ts'
import { PIXEL_MODEL, PIXEL_MODEL_SHIFT } from '../../materials/surface/pixelModel.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import {
  REFLECTION_PIXEL_TRACES_WGSL,
  REFLECTION_REACH_WGSL,
} from '../../lighting/reflections/reach.ts'
import { REFLECTION_SURFACES_WGSL } from '../../lighting/reflections/surfacesWgsl.ts'
import { REFLECTION_TOP_LOBE_WGSL } from '../../lighting/reflections/weight.ts'
import { PHYSICAL_SURFACE_FLAG } from '../../materials/surface/physicalLobes.ts'

/** The shipped `reflectionTraceShare` run with a roughness bar of 0.4 for a lobe, 0.2 for a foliage pixel's (`reach.z`), a band of 0.1. */
const traceShare = shaderRun<{ reflectionTraceShare: (alpha: number, flags: number) => number }>(
  wgslModule(REFLECTION_REACH_WGSL),
  ['reflectionTraceShare'],
  { reflectionView: { lobe: [0.4, 0.1, 0, 0], reach: [0, 0, 0.2, 0] } },
).reflectionTraceShare
const subsurfaceModelFlags = PIXEL_MODEL.subsurface << PIXEL_MODEL_SHIFT

test('a lobe traces up to its pixel’s bar: the foliage bar for the thin transmission’s models, the other for the rest', () => {
  const share = (rough: number, flags: number) => traceShare(rough * rough, flags)
  // Roughness 0.35 is within the lobe's band (half) and past the foliage bar; 0.15 is within the foliage band (half) and whole for a plain pixel.
  for (const [route, flags] of [
    ['the thin transmission’s flag', SUBSURFACE_FLAG],
    ['the subsurface pixel model', subsurfaceModelFlags],
  ] as const) {
    assert.ok(Math.abs(share(0.15, flags) - 0.5) < 1e-6, `${route}: half the band under 0.2`)
    assert.equal(share(0.35, flags), 0, `${route}: nothing past 0.2, whatever the lobe’s bar`)
  }
  assert.equal(share(0.15, 0), 1, 'a plain pixel: whole under 0.3')
  assert.ok(Math.abs(share(0.35, 0) - 0.5) < 1e-6, 'a plain pixel: half the band under 0.4')
  assert.equal(share(0.45, 0), 0, 'a plain pixel: nothing past 0.4')
  assert.ok(
    Math.abs(share(0.35, PIXEL_MODEL.skin << PIXEL_MODEL_SHIFT) - 0.5) < 1e-6,
    'a model beside the subsurface one keeps the lobe’s bar',
  )
})

test('a trace kernel asks each pixel whether it traces, then the share of each lobe', () => {
  const program = reflectionTraceShader(false)
  for (const call of [
    'own.flags)',
    ',flags)>0.0',
    'if(!reflectionPixelTraces(coord,flags)){return vec4u(0u);}',
  ])
    assert.ok(program.includes(call), call)
})

test('a pixel that carries a clear coat always traces, whatever its roughness; any other traces under its bar alone, a foliage pixel’s its own', () => {
  const traces = (coated: boolean, rough: number) =>
    shaderRun<{ reflectionPixelTraces: (coord: number[], flags: number) => boolean }>(
      wgslModule(REFLECTION_PIXEL_TRACES_WGSL),
      ['reflectionPixelTraces'],
      {
        surfaceCoatedAt: () => coated,
        surfaceNormalAt: () => [0, 0, 1, rough],
        reflectionView: { lobe: [0.4, 0.1, 0, 0], reach: [0, 0, 0.2, 0] },
        lobeAlpha: (r: number) => r * r,
      },
    ).reflectionPixelTraces
  assert.equal(traces(true, 0.9)([0, 0], 0), true, 'a coated pixel past the bar')
  assert.equal(traces(false, 0.9)([0, 0], 0), false, 'an uncoated one past the bar')
  assert.equal(traces(false, 0.2)([0, 0], 0), true, 'an uncoated one under it')
  assert.equal(traces(false, 0.3)([0, 0], 0), true, 'a plain pixel under 0.4')
  assert.equal(traces(false, 0.3)([0, 0], SUBSURFACE_FLAG), false, 'a foliage one past its 0.2')
  assert.equal(traces(false, 0.3)([0, 0], subsurfaceModelFlags), false, 'the subsurface model too')
})

test('the lobe a pixel traces has its roughness biased toward a mirror for the rays, and as the material gives it for the accumulation', () => {
  const lobes = (coated: boolean, bias: number) =>
    shaderRun<{
      surfaceTopRawAt: (coord: number[], flags: number) => number[]
      surfaceTopAt: (coord: number[], flags: number) => number[]
    }>(wgslModule(REFLECTION_SURFACES_WGSL), ['surfaceTopRawAt', 'surfaceTopAt'], {
      reflectionView: { lobe: [0.4, 0.1, 0, bias] },
      surfaceNormalAt: () => [0, 0, 2, 0.1],
      surfaceLobesAt: () => [0, 0, 1, 0],
      packedCoat: (w: number[]) => [coated && w[2] ? 1 : 0, 0.05],
      lobeOctDecode: () => [1, 0, 0],
    })
  const flags = PHYSICAL_SURFACE_FLAG
  // A smoothstep up to the bias: roughness 0.1 under a bias of 0.2 gives 0.1 · 0.25 · 2 = 0.05; the coat's 0.05 gives 0.05 · 0.0625 · 2.5.
  const plain = lobes(false, 0.2)
  assert.deepEqual(plain.surfaceTopRawAt([0, 0], flags), [0, 0, 1, 0.1])
  const biased = plain.surfaceTopAt([0, 0], flags)
  assert.ok(Math.abs(biased[3] - 0.1 * 0.25 * (3 - 2 * 0.5)) < 1e-6)
  assert.deepEqual(biased.slice(0, 3), [0, 0, 1])
  const coat = lobes(true, 0.2)
  assert.deepEqual(coat.surfaceTopRawAt([0, 0], flags), [1, 0, 0, 0.05])
  assert.ok(Math.abs(coat.surfaceTopAt([0, 0], flags)[3] - 0.05 * 0.0625 * (3 - 2 * 0.25)) < 1e-6)
  assert.equal(lobes(false, 0).surfaceTopAt([0, 0], flags)[3], 0.1, 'no bias, no change')
  // A pixel whose flags carry no physical lobes reads none: the coat of a stale texel is not traced.
  assert.deepEqual(coat.surfaceTopRawAt([0, 0], 0), [0, 0, 1, 0.1], 'no physical flag, no coat')
})

test('a lobe under the smooth bias keeps its shape: a round one stays round, a skewed one stretched by the material’s strength', () => {
  const top = (state: object, rough: number) =>
    shaderRun<{
      reflectionTopLobe: (rough: number) => { lobe: number[]; across: number; coated: boolean }
    }>(wgslModule(REFLECTION_TOP_LOBE_WGSL), ['reflectionTopLobe'], {
      lobes: state,
    }).reflectionTopLobe(rough)
  const near = (a: number, b: number, what: string) =>
    assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a}, not ${b}`)
  // The pixel's lobes carry its raw width 0.0025 (roughness 0.05); the rays' roughness is biased to 0.025, whose width is 0.000625.
  const round = top(
    { on: true, coat: 0, skewed: false, T: [0, 0, 0], at: 0.0025, ab: 0.0025 },
    0.025,
  )
  assert.deepEqual(round.lobe.slice(0, 3), [0, 0, 0])
  near(round.lobe[3]!, 0.000625, 'round, along')
  near(round.across, 0.000625, 'round, across')
  assert.equal(round.coated, false)
  // Strength 0.5, raw widths 0.0075 and 0.0025 at a width of 0.005: read at the width 0.0025, 0.00375 and 0.00125; at its own, as they were.
  const skewed = { on: true, coat: 0, skewed: true, T: [1, 0, 0], at: 0.0075, ab: 0.0025 }
  const narrowed = top(skewed, 0.05)
  assert.deepEqual(narrowed.lobe.slice(0, 3), [1, 0, 0])
  near(narrowed.lobe[3]!, 0.00375, 'skewed, along')
  near(narrowed.across, 0.00125, 'skewed, across')
  const own = top(skewed, Math.sqrt(0.005))
  near(own.lobe[3]!, 0.0075, 'no bias, along')
  near(own.across, 0.0025, 'no bias, across')
  // The coat's lobe reads the coat's roughness, whatever it is asked at.
  const coat = top(
    { on: true, coat: 1, coatRough: 0.1, skewed: false, T: [0, 0, 0], at: 0.25, ab: 0.25 },
    0.5,
  )
  near(coat.lobe[3]!, 0.01, 'coat')
  assert.equal(coat.coated, true)
})

test('the tile jitter of a block turns with the frame index itself, the period of the ray directions (the turn) leaving it alone', () => {
  const jitter = (block: number[], g: number[], frame: number) =>
    shaderRun<{ reflectionJitter: (g: number[]) => number[] }>(
      wgslModule(REFLECTION_SURFACES_WGSL),
      ['reflectionJitter'],
      { reflectionBlock: () => block, reflectionView: { temporal: [0, 0, frame, 0] } },
    ).reflectionJitter(g)
  // Four rooks over four frames in a block of 2 × 2, the turn held at 0 throughout.
  const rooks = [0, 1, 2, 3, 4].map((frame) => jitter([2, 2], [0, 0], frame))
  assert.deepEqual(rooks, [
    [0, 1],
    [0, 0],
    [1, 1],
    [1, 0],
    [0, 1],
  ])
  // A checkerboard block (2 × 1): the column alternates with the frame and the row.
  assert.deepEqual(
    [0, 1, 2, 3].map((frame) => jitter([2, 1], [0, 0], frame)[0]),
    [0, 1, 0, 1],
  )
  assert.deepEqual(
    [0, 1].map((frame) => jitter([2, 1], [0, 1], frame)[0]),
    [1, 0],
  )
  // A block of one pixel across has none.
  assert.deepEqual(jitter([1, 1], [3, 3], 5), [0, 0])
})
