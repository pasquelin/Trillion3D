import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import type { AtlasRect, AtlasSlot, CopySlot, Point } from './layout.ts'

/** Words of a slot in the buffers the passes read: its origin and its size, four whole numbers. */
export const SLOT_WORDS = 4
/** Bytes of the pass's figures (`PassFigures`, `passWgsl.ts`). */
export const FIGURE_BYTES = 32

/** Whether a slot of `size` still holds a texel past its mip level `mip`: a level with a side of 1 texel is not made. */
const holdsMip = (size: Point, mip: number) => size.x >> mip > 1 && size.y >> mip > 1

/** The rectangle of `origin` and `size` at mip level `mip` (`toMip`, rounded up) written into
 *  `words` as row `row`: its origin then its size. */
function putRect(words: Uint32Array, row: number, origin: Point, size: Point, mip: number) {
  const div = 2 ** mip,
    at = row * SLOT_WORDS
  words[at] = ceilDiv(origin.x, div)
  words[at + 1] = ceilDiv(origin.y, div)
  words[at + 2] = ceilDiv(size.x, div)
  words[at + 3] = ceilDiv(size.y, div)
}

/** The rectangles as the words the passes read, four a rectangle (a single zero rectangle for none, which a buffer binding needs). */
export function slotWords(rects: readonly AtlasRect[]) {
  const words = new Uint32Array(Math.max(1, rects.length) * SLOT_WORDS)
  rects.forEach((r, at) => putRect(words, at, r.origin, r.size, 0))
  return words
}

/** The slots `drawn` as the add pass reads them: each one's rectangle into `rects` and its
 *  picture's share and offset into `shares` (`x`, `y` the share, `z`, `w` the offset), four words
 *  a slot. */
export function writeAddSlots(
  drawn: readonly AtlasSlot[],
  rects: Uint32Array,
  shares: Float32Array,
) {
  for (let row = 0; row < drawn.length; row++) {
    const slot = drawn[row]!
    putRect(rects, row, slot.rect.origin, slot.rect.size, 0)
    shares.set(slot.scaleOffset, row * SLOT_WORDS)
  }
}

/** The slots of `drawn` filtered into mip level `mip` from the level over it — those that still
 *  hold it —: where, into `to`, and from where, into `from`, four words a slot. How many. */
export function writeFilterSlots(
  drawn: readonly AtlasSlot[],
  mip: number,
  to: Uint32Array,
  from: Uint32Array,
) {
  let count = 0
  for (let at = 0; at < drawn.length; at++) {
    const { origin, size } = drawn[at]!.rect
    if (!holdsMip(size, mip)) continue
    putRect(from, count, origin, size, mip - 1)
    putRect(to, count++, origin, size, mip)
  }
  return count
}

/** The slots of `copies` copied at mip level `mip` — those that still hold it —: where they go,
 *  into `to`, and where they were, into `from`, four words a slot. How many. */
export function writeCopySlots(
  copies: readonly CopySlot[],
  mip: number,
  to: Uint32Array,
  from: Uint32Array,
) {
  let count = 0
  for (let at = 0; at < copies.length; at++) {
    const copy = copies[at]!
    if (!holdsMip(copy.size, mip)) continue
    putRect(from, count, copy.srcOrigin, copy.size, mip)
    putRect(to, count++, copy.dstOrigin, copy.size, mip)
  }
  return count
}

/** What the passes read beside the slots (`PassFigures`): the size of the level drawn into, whether the share and offset of each slot are
 *  read, the mip level the picture is read at below its own, the level a slot is copied at, the filter and the size of the level filtered
 *  from. A record the writer fills in place before each pass. */
export interface Figures {
  atlasX: number
  atlasY: number
  hasScaleOffset: boolean
  mipBias: number
  mip: number
  quality: number
  sourceX: number
  sourceY: number
}

/** `f` written into `floats` and `ints`, two views of the same `FIGURE_BYTES`, as the shader reads them. */
export function writeFigures(f: Figures, floats: Float32Array, ints: Int32Array) {
  floats[0] = f.atlasX
  floats[1] = f.atlasY
  ints[2] = f.hasScaleOffset ? 1 : 0
  ints[3] = f.mipBias
  ints[4] = f.mip
  ints[5] = f.quality
  floats[6] = f.sourceX
  floats[7] = f.sourceY
}
