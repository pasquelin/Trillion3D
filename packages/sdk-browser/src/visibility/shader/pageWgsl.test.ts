// Common-formulas lot: each WGSL fragment factored out of `pageWgsl.ts` must stay the
// unique write of its identifier, and each shader that assembles it must carry it only once —
// two copies in the same text would be two chances of seeing it drift, as before this lot.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PAGE_INFO_STRUCT_WGSL, PAGE_VERTEX_WGSL, PAGE_UV_WGSL, maskKeepWgsl } from './pageWgsl.ts'
import { WRAP_COORD_WGSL } from '../wrapModes.ts'
import { linearTexels } from '../../../../../tests/gpu/texture/addressingCases.ts'
import {
  COLOR_SAMPLE_WGSL,
  DATA_SAMPLE_WGSL,
  SHADOW_TILE_POOL_WGSL,
  maskAlphaWgsl,
} from '../../materials/virtual/wgsl.ts'
import { rasterSource } from '../raster/shader.ts'
import { SHADE_SHADER } from './shadeWgsl.ts'
import { PIXEL_BARYCENTRIC_WGSL } from './pixelBarycentricWgsl.ts'
import { VIS_SHADER } from './visShader.fixture.ts'
import { wrapLinear } from '../wrapModes.fixture.ts'
import { ENGINE_SHADERS } from '../../gpu/core/engineShaders.fixture.ts'
import { edgeFunction, perspectiveBarycentric } from '../../../../math/src/wgsl/barycentric.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'

const SMALL_SHADER = rasterSource()

/** How many times `fragment` appears, character for character, in `text`. */
const occurrences = (text: string, fragment: string) => text.split(fragment).length - 1

/** That `fragment`, a declaration's own text (`.text`), appears once in each of `shaders`; what a
 *  fragment declares with its uses is read through `wgslSource`. */
function eachOnce(fragment: string, shaders: Record<string, string>) {
  for (const [name, text] of Object.entries(shaders))
    assert.equal(occurrences(text, fragment), 1, `${name} should carry the fragment once`)
}

test('PAGE_INFO_STRUCT_WGSL declares struct PageInfo only once in every shader that reads it', () => {
  assert.match(wgslSource(PAGE_INFO_STRUCT_WGSL), /struct PageInfo\{/)
  eachOnce(PAGE_INFO_STRUCT_WGSL.text, {
    SMALL_SHADER,
    SHADE_SHADER,
    VIS_SHADER,
    // The temporal pass's page reader: the velocity stage (`../../post/taa/surfaceVelocityWgsl.ts`).
    SURFACE_VELOCITY_WGSL: ENGINE_SHADERS.SURFACE_VELOCITY_WGSL,
  })
  // The analysis's nearest velocity reads the vector the stage wrote and no page record.
  assert.equal(occurrences(ENGINE_SHADERS.TAA_VELOCITY, PAGE_INFO_STRUCT_WGSL.text), 0)
})

test('edgeFunction declares fn edgeFunction only once in shading', () => {
  assert.match(wgslSource(edgeFunction), /fn edgeFunction\(/)
  eachOnce(edgeFunction.text, { SHADE_SHADER })
})

test('PAGE_VERTEX_WGSL declares fn vertPos only once in the raster and shading', () => {
  assert.match(wgslSource(PAGE_VERTEX_WGSL), /fn vertPos\(/)
  eachOnce(PAGE_VERTEX_WGSL.text, { SHADE_SHADER, VIS_SHADER })
})

test('PAGE_UV_WGSL declares fn vertUv only once in the raster and shading', () => {
  assert.match(wgslSource(PAGE_UV_WGSL), /fn vertUv\(/)
  eachOnce(PAGE_UV_WGSL.text, { SHADE_SHADER, VIS_SHADER })
})

test('WRAP_COORD_WGSL declares fn wrapCoord only once, directly as via maskKeepWgsl', () => {
  assert.match(wgslSource(WRAP_COORD_WGSL), /fn wrapCoord\(/)
  eachOnce(WRAP_COORD_WGSL.text, { SMALL_SHADER, SHADE_SHADER, VIS_SHADER })
})

test('maskKeepWgsl declares fn maskKeep only once in the rasters, camera and shadow', () => {
  const cameraAlpha = maskAlphaWgsl(false)
  const shadowAlpha = maskAlphaWgsl(true, SHADOW_TILE_POOL_WGSL)
  const camera = maskKeepWgsl(cameraAlpha)
  const shadow = maskKeepWgsl(shadowAlpha)
  assert.match(wgslSource(camera), /fn maskKeep\(/)
  const { PAGED_SHADOW_RENDER_RASTER } = ENGINE_SHADERS
  eachOnce(camera.text, { SMALL_SHADER, VIS_SHADER })
  eachOnce(shadow.text, { PAGED_SHADOW_RENDER_RASTER })
  // One text, its read of the map provided, the camera's handed the pixel it strays across (none
  // here, a raster that knows none): each variant lists its own and is named after it, so two
  // variants never share a name.
  assert.equal(camera.text.replace(',vec2f(-1.0))*coverage', ')*coverage'), shadow.text)
  assert.ok(camera.deps.includes(cameraAlpha) && shadow.deps.includes(shadowAlpha))
  assert.equal(camera.name, 'maskKeepWgsl(maskAlphaWgsl(false))')
  assert.equal(shadow.name, 'maskKeepWgsl(maskAlphaWgsl(true))')
})

test('the shading solves its weights in one function, declared once, and the raster never derives them', () => {
  // The weights and their steps come from one solve (`pixelBarycentric`), the affine weights of the perspective ones never.
  const affineBarycentric = perspectiveBarycentric.deps.find((d) => d.name === 'affineBarycentric')!
  assert.match(wgslSource(affineBarycentric), /fn affineBarycentric\(/)
  eachOnce(PIXEL_BARYCENTRIC_WGSL.text, { SHADE_SHADER })
  assert.doesNotMatch(SHADE_SHADER, /fn affineBarycentric\(/)
  // The raster decides coverage on its three edges, not on derived weights.
  assert.doesNotMatch(SMALL_SHADER, /affineBarycentric/)
})

// Defect 7: under linear filtering with `Repeat`, a period's seam must mix the last texel and
// the first. The oracle rule is in tests/gpu/texture/addressingCases.ts, written
// independently of `wrapLinear` and already checked against the real WebGPU sampler by
// `tests/gpu/texture/texture-addressing.gpu.ts`: the low rank comes from the coordinate shifted by
// a half-texel, and each of the two ranks undergoes the mode for itself (WebGPU's sampler rule).
// Copying it here used to make a third write of the same rule.
const regle = linearTexels
/** The value the two mixed texels yield: tap order is not imposed, colour is. */
const valeur = ([i0, i1, weights]: [number, number, number]) => i0 * (1 - weights) + i1 * weights

test('wrapLinear mixes the two texels of the rule, a period seam included', () => {
  const coordonnees = []
  for (const entier of [-1001, -3, -1, 0, 1, 2, 1000])
    for (const reste of [0, 0.01, 0.2, 0.499, 0.5, 0.501, 0.8, 0.99])
      coordonnees.push(Math.fround(entier + reste))
  let couture = 0
  for (const taille of [1, 2, 3, 4, 5, 8])
    for (const wrap of ['clamp', 'repeat', 'mirror'] as const)
      for (const t of coordonnees) {
        const expected = regle(t, taille, wrap)
        if (expected[1] !== expected[0] + 1 && wrap === 'repeat') couture++
        assert.ok(
          Math.abs(valeur(wrapLinear(t, taille, wrap)) - valeur(expected)) <= 1e-9,
          `${taille} texels, t=${t}: rule ${expected}, read ${wrapLinear(t, taille, wrap)}`,
        )
      }
  assert.ok(couture > 100, `the series must exercise the seam, only ${couture} cases`)
})

// Folding a coordinate cannot wrap a period: both taps and their weight are therefore carried
// through to the atlas reads, which mix four reads on the seam and a single one elsewhere. A
// read that took the folded coordinate alone would reopen the defect.
test("atlas reads fold by their texture's nibble and mix four taps", () => {
  assert.match(
    wgslSource(WRAP_COORD_WGSL),
    /struct WrapTaps\{proche:vec2f,loin:vec2f,poids:vec2f,couture:bool,\}/,
  )
  for (const [nom, bloc] of Object.entries({
    COLOR_SAMPLE_WGSL: wgslSource(COLOR_SAMPLE_WGSL),
    MASK_ALPHA_WGSL: wgslSource(maskAlphaWgsl(true)),
    DATA_SAMPLE_WGSL: wgslSource(DATA_SAMPLE_WGSL),
  })) {
    // Each level folds on its own size: a mip level's seam is half of its own texel wide.
    assert.match(
      `${wgslSource(COLOR_SAMPLE_WGSL)}${wgslSource(DATA_SAMPLE_WGSL)}${bloc}`,
      /(color|data)Blend\(/,
      `${nom} must read through the level blend`,
    )
    // #360, #361: the header is read once, then the default read — the footprint's level, no
    // other test — unless the page's maps take their filter rule (`sampled`), blended and
    // shadow alike.
    assert.match(
      bloc,
      /let s=(color|data)Slot\(slot\);\n if\(sampled\)\{return \w+Sampled\(slot,s,uv,ddx,ddy\);\}\n return \w+At\(s,uv,slotLod\(s,ddx,ddy\),false\);/,
      `${nom} must read its header once, then the default read`,
    )
    assert.match(
      bloc,
      /let r=(color|data)Footprint\(slot,s,uv,ddx,ddy,(true|false)\);/,
      `${nom} must read its footprint once when sampled`,
    )
  }
  for (const [nom, bloc] of Object.entries({
    COLOR_SAMPLE_WGSL: wgslSource(COLOR_SAMPLE_WGSL),
    DATA_SAMPLE_WGSL: wgslSource(DATA_SAMPLE_WGSL),
  })) {
    assert.match(
      bloc,
      /let t=wrapUv\(uv,s\.wrap,levelSize\(s\.size,level\)\);/,
      `${nom} must fold each level on that level's size`,
    )
    assert.match(bloc, /if\(!t\.couture\|\|nearest\)\{return /, `${nom} must keep the unique read`)
    assert.match(bloc, /bilinear4\(s00,s10,s01,s11,t\.poids\)/, nom)
  }
  for (const [nom, text] of Object.entries({
    SMALL_SHADER,
    SHADE_SHADER,
    VIS_SHADER,
  }))
    // An atlas read (`let t=wrapUv(`), a tap of an anisotropic one (`let w=wrapUv(`, the level's
    // four-tap read on a seam, `../../materials/virtual/atlas/atlasReadWgsl.ts`) or the feedback that names it
    // (`return wrapUv(`): the coordinate the pixel asks for is the one it reads.
    assert.equal(
      occurrences(text, 'wrapUv('),
      occurrences(text, 'fn wrapUv(') +
        occurrences(text, 'let t=wrapUv(') +
        occurrences(text, 'let w=wrapUv(') +
        occurrences(text, 'return wrapUv('),
      `${nom} only folds a coordinate in an atlas read, never on its own account`,
    )
})
