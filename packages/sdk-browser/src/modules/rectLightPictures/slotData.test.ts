// The words the atlas's passes read: slot buffers, the picture's share, the pass's figures, and the slots a mip level still holds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { freeSlot, type AtlasRect, type Point } from './layout.ts'
import {
  FIGURE_BYTES,
  slotWords,
  writeAddSlots,
  writeCopySlots,
  writeFigures,
  writeFilterSlots,
} from './slotData.ts'

const rect = (x: number, y: number, w: number, h: number): AtlasRect => ({
  origin: { x, y },
  size: { x: w, y: h },
})

test('a slot is four words, its origin then its size, and an empty list is one zero slot a buffer can bind', () => {
  assert.deepEqual([...slotWords([rect(1, 2, 3, 4), rect(5, 6, 7, 8)])], [1, 2, 3, 4, 5, 6, 7, 8])
  assert.deepEqual([...slotWords([])], [0, 0, 0, 0])
})

test('the add pass reads each slot’s rectangle and its picture’s share and offset, four words a slot', () => {
  const a = freeSlot()
  a.rect = rect(1, 2, 3, 4)
  a.scaleOffset = [0.5, 0.25, 0.125, 0.75]
  const b = freeSlot()
  b.rect = rect(5, 6, 7, 8)
  const rects = new Uint32Array(8),
    shares = new Float32Array(8)
  writeAddSlots([a, b], rects, shares)
  assert.deepEqual([...rects], [1, 2, 3, 4, 5, 6, 7, 8])
  assert.deepEqual([...shares], [0.5, 0.25, 0.125, 0.75, 1, 1, 0, 0])
})

test('the pass’s figures are laid out as the shader reads them', () => {
  const f = new Float32Array(FIGURE_BYTES / 4)
  const i = new Int32Array(f.buffer)
  writeFigures(
    {
      atlasX: 256,
      atlasY: 128,
      hasScaleOffset: true,
      mipBias: 2,
      mip: 3,
      quality: 1,
      sourceX: 512,
      sourceY: 256,
    },
    f,
    i,
  )
  assert.deepEqual([f[0], f[1]], [256, 128])
  assert.deepEqual([i[2], i[3], i[4], i[5]], [1, 2, 3, 1])
  assert.deepEqual([f[6], f[7]], [512, 256])
})

test('a mip level is held by a slot while both sides keep more than one texel', () => {
  const holds = (size: Point, mip: number) => {
    const origin = { x: 0, y: 0 }
    const copy = {
      id: 0,
      srcOrigin: origin,
      dstOrigin: origin,
      size,
      source: { width: 1, height: 1 },
    }
    return writeCopySlots([copy], mip, new Uint32Array(4), new Uint32Array(4)) === 1
  }
  assert.equal(holds({ x: 64, y: 64 }, 5), true)
  assert.equal(holds({ x: 64, y: 64 }, 6), false)
  assert.equal(holds({ x: 256, y: 16 }, 3), true)
  assert.equal(holds({ x: 256, y: 16 }, 4), false)
})

test('the slots copied at a level are where they were and where they go, at that level’s size', () => {
  const copies = [
    {
      id: 0,
      srcOrigin: { x: 0, y: 0 },
      dstOrigin: { x: 64, y: 32 },
      size: { x: 64, y: 64 },
      source: { width: 1, height: 1 },
    },
    {
      id: 1,
      srcOrigin: { x: 64, y: 0 },
      dstOrigin: { x: 0, y: 0 },
      size: { x: 8, y: 8 },
      source: { width: 1, height: 1 },
    },
  ]
  const to = new Uint32Array(8),
    from = new Uint32Array(8)
  assert.equal(writeCopySlots(copies, 0, to, from), 2)
  assert.equal(writeCopySlots(copies, 2, to, from), 2)
  assert.deepEqual([...to.subarray(0, 4)], [16, 8, 16, 16])
  assert.deepEqual([...from.subarray(0, 4)], [0, 0, 16, 16])
  assert.equal(writeCopySlots(copies, 3, to, from), 1, 'the 8 by 8 slot has no level 3')
})

test('a level is filtered from the one over it, for the slots that hold it', () => {
  const slot = freeSlot()
  slot.rect = rect(64, 128, 32, 32)
  const to = new Uint32Array(4),
    from = new Uint32Array(4)
  assert.equal(writeFilterSlots([slot], 1, to, from), 1)
  assert.deepEqual([...from], [64, 128, 32, 32])
  assert.deepEqual([...to], [32, 64, 16, 16])
  assert.equal(writeFilterSlots([slot], 5, to, from), 0)
})
