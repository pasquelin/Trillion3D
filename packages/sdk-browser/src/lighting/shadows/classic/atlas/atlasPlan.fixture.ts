// What the atlas's tests plan with: `planAtlasIn` handed its limits as plain numbers, the first
// `count` of `maps` in at most `maxPages` atlases of at most `limit` texels a side.
import {
  createAtlasPlan,
  planAtlasIn,
  type AtlasMap,
  type AtlasPlan,
  type HeldAtlasPlan,
} from './atlasPlan.ts'

export const planAtlas = (
  maps: readonly AtlasMap[],
  mapCount: number,
  limit: number,
  maxPages = Infinity,
  count = maps.length,
  into: HeldAtlasPlan = createAtlasPlan(),
): AtlasPlan => planAtlasIn(maps, count, mapCount, { side: limit, pages: maxPages }, into)
