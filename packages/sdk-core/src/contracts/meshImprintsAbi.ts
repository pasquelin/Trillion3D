/**
 * The mesh imprints product, written once and read by the imprints loader
 * (`../lighting/meshImprintsFile.ts`) and the compiler's Rust
 * (`scripts/build/shared-rules/meshImprints.ts` prints it into `imprint_representation/abi.rs`).
 *
 * A mesh's imprints are the few boxes, each looking at the mesh along one of the six axis directions,
 * that cover its surface: what a surface atlas captures a mesh into. The compiler casts rays at the
 * mesh's triangles to find them, once per mesh (`maxMeshImprints`, `meshImprintMinDensity`,
 * `meshImprintNormalThreshold`, the mesh build settings of `meshBuildAbi.ts`), and writes them with
 * the mesh's box in `meshImprints.bin`, one record per mesh that has any. The lengths are metres, in
 * the mesh's object space — the world's for an HLOD cell's actors.
 */

/** The product holding every mesh's imprints, and the manifest's section naming it. */
export const MESH_IMPRINTS_FILE = 'meshImprints.bin'
/** The first four bytes of `meshImprints.bin`: `T3MC` read as a little-endian `u32`. */
export const MESH_IMPRINTS_MAGIC = 0x434d3354
/** Format of `meshImprints.bin` and of the manifest's `meshImprints` section
 *  (`asset-compiler-rust/src/imprint_representation/encode.rs` lays it out). */
export const MESH_IMPRINTS_VERSION = 1
/** The bytes of the file's head: the magic, the version, the mesh count and the imprint count. */
export const MESH_IMPRINTS_HEAD_BYTES = 16
/** The bytes of a mesh's record: its compiled mesh (or, an HLOD cell's imprints, the cell), its flags
 *  (`MESH_IMPRINTS_FLAG_TWO_SIDED`, `MESH_IMPRINTS_FLAG_HLOD_CELL`), the low and the high corner of its
 *  box in metres (six `f32`), then the rank of its first imprint in the imprint table and how many it
 *  has (two `u32`). */
export const MESH_IMPRINTS_MESH_BYTES = 40
/** The bytes of an imprint's record: its box's centre (the origin) and half-extents in the imprint's own
 *  axes, the imprint's three axes (three `f32` each, unit vectors in the mesh's space; the third, its
 *  direction, looks out of the mesh), then its direction index (a `u32`). */
export const MESH_IMPRINTS_IMPRINT_BYTES = 64
/** The bit of a record's flags that says a quarter of the mesh's triangles or more are two-sided
 *  (or the build asked for all): it was covered as foliage is, by the outer imprints alone. */
export const MESH_IMPRINTS_FLAG_TWO_SIDED = 1
/** The bit of a record's flags that says the imprints are an HLOD actor's, not a compiled mesh's: its
 *  `mesh` word names a cell of the world's chain of HLOD cells, as a distance field's does
 *  (`DISTANCE_FIELD_FLAG_HLOD_CELL`), and its metres lie in the world's space. */
export const MESH_IMPRINTS_FLAG_HLOD_CELL = 2
/** The directions an imprint looks along, indexed 0 to 5: `-x`, `+x`, `-y`, `+y`, `-z`, `+z` — the
 *  direction of an imprint's third axis, the way it faces out of the mesh. */
export const MESH_IMPRINTS_DIRECTIONS = 6
