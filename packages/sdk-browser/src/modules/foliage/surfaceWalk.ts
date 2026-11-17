import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { hangsUnder } from '../../../../sdk-core/src/world/object/hangsUnder.ts'
import { copyMatrix4, multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import type { Model } from '../../physics/tiles/engine.ts'
import type { ModelCollides } from '../../session/world/models/loadedModel.ts'
import { ModelInstances } from '../../session/world/models/modelInstances.ts'
import { isHelper } from '../../session/world/helperMark.ts'
import { heldSurface, type HeldSurface } from './modelSurface.ts'
import { eachCopy, type Meets } from './copyIndex.ts'
import type { SurfaceOverlap, SurfaceQueryOptions } from './surfaceQueries.ts'
import type { BoxQuery, RayQuery } from './surfaceInputs.ts'

/**
 * THE WALK BOTH QUERIES OF THE SURFACES MAKE (`surfaceQueries.ts`, `surfaceOverlap.ts`): the models
 * a query tests, one at a time, and the worlds each stands at — its own, or each copy of a model's
 * instances that the query's shape meets —, handed to the query's own functions. Nothing is made a
 * query, a model, a world or a copy: the world's record of its queries is written over
 * (`SurfaceWalk`), handed down to the visit of each model by `forEach`'s `this` and to each copy's
 * by its own visit (`metCopy`), the functions made once a module.
 */

/** The models a query walks: a world's set of them, or a list — walked by `forEach`, which makes no
 *  iterator, its `this` the world's record of the query. */
export type Models = {
  forEach(visit: (this: SurfaceWalk, model: Model) => void, walk: SurfaceWalk): void
}

/** What of a query's options picks the models it tests. */
type Picks = Pick<SurfaceQueryOptions, 'objects' | 'skip' | 'helpers'>

/** Whether `node` or a node above it is one of `list` (`hangsUnder`): an indexed walk, which makes
 *  nothing per query. */
function under(node: Object3D, list: readonly Object3D[]) {
  for (let k = 0; k < list.length; k++) if (hangsUnder(node, list[k]!)) return true
  return false
}

/** Whether `node` and every node above it is shown. */
function shown(node: Object3D) {
  for (let at: Object3D | null = node; at; at = at.parent) if (!at.visible) return false
  return true
}

/** Whether `node` or a node above it is the root of a helper mark (`markHelper`). */
function helperAbove(node: Object3D) {
  for (let at: Object3D | null = node; at; at = at.parent) if (isHelper(at)) return true
  return false
}

/** A model a query tests (`testOne`): its surface held, and what of it collides. */
type Tested = { model: Model; held: HeldSurface; collides: ModelCollides | null }

/** What a query does at a world of the model tested: `index` the copy (`OWN` none), `back` the
 *  inverse of the world, `placed` the world; `true` ends the walk. */
type Visit = (walk: SurfaceWalk, index: number, back: Float64Array, placed: Float64Array) => boolean

/** The ray under way (`raycastNow`) and its best hit: the model and the copy hit (`OWN` none), the
 *  surface, its tile and its slot. */
type RayBest = {
  ray: RayQuery | undefined
  model: Model | undefined
  index: number
  held: HeldSurface | undefined
  tile: number
  slot: number
}

/** The box under way (`overlapNow`) and the first triangle it met. */
type BoxAsked = { query: BoxQuery | undefined; found: SurfaceOverlap | null }

/**
 * A world's record of its queries of the surfaces (`world.raycastNow`, `world.overlapNow`), made
 * once a world (`surfaceWalk`, `../session/world/sceneMethods.ts`) and written over at each query —
 * one at a time: a query's walk calls no page code that could ask another —: the model tested now
 * (`tested`, `testOne`), the visit of its copies' walk (`visit`, `eachWorld`), which the record's
 * own visit of a copy calls (`metCopy`), and what its ray or its box found (`best`, `asked`). Each
 * query lets go of what it held in its `finally`: nothing of a world is held past the query.
 */
export interface SurfaceWalk {
  readonly tested: Tested
  visit: Visit
  readonly metCopy: (index: number) => boolean
  readonly best: RayBest
  readonly asked: BoxAsked
}

/** A world's record of its queries (`SurfaceWalk`), holding nothing. */
export function surfaceWalk(): SurfaceWalk {
  const walk: SurfaceWalk = {
    tested: { model: undefined as never, held: undefined as never, collides: null },
    visit: () => false,
    // Whether copy `index` of the model tested stands at a world of volume, and its visit ends the
    // walk.
    metCopy: (index) =>
      worldOf(walk.tested.model, index) && walk.visit(walk, index, inverse, world),
    best: { ray: undefined, model: undefined, index: OWN, held: undefined, tile: -1, slot: -1 },
    asked: { query: undefined, found: null },
  }
  return walk
}

/**
 * Whether a query of `options` tests `model`, made `walk.tested` then: shown, among `objects` when
 * named, none `skip` names nor a helper mark unless asked (`helpers`, as `world.raycast` passes
 * them), its surface read (`model.surface()`) and holding a triangle. A model that collides with
 * nothing (`collision` false) is passed by, as the physics holds no body of it — but not a model's
 * instances, which are what they are whatever a flag says: decoration to the physics, they are the
 * surface a foliage brush places and erases by. A tile whose node the physics does not hold
 * (`_collides`: set aside by `setNodeCollision`, or no placed cell drawing it) is passed by, as the
 * physics' queries pass it.
 */
export function testOne(walk: SurfaceWalk, model: Model, options: Picks) {
  if (!shown(model)) return false
  if (model.collision === false && !(model instanceof ModelInstances)) return false
  if (options.objects && !under(model, options.objects)) return false
  if (options.skip && under(model, options.skip)) return false
  if (!options.helpers && helperAbove(model)) return false
  const held = heldSurface(model)
  if (!held?.tiles.length) return false
  const { tested } = walk
  tested.model = model
  tested.held = held
  tested.collides = model._collides?.() ?? null
  return true
}

/** `walk` let go of the model its query tested last: none held past the query. */
export function forgetTested(walk: SurfaceWalk) {
  const { tested } = walk
  tested.model = undefined as never
  tested.held = undefined as never
  tested.collides = null
}

/** Scratch: a copy's matrix, a world of a model, and the inverse of an object's own world. */
const copy = new Float64Array(16),
  world = new Float64Array(16),
  own = new Float64Array(16)
/** The inverse of the world `worldOf` made last, read before its next call. */
export const inverse = new Float64Array(16)

/** The rank of no copy: a model's own world. */
export const OWN = -1

/** `out` made the inverse of `m`; false for a matrix of no volume — a scale of 0, the way a copy is
 *  hidden, or one so small that no double holds its volume (under about 1e-108 a side, the
 *  determinant goes to 0) — or not finite, which meets nothing: its inverse would bring every point
 *  to one. The inverse tells it — all zeros for no volume (`invertMatrix4`), a number not finite
 *  past the doubles —, no determinant handed back from a call. */
function inverted(out: Float64Array, m: ArrayLike<number>) {
  invertMatrix4(out, m)
  let some = false
  for (let k = 0; k < 16; k++) {
    if (!Number.isFinite(out[k])) return false
    if (out[k] !== 0) some = true
  }
  return some
}

/** `world` made `model`'s — copy `index`'s for a model's instances, the object's world times its
 *  matrix; its own for `OWN` —, and `inverse` its inverse; false for a world of no volume
 *  (`inverted`). */
export function worldOf(model: Model, index: number) {
  const placed = model.matrixWorld.elements
  if (index === OWN) world.set(placed)
  else {
    copyMatrix4(copy, (model as ModelInstances).instanceMatrix.array, 0, 16 * index)
    multiplyMatrix4(world, placed, copy)
  }
  return inverted(inverse, world)
}

/**
 * Each world the model `walk` tests stands at with a volume, `visit(walk, index, back, placed)`
 * until it answers `true`: a model's own, `index` `OWN`; a model's instances' at each copy drawn
 * whose box `meets` the query's shape (`eachCopy`, `copyIndex.ts`, by the record's own visit of a
 * copy, `metCopy`), that shape taken first into the object's own frame by `into`, with that
 * frame's inverse. An object of no volume holds no copy a query meets. `into`, `meets` and `visit`
 * are a query's own functions, made once: a walk makes none.
 */
export function eachWorld(
  walk: SurfaceWalk,
  into: (walk: SurfaceWalk, back: Float64Array) => void,
  meets: Meets,
  visit: Visit,
) {
  const { model, held } = walk.tested
  if (!(model instanceof ModelInstances)) {
    if (worldOf(model, OWN)) visit(walk, OWN, inverse, world)
    return
  }
  if (!inverted(own, model.matrixWorld.elements)) return
  into(walk, own)
  walk.visit = visit
  eachCopy(model, held.box, meets, walk.metCopy)
}
