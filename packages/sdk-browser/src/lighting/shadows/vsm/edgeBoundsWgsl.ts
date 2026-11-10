/**
 * THE EDGE BOUNDS OF THE POOL (`VsmResources.edgeBounds`): for every 4×4 texels of a page's slice 0
 * — the layer every reader samples, the dynamic one with the static one merged in
 * (`physicalPagesWgsl.ts`, `vsmMergePages`) — the nearest depth stored there (the greatest, reversed
 * depth) and the farthest (the least), two words a tile, page by page as the pool is laid. The
 * after-render pass builds them, after the merge, for the pages the frame cleared, drew or merged
 * (`vsmEdgeBuild`), from the words those pages hold then: a page no pass wrote keeps the bounds of
 * the words it still holds. The projection's filtered read answers from them, before any tap, a
 * window whose every texel compares lit, or blocked (`traceFilteredWgsl.ts`).
 *
 * A word never written reads as no bound: the nearest is kept as the distance of its bits under
 * +∞'s, so a zero word reads +∞ (no window is lit by it); the farthest as its bits, so a zero word
 * reads 0, the least depth the pool holds (`vsmRenderDepth` holds a depth to [0, 1], a clear writes
 * 0). A tile holding a word that is no depth of [0, +∞] (none does) is left with no bound either
 * way.
 */
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { VSM_CONSTANTS_WGSL, VSM_PAGE_TEXELS } from './constants.ts'

/** The texels of a tile's side. */
const VSM_EDGE_TILE_TEXELS = 4
/** The tiles across a page. */
const VSM_EDGE_TILES_ACROSS = VSM_PAGE_TEXELS / VSM_EDGE_TILE_TEXELS
/** The bytes of a page's bounds: two words a tile, an eighth of the page's own. */
export const VSM_EDGE_PAGE_BYTES = VSM_EDGE_TILES_ACROSS * VSM_EDGE_TILES_ACROSS * 2 * 4
/** Where the build's indirect arguments lie in `clearArgs`, after the merge's set, in words. */
export const VSM_EDGE_ARGS_WORD = 4

/** The tiles' addressing and the bounds' words, the build's and the projection's. */
export const VSM_EDGE_BOUNDS_WGSL = wgslBlock(
  'VSM_EDGE_BOUNDS_WGSL',
  [VSM_CONSTANTS_WGSL],
  `
${wgslConsts({
  VSM_EDGE_TILE_SHIFT: Math.log2(VSM_EDGE_TILE_TEXELS),
  VSM_EDGE_TILES_ACROSS,
  VSM_EDGE_ARGS_WORD,
  // +∞'s bits: the greatest word a depth of [0, +∞] holds.
  VSM_EDGE_INFINITY: 0x7f800000,
  // −∞'s bits: a farthest no depth lies beyond.
  VSM_EDGE_NO_FARTHEST: 0xff800000,
})}
/** The first of the two words of tile \`tile\` (its place in its page, in tiles) of pool page \`poolPage\`. */
fn vsmEdgeWord(poolPage:u32,tile:vec2u)->u32{return 2u*((poolPage*VSM_EDGE_TILES_ACROSS+tile.y)*VSM_EDGE_TILES_ACROSS+tile.x);}
/** The nearest depth a tile's first word holds: +∞ for a word never written. */
fn vsmEdgeNearest(word:u32)->f32{return bitcast<f32>(VSM_EDGE_INFINITY-word);}
`,
)
