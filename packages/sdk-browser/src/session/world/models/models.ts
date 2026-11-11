import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { updateTransformTree } from '../../../../../sdk-core/src/world/transform/pass.ts'
import type { PageSurface } from '../../../geometry/pages/surface.ts'
import { meshes } from '../../../scene/meshes.ts'
import {
  drawSourceOf,
  type DrawRanks,
  type DrawSource,
} from '../../../geometry/selection/drawSource.ts'
import {
  createPlacementRows,
  growPlacementRows,
  writePlacementRow,
  type PlacementRows,
} from '../../../placement/rows/rows.ts'
import type { PlacementGrowth } from '../../../placement/engineSceneUpdates.ts'
import type { Primitive } from '../../../../../sdk-core/src/contracts/geometry.ts'
import { absoluteAddresses, absolutePrimitive } from '../../../scene/absolutePrimitive.ts'
import { grownLength } from '../../../../../math/src/sequence/resized.ts'
import {
  modelPartitions,
  placementIndex,
  placementRows,
  modelWorldRoots,
  placedWorld,
  type LoadedModel,
  type ModelRecord,
} from './loadedModel.ts'
import { isModelInstances, type ModelInstances } from './modelInstances.ts'
import { instanceRowsWriter, parkInstanceRows } from './modelInstanceRows.ts'
import { families } from '../../host/families.ts'
import { cellToRead, copiesRefused } from './modelCellRead.ts'
import type { PlacementLink } from '../../../placement/compose/gpuCompose.ts'
import type { WorldRanks } from '../ranks.ts'
import { ModelMeshSource } from './modelMeshSource.ts'
import { placementHides } from './nodeRows.ts'
import { placedMatrix } from './placementPose.ts'
import { streamedObjects } from './placedRows.ts'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'

/** The rows that pose the world DAG a model holds: one per placement of its record, each its
 *  placement's world and whether it is shown — a root of the DAG per row, as a mesh source's
 *  (`../../../geometry/hlod/worldRecords.ts`), grown with the record's sources (`grown`). */
type WorldPose = {
  readonly rows: PlacementRows
  write(row: number, world: Float64Array | null, shown: boolean, matrices?: boolean): void
}

/** The world DAG's rows, `capacity` of them, each new one parked until its placement writes it. */
class WorldPoseRows implements WorldPose {
  rows: PlacementRows
  constructor(capacity: number) {
    this.rows = createPlacementRows(capacity)
  }
  /** A larger buffer of `capacity` rows, each new one parked. */
  grown(capacity: number) {
    return growPlacementRows(this.rows, capacity)
  }
  write(row: number, world: Float64Array | null, shown: boolean, matrices = true) {
    writePlacementRow(this.rows, row, matrices ? world : null, shown, 0)
  }
}

/** What a loaded model is drawn by — every placement of its record —: the sources of its drawn
 *  meshes, in its graph's order, and those among them it writes the rows of, one per placement. */
export type ModelDraws = {
  /** The first of the model's block of mesh ranks (`WorldRanks.model`). */
  readonly offset: number
  /** Its primitives with absolute addresses and their mesh ranks moved by `offset`: what the
   *  session's manifest lists of the model, made once. */
  readonly primitives: readonly Primitive[]
  readonly draws: readonly DrawSource[]
  /** The sources a placement wears another material by (`ModelMeshSource.variant`), made since:
   *  a session opens with them beside `draws`, one running takes each as it is made. */
  readonly variants: readonly DrawSource[]
  readonly rowed: readonly (DrawSource &
    WorldPose & { localOf(model: LoadedModel): ArrayLike<number> })[]
  /** The poses of the world DAG the model holds, once the world draws it (`rootsOf`). */
  world?: WorldPose
}

/** A record's draws as its models hold them: the rows a placement grows — its sources' and its
 *  variants', and its world DAG's poses' — and how many rows they hold, what the poses are made
 *  at. */
export interface RecordDraws extends ModelDraws {
  readonly rowed: ModelMeshSource[]
  world?: WorldPoseRows
  rowsHeld: number
}

/** The variants a placement is shown in, by the source its file made that each stands in for: a
 *  source it wears none of shows it (`ModelMeshSource.shows`). */
export type ModelDress = ReadonlyMap<ModelMeshSource, ModelMeshSource>

/** The ranks of `model`'s association `link`, moved past the ranks before it. */
function moved(link: DrawRanks, offset: number): DrawRanks {
  const ranks: DrawRanks = { meshes: (link.meshes ?? 0) + offset, primitives: link.primitives }
  // Rows a partition's cells place are sized on the model's own link: read there, never copied.
  if (link.placements) Object.defineProperty(ranks, 'placements', { get: () => link.placements })
  return ranks
}

/** The draws of `record`, made once whatever the placements drawing it. */
function recordDraws(record: ModelRecord, ranks: WorldRanks): RecordDraws {
  const { metadata, scene } = record,
    links = scene.associations
  const offset = ranks.model(record, () => {
    // Past every rank its primitives and its meshes name: a mesh whose primitive the view has
    // not read yet keeps its rank from the next model's.
    let last = -1
    for (const { mesh } of metadata.primitives) last = Math.max(last, mesh)
    for (const link of links.values()) last = Math.max(last, link.meshes ?? -1)
    return last + 1
  })
  const all: DrawSource[] = [],
    rowed: ModelMeshSource[] = []
  for (const mesh of meshes(scene.source)) {
    const link = links.get(mesh)
    if (!link) all.push(drawSourceOf(mesh))
    else if (link.placements) all.push(drawSourceOf(mesh, moved(link, offset)))
    else {
      // A cloth's variants wear their surface on both faces, as its own does.
      const source = new ModelMeshSource(mesh, { ...moved(link, offset), twoSided: link.twoSided })
      all.push(source)
      rowed.push(source)
    }
  }
  let primitives: Primitive[] | undefined
  return {
    offset,
    get primitives() {
      if (primitives) return primitives
      const at = absoluteAddresses(record.base)
      return (primitives = metadata.primitives.map((primitive) => ({
        ...absolutePrimitive(primitive, at),
        mesh: primitive.mesh + offset,
      })))
    },
    draws: all,
    get variants() {
      return rowed.filter((source) => source.base)
    },
    rowed,
    rowsHeld: 1,
  }
}

/** The rows of `draws` a placement grows: its sources', and its world DAG's poses. */
const grownOf = (draws: RecordDraws) => [...draws.rowed, ...(draws.world ? [draws.world] : [])]

/** Gives `model` its row in its record's sources (`createWorldModels`'s `place`): the refusal by
 *  name when the session does not take the growth, nothing given. */
function placeRow(
  ranks: WorldRanks,
  held: WeakMap<ModelRecord, RecordDraws>,
  placed: WeakSet<LoadedModel>,
  model: LoadedModel,
  grow?: PlacementGrowth,
): string | undefined {
  if (placed.has(model)) return undefined
  const { record } = model
  let draws = held.get(record)
  if (!draws) held.set(record, (draws = recordDraws(record, ranks)))
  // A model's instances hold a run of rows, one per copy.
  const row = placementIndex(model),
    needed = row + placementRows(model),
    sources = grownOf(draws),
    froms = sources.map((source) => source.rows)
  const short = froms.some((rows) => rows.capacity < needed)
  const capacity = short ? grownLength(maxOf(froms.map((rows) => rows.capacity)), needed) : 0
  if (short && grow && !grow.growsInPlace(froms, capacity))
    return `the session grows no row for another placement of ${record.manifestUrl}`
  // A model's instances copying their model's one cell take its rows first: refused, nothing grew.
  const copied = isModelInstances(model)
    ? families.modelCopies.get()?.takeCellRows(model, grow)
    : undefined
  if (copied) return copied
  if (short) {
    for (const source of sources) {
      const from = source.rows
      if (from.capacity >= needed) continue
      source.rows = source.grown(capacity)
      grow?.growPlacements(from, source.rows)
    }
  }
  placed.add(model)
  draws.rowsHeld = Math.max(draws.rowsHeld, needed, maxOf(sources.map((s) => s.rows.capacity)))
  // Its partitions' scene hangs in this placement's world, which no node of theirs carries, each
  // core parent where this placement poses it; its rows draw the objects of this placement's
  // instance of the world DAG.
  const world = () => placedWorld(model),
    parent = (node: Object3D) => placedMatrix(model, node),
    objects = streamedObjects(model)
  for (const cells of modelPartitions(model)) cells.pose(world, row, parent, objects)
  return undefined
}

/** The placement a row write is for (`ModelMeshSource.write`): one object, filled by each and
 *  emptied after it. */
const NOTHING_HIDDEN: ReadonlySet<Object3D> = new Set()
const placing = { model: undefined as LoadedModel | undefined, hides: NOTHING_HIDDEN }

/** The rows of a placed `model` written from its graph (`createWorldModels`'s `pose`), a model's
 *  instances at the foliage's density `density`. */
function writePose(
  held: WeakMap<ModelRecord, RecordDraws>,
  model: LoadedModel,
  shown: boolean,
  dress: ModelDress | undefined,
  density: number,
  composes?: (draws: ModelDraws, row: number) => void,
): ModelDraws {
  const draws = held.get(model.record)!,
    row = placementIndex(model)
  // The graph's worlds are its own, brought up to date where they changed.
  updateTransformTree(Object3D._treeOf(model.record.scene.source))
  // A model's instances: every copy that may be drawn, its rows the CPU's (`modelInstanceRows.ts`).
  if (isModelInstances(model)) {
    const shows = (source: ModelMeshSource) => source.shows(dress)
    instanceRowsWriter(draws, model, shown, shows, density)(0, model.instanceMatrix.count - 1)
    return draws
  }
  const world = model.matrixWorld.elements,
    // A matrix is written only where no session exists to compose it: the pose it opens on.
    matrices = !composes
  composes?.(draws, row)
  // The nodes of its graph this placement hides — a hidden node of its own, and its subtree.
  const hides = (placing.hides = placementHides(model))
  placing.model = model
  // Each mesh in the one source it is dressed by: its file's, or the variant it wears; each row
  // posed, flagged and drawn as this placement holds it (`ModelMeshSource.write`).
  for (const source of draws.rowed)
    source.write(row, world, shown && source.shows(dress), matrices, placing)
  placing.model = undefined
  placing.hides = NOTHING_HIDDEN
  draws.world?.write(row, world, shown, matrices)
  // The rows its cells place are shown as these: parked by the cells' next frame while hidden.
  for (const cells of modelPartitions(model)) cells.show(shown, hides)
  return draws
}

/**
 * THE MODELS OF A WORLD AS WHAT THEY DRAW. A model's graph holds meshes; each is a source drawn at
 * rows of its own — one per placement of the model, the row the model's load was read for first
 * (`placeModel`) — or at the rows the cells of a partition place it by, as the model's loader gave
 * them —, never a node of a graph the session reads. The sources are made once per record, with its
 * ranks, whatever number of placements draw it and sessions open on it: a second placement adds a
 * row to each source, never a primitive, a page, an image or a buffer. `pose` brings the graph to a
 * placement's world and writes its rows, of the models built alone.
 */
export function createWorldModels(ranks: WorldRanks) {
  const held = new WeakMap<ModelRecord, RecordDraws>()
  /** The placements each record's sources hold a row for. */
  const placed = new WeakSet<LoadedModel>()
  /** The variants each placement is shown in (`dress`). */
  const dresses = new WeakMap<LoadedModel, ModelDress>()
  const copies = heldCopies()
  /** `model`'s record's draws, `model` placed. */
  const drawsOf = (model: LoadedModel) => {
    models.place(model)
    return held.get(model.record)!
  }
  const models = {
    /**
     * Gives `model` its row in its record's sources — its rank among the record's placements
     * (`placementIndex`), the model its record was read for row 0 —, the sources made with the
     * record's first placement. A row past their buffers grows them, and the world DAG's poses with
     * them, each new row parked, in place under `grow` — the session holding them
     * (`PlacementGrowth`), which adds one root per new row —; the refusal by name when it does not
     * take them, nothing given. A model's instances whose model is one cell take a row of each of
     * its nodes per copy beside, in the rows its cells place by (`modelInstanceCell.ts`, the
     * copies' family) — once that cell is read, which they wait for placed (`joinCells`).
     */
    place(model: LoadedModel, grow?: PlacementGrowth) {
      const refused = placeRow(ranks, held, placed, model, grow)
      if (!refused && isModelInstances(model)) copies.add(model)
      return refused
    },
    /** The foliage's density the copies that scale with it are drawn at (`heldCopies`). */
    get densityScale() {
      return copies.density
    },
    set densityScale(scale: number) {
      copies.density = scale
    },
    joinCells: copies.joinCells,
    /** `model` destroyed: its rows hidden, its world never read, its row no placement's; its
     *  record's draws, rows at its row written, or nothing for a model never placed. */
    unplace(model: LoadedModel) {
      const draws = held.get(model.record)
      if (!draws || !placed.delete(model)) return undefined
      copies.forget(model as ModelInstances)
      const row = placementIndex(model)
      // Its flags alone: no world is read, none written.
      if (isModelInstances(model)) parkInstanceRows(draws, model)
      else for (const source of grownOf(draws)) source.write(row, null, false, false)
      return draws as ModelDraws
    },
    drawsOf: drawsOf as (model: LoadedModel) => ModelDraws,
    /** `model`'s world roots: what the engine draws the world DAG from, one instance per placement
     *  of its record, each at its placement's world — the same holds for every placement. */
    rootsOf: (model: LoadedModel) => worldRootsOf(model, drawsOf(model)),
    ...writeMethods(held, placed, dresses, copies),
    ...dressMethods(held, dresses, drawsOf),
  }
  return models
}

/** The models' instances a world placed: those that wait for their model's one cell
 *  (`joinCells`), and every one, which a new foliage density writes again (`density`). */
function heldCopies() {
  const waiting = new Set<ModelInstances>(),
    all = new Set<ModelInstances>()
  let density = 1
  return {
    add(model: ModelInstances) {
      all.add(model)
      if (cellToRead(model.record)) waiting.add(model)
    },
    forget(model: ModelInstances) {
      all.delete(model)
      waiting.delete(model)
    },
    /** The foliage's density the copies that scale with it are drawn at, 1 at first
     *  (`world.foliage.foliageDensityScale`, `keptAtDensity`): written, each placed model's
     *  instances that scale with it is told every copy that may be drawn written again
     *  (`SceneLink.instances`). Cost: nothing while none scales with it. */
    get density() {
      return density
    },
    set density(scale: number) {
      if (scale === density) return
      density = scale
      for (const model of all)
        if (model.enableDensityScaling && model.count > 0)
          model._link?.instances?.(model, 0, model.count - 1)
    },
    /**
     * Each model's instances placed while their model's one cell was still to read, that cell read
     * since: its rows taken under `grow` — in place, the session reading them — and `joined(model)`
     * told, which writes them; or `joined(model, why)` told why none is drawn: the session grows
     * none, the model streams by cells, its cell did not read. Cost: nothing while none waits.
     */
    joinCells(grow: PlacementGrowth, joined: (model: ModelInstances, why?: string) => void) {
      for (const model of waiting) {
        if (cellToRead(model.record)) continue
        waiting.delete(model)
        const why = copiesRefused(model.record)
        joined(model, why ?? families.modelCopies.get()?.takeCellRows(model, grow))
      }
    },
  }
}

/** How a world's models write their rows (`createWorldModels`): a placement's pose, and a model's
 *  instances' copies, at the foliage's density `copies` holds. */
function writeMethods(
  held: WeakMap<ModelRecord, RecordDraws>,
  placed: WeakSet<LoadedModel>,
  dresses: WeakMap<LoadedModel, ModelDress>,
  copies: { readonly density: number },
) {
  return {
    /** `model`'s graph brought up to date, and its rows — its placement's in each source — written
     *  from it, shown as `shown` says and none its placement hides (`placementHides`); cost: the
     *  meshes it draws, once for each move of the model or of one of its nodes, and the nodes it
     *  built and a walk of its graph once one of those nodes was shown or hidden. `composes`,
     *  asked once the graph is current, links the rows to the session's composition: then no
     *  matrix is written, the composition gives it where it is read. Without it, no session
     *  exists to compose them: the rows are written as the pose the session opens on. */
    pose(
      model: LoadedModel,
      shown: boolean,
      composes?: (draws: ModelDraws, row: number) => void,
    ): ModelDraws | undefined {
      if (!placed.has(model)) return undefined
      return writePose(held, model, shown, dresses.get(model), copies.density, composes)
    },
    /** The writer of `model`'s copies shown as `shown` says, linked into `links` when given, and
     *  its record's draws (`modelInstanceRows.ts`); nothing for one never placed. */
    copies: (model: ModelInstances, shown: boolean, links?: PlacementLink[]) =>
      placed.has(model)
        ? copiesWriter(held, dresses, model, shown, copies.density, links)
        : undefined,
  }
}

/** The writer of `model`'s copies, a placed model's instances, from its graph brought up to date,
 *  each in the source its dress shows it in (`WorldModels.copies`): made once a frame whatever the
 *  runs it writes, `write(from, to)` the last copy written. */
function copiesWriter(
  held: WeakMap<ModelRecord, RecordDraws>,
  dresses: WeakMap<LoadedModel, ModelDress>,
  model: ModelInstances,
  shown: boolean,
  density: number,
  links?: PlacementLink[],
) {
  const draws = held.get(model.record)!,
    dress = dresses.get(model)
  updateTransformTree(Object3D._treeOf(model.record.scene.source))
  const shows = (source: ModelMeshSource) => source.shows(dress)
  return {
    draws: draws as ModelDraws,
    write: instanceRowsWriter(draws, model, shown, shows, density, links),
  }
}

/** `model`'s world roots, each drawn at the rows of `draws`, its record's (`WorldModels.rootsOf`). */
function worldRootsOf(model: LoadedModel, draws: RecordDraws) {
  const roots = modelWorldRoots(model)
  // The world DAG of a model is drawn at each placement's world: a row each, written with its
  // meshes', as many as its sources hold.
  if (roots.some((hold) => hold.dag) && !draws.world)
    draws.world = new WorldPoseRows(draws.rowsHeld)
  for (const hold of roots) hold.drawnAs({ pose: draws.world })
  return roots
}

/** How a world's models dress a placement in another material (`createWorldModels`): the
 *  variants of a record's sources, and the ones each placement is shown in (`dresses`). */
function dressMethods(
  held: WeakMap<ModelRecord, RecordDraws>,
  dresses: WeakMap<LoadedModel, ModelDress>,
  drawsOf: (model: LoadedModel) => RecordDraws,
) {
  return {
    /** The sources `model`'s file made its record of, those a placement dresses (`variant`). */
    bases: (model: LoadedModel) => drawsOf(model).rowed.filter((source) => !source.base),
    /** The variant of `base`, a source of `model`'s record, that wears `surface`, kept under `key`:
     *  made the first time with as many rows as the record's sources, every one parked, and listed
     *  with them (`ModelDraws.variants`) — a row a placement grows grows it too. */
    variant(model: LoadedModel, base: ModelMeshSource, key: object, surface: PageSurface) {
      const made = base.variant(key, surface)
      if (made.made) drawsOf(model).rowed.push(made.source)
      return made
    },
    /** `model` is shown in the variants of `dress` in place of the sources they stand in for, in
     *  its record's own sources where it names none, from its rows' next write. */
    dress(model: LoadedModel, dress: ModelDress | undefined) {
      if (dress?.size) dresses.set(model, dress)
      else dresses.delete(model)
    },
    /** `variant`, which no placement in the scene wears any more, leaves `record`'s sources: a
     *  session opened since draws without it, and a placement still dressed in it is shown in
     *  the source it stood in for (`ModelMeshSource.shows`). */
    drop(record: ModelRecord, variant: ModelMeshSource) {
      const rowed = held.get(record)?.rowed ?? []
      const at = rowed.indexOf(variant)
      if (at >= 0) rowed.splice(at, 1)
      variant.leave()
    },
  }
}

/** The models of a world (`createWorldModels`). */
export type WorldModels = ReturnType<typeof createWorldModels>
