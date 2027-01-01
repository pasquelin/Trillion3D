import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { WorldFieldSettings } from '../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import { createAtlasGpu, type AtlasGpu } from './atlasGpu.ts'
import type { LandingGate } from '../deferred/compileLedger.ts'
import { stepAtlas } from './atlasRequests.ts'
import { createAtlasState } from './atlasState.ts'
import { createHlodObjects, type HlodDraws } from './hlodObjects.ts'
import { createObjectBuffers } from './objectBuffers.ts'
import {
  createObjectTracker,
  type EndedFields,
  type ModifiedBoxes,
  type RuntimeField,
  type TrackedRoot,
} from './objectTracker.ts'
import type { RefinedCopies } from './objectTakes.ts'
import { sceneBindEntries } from './sceneBindings.ts'
import { createBudget, createSceneGroup } from './sceneParts.ts'
import { createStreaming } from './streaming.ts'
import type { Vec3 } from './regionBounds.ts'
import { createLitSurfaces } from './litSurfaces.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'

/**
 * THE MESHES' DISTANCE FIELDS IN THE SCENE: the placements that have one (`createObjectTracker`) — a
 * compiled mesh's, or, in the world DAG, an HLOD cell's actors' (`hlodObjects.ts`) — with
 * their records on the GPU (`ObjectBuffers`), the brick atlas the meshes' mips are streamed into
 * (`AtlasState`, `AtlasGpu`) and the asks the GPU makes of it (`Streaming`). A frame brings them level with the cut's
 * roots — placements added, moved or gone, then the mips the GPU asked for a few frames ago —,
 * encodes the GPU's asks for the frames to come, and hands the passes that read distances one
 * bind group over all of it. The atlas's first two sides and its blocks are read when it is first
 * made.
 */

/** What a frame brings level. */
export interface MeshFieldFrame {
  readonly roots: readonly TrackedRoot[]
  /** The cut's world cells, which say whether an HLOD cell's actors draw; none for a cut without a
   *  world DAG. */
  readonly world?: HlodDraws
  /** Whether the placement of root `rank` is often moving. */
  readonly moving: (rank: number) => boolean
  /** A number that changes when the scene changed shape. */
  readonly epoch: number
  /** The compactions of the roots' ranks so far (the layout's `ranksEpoch`): it moves when a rank
   *  names another root, and the stand-ins are joined to the roots again (`HlodObjects.join`) and
   *  the placements read again as a whole (`objectTracker.ts` `sync`): a compaction keeps the list,
   *  and roots added after it its count. */
  readonly ranksEpoch?: number
  /** A number that changes whenever a root may read otherwise (`rootsRevision`); none polls each frame. */
  readonly revision?: number
  /** The rank each move of that number named (`writtenRank`); none polls every placement when it moves. */
  readonly writtenRank?: (write: number) => number
  /** The camera, centimetres. */
  readonly origin: Vec3
  /** The session's frame gate: the fields' programs, swapped in, tell it as they land (`ComputeStages.swapped`). */
  readonly gate: LandingGate
  /** The view distance's scale the placements' draw distances are taken at (`viewDistanceFactor`),
   *  as the cut takes them; 1 where none. */
  readonly drawScale?: number
  /** Whether an instance's draw distances cull it (`cutDrawDistanceCulling`), as the cut reads the
   *  switch; on where none. */
  readonly instanceDrawDistances?: boolean
  /** Whether the image still shows a surface as it was before its last write (the material table's `holds`); none is where none. */
  readonly held?: (surface: object) => boolean
  /** Whether the image is a barrier's (`textureConverging`): every copy that waits is composited again, none left to the next. */
  readonly barrier?: boolean
}

/** What a frame leaves for the global field. */
export interface MeshFieldState {
  readonly group: GPUBindGroup
  readonly objects: number
  /** The placements, `objects` of them, each with its world box: read within the frame, never kept. */
  readonly placements: readonly { readonly box: Float64Array }[]
  readonly modified: ModifiedBoxes
  /** The copies whose mesh took a mip, for the field to mark where it holds them (`refinedCells.ts`); none where none did. */
  readonly refined?: RefinedCopies
  /** Whether a buffer or the atlas was made anew: the bind group is not the one before. */
  readonly remade: boolean
}

/** What a scene is made of: the placements and their atlas, the records and the GPU's asks. */
type SceneParts = {
  /** The compiled meshes' fields the tracker places, and how many times they were replaced. */
  readonly meshes: Map<number, MeshField[]>
  replaced: number
  atlas: ReturnType<typeof createAtlasState>
  tracker: ReturnType<typeof createObjectTracker>
  hlod: ReturnType<typeof createHlodObjects>
  objects: ReturnType<typeof createObjectBuffers>
  streaming: ReturnType<typeof createStreaming>
  budget: ReturnType<typeof createBudget>
  group: ReturnType<typeof createSceneGroup>
  /** The surfaces written since the last frame that began or stopped giving light. */
  readonly lights: ReturnType<typeof createLitSurfaces>
  /** How many frames changed what the passes read of the fields: a placement added, moved or gone, a mip's records or bricks written. */
  revision: number
  /** The placements the last frame had. */
  placed: number
  /** The atlas on the GPU, made at the first frame. */
  gpu?: AtlasGpu
  /** Whether the next frame begins the fields again (`beginAgain`). */
  anew: boolean
  /** An atlas that holds nothing, the tracker that places in it and the GPU's asks of it. */
  readonly empty: () => Pick<SceneParts, 'atlas' | 'tracker' | 'streaming'>
  /** The roots the last frame placed: the cut's, then the stand-ins of the HLOD cells' actors. */
  roots?: readonly TrackedRoot[]
}

/** Whether the bytes of every mip `scene` holds are in memory: its fields begun again as the first frame found them, the places their mips
 *  and their placements took by the images before forgotten, then read nothing. Those of a file read by parts, let go once uploaded, stay
 *  as they stand: a capture asks the network for nothing it had. */
const inMemory = ({ atlas }: SceneParts) =>
  atlas.assets.every((asset) => !asset?.field.mips.some((mip) => mip.read))

/** The fields of `scene` begun again: no mip in the atlas, no placement, no ask on its way home; what the image drew with is let go after it. */
function beginAgain(device: GPUDevice, scene: SceneParts) {
  scene.anew = false
  scene.streaming.dispose()
  if (scene.gpu) {
    const { sceneBuffer, brickTexture, records } = scene.gpu
    for (const held of [sceneBuffer, brickTexture, records.table, records.assets])
      retire(device, held)
  }
  scene.gpu = undefined
  Object.assign(scene, scene.empty())
}

/** Writes the placements' records that changed, their surface `share` of a voxel wide, and says how many were. */
function writeRecords({ tracker, objects }: SceneParts, share: number) {
  tracker.surfaceShare(share)
  const indices = tracker.takeUpload()
  const written = objects.write(indices, tracker.sourceOf, share)
  tracker.requeue(indices, written)
  return written
}

/** Brings the scene `scene` of `device` level with `frame` and encodes the GPU's asks on `encoder`. */
function updateScene(
  device: GPUDevice,
  scene: SceneParts,
  encoder: GPUCommandEncoder,
  frame: MeshFieldFrame,
  settings: WorldFieldSettings,
): MeshFieldState {
  if (scene.anew) beginAgain(device, scene)
  const { atlas, tracker, objects, streaming } = scene
  const maxRadius = settings.meshFieldMaxObjectRadius
  // The cut's roots, and after them the stand-ins of the world DAG's HLOD cells.
  const roots = (scene.roots = scene.hlod.join(frame.roots, frame.world, frame.ranksEpoch))
  tracker.sync(
    roots,
    scene.hlod.movingOf(frame.roots, roots, frame.moving),
    // Fields replaced are another shape of the scene: its roots are read again as a whole, once.
    frame.epoch + 2 * scene.replaced,
    maxRadius,
    // A surface that began or stopped giving light names no root: every placement is polled.
    scene.lights.changed(frame.held) ? NaN : frame.revision,
    frame.writtenRank,
    frame.ranksEpoch,
    frame.barrier,
  )
  const budget = scene.budget(settings)
  const gpu = (scene.gpu ??= createAtlasGpu(device, budget.sizeXY))
  const step = stepAtlas(atlas, budget, streaming.takeAnswer())
  // A copy composited from fewer mips than its mesh now holds has another shape: its region is composited again where the field holds it.
  if (step.refined.size && settings.worldFieldRecacheOnStreaming) tracker.noteRefined(step.refined)
  const count = tracker.objects.length
  gpu.apply(atlas, step, budget, count)
  objects.ensure(count)
  tracker.drawScale(frame.drawScale ?? 1, frame.instanceDrawDistances ?? true)
  const written = writeRecords(scene, settings.meshFieldSurfaceBiasExpand)
  // Only the placements actually written count: those requeued for a later frame (the buffers are full) change nothing the passes read yet.
  if (written || step.records.length || step.added.length || count !== scene.placed)
    scene.revision++
  scene.placed = count
  const remade = scene.group.over(gpu)
  const { current: group } = scene.group
  const assets = atlas.assets.length
  streaming.encode(encoder, group, {
    origin: frame.origin,
    settings,
    assets,
    objects: count,
    gate: frame.gate,
  })
  return {
    group,
    objects: count,
    placements: tracker.objects,
    modified: tracker.takeModified(),
    refined: tracker.refined(frame.barrier),
    remade,
  }
}

const noTiles = (): MeshField[] => []

/** `meshes` made the fields of `fields` by compiled mesh: a mesh's tiles, in the file's order, a root
 *  placing each of them. */
function tilesOf(meshes: Map<number, MeshField[]>, fields: readonly MeshField[]) {
  meshes.clear()
  for (const field of fields) if (!field.hlodCell) entryOf(meshes, field.mesh, noTiles).push(field)
  return meshes
}

/** The parts of the scene `createMeshFieldScene` makes, none of them read yet. */
function createSceneParts(
  device: GPUDevice,
  fields: readonly MeshField[],
  sceneLayout: GPUBindGroupLayout,
  runtime: RuntimeField | undefined,
  ended: EndedFields | undefined,
  ordered: boolean,
): SceneParts {
  const meshes = tilesOf(new Map(), fields)
  const objects = createObjectBuffers(device)
  const lights = createLitSurfaces()
  const empty = () => {
    const atlas = createAtlasState()
    return {
      atlas,
      tracker: createObjectTracker(meshes, atlas, runtime, ended, lights.held),
      streaming: createStreaming(device, sceneLayout, ordered),
    }
  }
  return {
    ...empty(),
    empty,
    anew: false,
    meshes,
    replaced: 0,
    hlod: createHlodObjects(fields),
    objects,
    budget: createBudget(),
    group: createSceneGroup(device, sceneLayout, objects),
    lights,
    revision: 0,
    placed: 0,
  }
}

/** The fields of the compiled meshes of `scene` are `fields` from its next frame on. */
function replaceFields(scene: ReturnType<typeof createSceneParts>, fields: readonly MeshField[]) {
  tilesOf(scene.meshes, fields)
  scene.hlod.setFields(fields)
  scene.replaced++
}

/** The scene of the meshes' fields (a long mesh's several, its tiles), for the meshes of `fields` and those cut at run time that `runtime` gives one, each placed as its build ends (`ended`), read by passes laid out by `sceneLayout`; `ordered`, a reference's (`createStreaming`). */
export function createMeshFieldScene(
  device: GPUDevice,
  fields: readonly MeshField[],
  sceneLayout: GPUBindGroupLayout,
  runtime?: RuntimeField,
  ended?: EndedFields,
  ordered = false,
) {
  const scene = createSceneParts(device, fields, sceneLayout, runtime, ended, ordered)
  const { objects } = scene
  return {
    get atlas() {
      return scene.atlas
    },
    get count() {
      return scene.tracker.objects.length
    },
    /** The roots the last frame placed — the cut's, and after them the stand-ins of the HLOD cells' actors
     *  the cut draws —, none before the first: what the surface atlas's placements follow too. */
    get roots() {
      return scene.roots
    },
    /** Whether the scene is a reference's: what reads its lists reads them in one order (`meshGridOrder`). */
    ordered,
    /** The placements in the order of the GPU's records: each with the cut's root it places and its record's rank. */
    get placements() {
      return scene.tracker.objects
    },
    /** How many times the resources the bindings name were made anew; 0 before the first image of the field. */
    get generation() {
      return scene.group.generation
    },
    /** How many frames changed the placements or the bricks the passes read (moves, appearances, streaming); 0 before the first. */
    get revision() {
      return scene.revision
    },
    /** Whether copies of a mesh that took a mip still wait for the field to composite them again, or those whose field landed to be placed. */
    get refining() {
      return !!scene.tracker.refined() || scene.tracker.landing()
    },
    /** The bind group entries of the scene's seven bindings from `first`, over the resources now:
     *  a pass with bindings of its own binds them beside its own, and makes its group again when `generation` moves. */
    bindEntries: (first: number) => sceneBindEntries(first, scene.gpu!, objects),
    /** Starts the builds of the fields of `roots` cut at run time and places nothing
     *  (`objectTracker.ts` `ask`): an image whose global field cannot place them yet. */
    ask: (roots: readonly TrackedRoot[], epoch: number) => scene.tracker.ask(roots, epoch),
    /** Brings the scene level with `frame` and encodes the GPU's asks on `encoder`. */
    update: (encoder: GPUCommandEncoder, frame: MeshFieldFrame, settings: WorldFieldSettings) =>
      updateScene(device, scene, encoder, frame, settings),
    /** The compiled meshes' fields are `fields` from the next frame on: a placement that keeps its
     *  field stays as it stands, one that gains or loses its own is placed or let go. */
    setFields: (fields: readonly MeshField[]) => replaceFields(scene, fields),
    /** The fields begun again at the next frame (`restartLight`, `inMemory`). */
    restart: () => void (scene.anew = inMemory(scene)),
    submitted: () => scene.streaming.submitted(),
    dispose: () => disposeScene(scene),
  }
}

/** What `scene` holds on the GPU given back. */
function disposeScene({ streaming, objects, lights, gpu }: SceneParts) {
  streaming.dispose()
  objects.dispose()
  lights.dispose()
  gpu?.dispose()
}

export type MeshFieldScene = ReturnType<typeof createMeshFieldScene>
