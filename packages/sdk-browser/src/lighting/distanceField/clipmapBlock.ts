import { GLOBAL_DISTANCE_FIELD_MAX_CLIPMAPS as MAX } from '../../../../sdk-core/src/lighting/globalDistanceField.ts'
import { fieldLayout } from '../../gpu/core/fieldLayout.ts'
import { VEC3U } from './layout.ts'

/**
 * WHAT A CLIPMAP'S PASSES READ OF ITS PLACE (`clipmapUniforms.ts` writes it): one block of 256
 * bytes for each clipmap of each cache, the clipmaps of a cache one after the other, so that a pass
 * binds them all as one array at its cache's dynamic offset and a dispatch serves every clipmap it
 * updates (`clipmapCommonWgsl.ts`). Positions are the clipmap's own translated world — the
 * clipmap's centre at the origin — except the translation, a pair of floats, that takes an absolute
 * world position there.
 *
 * - `translationHigh` and `translationLow`: the translation of the clipmap's centre to the origin;
 * - `voxelExtent`, `influenceRadius` and its square: half a voxel, and four voxels;
 * - `pageGrid` and `cullGrid`: the pages along a clipmap, and the cells of the culling grid along it;
 * - `offsetZ`: where the clipmap's layer starts along the third axis of the page tables;
 * - `updateBounds`: the regions to composite again, from `boundsBase` in the update bounds buffer;
 * - `tiles`: where the lists of page tiles begin in the tiles buffer, the update list, the compose
 *   list and the culling grid's cell list, the same for every clipmap of a pass, which shares them
 *   (a tile names its clipmap); `cullHeader` and `cullArray`: those of the clipmap's culling grid's
 *   cells and objects in its buffer; `control`: the word of its culling grid's allocator in the
 *   control buffer; `spare`: a word the block keeps for its 256 bytes; `packed`: its rank among the
 *   clipmaps the pass updates; `objectStride`: the room one clipmap's culled objects take;
 *   `maxPages`: the pages of the atlas; `flags`: bit 0 says the clipmap composites over the static
 *   one;
 * - `pageToVoxelScale` and `pageToVoxelBias`: a voxel coordinate to its centre; `pageToPageScale`
 *   and `pageToPageBias`: a page of the grid to its centre; `uvAddMul`: a position to the volume's
 *   texture coordinate, scroll included; `pageWorldRadius`, `pageWorldExtent`, `pageTileExtent`,
 *   `composeTileExtent`, `cullTileExtent`: the sizes of a page, a page with its border, a group of
 *   voxels and a cell of the grid; `cullToCentreScale` and `cullToCentreBias`: a cell to its centre.
 */
export const CLIP_BLOCK = fieldLayout('DfClip', [
  ['translationHigh', 'vec3f'],
  ['voxelExtent', 'f32'],
  ['translationLow', 'vec3f'],
  ['influenceRadius', 'f32'],
  ['pageToVoxelScale', 'vec3f'],
  ['influenceRadiusSq', 'f32'],
  ['pageToVoxelBias', 'vec3f'],
  ['pageWorldRadius', 'f32'],
  ['pageToPageScale', 'vec3f'],
  ['offsetZ', 'u32'],
  ['pageToPageBias', 'vec3f'],
  ['updateBounds', 'u32'],
  ['pageTileExtent', 'vec3f'],
  ['packed', 'u32'],
  ['pageWorldExtent', 'vec3f'],
  ['objectStride', 'u32'],
  ['composeTileExtent', 'vec3f'],
  ['maxPages', 'u32'],
  ['cullTileExtent', 'vec3f'],
  ['flags', 'u32'],
  ['cullToCentreScale', 'vec3f'],
  ['cullHeader', 'u32'],
  ['cullToCentreBias', 'vec3f'],
  ['cullArray', 'u32'],
  ['pageGrid', VEC3U],
  ['control', 'u32'],
  ['cullGrid', VEC3U],
  ['spare', 'u32'],
  ['tiles', VEC3U],
  ['boundsBase', 'u32'],
  ['uvAddMul', 'vec4f'],
] as const)

/** The flags of a clipmap's block. */
export const CLIP_FLAG_PARENT = 1

/** The bytes a block is given in the buffer: a dynamic offset's alignment, and the block's own size,
 *  the stride of the array a pass reads its clipmaps' blocks as. */
export const CLIP_BLOCK_BYTES = 256

/** The bytes of the blocks of one cache's clipmaps, the array a pass binds. */
export const CLIP_BLOCKS_BYTES = MAX * CLIP_BLOCK_BYTES

/** The words of the control buffer: the page free list's allocator, the allocator of the pages
 *  returned, the counts of the lists a pass's clipmaps share (the page tiles to update, the culling
 *  cells, the pages composed), the allocator of each clipmap slot's culling grid, then the pages
 *  composited this image by every cache together (the one word the caches' clears leave,
 *  `updated`). */
export const CONTROL = {
  freeAllocator: 0,
  returnAllocator: 1,
  pageTiles: 2,
  cellTiles: 3,
  composedTiles: 4,
  grids: 5,
  updated: 5 + MAX,
  words: 6 + MAX,
} as const

/** The words at the head of the tiles buffer, before the lists: the count of each list a pass's
 *  clipmaps share, which the arguments' setup copies from the control words. An indirect dispatch of
 *  more workgroups than a row holds (65,535) runs whole rows, past its list's end, where the words
 *  are an earlier pass's tiles: each stage that reads a list stops at its count
 *  (`clipmapCommonWgsl.ts`, `gdfListedGroup`). */
export const LISTED = { pages: 0, cells: 1, composed: 2, words: 4 } as const

/** Where a pass's dispatch arguments lie in the argument buffer, three words each, every clipmap of
 *  the pass in one dispatch: the page tiles, the culling cells, the composition (a group an eighth
 *  of a page), the return of the free pages, and the coverage and object grid of the pages composed
 *  (a group a page). */
export const ARGS = { pages: 0, cells: 3, compose: 6, returned: 9, perPage: 12 } as const

/** The words of a pass's dispatch arguments. */
export const ARGS_WORDS = 15
