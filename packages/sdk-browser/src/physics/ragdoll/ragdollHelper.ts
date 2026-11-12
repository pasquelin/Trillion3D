/**
 * A ragdoll drawn as guides (`helper.ragdoll`), as Unreal's Physics Asset editor shows one: each
 * part's capsule, and the cone its joint's swing keeps its twist axis in, on its parent, from the
 * same frames the physics is made from (`ragdollRig.ts`). It follows the ragdoll's bodies, or the
 * model's bones, at each `update()` — made again first when the ragdoll's asset changed
 * (`setAsset`) —, is picked by a ray (`ragdollPick.ts`), and shows one capsule or cone selected
 * and one hovered, in their own colours. Nothing of it runs but what the page calls.
 */
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { RAGDOLL_GUIDE_COLOURS } from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_PART_AT,
  RAGDOLL_PART_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Color, type ColorInput } from '../../../../sdk-core/src/world/math/color.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group, type Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { lines } from '../../api/helperLines.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import { worldPoseOf } from '../bodies/bodyFrame.ts'
import { scaledRigOf } from './ragdollMake.ts'
import { pickGuides, type PickedPart } from './ragdollPick.ts'
import { capsuleLines, coneLines, coneRim, coneTriangles } from './ragdollShapes.ts'
import type {
  Ragdoll,
  RagdollGuides,
  RagdollHelperColours,
  RagdollPick,
  RagdollPickKind,
} from './ragdollTypes.ts'

/** A cone's length, in multiples of its part's radius. */
const CONE_RADII = 2
/** The guides' colours by default (`RagdollHelperColours`). */
const COLOURS: Record<keyof typeof RAGDOLL_GUIDE_COLOURS, ColorInput> = RAGDOLL_GUIDE_COLOURS
/** A colour read before it is written. */
const scratch = new Color()

/** A capsule or a cone, as `select` and `hover` name one. */
type Lit = Pick<RagdollPick, 'part' | 'kind'> | null
/** The capsule or cone shown selected, and the one hovered. */
export type RagdollLit = { selected: Lit; hovered: Lit }

/** The guides built: each part's mark, placed at its frame, and what a pick reads and a light
 *  paints of each part. */
type Built = { marks: Group[]; parts: PickedPart[] }

/** The guides of `asset` on `model` (its root) into `group`: a mark a part holding its capsule,
 *  each joint's cone on its parent's mark, in `colours`. */
function build(group: Group, model: Object3D, asset: RagdollAsset, colours: typeof COLOURS) {
  const { scale, rig } = scaledRigOf({ model, asset })
  const count = asset.parts.length
  const words = rig.words(
    new Array<number>(count).fill(0),
    new Float32Array(count * PART_POSE_WORDS),
  )
  const f = new Float32Array(words.buffer)
  const marks = asset.parts.map(() => new Group())
  const parts = asset.parts.map((part, k): PickedPart => {
    const [radius, half] = [part.radius * scale, part.halfHeight * scale]
    const capsule = lines(capsuleLines(radius, half), colours.capsule)
    capsule.position.fromArray(part.center).multiplyScalar(scale)
    capsule.quaternion.fromArray(part.rotation)
    marks[k].add(capsule)
    if (part.parent < 0) return { capsule, half, radius, cone: null, triangles: new Float64Array() }
    const o = k * RAGDOLL_PART_WORDS + RAGDOLL_PART_AT.jointOnParent
    const shape = coneRim(f, o, CONE_RADII * radius)
    const cone = lines(coneLines(shape), colours.joint)
    marks[part.parent].add(cone)
    return { capsule, half, radius, cone, triangles: coneTriangles(shape) }
  })
  for (const mark of marks) group.add(mark)
  return { marks, parts }
}

/** Where part `k` of `target` stands now into `mark`: its body's frame, or its bone's without its
 *  scale (`worldPoseOf`). */
function place(mark: Group, target: LoadedModel | Ragdoll, asset: RagdollAsset, k: number) {
  if ('parts' in target) {
    mark.position.copy(target.parts[k].position)
    mark.quaternion.copy(target.parts[k].quaternion)
    return
  }
  const node = target.bone(asset.parts[k].bone)
  if (!node) return
  const { position: p, quaternion: q } = worldPoseOf(node)
  mark.position.set(p[0], p[1], p[2])
  mark.quaternion.set(q[0], q[1], q[2], q[3])
}

/** `pick`, of a part of `was`, on the part of `now` that moves the same bone — where the part is
 *  once an asset changed —; `null` when none does. */
function onBone(pick: Lit, was: RagdollAsset, now: RagdollAsset): Lit {
  if (!pick) return null
  const bone = was.parts[pick.part]?.bone
  const part = now.parts.findIndex((p) => p.bone === bone)
  return part < 0 ? null : { part, kind: pick.kind }
}

/** Whether `lit` names part `part`'s `kind`. */
const names = (lit: Lit, part: number, kind: RagdollPickKind) =>
  !!lit && lit.part === part && lit.kind === kind

/** The guides' colours as numbers (`0xrrggbb`), read once. */
type Hexes = Record<keyof typeof COLOURS, number>

/** Paints `mesh`, part `k`'s `kind`, its colour — selected, else hovered, else its own —; a colour
 *  that stays left as it is. */
function paintOne(
  mesh: Object3D | null,
  k: number,
  kind: RagdollPickKind,
  colours: Hexes,
  lit: RagdollLit,
) {
  if (!mesh) return
  const hex = names(lit.selected, k, kind)
    ? colours.selected
    : names(lit.hovered, k, kind)
      ? colours.hovered
      : kind === 'capsule'
        ? colours.capsule
        : colours.joint
  const { color } = (mesh as Mesh).material as Material
  if (color.getHex() !== hex) color.setHex(hex)
}

/** Paints each capsule and cone its colour (`paintOne`), its colours read once: a call makes no
 *  list, and parses no colour. */
function paint(built: Built, colours: Hexes, lit: RagdollLit) {
  for (let k = 0; k < built.parts.length; k++) {
    paintOne(built.parts[k].capsule, k, 'capsule', colours, lit)
    paintOne(built.parts[k].cone, k, 'cone', colours, lit)
  }
}

/**
 * Fills `group` with the guides of `target` — a ragdoll, or a model's own (`skeleton.ragdoll`) —
 * and gives it its calls (`RagdollGuides`): `update()` places them where each part stands now,
 * building them again when a ragdoll's asset changed; `pick` meets them; `select` and `hover` light
 * one. `lit`: the selection and hover the page set before they were built, shown once they are.
 */
export function fillRagdollHelper(
  group: RagdollGuides,
  target: LoadedModel | Ragdoll,
  given: RagdollHelperColours = {},
  lit: RagdollLit = { selected: null, hovered: null },
) {
  const model = 'parts' in target ? target.model : target
  let asset = 'parts' in target ? target.asset : target.skeleton.ragdoll
  if (!asset) return
  const colours = {
    capsule: given.capsule ?? COLOURS.capsule,
    joint: given.joint ?? COLOURS.joint,
    selected: given.selected ?? COLOURS.selected,
    hovered: given.hovered ?? COLOURS.hovered,
  }
  let built = build(group, model, asset, colours)
  const hexes: Hexes = {
    capsule: scratch.set(colours.capsule).getHex(),
    joint: scratch.set(colours.joint).getHex(),
    selected: scratch.set(colours.selected).getHex(),
    hovered: scratch.set(colours.hovered).getHex(),
  }
  const light = (which: keyof RagdollLit, pick: Lit) => {
    lit[which] = pick && { part: pick.part, kind: pick.kind }
    paint(built, hexes, lit)
  }
  group.update = () => {
    if ('parts' in target && target.asset !== asset) {
      group.clear()
      const was = asset!
      built = build(group, model, (asset = target.asset), colours)
      lit.selected = onBone(lit.selected, was, asset)
      lit.hovered = onBone(lit.hovered, was, asset)
      paint(built, hexes, lit)
    }
    for (let k = 0; k < built.marks.length; k++) place(built.marks[k], target, asset!, k)
  }
  group.pick = (ray) => pickGuides(group, built.parts, ray)
  group.select = (pick) => light('selected', pick)
  group.hover = (pick) => light('hovered', pick)
  paint(built, hexes, lit)
  group.update()
}
