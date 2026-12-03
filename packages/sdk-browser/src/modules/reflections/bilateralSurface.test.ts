// The opaque surface's last pass opens its pixel without its depth (`reflectingSurfaceAt`, `bilateralOpaque`, run in JavaScript by
// `shaderRun`), #1598: of the whole pixel (`reflectingPixelAt`) it reads its normal, roughness, lobe and flags, and of the lobes' state
// what its shares and its write read (`hasCoat`), as their decoding sets it; its point is read where a filter may run (`bilateralTop`).
// One depth load fewer, and no lobes' decoding, at every opaque pixel of a resolve tile that is not filtered — a still mirror's every one.
// Mutants, each red here: in `bilateralWgsl.ts`, `lobes.coat=packedCoat(w).x;` as `lobes.coat=0.0;`;
// `lobes.on=(flags&${PHYSICAL_SURFACE_FLAG}u)!=0u;` as `lobes.on=true;`; `let P=surfacePointAt(layer,coord);` as `let P=own.P;`; in
// `bilateralEntries.ts`, `'let own=reflectingSurfaceAt(coord,flags);'` as `'let own=reflectingPixelAt(0u,coord,flags);'`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { PHYSICAL_SURFACE_FLAG } from '../../materials/surface/physicalLobes.ts'
import { LOBES_DECODE_WGSL, LOBES_LIGHTING_WGSL } from '../../lighting/direct/lobesWgsl.ts'
import { REFLECTION_BILATERAL_WGSL } from './bilateralWgsl.ts'
import { filtered, history } from './bilateralTop.fixture.ts'

type Pixel = { N: number[]; rough: number; topN: number[]; top: number; flags: number }
type Lobes = { on?: boolean; coat?: number }

/** A cloth's texel's last word (`clothTexel`, `physicalLobes.ts`): the float −0, which no coat's roughness is. */
const CLOTH = 0x80000000
/** The lobes' texels: none, a coat of weight one half and roughness 0.3, a cloth's. */
const WORDS: Record<string, number[]> = {
  bare: [0, 0, 0, 0],
  coated: [0, 0x3c003c00, 0x80000000, new Uint32Array(new Float32Array([0.3]).buffer)[0]!],
  cloth: [0x3c003c00, 0x3c003c00, 0, CLOTH],
}

/** The pixel (5, 7) of flags `flags` and lobes' texel `words`, opened whole and opened by the opaque last pass: what each gives, the
 *  lobes' state each leaves and the depths each reads. The lobes' decoding stands in for the lighting's as it sets `on` and `coat` (the
 *  last test holds that it does). */
function opened(flags: number, words: number[]) {
  const depths: string[] = []
  const lobes: Lobes = {}
  let reading = ''
  const run = shaderRun<{
    reflectingPixelAt: (layer: number, coord: number[], flags: number) => Pixel
    reflectingSurfaceAt: (coord: number[], flags: number) => Pixel
  }>(wgslModule(REFLECTION_BILATERAL_WGSL), ['reflectingPixelAt', 'reflectingSurfaceAt'], {
    reflectionView: { lobe: [0, 0, 0, 0] },
    lobes,
    surfaceNormalAt: () => [0.36, 0.48, 0.8, 0.2],
    surfaceLobesAt: () => words,
    surfaceDepthAt: () => (depths.push(reading), 0.5),
    worldAt: () => [1, 2, 3],
    viewToEye: () => [0, 0, 1],
    // The words' decodings the runner holds no built-in of: a coat's weight, its normal (the same for both reads).
    unpack2x16unorm: (word: number) => [(word & 0xffff) / 65535, (word >>> 16) / 65535],
    lobeOctDecode: () => [0, 0.6, 0.8],
    lobesAt: (w: number[]) => {
      lobes.on = true
      lobes.coat = w[3] === CLOTH ? 0 : (w[2]! >>> 16) / 65535
    },
  })
  reading = 'whole'
  const whole = run.reflectingPixelAt(0, [5, 7], flags)
  const wholeLobes = { on: lobes.on, coat: lobes.on ? lobes.coat : undefined }
  Object.assign(lobes, { on: undefined, coat: undefined })
  reading = 'surface'
  const surface = run.reflectingSurfaceAt([5, 7], flags)
  const surfaceLobes = { on: lobes.on, coat: lobes.on ? lobes.coat : undefined }
  return { whole, surface, wholeLobes, surfaceLobes, depths }
}

const fields = (p: Pixel) => [p.N, p.rough, p.topN, p.top, p.flags]

test('the opaque last pass opens its pixel with no depth read: the whole pixel’s normal, roughness, lobe and flags, bit for bit, and the lobes’ on and coat as their decoding sets them', () => {
  for (const [what, flags, words] of [
    ['no lobes', 0, WORDS.bare],
    ['physical, bare', PHYSICAL_SURFACE_FLAG, WORDS.bare],
    ['a coat', PHYSICAL_SURFACE_FLAG, WORDS.coated],
    ['a cloth', PHYSICAL_SURFACE_FLAG, WORDS.cloth],
  ] as [string, number, number[]][]) {
    const pixel = opened(flags, words)
    assert.deepEqual(fields(pixel.surface), fields(pixel.whole), what)
    assert.deepEqual(pixel.surfaceLobes, pixel.wholeLobes, `${what}: the lobes' state`)
    assert.deepEqual(pixel.depths, ['whole'], `${what}: no depth read`)
  }
  assert.equal(opened(PHYSICAL_SURFACE_FLAG, WORDS.coated).surfaceLobes.coat! > 0, true)
})

test('the lobes’ decoding sets on and coat as the opaque pass does: on for every texel it decodes, the coat the packed weight, a cloth’s none', () => {
  // The decoding (`lobesAt`) and the setters it calls, each read where it lives: the setters are the lighting's library, which the
  // reflections' programs list beside the last pass's text (`trace.ts`), not a block that text lists.
  assert.match(
    wgslSource(LOBES_DECODE_WGSL),
    /let coat=packedCoat\(w\);\s*setLobes\(packedLobeAxis\(w,N,alpha\),coat\.x,/,
  )
  const setters = wgslSource(LOBES_LIGHTING_WGSL)
  assert.match(setters, /fn setLobes\([^)]*\)\{\s*lobes\.on=true;/)
  assert.match(setters, /lobes\.coat=coat;/)
  assert.match(setters, /fn setClothLobes\([^)]*\)\{[^}]*lobes\.on=true;[^}]*lobes\.coat=0\.0;/)
})

test('a quiet settled pixel’s last pass reads no point; a young one reads its own once, where it filters, then its neighbours’', () => {
  const quiet: number[][] = []
  filtered({ own: history(1, 0.1, 12), other: history(1, 0.1, 12), points: quiet })
  assert.deepEqual(quiet, [], 'no point read')
  const young: number[][] = []
  filtered({ own: history(1, 0.1, 0), other: history(1, 0.1, 12), points: young })
  assert.deepEqual(young[0], [32, 16], 'its own first')
  assert.equal(young.filter(([x, y]) => x === 32 && y === 16).length, 1, 'once')
})

test('the opaque entry opens its pixel by the depthless read, the front one whole', () => {
  const text = wgslSource(REFLECTION_BILATERAL_WGSL)
  const body = (name: string) => text.slice(text.indexOf(`fn ${name}(`)).split('\n}')[0]!
  assert.ok(body('bilateralOpaque').includes('let own=reflectingSurfaceAt(coord,flags);'))
  assert.ok(!body('bilateralOpaque').includes('reflectingPixelAt('))
  assert.ok(body('bilateralFront').includes('let own=reflectingPixelAt(1u,coord,flags);'))
})
