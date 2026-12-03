import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createWebgpuTilePageTable,
  PAGE_FILTER_SHIFT,
  PAGE_HEADER_WORDS,
  PAGE_SLOT_WORDS,
  PAGE_TRANSFORM_WORD,
  SIBLING_CAP,
  SIBLING_DATA,
  siblingList,
  siblingsAt,
  SLOT_BIAS_SHIFT,
  SLOT_BIAS_STEPS,
  slotHeader,
} from './pageTable.ts'
import { SAMPLE_MAG_NEAREST, SAMPLE_TRANSFORMED } from '../../texture/sampling.ts'
import type { Texture } from '../../../../../sdk-core/src/texture/contract.ts'
import { slotSampled } from '../sampling/samplingHeaders.ts'
import {
  entryLevel,
  MAX_LEVELS,
  packEntry,
  POOL_MAX_LAYERS,
  tileLayout,
} from '../../texture/tiles.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { FakeWrite } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { entryPlace } from '../../texture/tiles.fixture.ts'
import { lcgRandom } from '../../../../../math/src/sequence/random.ts'

/** The writes of a device, in words: first word written, and the word count or -1 for all. */
const words = (writes: FakeWrite[]) =>
  writes.map(({ offset, size }) => [offset / 4, size ?? -1] as [number, number])

const layouts = () => [tileLayout(1, 1), tileLayout(2048, 1024), tileLayout(512, 512)]

test('every tile of mixed textures, many with no streamed tile, is found from its rank', () => {
  const { device } = fakeDevice()
  const next = lcgRandom(21)
  for (let round = 0; round < 12; round++) {
    const sizes = [1, 64, 256, 512, 1024, 4096]
    const textures = Array.from({ length: 1 + Math.floor(next() * 60) }, () =>
      tileLayout(
        sizes[Math.floor(next() * sizes.length)],
        sizes[Math.floor(next() * sizes.length)],
      ),
    )
    const table = createWebgpuTilePageTable(device, textures, { kind: 'color', feedbackOffset: 7 })
    let rank = 7
    textures.forEach((layout, slot) => {
      for (let level = 0; level < layout.tail; level++)
        for (let ty = 0; ty < layout.down[level]; ty++)
          for (let tx = 0; tx < layout.across[level]; tx++, rank++) {
            const key = { slot, level, tx, ty }
            assert.equal(table.feedbackIndexOf(key), rank)
            assert.deepEqual(table.tileOf(rank), key, `round ${round}, rank ${rank}`)
          }
    })
    assert.equal(rank - 7, table.entries)
  }
})

test('the table lays out headers, levels and entries, and finds a tile from its feedback rank', () => {
  const { device } = fakeDevice()
  const table = createWebgpuTilePageTable(device, layouts(), {
    kind: 'color',
    feedbackOffset: 1000,
  })
  // 2048×1024: 16×8 + 8×4 + 4×2 + 2×1 + 1×1 = 171 entries; 512²: 4×4 + 2×2 + 1 = 21.
  assert.equal(table.entries, 171 + 21)
  const w = table.words
  assert.equal(w[0], 1000)
  assert.equal(w[1], 3)
  assert.equal(w[3], PAGE_HEADER_WORDS + 3 * PAGE_SLOT_WORDS)
  assert.equal(
    w[2],
    w[3] + 3 * (MAX_LEVELS + SIBLING_CAP),
    'the siblings between the levels and the entries',
  )
  const second = PAGE_HEADER_WORDS + PAGE_SLOT_WORDS
  assert.equal(w[second], 2048 | (1024 << 16))
  assert.equal(w[second + 1], 5, 'queue of 2048×1024: level 5, 64×32')
  assert.equal(w[second + 2], 11)
  assert.equal(w[w[3] + 1 * MAX_LEVELS + 1], w[2] + 128, 'level 1 of texture 1, absolute')
  const key = { slot: 2, level: 1, tx: 1, ty: 1 }
  assert.equal(table.feedbackIndexOf(key), 1000 + 171 + 16 + 3)
  assert.deepEqual(table.tileOf(1000 + 171 + 16 + 3), key)
  assert.deepEqual(table.tileOf(1000 + 170), { slot: 1, level: 4, tx: 0, ty: 0 })
  assert.throws(() => table.tileOf(999), /TEXTURE_FEEDBACK_INDEX/)
  assert.throws(() => table.entryOf({ slot: 2, level: 3, tx: 0, ty: 0 }), /TEXTURE_TILE_IN_TAIL/)
  assert.throws(
    () => table.entryOf({ slot: 2, level: 0, tx: 4, ty: 0 }),
    /TEXTURE_TILE_OUT_OF_LEVEL/,
  )
})

test('an arriving tile serves still-finer entries with no tile; a finer one does not yield them', () => {
  const { device } = fakeDevice()
  const table = createWebgpuTilePageTable(device, layouts(), { kind: 'color', feedbackOffset: 0 })
  const at = (level: number, tx: number, ty: number) => table.entryOf({ slot: 2, level, tx, ty })
  const fine = { x: 3, y: 0, layer: 0 },
    coarse = { x: 9, y: 9, layer: 1 }
  table.setTile({ slot: 2, level: 0, tx: 1, ty: 0 }, fine)
  table.setTile({ slot: 2, level: 2, tx: 0, ty: 0 }, coarse)
  assert.equal(at(2, 0, 0), packEntry(coarse, 2))
  assert.equal(at(1, 1, 1), packEntry(coarse, 2), 'served by the coarse one, level 2')
  assert.equal(at(0, 0, 0), packEntry(coarse, 2))
  assert.equal(at(0, 1, 0), packEntry(fine, 0), 'the fine one keeps its place')
  // A level-1 tile arrives: it takes its descendants from the coarse one, not from the fine one.
  const middle = { x: 5, y: 5, layer: 0 }
  table.setTile({ slot: 2, level: 1, tx: 0, ty: 0 }, middle)
  assert.equal(at(0, 0, 0), packEntry(middle, 1))
  assert.equal(at(0, 1, 0), packEntry(fine, 0))
  assert.equal(at(0, 2, 0), packEntry(coarse, 2), 'outside the quarter of the level-1 tile')
})

test('a leaving tile gives its entries back to the finest resident ancestor, or to the queue', () => {
  const { device, writes } = fakeDevice()
  const table = createWebgpuTilePageTable(device, layouts(), { kind: 'data', feedbackOffset: 0 })
  const at = (level: number, tx: number, ty: number) => table.entryOf({ slot: 2, level, tx, ty })
  const coarse = { x: 1, y: 1, layer: 0 },
    middle = { x: 2, y: 2, layer: 0 }
  table.setTile({ slot: 2, level: 2, tx: 0, ty: 0 }, coarse)
  table.setTile({ slot: 2, level: 1, tx: 1, ty: 1 }, middle)
  table.flush(device)
  assert.equal(at(0, 3, 3), packEntry(middle, 1))
  table.clearTile({ slot: 2, level: 1, tx: 1, ty: 1 })
  assert.equal(at(1, 1, 1), packEntry(coarse, 2))
  assert.equal(at(0, 3, 3), packEntry(coarse, 2))
  table.clearTile({ slot: 2, level: 2, tx: 0, ty: 0 })
  assert.equal(at(2, 0, 0), 0, 'nothing streamed any more: the queue')
  assert.equal(at(0, 0, 0), 0)
  writes.length = 0
  table.flush(device)
  assert.equal(writes.length, 1, 'one write per touched texture')
  const [from, size] = words(writes)[0]
  assert.equal(from, table.words[2] + 171, 'from the first entry of texture 2')
  assert.equal(size, 21)
  table.flush(device)
  assert.equal(writes.length, 1, 'nothing to send when nothing has moved')
})

// At 769 texels, level 0 has 7 tiles and level 1 only 3: tile 6 has no parent on level 1.
// Its departure gives its entry back to level 2, the finest ancestor that exists — the one whose
// descent reaches it —, where develop threw `TEXTURE_TILE_OUT_OF_LEVEL`.
test('an orphan edge tile leaves to its finest existing ancestor', () => {
  const { device } = fakeDevice()
  const table = createWebgpuTilePageTable(device, [tileLayout(769, 769)], {
    kind: 'color',
    feedbackOffset: 0,
  })
  const at = (level: number, tx: number) => table.entryOf({ slot: 0, level, tx, ty: 0 })
  const coarse = { x: 1, y: 0, layer: 0 },
    middle = { x: 2, y: 0, layer: 0 },
    orphan = { slot: 0, level: 0, tx: 6, ty: 0 }
  table.setTile({ slot: 0, level: 2, tx: 1, ty: 0 }, coarse)
  table.setTile({ slot: 0, level: 1, tx: 2, ty: 0 }, middle)
  assert.equal(at(0, 6), packEntry(coarse, 2), 'the level-1 tile does not reach the orphan')
  table.setTile(orphan, { x: 3, y: 0, layer: 0 })
  table.clearTile(orphan)
  assert.equal(at(0, 6), packEntry(coarse, 2))
  table.clearTile({ slot: 0, level: 2, tx: 1, ty: 0 })
  assert.equal(at(0, 6), 0, 'its ancestor gone, the queue')
})

// A place past layer 255 — a device grants the adapter's array layers — keeps its layer, its
// queue's lane and its entry's level: no field spills into the next.
test("a texture's queue is posted in its header with its lane, and sent alone", () => {
  const { device, writes } = fakeDevice()
  const table = createWebgpuTilePageTable(device, layouts(), { kind: 'color', feedbackOffset: 0 })
  writes.length = 0
  const place = { x: 29, y: 2, layer: POOL_MAX_LAYERS - 1 }
  table.setTail(1, place, 2)
  table.flush(device)
  assert.deepEqual(words(writes), [[PAGE_HEADER_WORDS + PAGE_SLOT_WORDS + 3, 1]])
  const tail = table.words[PAGE_HEADER_WORDS + PAGE_SLOT_WORDS + 3]
  assert.deepEqual([entryPlace(tail), tail >>> 24], [place, 2])
  const word = packEntry(place, 3)
  assert.equal(entryLevel(word), 3)
  assert.deepEqual(entryPlace(word), place)
})

// The filter word shares the last-level word the shader already reads, so a texture
// at the defaults reads no more words than before; its transform follows, fetched only when set.
test("a texture's sampling rides in its header, and only the words that moved are sent", () => {
  const { device, writes } = fakeDevice()
  const table = createWebgpuTilePageTable(device, layouts(), { kind: 'color', feedbackOffset: 0 })
  const map = {
    wrapS: 'clamp',
    wrapT: 'clamp',
    magFilter: 'linear',
    minFilter: 'linearMipLinear',
    anisotropy: 1,
    transform: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  } as unknown as Texture & { transform: number[]; magFilter: string }
  const header = PAGE_HEADER_WORDS + 2 * PAGE_SLOT_WORDS,
    last = layouts()[2].last,
    transform = header + PAGE_TRANSFORM_WORD
  table.setSampling(2, map)
  table.flush(device)
  assert.equal(table.words[header + 2], last, 'the defaults leave the last-level word as it was')
  assert.equal(slotSampled(table, 2), false, 'the default read')
  writes.length = 0
  assert.equal(table.setSampling(2, map), false, 'nothing moved')
  table.flush(device)
  assert.deepEqual(words(writes), [], 'nothing moved, nothing sent')
  map.magFilter = 'nearest'
  map.transform[0] = map.transform[4] = 4
  assert.equal(table.setSampling(2, map), true)
  table.flush(device)
  assert.deepEqual(
    words(writes),
    [[header + 2, 6]],
    'the filter word to the second scale, one span',
  )
  assert.equal(
    table.words[header + 2],
    last | ((SAMPLE_MAG_NEAREST | SAMPLE_TRANSFORMED) << PAGE_FILTER_SHIFT),
  )
  assert.deepEqual([...new Float32Array(table.words.buffer, transform * 4, 6)], [4, 0, 0, 4, 0, 0])
  assert.equal(slotSampled(table, 2), true, 'read through its filter rule')
  writes.length = 0
  map.transform[6] = 0.5
  table.setSampling(2, map)
  table.flush(device)
  assert.deepEqual(words(writes), [[transform + 4, 1]], 'an offset alone sends its word')
})

test('the residency bias of a texture is in sixteenths of a level above its first tail level, written once and sent with the next flush', () => {
  const { device, writes } = fakeDevice()
  const table = createWebgpuTilePageTable(device, layouts(), { kind: 'color', feedbackOffset: 0 })
  table.flush(device)
  writes.length = 0
  const word = slotHeader(1) + 1,
    tail = table.words[word]
  table.setSlotBias(1, 1.5)
  table.setSlotBias(1, 1.5)
  table.flush(device)
  assert.equal(table.words[word], tail | ((1.5 * SLOT_BIAS_STEPS) << SLOT_BIAS_SHIFT))
  assert.equal(writes.length, 1, 'one write: the same bias twice moves nothing')
  assert.equal(words(writes)[0][0], word)
  table.flush(device)
  assert.equal(writes.length, 1, 'nothing moved since')
})

test('a texture lists its siblings between its levels and the entries; a word that did not move is not sent', () => {
  const { device } = fakeDevice()
  const table = createWebgpuTilePageTable(device as unknown as GPUDevice, layouts(), {
    kind: 'color',
    feedbackOffset: 0,
  })
  const listed = [2, 1 | SIBLING_DATA]
  assert.equal(table.setSiblings(1, listed), true)
  const at = siblingsAt(table.words, 1)
  assert.deepEqual(
    [...table.words.subarray(at, at + SIBLING_CAP)],
    [2, (1 | SIBLING_DATA) >>> 0, 0, 0, 0, 0, 0, 0],
  )
  assert.equal(table.setSiblings(1, listed), false, 'the same list: nothing moved')
  assert.equal(table.words[siblingsAt(table.words, 2)], 0, 'the next texture lists none')
  assert.deepEqual(
    siblingList(table.words, 1),
    listed.map((word) => word >>> 0),
    'read back to its zero end',
  )
  table.setSiblings(1, [])
  assert.equal(table.words[at], 0, 'a list given back ends at its first word')
})
