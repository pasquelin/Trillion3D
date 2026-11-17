import { ALL_LIGHT_GROUPS_MASK, storedLightGroups } from '../../contracts/lightGroupsAbi.ts'
import { writeSplitDouble } from '../../../../math/src/float/splitDouble.ts'
import { AXIS_DIRECTIONS } from './imprintResolution.ts'
import {
  imprintIsAllocated,
  imprintMipDesc,
  mipOf,
  type Imprint,
  type MeshImprintsInstance,
} from './imprintTypes.ts'

/**
 * THE RECORDS THE GPU READS of the imprints: for each imprint and each mesh imprints instance a record of
 * words, in the layouts below.
 */

/** Floats and words of one buffer of records. */
export interface ImprintWords {
  readonly f32: Float32Array
  readonly u32: Uint32Array
}

/** The words of an imprint's record. */
export const IMPRINT_WORDS = 29
/** The word of an imprint's record that holds the update clock its mesh imprints last moved at (`MeshImprintsInstance.movedAt`). */
export const IMPRINT_MOVED_WORD = 28
/** The bit of the imprint's flags word (word 3) its object's light groups start at, three bits, stored
 *  (`storedLightGroups`: zero is the default). */
export const IMPRINT_CHANNELS_SHIFT = 20
/** The words of a mesh imprints' record. */
export const MESH_IMPRINTS_WORDS = 24

/** The axes of `imprint`'s object space, each as the imprint axis and the sign it lies along, three
 *  bits each, packed X, Y, Z: what takes a vector from the space of the mesh imprints to the imprint's. */
function packObjectAxes(imprint: Imprint) {
  let packed = 0
  for (let objectAxis = 0; objectAxis < 3; objectAxis++) {
    for (let k = 0; k < 3; k++) {
      if (imprint.axes[k] >> 1 !== objectAxis) continue
      const positive = ((imprint.axes[k] & 1) === 1) !== (k === 0 && imprint.axisXFlipped)
      packed |= (2 * k + (positive ? 1 : 0)) << (3 * objectAxis)
    }
  }
  return packed
}

/** The page count of mip `resLevel` of `imprint` as it is told to the GPU — pages along X, pages along
 *  Y shifted by 16 —, and the index of its first page; both 0 for a mip not made. */
function writeMipRecord(u32: Uint32Array, at: number, imprint: Imprint, resLevel: number) {
  const mip = imprintIsAllocated(imprint) ? mipOf(imprint, resLevel) : undefined
  const made = !!mip && mip.spanSize > 0
  u32[at] = made ? mip.sizeX | (mip.sizeY << 16) : 0
  u32[at + 1] = made ? mip.spanOffset : 0
}

/**
 * Writes the record of `imprint` at word `at` of `words`, `IMPRINT_WORDS` words, zero for an imprint not
 * there (`undefined`); `lightGroups` is the mask of its object's light groups and `movedAt`
 * the update clock its mesh imprints last moved at, 0 never. In order:
 *
 * - 0..2 the centre's high part; 3 flags: the width's and the height's bias (bits 0-7 and 8-15), the
 *   direction (16-19), its object's light groups, stored (`IMPRINT_CHANNELS_SHIFT`, 20-22), and bit 24 when the law
 *   keeps the imprint and it is in the atlas;
 * - 4..6, 8..10, 12..14 the unit axes X, Y and Z in the world; 7, 11 and 15 the low part of the
 *   centre's X, Y and Z;
 * - 16, 17 the page count and the first page of the coarsest mip in the atlas, 18, 19 those of the
 *   finest (the page counts are `X | Y << 16`);
 * - 20..22 the centre in the space of the mesh imprints, 23 its axes packed (`packObjectAxes`);
 * - 24..26 the half sides in that space, by object axis, 27 the mean size of a texel of the
 *   coarsest mip in the world, 100 where the imprint is not in the atlas;
 * - 28 (`IMPRINT_MOVED_WORD`) `movedAt`.
 */
export function writeImprintWords(
  words: ImprintWords,
  at: number,
  imprint: Imprint | undefined,
  lightGroups: number,
  movedAt: number,
) {
  const { f32, u32 } = words
  if (!imprint) {
    u32.fill(0, at, at + IMPRINT_WORDS)
    return
  }
  const allocated = imprintIsAllocated(imprint)
  const { origin, axisX, axisY, axisZ } = imprint
  writeSplitDouble(f32, at, at + 7, origin[0])
  writeSplitDouble(f32, at + 1, at + 11, origin[1])
  writeSplitDouble(f32, at + 2, at + 15, origin[2])
  u32[at + 3] =
    (imprint.resBiasX & 0xff) |
    ((imprint.resBiasY & 0xff) << 8) |
    ((imprint.direction & 0xf) << 16) |
    ((storedLightGroups(lightGroups) & ALL_LIGHT_GROUPS_MASK) << IMPRINT_CHANNELS_SHIFT) |
    (imprint.visible && allocated ? 1 << 24 : 0)
  f32[at + 4] = axisX[0]
  f32[at + 5] = axisX[1]
  f32[at + 6] = axisX[2]
  f32[at + 8] = axisY[0]
  f32[at + 9] = axisY[1]
  f32[at + 10] = axisY[2]
  f32[at + 12] = axisZ[0]
  f32[at + 13] = axisZ[1]
  f32[at + 14] = axisZ[2]
  writeMipRecord(u32, at + 16, imprint, imprint.minResLevel)
  writeMipRecord(u32, at + 18, imprint, imprint.maxResLevel)
  f32[at + 20] = (imprint.box[0] + imprint.box[3]) * 0.5
  f32[at + 21] = (imprint.box[1] + imprint.box[4]) * 0.5
  f32[at + 22] = (imprint.box[2] + imprint.box[5]) * 0.5
  u32[at + 23] = packObjectAxes(imprint)
  f32[at + 24] = (imprint.box[3] - imprint.box[0]) * 0.5
  f32[at + 25] = (imprint.box[4] - imprint.box[1]) * 0.5
  f32[at + 26] = (imprint.box[5] - imprint.box[2]) * 0.5
  const desc = allocated ? imprintMipDesc(imprint, imprint.minResLevel) : undefined
  f32[at + 27] = desc
    ? 0.5 * (imprint.extent[0] / desc.resolutionX + imprint.extent[1] / desc.resolutionY)
    : 100
  u32[at + IMPRINT_MOVED_WORD] = movedAt
}

/**
 * Writes the record of `instance` at word `at` of `words`, `MESH_IMPRINTS_WORDS` words, zero for one
 * not there. In order:
 *
 * - 0..2 the origin's high part, 3 unused;
 * - 4..6, 8..10 and 12..14 the rows of the rotation (`MeshImprintsInstance.rotation`), 7, 11 and 15 the
 *   low part of the origin's X, Y and Z;
 * - 16 the index of the first imprint, 17 the number of imprints, with bit 17 set for a mesh mostly
 *   two-sided;
 * - 18..23 the bit masks of the imprints of each of the six directions.
 */
export function writeMeshImprintsWords(
  words: ImprintWords,
  at: number,
  instance: MeshImprintsInstance | undefined,
) {
  const { f32, u32 } = words
  if (!instance) {
    u32.fill(0, at, at + MESH_IMPRINTS_WORDS)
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
  u32[at + 16] = instance.firstImprint
  u32[at + 17] = (instance.numImprints & 0xffff) | (instance.mostlyTwoSided ? 0x20000 : 0)
  for (let direction = 0; direction < AXIS_DIRECTIONS; direction++)
    u32[at + 18 + direction] = instance.lookup[direction]
}
