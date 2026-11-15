/**
 * A test model as its loader builds it — its bones placed under a `'Scene'` root, a mesh skinned by
 * them under a node `'body'` — and its ragdoll's parts, each a capsule along the way it points from
 * its bone's origin, its joint in that way's frame: what the humanoid
 * (`ragdollHumanoid.fixture.ts`) and the creatures (`ragdollCreature.fixture.ts`) are made of.
 * Metres, kilograms, radians.
 */
import type {
  RagdollAsset,
  RagdollJoint,
  RagdollPart,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { Skeleton } from '../../../../sdk-core/src/world/animation/skeleton.ts'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { LoadedModel, type ModelRecord } from '../../session/world/models/loadedModel.ts'

const S = Math.SQRT1_2
/** Each way a part points: its capsule's turn (its y onto that way), its twist axis and its plane
 *  axis — a turn about it by the right hand swings a part pointing down forward, one pointing
 *  back down, and one pointing left back. */
export const POINTING = {
  up: { turn: [0, 0, 0, 1], twist: [0, 1, 0], plane: [1, 0, 0] },
  down: { turn: [1, 0, 0, 0], twist: [0, -1, 0], plane: [1, 0, 0] },
  front: { turn: [-S, 0, 0, S], twist: [0, 0, -1], plane: [1, 0, 0] },
  back: { turn: [S, 0, 0, S], twist: [0, 0, 1], plane: [1, 0, 0] },
  left: { turn: [0, 0, S, S], twist: [-1, 0, 0], plane: [0, 1, 0] },
  right: { turn: [0, 0, -S, S], twist: [1, 0, 0], plane: [0, 1, 0] },
} as const

/** A bone: its name, its parent's (none for the root), its place in its parent's frame, then what
 *  its model makes of it. */
type Placed = readonly [string, string | null, readonly [number, number, number], ...unknown[]]

/** A joint's limits about its frame (`RagdollJoint`). */
export type Limits = Pick<
  RagdollJoint,
  'normalHalfCone' | 'planeHalfCone' | 'twistMin' | 'twistMax' | 'planeCentre'
>

/** The bones `bones` lists under a root named `'Scene'`, each named and placed in its parent's
 *  frame: the root, and the bones by name in `bones`' order. */
export function treeOf(bones: readonly Placed[]) {
  const root = new Object3D()
  root.name = 'Scene'
  const nodes = new Map<string, Object3D>()
  for (const [name, parent, [x, y, z]] of bones) {
    const node = new Object3D()
    node.name = name
    node.position.set(x, y, z)
    ;(parent ? nodes.get(parent)! : root).add(node)
    nodes.set(name, node)
  }
  return { root, nodes }
}

/** The model `name` of the scene `root`, its graph as its loader builds it: the bones `bones`
 *  skinning a mesh under a node `'body'`; its ragdoll `asset`. */
export function modelOf(name: string, root: Object3D, bones: Object3D[], asset: RagdollAsset) {
  const skin = new Mesh(new Geometry(), new Material('meshStandard'))
  skin.skeleton = new Skeleton(bones)
  const body = new Object3D()
  body.name = 'body'
  body.add(skin)
  root.add(body)
  const record = {
    manifestUrl: name,
    base: `https://cache.test/${name}/`,
    scene: { source: root, nodes: [...bones, body], partitions: [] },
  } as unknown as ModelRecord
  record.ragdoll = asset
  return new LoadedModel(record)
}

/** The part of `role` on `side` moving the bone of rank `bone` under the part `parent` (-1 for the
 *  root): its capsule `length` long and `radius` wide along the way `way` it points from its bone's
 *  origin, its `mass`, and its joint at that origin in that way's frame, held by `limits`. */
export function capsulePart(
  [bone, parent]: readonly [number, number],
  [role, side]: readonly [RagdollRole, -1 | 0 | 1],
  [way, length, radius, mass]: readonly [keyof typeof POINTING, number, number, number],
  limits: Limits,
): RagdollPart {
  const { turn, twist, plane } = POINTING[way]
  return {
    bone,
    parent,
    role,
    side,
    center: twist.map((v) => (v * length) / 2),
    rotation: [...turn],
    radius,
    halfHeight: Math.max(0, length / 2 - radius),
    mass,
    joint: { position: [0, 0, 0], twistAxis: [...twist], planeAxis: [...plane], ...limits },
  }
}
