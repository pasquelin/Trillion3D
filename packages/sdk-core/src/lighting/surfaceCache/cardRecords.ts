import {
  ALL_LIGHTING_CHANNELS_MASK,
  storedLightingChannels,
} from '../../contracts/lightingChannelsAbi.ts'
import { writeSplitDouble } from '../../../../math/src/float/splitDouble.ts'
import { AXIS_DIRECTIONS } from './cardResolution.ts'
import {
  cardIsAllocated,
  cardMipDesc,
  mipOf,
  type Card,
  type MeshCardsInstance,
} from './cardTypes.ts'

/**
 * THE RECORDS THE GPU READS of the cards: for each card and each mesh cards instance a record of
 * words, in the layouts below — the same fields the reference keeps, in a word layout of our own.
 */

/** Floats and words of one buffer of records. */
export interface CardWords {
  readonly f32: Float32Array
  readonly u32: Uint32Array
}

/** The words of a card's record. */
export const CARD_WORDS = 29
/** The word of a card's record that holds the update clock its mesh cards last moved at (`MeshCardsInstance.movedAt`). */
export const CARD_MOVED_WORD = 28
/** The bit of the card's flags word (word 3) its object's lighting channels start at, three bits, stored
 *  (`storedLightingChannels`: zero is the default). */
export const CARD_CHANNELS_SHIFT = 20
/** The words of a mesh cards' record. */
export const MESH_CARDS_WORDS = 24

/** The axes of `card`'s object space, each as the card axis and the sign it lies along, three
 *  bits each, packed X, Y, Z: what takes a vector from the space of the mesh cards to the card's. */
function packObjectAxes(card: Card) {
  let packed = 0
  for (let objectAxis = 0; objectAxis < 3; objectAxis++) {
    for (let k = 0; k < 3; k++) {
      if (card.axes[k] >> 1 !== objectAxis) continue
      const positive = ((card.axes[k] & 1) === 1) !== (k === 0 && card.axisXFlipped)
      packed |= (2 * k + (positive ? 1 : 0)) << (3 * objectAxis)
    }
  }
  return packed
}

/** The page count of mip `resLevel` of `card` as it is told to the GPU — pages along X, pages along
 *  Y shifted by 16 —, and the index of its first page; both 0 for a mip not made. */
function writeMipRecord(u32: Uint32Array, at: number, card: Card, resLevel: number) {
  const mip = cardIsAllocated(card) ? mipOf(card, resLevel) : undefined
  const made = !!mip && mip.spanSize > 0
  u32[at] = made ? mip.sizeX | (mip.sizeY << 16) : 0
  u32[at + 1] = made ? mip.spanOffset : 0
}

/**
 * Writes the record of `card` at word `at` of `words`, `CARD_WORDS` words, zero for a card not
 * there (`undefined`); `lightingChannels` is the mask of its object's lighting channels and `movedAt`
 * the update clock its mesh cards last moved at, 0 never. In order:
 *
 * - 0..2 the centre's high part; 3 flags: the width's and the height's bias (bits 0-7 and 8-15), the
 *   direction (16-19), its object's lighting channels, stored (`CARD_CHANNELS_SHIFT`, 20-22), and bit 24 when the law
 *   keeps the card and it is in the atlas;
 * - 4..6, 8..10, 12..14 the unit axes X, Y and Z in the world; 7, 11 and 15 the low part of the
 *   centre's X, Y and Z;
 * - 16, 17 the page count and the first page of the coarsest mip in the atlas, 18, 19 those of the
 *   finest (the page counts are `X | Y << 16`);
 * - 20..22 the centre in the space of the mesh cards, 23 its axes packed (`packObjectAxes`);
 * - 24..26 the half sides in that space, by object axis, 27 the mean size of a texel of the
 *   coarsest mip in the world, 100 where the card is not in the atlas;
 * - 28 (`CARD_MOVED_WORD`) `movedAt`.
 */
export function writeCardWords(
  words: CardWords,
  at: number,
  card: Card | undefined,
  lightingChannels: number,
  movedAt: number,
) {
  const { f32, u32 } = words
  if (!card) {
    u32.fill(0, at, at + CARD_WORDS)
    return
  }
  const allocated = cardIsAllocated(card)
  const { origin, axisX, axisY, axisZ } = card
  writeSplitDouble(f32, at, at + 7, origin[0])
  writeSplitDouble(f32, at + 1, at + 11, origin[1])
  writeSplitDouble(f32, at + 2, at + 15, origin[2])
  u32[at + 3] =
    (card.resBiasX & 0xff) |
    ((card.resBiasY & 0xff) << 8) |
    ((card.direction & 0xf) << 16) |
    ((storedLightingChannels(lightingChannels) & ALL_LIGHTING_CHANNELS_MASK) <<
      CARD_CHANNELS_SHIFT) |
    (card.visible && allocated ? 1 << 24 : 0)
  f32[at + 4] = axisX[0]
  f32[at + 5] = axisX[1]
  f32[at + 6] = axisX[2]
  f32[at + 8] = axisY[0]
  f32[at + 9] = axisY[1]
  f32[at + 10] = axisY[2]
  f32[at + 12] = axisZ[0]
  f32[at + 13] = axisZ[1]
  f32[at + 14] = axisZ[2]
  writeMipRecord(u32, at + 16, card, card.minResLevel)
  writeMipRecord(u32, at + 18, card, card.maxResLevel)
  f32[at + 20] = (card.box[0] + card.box[3]) * 0.5
  f32[at + 21] = (card.box[1] + card.box[4]) * 0.5
  f32[at + 22] = (card.box[2] + card.box[5]) * 0.5
  u32[at + 23] = packObjectAxes(card)
  f32[at + 24] = (card.box[3] - card.box[0]) * 0.5
  f32[at + 25] = (card.box[4] - card.box[1]) * 0.5
  f32[at + 26] = (card.box[5] - card.box[2]) * 0.5
  const desc = allocated ? cardMipDesc(card, card.minResLevel) : undefined
  f32[at + 27] = desc
    ? 0.5 * (card.extent[0] / desc.resolutionX + card.extent[1] / desc.resolutionY)
    : 100
  u32[at + CARD_MOVED_WORD] = movedAt
}

/**
 * Writes the record of `instance` at word `at` of `words`, `MESH_CARDS_WORDS` words, zero for one
 * not there. In order:
 *
 * - 0..2 the origin's high part, 3 unused;
 * - 4..6, 8..10 and 12..14 the rows of the rotation (`MeshCardsInstance.rotation`), 7, 11 and 15 the
 *   low part of the origin's X, Y and Z;
 * - 16 the index of the first card, 17 the number of cards, with bit 17 set for a mesh mostly
 *   two-sided;
 * - 18..23 the bit masks of the cards of each of the six directions.
 */
export function writeMeshCardsWords(
  words: CardWords,
  at: number,
  instance: MeshCardsInstance | undefined,
) {
  const { f32, u32 } = words
  if (!instance) {
    u32.fill(0, at, at + MESH_CARDS_WORDS)
    return
  }
  const { localToWorld, rotation } = instance
  writeSplitDouble(f32, at, at + 7, localToWorld[12])
  writeSplitDouble(f32, at + 1, at + 11, localToWorld[13])
  writeSplitDouble(f32, at + 2, at + 15, localToWorld[14])
  f32[at + 3] = 0
  for (let row = 0; row < 3; row++) {
    f32[at + 4 + 4 * row] = rotation[row * 3]
    f32[at + 5 + 4 * row] = rotation[row * 3 + 1]
    f32[at + 6 + 4 * row] = rotation[row * 3 + 2]
  }
  u32[at + 16] = instance.firstCard
  u32[at + 17] = (instance.numCards & 0xffff) | (instance.mostlyTwoSided ? 0x20000 : 0)
  for (let direction = 0; direction < AXIS_DIRECTIONS; direction++)
    u32[at + 18 + direction] = instance.lookup[direction]
}
