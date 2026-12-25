import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { listWgsl } from '../../../gpu/dispatch/list.ts'

/**
 * A LIST OF TILES THE PLACEMENT FILLS (`placeWgsl.ts`), as a pass that runs over it reads it: the list `name` at `binding` of group 0, read
 * alone — its head drives the dispatch — and `read`, the tile a workgroup is: its place `x`, `y` and one, or none past the list's end, the
 * same for every thread of the workgroup.
 */
const tileList = (name: string, read: string, binding: number) =>
  wgslBlock(
    `tileList(${name}, ${binding})`,
    [listWgsl({ name, group: 0, binding, entry: 'u32', append: false })],
    `fn ${read}(group:vec3u,n:vec3u)->vec3u{
 let at=group.x+group.y*n.x;
 if(at>=${name}.count){return vec3u(0u);}
 let entry=${name}.entries[at];
 return vec3u(entry&0xffffu,entry>>16u,1u);
}`,
  )

/** The tiles of `PIXEL_TILE_SIDE` pixels that showed a surface in this image or one of the two before (`spListPixelTiles`), which the
 *  pixels' passes run over (`spListedPixelTile`). */
export const spPixelTileList = (binding: number) =>
  tileList('pixelTiles', 'spListedPixelTile', binding)

/** The tiles of the near occlusion, eight by eight of its texels (`spListOcclusionTiles`), which its pass runs over
 *  (`spListedOcclusionTile`). */
export const spOcclusionTileList = (binding: number) =>
  tileList('occlusionTiles', 'spListedOcclusionTile', binding)
