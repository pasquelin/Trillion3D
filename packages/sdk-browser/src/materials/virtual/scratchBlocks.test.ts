// A page's floats worn as a colour map in a session whose half-float pool holds BC6H blocks are
// encoded into BC6H on the GPU, as Unreal adapts a texture into such a pool
// (`VirtualTextureAdapter.usf`): mode 11 blocks — read back through the engine's own decoder from
// the CPU twin of the encoder —, each level's rows of blocks 256 bytes apart in one buffer, encoded
// after the mips, and a tile or a tail copied from the buffer into the pool, whole blocks. No pool
// of texels opened, no chain taken off its blocks, nothing refused.
import test from 'node:test'
import assert from 'node:assert/strict'
import { bc6hBlockOf } from '../texture/bc6hBlock.fixture.ts'
import { decodeBc6hLevel } from '../texture/blockDecodeMore.ts'
import { BC6H_ENCODE_CODE, BC6H_ENCODE_ENTRY } from '../texture/bc6hWgsl.ts'
import { fromHalf } from '../../../../math/src/float/half.ts'
import { shaderRun } from '../texture/shaderRun.fixture.ts'
import { createTileScratch } from './scratch.ts'
import { BC6H_POOL } from '../texture/bc6hEncoder.ts'
import { tileRegion } from './write.ts'
import { texture } from '../live/index.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'

type Rgb = [number, number, number]

/** The light the engine's decoder reads back of `texels` encoded by the CPU twin, texel by texel. */
function roundTrip(texels: Rgb[]) {
  const words = Uint32Array.from(bc6hBlockOf(texels))
  const halves = new Uint16Array(decodeBc6hLevel(new Uint8Array(words.buffer), 4, 4).buffer)
  return texels.map((_, t) => [0, 1, 2].map((c) => fromHalf(halves[t * 4 + c]!)))
}

/** Whether `read` is `want` within `share` of it, or of the block's most light. */
const near = (read: number, want: number, most: number, share: number) =>
  Math.abs(read - want) <= share * Math.max(want, most / 15)

test('a block is mode 11, its light read back by the decoder along the line of its endpoints', () => {
  // Within one octave, where a half float's bits run as its light does.
  const ramp = Array.from({ length: 16 }, (_, t): Rgb => [4 + t * 0.2, 4 + t * 0.1, 4 + t * 0.25])
  const block = bc6hBlockOf(ramp)
  assert.equal(block[0] & 0x1f, 3, 'the header names mode 11')
  const read = roundTrip(ramp)
  ramp.forEach((want, t) =>
    want.forEach((value, c) =>
      assert.ok(near(read[t]![c]!, value, 7.75, 0.12), `texel ${t} channel ${c}: ${read[t]![c]}`),
    ),
  )
  // Light past white, as a sky's sun: kept, in what a half float holds.
  const bright: Rgb[] = Array.from({ length: 16 }, (_, t) => [t < 8 ? 0.5 : 2000, 1, 1])
  const back = roundTrip(bright)
  assert.ok(near(back[15]![0]!, 2000, 2000, 0.05), `${back[15]![0]}`)
  assert.ok(near(back[0]![0]!, 0.5, 0.5, 0.05), `${back[0]![0]}`)
})

test('a block of one colour reads back that colour, every index 0; the first texel’s index is under eight', () => {
  const grey: Rgb[] = Array.from({ length: 16 }, () => [3, 3, 3])
  const block = bc6hBlockOf(grey)
  assert.equal(block[2] >>> 1, 0)
  assert.equal(block[3], 0)
  for (const texel of roundTrip(grey))
    for (const value of texel) assert.ok(near(value, 3, 3, 0.04), `${value}`)
  // The brightest texel first: the endpoints swap, its index 0 in the three bits it holds.
  const falling = Array.from({ length: 16 }, (_, t): Rgb => [16 - t, 16 - t, 16 - t])
  const swapped = bc6hBlockOf(falling)
  assert.equal((swapped[2] >>> 1) & 7, 0)
  assert.ok(((swapped[0] >>> 5) & 0x3ff) > ((swapped[1] >>> 3) & 0x3ff), 'the brighter end first')
  assert.ok(near(roundTrip(falling)[0]![0]!, 16, 16, 0.05))
})

test('the GPU encoder is the CPU twin’s rule: mode 11, the same steps, rows 256 bytes apart', () => {
  for (const step of [
    `fn ${BC6H_ENCODE_ENTRY}`,
    'pack2x16float',
    '*1024.0/31744.0',
    'along*14.93333+0.03333+0.5',
    '3u|(e0.x<<5u)|(e0.y<<15u)|(e0.z<<25u)',
    '(e0.z>>7u)|(e1.x<<3u)|(e1.y<<13u)|(e1.z<<23u)',
    '(e1.z>>9u)|(indexOf(texels[0],axis,p0,p1)<<1u)',
    'blocks[id.y*((across+15u)&0xfffffff0u)+id.x]',
  ])
    assert.ok(BC6H_ENCODE_CODE.includes(step), step)
})

test('the GPU encoder’s own text, run in JavaScript, writes the CPU twin’s blocks at their places, an edge block reading its last texels again', () => {
  const [width, height] = [6, 5]
  const light = (x: number, y: number): Rgb => [4 + x * 0.5 + y * 0.25, 4 + y * 0.3, 5 + x * 0.1]
  const blocks: number[][] = []
  const kernels = shaderRun<{ encodeBc6hBlocks(id: number[]): void }>(
    BC6H_ENCODE_CODE,
    [BC6H_ENCODE_ENTRY],
    {
      level: { size: [width, height], load: (at: number[]) => [...light(at[0]!, at[1]!), 1] },
      blocks,
    },
  )
  for (let by = 0; by < 3; by++)
    for (let bx = 0; bx < 3; bx++) kernels.encodeBc6hBlocks([bx, by, 0])
  // Two blocks across and two down, a row of blocks sixteen apart: 256 bytes.
  for (let by = 0; by < 2; by++)
    for (let bx = 0; bx < 2; bx++) {
      const texels = Array.from({ length: 16 }, (_, t) =>
        light(Math.min(bx * 4 + (t & 3), width - 1), Math.min(by * 4 + (t >> 2), height - 1)),
      )
      assert.deepEqual(blocks[by * 16 + bx], bc6hBlockOf(texels), `block ${bx}, ${by}`)
    }
  assert.equal(blocks[2], undefined, 'nothing past the level’s blocks')
})

/** A working texture of a page's floats, `width` × `height`, bound for a pool of BC6H blocks. */
function bc6hScratch(width: number, height: number) {
  installGpuGlobals()
  const kit = fakeDevice(BACKEND)
  const map = texture.data(new Float32Array(width * height * 4).fill(2), width, height, 'rgba32f')
  const scratch = createTileScratch(kit.device, {
    map,
    width,
    height,
    format: BC6H_POOL,
    errorCode: 'NONE',
  })
  return { kit, scratch }
}

test('floats bound for a pool of BC6H blocks fill a chain of half floats, refused nowhere', () => {
  const { kit, scratch } = bc6hScratch(6, 5)
  assert.equal(scratch.texture.format, 'rgba16float')
  const buffer = kit.buffers.find(({ label }) => label === 'Trillion3D texture BC6H blocks')!
  // Levels 6×5, 3×2, 1×1: two rows of two blocks, one of one, one of one — 256 bytes a row.
  assert.equal(buffer.size, 256 * (2 + 1 + 1))
  assert.ok(buffer.usage & GPUBufferUsage.COPY_SRC)
  scratch.destroy()
})

test('each level is encoded after the mips, then a tile and a tail go into the pool from the buffer', async () => {
  const { kit, scratch } = bc6hScratch(6, 5)
  const { device } = kit
  for (let tries = 0; tries < 20 && !scratch.ready(); tries++)
    await new Promise((done) => setImmediate(done))
  assert.equal(scratch.ready(), true, 'the encoder compiled with the levels’ program')
  const encoder = device.createCommandEncoder()
  scratch.reduce(encoder)
  const entries = kit.dispatches.map(({ entryPoint }) => entryPoint)
  const encoded = entries.filter((entry) => entry === BC6H_ENCODE_ENTRY)
  assert.equal(encoded.length, 3, 'one dispatch a level')
  assert.ok(
    entries.lastIndexOf('reduceLevel') < entries.indexOf(BC6H_ENCODE_ENTRY),
    'after the mips',
  )
  const pool = device.createTexture({
    size: { width: 1024, height: 1024, depthOrArrayLayers: 2 },
    format: BC6H_POOL,
    usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
  })
  const place = { x: 1, y: 0, layer: 1 }
  scratch.copyTile(encoder, pool, place, 0, tileRegion(6, 5, 0, 0))
  const [tile] = kit.textureBufferCopies.splice(0)
  const from = tile!.source as GPUTexelCopyBufferInfo
  assert.equal(from.offset, 0)
  assert.equal(from.bytesPerRow, 256)
  assert.deepEqual(tile!.size, [8, 8, 1], 'whole blocks over the level’s 6 × 5')
  assert.deepEqual((tile!.destination as GPUTexelCopyTextureInfo).origin, [136 + 4, 4, 1])
  scratch.copyTail(encoder, pool, place, 1, 2)
  const tail = kit.textureBufferCopies.splice(0)
  assert.deepEqual(
    tail.map(({ source }) => (source as GPUTexelCopyBufferInfo).offset),
    [512, 768],
    'levels 1 and 2 from their rows',
  )
  assert.deepEqual(
    tail.map(({ size }) => size),
    [
      [4, 4, 1],
      [4, 4, 1],
    ],
  )
  scratch.destroy()
})
