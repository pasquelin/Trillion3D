import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import { collisionBytesOf, type PhysicsBudget } from '../../../../sdk-core/src/physics/options.ts'
import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { hangsUnder } from '../../../../sdk-core/src/world/object/hangsUnder.ts'
import type { createPhysicsBodies } from '../bodies/bodies.ts'
import { createModelBodies } from '../modelBodies.ts'
import { SharedShapes } from '../sharedShapes.ts'
import { createResidentTiles } from './tileResident.ts'
import { TileSchedule } from './tileSchedule.ts'
import { cookedPhysics } from '../cooked/cookedReads.ts'
import { isModel, locate, placedOf, tilePose, type Model, type Placed } from './tilePlace.ts'
import { ABANDONED } from '../../../../sdk-core/src/runtime/abandoned.ts'

/** An open model's opening: its tiles, empty until its file lands, and the abort its leaving lets
 *  go of its file's read by — one back while it was on its way lands once, the later. */
/** A compiled model read: its tiles placed, what ends its read, and whether it was compiled with no
 *  cook, and collides nowhere. */
type TileOpening = { placed: Placed[]; abort: AbortController; empty?: boolean }

/** The parts the tiles are streamed with: the shared shapes, the bodies the nodes declare, the
 *  resident tiles and their schedule. */
function createTileParts(
  writer: CommandWriter,
  bodies: ReturnType<typeof createPhysicsBodies>,
  invalidate: () => void,
  failed: (error: EngineError) => void,
) {
  const shapes = new SharedShapes({ writer, ledger: bodies.ledger, failed })
  const declared = createModelBodies({ writer, bodies, shapes, invalidate, failed })
  const resident = createResidentTiles(writer, bodies, shapes)
  const schedule = new TileSchedule({ bodies, declared, shapes, resident, invalidate, failed })
  // A body no tile holds takes the farthest tiles' slots and bytes when none are left for it.
  bodies.ledger.onFull({
    get bodies() {
      return resident.held.bodies
    },
    get bytes() {
      return shapes.bytes
    },
    evictFarthest: () => schedule.evictFarthest(),
    letGoFarthest: (bytes) => schedule.letGoFarthest(bytes),
  })
  return { shapes, declared, resident, schedule }
}
type TileParts = ReturnType<typeof createTileParts>

/** Opens a model: its cooked file read, its tiles placed and its bodies declared once it lands. */
function openModel(
  parts: TileParts,
  model: Model,
  invalidate: () => void,
  failed: (error: EngineError) => void,
) {
  const opening: TileOpening = { placed: [], abort: new AbortController() }
  const { signal } = opening.abort
  cookedPhysics(model, signal)
    .then((cooked) => {
      // A model compiled before the cook collides nowhere.
      if ('absent' in cooked) opening.empty = true
      if ('absent' in cooked || signal.aborted) return
      opening.placed = placedOf(model, cooked, parts.shapes)
      parts.declared.open(model, cooked, signal)
      invalidate()
    })
    // A read its model let go of by leaving is no failure.
    .catch((error) => signal.aborted || failed(error as EngineError))
  return opening
}

/** Whether one of `models` collides, or may: one not read yet is not known. */
function mayCollide(models: Map<Model, TileOpening>) {
  for (const { empty } of models.values()) if (!empty) return true
  return false
}

/** Finds the compiled models under `root`, forgetting the gone (`drop`) and opening the new ones
 *  (`open`): a model that collides with nothing (`collision` false) is none of them. The new ones
 *  are read among `arrived`, the nodes that came into the scene since the last scan, or a model
 *  whose `collision` changed; every node of the scene where it is none. */
function scanModels(
  parts: TileParts,
  models: Map<Model, TileOpening>,
  root: Object3D,
  arrived: readonly Object3D[] | undefined,
  edit: { open: (model: Model) => void; drop: (model: Model, opening: TileOpening) => void },
) {
  const opened = models.size
  for (const [model, opening] of models)
    if (model.collision === false || !hangsUnder(model, root)) {
      edit.drop(model, opening)
      models.delete(model)
    }
  // A model gone: no list names its placements any more.
  if (models.size < opened) parts.schedule.trim()
  const open = (node: Object3D) => {
    if (isModel(node) && node.collision !== false && !models.has(node)) edit.open(node)
  }
  if (!arrived) root.traverse(open)
  else for (const node of arrived) if (hangsUnder(node, root)) open(node)
  parts.shapes.settle()
}

/** Makes the bodies of the nodes the cells placed draw, and lets go of those whose cells left;
 *  carries the bodies a dynamic one holds (`../bodies/carriedBodies.ts`), then brings the
 *  resident tiles in line with what is wanted (`tileSchedule.ts`) — those of the nodes the
 *  placed cells draw alone — within what the static meshes and the other bodies leave them. */
function updateTiles(
  held: {
    parts: TileParts
    models: Map<Model, TileOpening>
    bodies: ReturnType<typeof createPhysicsBodies>
    budget: PhysicsBudget
    share: number
  },
  eye: ArrayLike<number>,
  range: number,
) {
  const { parts, models, bodies, budget, share } = held
  const { shapes, declared, resident, schedule } = parts
  // The bodies of the nodes a cell draws live with it (`ModelBodies.stream`).
  for (const model of models.keys()) declared.stream(model)
  declared.carry()
  schedule.want(models, eye, range)
  const count = bodies.count,
    bodiesHeld = resident.held.bodies
  schedule.admit(
    share - count.collisionBytes + shapes.bytes,
    budget.bodies - count.bodies + bodiesHeld,
  )
  schedule.start()
}

/** The resident bodies of `placed` teleported where their model puts them now. */
function teleportPlaced(writer: CommandWriter, placed: readonly Placed[]) {
  for (let i = 0; i < placed.length; i++) {
    const p = placed[i]
    locate(p)
    if (p.id < 0) continue
    const { position, quaternion } = tilePose(p.model, p.instance)
    writer.teleport(p.id & BODY_INDEX, position, quaternion)
  }
}

/**
 * The cooked collision of the compiled models in a scene (`physics.json`), streamed into the
 * simulation within the static collision's share of `budget.memoryBytes` (`collisionBytesOf`) and
 * the bodies `budget.bodies` leaves, the farthest tile bodies leaving for a body that needs a slot:
 * tiles load around every moving body first, then around the eye up to the active range — the
 * camera's draw distance, the scene's own —, nearest first, and leave once no longer wanted. A
 * scene is never refused for its size: a tile that does not fit waits, the farther ones leaving
 * for it. A tile is restored from the module's binary state, never rebuilt; so are the bodies its
 * nodes declare (`../cooked/cookedBodies.ts`), made as it opens. A node a cell draws has its
 * tiles and its bodies with that cell alone: they come into being as it is placed and go as it
 * leaves; those of a node the core draws, as before.
 *
 * A tile is one shape for the session (`../sharedShapes.ts`), however many placements and models
 * place it. With U tiles of b bytes wanted by P placements (P ≫ U for a prop repeated over a
 * world): U reads fetching U · b bytes, U shapes restored, and U · b bytes of the share held beside
 * P static bodies, each its own pose and scale on its tile's shape, built `BUILDS` an update
 * (`tileSchedule.ts`). A tile placed 1,000 times is read and restored once; a placement whose tile
 * is resident gets its body with no read.
 */
export function createTileStreamer(
  writer: CommandWriter,
  budget: PhysicsBudget,
  bodies: ReturnType<typeof createPhysicsBodies>,
  invalidate: () => void,
  failed: (error: EngineError) => void,
) {
  const models = new Map<Model, TileOpening>()
  // The static collision's shares: of the memory, and of the bodies, the others keeping the rest.
  const share = collisionBytesOf(budget)
  const parts = createTileParts(writer, bodies, invalidate, failed)
  const { shapes, declared, resident, schedule } = parts
  const held = { parts, models, bodies, budget, share }
  const open = (model: Model) => models.set(model, openModel(parts, model, invalidate, failed))
  /** Everything `model` holds out: its tiles, their shapes let go of, and its declared bodies. */
  const drop = (model: Model, { placed, abort }: TileOpening) => {
    abort.abort(ABANDONED)
    placed.forEach(resident.remove)
    declared.forget(model)
  }
  return {
    /** Finds the compiled models under `root`, opening the new ones — among `arrived`, the nodes
     *  that came into it since the last scan, where it is given — and forgetting the gone. */
    scan: (root: Object3D, arrived?: readonly Object3D[]) =>
      scanModels(parts, models, root, arrived, { open, drop }),
    collides: () => mayCollide(models),
    update(eye: ArrayLike<number>, range: number) {
      if (models.size) updateTiles(held, eye, range)
    },
    /** The model a tile body's or a cooked body's engine id belongs to, or `null`. */
    modelOf: bodies.slots.modelOf,
    /** The worker refused body `id`: a cooked body, or the placement of a tile, leaves alone
     *  until its model opens again — a tile leaves whole only by a 4xx on its read. */
    refused(id: number) {
      const owner = bodies.slots.of(id)
      if (owner && 'tile' in owner) resident.remove(owner.tile)
      else if (owner) declared.refused(owner)
      shapes.settle()
    },
    /** The glTF material of a tile body's triangles, `-1` for none or for another body. */
    materialOf(id: number) {
      const owner = bodies.slots.of(id)
      return owner && 'tile' in owner ? owner.tile.material : -1
    },
    /** A node the page moved (`createNodeFollower`): a model's resident tiles and cooked bodies follow. */
    moved(node: Object3D) {
      if (!isModel(node)) return
      declared.moved(node)
      const opening = models.get(node)
      if (opening) teleportPlaced(writer, opening.placed)
    },
    /** Every tile and cooked body out (physics turned off). */
    clear() {
      models.forEach((opening, model) => drop(model, opening))
      models.clear()
      schedule.trim()
      shapes.settle()
    },
  }
}
