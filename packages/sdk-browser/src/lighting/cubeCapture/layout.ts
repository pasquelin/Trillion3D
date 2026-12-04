/**
 * THE CUBE CAPTURES' LAYOUT, pure data read from Node as well: how many captures the light holds, the words of a capture's
 * record and the formats of the cube array.
 */

/** The most captures the lighting holds at once: the uniform block (`341` records fill 43 KB, under the 64 KB a
 *  uniform binding takes). */
export const MAX_CUBE_CAPTURES = 341

/** The words of a capture's record: eight vectors of four. */
export const CAPTURE_RECORD_WORDS = 32

/** The words of the block's header: the number of captures, the cube's last mip, whether the diffuse light is read, and a spare. */
export const CAPTURE_HEADER_WORDS = 4

/** The words of the whole block. */
export const CAPTURE_BLOCK_WORDS = CAPTURE_HEADER_WORDS + MAX_CUBE_CAPTURES * CAPTURE_RECORD_WORDS

/** The shapes' codes in a record's properties. */
export const CAPTURE_SHAPE_CODE = { sphere: 0, box: 1 } as const

/** The mips of a cube of side `side`: down to one texel. */
export const captureMipCount = (side: number) => Math.log2(side) + 1

/** The mip the diffuse light is kept in, counted from the last: the cube of 8 texels. */
export const CAPTURE_DIFFUSE_MIPS_FROM_LAST = 3

/** The mips from the last, at 1, 2, 4 and 8 texels, the diffuse light fills. */
export const CAPTURE_DIFFUSE_RESULT_MIPS = 4

/** The mip of the cube the diffuse light is convolved from: the cube of 8 texels. */
export const CAPTURE_DIFFUSE_REFERENCE_MIP = 3

/** The distance, metres, the diffuse light's capture distance is adjusted along the normal by. */
export const CAPTURE_NORMAL_ADJUST = 0.5

/** The least distance, metres, the diffuse light's box lookup reads along the normal. */
export const CAPTURE_DIFFUSE_LEAST_REACH = 10

/** The format of the captures' distances: the radial distance, metres, from a capture's point to what each texel of its cube saw, mip 0
 *  alone. A half float's thousandth is far under the margin it is compared with (`CAPTURE_BEYOND_MARGIN`); past its range is the sky. */
export const CAPTURE_DISTANCE_FORMAT: GPUTextureFormat = 'r16float'

/** The share of a box capture's reach past its box, along the vector it is read along, that the nearest of the four texels about it must
 *  exceed to lie beyond the box: a room seen through an opening lies metres past it, a wall beside the box's face a few centimetres off it,
 *  the angle it is seen at lengthening those. The texels' own spacing needs no share: on a wall lying on the box's face, one of the four
 *  about the vector lies on the box's side of it, however grazing the angle. */
export const CAPTURE_BEYOND_MARGIN = 0.05

/** The distance, metres, at or past which a capture's texel is the sky: half the half float's end, which the face copy writes for the sky;
 *  no room's distance comes near. A texel of the sky is kept: past a window, no capture's box stands for it. */
export const CAPTURE_SKY_SEEN = 32752

/** How far past the opening, in half diagonals of the box seen through, the capture the ray goes on in may be entered: the room behind an
 *  opening is a neighbour, and what a capture saw farther — a hill, the street — is no box's to show. */
export const CAPTURE_NEXT_REACH = 4
