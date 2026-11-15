import type { AssetScope, PreparationProgress } from './base.ts'
import type { Simplification } from './compilerAbi.ts'
import type { HlodOptions } from './hlodOptions.ts'
import type {
  MaterialsOption,
  ResponsiveOption,
  TemporalAntialiasingOption,
} from './materialOptions.ts'
import type { VoxelizeOption } from './voxelizeOptions.ts'
import type {
  PartitionGridOption,
  PartitionGridsOption,
  PartitionSchemeOption,
} from './partitionOptions.ts'
import type { MeshBuildOption } from './meshBuildOptions.ts'
import type { HairEndingPointOption } from './hairEndingPointOptions.ts'
import type { HairGroupsOption } from './hairGroupsOptions.ts'
import type { LightmapBakeOption } from './lightmapBakeAbi.ts'
import type { RagdollOption } from './ragdollAbi.ts'
import type {
  DrawDistanceSettings,
  ObjectSettings,
  ObjectSettingsOption,
  SkinnedInstanceSettings,
} from './objectOptions.ts'
import type { DagWarning } from './dag.ts'
import type { JobSnapshot } from '../runtime/jobs/jobs.ts'

/** A warning of the scene tables, on the `tables` phase's event: a material's `extras` the job did
 *  not follow (`RESPONSIVE_EXTRA_IGNORED`, `SKY_EXTRA_IGNORED`), a masked material read at a texture
 *  set past the eight a vertex carries (`RAY_TRACING_TEXCOORD_OUT_OF_RANGE`), a material's glTF
 *  extension the image does not show (`gltf-specular-color-not-drawn`,
 *  `gltf-iridescence-not-drawn`, `gltf-sheen-dropped`), a clip's event left out
 *  (`ANIMATION_EVENT_IGNORED`) or a channel of no node left out of its length
 *  (`ANIMATION_LENGTH_IGNORED`, docs/compiler/clip-events.md); the job goes on. */
export interface TablesWarning {
  /** Which warning. */
  code:
    | 'RESPONSIVE_EXTRA_IGNORED'
    | 'SKY_EXTRA_IGNORED'
    | 'RAY_TRACING_TEXCOORD_OUT_OF_RANGE'
    | 'gltf-specular-color-not-drawn'
    | 'gltf-iridescence-not-drawn'
    | 'gltf-sheen-dropped'
    | 'ANIMATION_EVENT_IGNORED'
    | 'ANIMATION_LENGTH_IGNORED'
  /** The rank of the material it is about, for a material's. */ material?: number
  /** The rank of the animation it is about, for a clip's. */ animation?: number
  /** Words for a person to read: what was left out, and where. */ message: string
}

/** A warning an event carries: a primitive's DAG warning, or one of the scene tables. */
export type CompilerWarning = DagWarning | TablesWarning

/** One JSON event from the native compiler's stderr. */
export interface CompilerEvent {
  /** What happened: `progress`, `phase`, `done`… */ event: string
  /** The job the event belongs to. */ job: string
  /** Share of the work done, 0 to 1. */ ratio?: number
  /** The step the compiler is in. */ phase?: string
  /** How the job ended. */ status?: string
  /** An error's stable name. */ code?: string
  /** Words for a person to read. */ message?: string
  /** The file the event is about. */ file?: string
  /** The sub-step inside the phase. */ step?: string
  /** Units of work done. */ completed?: number
  /** Units of work in all. */ total?: number
  /** Bytes written or read. */ bytes?: number
  /** In the page, an allocation refused (`memoryRefused`): the bytes it asked. */ asked?: number
  /** In the page, an allocation refused: the alignment it asked its bytes at. */ align?: number
  /** In the page, an allocation refused: the bytes the memory had reached. */ reached?: number
  /** Primitives handled. */ primitives?: number
  /** Cache entries the prune removed. */ removedKeys?: number
  /** Bytes the prune freed. */ removedBytes?: number
  /** Jobs in the batch. */ jobs?: number
  /** The finished pointer, on the last event. */ pointer?: ProgressPointer
  /** The mesh the event is about. */ mesh?: number
  /** The primitive the event is about. */ primitive?: number
  /** Its warnings: a primitive's DAG warnings on its `primitive` event, the scene tables' on the
   *  `tables` phase's (`TablesWarning`). */
  warnings?: CompilerWarning[]
  [key: string]: unknown
}

/** What a finished job's pointer says, as progress shows it. */ export interface ProgressPointer {
  /** Triangles kept. */ selectedTriangles?: number
  /** Primitives compiled. */ primitives?: number
  /** How long it took. */ metrics?: { wallMs?: number }
}

/** Where progress is written. */ export interface ProgressStream {
  /** Whether it is a live terminal. */ isTTY?: boolean
  /** Terminal width, in characters. */ columns?: number
  /** Writes text out. */ write(text: string): unknown
}

/** A terminal progress display. */ export interface TerminalProgress {
  /** Shows one event. */ event(event: CompilerEvent): void
  /** Prints a note. */ note(text: string): void
  /** Prints a failure. */ fail(message: string): void
  /** Warning-level messages counted so far: what `--strict` refuses. */ readonly warnings: number
}

/** How a terminal progress display looks. */ export interface TerminalProgressOptions {
  /** The job's name. */ label?: string
  /** The job's number. */ index?: number
  /** How many jobs in all. */ total?: number
  /** Where to write. */ stream?: ProgressStream
  /** Bar width. */ width?: number
  /** Least milliseconds between redraws. */ interval?: number
  /** Also tell the info codes and every occurrence in the end-of-job summary. */ verbose?: boolean
}

/** How `prepare` compiles a model. */ export interface PrepareOptions {
  /** The address the model's files load from. */ resourceBaseUrl: string
  /** The compiler program to run. */ executable?: string
  /** Threads the compiler may use; every core of the machine when omitted. */ threads?: number
  /** Memory the compiler may use, in MB. @defaultValue 4096 */ ramBudgetMb?: number
  /** How meshes are simplified. @defaultValue "qem-endpoints" */ simplification?: Simplification
  /** The world's HLOD: the simple form (`levels`, `default`) or the expert form (`layers`, `assign`, `default`), over the objects a node's
   *  `extras.hlod` mark or a rule names, or the default layer. Left out, the job builds no HLOD. */
  hlod?: HlodOptions
  /** The scene's temporal anti-aliasing level, written in its manifest — `'off'`, `'low'`,
   *  `'medium'`, `'high'`, `'max'`, `true` the default level, `false` off —: the runtime's
   *  `'scene'` setting, below the quality, the page and the editor; the first loaded scene naming
   *  it decides (`resolveTemporalAntialiasing`). Left out, the runtime's own, `'max'`. */
  temporalAntialiasing?: TemporalAntialiasingOption
  /** The objects whose materials are responsive in the temporal anti-aliasing — their pixels'
   *  history restarts every image (`'full'`): a node's name, a pattern on it, or a match
   *  (`resolveResponsive`). Left out, none. */
  responsive?: ResponsiveOption
  /** Settings by material name — `{ name: { responsive } }`, how far the temporal anti-aliasing
   *  trusts the history on its pixels: `'off'`, `'medium'`, `'full'`, `true` for `'full'`, `false`
   *  for `'off'` —, winning over `responsive` and the material's own `extras`
   *  (`resolveMaterials`). Left out, none. */
  materials?: MaterialsOption
  /** The objects whose meshes are voxelized far away — their coarse levels bricks of voxels, a
   *  leaf's cut-out kept —: a node's name, a pattern on it, or a match (`resolveVoxelize`); the
   *  HLOD `foliage` group's objects are without it. Left out, none. */
  voxelize?: VoxelizeOption
  /** How the spatially loaded objects are cut into cells and streamed: `'hashSet'`, the
   *  reference's default — a loose hierarchical grid with no top, each cell loading while the view
   *  comes within its grid's range of the box around its content, the cells of a higher level
   *  first, each HLOD level `i` on a grid of `(2 << i)` times the main grid's cell and range —, or
   *  `'spatialHash'` — the older square grid over the world, each cell loading by its square, an
   *  object no cell below the top holds always loaded, each HLOD layer on the grid its `cellSize`
   *  and `loadingRange` name; `true` the default (`resolvePartitionScheme`). Left out, `'hashSet'`,
   *  the cache key unchanged. */
  partitionScheme?: PartitionSchemeOption
  /** The partition's main grid, every spatially loaded object streaming on it: `{ cellSize,
   *  loadingRange, priority, origin, blockOnSlowStreaming }` — its cell side and loading range in
   *  metres, its load priority among the grids, the lower the sooner, its origin (glTF `x`, `z`,
   *  or under `hashSet` `x`, `y`, `z`), whether a load waits for its cells near the view while the
   *  session's `worldStreamingBlockOnSlowStreaming` is on —, and each scheme's own settings — under
   *  `hashSet` `{ streamBounds, flat, hlodGrids, hlodLayers, hlodLayerGrids }`, under
   *  `spatialHash` `{ nestedLevels, pullCoarser, smallByCentre }`, the other scheme's refused —,
   *  each the reference's when left out (128 m, 256 m, 0, the origin, `false`, `'content'`,
   *  `true`, `2 << level` the main grid's, every layer of the HLOD, none, `false`, `false`,
   *  `true`); `true` every
   *  default, `false` the streaming off: every object loaded with the scene, no HLOD built
   *  (`resolvePartitionGrid`). Left out, the reference's main grid, the cache key unchanged. */
  partitionGrid?: PartitionGridOption
  /** Several streaming grids instead of the one `partitionGrid`, each under a `name`, the first
   *  the default; an object picks its grid by `runtimeGrid` (`resolvePartitionGrids`).
   *  Left out, the one reference main grid, the cache key unchanged. */
  partitionGrids?: PartitionGridsOption
  /** How each mesh is built: `{ storedTangents, keptTriangles, trimmedError, dropNearCollapsed,
   *  alwaysResidentKib, recomputeNormals, recomputeTangents, useMikkTSpace,
   *  computeWeightedNormals, skinnedWeldPosition, skinnedWeldNormal, skinnedWeldTexture,
   *  voxelRays, voxelLevel, voxelBackUp, voxelSeparable, voxelNdf, voxelOpacity, allowAssemblies,
   *  distanceField, distanceFieldScale, distanceFieldTwoSided, distanceFieldDensity,
   *  distanceFieldMaxResolution, maxMeshCards, meshCardMinDensity, meshCardNormalThreshold,
   *  displacementMaps, displacementUvChannel, displacementEdgeSplit,
   *  positionPrecision, normalPrecision, tangentPrecision, objects }`
   *  — whether its pages store the build's tangents (default `false`), the share of its triangles
   *  (default 1) and the error in percent of its size (default 0) its finest level is cut to,
   *  whether a triangle two of whose corners lie within 200 nanometres is dropped (default
   *  `true`), how many KiB of it stay resident whatever the view, its root pages of 32 KiB holding
   *  at least that much (default 0, one root page), whether the build rebuilds every normal
   *  (default `true`) and every stored tangent (default `true`), the tangents MikkTSpace's
   *  (default `true`), the normals weighed by area and angle (default `false`), and how far a
   *  skinned mesh's corners may differ and be welded — metres (default 2e-7), unit vectors
   *  (default 2e-5), texture coordinates (default 1/1024) —, how a voxelized mesh's voxels are
   *  sampled: the rays cast across each (default 64), the DAG level from which every group is
   *  voxels (default 0: where they are finer than its triangles), how far back a ray starts, in
   *  voxel sides (default 0), whether the rays run along the axes alone (default `false`), whether
   *  a voxel keeps its normals' spread (default `true`) and its coverage as opacity (default
   *  `false`), whether the assembly its glTF `extras.assembly` names — parts and nodes — is built,
   *  each node a node of the scene carrying its part's mesh, whose pages are written once (default
   *  `false`: its own triangles alone), the cards found for each mesh — boxes, each looking at it
   *  along one of the six axis directions, that cover its surface —: the most it keeps (a whole
   *  number from 0 to 32, default 12, 0 builds none), how much of its box's face a card's
   *  surfaces must fill to be kept (0 to 1, default 0.2) and the cosine at which a surface faces a
   *  card squarely enough to be covered by it (0 to 1, default 0.25), the height maps baked into
   *  the triangles of a mesh of one
   *  triangle primitive that names a `trimmedError` — `[{ texture: { index }, magnitude, center }]`,
   *  the first the one read, default none: nothing baked —, the set of texture coordinates they are
   *  read at (0 to 7, default 0) and how the tessellation shares the vertex it adds on an edge
   *  (`seams`, the default, or `always-duplicate`), the position grid of its pages (cells
   *  of 2^-n centimetre, a whole number from -20 to 43; default none: the mesh's density sets it),
   *  the bits an axis of its normals (1 to 15, default 8) and of its stored tangents' angle (0 to
   *  12, default 7), `objects`
   *  the rules `{ match, …settings }` setting them for the meshes
   *  of the objects a match names; for each setting, the first rule matching, the scene's, the
   *  mesh's own `extras`, the default (`resolveMeshBuild`). Left out, every default, the cache key
   *  unchanged. */
  meshBuild?: MeshBuildOption
  /** Each object's settings: `{ spatiallyLoaded, skinnedInstance, drawDistance, runtimeGrid, farField,
   *  objects }` —
   *  whether it streams on the partition's main grid, drawn while the view lies within the grid's
   *  loading range of its cell (default `true`: an animated object streams too, no HLOD standing
   *  for it past its cell's range), or is loaded with the scene and always drawn (`false`);
   *  whether a skinned object plays a clip baked into the scene's animation banks on the GPU,
   *  every instance of one clip, mesh and settings in one pose — `true` every default, `false`
   *  (the default) its host's clips move it, or `{ clip, looping, playRate, position, boundsScale,
   *  animationMinScreenSize, mobility }`, each its default when left out: the first animation
   *  moving a joint of its skin, `true`, 1, 0, 1, 0 the run-time setting
   *  `animationMinScreenSize`, `'movable'` —; the distances from the eye, in the scene's units, it
   *  is drawn at, culled when the sphere of its bounds lies wholly nearer than `min` or wholly
   *  farther than `max` (`cutDrawDistanceCulling`, `cutDistanceCullToSphereEdge`), a `min` or a
   *  `max` of 0 naming none: `false` (the default) none, or `{ min, max, perInstance }`, 0, 0
   *  and `false` when left out, `perInstance` an instance of an instanced mesh, tested at its
   *  bounds' centre and drawn at every distance without a `max` —; `runtimeGrid`, the name of the streaming grid it streams on
   *  (`partitionGrids`; the first when it names none or one the job does not hold); `farField`,
   *  whether a view's primed depth draws it (`false` by default); `objects` the
   *  rules `{ match, …settings }` setting them for the objects a match names; for each setting,
   *  the first rule matching, the scene's, the node's own `extras`, the default
   *  (`resolveObjectSettings`). Left out, every default, the cache key unchanged. */
  objectSettings?: ObjectSettingsOption
  /** Whether the compiled scene gets a volumetric lightmap — its indirect light baked in bricks of
   *  spherical harmonics samples, traced on the CPU as the reference's GPU lightmapper traces it,
   *  written as `volumetric-lightmap.bin` and named by the manifest's `volumetricLightmap` — and how
   *  it is baked: `true` every default, `false` none, or `{ detailCellSize, qualityMultiplier,
   *  giSamples, maxRefinementLevels, irradianceCaching, irradianceCacheQuality,
   *  irradianceCacheSpacing, irradianceCacheCornerRejection, automaticVolumeExpand,
   *  automaticVolumeLimit, volumes, skyLight }` — the finest cell in metres (default 2), the paths a probe
   *  takes: `giSamples` (512) times `qualityMultiplier` (4), the levels of bricks (3, at most 4),
   *  whether paths end in an irradiance cache (default `true`) of that many building passes
   *  (128) and cells of that many metres (0.32), rejected within that many cells of a corner (1),
   *  how far the scene's box grows (5 m) and the half-size it is cut to (100 m) when no volume is
   *  named, and the boxes `[lower, upper]` in metres the volume covers (default none: the
   *  scene's own) and the sky light the bake shines (`skyLight`: `true`, or `{ intensity, color,
   *  lowerHemisphereColor, castShadows }`, default none: a flat sky, as no captured sky reaches a
   *  compile job; it lights the bounces and, casting shadows, fills the layer of the sky's bent
   *  normal) (`resolveLightmapBake`). Left out, no bake, the cache key unchanged. */
  lightmapBake?: LightmapBakeOption
  /** Whether each curve of a hair groom (an Alembic curves object, a USD `BasisCurves`) is given one
   *  control point more at its end, a tenth of its last segment past its last point, so that the
   *  strip of triangles drawn from the points keeps the last segment (`resolveHairEndingPoint`); a
   *  job that gives the point, the default, keeps its cache key. @defaultValue true */
  hairEndingPoint?: HairEndingPointOption
  /** The settings of the groups of a hair groom, by group number (the whole numbers its curves are cut
   *  into groups by): each group may set `stableRasterization` (the group does not alias, and may look
   *  thicker) and `scatterSceneLighting` (short hair takes the light of the surface under it, as skin
   *  does); a setting left out follows the project's, as does a group not named (`resolveHairGroups`).
   *  Left out, every group follows the project; the cache key unchanged. */
  hairGroups?: HairGroupsOption
  /** The ragdoll fitted to a skinned model, as Unreal's Create Physics Asset makes one — a capsule
   *  a bone that counts, its swing-twist joint to its parent part with limits by its role, its mass
   *  —, written into the scene tables and read as `model.skeleton.ragdoll`: `true` every default,
   *  `false` none, or `{ minBoneSize, minWeldSize, minVertices, vertexWeight, bodyForAll,
   *  radiusPercentile, mass }` — the size in metres under which a bone joins its parent, the one
   *  under which it is passed over, the fewest vertices of a part, whether a vertex counts for its
   *  `'dominant'` bone or `'any'` weighting it, whether every bone makes a part, the share of a
   *  part's vertices its radius reaches and the kilograms of a body 1.8 m tall —, and every other
   *  number of the fit's laws (`ragdollAbi.ts`: the capsules', the masses', the joints' ranges, the
   *  reading of the body); each setting's
   *  default and bounds are its rule's (`RAGDOLL_RULES`, `resolveRagdoll`); left out, the model has
   *  none and the cache key is unchanged. */
  ragdoll?: RagdollOption
  /** Stops the job when aborted. */ signal?: AbortSignal
  /** Called on each event. */
  onProgress?: (event: CompilerEvent & Partial<PreparationProgress>) => void
}

/** What a finished compilation reports. */ export interface CompilationSummary {
  /** Always `'ready'`. */ status: 'ready'
  /** The cache key. */ key: string
  /** Full or streamed. */ scope: AssetScope
  /** Where a page loads it. */ url: string
  /** The pointer file. */ pointer: string
  /** The cache folder. */ cache: string
  /** The compiler's version. */ compilerVersion: string
  /** Triangles kept. */ selectedTriangles: number
  /** Triangles in the source. */ sourceTriangles?: number | null
  /** Nodes in the hierarchy. */ totalNodes?: number | null
  /** Whether meshes were simplified. */ simplification?: boolean
  /** What the compiler could not do. */ unsupported?: unknown
}

/** What a job proved before keeping an existing folder instead of writing it (`null` when it compiled; `clusterHierarchyPagesMs` is then `null` too). */
export interface ReusedFolder {
  /** Files checked. */ files: number
  /** Bytes of those files. */ fileBytes: number
  /** Cache objects checked. */ objects: number
  /** Bytes of those objects. */ objectBytes: number
  /** Texture levels checked. */ textureLevels: number
  /** Time the check took. */ validateMs: number
}

/** The settings a compile resolves for a node (`CompiledNode.settings`), every one named: each of
 *  `ObjectSettings` as the first rule naming the node, the scene's setting, the node's own `extras`
 *  or the default gives it, and the HLOD layer its object enters. */
export type CompiledNodeSettings = Required<
  Omit<ObjectSettings, 'skinnedInstance' | 'drawDistance' | 'runtimeGrid'>
> & {
  /** `false` when it is no instanced skinned object, else every setting, the clip `null` when
   *  none is named. */
  skinnedInstance:
    | false
    | (Required<Omit<SkinnedInstanceSettings, 'clip'>> & {
        clip: number | string | null
      })
  /** `false` for none, else its distances. */ drawDistance: false | Required<DrawDistanceSettings>
  /** `null` for the first grid. */ runtimeGrid: string | null
  /** The HLOD layer its object enters (`HLOD_MARK`): its mark's, the first `hlod.assign` rule's
   *  matching it, its world actor's or the job's default; `null` for none — out of the HLOD, or a
   *  node that draws no mesh and carries no mark. */
  hlod: string | null
}

/** One node of the scene a compile of a source publishes (`listNodes`): its rank — what a rule's
 *  `match.index` names —, its name if it has one, its parent's rank, whether it draws a mesh, and
 *  what the job's rules can name it by and give it. */
export interface CompiledNode {
  /** Its rank in the scene, the number a rule's `match.index` names. */
  index: number
  /** Its name; `null` when it has none. */
  name: string | null
  /** The rank of its parent node; `null` for a root. */
  parent: number | null
  /** Whether it draws a mesh. */
  mesh: boolean
  /** Its mesh's name; `null` for no mesh or an unnamed one. */ meshName: string | null
  /** The material name of each primitive of its mesh, in order: `null` for an unnamed material or
   *  none; empty for no mesh. */
  materials: (string | null)[]
  /** Its glTF `extras` as the source writes them; `null` for none. */ extras: unknown
  /** The settings it compiles with; `null` when they do not read, `refusal` saying why. */
  settings: CompiledNodeSettings | null
  /** Why its settings do not read, the compile's refusal once it reads them (`INVALID_OPTIONS`
   *  for a setting of its `extras`); absent when they read. */
  refusal?: { code: string; message: string }
}

/** A source's nodes as its compile publishes them, every format alike — FBX, USD, OBJ, `.blend`
 *  converted as a compile converts them —, and the roots of the scene the document shows. */
export interface CompiledNodeList {
  /** Always `'ready'`. */ status: 'ready'
  /** Every node of the scene, each with its `index`. */
  nodes: CompiledNode[]
  /** The ranks of the nodes at the top of the scene the document shows. */
  roots: number[]
}

/** The pointer file of a compiled model. */
export interface CompilationPointer extends CompilationSummary {
  /** The cache format. */ formatVersion: number
  /** Nodes kept. */ selectedNodes: number
  /** Primitives kept. */ primitives: number
  /** Time and size. */ metrics: {
    importMs: number
    clusterHierarchyPagesMs: number | null
    [measure: string]: unknown // compileMs, phaseElapsedMs, peakRssBytes… on a compiled folder
    wallMs: number
    pruneMs: number
    outputGeometryBytes: number
    threads: number
    ramBudgetMb: number
  }
  /** Pages the run found already built (`null` on a kept folder). */ reusedPages: number | null
  /** What was reused. */ reused: ReusedFolder | null
}

/** What `prepare` returns. */ export interface CompilationResult extends CompilationSummary {
  /** Cache format. */ formatVersion: number
  /** Nodes kept. */ selectedNodes: number
  /** Primitives. */ primitives: unknown[]
  /** Reuse proof. */ reused?: ReusedFolder | null
  [key: string]: unknown
}

/** One model in a batch: the fields of one compile job (`JOB_FIELDS`), named as a single job names
 *  them; its scope defaults to `'full'`. */
export interface BatchJob extends Pick<
  CompilationJobOptions,
  | 'resourceBaseUrl'
  | 'scope'
  | 'triangleBudget'
  | 'threads'
  | 'ramBudgetMb'
  | 'simplification'
  | 'hlod'
  | 'temporalAntialiasing'
  | 'responsive'
  | 'materials'
  | 'voxelize'
  | 'partitionScheme'
  | 'partitionGrid'
  | 'partitionGrids'
  | 'meshBuild'
  | 'objectSettings'
  | 'lightmapBake'
  | 'hairEndingPoint'
  | 'hairGroups'
  | 'ragdoll'
> {
  /** Its name. */ id?: string
  /** The source file. */ source: string
  /** The cache folder. */ cache: string
}

/** How a batch runs. */ export interface BatchOptions {
  /** Jobs at once. */ workers?: number
  /** Memory for all jobs, in MB. */ ramBudgetMb?: number
  /** Threads per job. */ threads?: number
  /** The compiler program. */ executable?: string
  /** Stops the batch when aborted. */ signal?: AbortSignal
  /** Called on each event. */ onEvent?: (event: CompilerEvent) => void
}

/** How one batch job ended. */ export interface BatchOutcome {
  /** The job's name. */ job: string
  /** Done or failed. */ status: 'ready' | 'error'
  /** The pointer, when done. */ pointer?: CompilationPointer
  /** The error's name. */ code?: string
  /** The error's words. */ message?: string
}

/** How a whole batch ended. */ export interface BatchSummary {
  /** All, some or none done. */ status: 'ready' | 'partial' | 'failed'
  /** Jobs done. */ completed: number
  /** Jobs failed. */ failed: number
  /** Jobs cancelled. */ cancelled: number
  /** Each job's outcome. */ jobs: BatchOutcome[]
}

/** A compilation running. */ export interface CompilationJob {
  /** Settles when done. */ promise: Promise<CompilationResult>
  /** Stops it. */ cancel(reason?: unknown): void
  /** Its state now. */ getSnapshot(): JobSnapshot<CompilationResult>
  /** Hears each change. */ subscribe(listener: () => void): () => void
}

/** How a compilation job runs. */ export interface CompilationJobOptions extends PrepareOptions {
  /** Full or streamed. */ scope?: AssetScope
  /** Triangle budget. */ triangleBudget?: number
  /** Hears each state. */ telemetry?: (snapshot: JobSnapshot<CompilationResult>) => void
}
