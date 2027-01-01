import { entryOf } from '../../../../../math/src/sequence/counts.ts'
import type { RayTracing } from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'
import { packDoubles } from '../../../../../math/src/float/splitDouble.ts'
import { DEG2RAD, FLOAT32_MAX, NO_INDEX } from '../../../../../math/src/constants.ts'
import { resized } from '../../../../../math/src/sequence/resized.ts'
import { ceilDiv, floorPow2, nextPow2 } from '../../../../../math/src/scalar/integers.ts'
import { instanceOf, isWorldRoot } from '../../../geometry/dag/worlds/worldLinks.ts'
import {
  askedKey,
  ensureSet,
  heldFor,
  keyCopy,
  type HeldSet,
} from '../../../gpu/core/heldTextures.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import { ledgerRoom } from '../../../gpu/core/deviceLedger.ts'
import type { ResourceAllocator } from '../../../gpu/core/resourceAllocator.ts'
import type { GpuSelection } from '../../../gpu/core/selection.ts'
import type { DagReadTables } from '../../../geometry/dag/shader/bindings.ts'
import { storageBufferCap } from '../../../session/memory/pools.ts'
import { TRACED_MATERIAL_WORDS, type TracedSurface } from './materialWords.ts'
import { materialsWriter } from './materialsWriter.ts'
import type { TracedMaskReader } from './wornSurfaces.ts'
import { createCullGroups, encodeSceneBlocks, encodeSceneCull } from './sceneCullPass.ts'
import type { LandingGate } from '../../deferred/compileLedger.ts'
import type { MaskHold } from './sceneMaskHold.ts'
import { sceneMaskNone } from './sceneMaskNone.ts'
import type { SceneMaskResources } from './sceneMaskWgsl.ts'
import { SCENE_CULL_FLAGS, SCENE_CULL_MODE } from './sceneCullWgsl.ts'
import { SCENE_COPY_WORDS, type TracedCopyReader } from './sceneCopyWgsl.ts'
import { copiesWriter } from './sceneCopyWords.ts'
import type { PosedRoot, PoseMeshes, PoseSource } from './poseSource.ts'
import { posesWriter } from './sceneTracePoses.ts'
import { TREE_BLOCK } from '../../../geometry/dag/tree/treeWalkWgsl.ts'
import {
  SCENE_BLOCKS_HEAD,
  SCENE_BLOCK_WORDS,
  SCENE_CULL_WORDS,
  SCENE_TRACE_CELL_DRAWN,
  SCENE_TRACE_PARAMS,
} from './sceneTraceWgsl.ts'

/** The scene trace's label: its buffers. */
const SCENE_TRACE_LABEL = 'Trillion3D scene trace'

/** How the placements the rays can meet are chosen for an image (`sceneCullWgsl.ts`): the mode
 *  (`SCENE_CULL_MODE`, `atlasTraceCulling`), the radius in metres and the angle in degrees an object is far and small by
 *  (`atlasTraceCullingRadius`, `atlasTraceCullingAngle`), whether the distance is taken to the objects' boxes
 *  (`atlasTraceCullingBoxDistance`) and whether their least draw distance culls
 *  (`atlasTraceCullingNearDrawDistance`), the direction the view looks along, and the scale the draw distances of the
 *  instances of an instanced mesh are drawn at (`viewDistanceFactor`) and whether they are tested at all
 *  (`cutDrawDistanceCulling`), as the cut does. */
interface SceneTraceCulling {
  readonly mode: number
  readonly radius: number
  readonly angle: number
  readonly useDistanceToBox: boolean
  readonly useMinDrawDistance: boolean
  readonly direction: readonly [number, number, number]
  readonly viewDistanceScale: number
  readonly instanceDrawDistance: boolean
}

/** What a trace is cast from and how far it reaches this frame: the eye the rays and the cut's
 *  worlds are taken to, three doubles; the cut's tree top (`CutTables.treeRoot`); the triangles a
 *  trace may meet before it stops, incomplete, with the hit it holds; the distances in metres under
 *  which a ray that skips near hits passes a back face, and a two-sided hit, by; whether the translucent primitives of a mesh that has an opaque one are left out of the rays
 *  that ask it; and the culling of the placements. */
interface SceneTraceView {
  readonly eye: readonly [number, number, number]
  readonly treeRoot: number
  readonly maxIterations: number
  readonly skipBackFaceDistance: number
  readonly skipTwoSidedDistance: number
  /** Whether the primitives flagged translucent are left out of the rays that ask it (`ST_SKIP_TRANSLUCENT`), where their mesh has an
   *  opaque primitive; a mesh translucent whole is left out of every ray (`ST_ALL_TRANSLUCENT`). */
  readonly skipsTranslucentSections: boolean
  /** Whether the primitives of a sky material are left out of the rays that do not meet the sky (`ST_SKY`, `ST_MEET_SKY`). */
  readonly excludesSky: boolean
  readonly culling: SceneTraceCulling
}

/** What the table from a placement to its record reads of a root: the primitive it places, the
 *  mesh and the primitive's number in it (`ClusterRoot`), or, for an HLOD actor, its cell
 *  (`hlod`) and the row that places it; of a root that stands for an HLOD cell's actors
 *  (`hlodObjects.ts`), the instance of the chain and the cell (`field.mesh`) it stands for. */
interface TracedRoot {
  readonly mesh?: number
  readonly primitive?: number
  readonly hlod?: { readonly cell: number; readonly layer: number }
  readonly placement?: { readonly index: number }
  readonly standsFor?: number
  readonly instance?: number
  readonly field?: { readonly mesh: number }
  /** The surface its placement wears: the material words (`TRACED_MATERIAL_WORDS`) are made of it. */
  readonly worn?: { readonly surface: TracedSurface }
}

/** What the trace reads of the cut's world DAG: which HLOD actors the cut draws this frame
 *  (`WorldCells.draws`), how many cells and instances of the world it packs
 *  (`GpuSelection.cellStates`), and which of its actors its slots hold (`GpuSelection.seats`). */
export type TracedWorld = Pick<GpuSelection, 'world' | 'cellStates' | 'seats'>

/** How the table is laid out past the file's records: the placements it has room for, then a word for each of `cells`
 *  HLOD cells of each of `instances` instances of the world DAG (`cellWordsWriter`), and the placements it holds copy words
 *  for (`copies`: as many, where the session draws copies of models' instances; none otherwise), and the words of the poses of the
 *  placements a pose moves (`poses`, `sceneTracePoses.ts`: a run-time tree that deforms or that its waves carry; none where no
 *  placement has one). */
interface TableShape {
  readonly placements: number
  readonly instances: number
  readonly cells: number
  readonly copies: number
  readonly poses: number
}

/** The words of the scene trace's two storage buffers, each of which must fit one binding (`maxStorageBufferBindingSize`, which `tracedRaysFit` checks before the trace is made: a scene whose buffers do not fit leaves its rays to the distance field): the geometry — the file's nodes, then its triangles, each part on a `vec4u`, in one buffer so that a pass binds the trace in few storage buffers (a stage holds eight) — and the table — the file's records, then what the file alone sizes: the attributes of the triangles' corners and the cutout coordinates of the corners of the masked primitives, which a hit
 *  reads word by word, and `TRACED_MATERIAL_WORDS` for each material the HLOD actors wear (`RayTracing.actorRanks`); then what the cut's growth resizes, so that it moves
 *  none of the former: a word for each placement the table has room for, the cells' words, `SCENE_CULL_WORDS` for each placement (whether the image's culling left it out and its world box,
 *  `SceneTrace.cullPlacements`), a word for each instance of the world's HLOD (the rank of the placement that carries it), `TRACED_MATERIAL_WORDS` for each placement: its material, and last, where the session draws copies of models' instances, `SCENE_COPY_WORDS` for each placement (`sceneCopies.ts`). The corners weigh as much as the triangles do (48 bytes a triangle, 16 a corner), so the two buffers
 *  are about as large as each other, the nodes' share in the geometry. */
export interface SceneTraceWords {
  readonly geometry: number
  readonly table: number
}

/** The tangent of the culling angle, squared, the angle held under 89.99 degrees: the ratio of a sphere's radius to its distance
 *  under which an object is small. */
const culledTanAngleSq = (angle: number) => Math.tan(Math.min(89.99, angle) * DEG2RAD) ** 2

/** The placements a table has room for when the cut lists `placements`: a power of two, so that a scene that gains
 *  placements one by one does not make the resources again at each. */
const placementCapacity = (placements: number) => nextPow2(Math.max(placements, 1))

/** A table's shape of nothing yet, every field a number from its making: what `shapeOf` writes into. */
const blankShape = (): { -readonly [K in keyof TableShape]: TableShape[K] } => ({
  placements: 0,
  cells: 0,
  instances: 0,
  copies: 0,
  poses: 0,
})

/** The table's shape for `placements` placements and the cut's `world`, no smaller than the `kept` one where the cells
 *  are the same: the world's instances only where the file holds the world's record (`RayTracing.world`), copy words for each
 *  placement once the session draws `copies` (kept then). A cut that packs no world DAG this frame says nothing of its cells:
 *  the `kept` room stays, so that a frame without it does not make the resources again, twice. Written into `out` — the one
 *  a trace is asked for at each image (`askedShape`), a new one by default — and returned. */
function shapeOf(
  file: RayTracing,
  placements: number,
  world: TracedWorld | undefined,
  kept?: TableShape,
  copies = false,
  poses = 0,
  out = blankShape(),
): TableShape {
  const states = world?.world ? world.cellStates : undefined
  const none = file.world === undefined
  const cells = none ? 0 : states ? states.cells : (kept?.cells ?? 0)
  const instances = none
    ? 0
    : states
      ? nextPow2(Math.max(states.instances, 1))
      : (kept?.instances ?? 0)
  const room = Math.max(kept?.placements ?? 0, placementCapacity(placements))
  out.placements = room
  out.cells = cells
  out.instances = kept?.cells === cells ? Math.max(kept.instances, instances) : instances
  out.copies = copies || !!kept?.copies ? room : 0
  // The poses' room grows by powers of two, as the placements': a pose that grows a little makes nothing again. A table made again for anything
  // else takes the poses it is asked alone: what the binding leaves them is less.
  const same =
    kept?.placements === room &&
    kept.cells === cells &&
    kept.instances === out.instances &&
    kept.copies === out.copies
  out.poses = Math.max(same ? kept.poses : 0, poses ? nextPow2(poses) : 0)
  return out
}

/** The shape a trace is asked for at each image (`ensureSceneTrace`), written in place: numbers alone, naming nothing. */
const askedShape = blankShape()

/** The words of the buffers a scene trace of `file` holds for `placements` placements and the cut's `world`: what it is
 *  made at, and what the device must hold of each buffer. */
export const sceneTraceWords = (
  file: RayTracing,
  placements: number,
  world?: TracedWorld,
  poses = 0,
  copies = false,
): SceneTraceWords => tableWords(file, shapeOf(file, placements, world, undefined, copies, poses))

/**
 * The words the poses may take in the trace `ensureSceneTrace` would make for the same ask, `held` given back: what a binding of `device`
 * leaves past the rest of the table, and its budget past the rest of the trace, a power of two as their room is; never less than those a trace
 * that is not made again keeps. 0 where the rest alone does not fit: the refusal is then the scene's, not its poses'.
 */
export function poseRoomLeft(
  held: SceneTrace | undefined,
  device: GPUDevice,
  file: RayTracing,
  placements: number,
  world: TracedWorld | undefined,
  copies: boolean,
) {
  const kept = held?.key[0] === file ? held.shape : undefined
  const shape = shapeOf(file, placements, world, kept, copies)
  // The placements' own words, which come with the first pose, counted.
  const { geometry, table } = tableWords(file, { ...shape, poses: 1 })
  const bound = storageBufferCap(device.limits) / 4 - table,
    budget = (ledgerRoom(device) + (held?.bytes ?? 0)) / 4 - table - geometry
  const left = Math.min(bound, budget - SCENE_TRACE_PARAMS.words)
  return Math.max(left < 1 ? 0 : floorPow2(Math.min(left, 2 ** 30)), shape.poses)
}

const tableWords = (file: RayTracing, shape: TableShape): SceneTraceWords => ({
  geometry: geometryBases(file).vectors * 4,
  table: tableAt(file, shape).end,
})

/** Where the parts of the table begin, in words, and where it ends: the file's records, the corners' attributes and their cutout coordinates, the deformation table of the records that deform (`RayTracing.deformations`), the HLOD actors' material words (what the file sizes), then the placements' records, the cells' words, the culling words, the placements' materials and their copy words where the shape holds them (what the shape sizes; `stCopyOf` finds where they begin from the parameters). */
function tableAt(file: RayTracing, shape: TableShape) {
  const cornerWord = file.records.length,
    maskWord = cornerWord + file.corners.length,
    deformWord = maskWord + file.maskCorners.length,
    actorWord = deformWord + (file.deformations?.length ?? 0),
    placementWord = actorWord + TRACED_MATERIAL_WORDS * file.actorRanks,
    cellsWord = placementWord + shape.placements,
    cullWord = cellsWord + shape.instances * shape.cells,
    worldWord = cullWord + SCENE_CULL_WORDS * shape.placements,
    blockWord = worldWord + shape.instances + SCENE_BLOCKS_HEAD,
    blocks = ceilDiv(shape.placements, TREE_BLOCK),
    materialWord = blockWord + SCENE_BLOCK_WORDS * blocks,
    copyWord = materialWord + TRACED_MATERIAL_WORDS * shape.placements,
    poseWord = copyWord + SCENE_COPY_WORDS * shape.copies
  return {
    cornerWord,
    maskWord,
    // None where no record deforms: the trace reads no record's word.
    deformWord: file.deformations ? deformWord : NO_INDEX,
    actorWord,
    placementWord,
    cellsWord,
    cullWord,
    worldWord,
    blockWord,
    blocks,
    materialWord,
    copyWord,
    // None where no placement has a pose: the trace reads no placement's word.
    poseWord: shape.poses ? poseWord : NO_INDEX,
    end: Math.max(poseWord + (shape.poses ? 2 * shape.placements + shape.poses : 0), 1),
  }
}

/** The buffers of a scene trace of `words`, asked of `allocator`. */
function allocate(allocator: ResourceAllocator, words: SceneTraceWords) {
  return {
    geometry: allocator.buffer('geometry', words.geometry, 'storage'),
    table: allocator.buffer('table', words.table, 'storage'),
    params: allocator.buffer('parameters', SCENE_TRACE_PARAMS.words, 'uniform'),
  }
}

/** Writes `words` into `buffer` from the word `at`, unless there are none. */
function upload(device: GPUDevice, buffer: GPUBuffer, at: number, words: Uint32Array) {
  if (words.length) device.queue.writeBuffer(buffer, at * 4, words as Uint32Array<ArrayBuffer>)
}

/** Where the triangles begin in the geometry buffer, in `vec4u` (the parameters' `triangleBase`), and how many `vec4u` it holds: the nodes begin it, five `vec4u` a node, then the triangles, three a triangle;
 *  the triangles begin on a `vec4u`, whatever the length of the nodes in words (a part that is not a whole number of them is padded with zeros). */
const geometryBases = (file: RayTracing) => {
  const triangles = ceilDiv(file.nodes.length, 4)
  return { triangles, vectors: Math.max(triangles + ceilDiv(file.triangles.length, 4), 1) }
}

/** The words of `table` from `at`, a word for each HLOD cell of each instance of the world DAG, `shape.cells` words an
 *  instance: `SCENE_TRACE_CELL_DRAWN` where the cut draws the cell's actor this frame (`WorldCells.draws`), and under it
 *  the object a hit on the actor is told by, plus one (`SCENE_TRACE_CELL_OBJECT_MASK`) — the rank, among the roots the
 *  surface atlas follows, of the stand-in that places the cell's imprints (`hlodObjects.ts`; they come after the cut's
 *  `roots`, and stand only while the actor is drawn), nothing for an actor with none. The call reads them off the cut
 *  only when what they are made of moved — the cut's draw words (`WorldCells.drawRevision`), its cells and instances, the
 *  roots and the stand-ins' list — and writes them when they differ from the words last written. */
function cellWordsWriter(device: GPUDevice, table: GPUBuffer, at: number, shape: TableShape) {
  const words = new Uint32Array(shape.instances * shape.cells),
    written = new Uint32Array(words.length)
  const seen: unknown[] = [],
    next: unknown[] = []
  return (
    world: TracedWorld | undefined,
    roots: readonly unknown[],
    cacheRoots: readonly TracedRoot[],
  ) => {
    const cut = world?.world,
      states = world?.cellStates
    if (!words.length || !cut || !states) return
    // The stand-ins' list is another list whenever the cut's draws change (`createHlodObjects`), and only grows by
    // appending otherwise: its identity and length name it.
    next[0] = cut
    next[1] = cut.drawRevision
    next[2] = cacheRoots
    next[3] = cacheRoots.length
    next[4] = roots.length
    next[5] = states.cells
    next[6] = states.instances
    if (remember(seen, next)) return
    words.fill(0)
    const cells = Math.min(states.cells, shape.cells)
    const instances = Math.min(states.instances, shape.instances)
    for (let k = 0; k < instances; k++)
      for (let cell = 0; cell < cells; cell++)
        if (cut.draws(k, cell)) words[k * shape.cells + cell] = SCENE_TRACE_CELL_DRAWN
    markStandIns(words, cacheRoots, roots.length, shape.cells, instances, cells)
    // A fresh buffer is zero, as `written` begins.
    if (words.every((word, rank) => word === written[rank])) return
    written.set(words)
    device.queue.writeBuffer(table, at * 4, words)
  }
}

/** Whether `next` holds what `seen` does, the words of `seen` then the words of `next`. */
function remember(seen: unknown[], next: readonly unknown[]) {
  let same = true
  for (let k = 0; k < next.length; k++)
    if (seen[k] !== next[k]) {
      same = false
      seen[k] = next[k]
    }
  return same
}

/** The cells' words of the actors the cut draws, told by the rank of their stand-in: the stand-ins are the roots from `first` on, each with the
 *  instance and the cell it stands for, left out where the table holds no word for it or the actor is not drawn. */
function markStandIns(
  words: Uint32Array,
  cacheRoots: readonly TracedRoot[],
  first: number,
  cellsPerInstance: number,
  instances: number,
  cells: number,
) {
  for (let rank = first; rank < cacheRoots.length; rank++) {
    const { standsFor, instance, field } = cacheRoots[rank]
    if (standsFor === undefined || instance === undefined || !field) continue
    const word = instance * cellsPerInstance + field.mesh
    if (instance < instances && field.mesh < cells && words[word] !== 0)
      words[word] = SCENE_TRACE_CELL_DRAWN | (rank + 1)
  }
}

/** The last revision of any scene trace's cutouts: a revision is never taken twice, whichever trace (one made again when its capacity grew) holds it. */
let cutoutEpoch = 0

const NONE_CARRIED = new Uint32Array(0)

/** The record of each of `roots` from the rank `from` on in `file`, written into `record` from its start (left `NO_INDEX` for one the file holds none of, and for an HLOD
 *  actor, met through the world's directory). Returns, instance by instance, the rank of the first actor placed in it, which carries
 *  the directory at its pose — `NO_INDEX` for an instance without any —, an instance the table has no room for in its cells' words
 *  left out; `held` is what the ranks before `from` returned: the records
 *  before the new roots of a list that grew stand. */
function placementRecords(
  file: RayTracing,
  shape: TableShape,
  roots: readonly TracedRoot[],
  record: Uint32Array,
  from: number,
  held: Uint32Array,
) {
  const carriers = new Uint32Array(shape.instances).fill(NO_INDEX)
  carriers.set(held)
  let instances = held.length
  for (let rank = from; rank < roots.length; rank++) {
    const root = roots[rank]
    if (isWorldRoot(root)) {
      const instance = instanceOf(root)
      if (file.world === undefined || instance >= shape.instances) continue
      if (carriers[instance] === NO_INDEX) carriers[instance] = rank
      instances = Math.max(instances, instance + 1)
      continue
    }
    const placed =
      root.mesh === undefined || root.primitive === undefined
        ? undefined
        : file.byPrimitive.get(root.mesh)?.get(root.primitive)
    if (placed !== undefined) record[rank - from] = placed
  }
  return carriers.subarray(0, instances)
}

/** The writer, at word `at` of `table`, of the placement that carries each instance of the world's HLOD: the `first` of its
 *  actors (`placementRecords`), or, where the cut's slots hold them in turn (`TracedWorld.seats`), one in a slot — a placement in
 *  none is met by no ray, and no actor of the instance with it. Written again as `first` changes, or as an actor takes or leaves
 *  a slot. */
function carriersWriter(device: GPUDevice, table: GPUBuffer, at: number) {
  let last: Uint32Array | undefined,
    lastSeats: TracedWorld['seats'],
    revision = 0
  return (first: Uint32Array, seats: TracedWorld['seats']) => {
    if (first === last && seats === lastSeats && (seats?.revision ?? 0) === revision) return
    last = first
    lastSeats = seats
    revision = seats?.revision ?? 0
    const carriers = Uint32Array.from(first, (rank, instance) => {
      const seated = seats?.carrier(instance) ?? -1
      return seated < 0 ? rank : seated
    })
    if (carriers.length > 0) device.queue.writeBuffer(table, at * 4, carriers)
  }
}

/** What the any-hit test and the path tracer read beside each placement, written into `table` from the words `at` names: the
 *  material words of the placements and of the HLOD actors (`file.actorRanks`), and the placements' copy words where the table
 *  holds them; with the revision of what they wrote, a number no other table has had, taken again when a word of them changes or
 *  the placements the rays meet changed otherwise (`moved`). */
function cutoutWriters(
  device: GPUDevice,
  file: RayTracing,
  table: GPUBuffer,
  shape: TableShape,
  at: { readonly materialWord: number; readonly actorWord: number; readonly copyWord: number },
) {
  let revision = ++cutoutEpoch
  const bump = () => (revision = ++cutoutEpoch)
  const placementMaterials = materialsWriter(device, table, at.materialWord, bump),
    actorMaterials = materialsWriter(device, table, at.actorWord, bump),
    copies = copiesWriter(device, table, at.copyWord, shape.copies, bump)
  return {
    get revision() {
      return revision
    },
    moved: bump,
    /** The words of `roots` (at most the table's room), of the HLOD `actors` and the roots' copy words written where they moved. */
    write<Root extends TracedRoot, Actor extends TracedRoot = Root>(
      roots: readonly Root[],
      maskOf: TracedMaskReader<Root | Actor> | undefined,
      actors: readonly Actor[],
      copiesOf: TracedCopyReader<Root> | undefined,
      index: number | undefined,
    ) {
      if (roots.length <= shape.placements)
        placementMaterials.write(roots, roots.length, maskOf, index)
      copies(roots, copiesOf)
      if (file.actorRanks > 0) actorMaterials.write(actors, file.actorRanks, maskOf)
    },
  }
}

/** Refuses `placements` past the `room` a table was made for. */
function refusePast(room: number, placements: number) {
  if (placements > room)
    throw new Error(
      `${SCENE_TRACE_LABEL}: ${placements} placements past the table's room for ${room}`,
    )
}

/** The table from a placement to its record, in `table` after what the file sizes, with room for `shape.placements`
 *  placements, then the cells' words: `sync` brings them level with the cut's roots and its world, `placements` is the count
 *  it was last written for. What the rays read beside each placement is written with it (`cutoutWriters`). */
function placementTable(device: GPUDevice, file: RayTracing, table: GPUBuffer, shape: TableShape) {
  const words = tableAt(file, shape)
  const { placementWord, cellsWord, worldWord } = words
  const writeCells = cellWordsWriter(device, table, cellsWord, shape)
  const cutouts = cutoutWriters(device, file, table, shape, words),
    writeCarriers = carriersWriter(device, table, worldWord)
  let synced = 0,
    carriers = new Uint32Array(0),
    rootsAt: number | undefined,
    scratch = new Uint32Array(0),
    lastRoots: readonly TracedRoot[] | undefined
  return {
    /** The revision of the cutouts of the placements' and of the actors' materials, and of the placements' copy words: a number no other table has had, taken again when they change or at `moved`. */
    get revision() {
      return cutouts.revision
    },
    /** The revision taken again: the placements the rays meet changed otherwise (`encodeSceneCull`'s `swapped`). */
    moved: cutouts.moved,
    get placements() {
      return synced
    },
    /** The instances of the world's HLOD whose carriers the table lists at `worldWord`. */
    get worlds() {
      return carriers.length
    },
    sync<Root extends TracedRoot, Actor extends TracedRoot = Root>(
      roots: readonly Root[],
      world?: TracedWorld,
      cacheRoots: readonly TracedRoot[] = roots,
      maskOf?: TracedMaskReader<Root | Actor>,
      actors: readonly Actor[] = [],
      copiesOf?: TracedCopyReader<Root>,
      index?: number,
    ) {
      writeCells(world, roots, cacheRoots)
      cutouts.write(roots, maskOf, actors, copiesOf, index)
      // The cut's roots grow by appending, each with its mesh and primitive fixed: the list, its length and the roots its ranks
      // name (`index`) name the table. Ranks naming other roots — a compaction of the ranks — are placements the rays meet
      // otherwise: what an accumulation over the traced image restarts at (`moved`).
      if (roots === lastRoots && roots.length === synced && index === rootsAt)
        return writeCarriers(carriers, world?.seats)
      if (lastRoots && index !== rootsAt) cutouts.moved()
      const from = roots === lastRoots && index === rootsAt && roots.length > synced ? synced : 0
      rootsAt = index
      refusePast(shape.placements, roots.length)
      lastRoots = roots
      synced = roots.length
      scratch = resized(scratch, synced - from)
      const record = scratch.subarray(0, synced - from).fill(NO_INDEX)
      carriers = placementRecords(file, shape, roots, record, from, from ? carriers : NONE_CARRIED)
      device.queue.writeBuffer(table, (placementWord + from) * 4, record)
      writeCarriers(carriers, world?.seats)
    },
  }
}

/** Where the parts of a table begin (`tableAt`), and the cells an instance of the world DAG holds a word of. */
type TableWords = Omit<ReturnType<typeof tableAt>, 'end'> & { readonly cells: number }

/** The writer of a trace's parameters into `params`: from a view, over `placements` placements whose table starts at
 *  `placementWord`, the world's directory of `file`, the cells' words at `cellsWord` and the words of the culling at `cullWord`; not
 *  again where they are the words last written. */
function paramsWriter(device: GPUDevice, params: GPUBuffer, file: RayTracing, where: TableWords) {
  const paramBytes = new ArrayBuffer(SCENE_TRACE_PARAMS.words * 4),
    words = new Uint32Array(paramBytes),
    floats = new Float32Array(paramBytes)
  const bases = geometryBases(file)
  let written: Uint32Array | undefined
  return (view: SceneTraceView, placements: number, worlds: number) => {
    const P = SCENE_TRACE_PARAMS.at,
      { culling } = view
    packDoubles(words, P.eyeXY, view.eye)
    // The radius where the screen's far trace begins is the culling's, the largest number with no culling.
    floats[P.cullRadius] = culling.mode === SCENE_CULL_MODE.disabled ? FLOAT32_MAX : culling.radius
    floats[P.culledTanAngleSq] = culledTanAngleSq(culling.angle)
    words[P.maxIterations] = view.maxIterations
    words[P.treeRoot] = view.treeRoot
    words[P.placements] = placements
    words[P.placementWord] = where.placementWord
    words[P.worldRecord] = file.world ?? NO_INDEX
    words[P.cellsWord] = where.cellsWord
    words[P.cells] = where.cells
    floats[P.skipBackFaceDistance] = view.skipBackFaceDistance
    floats[P.skipTwoSidedDistance] = view.skipTwoSidedDistance
    words[P.cullWord] = where.cullWord
    words[P.cullMode] = culling.mode
    words[P.cullFlags] =
      (culling.useDistanceToBox ? SCENE_CULL_FLAGS.distanceToBox : 0) |
      (culling.useMinDrawDistance ? SCENE_CULL_FLAGS.minDrawDistance : 0) |
      (culling.instanceDrawDistance ? SCENE_CULL_FLAGS.instanceDrawDistance : 0)
    floats.set(culling.direction, P.viewDirection)
    floats[P.viewDistanceScale] = culling.viewDistanceScale
    words[P.skipsTranslucentSections] = view.skipsTranslucentSections ? 1 : 0
    words[P.excludesSky] = view.excludesSky ? 1 : 0
    words[P.materialWord] = where.materialWord
    words[P.triangleBase] = bases.triangles
    words[P.cornerWord] = where.cornerWord
    words[P.maskWord] = where.maskWord
    words[P.actorWord] = where.actorWord
    words[P.worldWord] = where.worldWord
    words[P.worlds] = worlds
    words[P.deformWord] = where.deformWord
    words[P.poseWord] = where.poseWord
    words[P.blockWord] = where.blockWord
    words[P.blocks] = where.blocks
    if (written?.every((word, at) => word === words[at])) return
    written ??= new Uint32Array(words.length)
    written.set(words)
    device.queue.writeBuffer(params, 0, paramBytes)
  }
}

/** What the trace reads of `file` alone, uploaded once: its nodes and triangles into the geometry,
 *  its records, its corners' attributes, their cutout coordinates and its deformation table into the table, where `at`
 *  says they begin. */
function uploadFile(
  device: GPUDevice,
  file: RayTracing,
  { geometry, table }: ReturnType<typeof allocate>,
  at: ReturnType<typeof tableAt>,
) {
  upload(device, geometry, 0, file.nodes)
  upload(device, geometry, geometryBases(file).triangles * 4, file.triangles)
  upload(device, table, 0, file.records)
  upload(device, table, at.cornerWord, file.corners)
  upload(device, table, at.maskWord, file.maskCorners)
  if (file.deformations) upload(device, table, at.deformWord, file.deformations)
}

/**
 * Chooses on `encoder` the placements the rays of the image can meet (`sceneCullWgsl.ts`), over the cut's tables `views`
 * and the parameters last written (`writeParams`): the words and the boxes of the table the trace reads are written, once an
 * image, before any ray is cast, each word telling whether its placement moved since the poses the last drawn frame drew
 * (`previous`, `GpuSelection.previous`; none where no cut keeps them: no placement moved). Until the kernel is compiled none is
 * left out. `fades`: the session draws copies of models' instances that fade (`WebgpuVisState.fadesCopies`), measured at their
 * whole copy's centre where the table holds their words, the cutouts' revision taken again when that kernel lands. The kernels' landing tells `gate`. Whether the
 * words were written.
 */
const placementsCulled = (
  device: GPUDevice,
  { params, table }: ReturnType<typeof allocate>,
  placed: ReturnType<typeof placementTable>,
  shape: TableShape,
  treed: () => boolean,
) => {
  const groups = createCullGroups()
  let culled = false
  const cullPlacements = (
    encoder: GPUCommandEncoder,
    views: DagReadTables,
    previous: GPUTextureView | undefined,
    gate: LandingGate,
    fades = false,
  ) =>
    (culled = encodeSceneCull(
      device,
      encoder,
      groups,
      { params, table, views, previous },
      placed.placements,
      gate,
      fades && shape.copies > 0,
      placed.moved,
    ))
  /** Joins in `pass` the boxes `cullPlacements` wrote for this image by blocks of the placement tree's members, where the cut has a tree, over the rays listed in
   *  `rays`: none listed, none joined, and a ray tests the members one by one (`encodeSceneBlocks`). The pass's groups 0 and 1 are the join's after it. */
  const joinBlocks = (pass: GPUComputePassEncoder, rays: GPUBuffer) => {
    const joins = culled && treed()
    if (joins) encodeSceneBlocks(pass, groups, rays)
    return joins
  }
  return { cullPlacements, joinBlocks }
}

/**
 * THE SCENE TRACE'S RESOURCES ON ONE DEVICE (`sceneTraceWgsl.ts` reads them), asked of the device's budget as the
 * lighting's are (`ensureSceneTrace`): the file's nodes, triangles and corners' attributes, uploaded once, and a table buffer — the file's
 * records, then the table from a placement to its record, then a word for each HLOD cell: whether the cut draws its actor, and the object a hit on it is told by,
 * then `SCENE_CULL_WORDS` for each placement that the image's culling writes (`cullPlacements`) —
 * which `syncPlacements` rewrites when the placements or the cut's draws change. Two storage buffers (the geometry, the table) and one uniform,
 * whatever the scene's size. Past the upload the resources keep the table of the file's primitives and the file by
 * identity, not its words.
 *
 * A placement is named by its rank in the cut's tables — the rank of its root in
 * `layout.selectionRoots`, which the frame words, the worlds and the placement tree's members use —,
 * and its primitive by the root's mesh and its number in the mesh (`ClusterRoot.mesh`,
 * `ClusterRoot.primitive`), the two numbers the file's records are named by. A root that places no
 * primitive of the file — one of another model, a primitive that built no structure — has the record `NO_INDEX`, and
 * the trace passes it by. An HLOD actor (`hlod`) has none either: the first one placed in an instance carries the file's directory
 * of the actors (`RayTracing.world`) at its pose. The trace enters the actors whose cell the cut draws as its actor
 * (`WorldCells.draws`, read each time the table is synced), the placements of a cell the cut draws as its placements
 * being roots of their own. */
function makeSceneTrace(
  device: GPUDevice,
  file: RayTracing,
  buffers: ReturnType<typeof allocate>,
  shape: TableShape,
  maskHold: MaskHold,
) {
  const { table, params } = buffers
  const at = tableAt(file, shape)
  uploadFile(device, file, buffers, at)
  const placed = placementTable(device, file, table, shape),
    write = paramsWriter(device, params, file, { ...at, cells: shape.cells })
  /** Whether the cut the parameters were last written for has a placement tree: the boxes of its blocks are joined then alone. */
  let treed = false
  return {
    /** The placements the table has room for. */
    capacity: shape.placements,
    /** The instances of the world DAG it has room for, and the cells each holds a word of. */
    shape,
    /** What the any-hit test reads beside the trace (`sceneMaskWgsl.ts`): the colour atlas and the sampler of the maps, named by the lighting each image
     *  (`sceneMaskNone` until it has, so that every pass can bind the trace). */
    maskReads: sceneMaskNone(device) as SceneMaskResources,
    /** The graph programs the passes cut by, and the passes whose kernels are ready for them (`sceneMaskHold.ts`): the runtime's, so that a trace made again (its table grew) keeps the held set, the candidates and the kernels. */
    maskHold,
    /**
     * Brings the table level with `roots` — the cut's, in the order of its tables, at most `capacity` —: written again
     * when the list, its length or the roots its ranks name (`index`, the layout's `ranksEpoch`, which a compaction of the
     * ranks moves) are not those it was last written for; and its cells' words level with what the
     * cut's `world` draws; `maskOf` gives the cutout of each root's surface (`sceneMaskWords.ts`) the any-hit test reads, `actors` the
     * HLOD actors as roots wearing their materials, by the rank their records name (`RayTracing.actorRanks` of them are read), and
     * `copiesOf` each root's copy words (`sceneCopies.ts`) where the table holds them.
     */
    syncPlacements: placed.sync,
    /** The revision of the cutouts of the placements' and of the actors' materials (unique across traces), read as it stands (a method: the set the trace is held in copies what it is made of): what an accumulation over the traced image restarts at. */
    cutoutRevision: () => placed.revision,
    /** Writes the parameters of a trace from `view` (`SceneTraceView`), over the placements last
     *  synced: not again where they are the words last written. */
    writeParams(view: SceneTraceView) {
      treed = view.treeRoot !== NO_INDEX
      write(view, placed.placements, placed.worlds)
    },
    ...placementsCulled(device, buffers, placed, shape, () => treed),
  }
}

/** `makeSceneTrace` with the writer of the deformed placements' poses (`sceneTracePoses.ts`), where `shape` has room for them. */
function tracedScene(
  device: GPUDevice,
  file: RayTracing,
  buffers: ReturnType<typeof allocate>,
  shape: TableShape,
  maskHold: MaskHold,
) {
  const at = tableAt(file, shape).poseWord
  const poses = shape.poses
    ? posesWriter(device, buffers.table, at, shape.placements, shape.poses)
    : undefined
  return Object.assign(makeSceneTrace(device, file, buffers, shape, maskHold), {
    /** Writes this image's poses of the roots `ranks` names among `roots` (the cut's, at most `capacity`) from `source`, those that moved since the last image of `view` marked: nothing
     *  where the table holds no poses. */
    writePoses(
      roots: readonly PosedRoot[],
      ranks: readonly number[],
      source: PoseSource,
      holdWaves?: boolean,
      view?: object,
      ranksEpoch?: number,
    ) {
      poses?.write(roots, ranks, source, holdWaves, view, ranksEpoch)
    },
    /** Another number once a pose the rays meet is another, 0 where the table holds none: what an image that adds its samples up starts over at. */
    poseRevision: () => poses?.revision() ?? 0,
    /** Another number once a pose is another by more than its waves. */
    stirRevision: () => poses?.stirred() ?? 0,
    /** The word of the table the placements' pose words begin at (`POSE_MOVED`, then how far each that moved reached) where the last image written moved one, else none. */
    movingPoses: () => (poses?.moving() ? at : undefined),
    /** Copies on `encoder` the palettes of the placements that play a bank's track, which the GPU posed into the float pool `pool`
     *  this image, into their poses, then writes by `pose` the meshes of the poses that changed: after the bank pass, before any ray is cast. */
    copyPoses(encoder: GPUCommandEncoder, pool: GPUBuffer | undefined, pose?: PoseMeshes) {
      if (pool) poses?.copy(encoder, pool)
      if (pose) poses?.pose(encoder, pose, buffers)
    },
  })
}

/** The scene trace: the buffers, the writers over them, and what the budget needs to hold and give it back. */
export type SceneTrace = ReturnType<typeof tracedScene> & ReturnType<typeof allocate> & HeldSet

/**
 * The scene trace of `file` for `placements` placements and the cut's `world`: `held` where it is for that file and has
 * room for as many — a cut that shrinks keeps the room it had —, else made, `held` given back — where the device's budget
 * leaves room (`ledgerAdmitted`); none where it does not, nor where a buffer of it would not bind whole on the device
 * (`storageBufferCap`), with the reason. The trace is made over `maskHold`, which its owner keeps from one trace to the next and drops itself (`MaskHold.dispose`): the trace never makes one;
 * with the placements' copy words once the session draws `copies` of models' instances (`sceneCopies.ts`), and room for `poses` words
 * of the deformed placements' poses (`posesWithin`, `writePoses`). Asked at every image: found
 * held — the shape asked written in place (`askedShape`), then the file and the shape's parts into the key a trace is asked for
 * (`TRACE_KEY`), compared with its key part by part —, it is answered by the record held for it (`heldTrace`) and its making not
 * asked (`makeTraceSet`), which keeps a copy of that key; the file is let go of the asked key once the ask is answered.
 */
export function ensureSceneTrace(
  held: SceneTrace | undefined,
  device: GPUDevice,
  file: RayTracing,
  placements: number,
  world: TracedWorld | undefined,
  maskHold: MaskHold,
  copies = false,
  poses = 0,
): TraceAnswer {
  const kept = held?.key[0] === file ? held.shape : undefined,
    shape = shapeOf(file, placements, world, kept, copies, poses, askedShape)
  const asked = TRACE_KEY
  asked[0] = file
  asked[1] = shape.placements
  asked[2] = shape.instances
  asked[3] = shape.cells
  asked[4] = shape.copies
  asked[5] = shape.poses
  // The trace's shape is its own, the one asked written in place at each image.
  const answer = heldFor(held, asked)
    ? heldTrace(held)
    : makeTraceSet(held, device, file, { ...shape }, maskHold, asked)
  // The file is the trace's to keep, not the module's.
  asked[0] = undefined
  return answer
}

/** The scene trace asked, or why it is refused, and whether the memory budget alone did. */
type TraceAnswer = { sceneTrace?: SceneTrace; why?: string; short?: boolean }

/** The traces held of each scene, by its file. */
const traceCounts = new WeakMap<RayTracing, number>()
export const tracesOf = (file: RayTracing | undefined) => (file && traceCounts.get(file)) ?? 0

/** The key a scene trace is asked for: its file, then the placements, the instances and the cells it has room for and whether it
 *  holds the copies' words, and the words of the poses it has room for (`TableShape`). */
const TRACE_KEY = frameRecord(askedKey(6))

/** What `ensureSceneTrace` answers for a trace it finds held, made once a trace and let go with it: a call that finds its trace
 *  allocates nothing. The trace's own answer, as a set's is `heldAnswer`'s, under the trace's name. */
const heldTraces = new WeakMap<SceneTrace, { readonly sceneTrace: SceneTrace }>()

/** The answer for `held`, found for what is asked (`heldTraces`). */
const heldTrace = (held: SceneTrace) => entryOf(heldTraces, held, traceAnswer)
const traceAnswer = (sceneTrace: SceneTrace) => ({ sceneTrace })

/** The trace `ensureSceneTrace` makes for `shape`, or why it is refused, the trace held given back. A function of its own: the
 *  closures that make it read the arguments, which would put them in a context every call made, the call that finds its trace
 *  held too. A trace held for that shape and file passed the same checks when it was made: its call never runs them again. */
function makeTraceSet(
  held: SceneTrace | undefined,
  device: GPUDevice,
  file: RayTracing,
  shape: TableShape,
  maskHold: MaskHold,
  asked: readonly unknown[],
): TraceAnswer {
  const words = tableWords(file, shape)
  // An actor's cell word is read at its cell in an instance's row of `shape.cells` words, unchecked by the trace: a file
  // whose actors name a cell the cut does not pack is refused, the trace held given back.
  if (shape.instances > 0 && file.actorCells > shape.cells) {
    held?.dispose()
    return {
      why: `the scene trace's actors name ${file.actorCells} cells, the cut packs ${shape.cells}`,
    }
  }
  if (Object.values(words).some((count) => count * 4 > storageBufferCap(device.limits))) {
    held?.dispose()
    return { why: "the scene trace's buffers bind past the device's storage limit" }
  }
  const { resources, why } = ensureSet(
    held,
    device,
    {
      key: keyCopy(asked),
      what: 'the scene trace',
      label: SCENE_TRACE_LABEL,
    },
    (allocator) => allocate(allocator, words),
    (buffers) => tracedScene(device, file, buffers, shape, maskHold),
  )
  if (!resources) return { why, short: true }
  const give = resources.dispose
  traceCounts.set(file, tracesOf(file) + 1)
  resources.dispose = () => {
    traceCounts.set(file, tracesOf(file) - 1)
    give()
  }
  return { sceneTrace: resources }
}
