import { alphaModeOf } from '../../../../../../sdk-core/src/contracts/material.ts'
import type { GrassUnder } from '../../../../../../sdk-core/src/contracts/objectAbi.ts'
import { bodyOfNode } from '../../../../../../sdk-core/src/physics/objectPhysics.ts'
import { isInternal } from '../../../../../../sdk-core/src/world/object/internalNode.ts'
import type { Object3D } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { offsetSwitchesOf } from '../../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { isHelper } from '../../../../session/world/helperMark.ts'
import type { LoadedModel } from '../../../../session/world/models/loadedModel.ts'
import { meshes } from '../../../../scene/meshes.ts'
import { tableRankOf } from '../../../../scene/host/prepared/materials.ts'
import type { ModelSurface } from '../../../foliage/engine.ts'
import type { UndersideSet } from './underside.ts'
import type { UndersideShape } from './undersideRaster.ts'

/**
 * THE OBJECTS OF A WORLD THAT CLEAR ITS GRASS, as the blades' undersides read them
 * (`underside.ts`): each compiled model of the world's scene — a placement, or each copy of its
 * instances — by its collision surface (`model.surface()`, read once a model the first time it is
 * asked), at its world, in two sets: the objects that clear in auto too, for the grass that clears
 * under objects (`clearUnderObjects`), and those set `clear` alone, for the grass that does not.
 *
 * An object clears by its `grassUnder` (`auto` by default):
 *  - `clear` always, whatever it is;
 *  - `keep` never;
 *  - `auto` where it is fixed and opaque. Fixed: its `mobility` is not `movable` — what a page says
 *    of an object it moves often, as for its shadows —, and no node from it up holds a dynamic, a
 *    kinematic nor a soft body — the physics moves it —; a node of a model drawn through a skin
 *    holds no collision surface, so a skinned part clears nothing. Opaque: every surface it wears,
 *    its file's or the page's (`setMaterial`), is drawn opaque — none blended, none cut out.
 * Hidden objects, those under a hidden node, the engine's own nodes (`markInternal`, a grass's
 * copies) and the helpers clear nothing. A model whose surface is refused — compiled with no cook,
 * the foliage module off — clears nothing.
 *
 * At each image, a model is looked at in O(1) — its world's version, its switches' revision, its
 * copies' version and count, its visibility, its surface's arrival —, nothing made: a model that
 * changed gets a new shape (a shape is never changed), and the sets a new revision; the maps then
 * draw only about what changed. A material swapped on a model that does not move is read at its
 * next change.
 */
export interface UndersideObjects {
  /** The objects that clear in auto too: what a grass that clears under objects reads. */
  readonly auto: UndersideSet
  /** The objects set `clear` alone: what a grass that does not reads. */
  readonly clear: UndersideSet
  /** The sets brought level with `models`, the world's scene's models at this image: whether
   *  either changed. */
  update(models: Iterable<LoadedModel>): boolean
}

/** A model's copies, as a model's instances hold them: their matrices and how many are drawn. */
type Copies = {
  readonly instanceMatrix: { readonly array: ArrayLike<number>; readonly version: number }
  readonly count: number
}

/** What a model clears with: none, `clear`, or `auto` (fixed and opaque, in auto). */
const NONE = 0,
  CLEAR = 1,
  AUTO = 2

/** What an object is read at, the values its shape was made at. */
type Entry = {
  seen: number
  world: number
  switches: number
  copies: number
  count: number
  shown: boolean
  surface: boolean
  mode: number
  shape: UndersideShape | null
}

/** A model's surface as read, and its box, by its record, shared by every placement of it. */
type Read = { surface: ModelSurface; box: Float64Array } | 'asked' | 'refused'
const reads = new WeakMap<object, Read>()

/** The surface `model`'s record holds, asked once (`model.surface()`): none until it lands. */
function surfaceOf(model: LoadedModel) {
  const read = reads.get(model.record)
  if (read === undefined) {
    reads.set(model.record, 'asked')
    model.surface().then(
      (surface) => reads.set(model.record, { surface, box: boxOf(surface.positions) }),
      () => reads.set(model.record, 'refused'),
    )
    return undefined
  }
  return typeof read === 'object' ? read : undefined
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

/** Whether every surface `model` wears — its file's, or the page's in its slot — is opaque. */
function opaqueOf(model: LoadedModel) {
  const worn = new Map<number, unknown>()
  for (const slot of model.materials) if (slot.material) worn.set(slot.index, slot.material)
  for (const mesh of meshes(model.record.scene.source))
    for (const surface of [mesh.material].flat()) {
      const own = surface as unknown as { transparent: boolean; alphaTest: number }
      const rank = tableRankOf(surface)
      const wearing = (rank !== undefined && worn.get(rank)) || own
      if (alphaModeOf(wearing as typeof own) !== 'opaque') return false
    }
  return true
}

/** What `model` clears with, `mode` its setting: `clear`, `keep`, or `auto` where it is fixed —
 *  its mobility not `movable`, no body moving it — and opaque. */
function modeOf(model: LoadedModel, mode: GrassUnder) {
  if (mode === 'keep') return NONE
  if (mode === 'clear') return CLEAR
  if (offsetSwitchesOf(model).mobility === 'movable' || !stillOf(model)) return NONE
  return opaqueOf(model) ? AUTO : NONE
}

/** The shape of `model` (`UndersideShape`): its surface at its world, or each copy's. */
function shapeOf(model: LoadedModel, read: { surface: ModelSurface; box: Float64Array }) {
  const world = model.matrixWorld.elements,
    copies = model as unknown as Partial<Copies>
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

/** A world's objects that clear its grass (`UndersideObjects`), none at first. */
export function createUndersideObjects(): UndersideObjects {
  const entries = new Map<LoadedModel, Entry>()
  const auto = { revision: 0, shapes: [] as UndersideShape[] },
    clear = { revision: 0, shapes: [] as UndersideShape[] }
  let frame = 0
  return {
    auto,
    clear,
    update(models) {
      frame++
      let changed = false
      for (const model of models) {
        const switches = offsetSwitchesOf(model),
          copies = model as unknown as Partial<Copies>,
          world = model._worldVersion,
          shown = model._alive && shownOf(model),
          version = copies.instanceMatrix?.version ?? 0,
          count = copies.count ?? 1
        let entry = entries.get(model)
        const read = shown && switches.grassUnder !== 'keep' ? surfaceOf(model) : undefined
        if (
          entry &&
          entry.world === world &&
          entry.switches === switches.revision &&
          entry.copies === version &&
          entry.count === count &&
          entry.shown === shown &&
          entry.surface === (read !== undefined)
        ) {
          entry.seen = frame
          continue
        }
        const mode = shown && read ? modeOf(model, switches.grassUnder) : NONE
        const shape = mode === NONE || !read ? null : shapeOf(model, read)
        if (shape || entry?.shape) changed = true
        if (!entry) entries.set(model, (entry = {} as Entry))
        Object.assign(entry, {
          seen: frame,
          world,
          switches: switches.revision,
          copies: version,
          count,
          shown,
          surface: read !== undefined,
          mode,
          shape,
        })
      }
      for (const [model, entry] of entries)
        if (entry.seen !== frame) {
          if (entry.shape) changed = true
          entries.delete(model)
        }
      if (!changed) return false
      auto.shapes.length = 0
      clear.shapes.length = 0
      for (const entry of entries.values()) {
        if (!entry.shape) continue
        auto.shapes.push(entry.shape)
        if (entry.mode === CLEAR) clear.shapes.push(entry.shape)
      }
      auto.revision++
      clear.revision++
      return true
    },
  }
}
