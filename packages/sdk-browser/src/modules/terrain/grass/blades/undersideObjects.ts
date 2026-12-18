import { boxFromPoints } from '../../../../../../math/src/geometry/box.ts'
import { copyMatrix4, multiplyMatrix4 } from '../../../../../../math/src/matrix/matrix4.ts'
import { alphaModeOf } from '../../../../../../sdk-core/src/contracts/material.ts'
import type { GrassUnder } from '../../../../../../sdk-core/src/contracts/objectAbi.ts'
import { readPoints } from '../../../../../../sdk-core/src/world/geometry/bounds.ts'
import { drawnGroups } from '../../../../../../sdk-core/src/world/geometry/corners.ts'
import type { Geometry } from '../../../../../../sdk-core/src/world/geometry/geometry.ts'
import { isInternal } from '../../../../../../sdk-core/src/world/object/internalNode.ts'
import type { Mesh } from '../../../../../../sdk-core/src/world/object/mesh.ts'
import { bodyTurns, Object3D } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import {
  contentWrites,
  contentsWrittenSince,
  nodeWrites,
  nodesWrittenSince,
} from '../../../../../../sdk-core/src/scene/core/nodeEdits.ts'
import {
  nodesMovedSince,
  worldMoves,
} from '../../../../../../sdk-core/src/world/transform/update.ts'
import { visitSubtreeAndLeaves } from '../../../../../../sdk-core/src/world/transform/links.ts'
import { NODE_ALIVE } from '../../../../../../sdk-core/src/world/transform/nodeFlags.ts'
import type { TransformTree } from '../../../../../../sdk-core/src/world/transform/transformTree.ts'
import { RevisedSet } from '../../../../../../sdk-core/src/runtime/revisedSet.ts'
import { offsetSwitchesOf } from '../../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { cutOffError, refusedStatus } from '../../../../geometry/cluster/checked.ts'
import { carriedByMovingBody } from '../../../../geometry/rows/page/offsetRow.ts'
import { families } from '../../../../session/host/families.ts'
import { isHelper } from '../../../../session/world/helperMark.ts'
import { settingsOf } from '../../../../session/world/models/copyDensity.ts'
import type { LoadedModel } from '../../../../session/world/models/loadedModel.ts'
import type { ModelInstances } from '../../../../session/world/models/modelInstances.ts'
import { foliageDrawnIn, foliageTurnsIn } from '../../../foliage/world/engine.ts'
import { meshes } from '../../../../scene/meshes.ts'
import { tableRankOf } from '../../../../scene/host/prepared/materials.ts'
import type { UndersideSet } from './underside.ts'
import type { UndersideShape } from './undersideRaster.ts'

/**
 * THE OBJECTS OF A WORLD THAT CLEAR ITS GRASS, as the blades' undersides read them
 * (`underside.ts`), at their world, in two sets: the objects that clear in auto too, for the grass
 * that clears under objects (`clearUnderObjects`), and those set `clear` alone, for the grass that
 * does not. An object is
 *  - a compiled model of the world's scene — a placement, or each copy of its instances it draws —,
 *    by its collision surface (`model.surface()`, read once a model the first time it is asked);
 *  - or a page's mesh (`object.mesh`, `object.instanced`), by the triangles it draws: its
 *    geometry's positions and the corners it draws, read once a geometry's `version` — the
 *    positions themselves where they are a plain list, never copied at an image.
 *
 * An object clears by its `grassUnder` (`auto` by default):
 *  - `clear` always, whatever it is;
 *  - `keep` never;
 *  - `auto` where it is fixed and opaque. Fixed: its `mobility` is not `movable` — what a page says
 *    of an object it moves often, as for its shadows —, no node from it up holds a dynamic, a
 *    kinematic nor a soft body — the physics moves it —, and a mesh's geometry is not `dynamic`; a
 *    node of a model drawn through a skin holds no collision surface, and a mesh bent by a skin, a
 *    morph or the waves is not drawn where its geometry lies, so neither clears anything. Opaque:
 *    every surface it wears, its file's or the page's (`setMaterial`, a mesh's `material`), is drawn
 *    opaque — none blended, none cut out.
 * Hidden objects, those under a hidden node, the engine's own nodes (`markInternal`, a grass's
 * copies) and the helpers clear nothing; nor do the copies an object does not draw: those past its
 * `count`, a placement hidden (`setVisibleAt`), a model's copies its world's foliage density leaves
 * out (`enableDensityScaling`, by the rule its rows are written by: `keptCopies`). A copy past its
 * `maxDrawDistance` clears all the same: the sets are the world's, shared by every view of it
 * whatever its eye, and a cut by the eye's distance would draw the maps again as it moves — a hole
 * flickering in and out at that distance —, where an object past its draw distance is far enough
 * for the patch it clears to be a few pixels.
 *
 * A model clears nothing while the foliage module of its world is off — each placement by its own
 * world's word, read at each image —, nor where its surface is refused: compiled with no cook, a
 * read that failed. A refused surface is asked again at once as its placement's world's module
 * turns on, and a new record of its model is asked; else, for a refusal that may pass — the
 * network, the cache, the module stopped during the read —, after an image, then twice as many
 * each time it is refused again, up to `RETRY_MOST` images; never while the module is off, nor by
 * time for a refusal that lasts — a compile of no cook or of a cook that does not read, a file at
 * an address cut off (`lasting`).
 *
 * An object is looked at in O(1) — its world's version, its switches' revision, the count of
 * every node's body turned moving or still (`bodyTurns`, which no other write moves: then whether
 * one carries it walked up again), its copies' version, count, visibility and density, its
 * surface's arrival, a model's dress's version (`_dressVersion`: a slot dressed, or a material it
 * wears written, as its world hears them), a mesh's geometry and each material it wears and their
 * versions —, nothing made: an object that changed gets a new shape (a shape is never changed), and
 * the sets a new revision; the maps then draw only about what changed. A material made see-through
 * or opaque on an object that does not move is so read at the next image.
 *
 * Which objects are looked at: every one where the lists are not those of the last image, or no
 * longer hold the same objects — a list that counts its changes (`RevisedSet`, the world's) tells
 * it in O(1), any other is walked at each image —, where a body turned, or the foliage module of
 * their world turned; else those the engine's journals name since, and no other: a node whose
 * world matrix was recalculated (`nodesMovedSince`), whose content was written
 * (`contentsWrittenSince`: a geometry or a material replaced or written as its world hears them,
 * its copies written, shown, hidden or counted, a dress, a seed), and each node under one whose
 * field no pose hook hears was written (`nodesWrittenSince`: shown or hidden, hung elsewhere,
 * marked the engine's own or a helper, a switch, destroyed) — the whole walk once a journal no
 * longer holds what was not read. An object whose changes no journal names is looked at at each
 * image (`unsettled`): one out of a world, whose geometry and materials are heard by none; one whose
 * `matrix` was handed out (`_posePulled`), whose storage of its own only a read takes in; a mesh
 * wearing a list of materials, a member of which may be replaced in place; copies that follow the
 * world's density; a model whose surface is on its way or refused for a time. An image where
 * nothing moved costs O(1) then, as many objects as it looks at else.
 */
export interface UndersideObjects {
  /** The objects that clear in auto too: what a grass that clears under objects reads. */
  readonly auto: UndersideSet
  /** The objects set `clear` alone: what a grass that does not reads. */
  readonly clear: UndersideSet
  /** The sets brought level with `models`, the world's scene's models at this image, and `meshes`,
   *  the page's meshes it draws: whether either changed. */
  update(models: Iterable<LoadedModel>, meshes?: Iterable<Mesh>): boolean
}

/** A model's copies, as a model's instances and an instanced mesh hold them: their matrices and
 *  how many are drawn. */
type Copies = {
  readonly instanceMatrix: { readonly array: ArrayLike<number>; readonly version: number }
  readonly count: number
}

/** Which kind of object an entry is of: a model, or a page's mesh. */
const MODEL = 0,
  MESH = 1

/** What an object clears with: none, `clear`, or `auto` (fixed and opaque, in auto). */
const NONE = 0,
  CLEAR = 1,
  AUTO = 2

/** What an object is read at, the values its shape was made at: the count of every node's body
 *  turned (`bodies`, `bodyTurns`) and whether a body that moves carries it then (`carried`); its copies' version,
 *  count, visibility (`hides`), density (`scale`) and seed; for a model its dress's version (`worn`);
 *  for a mesh its geometry (`source`) and its version (`form`), each material it wears (`materials`)
 *  and the sum of their versions (`worn`), which any write moves. */
type Entry = {
  /** The node it is of, whether a model or a mesh (`MODEL`, `MESH`), and its slot of the page's
   *  tree (`Object3D.index`), -1 for none: what the journals name it by. */
  node: Object3D
  kind: number
  slot: number
  /** Whether it is looked at at each image (`unsettled`). */
  loose: boolean
  seen: number
  world: number
  switches: number
  bodies: number
  carried: boolean
  copies: number
  count: number
  hides: number
  scale: number
  seed: number
  shown: boolean
  /** The count of turns of its world's foliage module (`foliageTurnsIn`) when a model's surface
   *  was last asked for it (`surfaceOf`): another, a turn since, while it was hidden or between two
   *  images. */
  turns?: number
  surface: Triangles | null
  source: object | null
  form: number
  materials: unknown[]
  worn: number
  mode: number
  shape: UndersideShape | null
}

/** Triangles as an object clears with them, in its own frame, and their box. */
type Triangles = {
  surface: { positions: ArrayLike<number>; indices: ArrayLike<number> }
  box: Float64Array
}

/** A model's surface as read, by its record, shared by every placement of it — of any world —:
 *  `held`, its triangles, and how many objects' entries clear by them (`users`: let go as none does
 *  more — the foliage module stopped in each world that drew them, their placements hidden, kept
 *  or gone —, as the module lets go of its own, `releaseSurface`); `asked`, on its way; `refused` at image `at`, asked again once `wait`
 *  images passed (`Infinity` for a refusal that lasts). What the foliage module of a placement's
 *  world says is read of that placement alone, at each image (`surfaceOf`): no world's word held. */
type Read =
  | Held
  | { readonly kind: 'asked' }
  | { readonly kind: 'refused'; readonly at: number; readonly wait: number }
type Held = Triangles & { readonly kind: 'held'; readonly record: object; users: number }
const reads = new WeakMap<object, Read>()

/** An entry clears by `read` from now on: a model's surface held counts it. */
function take(read: Triangles | null) {
  const held = read as Partial<Held> | null
  if (held?.kind === 'held') held.users!++
}

/** An entry clears by `read` no more: a model's surface none clears by is let go, read again by the
 *  next placement that asks it. */
function letGo(read: Triangles | null) {
  const held = read as Held | null
  if (held?.kind !== 'held' || --held.users > 0) return
  if (reads.get(held.record) === held) reads.delete(held.record)
}
const ASKED: Read = { kind: 'asked' }

/** Images a surface refused for a cause that may pass waits before it is asked again, the first
 *  time and at most: doubled at each refusal between. */
const RETRY_FIRST = 1,
  RETRY_MOST = 2048
/** The images of every world's grass, counted (`update`): what a refusal waits by. */
let tick = 0

/** The surface `model`'s record holds (`model.surface()`), `runs` whether the foliage module of
 *  `model`'s world runs, `turned` whether it turned since this placement last asked: none while it
 *  is off, nor asked — none clears then —; none until it lands; a refused one asked again at once
 *  as the module turned, else as `Read` says. */
function surfaceOf(model: LoadedModel, runs: boolean, turned: boolean) {
  if (!runs) return undefined
  const read = reads.get(model.record)
  if (read === undefined) ask(model, RETRY_FIRST)
  else if (read.kind === 'held') return read
  else if (read.kind === 'refused') {
    if (turned) ask(model, RETRY_FIRST)
    else if (tick - read.at >= read.wait) ask(model, Math.min(2 * read.wait, RETRY_MOST))
  }
  return undefined
}

/** Whether `model`'s surface is refused whatever the wait (`lasting`): asked again only as its
 *  world's foliage module turns. */
function refusedForGood(model: LoadedModel) {
  const read = reads.get(model.record)
  return read?.kind === 'refused' && read.wait === Infinity
}

/** `model`'s surface asked, kept by its record as it lands, or refused to be asked again after
 *  `wait` images. Apart from `surfaceOf`: the closures it makes would make a context at each of
 *  its calls. */
function ask(model: LoadedModel, wait: number) {
  const record = model.record
  reads.set(record, ASKED)
  model.surface().then(
    (surface) =>
      reads.set(record, {
        kind: 'held',
        surface,
        box: boxOf(surface.positions),
        record,
        users: 0,
      }),
    (error: unknown) =>
      reads.set(record, { kind: 'refused', at: tick, wait: lasting(error) ? Infinity : wait }),
  )
}

/** The statuses of a file's refusal that may pass: a grant renewed (401), a signed address made
 *  again (403), a file put back (404). */
const PASSING_4XX = new Set([401, 403, 404])

/** Whether a surface refused with `error` is refused again whatever the wait: its model's compile
 *  holds no cook, or a cook that does not read (`details.lasting`), a file of it is at an address
 *  cut off for the session (`cutOffError`: CORS, a blocker, the page's policy), or refused with a
 *  4xx but a 401, a 403 or a 404 (`refusedStatus`: a bad request, gone, withheld). Those three may
 *  pass, as the network's and the server's refusals may: asked again, ever more seldom. One that
 *  lasts is asked again only as its placement's world's module turns on, or for a new record. */
function lasting(error: unknown) {
  if ((error as { details?: { lasting?: unknown } } | null)?.details?.lasting === true) return true
  if (cutOffError(error)) return true
  const status = refusedStatus(error)
  return status !== null && status >= 400 && status < 500 && !PASSING_4XX.has(status)
}

/** A geometry's triangles as read at its `version`, shared by every mesh wearing it; `null` where
 *  it draws none. */
const drawn = new WeakMap<Geometry, { version: number; read: Triangles | null }>()

/** The triangles `shape` draws (`Triangles`), read again only once its version moved: its
 *  positions — the list itself where plain (`readPoints`) — and its corners as drawn
 *  (`drawnGroups`: within its draw range, whole triangles naming a vertex it holds). */
function trianglesOf(shape: Geometry) {
  const held = drawn.get(shape)
  if (held && held.version === shape.version) return held.read
  const positions = readPoints(shape.attributes.position),
    indices = drawnGroups(shape, 'triangles')
  const read =
    indices.length >= 3 ? { surface: { positions, indices }, box: boxOf(positions) } : null
  drawn.set(shape, { version: shape.version, read })
  return read
}

/** The box of `positions`, three floats a vertex. */
function boxOf(positions: ArrayLike<number>) {
  const box = new Float64Array(6)
  boxFromPoints(box, 0, positions, 0, positions.length / 3)
  return box
}

/** Whether `node` and every node above it are shown, and none is the engine's own or a helper. */
function shownOf(node: Object3D) {
  for (let walk: Object3D | null = node; walk; walk = walk.parent)
    if (!walk.visible || isInternal(walk) || isHelper(walk)) return false
  return true
}

/** Whether `surface` is drawn opaque: neither blended nor cut out. */
const opaque = (surface: unknown) =>
  alphaModeOf(surface as { transparent: boolean; alphaTest: number }) === 'opaque'

/** Whether every surface `model` wears — its file's, or the page's in its slot — is opaque. */
function opaqueOf(model: LoadedModel) {
  const worn = new Map<number, unknown>()
  for (const slot of model.materials) if (slot.material) worn.set(slot.index, slot.material)
  for (const mesh of meshes(model.record.scene.source))
    for (const surface of [mesh.material].flat()) {
      const rank = tableRankOf(surface)
      if (!opaque((rank !== undefined && worn.get(rank)) || surface)) return false
    }
  return true
}

/** Whether every material `mesh` wears is opaque. */
function meshOpaqueOf(mesh: Mesh) {
  const worn = mesh.material
  if (!Array.isArray(worn)) return opaque(worn)
  for (const surface of worn) if (!opaque(surface)) return false
  return true
}

/** Whether `held`, as last read, is what `worn` is: the one material, or each of a list, by
 *  itself — one replaced in its list moves neither the list nor, alone, the sum of versions. */
function wearsAsHeld(held: readonly unknown[], worn: unknown) {
  if (!Array.isArray(worn)) return held.length === 1 && held[0] === worn
  if (held.length !== worn.length) return false
  for (let k = 0; k < held.length; k++) if (held[k] !== worn[k]) return false
  return true
}

/** `held` written as what `worn` is: the one material, or each of a list. */
function holdWorn(held: unknown[], worn: unknown) {
  held.length = 0
  if (Array.isArray(worn)) for (const surface of worn) held.push(surface)
  else held.push(worn)
}

/** The sum of the versions of what `mesh` wears: any write to one moves it. */
function wornOf(mesh: Mesh) {
  const worn = mesh.material as { version?: number } | { version?: number }[]
  if (!Array.isArray(worn)) return worn.version ?? 0
  let sum = 0
  for (const surface of worn) sum += surface.version ?? 0
  return sum
}

/** Whether `mesh`'s geometry lies where it is drawn: triangles, bent by no skin, morph nor wave. */
const meshDrawnAsRead = (mesh: Mesh) =>
  mesh.primitive === 'triangles' &&
  !mesh.skeleton &&
  !mesh.waves &&
  !mesh.geometry.morphAttributes.position?.length

/** Whether a body that moves carries `node` (`carriedByMovingBody`), read where it is `shown`
 *  alone: one hidden clears nothing whatever carries it, and one destroyed — still in its world's
 *  list until the list hears it left — has no parent to walk up. */
const carriedOf = (node: Object3D, shown: boolean) => shown && carriedByMovingBody(node)

/** What `node` clears with, `mode` its setting (`keep` never asked: such a node reads no
 *  triangles): `clear`, or `auto` where it is fixed — its mobility not `movable`, no body moving
 *  it (`carried`), `fixed` — and `opaque`. */
function modeOf<N extends Object3D>(
  node: N,
  mode: GrassUnder,
  fixed: boolean,
  carried: boolean,
  opaque: (node: N) => boolean,
) {
  if (mode === 'clear') return CLEAR
  if (!fixed || carried || offsetSwitchesOf(node).mobility === 'movable') return NONE
  return opaque(node) ? AUTO : NONE
}

/** What an object drawn at many says of which it draws: its placements hidden (`getVisibleAt`, an
 *  instanced mesh's), and how often one was shown or hidden (`_visibility`). */
type Hides = { getVisibleAt?(at: number): boolean; readonly _visibility?: number }

/** Which copies `node` draws at its world's foliage density, by the rule its rows are written by
 *  (`keptCopies`), and that density: none where it draws every one — a model's instances that do
 *  not scale with it, an object of no such copies, or the copies' family not arrived, none of their
 *  rows then carrying any. */
function keptOf(node: Partial<ModelInstances>) {
  if (!node.enableDensityScaling) return undefined
  return families.modelCopies.held()?.keptCopies(node as ModelInstances)
}

/** The rule of the copies drawn at a density (`keptOf`). */
type Kept = ReturnType<typeof keptOf>

/** Whether copy `at` of `node` is drawn: kept at its density, and not hidden. */
const drawnAt = (node: Hides, kept: Kept, at: number) =>
  (!kept || kept.kept(at)) && (!node.getVisibleAt || node.getVisibleAt(at))

/** A copy's matrix and its world, as `shapeOf` reads them. */
const copy = new Float64Array(16),
  product = new Float64Array(16)

/** The shape of `node` (`UndersideShape`): its triangles at its world, or each copy's it draws
 *  (`drawnAt`, `kept` the rule of its density); none where it draws no copy. */
function shapeOf(node: Object3D, read: Triangles, kept: Kept) {
  const world = node.matrixWorld.elements,
    copies = node as unknown as Partial<Copies> & Hides
  let placements: Float64Array, count: number
  if (copies.instanceMatrix && copies.count !== undefined) {
    count = 0
    for (let c = 0; c < copies.count; c++) if (drawnAt(copies, kept, c)) count++
    if (!count) return null
    placements = new Float64Array(16 * count)
    const m = copies.instanceMatrix.array
    for (let c = 0, at = 0; c < copies.count; c++) {
      if (!drawnAt(copies, kept, c)) continue
      copyMatrix4(copy, m, 0, 16 * c)
      multiplyMatrix4(product, world, copy)
      placements.set(product, 16 * at++)
    }
  } else {
    count = 1
    placements = Float64Array.from(world)
  }
  return {
    positions: read.surface.positions,
    indices: read.surface.indices,
    box: read.box,
    placements,
    count,
  } satisfies UndersideShape
}

/** The meshes of a world that hands none. */
const NO_MESHES: readonly Mesh[] = Object.freeze([])

/** The count of changes of `list`'s members, where it keeps one (`RevisedSet`, or the meshes of a
 *  world that hands none); -1 for a list walked at each image. */
const revisionOf = (list: Iterable<unknown>) =>
  list instanceof RevisedSet ? list.revision : list === NO_MESHES ? 0 : -1

/** `each` called on every item of `list`: by rank for an array, by its own `forEach` for a set, a
 *  map's values or any list that has one — neither makes an iterator —, else by iterating it. */
function visit<T>(list: Iterable<T>, each: (item: T) => void) {
  if (Array.isArray(list)) {
    for (let k = 0; k < list.length; k++) each(list[k] as T)
    return
  }
  const own = list as { forEach?: (each: (item: T) => void) => void }
  if (typeof own.forEach === 'function') own.forEach(each)
  else for (const item of list) each(item)
}

/** What an object is read at, as `look` reads it at an image: written in place (`readNow`), one
 *  record a world's objects, never made at an image. */
type Now = {
  switches: ReturnType<typeof offsetSwitchesOf>
  world: number
  copies: number
  count: number
  hides: number
  kept: Kept
  scale: number
  seed: number
  bodies: number
  surface: Triangles | null
}

/** Whether `entry` was read at what `now`, `shown`, `source`, `form`, `worn` and `material` are,
 *  but the count of bodies turned. */
const readAsNow = (
  entry: Entry,
  now: Now,
  shown: boolean,
  source: object | null,
  form: number,
  worn: number,
  material: unknown,
) =>
  entry.world === now.world &&
  entry.switches === now.switches.revision &&
  entry.copies === now.copies &&
  entry.count === now.count &&
  entry.hides === now.hides &&
  entry.scale === now.scale &&
  entry.seed === now.seed &&
  entry.shown === shown &&
  entry.surface === now.surface &&
  entry.source === source &&
  entry.form === form &&
  entry.worn === worn &&
  wearsAsHeld(entry.materials, material)

/** A world's objects that clear its grass, and what the last image read of them
 *  (`createUndersideObjects`). */
class ObjectsRead {
  readonly entries = new Map<object, Entry>()
  /** The entries by their node's slot, what the journals name; and those looked at at each image
   *  (`unsettled`): of a node whose changes no journal names, or of no slot or one another holds. */
  readonly bySlot = new Map<number, Entry>()
  readonly unsettled = new Set<Entry>()
  readonly auto = { revision: 0, shapes: [] as UndersideShape[] }
  readonly clear = { revision: 0, shapes: [] as UndersideShape[] }
  readonly now: Now = {
    switches: null!,
    world: 0,
    copies: 0,
    count: 0,
    hides: 0,
    kept: undefined,
    scale: 1,
    seed: 0,
    bodies: 0,
    surface: null,
  }
  frame = 0
  changed = false
  /** The word of the foliage module of the world whose models these are, read at this image's
   *  first model (`worldRead`): whether it runs, and its count of turns. */
  worldRead = false
  worldRuns = true
  worldTurns = 0
  /** What the last walk of the lists read: the lists, their revisions (`revisionOf`), their
   *  first model, the count of bodies turned, and each journal's count read up to since. */
  walkedModels: Iterable<LoadedModel> | null = null
  walkedMeshes: Iterable<Mesh> | null = null
  modelsRevision = -1
  meshesRevision = -1
  firstModel: LoadedModel | null = null
  bodiesRead = -1
  writesRead = 0
  movesRead = 0
  contentsRead = 0
  /** The page's tree the nodes are slots of, from the first node of one looked at. */
  tree: TransformTree | null = null

  /** What `node` is read at this image (`now`), `read` its triangles where it may clear. */
  readNow(node: Object3D, read: Triangles | null | undefined) {
    const now = this.now,
      copies = node as unknown as Partial<Copies> & Hides & Partial<ModelInstances>
    now.switches = offsetSwitchesOf(node)
    now.world = node._worldVersion
    now.copies = copies.instanceMatrix?.version ?? 0
    now.count = copies.count ?? 1
    now.hides = copies._visibility ?? 0
    now.kept = keptOf(copies)
    now.scale = now.kept?.scale ?? 1
    now.seed = copies.instancingRandomSeed ?? 0
    now.bodies = bodyTurns()
    now.surface = read ?? null
    return now
  }

  /** `node`'s entry brought level with it: `read` its triangles where it may clear (none yet, or
   *  none), `source`, `form`, `material` and `worn` what they are read at, `fixed` and `opaque`
   *  what `auto` asks. */
  look<N extends Object3D>(
    node: N,
    held: Entry | undefined,
    shown: boolean,
    read: Triangles | null | undefined,
    source: object | null,
    form: number,
    material: unknown,
    worn: number,
    fixed: boolean,
    opaque: (node: N) => boolean,
  ) {
    const now = this.readNow(node, read)
    if (held && readAsNow(held, now, shown, source, form, worn, material)) {
      held.seen = this.frame
      if (held.bodies === now.bodies) return this.letGoNow(held)
      // Some node's body turned moving or still: whether one carries this walked up again alone.
      held.bodies = now.bodies
      if (carriedOf(node, shown) === held.carried) return this.letGoNow(held)
    }
    const carried = carriedOf(node, shown)
    const mode =
      shown && read ? modeOf(node, now.switches.grassUnder, fixed, carried, opaque) : NONE
    const shape = mode === NONE || !read ? null : shapeOf(node, read, now.kept)
    if (shape || held?.shape) this.changed = true
    return this.letGoNow(
      this.write(node, held, shown, carried, mode, shape, source, form, material, worn),
    )
  }

  /** `entry`, once the node's reads are let go of (`now`): kept past the image, they would hold a
   *  removed object's triangles and copies until another is looked at. */
  letGoNow(entry: Entry) {
    const now = this.now
    now.switches = null!
    now.kept = undefined
    now.surface = null
    return entry
  }

  /** `node`'s entry, made where it has none, written as read at this image (`now`) with what
   *  `look` made of it. */
  write(
    node: Object3D,
    held: Entry | undefined,
    shown: boolean,
    carried: boolean,
    mode: number,
    shape: UndersideShape | null,
    source: object | null,
    form: number,
    material: unknown,
    worn: number,
  ) {
    const now = this.now
    let entry = held
    if (!entry)
      this.entries.set(
        node,
        (entry = { materials: [] as unknown[], surface: null, loose: false } as Entry),
      )
    if (entry.surface !== now.surface) {
      letGo(entry.surface)
      take(now.surface)
    }
    holdWorn(entry.materials, material)
    Object.assign(entry, {
      seen: this.frame,
      world: now.world,
      switches: now.switches.revision,
      bodies: now.bodies,
      carried,
      copies: now.copies,
      count: now.count,
      hides: now.hides,
      scale: now.scale,
      seed: now.seed,
      shown,
      surface: now.surface,
      source,
      form,
      worn,
      mode,
      shape,
    })
    return entry
  }

  /** The word of the foliage module of `model`'s world read (`worldRuns`, `worldTurns`). */
  readWorld(model: LoadedModel) {
    const settings = settingsOf(model)
    this.worldRuns = !settings || foliageDrawnIn(settings)
    this.worldTurns = settings ? foliageTurnsIn(settings) : 0
    this.worldRead = true
  }

  /** `entry`, just looked at, of `node` of kind `kind`: kept by its slot the first time, and looked
   *  at at each image where `unheard` — its changes named by no journal —, where it has no slot, or
   *  where another holds it; one it took the slot from then is. */
  settle(entry: Entry, node: Object3D, kind: number, unheard: boolean) {
    if (entry.node !== node) this.place(entry, node, kind)
    const loose = unheard || entry.slot < 0 || this.bySlot.get(entry.slot) !== entry
    if (loose === entry.loose) return
    entry.loose = loose
    if (loose) this.unsettled.add(entry)
    else this.unsettled.delete(entry)
  }

  /** `entry` made `node`'s, of kind `kind`, and kept by its slot: the entry that held the slot
   *  looked at at each image from now. */
  place(entry: Entry, node: Object3D, kind: number) {
    entry.node = node
    entry.kind = kind
    const slot = (node as { index?: unknown }).index
    entry.slot = typeof slot === 'number' ? slot : -1
    if (entry.slot >= 0) {
      const other = this.bySlot.get(entry.slot)
      if (other) {
        other.loose = true
        this.unsettled.add(other)
      }
      this.bySlot.set(entry.slot, entry)
    }
    if (!this.tree && node instanceof Object3D) this.tree = Object3D._treeOf(node)
  }

  /** Each model and mesh looked at, and each entry swept, by a function made once: a closure made
   *  at a call, an iterator or a pair destructured are an image's garbage. */
  readonly lookModel = (model: LoadedModel) => {
    if (!this.worldRead) {
      // One world's models: its module's word read once an image, from the first.
      this.readWorld(model)
      this.firstModel = model
    }
    const entry = this.entries.get(model),
      shown = model._alive && shownOf(model),
      asks = shown && offsetSwitchesOf(model).grassUnder !== 'keep'
    const turned = entry !== undefined && entry.turns !== this.worldTurns
    const read = asks ? surfaceOf(model, this.worldRuns, turned) : undefined
    const held = this.look(
      model,
      entry,
      shown,
      read,
      null,
      0,
      null,
      model._dressVersion,
      true,
      opaqueOf,
    )
    // Only a placement asked takes the count: a turn while it was not is heard as it is.
    if (asks) held.turns = this.worldTurns
    // A surface on its way, or refused for a time, is asked about at each image.
    const waits = asks && this.worldRuns && read === undefined && !refusedForGood(model)
    const unheard =
      !model._link ||
      model._posePulled ||
      (model as { enableDensityScaling?: boolean }).enableDensityScaling === true ||
      waits
    this.settle(held, model, MODEL, unheard)
  }
  readonly lookMesh = (mesh: Mesh) => {
    const shown = mesh._alive && shownOf(mesh) && meshDrawnAsRead(mesh)
    const shape = mesh.geometry
    const read =
      shown && offsetSwitchesOf(mesh).grassUnder !== 'keep' ? trianglesOf(shape) : undefined
    const held = this.look(
      mesh,
      this.entries.get(mesh),
      shown,
      read,
      shape,
      shape.version,
      mesh.material,
      wornOf(mesh),
      shape.usage !== 'dynamic',
      meshOpaqueOf,
    )
    this.settle(held, mesh, MESH, !mesh._link || mesh._posePulled || Array.isArray(mesh.material))
  }
  readonly sweep = (entry: Entry, node: object) => {
    if (entry.seen === this.frame) return
    if (entry.shape) this.changed = true
    letGo(entry.surface)
    this.entries.delete(node)
    this.unsettled.delete(entry)
    if (entry.slot >= 0 && this.bySlot.get(entry.slot) === entry) this.bySlot.delete(entry.slot)
  }
  /** `entry` looked at again, once an image. */
  readonly revisit = (entry: Entry) => {
    if (entry.seen === this.frame) return
    if (entry.kind === MODEL) this.lookModel(entry.node as LoadedModel)
    else this.lookMesh(entry.node as Mesh)
  }
  /** The entry of the node of slot `slot`, if any, looked at again. */
  readonly revisitAt = (slot: number) => {
    const entry = this.bySlot.get(slot)
    if (entry) this.revisit(entry)
  }
  /** The entries of the node of slot `slot` and of every node under it — the leaves its lazy lists
   *  hold among them —: what a write of a node's visibility, parent or marks reaches. A slot freed
   *  holds no subtree: its nodes were named each as they went (`removeTransformNode`). */
  readonly revisitUnder = (slot: number) => {
    const nodes = this.tree
    if (nodes && slot >= 0 && slot < nodes.end && nodes.flags[slot] & NODE_ALIVE)
      visitSubtreeAndLeaves(nodes, slot, this.revisitAt)
    else this.revisitAt(slot)
  }
  readonly gather = (entry: Entry) => {
    if (!entry.shape) return
    this.auto.shapes.push(entry.shape)
    if (entry.mode === CLEAR) this.clear.shapes.push(entry.shape)
  }

  /** Whether the lists are those of the last walk and hold the same objects, no body turned, and
   *  the foliage module of their world did not turn (read again from the first model). */
  still(models: Iterable<LoadedModel>, meshes: Iterable<Mesh>) {
    if (models !== this.walkedModels || meshes !== this.walkedMeshes) return false
    if (bodyTurns() !== this.bodiesRead) return false
    if (this.modelsRevision < 0 || revisionOf(models) !== this.modelsRevision) return false
    if (this.meshesRevision < 0 || revisionOf(meshes) !== this.meshesRevision) return false
    if (!this.firstModel) return true
    const runs = this.worldRuns,
      turns = this.worldTurns
    this.readWorld(this.firstModel)
    return this.worldRuns === runs && this.worldTurns === turns
  }

  /** The entries the journals name from what was read up to the counts `writes`, `moves` and
   *  `contents` looked at again, and those no journal names (`unsettled`): false — the lists are
   *  walked — where a journal no longer holds them all. */
  follow(writes: number, moves: number, contents: number) {
    if (
      !nodesWrittenSince(this.writesRead, this.revisitUnder, writes) ||
      !nodesMovedSince(this.movesRead, this.revisitAt, moves) ||
      !contentsWrittenSince(this.contentsRead, this.revisitAt, contents)
    )
      return false
    this.unsettled.forEach(this.revisit)
    return true
  }

  /** Every object of `models` and `meshes` looked at, those gone let go, and what was read kept. */
  walk(models: Iterable<LoadedModel>, meshes: Iterable<Mesh>) {
    const bodies = bodyTurns()
    this.worldRead = false
    this.firstModel = null
    visit(models, this.lookModel)
    visit(meshes, this.lookMesh)
    this.entries.forEach(this.sweep)
    this.walkedModels = models
    this.walkedMeshes = meshes
    this.modelsRevision = revisionOf(models)
    this.meshesRevision = revisionOf(meshes)
    this.bodiesRead = bodies
  }

  /** The sets brought level with `models` and `meshes` (`UndersideObjects.update`). */
  update(models: Iterable<LoadedModel>, meshes: Iterable<Mesh>) {
    this.frame++
    tick++
    this.worldRead = false
    this.changed = false
    // The journals' counts as the image starts: what it reads, walked or followed, from next.
    const writes = nodeWrites(),
      moves = worldMoves(),
      contents = contentWrites()
    if (!this.still(models, meshes) || !this.follow(writes, moves, contents))
      this.walk(models, meshes)
    this.writesRead = writes
    this.movesRead = moves
    this.contentsRead = contents
    if (!this.changed) return false
    this.auto.shapes.length = 0
    this.clear.shapes.length = 0
    this.entries.forEach(this.gather)
    this.auto.revision++
    this.clear.revision++
    return true
  }
}

/** A world's objects that clear its grass (`UndersideObjects`), none at first. */
export function createUndersideObjects(): UndersideObjects {
  const objects = new ObjectsRead()
  return {
    auto: objects.auto,
    clear: objects.clear,
    update(models, meshes = NO_MESHES) {
      return objects.update(models, meshes)
    },
  }
}
