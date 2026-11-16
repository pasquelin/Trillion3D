/**
 * How a mesh is built — the settings of `meshBuild` for every mesh of the scene and by object, and
 * those a `merge` or `simplify` layer names for its actors' meshes —, written once as a table of
 * rules (`settingRules.ts`): each setting's field, default, bounds and the words a refusal names it
 * by, which the job's resolver (`meshBuildOptions.ts`), the options schema and the compiler's Rust
 * (`scripts/build/shared-rules/abi.ts`) all read. The page format's own bounds — the three
 * precisions' — stay in `page/format.ts`, the resolver and the schema reading them there.
 */
import { DISTANCE_FIELD_RULES, DISTANCE_FIELD_SETTINGS } from './distanceFieldAbi.ts'
import type { MeshFieldSettingsWire } from './distanceFieldAbi.ts'
import { DISPLACEMENT_BAKE_RULES, DISPLACEMENT_BAKE_SETTINGS } from './displacementBakeAbi.ts'
import type { MeshDisplacementBakeSettingsWire } from './displacementBakeAbi.ts'
import type { HlodWireMatch } from './hlodAbi.ts'
import { VOXELIZE_EXTRA } from './materialAbi.ts'
import {
  ANY_NUMBER,
  choiceSetting,
  countSetting,
  flagSetting,
  INT32_RANGE,
  integerSetting,
  nonNegativeSetting,
  numberSetting,
  rulesOf,
} from './settingRules.ts'

/** The job field setting how each mesh is built (`resolveMeshBuild`): the settings of
 *  `MESH_BUILD_SETTINGS` for every mesh of the scene, and under `MESH_BUILD_OBJECTS` the rules
 *  `{ match, …settings }` that set them for the meshes of the objects a match names — as
 *  `voxelize` names its objects. For each setting of a mesh, the first that names it wins: the
 *  first rule matching one of its objects, then the scene's setting, then the mesh's own glTF
 *  `extras` under the setting's name, then its default. The command line's `--mesh-build=` flag
 *  holds it as JSON. A job leaving it out keeps its cache key. */
export const MESH_BUILD_FIELD = 'meshBuild'
/** The command line's flag setting how each mesh is built, its JSON after the `=`. */
export const MESH_BUILD_OPTION = '--mesh-build='
/** The key of `meshBuild` holding its rules by object, in order. */
export const MESH_BUILD_OBJECTS = 'objects'
/** The most KiB a mesh's always-resident size may name: a 32-bit word's. */
export const MAX_ALWAYS_RESIDENT_KIB = 0xffffffff
/** The most rays a voxel casts (`voxelRays`): a larger count casts this many. */
export const MAX_VOXEL_RAYS = 1024
/** The most imprints a mesh may keep (`maxMeshCards`): 32, the one lookup mask of a imprint each direction
 *  the runtime reads a mesh's imprints by holds (`MAX_IMPRINTS_PER_MESH`, `lighting/surfaceAtlas`). The
 *  reference's setting names no bound of its own, but its mask is the same width, so a count past
 *  it names imprints nothing reads and would drop the last directions' (the walls and the roofs). */
export const MAX_MESH_CARDS = 32
/** Rays are cast in packets of this many: a count past 1 is rounded up to a whole packet. */
export const VOXEL_RAY_PACKET = 16
/** A voxel no ray hit is sampled again a level up only when fewer rays than this were cast: with
 *  more, none hitting means the volume is empty. */
export const VOXEL_REMEMBER_BELOW_RAYS = 32

/** The settings of a mesh's build that have a default — the reference's —, by field, in the order
 *  `MESH_BUILD_SETTINGS` lists them:
 *  - `storedTangents`: whether a mesh's pages store its build's tangents, which the shading then
 *    takes in place of the frame it rebuilds from the triangle. They are the source's own
 *    (`TANGENT`) unless the build rebuilds them (`recomputeTangents`, `recomputeNormals`), or the
 *    source has none. A mesh stores none unless a setting names it.
 *  - `keptTriangles`: the share of a mesh's source triangles its finest level may hold, in [0, 1]:
 *    under 1, the finest detail is cut away once its DAG is built, down to the coarsest cut holding
 *    more than that share. A mesh keeps every source triangle unless a setting names a share.
 *  - `trimmedError`: the error a mesh's finest level must reach, at least 0, in percent of the
 *    mesh's size — the square root of the smaller of twice its area and a quarter of its box's
 *    surface: above 0, the finest detail is cut away once its DAG is built, down to the coarsest
 *    cut whose error is under it. A mesh's finest level reaches no error unless a setting names one.
 *  - `dropNearCollapsed`: whether a mesh's build drops a triangle two of whose corners lie within
 *    200 nanometres of each other on every axis (`true`), or only one two of whose corners are
 *    one point (`false`, the default).
 *  - `alwaysResidentKib`: how much of a mesh stays resident whatever the view, in KiB, a whole
 *    number from 0 to `MAX_ALWAYS_RESIDENT_KIB`: its root pages, of 32 KiB each, hold at least that
 *    much of its coarsest clusters, pinned in the geometry pool while the mesh is in the scene. 0
 *    keeps one root page, the least, the default; a size past the mesh keeps it all. Approximate,
 *    by whole pages.
 *  - `recomputeNormals`: whether a mesh's build rebuilds every normal from its triangles (`true`,
 *    the default), the source's own dropped — two triangles sharing an edge are smoothed together
 *    —, and every stored tangent with them; or keeps the source's (`false`), rebuilding only a
 *    normal that is nothing. A mesh whose source has no normals gets the rebuilt ones. A skinned
 *    mesh's build keeps the source's frames whatever the setting.
 *  - `recomputeTangents`: whether a mesh's build rebuilds every stored tangent from its triangles
 *    (`true`, the default), or keeps the source's (`false`) — when it keeps its normals too —,
 *    rebuilding only a tangent whose frame is not whole. Read only when the pages store tangents.
 *  - `useMikkTSpace`: whether the tangents a mesh's build rebuilds are MikkTSpace's (`true`, the
 *    default), or the sum of each vertex's triangles' (`false`).
 *  - `computeWeightedNormals`: whether the normals a mesh's build rebuilds weigh each triangle by
 *    its area times its angle at the vertex (`true`), or alike (`false`, the default).
 *  - `skinnedWeldPosition`: how far, in metres on every axis, two corners of a skinned mesh may
 *    lie apart and its build weld them into one vertex, a number of at least 0: 200 nanometres.
 *  - `skinnedWeldNormal`: how far, on every axis, two unit normals, tangents or bitangents of a
 *    skinned mesh may differ and its build weld their corners into one vertex, a number of at
 *    least 0: 2e-5.
 *  - `skinnedWeldTexture`: how far two texture coordinates of a skinned mesh may differ and its
 *    build weld their corners into one vertex, a number of at least 0: a 1024th.
 *  - `voxelRays`: how many rays are cast across each voxel of a voxelized mesh (`voxelize`) to
 *    sample its surface, a whole number of at least 0: 64. A count is cast as at most
 *    `MAX_VOXEL_RAYS`, and past 1 rounded up to a multiple of `VOXEL_RAY_PACKET`. 0 or 1 casts one
 *    ray: a voxel is then covered whole or not at all, and no coverage is handed over to its
 *    neighbours.
 *  - `voxelLevel`: the level of a voxelized mesh's DAG from which every group is voxels, a whole
 *    number a signed 32-bit word holds: 0, a group is voxels only where they are finer than its
 *    triangles. From 1, every group of that level or above is voxels whatever its triangles' error
 *    — 1 is the first level; a level below 0 acts as 1.
 *  - `voxelBackUp`: how far back, in voxel sides, each ray of a voxel starts before the voxel, a
 *    number: 0. A ray whose nearest hit lies in that stretch counts neither as a hit nor as a
 *    miss. Not read with `voxelSeparable`.
 *  - `voxelSeparable`: whether the rays of a voxel run along its three axes alone (`true`), each
 *    through one face, a hit counting only within the voxel's depth, and the voxel covered whole
 *    where every ray along an axis hits and a ray through its centre does; or in every direction
 *    (`false`, the default).
 *  - `voxelNdf`: whether a voxel fits an isotropic distribution to the normals its rays hit
 *    (`true`, the default): its normal is the fit's axis — the eigenvector of the covariance of
 *    the normals whose other two scales are the most alike — and its record keeps the ratio of
 *    the fit's two widths, a mirror 0 and a sphere of normals one half; the shading still
 *    roughens with the length of their mean. Or its normal is the direction of their mean alone,
 *    the spread dropped and no ratio kept (`false`).
 *  - `voxelOpacity`: whether the coverage stays with its voxels (`true`), none handed over to the
 *    neighbours of a voxel dropped, every voxel a ray hit kept; or the coverage is handed over
 *    until no more voxels are left than it sums to (`false`, the default). The reference also
 *    writes the coverage into the voxel's vertex colour for a material to read; the engine keeps
 *    no such record.
 *  - the distance field's settings (`distanceFieldAbi.ts`): `distanceField`, `distanceFieldScale`,
 *    `distanceFieldTwoSided`, `distanceFieldDensity`, `distanceFieldMaxResolution`.
 *  - `maxMeshCards`: the most imprints the compiler keeps for a mesh, a whole number from 0 to
 *    `MAX_MESH_CARDS`, by default 12. A imprint is a box looking at the mesh along one of the six axis
 *    directions (`meshImprintsAbi.ts`); more imprints cover its surface better and cost more when it is
 *    drawn into the surface atlas. 0 builds none for the mesh.
 *  - `meshCardMinDensity`: how much of its box's face the surfaces a imprint covers must fill for the
 *    imprint to be kept, a number from 0 to 1: 0.2. Changing it rebuilds every mesh's imprints.
 *  - `meshCardNormalThreshold`: how squarely a surface must face a imprint's direction to be covered
 *    by it, the cosine of the angle between them, a number from 0 to 1: 0.25. Changing it rebuilds
 *    every mesh's imprints.
 *  - the baked displacement's settings (`displacementBakeAbi.ts`): `displacementMaps`,
 *    `displacementUvChannel`, `displacementEdgeSplit`, which bake a height map into a mesh that
 *    names a `trimmedError` too.
 *  - `allowAssemblies`: whether the assembly a mesh's glTF `extras.assembly` names — parts, the
 *    meshes drawn once for each node that names them, and nodes, a part and a transform each — is
 *    built: each node of the assembly is then a node of the scene under every node that places the
 *    mesh, carrying its part's mesh, whose pages are written once however many nodes name it
 *    (`true`); or the mesh is its own triangles alone and the import report counts the assemblies
 *    left unbuilt (`false`, the default, as the reference does not build an assembly where its
 *    project switch is off). */
export const MESH_BUILD_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the pages store the build's tangents — the source's glTF TANGENT unless the build
     *  rebuilds them (recomputeNormals, recomputeTangents) or the source has none —, which the
     *  shading takes in place of the frame it rebuilds from the triangle (default false).
     *  @defaultValue false */
    storedTangents: flagSetting('storedTangents', false),
    /** The share of the source's triangles the finest level may hold: under 1, the finest detail is
     *  cut away once the DAG is built, down to the coarsest cut holding more than that share
     *  (default 1). Takes a number from 0 to 1. @defaultValue 1 */
    keptTriangles: numberSetting('keptTriangles', 1, [0, 1]),
    /** The error the finest level must reach, in percent of the mesh's size (the square root of the
     *  smaller of twice its area and a quarter of its box's surface): above 0, the finest detail is
     *  cut away down to the coarsest cut whose error is under it (default 0). Takes a finite number
     *  of at least 0. @defaultValue 0 */
    trimmedError: nonNegativeSetting('trimmedError', 0),
    /** Whether a triangle two of whose corners lie within 200 nanometres of each other on every
     *  axis is dropped before the build; false drops only one two of whose corners are one point
     *  (default false). @defaultValue false */
    dropNearCollapsed: flagSetting('dropNearCollapsed', false),
    /** How much of the mesh stays resident whatever the view, in KiB: its root pages, 32 KiB each,
     *  hold at least that much of its coarsest clusters, pinned in the geometry pool; 0 keeps one
     *  root page, the least (default 0). Takes a whole number from 0 to 4294967295. @defaultValue
     *  0 */
    alwaysResidentKib: integerSetting('alwaysResidentKib', 0, [0, MAX_ALWAYS_RESIDENT_KIB]),
    /** Whether the build rebuilds every normal from the triangles, two triangles sharing an edge
     *  smoothed together, the source's normals dropped, and every stored tangent with them; false
     *  keeps the source's, rebuilding only a normal that is nothing. @defaultValue true */
    recomputeNormals: flagSetting('recomputeNormals', true),
    /** Whether the build rebuilds every stored tangent; false keeps the source's when it keeps its
     *  normals too. @defaultValue true */
    recomputeTangents: flagSetting('recomputeTangents', true),
    /** Whether the tangents the build rebuilds are MikkTSpace's; false sums each vertex's
     *  triangles' tangents (default true). @defaultValue true */
    useMikkTSpace: flagSetting('useMikkTSpace', true),
    /** Whether the normals the build rebuilds weigh each triangle by its area times its angle at
     *  the vertex; false weighs them alike (default false). @defaultValue false */
    computeWeightedNormals: flagSetting('computeWeightedNormals', false),
    /** How far, in metres on every axis, two corners of a skinned mesh may lie apart and be welded
     *  into one vertex (default 2e-7). Takes a finite number of at least 0. @defaultValue 2e-7 */
    skinnedWeldPosition: nonNegativeSetting('skinnedWeldPosition', 2e-7),
    /** How far, on every axis, two unit normals, tangents or bitangents of a skinned mesh may
     *  differ and their corners be welded into one vertex (default 0.00002). Takes a finite number
     *  of at least 0. @defaultValue 0.00002 */
    skinnedWeldNormal: nonNegativeSetting('skinnedWeldNormal', 0.00002),
    /** How far two texture coordinates of a skinned mesh may differ and their corners be welded
     *  into one vertex (default 0.0009765625). Takes a finite number of at least 0. @defaultValue
     *  0.0009765625 */
    skinnedWeldTexture: nonNegativeSetting('skinnedWeldTexture', 1 / 1024),
    /** How many rays are cast across each voxel of a voxelized mesh to sample its surface: at most
     *  1024, a count past 1 rounded up to a multiple of 16; 0 or 1 casts one ray, a voxel then
     *  covered whole or not at all and no coverage handed over to its neighbours (default 64).
     *  Takes a whole number of at least 0. @defaultValue 64 */
    voxelRays: countSetting('voxelRays', 64, 0),
    /** The level of the mesh's DAG from which every group is voxels, whatever its triangles' error:
     *  0 leaves a group voxels only where they are finer than its triangles; from 1, every group of
     *  that level or above is voxels (default 0). Takes a whole number from -2147483648 to
     *  2147483647. @defaultValue 0 */
    voxelLevel: integerSetting('voxelLevel', 0, INT32_RANGE),
    /** How far back, in voxel sides, each ray of a voxel starts before it: a ray whose nearest hit
     *  lies in that stretch counts neither as a hit nor as a miss. @defaultValue 0 */
    voxelBackUp: numberSetting('voxelBackUp', 0, ANY_NUMBER),
    /** Whether the rays of a voxel run along its three axes alone, each through one face and a hit
     *  counting only within the voxel's depth, the voxel covered whole where every ray along an
     *  axis hits and a ray through its centre does; false casts rays in every direction (default
     *  false). @defaultValue false */
    voxelSeparable: flagSetting('voxelSeparable', false),
    /** Whether a voxel fits an isotropic distribution to the normals its rays hit — its normal the
     *  fit's axis, its record keeping the ratio of the fit's two widths, the shading roughening
     *  with the length of their mean —; false keeps the direction of their mean alone and no ratio
     *  (default true). @defaultValue true */
    voxelNdf: flagSetting('voxelNdf', true),
    /** Whether the coverage stays with its voxels, none handed over to the neighbours of a voxel
     *  dropped and every voxel a ray hit kept; false hands the coverage over until no more voxels
     *  are left than it sums to. @defaultValue false */
    voxelOpacity: flagSetting('voxelOpacity', false),
    /** Whether the assembly the mesh's glTF extras.assembly names is built: parts (meshes by their
     *  rank, each with an optional materialRemap, a glTF material for each of its primitives) and
     *  nodes (a part and a glTF node's matrix, or translation, rotation and scale each); each node
     *  of the assembly is then a node of the scene under every node that places the mesh, carrying
     *  its part's mesh, whose pages are written once however many nodes name it. @defaultValue
     *  false */
    allowAssemblies: flagSetting('allowAssemblies', false),
    ...DISTANCE_FIELD_RULES,
    /** The most imprints the compiler keeps for the mesh: boxes, each looking at the mesh along one of
     *  the six axis directions, that cover its surface and that a surface atlas captures the mesh
     *  into. Takes a whole number from 0 to 32. @defaultValue 12 */
    maxMeshCards: integerSetting('maxMeshCards', 12, [0, MAX_MESH_CARDS]),
    /** How much of its box's face the surfaces a imprint covers must fill for the imprint to be kept,
     *  from 0 to 1; changing it rebuilds every mesh's imprints (default 0.2). Takes a number from 0 to
     *  1. @defaultValue 0.2 */
    meshCardMinDensity: numberSetting('meshCardMinDensity', 0.2, [0, 1]),
    /** How squarely a surface must face a imprint's direction to be covered by it, the cosine of the
     *  angle between them, from 0 to 1; changing it rebuilds every mesh's imprints (default 0.25).
     *  Takes a number from 0 to 1. @defaultValue 0.25 */
    meshCardNormalThreshold: numberSetting('meshCardNormalThreshold', 0.25, [0, 1]),
    ...DISPLACEMENT_BAKE_RULES,
  }))()
/** The precision of a mesh's position grid, a whole number from `MIN_POSITION_PRECISION` to
 *  `MAX_POSITION_PRECISION` (`page/format.ts`): its pages place every position on cells of
 *  `2^-n` centimetre. Left out, the precision follows the mesh's density — seven less the mean base-2
 *  logarithm, rounded, of the half-diagonal in centimetres of its finest clusters' boxes, never
 *  finer than a sixteenth of a centimetre — and falls as far as the widest cluster needs to fit
 *  2^21 cells an axis. */
export const POSITION_PRECISION_SETTING = 'positionPrecision'
/** The bits an axis of a mesh's octahedral normals, a whole number from 1 to
 *  `MAX_NORMAL_PRECISION` (`page/format.ts`); left out, 8. */
export const NORMAL_PRECISION_SETTING = 'normalPrecision'
/** The bits of the angle of a mesh's stored tangents (`storedTangents`), a whole number
 *  from 0 to `MAX_TANGENT_PRECISION` (`page/format.ts`), their bitangent's sign one more; left out,
 *  7. */
export const TANGENT_PRECISION_SETTING = 'tangentPrecision'
/** The settings a mesh's build reads, `meshBuild` and each of its rules naming any of them: the
 *  fields of `MESH_BUILD_RULES` in order, then the three precisions. */
export const MESH_BUILD_SETTINGS = /* @__PURE__ */ (() =>
  [
    'storedTangents',
    'keptTriangles',
    'trimmedError',
    'dropNearCollapsed',
    'alwaysResidentKib',
    'recomputeNormals',
    'recomputeTangents',
    'useMikkTSpace',
    'computeWeightedNormals',
    'skinnedWeldPosition',
    'skinnedWeldNormal',
    'skinnedWeldTexture',
    'voxelRays',
    'voxelLevel',
    'voxelBackUp',
    'voxelSeparable',
    'voxelNdf',
    'voxelOpacity',
    'allowAssemblies',
    ...DISTANCE_FIELD_SETTINGS,
    'maxMeshCards',
    'meshCardMinDensity',
    'meshCardNormalThreshold',
    ...DISPLACEMENT_BAKE_SETTINGS,
    POSITION_PRECISION_SETTING,
    NORMAL_PRECISION_SETTING,
    TANGENT_PRECISION_SETTING,
  ] as const satisfies readonly (keyof MeshBuildSettingsWire)[])()

/** How a mesh's source is read as the compiler reads it, each left out when not named: never an
 *  HLOD layer's, whose builders keep the frames they make. */
export type MeshInputSettingsWire = {
  /** Rebuilds every normal from the triangles (`true`), or keeps the source's (`false`). */
  recomputeNormals?: boolean
  /**
   * Rebuilds every stored tangent from the triangles (`true`), or keeps the source's (`false`),
   * when the normals are kept too.
   */
  recomputeTangents?: boolean
  /**
   * Whether rebuilt tangents are MikkTSpace's (`true`), or the sum of their triangles' (`false`).
   */
  useMikkTSpace?: boolean
  /**
   * Whether rebuilt normals weigh each triangle by its area and angle (`true`), or alike (`false`).
   */
  computeWeightedNormals?: boolean
  /**
   * How far apart, in metres on every axis, a skinned mesh's corners may lie and still be welded.
   */
  skinnedWeldPosition?: number
  /** How far apart, on every axis, a skinned mesh's unit normals may differ and still be welded. */
  skinnedWeldNormal?: number
  /** How far apart a skinned mesh's texture coordinates may differ and still be welded. */
  skinnedWeldTexture?: number
}
/** How a voxelized mesh's voxels are sampled as the compiler reads it, each left out when not named:
 *  a `voxel` layer's `meshBuild` names these alone, a `merge` or `simplify` layer's none. */
export type MeshVoxelSettingsWire = {
  /** How many rays are cast across each voxel to sample its surface, a whole number from 0. */
  voxelRays?: number
  /** The level of the DAG from which every group is voxels, a whole number; 0 by default. */
  voxelLevel?: number
  /** How far back, in voxel sides, each ray starts before its voxel, a number; 0 by default. */
  voxelBackUp?: number
  /** Whether a voxel's rays run along its three axes alone (`true`), or in every direction. */
  voxelSeparable?: boolean
  /** Whether a voxel fits a normal distribution to the normals its rays hit (`true`, the default). */
  voxelNdf?: boolean
  /** Whether a voxel keeps its coverage (`true`), or hands it over to its neighbours (`false`). */
  voxelOpacity?: boolean
}
/** Whether a mesh's assembly is built, as the compiler reads it, left out when not named: never an
 *  HLOD layer's, whose actors' meshes have none. */
export type MeshAssemblySettingsWire = {
  /** Whether the assembly named by the mesh's glTF `extras.assembly` is built; false by default. */
  allowAssemblies?: boolean
}
/** The mesh imprints' settings as the compiler reads them, each left out when not named: never an
 *  HLOD layer's, whose cells' imprints are built at the scene's. */
export type MeshImprintsSettingsWire = {
  /** The most imprints kept for a mesh, a whole number from 0 to `MAX_MESH_CARDS`; 12 by default. */
  maxMeshCards?: number
  /** How much of a imprint's box face the mesh's surfaces must fill to keep it, from 0 to 1. */
  meshCardMinDensity?: number
  /** How squarely a surface must face a imprint's direction to be covered by it, from 0 to 1. */
  meshCardNormalThreshold?: number
}
/** One source's mesh build settings as the compiler reads them, each left out when not named. */
export type MeshBuildSettingsWire = MeshInputSettingsWire &
  MeshVoxelSettingsWire &
  MeshAssemblySettingsWire &
  MeshFieldSettingsWire &
  MeshImprintsSettingsWire &
  MeshDisplacementBakeSettingsWire & {
    /** Whether the mesh's pages store its build's tangents (`true`); false by default. */
    storedTangents?: boolean
    /** The share of the source triangles the finest level may hold, from 0 to 1; 1 keeps all. */
    keptTriangles?: number
    /** The error the finest level must reach, at least 0, in percent of the mesh's size. */
    trimmedError?: number
    /**
     * Whether a triangle with two corners within 200 nanometres of each other on every axis is
     * dropped (`true`), or only one whose corners coincide (`false`, the default).
     */
    dropNearCollapsed?: boolean
    /** How much of the mesh stays resident whatever the view, in KiB, a whole number from 0. */
    alwaysResidentKib?: number
    /** The bits of the mesh's position grid, a whole number; left out, it follows its density. */
    positionPrecision?: number
    /**
     * The bits of each axis of the mesh's octahedral normals, from 1 to the page format's maximum.
     */
    normalPrecision?: number
    /**
     * The bits of the angle of the mesh's stored tangents, from 0 to the page format's maximum.
     */
    tangentPrecision?: number
  }
/** The mesh build settings as the compiler reads them (`resolveMeshBuild` writes them). */
export type MeshBuildWire = MeshBuildSettingsWire & {
  /** The rules setting the meshes of the objects each names by `match`, in order. */
  objects?: (MeshBuildSettingsWire & { match: HlodWireMatch })[]
}

/** What an HLOD actor's mesh keeps of its shape as its DAG is built (`VOXELIZE_EXTRA`, its key):
 *  `none`, or `area`, its simplification keeping the area its border loses. Voxels far away are a
 *  `voxel` layer's. */
export const HLOD_SHAPE_PRESERVATIONS = ['none', 'area'] as const
/** One of `HLOD_SHAPE_PRESERVATIONS`. */
export type HlodShapePreservation = (typeof HLOD_SHAPE_PRESERVATIONS)[number]
/** How a mesh keeps its shape as its DAG is built, each setting also the key of a glTF mesh's
 *  `extras` naming it, its default the reference's:
 *  - `shapePreservation` (`VOXELIZE_EXTRA`): a mesh keeps no shape apart unless a setting names one.
 *  - `edgeLengthBound`: the bound on the edges a mesh's simplification makes, a number of at least
 *    0: a collapse costs at least the square of each edge it makes over it, in units where the
 *    group's mean triangle is a quarter to a half of a unit across, so no long sliver appears; 0
 *    bounds nothing, the default.
 *  - `holdTextureCoordinates`: whether a mesh's simplification takes its texture coordinates from
 *    the vertices a collapse keeps instead of solving them, counting nothing of them in the error
 *    — for texture sets holding values that do not blend, as indices —: `true` or `false`, the
 *    default. */
export const HLOD_SHAPE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** What the mesh keeps of its shape as its DAG is built: none, or area, its simplification
     *  keeping the area its border loses; voxels far away are a voxel layer's (default none). Takes
     *  one of 'none', 'area'. @defaultValue "none" */
    [VOXELIZE_EXTRA]: choiceSetting(VOXELIZE_EXTRA, 'none', HLOD_SHAPE_PRESERVATIONS),
    /** A collapse costs at least the square of each edge it makes over this bound, in units where
     *  the group's mean triangle is a quarter to a half of a unit across, so no long sliver
     *  appears; 0 bounds nothing (default 0). Takes a finite number of at least 0. @defaultValue
     *  0 */
    edgeLengthBound: nonNegativeSetting('edgeLengthBound', 0),
    /** Whether texture coordinates are taken from the vertices a collapse keeps instead of solved,
     *  counting nothing in the error, for texture sets holding values that do not blend (default
     *  false). @defaultValue false */
    holdTextureCoordinates: flagSetting('holdTextureCoordinates', false),
  }))()
/** The settings a `merge` or `simplify` layer's `meshBuild` names for the mesh of each actor it
 *  builds, as the reference reads them from the layer: what its finest level keeps, whether its
 *  near-collapsed triangles are dropped and its always-resident size — a mesh's own settings,
 *  `meshBuild`'s —, and how it keeps its shape (`HLOD_SHAPE_RULES`); each its default, the
 *  reference's, when left out. An actor's mesh stores the tangents its builder bakes, none other. */
export const HLOD_MESH_BUILD_SETTINGS = [
  'keptTriangles',
  'trimmedError',
  'dropNearCollapsed',
  'alwaysResidentKib',
  VOXELIZE_EXTRA,
  'edgeLengthBound',
  'holdTextureCoordinates',
] as const satisfies readonly (keyof HlodBuiltMeshWire)[]
/** A `merge` or `simplify` layer's `meshBuild` as the compiler reads it
 *  (`HLOD_MESH_BUILD_SETTINGS`), each setting left out when not named. */
export type HlodBuiltMeshWire = Omit<
  MeshBuildSettingsWire,
  | 'storedTangents'
  | keyof MeshInputSettingsWire
  | keyof MeshVoxelSettingsWire
  | keyof MeshAssemblySettingsWire
  | keyof MeshImprintsSettingsWire
  | keyof MeshDisplacementBakeSettingsWire
> & {
  /** How the mesh keeps its shape as its DAG is built: `none`, or `area`; `none` by default. */
  shapePreservation?: HlodShapePreservation
  /** The bound on the edges a simplification makes, at least 0; 0 bounds nothing, the default. */
  edgeLengthBound?: number
  /**
   * Whether simplification takes texture coordinates from the vertices a collapse keeps (`true`),
   * rather than solving them (`false`, the default).
   */
  holdTextureCoordinates?: boolean
}
/** A layer's `meshBuild` as the compiler reads it: a `merge` or `simplify` layer's, naming how the
 *  mesh of each actor it builds is built, or a `voxel` layer's, naming how its cells' voxels are
 *  sampled (`MeshVoxelSettingsWire`) and nothing else; each setting left out when not named. */
export type HlodMeshBuildWire = HlodBuiltMeshWire | MeshVoxelSettingsWire
