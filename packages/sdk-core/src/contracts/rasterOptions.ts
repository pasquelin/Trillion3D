import {
  flagSetting as flag,
  positiveSetting as positive,
  contextReader,
  rulesOf,
  type SettingOptions,
} from './settingRules.ts'

/**
 * The run-time settings of the cluster rasterization: which rasterizer takes each cluster of the
 * cut (`packages/sdk-browser/src/visibility/raster/splitWgsl.ts`) and the order the software
 * raster takes its cutout clusters in, the world options `world.softwareRaster`,
 * `world.hardwareRasterEdgePixels`, `world.depthBucketing`, `world.depthBucketsMinZ` and
 * `world.depthBucketsMaxZ`, applied from the next frame. Run-time settings, as `./settingRules.ts`
 * says.
 */

/** The software raster's default: on, the reference's own. */
const DEFAULT_SOFTWARE_RASTER = true
/** The hardware raster edge's default, 32 pixels: the reference's own. */
export const DEFAULT_HARDWARE_RASTER_EDGE_PIXELS = 32
/** The depth bucketing's default, on: the reference's own. */
const DEFAULT_DEPTH_BUCKETING = true
/** The depth the buckets start at and end at, in metres: the reference's own, which counts in
 *  centimetres (1000 and 100000). */
const DEFAULT_DEPTH_BUCKETS_MIN_Z = 10
const DEFAULT_DEPTH_BUCKETS_MAX_Z = 1000

/** The raster's settings by field: `softwareRaster`, on, a cluster whose longest edge projects
 *  under `hardwareRasterEdgePixels` and whose box crosses neither clip plane is rastered in
 *  compute, every other one by the hardware rasterizer — off, the hardware rasterizer draws every
 *  cluster —, and `hardwareRasterEdgePixels`, the projected edge, in pixels, from which a
 *  cluster, seen at the nearest point of its level-of-detail sphere, goes to the hardware
 *  rasterizer: a finite number above zero; above 64 it draws as 64 — the widest triangle the
 *  software rasterizer sets up —, every cluster whose edge projects 64 pixels or more going to the
 *  hardware rasterizer. `depthBucketing`, on, orders the software raster's
 *  cutout clusters and the hardware raster's cutout slots nearest first by the view depth of their
 *  box — spread over 256 buckets by its logarithm between `depthBucketsMinZ` and
 *  `depthBucketsMaxZ`, in metres, finite numbers above zero — so that a hidden cutout pixel leaves
 *  before its texture is read, on every scene: the reference orders wherever its record of a
 *  visible cluster holds the bucket, which the engine's always does. */
export const RASTER_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Rasterizes in compute the clusters whose longest edge projects under
     *  hardwareRasterEdgePixels and that cross neither clip plane; the others go to the hardware
     *  rasterizer. false draws every cluster with the hardware rasterizer. @defaultValue true */
    softwareRaster: flag('softwareRaster', DEFAULT_SOFTWARE_RASTER),
    /** Projected edge length in pixels, a finite number above zero, from which a cluster goes to
     *  the hardware rasterizer instead of the software one; 32 by default. Takes a finite number of
     *  pixels above zero. @defaultValue 32 */
    hardwareRasterEdgePixels: positive(
      'hardwareRasterEdgePixels',
      DEFAULT_HARDWARE_RASTER_EDGE_PIXELS,
      'a finite number of pixels above zero',
    ),
    /** Orders the software rasterizer's cutout clusters nearest first by the view depth of their
     *  box, so that a hidden cutout pixel leaves before its texture is read; true by default, and,
     *  as in the reference, it orders only where the scene holds voxels. false keeps the clusters
     *  unordered. @defaultValue true */
    depthBucketing: flag('depthBucketing', DEFAULT_DEPTH_BUCKETING),
    /** Depth in metres, a finite number above zero, at which the depth buckets start; 10 by
     *  default. Takes a finite number of metres above zero. @defaultValue 10 */
    depthBucketsMinZ: positive(
      'depthBucketsMinZ',
      DEFAULT_DEPTH_BUCKETS_MIN_Z,
      'a finite number of metres above zero',
    ),
    /** Depth in metres, a finite number above zero, at which the depth buckets end; 1000 by
     *  default. Takes a finite number of metres above zero. @defaultValue 1000 */
    depthBucketsMaxZ: positive(
      'depthBucketsMaxZ',
      DEFAULT_DEPTH_BUCKETS_MAX_Z,
      'a finite number of metres above zero',
    ),
  }))()
/** The raster setting `field` of a runtime's context (`contextReader`): its default where the
 *  context holds none. */
export const readRasterSetting = /* @__PURE__ */ contextReader(RASTER_RULES)
/** The field of one raster setting. */
export type RasterField = keyof typeof RASTER_RULES
/** The raster's settings as a host writes them: each its value, or nothing for its default. */
export type RasterOptions = SettingOptions<typeof RASTER_RULES>
