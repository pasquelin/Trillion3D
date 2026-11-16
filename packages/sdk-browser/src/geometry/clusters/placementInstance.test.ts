// A copy of a model's instances gives its placement's record its random number
// (`PLACEMENT_INFO.at.random`) and its object's fade group above the marked depth's bits
// (`PLACEMENT_FADE_SHIFT`, the reference's `InstancingFadeOutParams` of a primitive), with the
// centre of the whole copy its fade is measured to (`wpoCentre`), in the 48 bytes the record held:
// a placement of no copy carries none. The decode of a session that draws copies copies the random,
// and its group's word of the table the session sends (`fades`), into the drawn cluster's record
// (`PageInfo.random`, `PageInfo.fade`, two half floats), for a copy alone; the decode of a session
// that draws none is the decode it ever was, binding no table more.
import test from 'node:test'
import assert from 'node:assert/strict'
import { placementWords } from './placementInfo.fixture.ts'
import { createPlacementInfo } from './placementInfo.ts'
import { createPlacementRows } from '../../placement/rows/rows.ts'
import { seatInstanceData } from '../../session/world/models/copySeat.ts'
import { fromHalf, toHalf } from '../../../../math/src/float/half.ts'
import { decodeSource } from '../../visibility/decode/decodeWgsl.ts'
import {
  PLACEMENT_FADE_SHIFT,
  PLACEMENT_INFO,
  PLACEMENT_INFO_BYTES,
  PLACEMENT_INFO_PLAIN,
} from '../dag/info/placementInfoLayout.ts'
import { PAGE_INFO, PAGE_INFO_PLAIN } from '../../visibility/pageInfo.ts'

/** Three placements: the first of no row, the second a copy of fade group 3 drawing 0.25, the
 *  third a copy of no fade drawing 0.75. */
function copies() {
  const rows = createPlacementRows(4)
  seatInstanceData(rows, 1, 0.25, 3)
  seatInstanceData(rows, 2, 0.75, 0)
  return [undefined, { rows, index: 1 }, { rows, index: 2 }]
}

const NONE = [undefined, undefined, undefined]
const floats = (words: number[]) => [...new Float32Array(new Uint32Array(words).buffer)]

test('a copy carries its random number and its fade group in the record’s 48 bytes; any other none', () => {
  assert.equal(PLACEMENT_INFO_BYTES, 48, 'no word more than before a copy carried any')
  const placed = copies()
  assert.deepEqual(floats(placementWords(NONE, 'random', placed)), [0, 0.25, 0.75])
  assert.deepEqual(placementWords(NONE, 'markedDepth', placed), [0, 3 << PLACEMENT_FADE_SHIFT, 0])
  // An object's marked depth word keeps its 17 bits beside the group.
  const depth = { markedDepth: 0x1_0207, centre: [0, 0, 0] } as never
  assert.deepEqual(placementWords([depth, depth], 'markedDepth', placed.slice(0, 2)), [
    0x1_0207,
    (0x1_0207 | (3 << PLACEMENT_FADE_SHIFT)) >>> 0,
  ])
  // The largest marked depth word (its stencil, its write mask and its switch: 17 bits) beside the
  // last group: neither touches the other.
  const rows = createPlacementRows(2)
  seatInstanceData(rows, 1, 0.5, 0x7fff)
  const full = { markedDepth: 0x1_ffff, centre: [0, 0, 0] } as never
  const [, word] = placementWords([full, full], 'markedDepth', [undefined, { rows, index: 1 }])
  assert.deepEqual([word! & 0x1_ffff, word! >>> 17], [0x1_ffff, 0x7fff])
})

test('a copy that fades carries the centre of its bounds, which its fade is measured to', () => {
  const centres = [undefined, [1, 2, 3], [4, 5, 6]]
  const centreOf = (rank: number) =>
    [0, 1, 2].map((a) => floats(placementWords(NONE, 'wpoCentre', copies(), centres, a))[rank])
  assert.deepEqual(centreOf(1), [1, 2, 3], 'a copy of a group')
  assert.deepEqual(centreOf(2), [0, 0, 0], 'a copy of no fade: its object’s, none here')
})

test('the half floats the decode reads keep a fade within a part in two thousand', () => {
  for (const value of [0.05, 1 / 20, 40, 1500, 20_000]) {
    const back = fromHalf(toHalf(value))
    assert.ok(Math.abs(back - value) <= value / 2048, `${value} read back as ${back}`)
  }
})

test('the copies’ decode reads a copy’s random, centre and group’s word for a copy alone; a session of no copy runs the decode it ever ran', () => {
  const plain = decodeSource(),
    copies = decodeSource(true)
  const copy =
    / let fade=p\.markedDepth>>17u;\s*if\(p\.random!=0\.0\|\|fade!=0u\)\{\s*page\.random=p\.random;\s*page\.wpoCentre=p\.wpoCentre;\s*if\(fade!=0u&&fade<arrayLength\(&fades\)\)\{page\.fade=fades\[fade\];\}\s*\}\n/
  const binding = '@group(0) @binding(7) var<storage,read> fades:array<u32>;\n'
  assert.match(copies, copy)
  assert.ok(copies.includes(binding), 'the copies’ decode binds the fade groups')
  // The records' structs name a copy's words in the copies' decode alone, in their padding.
  const unnamed = copies
    .replace(copy, '')
    .replace(binding, '')
    .replace(PAGE_INFO.wgsl, PAGE_INFO_PLAIN.wgsl)
    .replace(PLACEMENT_INFO.wgsl, PLACEMENT_INFO_PLAIN.wgsl)
  assert.equal(unnamed, plain, 'nothing else differs')
  assert.ok(plain.includes(PAGE_INFO_PLAIN.wgsl) && plain.includes(PLACEMENT_INFO_PLAIN.wgsl))
  // The decode of a session that draws no copy: the placement's words the decode read before a
  // copy carried any, and no table of fade groups.
  const read = (source: string) => [...new Set(source.match(/\bp\.\w+/g))].sort()
  assert.deepEqual(read(plain), [
    'p.deform',
    'p.infoShift',
    'p.outputs',
    'p.pageBase',
    'p.switches',
    'p.wpoCentre',
    'p.wpoDisableSq',
    'p.wpoMost',
  ])
  assert.doesNotMatch(plain, /fades|PLACEMENT_FADE_SHIFT|page\.random|page\.fade/)
})

test('a record of a copy tells the session it draws copies; a record of none tells nothing', () => {
  const info = createPlacementInfo()
  let told = 0
  const rows = createPlacementRows(3)
  seatInstanceData(rows, 1, 0.25, 0)
  const placed = [undefined, { rows, index: 1 }, { rows, index: 2 }]
  info.bind({
    ...{ deformWord: () => 0, offsets: () => undefined, hlod: () => 0, infoShift: () => 0 },
    ...{ pageBase: () => 0, outputs: () => undefined, pageCount: () => 0, centre: () => {} },
    row: (rank) => placed[rank],
    drawsCopy: () => void told++,
    cullMoved: () => {},
    layer: () => 0,
  })
  info.markAll(3)
  const device = { queue: { writeBuffer() {} } } as unknown as GPUDevice
  const buffer = { size: 3 * PLACEMENT_INFO_BYTES } as GPUBuffer
  info.flush(device, buffer, buffer, true)
  assert.equal(told, 1, 'the copy’s record alone')
})

test('a record tells whether its copy fades and when the point it is culled at moves; one made as it was tells nothing', () => {
  const rows = createPlacementRows(4)
  seatInstanceData(rows, 1, 0.25, 3)
  seatInstanceData(rows, 2, 0.75, 0)
  const placed = [undefined, { rows, index: 1 }, { rows, index: 2 }]
  const fades: boolean[] = [],
    moved: number[] = []
  let centre = [0, 5, 0]
  const info = createPlacementInfo()
  info.bind({
    deformWord: () => 0,
    offsets: () => undefined,
    hlod: () => 0,
    infoShift: () => 0,
    pageBase: () => 0,
    outputs: () => undefined,
    pageCount: () => 0,
    row: (rank) => placed[rank],
    centre: (_rank, into) => into.set(centre),
    drawsCopy: (fade) => void fades.push(fade),
    cullMoved: (rank) => void moved.push(rank),
    layer: () => 0,
  })
  const device = { queue: { writeBuffer() {} } } as unknown as GPUDevice
  const records = { size: 4 * PLACEMENT_INFO_BYTES } as GPUBuffer
  const flush = () => info.flush(device, records, { size: 0 } as GPUBuffer, false)
  info.markAll(3)
  flush()
  assert.deepEqual([fades, moved], [[true, false], [1]], 'the copy that fades: its point is new')
  info.mark(1)
  flush()
  assert.deepEqual(moved, [1], 'made as it was: nothing')
  centre = [0, 6, 0]
  info.mark(1)
  flush()
  assert.deepEqual(moved, [1, 1], 'its copy’s centre moved')
  seatInstanceData(rows, 1, 0.25, 0)
  info.mark(1)
  flush()
  assert.deepEqual(moved, [1, 1, 1], 'it left its fade group')
  assert.equal(fades.at(-1), false, 'and fades no more')
})
