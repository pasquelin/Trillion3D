/**
 * The settings of a mesh's distance field, written once as rules (`settingRules.ts`) and read by
 * the mesh build's resolver (`meshBuildOptions.ts`), the options schema and the compiler's Rust
 * (`scripts/build/shared-rules/distanceField.ts`). They are `meshBuild` settings (`meshBuildAbi.ts`):
 * a rule's, the scene's, the mesh's own glTF `extras`, the default.
 *
 * The field is a mesh's signed distance, sampled in bricks of 8³ bytes around its surface. Lengths
 * are in metres, but a density is written per centimetre: a density of `0.2` voxels per
 * centimetre is 20 per metre (`DISTANCE_FIELD_UNITS_PER_METRE`).
 *
 * - `distanceField`: whether the mesh's field is built (`true`, the default).
 *   A scene lit by the field-sky occlusion or traced by the software ray tracing
 *   needs it; `false` builds none.
 * - `distanceFieldScale`: the mesh's resolution scale, a number of at least 0 (1): the voxels a
 *   unit of its size holds are the density times this scale. 0 builds no field for the mesh; a scale
 *   above 1 lets the field reach the full `distanceFieldMaxResolution` where one at most 1 reaches
 *   its half.
 * - `distanceFieldTwoSided`: whether the field is built as if every triangle were two-sided (the
 *   mesh's own double-sided materials are two-sided either way): no back face then makes a voxel
 *   inside the mesh.
 * - `distanceFieldDensity`: the voxels a centimetre of a mesh of scale 1 holds, a finite number
 *   (0.2): changing it rebuilds every field. The build reads the density unclamped —
 *   a mesh's bricks are rounded and held between 1 and what `distanceFieldMaxResolution` allows.
 * - `distanceFieldMaxResolution`: the most voxels along one axis a mesh's field holds, a whole
 *   number of at least 1 (256): a mesh of scale 1 or less holds half of it.
 * - `distanceFieldMaxCellRadius`: the largest bounding radius, in centimetres, of an HLOD cell that
 *   gets a field (100000, `DEFAULT_FIELD_MAX_RADIUS`). A scene that raises the runtime's
 *   `meshFieldMaxObjectRadius` raises it as much, or its larger cells have no field to place.
 */
import {
  ANY_NUMBER,
  atLeast,
  countSetting,
  flagSetting,
  nonNegativeSetting,
  numberSetting,
  ruleFields,
  rulesOf,
} from './settingRules.ts'

/** The length unit per metre: centimetres, which the density and the resolution
 *  scale are written in. */
export const DISTANCE_FIELD_UNITS_PER_METRE = 100
/** The voxels along one side of a brick that belong to it alone (the eighth, shared with the next
 *  brick, is its filtering border), the bricks of a field's cell. */
export const DISTANCE_FIELD_UNIQUE_BRICK = 7
/** The voxels along one side of a brick as stored. */
export const DISTANCE_FIELD_BRICK = 8
/** The mips a mesh's field is built at; the coarsest is the one always loaded. */
export const DISTANCE_FIELD_MIPS = 3
/** The width of the band around the surface a field stores, in voxels. */
export const DISTANCE_FIELD_BAND_VOXELS = 4
/** The border around the mesh's box, in voxels, kept for the gradient. */
export const DISTANCE_FIELD_OBJECT_BORDER = 1
/** The most bricks along one axis a field's indirection table holds, less one. */
export const DISTANCE_FIELD_MAX_INDIRECTION = 1024
/** The voxel, in the field's unit (centimetres), past which a mesh's field is cut into tiles; an
 *  addition of the engine (a single field of at most 128 voxels along an
 *  axis would lose a long mesh's thin parts), about the finest clipmap voxel of the global field
 *  (50 m over 128 voxels). */
export const DISTANCE_FIELD_TILE_VOXEL = 40
/** The largest bounding radius, in centimetres, of what the fields' scene places by default: the
 *  runtime leaves a larger placement out (`meshFieldMaxObjectRadius`), so the compiler builds no
 *  field for a larger HLOD cell (`distanceFieldMaxCellRadius`). */
export const DEFAULT_FIELD_MAX_RADIUS = 100000
/** The product holding every mesh's field, and the manifest's section naming it. */
export const DISTANCE_FIELD_FILE = 'distanceFields.bin'
/** The first four bytes of `distanceFields.bin`: `T3DF` read as a little-endian `u32`. */
export const DISTANCE_FIELD_MAGIC = 0x46443354
/** Format of `distanceFields.bin` and of the manifest's `distanceFields` section
 *  (`asset-compiler-rust/src/distance_field/encode.rs` lays it out). The file is its head and
 *  records, and each mip's data is an object of its own, which the section names in record order
 *  (`mips`, a mesh's finest first) and a record from its first byte. Version 4 is laid out as
 *  version 3, which the engine still reads; its distances to the faces of long triangles are the
 *  CPU's, byte for byte. */
export const DISTANCE_FIELD_VERSION = 4
/** The format before, which the engine still reads: the mips' data follow the records in the file,
 *  read by ranges (`baseBytes`, `baseSha256`, `mipSha256` in the section), or the file whole. A
 *  record's flags say whether it is an HLOD cell's field (`DISTANCE_FIELD_FLAG_HLOD_CELL`). */
export const DISTANCE_FIELD_PARTS_VERSION = 2
/** The bytes of the file's head: the magic, the version, the mesh count and a reserved word. */
export const DISTANCE_FIELD_HEAD_BYTES = 16
/** The bytes of a mesh's record: its compiled mesh (or, an HLOD cell's field, the cell) and its
 *  flags (`DISTANCE_FIELD_FLAG_TWO_SIDED`, `DISTANCE_FIELD_FLAG_HLOD_CELL`), the low and the high
 *  corner of its box in metres (six `f32`), then a record for each mip. */
export const DISTANCE_FIELD_MESH_BYTES = 200
/** The bit of a record's flags that says a quarter of the mesh's triangles or more are two-sided
 *  (or the build asked for all): its hits are less accurate. */
export const DISTANCE_FIELD_FLAG_TWO_SIDED = 1
/** The bit of a record's flags that says the field is an HLOD actor's, not a compiled mesh's: its
 *  `mesh` word names a cell of the world's chain of HLOD cells, and its box lies in the world's
 *  space — the actor's triangles are world-space. It is placed where the world DAG is, and
 *  casts while the cell draws its actor. */
export const DISTANCE_FIELD_FLAG_HLOD_CELL = 2
/** The bytes of a mip's record: its three indirection sides, its distance scale and bias, its
 *  volume-to-virtual-UV scale and add (three `f32` each), the bricks it holds, and where its data
 *  starts — in its own object, its first byte; in the file of version 2, the byte of the file — and
 *  how long it is. The data is the indirection table (one `u32` a brick
 *  cell, `0xffffffff` where the cell holds none), then the bricks, 512 bytes each. */
export const DISTANCE_FIELD_MIP_BYTES = 56

/** The mesh build settings of a distance field, with their defaults. */
export const DISTANCE_FIELD_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the mesh's signed distance field is built, in bricks of voxels around its surface,
     *  for the field-sky occlusion of the sky light and the software ray tracing; false builds
     *  none, and with it the sun's field shadow of the mesh (default true). @defaultValue true */
    distanceField: flagSetting('distanceField', true),
    /** The mesh's distance field resolution scale: the voxels a unit of its size holds are the
     *  density times this scale; 0 builds no field for the mesh, a scale above 1 lets it reach the
     *  full maximum resolution where one at most 1 reaches its half (default 1). Takes a number of
     *  at least 0. @defaultValue 1 */
    distanceFieldScale: numberSetting('distanceFieldScale', 1, atLeast(0)),
    /** Whether the distance field is built as if every triangle were two-sided, so that no back
     *  face makes a voxel inside the mesh; the mesh's double-sided materials are two-sided either
     *  way (default false). @defaultValue false */
    distanceFieldTwoSided: flagSetting('distanceFieldTwoSided', false),
    /** The voxels a centimetre of a mesh of distance field scale 1 holds, any finite number (the
     *  field's bricks are rounded and held between 1 and what the maximum resolution allows);
     *  changing it rebuilds every field (default 0.2). @defaultValue 0.2 */
    distanceFieldDensity: numberSetting('distanceFieldDensity', 0.2, ANY_NUMBER),
    /** The most voxels along one axis a mesh's distance field holds; a mesh of scale 1 or less
     *  holds half of it (default 256). Takes a whole number of at least 1. @defaultValue 256 */
    distanceFieldMaxResolution: countSetting('distanceFieldMaxResolution', 256, 1),
    /** The largest bounding radius of an HLOD cell that gets a distance field, in centimetres:
     *  raised as much as the runtime's meshFieldMaxObjectRadius (default 100000). Takes a finite
     *  number of at least 0. @defaultValue 100000 */
    distanceFieldMaxCellRadius: nonNegativeSetting(
      'distanceFieldMaxCellRadius',
      DEFAULT_FIELD_MAX_RADIUS,
    ),
  }))()

/** The fields of `DISTANCE_FIELD_RULES`, in order. */
export const DISTANCE_FIELD_SETTINGS = /* @__PURE__ */ ruleFields(DISTANCE_FIELD_RULES)

/** A source's distance field settings as the compiler reads them, each left out when not named. */
export type MeshFieldSettingsWire = {
  /** Whether the mesh's signed distance field is built; `false` builds none. */
  distanceField?: boolean
  /** The resolution scale of the field; 0 builds none, and above 1 reaches the full maximum. */
  distanceFieldScale?: number
  /** Whether the field is built as if every triangle were two-sided. */
  distanceFieldTwoSided?: boolean
  /** The voxels a centimetre of a mesh of scale 1 holds, in any finite number. */
  distanceFieldDensity?: number
  /** The most voxels along one axis the mesh's field holds. */
  distanceFieldMaxResolution?: number
  /** The largest bounding radius, centimetres, of an HLOD cell that gets a field. */
  distanceFieldMaxCellRadius?: number
}
