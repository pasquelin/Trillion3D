import type { EngineErrorCode } from '../contracts/errorCodes.ts'
import type { RayTracing } from '../lighting/rayTracingFile.ts'
import type { ClusterGroup, CullingHierarchy } from '../contracts/geometry.ts'
import type { PreparedField } from '../lighting/distanceFieldGpu.ts'
import type { MeshField } from '../lighting/distanceFieldFile.ts'
import type { RayTracingTree } from '../lighting/rayTracingTree.ts'
import type { readCellPage } from '../scene/core/tablePartition.ts'
import type { DrawnTriangles } from '../world/geometry/drawn.ts'
import { clampLowWins } from '../../../math/src/scalar/reals.ts'

/**
 * Off-main-thread page-task contract, version 21: `cut` turns drawn triangles into pages, which
 * come back as views on the one buffer they were cut in (version 18) with their descriptors and
 * the reach of their deformation measured over what they decode (version 19) — a skin's with the
 * box of the vertices no joint moves (version 20) — and the weights left out on joints its skin
 * does not have (version 21), in the
 * order of the culling hierarchy that comes back with them (version 10), each with the bytes it takes in the pool once installed (version 13);
 * `cells` reads a partition's cell file into the rows it places, each naming the source node it
 * draws (version 14), `cellPage` a page of its cell index (#575), `fieldPlan` and `fieldFinish` the two CPU halves of a run-time mesh's
 * distance field, the device measuring the voxels between them (version 15), a level cut hands back
 * the triangles its roots draw and `assemble` merges placements of such roots (version 16), `rayTracing` checks and parses the ray file (version 17), and `blocks` decodes a texture tile's BC blocks to RGBA8 for a
 * device that samples none (version 11, `texture/blockDecode.ts`). No geometry page is decoded on
 * the CPU: the GPU transcodes it into the pool and reads it in place (#1483), and a fetched
 * page's digest is taken where it lands (`crypto.subtle`, which hashes off the main thread, after a copy of the bytes on the calling one).
 *
 * The calling thread sends a `PageTaskRequest`, the executor returns a `PageTaskAnswer` carrying
 * the same `id`. Nothing here touches the platform: no `Worker`, no fetch, no clock — the browser
 * adapter carries all of that, this file only carries the message shape, the closed list of
 * failures and the pool bound.
 *
 * Buffer ownership: `source` is **transferred** with the request, so the sender no longer owns
 * it; a response transfers the buffers it made. An executor that transfers nothing (the
 * synchronous fallback) returns exactly the same values: the contract does not say how the work
 * travels, only what it returns.
 */
export const PAGE_TASK_PROTOCOL = 22

/** `assemble`: the roots of parts and the placements of them (`packAssembly`), merged into the
 *  levels above them. `cut`: drawn triangles, packed as five lengths, whether they are faces, whether a blended
 *  material wears them, then five four-byte arrays (`packDrawn`), cut into pages.
 *  `cutHelp`: no source of its own — the worker that leads the cut on `share`'s port hands it the
 *  packed triangles —; this worker reduces the groups it is dealt (`geometry/work/sharedCut.ts`). `cells`:
 *  a partition's cell file, read into each node's parent, mesh, local matrix, track and whether it
 *  is drawn from its parent's own mesh. `cellPage`: a page
 *  of its cell index, read into the pages it lists or its cells. `blocks`: a tile record's BC7
 *  blocks — BC5 when `blocks.twoChannel` —, decoded to RGBA8. */
export type PageTaskOp =
  | 'cut'
  | 'cutHelp'
  | 'assemble'
  | 'cells'
  | 'cellPage'
  | 'blocks'
  | 'fieldPlan'
  | 'fieldFinish'
  | 'rayTracing'

/** One page a `cut` wrote: its index and geometry bytes, their digests, and its descriptor — its
 *  cluster's level, errors, balls and groups as the compiler records a page's (`Page`). */
export interface PageCutPage {
  /** The triangle indices, a view on the cut's one buffer. */ index: Uint32Array<ArrayBuffer>
  /** The vertex bytes, a view on the same buffer. */ geometry: Uint8Array<ArrayBuffer>
  /** Fingerprint of the indices. */ indexSha256: string
  /** Fingerprint of the vertices. */ geometrySha256: string
  /** Triangles in the page. */ count: number
  /** Its first corner in the order it draws in; none for a cluster no source triangle begins (a merged one). */ start?: number
  /** Lowest corner. */ min: number[]
  /** Highest corner. */ max: number[]
  /** The ball its error is measured through. */ sphere: number[]
  /** How many simplifications made it, 0 for a cluster of the source. */ level: number
  /** Its simplification error. */ lodError: number
  /** The error of the group that replaces it, null on a root. */ parentError: number | null
  /** The ball of the group that replaces it, null on a root. */ parentSphere: number[] | null
  /** The group that replaces it, null on a root. */ group: number | null
  /** The group that made it, null at level 0. */ source: number | null
  /** Bytes of the geometry page in the pool, once installed. */ residentBytes: number
  /** Vertices in the page. */ vertexCount: number
  /** Indices in the page. */ indexCount: number
  /** Which attributes it carries. */ flags: number
  /** Its size once unpacked. */ uncompressedBytes: number
}
/** What a `cut` returns: its pages and the groups that replace them. */
export interface PageCutPayload {
  /** The pages written, in the order of their culling hierarchy. */ pages: PageCutPage[]
  /** The reductions of its levels, none for a cut of one level. */ groups: ClusterGroup[]
  /** Their culling hierarchy, in the manifest's node layout (`page-codec-wasm/src/culling.rs`). */
  culling: CullingHierarchy
  /** The tree rays walk over the cut's triangles (`rayTracingTreeOf`), made in the same task: only for faces, over their rest pose and
   *  with what moves each corner where they deform (`RayTracingTree.deformation`), and none where its walk would not hold. Its buffers,
   *  its deformation's among them, are transferred with the pages'. */
  rayTracing?: RayTracingTree
  /** A level cut's roots, the triangles its coarsest clusters draw: what an assembly of its
   *  placements climbs from. */
  roots?: RootTriangles
  /** An assembly's placements' parents, in their order: per placement the error and the ball of
   *  the group that replaces its root in its part's space, five doubles, a radius of 0 for none. */
  parents?: Float64Array
  /** How far the deformation of a cut of a skin or of morph targets moves it, as the compiler
   *  measures a primitive's (`Primitive.deformation`): each joint's ball over the vertices its pages
   *  decode, `[x, y, z, radius]` flat, each target's largest displacement, and a skin's box of the
   *  vertices no joint moves (`still`). */
  deformation?: { joints: number[]; targets: number[]; still?: number[] }
  /** The bytes the deformation of its tree would have taken — its words in the scene trace's table and its nodes' sets —, past the
   *  budget of a mesh (`RAY_TRACING_DEFORMATION_BUDGET`): the mesh got no tree, and is said (`noticeDeformedTreeRefused`). */
  deformedTreeRefused?: { bytes: number; budget: number }
  /** The weights its skin named on joints the skin it is drawn through does not have, left out of
   *  its pages as the compiler leaves them out (`DrawnDeformation.skinJoints`,
   *  `SKIN_JOINT_UNKNOWN`): the highest such joint and how many weights went. */
  unknownJoints?: { joint: number; weights: number }
  /** A stand-in's cut (`PageTaskRequest.standIn`): how far it strays past
   *  the pixel error it is drawn under, in the mesh's units — 0 for one cut with its levels. */
  standIn?: number
  /** The flat faces of a static opaque surface's triangles — the coplanar detector's table
   *  (`placement/coplanar/flatFaces.ts`) —, made where they were cut, off the main thread. */
  flatFaces?: { count: number; planes: Float64Array; masks: Uint32Array }
}

/** The triangles a level cut's roots draw — static: no deformation —, the error they were made at
 *  and the ball around them (`geometry-rust/src/dag/assembly/cover.rs`, `RootCover`). */
export interface RootTriangles {
  drawn: DrawnTriangles
  error: number
  sphere: number[]
}

/** A message port as the host names it: the DOM's in a page or a worker, none where the core is
 *  checked alone, with no DOM (`tsconfig.core.json`). */
type HostPort = typeof globalThis extends { MessagePort: { prototype: infer P } } ? P : never

/** A message asking a worker to cut pages, or to read a partition's cells. */
export interface PageTaskRequest {
  /** Message format version. */ protocol: number
  /** Request number. */ id: number
  /** What to do. */ op: PageTaskOp
  /** Transferred with the message: the sender is no longer the owner. */
  source: ArrayBuffer
  /** `cells`, `cellPage`: the file the source was read from, which a refusal names. */
  name?: string
  /** `blocks`: the surface the blocks cover, in texels, and whether they are BC5. */
  blocks?: PageTaskBlocks
  /** `fieldPlan`, `fieldFinish`: what the distance field of the triangles in `source` is built with. */
  field?: PageTaskField
  /** `rayTracing`: what the manifest says of the file in `source`. */
  sidecar?: PageTaskSidecar
  /** `cut`: geometry rewritten as it is drawn — a dynamic one's, cut again whenever its corners
   *  outgrow its pages —, whose cut no store keeps nor is asked for (`cutStore.ts`). */
  transient?: boolean
  /** `cut`: the ports of the workers that help it (`cutHelp`), a static surface's levels shared
   *  with them; `cutHelp`: the one port to the worker that leads it. Transferred with the request. */
  share?: HostPort[]
  /** `cut`: the quick cut of the packed triangles made instead (`geometry/work/task.ts`,
   *  `standInCutOf`), no tree, kept by no store: shown while their own cut is on its way —,
   *  or that own cut, where the store kept it: an answer with no `PageCutPayload.standIn`. */
  standIn?: boolean
}
/** A sidecar file's fingerprint and format, as its manifest announces them. */
export type PageTaskSidecar = {
  /** The file's fingerprint. */ sha256: string
  /** The version its section names. */ version: number
}
/** A run-time mesh's distance field (`lighting/distanceFieldBuild.ts`): its triangles are `source`, nine floats each. */
export type PageTaskField = {
  /** Whether its material is double-sided: its triangles are two-sided. */ doubleSided: boolean
  /** `fieldFinish`: the mesh number the field takes. */ mesh?: number
  /** `fieldFinish`: the device's results for every voxel, two words each (`u32`: the distance's bits, then the back faces met, the
   *  echo of the point and the doubt), read in the worker (`landVoxels`). */
  results?: ArrayBuffer
}
/** The surface a `blocks` task decodes. */
export type PageTaskBlocks = {
  /** Texels across. */ width: number
  /** Texels down. */ height: number
  /** BC5, X and Y with Z rebuilt, rather than BC7. */ twoChannel: boolean
  /** BC4, one channel, BC6H, half-float texels, or the eight-bit texels of a `gray` (`g8`) or
   *  `displacement` (`a8`) chain, rather than BC7 or BC5. */
  codec?: 'bc4' | 'bc6h' | 'g8' | 'a8' | 'rgba32f' | 'r32f' | 'r16f'
  /** One byte a texel — the channel alone — rather than RGBA8: the one-channel pool's. */
  single?: boolean
  /** The kind of texel the answer holds, when the float pools ask for another than the codec's
   *  own: `rgba32f`, `r32f` and `r16f` blocks (a float chain's) answer in it always. */
  to?: 'r8' | 'r16' | 'r32' | 'rgba8' | 'rgba16' | 'rgba32'
}

/** A worker's answer when a page request succeeded. */ export interface PageTaskDone {
  /** Message format version. */ protocol: number
  /** The request answered. */ id: number
  /** Always `true`. */ ok: true
  /** `cut`: the pages, their one buffer transferred. Absent otherwise. */
  cut?: PageCutPayload
  /** `cells`: per node, its core parent's rank (`-1`: the scene root) and its mesh's in `ranks`,
   *  two 32-bit integers, the local matrix the engine composes for its pose in `locals`, sixteen
   *  doubles, the item of the scene's animation banks it plays in `tracks`, one 32-bit integer
   *  (`-1`: none), whether it is drawn from its parent's own host mesh in `sources`, one byte, the
   *  source node it draws in `sourceNodes`, one unsigned 32-bit integer, and
   *  the nearest and the farthest distance it is drawn at, and 1 for one instance of an instanced
   *  mesh, in `drawDistances`, three 32-bit floats (all 0: none), whether a view's primed depth draws it in `farFields`, one byte, and, for an
   *  instance of an assembly, the group that replaces the root of each primitive of its mesh in
   *  `rootParents`: seven 32-bit floats an entry — the node, the primitive, the error, the ball's
   *  centre and radius —, none for a cell that holds none; all transferred. Absent otherwise. */
  cells?: {
    nodes: number
    ranks: ArrayBuffer
    locals: ArrayBuffer
    tracks: ArrayBuffer
    sources: ArrayBuffer
    sourceNodes: ArrayBuffer
    drawDistances: ArrayBuffer
    farFields: ArrayBuffer
    rootParents: ArrayBuffer
  }
  /** `cellPage`: the page's slots, or its cells (`readCellPage`). Absent otherwise. */
  cellPage?: ReturnType<typeof readCellPage>
  /** `blocks`: the RGBA8 texels, whole blocks wide (`decodeBcLevel`), transferred. */
  texels?: ArrayBuffer
  /** `fieldPlan`: what the device is sent, the scene and the voxels' points, none for a mesh with no triangle to measure; its buffers
   *  transferred. */
  fieldPlan?: PreparedField | null
  /** `fieldFinish`: the field, none for a mesh with no triangle to measure; its buffers transferred. */
  distanceField?: MeshField | null
  /** `rayTracing`: the file parsed, its words transferred, or the fingerprint found where it is not the one announced. */
  rayTracing?: { file?: RayTracing; sha256?: string }
  /** Task time, measured by the executor itself. */
  taskMs: number
}

/**
 * Failure semantics, closed list. `PAGE_TASK_FAILED` carries any task's own rejection (its named
 * refusal, when it has one, rides in `refusal`); `PAGE_TASK_WORKER` answers an executor that
 * vanished — the only one that sends the task to the main thread.
 */
type PageTaskFailureCode = 'PAGE_TASK_FAILED' | 'PAGE_TASK_WORKER'

/** A worker's answer when a page request failed. */ interface PageTaskFailed {
  /** Message format version. */ protocol: number
  /** The request answered. */ id: number
  /** Always `false`. */ ok: false
  /** Why it failed. */ code: PageTaskFailureCode
  /** The original message, as-is: the caller raises the same `Error` as the synchronous path. */
  message: string
  /** The code of the engine's named refusal the task met (`EngineError`), which the caller raises
   *  again by that code; absent for any other failure. */
  refusal?: EngineErrorCode
}
/** A worker's answer to a page request: done or failed. */
export type PageTaskAnswer = PageTaskDone | PageTaskFailed

/** Page workers at least, on a machine that reports two cores or more: a world's first image waits for its
 *  run-time meshes' cuts, and a single worker runs them one after the other — on two cores, the main
 *  thread waits on the GPU meanwhile. */
const PAGE_WORKERS_MIN = 2
/** Page workers at most: each holds its own instance of the page module, its memory with it, so a
 *  machine of 64 threads would start 63 instances together. Sixteen leaves a 12-core machine the 11
 *  its load was measured with (#1677). */
const PAGE_WORKERS_MAX = 16

/**
 * Size of the page worker pool: every core the machine reports but the one the main thread draws
 * on, `PAGE_WORKERS_MIN` at least on two cores or more and `PAGE_WORKERS_MAX` at most, never more
 * than the admission bound already in force on transfers, and at least one. A single core, or a
 * missing, non-integer or non-positive core count, equals a single executor: on a platform that
 * reports one core or none, we do not invent parallelism.
 */
export function pageWorkerCount(hardwareConcurrency: number | undefined, admissionLimit: number) {
  const admission = Number.isSafeInteger(admissionLimit) ? admissionLimit : 1
  const reported = Number.isSafeInteger(hardwareConcurrency) && (hardwareConcurrency as number) > 0
  const cores = reported ? (hardwareConcurrency as number) : 1
  // One core reported: one worker, as none reported. Two or more: the floor, then the ceiling.
  const wanted = cores < 2 ? 1 : clampLowWins(cores - 1, PAGE_WORKERS_MIN, PAGE_WORKERS_MAX)
  return clampLowWins(wanted, 1, admission)
}
