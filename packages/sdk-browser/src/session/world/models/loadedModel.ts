import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { noteContentWrite } from '../../../../../sdk-core/src/scene/core/nodeEdits.ts'
import { EngineError } from '../../../../../sdk-core/src/contracts/cache.ts'
import { Box3, boxFromFlat } from '../../../../../sdk-core/src/world/math/box3.ts'
import type { Light } from '../../../../../sdk-core/src/world/light/light.ts'
import type { Clip } from '../../../../../sdk-core/src/world/animation/engine.ts'
import { lightFromRecord } from '../../../../../sdk-core/src/world/light/lightRecord.ts'
import type { ClusterManifest } from '../../../../../sdk-core/src/contracts/geometry.ts'
import { resolveCameraWorld } from '../../../camera/world.ts'
import { emptyWorldBox, hostWorldBounds } from '../../../scene/host/world/bounds.ts'
import type { ExplorerScene } from '../../prepare.ts'
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import type { WorldRootsHold } from '../../../geometry/hlod/worldRoots.ts'
import { graphSubtree, modelNode } from './modelNodes.ts'
import { findNode } from '../../../scene/host/world/nameIndex.ts'
import {
  boneRank,
  drawsThroughSkin,
  modelSkeleton,
  nodeRank,
  type ModelSkeleton,
} from './modelSkeleton.ts'
import {
  PlacementMaterials,
  recordSlots,
  slotRank,
  type ModelMaterialSlot,
} from './modelMaterials.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import { createSpanAllocator } from '../../../../../math/src/sequence/spanAllocator.ts'
import type { RagdollAsset } from '../../../../../sdk-core/src/physics/ragdoll/engine.ts'
import type { Ragdoll, RagdollOptions } from '../../../physics/ragdoll/engine.ts'
import { families } from '../../host/families.ts'
import type { ModelCell } from './modelCellRead.ts'
import type { ModelSurface } from '../../../modules/foliage/engine.ts'
import { foliageWordsOf } from '../../../modules/foliage/world/engine.ts'
import { loadModuleFamily, refuseModuleOff } from '../liveModuleState.ts'

/** A model's scene as its record shows it: the graph its loader built, without the world roots it
 *  opened, which the model keeps to itself for its world's sessions, nor the ragdoll its tables
 *  carry, which its record holds (`ModelRecord.ragdoll`). */
export type ModelScene = Omit<ExplorerScene, 'worldRoots' | 'ragdoll'>

/** What of a compiled model collides, as the physics reads it (`LoadedModel._collides`): how many
 *  times the set of source nodes that do moved, and whether source node `node` does — the cells
 *  that draw the model hold it (no cell draws it, or a placed cell does) and the page did not set
 *  it aside (`setNodeCollision`). A body or a collider lives while its node is held. */
export type ModelCollides = {
  /** How many times the set of collision source nodes has changed. */
  readonly changes: number
  /** Whether source node `node` collides: its cells hold it and the page did not set it aside. */
  holds(node: number): boolean
}

/** A compiled model as the world holds it: its manifest, and the graph its loader built. */
export type ModelRecord = {
  /** The address of the model's manifest, as the page gave it. */
  manifestUrl: string
  /** The address the manifest's details were read from. */
  metadataUrl: string
  /** The folder the model's other files are read against. */
  base: string
  /** The compiled manifest itself: primitives, pages and their sizes. */
  metadata: ClusterManifest
  /** The scene graph built from the cache's scene tables. */
  scene: ModelScene
  /** The ragdoll its compile fitted to its skin, when its loader read one (`skeleton.ragdoll`). */
  ragdoll?: RagdollAsset
  /** For a model its compile partitioned, its one cell — what the copies of its instances draw —:
   *  its index page until the first copies read it, then its nodes; or why it streams by cells or
   *  did not read (`modelCellRead.ts`). None for a model with no partition. */
  cell?: ModelCell
}

/** The world roots `model`'s scene opened — its world's sessions draw from them and bind them to
 *  their queue (`../source.ts`) —, and their keeping by its load: friends of the class
 *  (`static`), so they stay out of its public members. */
export let modelWorldRoots: (model: LoadedModel) => readonly WorldRootsHold[]
export let keepWorldRoots: (model: LoadedModel, roots: readonly WorldRootsHold[]) => void
/** The partitions `model` places its cells by: its record's for the model its manifest was read
 *  for, a placement of each for a model placed again (`placeModel`). Read only: a session follows
 *  cells in a list of its own, never in a model's (`scene/drive/partitionFrame.ts`). */
export let modelPartitions: (model: LoadedModel) => Readonly<ExplorerScene['partitions']>
/** `model`'s rank among the placements of its record: 0 for the model its manifest was read for,
 *  `k` for its `k`-th placement since (`placeModel`) — its row in the record's sources and the
 *  instance of the world DAG it is drawn by (`models.ts`); the first of its run for a model's
 *  instances (`placementRows`). */
export let placementIndex: (model: LoadedModel) => number
/** How many consecutive ranks `model` holds from `placementIndex`: 1 for a placement, its capacity
 *  for a model's instances (`modelInstances.ts`), each copy a row of every source. */
export let placementRows: (model: LoadedModel) => number
/** `placed`, made over `model`'s record — another placement of it (`placeModel`) or its instances
 *  (`modelInstances.ts`) —, holds a run of `rows` ranks of the record from now on, and its world
 *  roots; no light nor partition of it, which `placeModel` gives a placement of its own. */
export let placeRun: (model: LoadedModel, placed: LoadedModel, rows: number) => void
export let keepLights: (model: LoadedModel, lights: readonly SceneLight[]) => void
/**
 * Another placement of the model `model`'s manifest was read for: a new model over the same record
 * — its manifest, graph, images and world roots, read once —, with its own world and visibility,
 * the lights its source file carried and a placement of each partition
 * (`PartitionCells.placement`), which places the cells its own view reaches. What `scene.load`
 * returns for a manifest the world already read (`../loader.ts`); the world draws every placement
 * of a record from the one set of pages, each placement a row of the same sources, cut at its own
 * distance (`models.ts`).
 */
export let placeModel: (model: LoadedModel) => LoadedModel
/** A world that drew `model`, a placement destroyed since, forgot it: once every world that drew it
 *  did (`watchPlacement`) — at its destroy, when none did —, its rank is the next placement's, so
 *  that rows are never grown for placements no longer standing. The model its manifest was read
 *  for keeps rank 0. */
export let releasePlacement: (model: LoadedModel) => void
/** `told` once `model` is destroyed and every world that drew it forgot it (`releasePlacement`):
 *  till then a world may draw it still, and read its files. One teller a model. */
export let whenReleased: (model: LoadedModel, told: () => void) => void
/** A world draws `model`: told `gone(model)` when it, or a node above it, is destroyed, the world
 *  then owing it the release of its rank (`releasePlacement`) and the hiding of the cells it drew
 *  (`ModelJoins.told`) — unless `gone` answers `false`: a world disposed owes nothing. */
export let watchPlacement: (model: LoadedModel, gone: (model: LoadedModel) => boolean) => void
/** The world `model` stands at, its cells' (`models.ts`): its own, or — destroyed — the one it
 *  stood at then, no node read. */
export let placedWorld: (model: LoadedModel) => Float64Array
/**
 * The scene node of `model`, a placement of its record, that a hit on the graph node `node` names:
 * the one standing for it, built with its missing ancestors on first ask (`nodeOf`, as
 * `getObjectByName` builds one) — the placed model's own, which a page knows, not the graph its
 * placements share; for a row a partition's cell placed, the node of rank `source` in the model's
 * source (`_graphNodeAt`), the one the cell places a copy of `node` for — the placed model itself
 * where no graph node stands for it, as for every node a cell places and an HLOD actor's row
 * (`source` -1), never a node standing for the host mesh the rows draw. What the world's raycast
 * answers (`../raycast.ts`); the engine's own casts build none.
 */
export let placedNodeOf: (model: LoadedModel, node: Object3D, source?: number) => Object3D
/** What `model` wears in its slots (`setMaterial`): what its world draws it in. */
export let placementMaterials: (model: LoadedModel) => PlacementMaterials
/** How many models of `record` stand — made, not yet destroyed —: none, and its images are its
 *  cooked chains (`setImage`). */
export let modelsStanding: (record: ModelRecord) => number
/** The ranks of the nodes of `model`'s file set to collide with nothing (`setNodeCollision`), in
 *  the order they were: what a saved scene keeps (`../../saved/write.ts`); none for a model this
 *  class did not make. */
export let nodesWithoutCollision: (model: LoadedModel) => number[]
/** The scene node `model` built for each graph node a page, a clip or a body looked up, and for
 *  their ancestors, by graph node (`nodeOf`): the placement's own state of those nodes — their
 *  pose (`placementPose.ts`), visibility (`nodeRows.ts`), flags, switches and weights
 *  (`placedRows.ts`). Read only. */
export let placedNodes: (model: LoadedModel) => ReadonlyMap<Object3D, Object3D>

/** A picture a model's image shows live (`LoadedModel.setImage`): what a texture's picture takes. */
export type ModelImage =
  ImageBitmap | ImageData | HTMLCanvasElement | OffscreenCanvas | HTMLImageElement | VideoFrame

/** How many models of each record stand (`modelsStanding`). */
const standing = new WeakMap<ModelRecord, number>()

/** What a refusal calls a model's surface read (`surface`). */
const SURFACE_READ = 'model.surface()'

/** `index`, an image of `record` — the `image` of an entry of its manifest's `texturePreviews` —,
 *  refused by name (`UNKNOWN_IMAGE`) when it is none. */
function knownImage(record: ModelRecord, index: number) {
  if (!record.metadata.texturePreviews?.some(({ image }) => image === index))
    throw new EngineError(
      'UNKNOWN_IMAGE',
      `the model ${record.manifestUrl} has no image ${index}`,
      {
        index,
        manifestUrl: record.manifestUrl,
      },
    )
}

/**
 * A compiled model added to a scene like any other object: its pages stream by what the frame
 * reads, and its node poses it. A node of its source file is found by name (`getObjectByName`)
 * and moved like any node: it joins the model's children, under its ancestors, when first looked
 * up. `bounds` is the box it spans in its own frame.
 */
export class LoadedModel extends Object3D {
  /** Always `true`: tells a loaded model apart from any other object. */
  readonly isLoadedModel = true as const
  /** Always `true`: its rows read every switch of it through objects of their own
   *  (`placedRows.ts`), so its first is told to its world. */
  readonly _rowsReadSwitches = true as const
  /** The box the model fills, in its own frame. */
  readonly bounds: Box3
  /** Lights under the model — those the source file carried, as nodes: a page edits, moves or
   *  removes them like its own, and they move with the model. */
  get lights(): Light[] {
    return this.children.filter((child) => (child as Light).isLight === true) as Light[]
  }
  /** The clips its source file plays, each track naming a node of the model: played by a mixer
   *  on the model (`animation.createMixer(model).clipAction(model.animations[0]).play()`). */
  get animations(): Clip[] {
    return this.record.scene.clips ?? []
  }
  /** Its file's nodes at rest — rank, name, parent, pose — and the skins its meshes bend by, read
   *  from its file's graph, which no placement writes: what a pose resets to and a socket hangs
   *  from (`bone`, which follows this placement's animation). One for every placement of its
   *  record. */
  get skeleton(): ModelSkeleton {
    return modelSkeleton(this.record)
  }
  /**
   * The node of its file of rank `bone` — a `skeleton.bones` entry's `index` — or the first by rank
   * named `bone`, as this placement poses it: the socket an object added under it hangs from,
   * following its clips, its page and its bodies. The
   * same node at every call, `getObjectByName`'s for a name its file gives one node, built with
   * its missing ancestors on first ask; hiding it hides the rows it places (`nodeRows.ts`). `null`
   * for a rank or a name its skeleton lacks: a node a partition's cell places is none of its
   * bones. Cost: O(1), the record's names indexed once (`boneRank`), its ancestors made once.
   */
  bone(bone: number | string): Object3D | null {
    const rank = typeof bone === 'number' ? bone : boneRank(this.record, bone)
    const graph = Number.isInteger(rank) && rank >= 0 ? this._graphNodeAt(rank) : null
    return graph ? this.nodeOf(graph) : null
  }
  /**
   * Its ragdoll — its compile's (`skeleton.ragdoll`), or `asset` —, simulated by the world's
   * physics while it is in a world whose physics runs: its mode, strengths and blends, hits,
   * falls and recoveries, its parts' frames (`Ragdoll`). Its code is fetched on the first call, a
   * family of its own: hence the promise. `ragdoll.make` on this model. Refused (`RangeError`) for
   * a model that carries none or holds a ragdoll not disposed, and for an asset no ragdoll can be
   * made of.
   * @example const body = await model.ragdoll(); body.mode = 'active'; body.hit(point, impulse)
   */
  ragdoll(asset?: RagdollAsset, options?: RagdollOptions): Promise<Ragdoll> {
    return families.ragdoll.load().then(({ makeRagdoll }) => makeRagdoll(this, asset, options))
  }
  /**
   * Its collision surface (`ModelSurface`): the triangles its cook's colliders are made of, every
   * collider at each node that places it, in its own frame — a mesh's collision cut, within its
   * tolerance of what is drawn —, read once for every placement of its model and held from then on
   * for `world.raycastNow` and `world.overlapNow`, which test it at once. Its code is a family of its
   * own, fetched on the first call. A model under no world's scene is read whatever any world says.
   * @throws `MODEL_SURFACE` for a model compiled with no cook, cooked before its tiles held their
   *   surfaces, or whose every placement was destroyed while the read was on its way;
   *   `MODULE_OFF` while the foliage module of the world whose scene holds it is off — before its
   *   code is fetched, as its code arrives, where the module's stop cut the read short, and where
   *   the read landed after the stop; `STALE_SCENE_NODE` for a model already destroyed when it is
   *   called.
   * @example const { positions, indices } = await rock.surface() // the triangles a fill covers
   */
  async surface(): Promise<ModelSurface> {
    // Its world found now, while it stands: destroyed during the read, its own refusal stands.
    const words = foliageWordsOf(this)
    const refuseOff = () => refuseModuleOff(SURFACE_READ, 'foliage', words())
    const { modelSurface, releaseSurface } = await loadModuleFamily(
      families.modelSurface,
      refuseOff,
    )
    let surface: ModelSurface
    try {
      surface = await modelSurface(this)
    } catch (error) {
      // The module's stop cut the read short (`releaseSurface`): its refusal names the switch.
      refuseOff()
      throw error
    }
    try {
      refuseOff()
    } catch (error) {
      // Switched off while the read was on its way, its stop not knowing the model yet — the
      // scene's models are read at the frame —: the surface read is let go here.
      releaseSurface(this)
      throw error
    }
    return surface
  }
  /** Its material slots by rank — each table material one of its meshes wears, with its name —
   *  and what this placement wears in each (`setMaterial`), `null` for its file's. */
  get materials(): ModelMaterialSlot[] {
    const { worn } = this.#dress
    return recordSlots(this.record).map((slot) => ({
      ...slot,
      material: worn.get(slot.index) ?? null,
    }))
  }
  /**
   * This placement wears `material` in `slot` — a rank of `materials`, or a slot's name — from its
   * world's next frame, maps and all as on a mesh; `null` gives it its file's material back. The
   * other placements of its manifest are left as they are. A slot it has not is refused by name
   * (`UNKNOWN_MATERIAL`); a parameter no surface draws is said by name, as for any material.
   */
  setMaterial(slot: number | string, material: Material | null): this {
    this.#dress.set(slotRank(this.record, slot), material)
    return this
  }
  /**
   * Its model's image `index` — the `image` of an entry of `metadata.texturePreviews` — shows
   * `image` in every copy of the model in its world from the world's next frame: every placement,
   * its instances, the meshes its cells place and those of a placement loaded later, in place of
   * the cooked chain. The picture is live: given again — a canvas drawn on
   * anew — it is copied in place, a new slot taken only when its size moved. It is borrowed, read
   * as it is (no turn, no premultiplication: decode it with `premultiplyAlpha: 'none'` and
   * `colorSpaceConversion: 'none'`): keep it until `resetImage`. The compile's far HLOD actors
   * draw their own flattened images, said by name (`image-override-not-drawn`). Its code is
   * fetched on the first call, a family of its own: hence the promise, settled once the model holds
   * the picture, and rejected by name for an index its model has not (`UNKNOWN_IMAGE`), the family
   * not fetched for it, or a picture of no pixels (`INVALID_IMAGE`) — never a throw at the call.
   * Its world's sessions take it at their next frame: one they refuse — the texture budget — is
   * said on `content-refused`, the chain kept; a page hears its world's notices on a diagnostic
   * channel (`diagnostic.createChannel().observe`).
   * @example await model.setImage(0, canvas)
   */
  async setImage(index: number, image: ModelImage): Promise<void> {
    knownImage(this.record, index)
    const code = await families.modelImages.load()
    code.setModelImage(this, index, image)
  }
  /** Its model's image `index` reads its cooked chain again in every copy (`setImage`), from the
   *  world's next frame, and the live picture is let go — as it is when the last model of its
   *  manifest standing in its world is destroyed, and its GPU texture when the world is disposed.
   *  An index its model has not rejects the promise by name (`UNKNOWN_IMAGE`), as `setImage`'s;
   *  one not replaced is left. */
  async resetImage(index: number): Promise<void> {
    knownImage(this.record, index)
    const code = await families.modelImages.load()
    code.resetModelImage(this, index)
  }
  /** Everything the world keeps about this model: its addresses, manifest and graph. */
  readonly record: ModelRecord
  /** The nodes its source file carried, told apart from those a page placed under it. */
  private readonly carried = new WeakSet<Object3D>()
  /** The world roots its scene opened (`modelWorldRoots`), kept by its load. */
  #worldRoots: readonly WorldRootsHold[] = []
  /** Its partitions' placements, for a model placed again (`modelPartitions`). */
  #partitions: Readonly<ExplorerScene['partitions']> | undefined
  /** What its cells draw (`#drawnCells`), made on first ask. */
  #cells: ModelCollides | null | undefined
  /** The ranks of its file's nodes set to collide with nothing (`setNodeCollision`): none until
   *  one is; and how many times they changed. */
  #aside: Set<number> | undefined
  #asideChanges = 0
  /** What of it collides (`_collides`), made on first ask once a node is set aside. */
  #collides: ModelCollides | undefined
  /** The model its record was read for, if it was placed from it (`placeModel`). */
  #first: LoadedModel | undefined
  /** The lights its source file carried, as read: each placement makes its own nodes of them. */
  #lights: readonly SceneLight[] = []
  /** The ranks of its record's placements past rank 0, the model the manifest was read for, made
   *  and given back (`placeModel`, `releasePlacement`): one run a placement, as many ranks as its
   *  rows, a run given back taken again before the ranks grow — rows are never grown for
   *  placements no longer standing —; the first model's alone, grow-only (`createSpanAllocator`). */
  #ranks: ReturnType<typeof createSpanAllocator> | undefined
  /** Its own run of ranks among those placements (`placementIndex`, `placementRows`). */
  #index = 0
  #rows = 1
  /** Told once it is released (`whenReleased`). */
  #released: (() => void) | undefined
  /** The worlds that draw it, told of its destroy (`watchPlacement`). */
  #watchers = new Set<(model: LoadedModel) => boolean>()
  /** How many of them still owe the release of its rank, once destroyed. */
  #owed = 0
  /** The world it stood at when destroyed (`placedWorld`). */
  #frozen: Float64Array | undefined
  #collision = true
  /** Whether it collides. `false` makes it decoration, drawn alone: nothing of its cooked physics
   *  (`physics.json`) is read or made — no ground, no body or cloth its nodes declare —, and what
   *  was is let go of, until it is set back. Its ragdoll (`model.ragdoll()`) is not its cook: it
   *  runs by its own mode all the same. @defaultValue true */
  get collision() {
    return this.#collision
  }
  set collision(on: boolean) {
    if (on === this.#collision) return
    this.#collision = on
    this._link?.collision?.(this)
  }
  /**
   * Whether the node of its file of rank `node` — a `skeleton.bones` entry's `index` — or the
   * first by rank named `node` collides on its own: `true` until `setNodeCollision` sets it aside.
   * Its model's `collision` false lets go of all its cook, whatever each node's.
   * @throws RangeError for a rank that is no whole number from 0, or a name no node of its file
   *   bears.
   */
  nodeCollision(node: number | string): boolean {
    const rank = nodeRank(this.record, node)
    return !this.#aside?.has(rank)
  }
  /**
   * Sets the node of its file of rank `node` — a `skeleton.bones` entry's `index`, any node a cell
   * of its partition places included — or the first by rank named `node` to collide or not, from
   * its world's next frame: `false` makes that node decoration —
   * the ground its cook made of it, and the body or the cloth its file declares on it, let go of,
   * a dynamic body's whole subtree's ground with it —, `true` makes them again. The other nodes, the
   * other placements of its file and its ragdoll keep theirs; its `collision` false lets go of
   * all its cook, whatever each node's. `scene.toJSON()` keeps it.
   * @throws TypeError for `on` that is no boolean; RangeError for a rank that is no whole number
   *   from 0, or a name no node of its file bears.
   * @example model.setNodeCollision('Foliage', false)
   */
  setNodeCollision(node: number | string, on: boolean): this {
    if (typeof on !== 'boolean')
      throw new TypeError(`setNodeCollision takes true or false, not ${String(on)}.`)
    const rank = nodeRank(this.record, node)
    if (on === !this.#aside?.has(rank)) return this
    if (on) this.#aside!.delete(rank)
    else (this.#aside ??= new Set()).add(rank)
    this.#asideChanges++
    this._link?.collision?.(this)
    return this
  }
  /** How many times what it wears moved (`PlacementMaterials.version`): a slot dressed, or a
   *  material it wears written while it is in a world. What a reader compares at an image. */
  get _dressVersion() {
    return this.#dress.version
  }
  /** What it wears in its slots (`setMaterial`), told to its world as the content of a node, and
   *  noted a content write (`noteContentWrite`). */
  #dress = new PlacementMaterials(() => {
    noteContentWrite(this)
    this._link?.content(this)
  })
  static {
    placementMaterials = (model) => model.#dress
    modelsStanding = (record) => standing.get(record) ?? 0
    placedNodes = (model) => model.looked
    // A loaded model is told by its mark (`isLoadedModel`), whatever object bears it: one this
    // class did not make sets none aside.
    nodesWithoutCollision = (model) => (#aside in model ? [...(model.#aside ?? [])] : [])
    modelWorldRoots = (model) => model.#worldRoots
    keepWorldRoots = (model, roots) => {
      model.#worldRoots = roots
    }
    modelPartitions = (model) => model.#partitions ?? model.record.scene.partitions
    placementIndex = (model) => model.#index
    placementRows = (model) => model.#rows
    keepLights = (model, lights) => {
      model.#lights = lights
      for (const record of lights) {
        const lamp = lightFromRecord(record)
        model._addFromFile(lamp, lamp.target)
      }
    }
    placeModel = (model) => {
      const first = model.#first ?? model,
        placed = new LoadedModel(first.record)
      placeRun(first, placed, 1)
      placed.#partitions = first.record.scene.partitions.map((cells) => cells.placement())
      keepLights(placed, first.#lights)
      return placed
    }
    placeRun = (model, placed, rows) => {
      const first = model.#first ?? model
      placed.#first = first
      placed.#rows = rows
      placed.#index = (first.#ranks ??= createSpanAllocator(true)).allocate(rows) + 1
      placed.#worldRoots = first.#worldRoots
      placed.#partitions = []
    }
    whenReleased = (model, told) => void (model.#released = told)
    releasePlacement = (model) => {
      const first = model.#first
      // A placement standing — none destroying it yet (`_destroying`) — holds its rank, whatever
      // asks it.
      if (!model.#frozen || --model.#owed > 0) return
      model.#released?.()
      model.#released = undefined
      if (!first || model.#index <= 0) return
      first.#ranks?.release(model.#index - 1, model.#rows)
      // Given back once: a second release names no rank.
      model.#index = -1
    }
    watchPlacement = (model, gone) => void model.#watchers.add(gone)
    placedWorld = (model) =>
      model.#frozen ?? (resolveCameraWorld(model).worldMatrix as Float64Array)
    placedNodeOf = (model, node, source) => {
      // A node a cell places has no graph node to stand for: its placed model names it.
      const graph = source === undefined ? node : model._graphNodeAt(source)
      return graph ? model.nodeOf(graph) : model
    }
  }
  /** Whether `node` came with the source file: a saved scene leaves it to the file. */
  _fromFile(node: Object3D) {
    return this.carried.has(node)
  }
  /** Adds nodes the source file carried (`loadModel`). */
  _addFromFile(...nodes: Object3D[]) {
    for (const node of nodes) {
      this.carried.add(node)
      this.add(node)
    }
    return this
  }
  /** The scene node standing for each graph node a page looked up, and for its ancestors. */
  private readonly looked = new Map<Object3D, Object3D>()
  /** The scene node of `graph`, built with its missing ancestors on first ask (`modelNode`): the
   *  placement's own state of it. The first one makes its rows draw objects of its own
   *  (`placedRows.ts`): its world writes them again at its next frame. */
  private nodeOf(graph: Object3D): Object3D {
    let node = this.looked.get(graph)
    if (node) return node
    const first = !this.looked.size
    node = modelNode(graph, this)
    this.looked.set(graph, node)
    if (graph === this.record.scene.source || !graph.parent) this._addFromFile(node)
    else this.nodeOf(graph.parent).add(node)
    if (first) node._link?.pose(node)
    return node
  }
  /** The first node below with this name: the model, a node of its source file, then any other
   *  child — a light the file carried, a node a page placed. */
  override getObjectByName(name: string): Object3D | undefined {
    if (this.name === name) return this
    const graph = findNode(this.record.scene.source, name)
    return graph ? this.nodeOf(graph) : super.getObjectByName(name)
  }
  /** The scene node of source node `index` (`nodeOf`), the nodes below it and its radius
   *  (`graphSubtree`): what the physics moves a body's node by. `null` for a node a partition's
   *  cell places in its stead — a body's, which moves its node, is kept by the core —, past the
   *  source, or in a replicated scene. */
  _nodeAt(index: number) {
    const graph = this._graphNodeAt(index)
    if (!graph) return null
    return { node: this.nodeOf(graph), ...graphSubtree(this.record.scene.nodes!, index) }
  }
  /** The graph node of source node `index`, as its loader built it: the one reading of the
   *  record's nodes by source rank. `null` as for `_nodeAt`. */
  _graphNodeAt(index: number): Object3D | null {
    return this.record.scene.nodes?.[index] ?? null
  }
  /** Whether source node `index` draws a mesh bent by a skin (`drawsThroughSkin`): what a cook
   *  placed by it is its skin at rest, no collision. */
  _skinned(index: number) {
    return drawsThroughSkin(this.record.scene.nodes ?? [], index)
  }
  /** What of this model collides now, as the physics reads it: whether source node `node` does
   *  (`holds`) — the cells that draw this model hold it (`#drawnCells`) and no `setNodeCollision`
   *  set it aside —, and how many times that moved (`changes`). A body or a collider is made with
   *  what holds its node and let go of with it. `null` for a model no cell draws and none of whose
   *  nodes was ever set aside: every node collides, nothing read per node. Made once, its closures
   *  apart (`#drawnCells`, `#collidesAside`): a query asking it per model makes nothing, not even
   *  their scope. */
  _collides(): ModelCollides | null {
    // Read for every model a frame (`physics/modelOpenings.ts`): the readings are made once, by
    // methods of their own, so a read makes no context — a function's is made as it starts,
    // whatever it returns.
    if (this.#cells === undefined) this.#cells = this.#drawnCells()
    if (!this.#aside) return this.#cells
    return (this.#collides ??= this.#collidesAside(this.#cells, this.#aside))
  }
  /** What collides once a node was set aside (`_collides`): the cells' answer less the nodes in
   *  `aside`, and how many times either moved. */
  #collidesAside(cells: ModelCollides | null, aside: ReadonlySet<number>): ModelCollides {
    const asideChanges = () => this.#asideChanges
    return {
      get changes() {
        return (cells?.changes ?? 0) + asideChanges()
      },
      holds: (node: number) => !aside.has(node) && (cells?.holds(node) ?? true),
    }
  }
  /** What the cells that draw this model draw now: how many times the set of source nodes they
   *  draw moved (`changes`), and whether they hold source node `node` (`holds`) — no cell draws
   *  it, the core does or it draws nothing, or a placed cell draws it as itself. `null` for a model
   *  no cell draws. Made once, kept in `#cells` (`_collides`). */
  #drawnCells(): ModelCollides | null {
    const partitions = modelPartitions(this)
    if (!partitions.length) return null
    const { streams } = this.record.scene
    // Drawn by a cell: the node is no core node, or the core keeps it for its cell's row.
    const cellDrawn = (node: number) => !this._graphNodeAt(node) || streams.has(node)
    return {
      get changes() {
        let moves = 0
        for (let k = 0; k < partitions.length; k++) moves += partitions[k]!.draws.changes
        return moves
      },
      holds(node: number) {
        if (!cellDrawn(node)) return true
        for (let k = 0; k < partitions.length; k++)
          if (partitions[k]!.draws.drawn(node)) return true
        return false
      },
    }
  }
  /** Every model of `record` — the one its manifest was read for (`loadModel`), each placement of
   *  it since (`placeModel`) — owns its scene's bank clock, when it has banks: their tracks advance
   *  while a world's scene holds one of them (`BankClock.own`). */
  constructor(record: ModelRecord) {
    super()
    this.record = record
    this.type = 'LoadedModel'
    const flat = hostWorldBounds(record.scene.source, emptyWorldBox())
    this.bounds = boxFromFlat(new Box3(), flat)
    record.scene.banks?.clock.own(this)
    standing.set(record, modelsStanding(record) + 1)
  }
  /** It, or a node above it, is destroyed: it stands at the world it stood at, and every world
   *  that draws it is told — each lets it go once what its change list brought draws, its cells
   *  hidden then (`ModelJoins.told`) —; none did, its cells stand hidden now and its rank is given
   *  back at once. The last of its record's models to stand gives its images back to their cooked
   *  chains (`resetImage`), and lets its surface go — a read of it on its way stops (`surface()`). */
  protected override _destroying() {
    const left = modelsStanding(this.record) - 1
    standing.set(this.record, left)
    if (!left && families.modelImages.arrived) families.modelImages.get()!.releaseModelImages(this)
    if (!left && families.modelSurface.arrived) families.modelSurface.get()!.releaseSurface(this)
    this.#frozen = Float64Array.from(resolveCameraWorld(this).worldMatrix)
    this.#owed = 0
    for (const gone of this.#watchers) if (gone(this)) this.#owed++
    // Told once: it holds no world's call any more.
    this.#watchers.clear()
    if (this.#owed) return
    for (const cells of modelPartitions(this)) cells.show(false)
    releasePlacement(this)
  }
  /** The materials it wears are heard while it is in a world. */
  protected override linked(inWorld: boolean) {
    this.#dress.hear(inWorld)
  }
  /** Refused: a model is loaded again with `scene.load`, never cloned. */
  protected override blank(): this {
    throw new EngineError('UNSUPPORTED_SCENE_UPDATE', 'A LoadedModel cannot be cloned')
  }
  /** The model's compiled manifest — its primitives, `sourceTriangles` — and `clusters`, the
   *  clusters its pages hold, every level of its DAGs counted. */
  get metadata() {
    const manifest = this.record.metadata
    const clusters = manifest.primitives.reduce((sum, { pages }) => sum + pages.length, 0)
    return { ...manifest, clusters }
  }
  override localBounds() {
    return this.bounds
  }
}
