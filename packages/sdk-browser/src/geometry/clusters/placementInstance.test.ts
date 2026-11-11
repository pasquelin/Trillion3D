// A copy of a model's instances gives its placement's record its random number
// (`PLACEMENT_INFO.at.random`) and its object's fade group above the custom depth's bits
// (`PLACEMENT_FADE_SHIFT`, the reference's `InstancingFadeOutParams` of a primitive), with the
// centre of its bounds its fade is measured to (`wpoCentre`), in the 48 bytes the record held: a
// placement of no copy carries none, its switch (`PLACEMENT_COPY`) saying so. The decode copies the
// random, and its group's word of the table the session sends (`fades`), into the drawn cluster's
// record (`PageInfo.random`, `PageInfo.fade`, two half floats), for a copy alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { placementWords } from './placementInfo.fixture.ts'
import { createPlacementRows } from '../../placement/rows/rows.ts'
import { seatInstanceData } from '../../session/world/models/copyData.ts'
import { fromHalf, toHalf } from '../../../../math/src/float/half.ts'
import { decodeSource } from '../../visibility/decode/decodeWgsl.ts'
import {
  PLACEMENT_COPY,
  PLACEMENT_FADE_SHIFT,
  PLACEMENT_INFO_BYTES,
} from '../dag/info/placementInfoLayout.ts'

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
  assert.deepEqual(placementWords(NONE, 'customDepth', placed), [0, 3 << PLACEMENT_FADE_SHIFT, 0])
  // An object's custom depth word keeps its 17 bits beside the group.
  const depth = { customDepth: 0x1_0207, centre: [0, 0, 0] } as never
  assert.deepEqual(placementWords([depth, depth], 'customDepth', placed.slice(0, 2)), [
    0x1_0207,
    (0x1_0207 | (3 << PLACEMENT_FADE_SHIFT)) >>> 0,
  ])
  // The largest custom depth word (its stencil, its write mask and its switch: 17 bits) beside the
  // last group: neither touches the other.
  const rows = createPlacementRows(2)
  seatInstanceData(rows, 1, 0.5, 0x7fff)
  const full = { customDepth: 0x1_ffff, centre: [0, 0, 0] } as never
  const [, word] = placementWords([full, full], 'customDepth', [undefined, { rows, index: 1 }])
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

test('the decode reads a copy’s random, centre and group’s word for a copy alone, by its switch: a placement of no copy reads no word more', () => {
  const placed = copies()
  assert.deepEqual(
    placementWords(NONE, 'switches', placed).map((word) => (word & PLACEMENT_COPY) !== 0),
    [false, true, true],
    'a copy’s switch, any other none',
  )
  const text = decodeSource()
  const copy =
    /if\(\(p\.switches&PLACEMENT_COPY\)!=0u\)\{\s*page\.random=p\.random;\s*page\.wpoCentre=p\.wpoCentre;\s*let fade=p\.customDepth>>PLACEMENT_FADE_SHIFT;\s*if\(fade!=0u&&fade<arrayLength\(&fades\)\)\{page\.fade=fades\[fade\];\}\s*\}/
  assert.match(text, copy)
  // Outside the copy's branch, the placement's words the decode read before a copy carried any,
  // and no word of the fades' table: counted.
  const read = (source: string) => [...new Set(source.match(/\bp\.\w+/g))].sort()
  assert.deepEqual(read(text.replace(copy, '')), [
    'p.deform',
    'p.infoShift',
    'p.outputs',
    'p.pageBase',
    'p.switches',
    'p.wpoCentre',
    'p.wpoDisableSq',
    'p.wpoMost',
  ])
  assert.doesNotMatch(text.replace(copy, ''), /fades\[/)
})
