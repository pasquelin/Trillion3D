// An HDR picture a page builds in memory (`texture.data` in half floats or floats) is a colour map's
// texture of light past white, as Unreal holds a `PF_FloatRGBA` or `PF_A32B32G32R32F` texture: its
// working texture is of the half-float pool's format, its texels go up as they are — never clamped
// at white, never cut to bytes —, a colour widened opaque, and its mips are means of floats.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createTileScratch } from './scratch.ts'
import { textureFloats } from '../texture/rawTexels.ts'
import { tileCatalogue } from './catalogue.ts'
import { texture } from '../live/index.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { poolEncoding } from '../texture/blockFormats.ts'
import { finiteHalf, fromHalf, storedHalf, toHalf } from '../../../../math/src/float/half.ts'
import { materialFloatMipWgsl } from '../texture/mipsWgsl.ts'
import { shaderRun } from '../texture/shaderRun.fixture.ts'
import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'

/** What went up: each texture made, and each write with its destination, its rows' pitch and the
 *  array its bytes were handed in (`source`), the kit's records (`fakeDevice`). */
function upload(map: Texture, size: [number, number], format: GPUTextureFormat) {
  installGpuGlobals()
  const { device, textures, textureWrites } = fakeDevice(BACKEND)
  const scratch = createTileScratch(device, {
    map,
    width: size[0],
    height: size[1],
    format,
    errorCode: 'NONE',
  })
  return { made: textures as GPUTextureDescriptor[], writes: textureWrites, scratch }
}

/** The bytes a write sent, as the kit copied them. */
const bytesOf = (write: { data: unknown }) => write.data as Uint8Array

const halves = (values: number[]) => Uint16Array.from(values, toHalf)
const halvesOf = (bytes: Uint8Array) =>
  Array.from(new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2), fromHalf)

test('half floats fill a working texture of half floats as they are, light past white kept', () => {
  const light = [20000, 3.5, 0.25, 1, 0, 0.5, 64, 0.75]
  const { made, writes, scratch } = upload(
    texture.data(halves(light), 2, 1, 'rgba16f'),
    [2, 1],
    'rgba16float',
  )
  assert.equal(made[0].format, 'rgba16float', 'the pool format, no byte chain')
  assert.equal(writes.length, 1, 'no raw texture: they are level 0 as they are')
  assert.equal(writes[0].destination.texture, scratch.texture)
  assert.equal(writes[0].layout.bytesPerRow, 2 * 8, 'eight bytes a texel')
  assert.deepEqual(halvesOf(bytesOf(writes[0])), light)
})

test('a colour of half floats or floats goes up widened opaque: (r, g, b, 1)', () => {
  const half = upload(texture.data(halves([2, 4, 8]), 1, 1, 'rgb16f'), [1, 1], 'rgba16float')
  assert.deepEqual(halvesOf(bytesOf(half.writes[0])), [2, 4, 8, 1])
  const full = upload(
    texture.data(Float32Array.of(1e5, 2, 3), 1, 1, 'rgb32f'),
    [1, 1],
    'rgba32float',
  )
  assert.deepEqual([...new Float32Array(bytesOf(full.writes[0]).buffer)], [1e5, 2, 3, 1])
  assert.equal(full.writes[0].layout.bytesPerRow, 16, 'sixteen bytes a float texel')
})

test('floats bound for a chain of half floats go up as half floats, level 0, no texture of floats', () => {
  const light = [1e5, 3.5, 0.25, 1, NaN, -2, 65519, 0.75]
  const map = texture.data(Float32Array.from(light), 2, 1, 'rgba32f')
  const { made, writes, scratch } = upload(map, [2, 1], 'rgba16float')
  assert.equal(made.length, 1, 'the chain alone: no raw texture of floats beside it')
  assert.equal(writes[0].destination.texture, scratch.texture, 'level 0, as they are')
  assert.equal(writes[0].layout.bytesPerRow, 2 * 8, 'eight bytes a texel')
  assert.deepEqual(halvesOf(bytesOf(writes[0])), [65504, 3.5, 0.25, 1, 0, -2, 65504, 0.75])
  assert.equal(scratch.chain().turn, undefined, 'no turn waits')
})

test('half floats infinite or NaN go up finite, as floats do; the page’s own left as it gave them', () => {
  const given = Uint16Array.of(0x7c00, 0xfc00, 0x7e00, 0x3c00, 0x4000, 0x4200, 0x4400, 0x4500)
  const map = texture.data(given, 2, 1, 'rgba16f')
  const { writes, scratch } = upload(map, [2, 1], 'rgba16float')
  assert.deepEqual(halvesOf(bytesOf(writes[0])), [65504, -65504, 0, 1, 2, 3, 4, 5])
  assert.equal(given[0], 0x7c00, 'the page’s halves untouched')
  given[4] = 0x7c00
  map.writeRows(0, 0)
  scratch.fill()
  assert.deepEqual(halvesOf(bytesOf(writes.at(-1)!)), [65504, -65504, 0, 1, 65504, 3, 4, 5])
})

/** 512 × 160 texels: a row of half floats 4 KB, 64 rows a band of 256 KB, three bands. */
const [WIDE, HIGH, BAND] = [512, 160, 256 * 1024]
const wide = (map: Texture) => upload(map, [WIDE, HIGH], 'rgba16float').writes
const sentHalves = (writes: { data: unknown }[]) =>
  writes
    .map(bytesOf)
    .flatMap((data) => [...new Uint16Array(data.buffer, data.byteOffset, data.length / 2)])

test('floats made half floats go up a band of rows at a time through one array of 256 KB, as made at once', () => {
  const floats = Float32Array.from({ length: WIDE * HIGH * 4 }, (_, at) => (at % 977) * 0.37 - 40)
  floats[5] = NaN
  floats[7] = 1e6
  const writes = wide(texture.data(floats, WIDE, HIGH, 'rgba32f'))
  assert.deepEqual(
    writes.map(({ destination }) => destination.origin),
    [0, 64, 128].map((row) => [0, row, 0]),
  )
  const [band, ...more] = new Set(writes.map(({ source }) => source))
  assert.deepEqual([band!.byteLength, more.length], [BAND, 0], 'one array, one band held')
  assert.deepEqual(sentHalves(writes), Array.from(new Uint32Array(floats.buffer), storedHalf))
  const again = wide(texture.data(floats, WIDE, HIGH, 'rgba32f'))
  assert.equal(again[0]!.source, writes[0]!.source, 'no array made for another picture')
})

test('half floats go up as the page gave them where a band is finite, a NaN’s band alone copied into the band', () => {
  const given = Uint16Array.from({ length: WIDE * HIGH * 4 }, (_, at) => toHalf((at % 101) - 50))
  given[WIDE * 4 * 70 + 3] = 0x7e00
  const writes = wide(texture.data(given, WIDE, HIGH, 'rgba16f'))
  assert.deepEqual(
    writes.map(({ source }) => (source === given.buffer ? 'page' : source.byteLength)),
    ['page', BAND, 'page'],
    'the page’s own halves but in the band of row 70',
  )
  assert.deepEqual(sentHalves(writes), Array.from(given, finiteHalf))
  assert.equal(given[WIDE * 4 * 70 + 3], 0x7e00, 'the page’s halves untouched')
})

test('half floats all finite go up in one write as the page gave them, no band', () => {
  const given = Uint16Array.from({ length: WIDE * HIGH * 4 }, (_, at) => toHalf((at % 101) - 50))
  const writes = wide(texture.data(given, WIDE, HIGH, 'rgba16f'))
  assert.deepEqual(
    writes.map(({ source, destination }) => [source === given.buffer, destination.origin]),
    [[true, [0, 0, 0]]],
  )
})

test('a colour of floats goes up widened a band at a time, no widened copy of the picture made', () => {
  const floats = Float32Array.from({ length: WIDE * HIGH * 3 }, (_, at) => at % 7)
  const map = texture.data(floats, WIDE, HIGH, 'rgb32f')
  assert.equal(textureFloats(map)!.data.buffer, floats.buffer, 'read in place, never widened whole')
  const writes = wide(map)
  const sources = new Set(writes.map(({ source }) => source))
  assert.deepEqual(
    [...sources].map((source) => source.byteLength),
    [BAND],
    'the band alone',
  )
  const sent = sentHalves(writes)
  assert.equal(sent.length, WIDE * HIGH * 4)
  const opaque = (values: number[]) => values.map((v, at) => (at % 4 === 3 ? 0x3c00 : toHalf(v)))
  assert.deepEqual(sent.slice(0, 8), opaque([0, 1, 2, 1, 3, 4, 5, 1]))
})

test('rows of floats written into a chain of half floats go up alone, converted', () => {
  const texels = new Float32Array(4 * 2 * 4),
    map = texture.data(texels, 2, 4, 'rgba32f')
  const { made, writes, scratch } = upload(map, [2, 4], 'rgba16float')
  texels.fill(9, 2 * 4 * 2, 2 * 4 * 3)
  map.writeRows(2, 2)
  scratch.fill()
  const row = writes.at(-1)!
  assert.equal(row.destination.texture, scratch.texture)
  assert.deepEqual(row.destination.origin, [0, 2, 0])
  assert.deepEqual(halvesOf(bytesOf(row)), new Array(8).fill(9), 'that row alone, in half floats')
  assert.equal(made.length, 1)
})

test('floats asking a turn go up raw as half floats, stored into the chain by its turn', () => {
  const map = texture.data(new Float32Array(4 * 4), 2, 2, 'rgba32f')
  map.flipY = true
  const { made, writes, scratch } = upload(map, [2, 2], 'rgba16float')
  const raw = made.find((descriptor) => descriptor.label === 'Trillion3D texture raw texels')
  assert.equal(raw?.format, 'rgba16float', 'half the bytes of a texture of floats')
  assert.notEqual(writes[0].destination.texture, scratch.texture, 'level 0 is the turn’s to write')
  assert.equal(scratch.chain().turn?.raw.format, 'rgba16float')
})

test('half floats bound for a chain of floats go up raw, stored into the chain by its turn', () => {
  const map = texture.data(new Uint16Array(4 * 4), 2, 2, 'rgba16f')
  const { made, scratch } = upload(map, [2, 2], 'rgba32float')
  const raw = made.find((descriptor) => descriptor.label === 'Trillion3D texture raw texels')
  assert.equal(raw?.format, 'rgba16float')
  const chain = scratch.chain()
  assert.equal(chain.turn?.flags, 0, 'a conversion asks no flip and no premultiply')
})

test('a holder names its working texture, counted apart on the device', () => {
  installGpuGlobals()
  const { device, textures } = fakeDevice(BACKEND)
  const map = texture.data(new Uint16Array(4 * 4), 2, 2, 'rgba16f')
  map.flipY = true
  const options = { map, width: 2, height: 2, format: 'rgba16float' as const, errorCode: 'NONE' }
  createTileScratch(device, { ...options, label: 'Trillion3D sky backdrop' })
  assert.deepEqual(
    textures.map(({ label }) => label),
    ['Trillion3D sky backdrop', 'Trillion3D sky backdrop raw texels'],
  )
})

test('rows of floats written in place go up alone, at the pitch of their texels', () => {
  const texels = new Float32Array(4 * 2 * 4),
    map = texture.data(texels, 2, 4, 'rgba32f')
  const { writes, scratch } = upload(map, [2, 4], 'rgba32float')
  texels.fill(9, 2 * 4 * 2, 2 * 4 * 3)
  map.writeRows(2, 2)
  scratch.fill()
  const row = writes.at(-1)!
  assert.deepEqual(row.destination.origin, [0, 2, 0])
  assert.deepEqual([...new Float32Array(bytesOf(row).buffer)], new Array(8).fill(9))
})

test('floats named as another storage, or of another count, are refused by name', () => {
  const refused: [string, ...Parameters<typeof texture.data>][] = [
    [
      'texel storage is unsupported: RGBA16F takes half floats (a Uint16Array)',
      new Float32Array(16),
      2,
      2,
      'rgba16f',
    ],
    [
      'texel storage is unsupported: RGB32F takes floats (a Float32Array)',
      new Uint16Array(12),
      2,
      2,
      'rgb32f',
    ],
    ['texel storage holds 15 values, not 2×2 RGBA32F', new Float32Array(15), 2, 2, 'rgba32f'],
    [
      'texel format rgba64f is unsupported: r, rgb, rgba, rgb16f, rgba16f, rgb32f, rgba32f only',
      new Float32Array(16),
      2,
      2,
      'rgba64f' as never,
    ],
  ]
  for (const [message, ...texels] of refused)
    assert.throws(() => upload(texture.data(...texels), [2, 2], 'rgba16float'), { message })
})

// The colour atlas's half-float lane holds texels or BC6H blocks: a page's floats take it either way,
// as they are or encoded into its blocks (`scratchBlocks.ts`).
test('a page’s floats take the colour atlas’s half-float lane, of texels or of BC6H blocks', () => {
  const floats = texture.data(new Float32Array(16), 2, 2, 'rgba32f'),
    bytes = texture.data(new Uint8Array(16), 2, 2)
  const halfLane = poolEncoding('bc7')
  const [, hdr, lossless] = tileCatalogue([floats, bytes], () => undefined, halfLane, 'color')
  assert.deepEqual([hdr.lane, hdr.tap], ['hdr', halfLane.tapOf('hdr')])
  assert.equal(lossless.lane, 'lossless', 'bytes keep the lossless lane')
  const [, asData] = tileCatalogue([floats], () => undefined, halfLane, 'data')
  assert.equal(asData.lane, 'lossless', 'a data map has no float pool: refused where it fills')
  const blocks = poolEncoding('bc7', true)
  const [, inBlocks] = tileCatalogue([floats], () => undefined, blocks, 'color')
  assert.deepEqual([inBlocks.lane, inBlocks.tap], ['hdr', blocks.tapOf('hdr')], 'encoded into them')
})

/** The float kernels of `storage` run on the CPU over `source` (rows of RGBA texels). */
function runKernels(storage: 'rgba16float' | 'rgba32float', source: number[][][], flip = false) {
  const out = new Map<string, number[]>()
  const kernels = shaderRun<{
    reduceLevel(id: number[]): void
    turnLevel(id: number[]): void
  }>(materialFloatMipWgsl(storage), ['reduceLevel', 'turnLevel'], {
    source: { load: (at: number[]) => source[at[1]][at[0]] },
    written: {
      size: [source[0].length, source.length],
      store: (at: number[], value: number[]) => out.set(`${at[0]},${at[1]}`, value),
    },
    level: { extent: [source[0].length, source.length, 0, 0] },
    FLIP: flip,
    PREMULTIPLY: false,
  })
  return { kernels, out }
}

test('a float level is the mean of the four texels above it, past white', () => {
  const texel = (v: number) => [v, v * 2, v * 4, 1]
  const { kernels, out } = runKernels('rgba32float', [
    [texel(4000), texel(8000)],
    [texel(12000), texel(16000)],
  ])
  kernels.reduceLevel([0, 0, 0])
  assert.deepEqual(out.get('0,0'), [10000, 20000, 40000, 1], 'no clamp at one, no sRGB curve')
})

test('the turn stores raw floats, held within the half range in a chain of half floats', () => {
  const big = [[[1e6, -1e6, 2, 0.5]]]
  const half = runKernels('rgba16float', big)
  half.kernels.turnLevel([0, 0, 0])
  assert.deepEqual(half.out.get('0,0'), [65504, -65504, 2, 0.5], 'never stored infinite')
  const full = runKernels('rgba32float', big)
  full.kernels.turnLevel([0, 0, 0])
  assert.deepEqual(full.out.get('0,0'), [1e6, -1e6, 2, 0.5], 'a float chain keeps the float')
})

test('a flipped turn reads the raw rows from the bottom: the last row at v = 0', () => {
  const { kernels, out } = runKernels('rgba16float', [[[1, 1, 1, 1]], [[7, 7, 7, 1]]], true)
  kernels.turnLevel([0, 0, 0])
  assert.deepEqual(out.get('0,0'), [7, 7, 7, 1])
})
