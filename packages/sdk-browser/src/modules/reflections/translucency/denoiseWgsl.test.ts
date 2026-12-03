// The traced translucency's denoising (`denoiseWgsl.ts`): the three programs assemble, each group binds each binding once within the
// stage limits; the spatial filter (`rttSpatial`) and the history's store (`rttStored`) run in JavaScript by `shaderRun` on the
// shipped text.
import test from 'node:test'
import assert from 'node:assert/strict'
import { assertProgramAssembles } from '../../../gpu/core/wgslNames.fixture.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import {
  RTT_PASS_ENTRIES,
  RTT_RESOLVE_ENTRY,
  RTT_SPATIAL_ENTRY,
  RTT_TEMPORAL_ENTRY,
  tracedTranslucencyDenoiseProgram,
} from './denoiseWgsl.ts'

const passes = [RTT_RESOLVE_ENTRY, RTT_TEMPORAL_ENTRY, RTT_SPATIAL_ENTRY] as const
const code = (entry: (typeof passes)[number]) => tracedTranslucencyDenoiseProgram(entry)

test('each pass assembles and its own text holds no backtick', () => {
  for (const entry of passes) {
    const text = code(entry)
    assertProgramAssembles(text)
    assert.ok(!text.slice(text.indexOf('struct RttParams')).includes('`'))
  }
})

test('each group binds each binding once, with no more than the four storage textures a stage may hold', () => {
  for (const entry of passes) {
    const entries = RTT_PASS_ENTRIES[entry]()
    const bindings = entries.map((e) => e.binding)
    assert.equal(new Set(bindings).size, bindings.length)
    assert.ok(entries.filter((e) => e.storageTexture).length <= 4)
  }
})

test('a pixel no transparent surface covers composes nothing: radiance zero, throughput one', () => {
  assert.match(code(RTT_RESOLVE_ENTRY), /if\(!rttCovered\(pixel\)\)\{/)
  assert.match(code(RTT_RESOLVE_ENTRY), /textureStore\(rttFinalThroughput,pixel,vec4f\(1\.0\)\)/)
  assert.match(code(RTT_SPATIAL_ENTRY), /textureStore\(rttFinalRadiance,pixel,vec4f\(0\.0\)\)/)
})

test('the temporal pass reads the history where the light came from and at the front layer, the hit’s alone where the front’s holds none', () => {
  const text = code(RTT_TEMPORAL_ENTRY)
  assert.match(text, /eye-V\*resolved\.a/)
  assert.match(text, /if\(fromSurface\.valid&&length\(window\.centre-hitY\)>/)
})

const [NORMALS, PAST, HISTORY] = [{}, {}, {}]
/** The shipped spatial pass and store under a view whose denoiser's space is that of the tonemap `range` (huge by default: linear
 *  light), the paths' ceiling `ceiling`, the rays' far above; the pixel (32, 16) and its neighbours of roughness `rough`, its history
 *  `own`, theirs `other` (radiance and images, grey), their spread none. */
function shipped(
  rough: number,
  other: number[],
  range = 1e9,
  ceiling = 1e6,
  read: number[][] = [],
) {
  return shaderRun<{
    rttSpatial: (pixel: number[], held: number[], past: number[]) => number[]
  }>(code(RTT_SPATIAL_ENTRY), ['rttSpatial'], {
    reflectionView: {
      denoise: [12, 1, 0.03, range],
      spread: [8, 8, 0, 2],
      taps: [5, 4, 1024, 0],
      reach: [0, 0, 0, 10000],
      light: [1000, 0, 0, 0],
    },
    view: { viewport: [64, 32, 0, 0], preExposure: [1, 0, 0, 0] },
    rtt: { size: [64, 32, 1, 0], limits: [0, ceiling, 0, 0] },
    reflectionDone: () => true,
    rttNormals: NORMALS,
    rttPast: PAST,
    rttHistory: HISTORY,
    textureLoad: (texture: object, at: number[]) => {
      if (texture === NORMALS) return [0, 0, 1, rough]
      read.push(at)
      return texture === PAST
        ? [10, other[0]! * other[0]!, 0, 0]
        : [other[0], other[0], other[0], other[1]]
    },
    worldAt: () => [0, 0, 10],
    reflectionFrontDepth: () => 0.5,
    reflectionLinearOfDevice: () => 10,
    // Four taps at 0.9 of the radius, round the pixel.
    reflectionReuseSeed: () => [0, 0],
    reflectionReuseTap: (k: number, taps: number) => [
      0.9 * Math.cos((2 * Math.PI * k) / taps),
      0.9 * Math.sin((2 * Math.PI * k) / taps),
    ],
  })
}
const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} against ${b}`)

test('the spatial pass weighs a quiet young pixel’s neighbours by the cube of its share — its square, and the luminance weight gone to the share —, in the tonemap of the share; a settled one keeps its own; a smooth front its path', () => {
  // Roughness 0.3, twelve images its law, one held: share 11 / 12, four taps at the setting's 8 pixels.
  const share = 11 / 12
  const tonemap = (c: number) => c / (1 + share * c)
  const w = share ** 3
  const mean = (tonemap(0.5) + 4 * w * tonemap(2)) / (1 + 4 * w)
  near(
    shipped(0.3, [2, 12]).rttSpatial([32, 16], [0.5, 0.5, 0.5, 1], [10, 0.25])[0]!,
    mean / (1 - share * mean),
    'young',
  )
  // Settled, quiet: its own, no neighbour read.
  const read: number[][] = []
  assert.deepEqual(
    shipped(0.3, [2, 12], 1e9, 1e6, read).rttSpatial([32, 16], [0.5, 0.5, 0.5, 12], [10, 0.25]),
    [0.5, 0.5, 0.5],
  )
  assert.equal(read.length, 0)
  // A smooth front, young and noisy: its path, as it is.
  assert.deepEqual(
    shipped(0, [2, 12]).rttSpatial([32, 16], [0.5, 0.5, 0.5, 0], [10, 1]),
    [0.5, 0.5, 0.5],
  )
})

test('the traced translucency turns its light back under its paths’ ceiling (`rtt.limits.y`), the filter’s mean as the history’s store, never under the rays’', () => {
  // A tonemap range of 10: a radiance of 40 is 8 in the denoiser's space, past the ceiling of 20's place there: it comes back at 20.
  const { rttStored } = shaderRun<{ rttStored: (lighting: number[], count: number) => number[] }>(
    code(RTT_TEMPORAL_ENTRY),
    ['rttStored'],
    {
      reflectionView: { denoise: [12, 1, 0.03, 10], light: [1000, 0, 0, 0] },
      view: { preExposure: [1, 0, 0, 0] },
      rtt: { limits: [0, 20, 0, 0] },
    },
  )
  const stored = rttStored([8, 8, 8], 3)
  assert.ok(Math.abs(stored[0]! - 20) < 1e-4, `${stored}`)
  assert.equal(stored[3], 3)
  // A young pixel among neighbours as bright: their mean, 8, comes back at 20, not at the rays' 40.
  const filteredLight = shipped(0.3, [40, 0], 10, 20).rttSpatial(
    [32, 16],
    [40, 40, 40, 0],
    [10, 1600],
  )[0]!
  assert.ok(Math.abs(filteredLight - 20) < 1e-4, `${filteredLight}`)
})
