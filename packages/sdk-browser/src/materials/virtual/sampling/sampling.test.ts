import test from 'node:test'
import assert from 'node:assert/strict'
import type { Texture } from '../../../../../sdk-core/src/texture/contract.ts'
import {
  SAMPLE_ANISOTROPY_SHIFT,
  SAMPLE_MAG_NEAREST,
  SAMPLE_MIN_NEAREST,
  SAMPLE_MIP_NEAREST,
  SAMPLE_TRANSFORMED,
  SAMPLE_WRAP_SHIFT,
  samplingWords,
} from '../../texture/sampling.ts'
import { atlasReadWgsl, samplingReadWgsl } from '../atlas/atlasReadWgsl.ts'
import { SHADOW_TILE_POOL_WGSL, TILE_POOL_WGSL, maskAlphaWgsl } from '../wgsl.ts'
import { MAX_ANISOTROPY } from '../../texture/maxAnisotropy.ts'
import { wgslSource } from '../../../../../math/src/wgsl/source.fixture.ts'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConstants, functionsOf } from '../../texture/shaderRule.fixture.ts'

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1]
/** The colour's public read, on the camera's pool. */
const SHADED = atlasReadWgsl('colorSample', 'color', TILE_POOL_WGSL, {
  anisotropic: true,
}).text
/** The footprint rule (`tileRead`) the camera's pool provides, with the pool's own text. */
const FOOTPRINT = wgslSource(TILE_POOL_WGSL)

/** An engine texture record with the default sampling, `fields` written over it. */
const record = (fields: Partial<Texture> = {}) =>
  ({
    wrapS: 'clamp',
    wrapT: 'clamp',
    magFilter: 'linear',
    minFilter: 'linearMipLinear',
    anisotropy: 1,
    transform: IDENTITY,
    ...fields,
  }) as Texture

/** The filter word of a texture. */
const filterOf = (fields: Partial<Texture>) => samplingWords(record(fields))[0]

test('the default sampling is the zero word: the read the pools had before', () => {
  assert.deepEqual([...samplingWords(record())], [0, 0x3f800000, 0, 0, 0x3f800000, 0, 0])
})

// #360, #361: the addressing rides above the filter bits, outside the zero test: a repeating
// texture at the default filters keeps the default read.
test('the addressing nibble sits above the filter bits', () => {
  const word = filterOf({ wrapS: 'repeat', wrapT: 'mirror' })
  assert.equal(word, (1 | 8) << SAMPLE_WRAP_SHIFT)
  assert.equal(word & ((1 << SAMPLE_WRAP_SHIFT) - 1), 0, 'the default read')
})

test('each filter name sets its base filter and mip rule', () => {
  assert.equal(filterOf({ magFilter: 'nearest' }), SAMPLE_MAG_NEAREST)
  assert.equal(filterOf({ minFilter: 'nearest' }), SAMPLE_MIN_NEAREST)
  assert.equal(
    filterOf({ minFilter: 'nearestMipNearest', magFilter: 'nearest' }),
    SAMPLE_MAG_NEAREST | SAMPLE_MIN_NEAREST | SAMPLE_MIP_NEAREST,
  )
  assert.equal(
    filterOf({ minFilter: 'nearestMipLinear', magFilter: 'nearest' }),
    SAMPLE_MAG_NEAREST | SAMPLE_MIN_NEAREST,
  )
  assert.equal(filterOf({ minFilter: 'linearMipNearest' }), SAMPLE_MIP_NEAREST)
})

// A filter without `mip` picks the read inside a level, never the level: every texture — the
// cache's chain or the one the GPU builds for a page texture — reads its footprint's level, so a
// far surface reads a coarse level instead of aliasing level 0, and its tile requests follow.
test('a filter without mip reads the footprint level, as the default read does', () => {
  assert.equal(filterOf({ minFilter: 'linear' }), 0, 'the default read')
  assert.equal(filterOf({ minFilter: 'nearest' }), SAMPLE_MIN_NEAREST)
  assert.doesNotMatch(FOOTPRINT, /lod=0\.0/)
  assert.match(FOOTPRINT, /var lod=clamp\(raw,0\.0,f32\(s\.last\)\);/)
  assert.match(FOOTPRINT, /if\(\(s\.sampling&4u\)!=0u\)\{lod=floor\(lod\+0\.5\);\}/)
})

// WebGPU's switch between magnification and minification: at level 0 for every filter. Under the
// switch, level 0 with the magnification filter.
test('minification starts past level 0 whatever the mip rule', () => {
  assert.match(FOOTPRINT, /let mag=raw<=0\.0;/)
  assert.match(FOOTPRINT, /select\(2u,1u,mag\)/)
})

// The grant: a linear magnification over a chain mixed across levels — a filter without `mip`
// included —, or nothing; clamped to WebGPU's ceiling.
test('anisotropy is clamped to the ceiling, and granted only to a linear read mixed across levels', () => {
  const granted = (word: number) => ((word >> SAMPLE_ANISOTROPY_SHIFT) & 15) + 1
  assert.equal(granted(filterOf({ anisotropy: 8 })), 8)
  assert.equal(granted(filterOf({ anisotropy: 64 })), MAX_ANISOTROPY)
  assert.equal(granted(filterOf({ anisotropy: 0 })), 1)
  assert.equal(granted(filterOf({ anisotropy: 16, minFilter: 'nearestMipLinear' })), 16)
  assert.equal(granted(filterOf({ anisotropy: 16, minFilter: 'linear' })), 16)
  assert.equal(granted(filterOf({ anisotropy: 16, magFilter: 'nearest' })), 1)
  assert.equal(granted(filterOf({ anisotropy: 16, minFilter: 'linearMipNearest' })), 1)
  assert.equal(filterOf({ anisotropy: 16 }) & SAMPLE_TRANSFORMED, 0, 'below the transform bit')
})

// #360, #361: the shadow cutout reads one tap at the isotropic level; the camera cutout reads the
// alpha of the colour's own read, the taps its footprint's elongation asks.
test('the shadow cutout takes one tap, the camera cutout the colour read and its taps', () => {
  const shaded = SHADED,
    module = wgslModule(maskAlphaWgsl(true)),
    // The shadow cutout's footprint of the one sampling: its read, sampled read and read at a level.
    shadow = functionsOf(module, [
      'colorSampleShadow',
      'colorSampleShadowSampled',
      'colorSampleShadowAt',
    ])
  assert.match(shaded, /colorFootprint\(slot,s,uv,ddx,ddy,true\)/)
  assert.match(shaded, /if\(r\.taps>1u\)\{return colorSampleTaps\(s,r\);\}/)
  assert.match(shadow, /colorFootprint\(slot,s,uv,ddx,ddy,false\)/)
  assert.doesNotMatch(shadow, /taps/i)
  assert.match(shadow, /colorBlend\(s,uv,lod,nearest\)/)
  // The camera cutout at the render pixel's own footprint: the pool's upscale offset cancelled
  // (`exp2(-uni.mipBias)`), so a hard threshold does not flip with the jitter, its point moved by the
  // noise past two texels a side; the shadow's as is, cut at the texel's centre.
  assert.equal(
    maskAlphaWgsl(true).text,
    'fn maskAlpha(slot:u32,uv:vec2f,ddx:vec2f,ddy:vec2f,sampled:bool)->f32{return colorSampleShadow(slot,uv,ddx,ddy,sampled).w;}',
  )
  const camera = maskAlphaWgsl(false).text
  assert.match(camera, /let gx=ddx\*exp2\(-uni\.mipBias\);let gy=ddy\*exp2\(-uni\.mipBias\);/)
  assert.match(camera, /if\(sampled\)\{return colorSampleSampled\(slot,s,at,gx,gy\)\.w;\}/)
  assert.match(camera, /return colorSampleAt\(s,at,slotLod\(s,gx,gy\),false\)\.w;/)
  assert.equal(camera.match(/colorSlot\(/g)?.length, 1, 'the slot read once')
})

// A shadow read is history-free: the table word of the level it asks, the finest resident ancestor the pool names, else the tail at that level. It never reaches for a finer tile
// than the one it asks, so two pools that differ by a tile finer than the request give the same value.
test('no read falls back on a tile finer than the level it asks: the shadow reads as the camera does', () => {
  const text = wgslSource(maskAlphaWgsl(true, SHADOW_TILE_POOL_WGSL))
  assert.doesNotMatch(text, /Entry\(s,uv,0u\)/, 'no table word of the finest level under the texel')
  assert.doesNotMatch(text, /finest/i)
  assert.match(text, /if\(level<s\.tail\)\{word=colorPages\[colorEntry\(s,uv,level\)\];\}/)
})

/** The shader's own ratio, taps and level lines, run on the CPU — the taps, and how many levels
 *  the read is lowered: WGSL's calls read as `Math`'s, `u32` as a truncation, the `u` of an
 *  unsigned literal dropped, `select` a ternary. */
const readOf = (lx: number, ly: number, granted: number) => {
  const line = (name: string) => {
    const found = FOOTPRINT.match(new RegExp(`${name}=([^;]+);`))
    assert.ok(found, name)
    return found[1]
      .replace(/\b(min|max|sqrt|ceil|log2)\(/g, 'Math.$1(')
      .replace(/\bu32\(/g, 'Math.trunc(')
      .replace(/\bf32\(/g, '(')
      .replace(/(\d)u\b/g, '$1')
  }
  return new Function(
    'lx',
    'ly',
    'granted',
    'DIVISOR_FLOOR',
    `const select=(f,t,c)=>c?t:f,ratio=${line('let ratio')},taps=${line('\\n\\s*taps')};return [taps,${line('raw-')}];`,
  )(lx, ly, granted, wgslConstants(FOOTPRINT).DIVISOR_FLOOR) as [number, number]
}

// #443: the hardware's anisotropic rule: N taps, the ratio rounded up within the
// grant, at the level log2(Pmax / N) — 2.5 texels read with 3 taps log2(3) lower, not log2(2.5).
// A ratio within 0.01 of whole (`ANISOTROPY_SLACK`) reads as whole: face-on, one isotropic read.
test('an anisotropic read takes its ratio in taps, up to the grant, its level shared among them', () => {
  for (const [lx, ly, granted, taps] of [
    [16 * 16, 1, MAX_ANISOTROPY, 16],
    [1, 12 * 12, MAX_ANISOTROPY, 12],
    [1.005 * 1.005, 1, MAX_ANISOTROPY, 1],
    [64 * 64, 1, MAX_ANISOTROPY, 16],
    [16 * 16, 1, 4, 4],
    [2.5 * 2.5, 1, MAX_ANISOTROPY, 3],
    [3.005 * 3.005, 1, MAX_ANISOTROPY, 3],
    [12.5 * 12.5, 1, MAX_ANISOTROPY, 13],
    [4 * 4 * 1.000001, 1, MAX_ANISOTROPY, 4],
  ])
    assert.deepEqual(readOf(lx, ly, granted), [taps, Math.log2(taps)], `${lx} × ${ly} texels²`)
})

test('the affine part of the transform is carried, and flagged when it is not the identity', () => {
  // Repeat 4 × 2, offset (0.25, 0.5), a quarter turn: three columns of three.
  const transform = [0, -2, 0, 4, 0, 0, 0.25, 0.5, 1]
  const words = samplingWords(record({ transform }))
  assert.equal(words[0], SAMPLE_TRANSFORMED)
  assert.deepEqual([...new Float32Array(words.buffer, 4, 6)], [0, -2, 4, 0, 0.25, 0.5])
})

// #360, #361: an anisotropic read is one tap loop per level, each tap brought back by the
// addressing, the four-texel mix only on a seam tap, the tile word cached along the line; the two
// levels mixed once.
test('an anisotropic read is one tap loop per level', () => {
  const shaded = SHADED,
    line = functionsOf(wgslSource(samplingReadWgsl('color', TILE_POOL_WGSL)), ['colorLine'])
  assert.match(shaded, /return mix\(a,colorLine\(s,r,u32\(l0\)\+1u\),t\);/)
  assert.doesNotMatch(shaded, /foldLine|line\.dir/)
  assert.match(
    line,
    /if\(w\.couture&&!r\.nearest\)\{sum\+=colorLevel\(s,uv,level,false\);continue;\}/,
  )
  assert.match(line, /if\(e!=tile\)\{tile=e;word=colorPages\[base\+e\];\}/)
})
