// The classified integration's workgroup tile of the probes' coefficients (`spCoefficientTile`, `modules/bounce/screen/probeTileWgsl.ts`), run in JavaScript by `shaderRun`
// on the shipped program: the coefficients a pixel reads from it are the texture's own, bit for bit, read with no load of the texture
// for a probe the tile holds, and the tile holds every probe a pixel of its workgroup reads at a jitter of a tile or less. (#1598)
import test from 'node:test'
import assert from 'node:assert/strict'
import { screenProbeSettings } from '../../../../sdk-core/src/bounce/screenProbeOptions.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { assertProgramAssembles } from '../../gpu/core/wgslNames.fixture.ts'
import { integrateShader } from '../../modules/bounce/screen/integratePassWgsl.ts'
import { kernelShapeOf, screenProbeSources } from '../../modules/bounce/screen/kernels.ts'
import { PROBE_TILE_SIDE } from '../../modules/bounce/screen/probeTileWgsl.ts'
import { INTEGRATE_TILE_SIDE } from './screen/screenProbeLayout.ts'

const ultra = screenProbeSources(
  kernelShapeOf(screenProbeSettings({ screenProbes: 'ultra' })),
  undefined,
  undefined,
  undefined,
  undefined,
  false,
)
const classified = ultra.integrate!.code
const LANES = INTEGRATE_TILE_SIDE * INTEGRATE_TILE_SIDE

/** An irradiance texture whose every texel tells its place apart, its loads counted. */
function irradiance() {
  const texture = {
    loads: 0,
    load(coords: number[]) {
      texture.loads++
      const [x, y] = coords as [number, number]
      return [x + y / 1024, 2 * x + 0.5, 3 * y + 0.25, 7]
    },
  }
  return texture
}

/** The tile and its reader over `texture`, the probes' tile `side` pixels, the jitter `width`, the octahedral irradiance where `octahedral`. */
function tileRun(texture: ReturnType<typeof irradiance>, side = 16, width = 1, octahedral = false) {
  return shaderRun<{
    spFillCoefficientTile: (first: number[], lane: number) => void
    spCoefficientAt: (atlas: number[], k: number) => number[]
    spCoefficientTileOriginOf: (first: number[]) => number[]
  }>(classified, ['spFillCoefficientTile', 'spCoefficientAt', 'spCoefficientTileOriginOf'], {
    sp: { size: [1535, 1092, side, 0], spatial: [0, 0, width, 0] },
    spFlag: () => octahedral,
    probeIrradiance: texture,
    spCoefficientTile: [],
  })
}

/** The texel of coefficient `k` of the probe at `atlas`, as the probes lay their harmonics out without the extra occlusion: nine to a row. */
const texelOf = (atlas: number[], k: number) => [atlas[0]! * 9 + k, atlas[1]!]

test('a pixel reads its probes’ coefficients from the workgroup’s tile, the texture’s own bit for bit, and loads the texture only for a probe the tile does not hold', () => {
  const texture = irradiance()
  const run = tileRun(texture)
  // The workgroup whose first pixel is (160, 96), its 64 threads filling the tile first, as the kernel does before its barrier.
  for (let lane = 0; lane < LANES; lane++) run.spFillCoefficientTile([160, 96], lane)
  const filled = texture.loads
  assert.equal(filled, PROBE_TILE_SIDE * PROBE_TILE_SIDE * 9, 'the tile’s texels, each loaded once')
  const origin = run.spCoefficientTileOriginOf([160, 96])
  assert.deepEqual(origin, [8, 4], 'the probe a tile and a jitter before the first pixel’s')
  for (let y = origin[1]! - 1; y <= origin[1]! + PROBE_TILE_SIDE; y++)
    for (let x = origin[0]! - 1; x <= origin[0]! + PROBE_TILE_SIDE; x++)
      for (let k = 0; k < 9; k++) {
        const before = texture.loads
        const read = run.spCoefficientAt([x, y], k)
        const expected = texture.load(texelOf([x, y], k)).slice(0, 3)
        assert.deepEqual(read, expected, `probe (${x}, ${y}), coefficient ${k}`)
        const inside = [x - origin[0]!, y - origin[1]!].every((d) => d >= 0 && d < PROBE_TILE_SIDE)
        // The comparison's own load is the one counted for a probe the tile holds.
        assert.equal(
          texture.loads - before,
          inside ? 1 : 2,
          `probe (${x}, ${y}): ${inside ? 'the tile' : 'the texture'}`,
        )
      }
})

test('where the probes keep an octahedral irradiance the tile loads nothing, and every read goes to the texture', () => {
  const texture = irradiance()
  const run = tileRun(texture, 16, 1, true)
  for (let lane = 0; lane < LANES; lane++) run.spFillCoefficientTile([160, 96], lane)
  assert.equal(texture.loads, 0, 'no texel loaded')
  // A probe the tile would hold is read from the texture: the tile holds nothing.
  assert.deepEqual(run.spCoefficientAt([9, 5], 3), texture.load(texelOf([9, 5], 3)).slice(0, 3))
  assert.equal(texture.loads, 2, 'the read and the comparison')
})

/** The probes along one axis a pixel at `p` reads (`spInterpolation`): its place less the tile's jitter `jitter`, plus its own `noise`, held
 *  to the image of `size` pixels; the probe of its tile, held to the last but one, and the next, held to the last. */
function cornersOf(p: number, jitter: number, noise: number, side: number, size: number) {
  const grid = Math.ceil(size / side)
  const full = Math.floor(Math.min(Math.max(p - jitter + noise, 0), size - 1))
  const tile = Math.min(Math.floor(full / side), Math.max(grid, 2) - 2)
  return [tile, Math.min(tile + 1, grid - 1)]
}

test('the tile holds every probe a pixel of its workgroup reads at a jitter of a tile or less, at any reduction of the integration up to two', () => {
  for (const [side, width, reduction] of [
    [16, 1, 1],
    [16, 1, 2],
    [8, 0.5, 1],
    [32, 1, 1],
    [32, 1, 2],
  ] as const) {
    const run = tileRun(irradiance(), side, width)
    const span = INTEGRATE_TILE_SIDE * reduction
    for (let first = 0; first < 1535; first += span) {
      const origin = run.spCoefficientTileOriginOf([first, first])[0]!
      for (let p = first; p < Math.min(first + span, 1535); p++)
        for (const jitter of [0, side - 1])
          for (const noise of [-side * width, side * width])
            for (const corner of cornersOf(p, jitter, noise, side, 1535))
              assert.ok(
                corner >= origin && corner < origin + PROBE_TILE_SIDE,
                `side ${side}, width ${width}, reduction ${reduction}: pixel ${p} reads probe ${corner}, the tile ${origin} to ${origin + PROBE_TILE_SIDE - 1}`,
              )
    }
  }
})

test('the classified integrations, the view’s and the overflow tiles’, read their coefficients through the tile, the integration of every cell from the texture alone', () => {
  // The classified ones, each assembling with no name declared twice: the tile's names are none the screen probes' programs already hold.
  for (const [overflow, extraAo] of [
    [false, false],
    [false, true],
    [true, false],
  ] as const) {
    const where = `classified, overflow ${overflow}, extra occlusion ${extraAo}`
    const code = integrateShader(1, 1, 0, [4, 2], true, extraAo, 1, true, overflow)
    assert.match(
      code,
      /var<workgroup> spCoefficientTile:array<vec3f,SP_COEFFICIENT_TILE_TEXELS>;/,
      where,
    )
    assert.match(code, / spFillCoefficientTile\(first\*SP_INTEGRATE_DOWNSAMPLE,/, where)
    assert.match(code, /\(\*sum\)\[k\]\+=spCoefficientAt\(atlas,k\)\*weight;/, where)
    assert.match(code, /return luminance\(spCoefficientAt\(atlas,0u\)\);/, where)
    assertProgramAssembles(code, 'integrateSimple', where)
  }
  const every = integrateShader(1, 1, 0, [4, 2], true, false, 1, false)
  assert.doesNotMatch(every, /spCoefficientTile|SP_COEFFICIENT_TILE|spFillCoefficientTile/)
  assert.match(
    every,
    /fn spCoefficientAt\(atlas:vec2u,k:u32\)->vec3f\{return textureLoad\(probeIrradiance,spCoefficientTexel\(atlas,k\),0\)\.rgb;\}/,
  )
  assertProgramAssembles(every, 'integrateEvery', 'every cell')
})
