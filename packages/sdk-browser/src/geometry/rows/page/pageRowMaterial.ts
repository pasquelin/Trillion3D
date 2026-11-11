import type { Texture } from '../../../../../sdk-core/src/texture/contract.ts'
import type { PageRec } from '../../selection/types.ts'
import { slotSampled } from '../../../materials/virtual/sampling/samplingHeaders.ts'
import {
  FLAG_COLOR,
  FLAG_NORMAL,
  FLAG_TANGENT,
  FLAG_UV,
  FLAG_UV1,
  FLAG_UV2,
  FLAG_UV3,
  FLAG_UV_EXTENDED,
} from '../../../../../sdk-core/src/page/format.ts'
import { GEOMETRY_VOXEL } from '../../../../../sdk-core/src/page/voxelPage.ts'
import { FLAG_SAMPLED } from '../../../visibility/types.ts'
import {
  PHYSICAL_COLOUR_MAP_FIELDS,
  type PHYSICAL_MAP_FIELDS,
} from '../../../visibility/materialType.ts'
import type { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'

/** The presence bits of the texture sets past the first. */
const EXTRA_UV_FLAGS = FLAG_UV1 | FLAG_UV2 | FLAG_UV3 | FLAG_UV_EXTENDED

export type GeometryBlock = {
  vertexBase: number
  count: number
  hasUv: boolean
  hasNormal: boolean
  hasTangent: boolean
  /** Vertex colours: the page's `COLOR_0`, or the tail of the source UV buffer
   *  (`../../../gpu/core/vertexColors.ts`). */
  hasColor: boolean
  /** A UV set past the first: any of the page's `TEXCOORD_1` to `TEXCOORD_7`, or the tail of the
   *  normal atlas the float block is read through (`../../pages/pool/geometryPoolLayout.ts`),
   *  which the maps on those sets read. */
  hasExtraUv?: boolean
  /** The row reads its geometry from the quantized page in its pool slot, not from the source
   *  float buffers: `vertexBase` then addresses nothing. */
  quantized?: boolean
  /** A world's dynamic geometry, rewritten in place: its rows carry `FLAG_DYNAMIC`. */
  dynamic?: boolean
  /** A voxel brick (`GEOMETRY_VOXEL`): its rows carry `FLAG_VOXEL` and wear its voxels' surface. */
  voxel?: boolean
}

/**
 * The geometry a row reads, into a block the caller owns — a row is rewritten at every arrival
 * and every slot move, and this runs there.
 *
 * A cluster the engine uploaded as a quantized page reads that page: the page's own flags say
 * which attributes it carries — its stored tangents among them where its mesh stores them
 * (`FLAG_TANGENT`, `clusterTangent`); without them the resolve rebuilds the frame from the
 * triangle (`../../cluster/decodeWgsl.ts`). Any other cluster reads the source block its primitive
 * was packed into.
 */
export function rowGeometry(
  rec: Pick<PageRec, 'attributes' | 'geometryPage'>,
  geometryBlocks: ReadonlyMap<Geometry['attributes'], GeometryBlock>,
  into: GeometryBlock,
) {
  const page = rec.geometryPage
  if (!page) return geometryBlocks.get(rec.attributes)
  into.vertexBase = 0
  into.count = page.vertexCount
  // A voxel brick is no `WGP3` page: its corners carry a normal, nothing else.
  into.voxel = (page.flags & GEOMETRY_VOXEL) !== 0
  if (into.voxel) {
    into.hasUv = false
    into.hasNormal = true
    into.hasTangent = false
    into.hasColor = false
    into.hasExtraUv = false
    into.quantized = false
    return into
  }
  into.hasUv = (page.flags & FLAG_UV) !== 0
  into.hasNormal = (page.flags & FLAG_NORMAL) !== 0
  into.hasTangent = (page.flags & FLAG_TANGENT) !== 0
  into.hasColor = (page.flags & FLAG_COLOR) !== 0
  into.hasExtraUv = (page.flags & EXTRA_UV_FLAGS) !== 0
  into.quantized = true
  return into
}

/** A block `rowGeometry` may fill; one per caller, never shared. */
export const emptyGeometryBlock = (): GeometryBlock => ({
  vertexBase: 0,
  count: 0,
  hasUv: false,
  hasNormal: false,
  hasTangent: false,
  hasColor: false,
  hasExtraUv: false,
  quantized: false,
  voxel: false,
})
/** An atlas as a material reads it: its page table, whose headers say which slots take their
 *  filter rule (`slotSampled`). */
type SampledAtlas = { pages: { readonly words: Uint32Array } }
/** The two atlases a material's slots index. */
type SampledAtlases = { color: SampledAtlas; data: SampledAtlas }

/** Atlas slots of a scene's textures, by texture; a texture the atlas does not hold reads slot 0.
 *  `textures`, the atlases themselves, once they exist. */
export type MaterialLayers = {
  mapLayer: ReadonlyMap<Texture, number>
  dataLayer: ReadonlyMap<Texture, number>
  textures?: SampledAtlases
  /** The runtime's closures per pixel, as its frame last applied them (`limitOf`): what a tree of closures is simplified to. */
  closures?: { readonly applied?: number }
}

/** A texture's slot in an atlas table; 0, the fill texel, for none or one the atlas lacks. */
export const layerSlot = (layers: ReadonlyMap<Texture, number>, texture?: Texture) =>
  texture ? (layers.get(texture) ?? 0) : 0

/** The slot of the lobe map `field` of `mat` (`PHYSICAL_MAP_FIELDS`): in the colour atlas for a map that
 *  holds a colour (`PHYSICAL_COLOUR_MAP_FIELDS`), in the data atlas for the others. */
export const physicalMapSlot = (
  layers: MaterialLayers,
  mat: Partial<Record<(typeof PHYSICAL_MAP_FIELDS)[number], Texture>>,
  field: (typeof PHYSICAL_MAP_FIELDS)[number],
) =>
  layerSlot(PHYSICAL_COLOUR_MAP_FIELDS.has(field) ? layers.mapLayer : layers.dataLayer, mat[field])

/** `FLAG_SAMPLED` when one of a material's maps, by its atlas slots, takes its filter rule: the
 *  flag that compiles or skips the filtered read, per page and per transparent item. */
export function sampledFlag(
  textures: SampledAtlases | undefined,
  color0: number,
  color1: number,
  data0: number,
  data1: number,
  data2: number,
  data3: number,
  color2 = 0,
  data4 = 0,
  data5 = 0,
) {
  if (!textures) return 0
  const color = textures.color.pages,
    data = textures.data.pages
  return slotSampled(color, color0) ||
    slotSampled(color, color1) ||
    slotSampled(color, color2) ||
    slotSampled(data, data0) ||
    slotSampled(data, data1) ||
    slotSampled(data, data2) ||
    slotSampled(data, data3) ||
    slotSampled(data, data4) ||
    slotSampled(data, data5)
    ? FLAG_SAMPLED
    : 0
}
