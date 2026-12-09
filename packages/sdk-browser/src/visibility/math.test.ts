// sRGB to linear in texture sampling is a 256-entry table (math.ts), not a per-component,
// per-pixel power. An 8-bit sRGB component has only 256 possible antecedents,
// so the table carries exactly the same floats as the power formula, reproduced here as-is as
// an explicit oracle. The expected equality is bit-exact (`Object.is`), with no tolerance.
import type { WrapMode } from '../../../sdk-core/src/texture/contract.ts'
import { mapTexel } from './mapTexel.fixture.ts'
import { Texture } from '../../../sdk-core/src/world/texture/texture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { sampleLinear, sampleMap } from '../../../../bench/oracles/browser/cpu-image/math.ts'
import { textureRgba } from '../materials/texture/rawTexels.ts'
import { texture as live } from '../materials/live/index.ts'
import { srgbToLinear } from '../../../math/src/color/color.ts'
import { referenceTextureRgba } from '../../../../bench/oracles/browser/sampled-texture.ts'

function texelIndex(map: Texture, u: number, v: number) {
  const image = textureRgba(map)
  if (!image) return null
  return { data: image.data, i: mapTexel(image, map, u, v) }
}

function referenceSampleMap(map: Texture, u: number, v: number): [number, number, number] {
  const texel = texelIndex(map, u, v)
  if (!texel) return [1, 1, 1]
  const { data: d, i } = texel
  return [srgbToLinear(d[i] / 255), srgbToLinear(d[i + 1] / 255), srgbToLinear(d[i + 2] / 255)]
}

function texture(width: number, height: number, fill: (i: number) => number, wrap: WrapMode) {
  const data = new Uint8Array(width * height * 4)
  for (let i = 0; i < data.length; i++) data[i] = fill(i)
  const map = new Texture()
  map.image = { data, width, height }
  // Raw texels, first row first, as the oracle reads them.
  map.flipY = false
  map.wrapS = wrap
  map.wrapT = wrap
  return map
}

function bitExact(a: readonly number[], b: readonly number[], message: string) {
  assert.equal(a.length, b.length, message)
  for (let i = 0; i < a.length; i++)
    assert.ok(Object.is(a[i], b[i]), `${message}[${i}]: ${a[i]} ≠ ${b[i]}`)
}

test('the 256 possible sRGB bytes yield the same linear value as the explicit formula', () => {
  for (let octet = 0; octet <= 255; octet++) {
    const map = texture(1, 1, () => octet, 'clamp')
    bitExact(sampleMap(map, 0, 0), referenceSampleMap(map, 0, 0), `octet ${octet}`)
  }
})

test('the 0 and 255 bounds land exactly on the table bounds', () => {
  const noir = texture(1, 1, () => 0, 'clamp')
  const blanc = texture(1, 1, () => 255, 'clamp')
  assert.deepEqual(sampleMap(noir, 0, 0), [0, 0, 0])
  bitExact(sampleMap(blanc, 0, 0), [1, 1, 1], 'white')
  bitExact(sampleMap(blanc, 0, 0), referenceSampleMap(blanc, 0, 0), 'white vs reference')
})

test('a texture without an image yields white on both sides, even with non-finite uvs', () => {
  const sansImage = new Texture()
  for (const [u, v] of [
    [NaN, 0.5],
    [Infinity, -Infinity],
    [-0, 0],
  ] as const) {
    bitExact(sampleMap(sansImage, u, v), referenceSampleMap(sansImage, u, v), `uv ${u},${v}`)
    bitExact(sampleLinear(sansImage, u, v), [1, 1, 1], `sampleLinear uv ${u},${v}`)
  }
})

/** Two real 4 x 4 images, one repeated (`map`) and one clamped to its edge (`bordee`). */
const wrapped = () => ({
  map: texture(4, 4, (i) => (i * 17) & 255, 'repeat'),
  bordee: texture(4, 4, (i) => (i * 53) & 255, 'clamp'),
})

test('extreme or signed uvs on a real image stay identical to the explicit formula', () => {
  const { map, bordee } = wrapped()
  // -0 wraps onto itself (Repeat) and Infinity clamps to the edge (ClampToEdge): two ways of
  // keeping a finite texel index.
  for (const [texture_, u, v] of [
    [map, -0, 0],
    [bordee, -1e9, 1e9],
    [bordee, Infinity, -Infinity],
  ] as const) {
    bitExact(sampleMap(texture_, u, v), referenceSampleMap(texture_, u, v), `sample uv ${u},${v}`)
  }
})

test('a non-finite uv that yields a NaN texel index yields NaN on both sides, never undefined', () => {
  const { map, bordee } = wrapped()
  // NaN breaks the index under any wrap; Infinity/-Infinity only break it under Repeat
  // (`t - Math.floor(t)` on an infinity is NaN), not under ClampToEdge (Math.max/Math.min absorb
  // them). Both sides must yield NaN, never `undefined`.
  for (const [texture_, u, v] of [
    [map, NaN, 0.2],
    [map, Infinity, -Infinity],
    [bordee, NaN, NaN],
  ] as const) {
    const actual = sampleMap(texture_, u, v)
    bitExact(actual, referenceSampleMap(texture_, u, v), `sample uv ${u},${v}`)
    assert.ok(
      actual.every((c) => Number.isNaN(c)),
      `sample uv ${u},${v}: ${actual}`,
    )
  }
})

// `textureRgba` (`rawTexels.ts`) keeps a texture's bytes as long as its source
// (buffer, offset, length, width, height) does not change, instead of allocating a view and an
// object at every sampled texel. The oracle is the unconditional allocation,
// copied as-is into `bench/oracles/browser/cpu-image/math.ts`.
test('a texture without an image or without data yields null on both sides', () => {
  const sansImage = new Texture()
  assert.equal(textureRgba(sansImage), referenceTextureRgba(sansImage))
  const zeroWidth = new Texture()
  zeroWidth.image = { data: new Uint8Array(4), width: 0, height: 1 }
  const empty = zeroWidth
  assert.equal(textureRgba(empty), referenceTextureRgba(empty))
})

test('two calls on the same image yield the same bytes as the reference, and the same memoised object', () => {
  const map = texture(2, 2, (i) => i & 255, 'clamp')
  const premier = textureRgba(map)
  const second = textureRgba(map)
  assert.equal(second, premier, 'the same object is reused as long as the source does not change')
  const expected = referenceTextureRgba(map)
  assert.deepEqual(Array.from(premier!.data), Array.from(expected!.data))
  assert.equal(premier!.width, expected!.width)
  assert.equal(premier!.height, expected!.height)
})

test('an image replaced by a new buffer yields new bytes, identical to the reference', () => {
  const host = new Texture()
  host.image = { data: new Uint8Array(16).map((_, i) => i & 255), width: 2, height: 2 }
  const premier = textureRgba(host)
  host.image = { data: new Uint8Array(16).fill(7), width: 2, height: 2 }
  const imported = host
  const second = textureRgba(imported)
  assert.notEqual(second, premier, 'a new source buffer invalidates the cache')
  assert.deepEqual(Array.from(second!.data), Array.from(referenceTextureRgba(imported)!.data))
})

test('a subview of the same buffer (different offset or length) is never confused with the original view', () => {
  const buffer = new Uint8Array(32).map((_, i) => i)
  const map = new Texture()
  map.image = { data: buffer.subarray(0, 16), width: 2, height: 2 }
  const premier = textureRgba(map)
  map.image = { data: buffer.subarray(4, 20), width: 2, height: 2 } // same buffer, other offset
  const imported = map
  const second = textureRgba(imported)
  assert.notEqual(second, premier, 'a different offset on the same buffer invalidates the cache')
  assert.deepEqual(Array.from(second!.data), Array.from(referenceTextureRgba(imported)!.data))
})

test('the same width/height but an image resized without changing buffer also invalidates the cache', () => {
  const buffer = new Uint8Array(64).fill(9)
  const map = new Texture()
  map.image = { data: buffer, width: 4, height: 4 }
  const premier = textureRgba(map)
  map.image = { data: buffer, width: 8, height: 2 } // same buffer, different dimensions
  const imported = map
  const second = textureRgba(imported)
  assert.notEqual(second, premier)
  assert.deepEqual(second, referenceTextureRgba(imported))
})

// The CPU twins read a map through its UV transform, as the GPU reads it: a map repeated
// twice across reads, at u = 0.3, the texel the raw coordinate 0.6 names.
test('a map is read through its UV transform, the raw coordinate when it is the identity', () => {
  const host = new Texture()
  host.image = { data: Uint8Array.from({ length: 16 }, (_, i) => i * 16), width: 4, height: 1 }
  host.wrapS = host.wrapT = 'repeat'
  const plain = host
  const at = (u: number) => sampleLinear(plain, u, 0.5)
  const before = at(0.6)
  host.repeat.set(2, 1)
  const repeated = host
  assert.deepEqual(sampleLinear(repeated, 0.3, 0.5), before)
  assert.deepEqual(sampleLinear(repeated, 0.8, 0.5), before, 'the second period')
})

// The CPU twins read grey and colour raw texels as the working texture holds them (`widened`):
// once a version of the texels, again once they are written in place and the texture says so.
test('grey and colour raw texels are read widened to RGBA, again once written anew', () => {
  const grey = live.data(new Uint8Array([10, 20, 30, 40]), 2, 2, 'r')
  const first = textureRgba(grey)!
  assert.deepEqual([...first.data.subarray(0, 8)], [10, 10, 10, 255, 20, 20, 20, 255])
  assert.equal(textureRgba(grey), first, 'widened once a version')
  ;(grey.image as { data: Uint8Array }).data[0] = 50
  grey.needsUpdate = true
  assert.deepEqual([...textureRgba(grey)!.data.subarray(0, 4)], [50, 50, 50, 255])
  const colour = live.data(
    Uint8Array.from({ length: 6 }, (_, i) => i + 1),
    2,
    1,
    'rgb',
  )
  assert.deepEqual([...textureRgba(colour)!.data], [1, 2, 3, 255, 4, 5, 6, 255])
})
