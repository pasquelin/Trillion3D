import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { EngineError } from '../../../../../sdk-core/src/contracts/cache.ts'
import { Box3, boxFromFlat } from '../../../../../sdk-core/src/world/math/box3.ts'
import type { Light } from '../../../../../sdk-core/src/world/light/light.ts'
import type { Clip } from '../../../../../sdk-core/src/world/animation/clip.ts'
import { lightFromRecord } from '../../../../../sdk-core/src/world/light/lightRecord.ts'
import { loadImportedLights } from '../../../lighting/importedLights.ts'
import { plannedFiles } from './modelFiles.ts'
import type { ClusterManifest } from '../../../../../sdk-core/src/contracts/geometry.ts'
import type { AssetScope } from '../../../../../sdk-core/src/contracts/base.ts'
import type { JobProgress } from '../../../../../sdk-core/src/runtime/jobs/jobs.ts'
import { loadClusterManifest } from '../../../scene/manifestRead.ts'
import { resolveCameraWorld } from '../../../camera/world.ts'
import { byteMeter, unmetered } from '../../../geometry/cluster/byteMeter.ts'
import { loadPreparedScene } from '../../../scene/drive/loadScene.ts'
import type { PageCache } from '../../../geometry/streaming/pageCache.ts'
import { createPageStreamer } from '../../../geometry/streaming/pageStreamer.ts'
import { emptyWorldBox, hostWorldBounds } from '../../../scene/host/world/bounds.ts'
import type { ExplorerScene } from '../../prepare.ts'
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import type { WorldRootsHold } from '../../../geometry/hlod/worldRoots.ts'
import { graphSubtree, modelNode } from './modelNodes.ts'
import { findNode } from '../../../scene/host/world/nameIndex.ts'
import { boneRank, modelSkeleton, type ModelSkeleton } from './modelSkeleton.ts'
import {
  PlacementMaterials,
  recordSlots,
  slotRank,
  type ModelMaterialSlot,
} from './modelMaterials.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import { createSpanAllocator } from '../../../../../math/src/sequence/spanAllocator.ts'
import type { RagdollAsset } from '../../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import type { Ragdoll, RagdollOptions } from '../../../physics/ragdoll/ragdollTypes.ts'
import { families } from '../../host/families.ts'
import { cellOfPartition, type ModelCell } from './modelCellRead.ts'

/** A model's scene as its record shows it: the graph its loader built, without the world roots it
 *  opened, which the model keeps to itself for its world's sessions. */
export type ModelScene = Omit<ExplorerScene, 'worldRoots'>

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
let keepWorldRoots: (model: LoadedModel, roots: readonly WorldRootsHold[]) => void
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
let keepLights: (model: LoadedModel, lights: readonly SceneLight[]) => void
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
/** A world draws `model`: told `gone(model)` when it, or a node above it, is destroyed, the world
 *  then owing it the release of its rank (`releasePlacement`) — unless `gone` answers `false`: a
 *  world disposed owes nothing. */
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
/** The scene node `model` built for each graph node a page, a clip or a body looked up, and for
 *  their ancestors, by graph node (`nodeOf`): the placement's own state of those nodes — their
 *  pose (`placementPose.ts`), visibility (`nodeRows.ts`), flags, switches and weights
 *  (`placedRows.ts`). Read only. */
export let placedNodes: (model: LoadedModel) => ReadonlyMap<Object3D, Object3D>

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
   * following its clips, its page and its bodies, as Unreal attaches a component to a bone's
   * socket (`USkinnedMeshComponent::GetSocketTransform` falls back on the bone of that name). The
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
   * family of its own: hence the promise. Refused (`RangeError`) for a model that carries none and
   * for an asset no ragdoll can be made of.
   * @example const body = await model.ragdoll(); body.mode = 'active'; body.hit(point, impulse)
   */
  ragdoll(asset?: RagdollAsset, options?: RagdollOptions): Promise<Ragdoll> {
    return families.ragdoll.load().then(({ makeRagdoll }) => makeRagdoll(this, asset, options))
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
  /** Everything the world keeps about this model: its addresses, manifest and graph. */
  readonly record: ModelRecord
  /** The nodes its source file carried, told apart from those a page placed under it. */
  private readonly carried = new WeakSet<Object3D>()
  /** The world roots its scene opened (`modelWorldRoots`), kept by its load. */
  #worldRoots: readonly WorldRootsHold[] = []
  /** Its partitions' placements, for a model placed again (`modelPartitions`). */
  #partitions: Readonly<ExplorerScene['partitions']> | undefined
  /** What its cells draw (`_cells`), made on first ask. */
  #cells: { readonly changes: number; holds(node: number): boolean } | null | undefined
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
  /** The worlds that draw it, told of its destroy (`watchPlacement`). */
  #watchers = new Set<(model: LoadedModel) => boolean>()
  /** How many of them still owe the release of its rank, once destroyed. */
  #owed = 0
  /** The world it stood at when destroyed (`placedWorld`). */
  #frozen: Float64Array | undefined
  #collision = true
  /** Whether it collides. `false` makes it decoration, drawn alone: nothing of its cooked physics
   *  (`physics.json`) is read or made — no ground, no body or cloth its nodes declare —, and what
   *  was is let go of, until it is set back. @defaultValue true */
  get collision() {
    return this.#collision
  }
  set collision(on: boolean) {
    if (on === this.#collision) return
    this.#collision = on
    this._link?.collision?.(this)
  }
  /** What it wears in its slots (`setMaterial`), told to its world as the content of a node. */
  #dress = new PlacementMaterials(() => this._link?.content(this))
  static {
    placementMaterials = (model) => model.#dress
    placedNodes = (model) => model.looked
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
    releasePlacement = (model) => {
      const first = model.#first
      // A placement standing — none destroying it yet (`_destroying`) — holds its rank, whatever
      // asks it.
      if (!model.#frozen || --model.#owed > 0 || !first || model.#index <= 0) return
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
    for (const node of nodes) this.carried.add(node)
    return this.add(...nodes)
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
  /** What the cells that draw this model draw now, as the physics reads it: how many times the set
   *  of source nodes they draw moved (`changes`), and whether they hold source node `node`
   *  (`holds`) — no cell draws it, the core does or it draws nothing, or a placed cell draws it as
   *  itself. A body or a collider is made with the cell that draws its node and let go of with it.
   *  `null` for a model no cell draws. */
  _cells() {
    if (this.#cells !== undefined) return this.#cells
    const partitions = modelPartitions(this)
    if (!partitions.length) return (this.#cells = null)
    const { streams } = this.record.scene
    // Drawn by a cell: the node is no core node, or the core keeps it for its cell's row.
    const cellDrawn = (node: number) => !this._graphNodeAt(node) || streams.has(node)
    return (this.#cells = {
      get changes() {
        let moves = 0
        for (const { draws } of partitions) moves += draws.changes
        return moves
      },
      holds(node: number) {
        if (!cellDrawn(node)) return true
        for (const { draws } of partitions) if (draws.drawn(node)) return true
        return false
      },
    })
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
  }
  /** It, or a node above it, is destroyed: its cells stand hidden at the world it stood at, and
   *  every world that draws it is told; none did, its rank is given back at once. */
  protected override _destroying() {
    this.#frozen = Float64Array.from(resolveCameraWorld(this).worldMatrix)
    for (const cells of modelPartitions(this)) cells.show(false)
    this.#owed = 0
    for (const gone of this.#watchers) if (gone(this)) this.#owed++
    // Told once: it holds no world's call any more.
    this.#watchers.clear()
    if (!this.#owed) releasePlacement(this)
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

/** The meter that tells `onProgress` the bytes read against the files planned; none without it. */
const progressMeter = (onProgress?: (event: JobProgress) => void) =>
  onProgress
    ? byteMeter((completed, total) =>
        onProgress({ phase: 'bytes', completed, total, message: `${completed} of ${total} bytes` }),
      )
    : unmetered

/** How a world reads a model (`loadModel`). */
type ModelReading = {
  scope?: AssetScope
  signal?: AbortSignal
  onProgress?: (event: JobProgress) => void
  /** The world's page cache: the model's world roots are read through it, as every session's
   *  pages are. */
  pageCache: PageCache
  /** Told the manifest once read, before the scene it names: the world's running session asks
   *  what the model will draw with (`Engine.foreseeManifest`). */
  onManifest?: (metadata: ClusterManifest) => void
}

/**
 * Reads a compiled model — its manifest, then its source graph (`loadPreparedScene`) — for a world,
 * keeping what its partition's root tells of its one cell (`cellOfPartition`), read only by the
 * first copies of it. The images whose levels its cache baked whole are left unread: every session
 * that draws the model reads those levels from its cache (`materials/texture/textureCaches.ts`).
 * `onProgress` hears `bytes` against the files it reads (`plannedFiles`) as each chunk lands
 * (`byteMeter`), the manifest read, the scene tables read, then each resource the scene reads
 * (`loadPreparedScene`).
 */
export async function loadModel(manifestUrl: string, options: ModelReading): Promise<LoadedModel> {
  const { signal, onProgress } = options
  const meter = progressMeter(onProgress)
  // A scope the page named is enforced; none named, the model is read at the one its pointer
  // declares (`loadClusterManifest`).
  const loaded = await loadClusterManifest(manifestUrl, options.scope, signal, meter)
  const { metadata, metadataUrl, base, declared } = loaded,
    scope = metadata.scope
  options.onManifest?.(metadata)
  onProgress?.({ phase: 'manifest', completed: 1, total: 1, message: `Read ${metadataUrl}` })
  // The model reads its world roots through a queue of its own over the world's page cache, as a
  // session reads through its own: let go once the model is read.
  const queue = createPageStreamer([], base, { cache: options.pageCache, signal })
  /** What its partition's root tells of its one cell, nothing read. */
  let cell: ModelCell | undefined
  const [scene, imported] = await Promise.all([
    loadPreparedScene(
      {
        manifestUrl,
        meter,
        queue,
        onTables: (tables) => {
          meter.plan(plannedFiles(declared, base))
          cell = cellOfPartition(tables.partition, base)
        },
        onPreparation: (event) => onProgress?.({ ...event }),
      },
      metadata,
      base,
      scope,
      signal,
      () => {},
      () => {},
    ).then((read) => {
      // The framing buffer serves a session's first frame; a world frames with its own camera.
      read.framingLot?.release()
      return read
    }),
    loadImportedLights(base, signal, meter),
  ]).finally(() => queue.dispose())
  meter.settle()
  const { worldRoots, ...shown } = scene
  const model = new LoadedModel({
    manifestUrl,
    metadataUrl,
    base,
    metadata,
    scene: { ...shown, framingLot: null },
    ...(cell && { cell }),
  })
  keepWorldRoots(model, worldRoots)
  keepLights(model, imported.lights)
  return model
}
