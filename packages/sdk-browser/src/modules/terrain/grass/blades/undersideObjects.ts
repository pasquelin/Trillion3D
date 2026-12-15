import { alphaModeOf } from '../../../../../../sdk-core/src/contracts/material.ts'
import type { GrassUnder } from '../../../../../../sdk-core/src/contracts/objectAbi.ts'
import { bodyOfNode } from '../../../../../../sdk-core/src/physics/objectPhysics.ts'
import { readPoints } from '../../../../../../sdk-core/src/world/geometry/bounds.ts'
import { drawnGroups } from '../../../../../../sdk-core/src/world/geometry/corners.ts'
import type { Geometry } from '../../../../../../sdk-core/src/world/geometry/geometry.ts'
import { isInternal } from '../../../../../../sdk-core/src/world/object/internalNode.ts'
import type { Mesh } from '../../../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { offsetSwitchesOf } from '../../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { isHelper } from '../../../../session/world/helperMark.ts'
import type { LoadedModel } from '../../../../session/world/models/loadedModel.ts'
import { meshes } from '../../../../scene/meshes.ts'
import { tableRankOf } from '../../../../scene/host/prepared/materials.ts'
import type { UndersideSet } from './underside.ts'
import type { UndersideShape } from './undersideRaster.ts'

/**
 * THE OBJECTS OF A WORLD THAT CLEAR ITS GRASS, as the blades' undersides read them
 * (`underside.ts`), at their world, in two sets: the objects that clear in auto too, for the grass
 * that clears under objects (`clearUnderObjects`), and those set `clear` alone, for the grass that
 * does not. An object is
 *  - a compiled model of the world's scene — a placement, or each copy of its instances —, by its
 *    collision surface (`model.surface()`, read once a model the first time it is asked);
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
 * copies) and the helpers clear nothing. A model whose surface is refused — compiled with no cook,
 * the foliage module off — clears nothing.
 *
 * At each image, an object is looked at in O(1) — its world's version, its switches' revision, its
 * copies' version and count, its visibility, its surface's arrival, a model's dress's version
 * (`_dressVersion`: a slot dressed, or a material it wears written, as its world hears them), a
 * mesh's geometry and material and their versions —, nothing made: an object that changed gets a
 * new shape (a shape is never changed), and the sets a new revision; the maps then draw only about
 * what changed. A material made see-through or opaque on an object that does not move is so read
 * at the next image.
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

/** What an object clears with: none, `clear`, or `auto` (fixed and opaque, in auto). */
const NONE = 0,
  CLEAR = 1,
  AUTO = 2

/** What an object is read at, the values its shape was made at: for a model its dress's version
 *  (`worn`); for a mesh its geometry (`source`) and its version (`form`), its material or list of
 *  them (`material`) and the sum of their versions (`worn`), which any write moves. */
type Entry = {
  seen: number
  world: number
  switches: number
  copies: number
  count: number
  shown: boolean
  surface: boolean
  source: object | null
  form: number
  material: unknown
  worn: number
  mode: number
  shape: UndersideShape | null
}

/** Triangles as an object clears with them, in its own frame, and their box. */
type Triangles = {
  surface: { positions: ArrayLike<number>; indices: ArrayLike<number> }
  box: Float64Array
}

/** A model's surface as read, and its box, by its record, shared by every placement of it. */
type Read = Triangles | 'asked' | 'refused'
const reads = new WeakMap<object, Read>()

/** The surface `model`'s record holds, asked once (`model.surface()`): none until it lands. */
function surfaceOf(model: LoadedModel) {
  const read = reads.get(model.record)
  if (read === undefined) ask(model)
  return typeof read === 'object' ? read : undefined
}

/** `model`'s surface asked, kept by its record as it lands. Apart from `surfaceOf`: the closures it
 *  makes would make a context at each of its calls. */
function ask(model: LoadedModel) {
  const record = model.record
  reads.set(record, 'asked')
  model.surface().then(
    (surface) => reads.set(record, { surface, box: boxOf(surface.positions) }),
    () => reads.set(record, 'refused'),
  )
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
  const box = new Float64Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity])
  for (let k = 0; k < positions.length; k += 3)
    for (let a = 0; a < 3; a++) {
      box[a] = Math.min(box[a], positions[k + a])
      box[3 + a] = Math.max(box[3 + a], positions[k + a])
    }
  return box
}

/** Whether `node` and every node above it are shown, and none is the engine's own or a helper. */
function shownOf(node: Object3D) {
  for (let walk: Object3D | null = node; walk; walk = walk.parent)
    if (!walk.visible || isInternal(walk) || isHelper(walk)) return false
  return true
}

/** Whether no node from `node` up holds a body the physics moves. */
function stillOf(node: Object3D) {
  for (let walk: Object3D | null = node; walk; walk = walk.parent) {
    const body = bodyOfNode(walk)
    if (body && body.type !== 'static') return false
  }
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

/** What `node` clears with, `mode` its setting: `clear`, `keep`, or `auto` where it is fixed —
 *  its mobility not `movable`, no body moving it, `fixed` — and `opaque`. */
function modeOf(
  node: Object3D,
  mode: GrassUnder,
  fixed: boolean,
  opaque: (node: never) => boolean,
) {
  if (mode === 'keep') return NONE
  if (mode === 'clear') return CLEAR
  if (!fixed || offsetSwitchesOf(node).mobility === 'movable' || !stillOf(node)) return NONE
  return opaque(node as never) ? AUTO : NONE
}

/** The shape of `node` (`UndersideShape`): its triangles at its world, or each copy's. */
function shapeOf(node: Object3D, read: Triangles) {
  const world = node.matrixWorld.elements,
    copies = node as unknown as Partial<Copies>
  let placements: Float64Array, count: number
  if (copies.instanceMatrix && copies.count !== undefined) {
    count = copies.count
    placements = new Float64Array(16 * count)
    const m = copies.instanceMatrix.array
    for (let c = 0; c < count; c++)
      for (let col = 0; col < 4; col++)
        for (let row = 0; row < 4; row++) {
          let sum = 0
          for (let k = 0; k < 4; k++) sum += world[4 * k + row] * m[16 * c + 4 * col + k]
          placements[16 * c + 4 * col + row] = sum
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

/** A world's objects that clear its grass (`UndersideObjects`), none at first. */
export function createUndersideObjects(): UndersideObjects {
  const entries = new Map<object, Entry>()
  const auto = { revision: 0, shapes: [] as UndersideShape[] },
    clear = { revision: 0, shapes: [] as UndersideShape[] }
  let frame = 0,
    changed = false

  /** `node`'s entry brought level with it: `read` its triangles where it may clear (none yet, or
   *  none), `source`, `form`, `material` and `worn` what they are read at, `fixed` and `opaque`
   *  what `auto` asks. */
  function look(
    node: Object3D,
    shown: boolean,
    read: Triangles | null | undefined,
    source: object | null,
    form: number,
    material: unknown,
    worn: number,
    fixed: boolean,
    opaque: (node: never) => boolean,
  ) {
    const switches = offsetSwitchesOf(node),
      copies = node as unknown as Partial<Copies>,
      world = node._worldVersion,
      version = copies.instanceMatrix?.version ?? 0,
      count = copies.count ?? 1
    let entry = entries.get(node)
    const surface = !!read
    if (
      entry &&
      entry.world === world &&
      entry.switches === switches.revision &&
      entry.copies === version &&
      entry.count === count &&
      entry.shown === shown &&
      entry.surface === surface &&
      entry.source === source &&
      entry.form === form &&
      entry.material === material &&
      entry.worn === worn
    ) {
      entry.seen = frame
      return
    }
    const mode = shown && read ? modeOf(node, switches.grassUnder, fixed, opaque) : NONE
    const shape = mode === NONE || !read ? null : shapeOf(node, read)
    if (shape || entry?.shape) changed = true
    if (!entry) entries.set(node, (entry = {} as Entry))
    Object.assign(entry, {
      seen: frame,
      world,
      switches: switches.revision,
      copies: version,
      count,
      shown,
      surface,
      source,
      form,
      material,
      worn,
      mode,
      shape,
    })
  }

  /** Each model and mesh looked at, and each entry swept, by a function made once: a closure made
   *  at a call, an iterator or a pair destructured are an image's garbage. */
  const lookModel = (model: LoadedModel) => {
    const shown = model._alive && shownOf(model)
    const read =
      shown && offsetSwitchesOf(model).grassUnder !== 'keep' ? surfaceOf(model) : undefined
    const dress = (model as { _dressVersion?: number })._dressVersion ?? 0
    look(model, shown, read, null, 0, null, dress, true, opaqueOf)
  }
  const lookMesh = (mesh: Mesh) => {
    const shown = mesh._alive && shownOf(mesh) && meshDrawnAsRead(mesh)
    const shape = mesh.geometry
    const read =
      shown && offsetSwitchesOf(mesh).grassUnder !== 'keep' ? trianglesOf(shape) : undefined
    look(
      mesh,
      shown,
      read,
      shape,
      shape.version,
      mesh.material,
      wornOf(mesh),
      shape.usage !== 'dynamic',
      meshOpaqueOf,
    )
  }
  const sweep = (entry: Entry, node: object) => {
    if (entry.seen === frame) return
    if (entry.shape) changed = true
    entries.delete(node)
  }
  const gather = (entry: Entry) => {
    if (!entry.shape) return
    auto.shapes.push(entry.shape)
    if (entry.mode === CLEAR) clear.shapes.push(entry.shape)
  }

  return {
    auto,
    clear,
    update(models, meshes = NO_MESHES) {
      frame++
      changed = false
      visit(models, lookModel)
      visit(meshes, lookMesh)
      entries.forEach(sweep)
      if (!changed) return false
      auto.shapes.length = 0
      clear.shapes.length = 0
      entries.forEach(gather)
      auto.revision++
      clear.revision++
      return true
    },
  }
}
