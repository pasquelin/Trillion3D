import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { RevisedSet } from '../../../../sdk-core/src/runtime/revisedSet.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { LoadedModel } from './models/loadedModel.ts'
import { isDecalNode, isLightNode, isVolumeNode } from '../../scene/host/graph/kinds.ts'
import { rootedUnder } from '../../scene/host/world/rooted.ts'
import { PlacedObject } from '../../../../sdk-core/src/world/object/placedObjects.ts'
import { enteredWorld } from '../../placement/coplanar/placedSerial.ts'

/** What a world's members are kept in: what each node's children were when last compared, the
 *  meshes, models and volumes, and whether a light entered or left. The meshes and the models count
 *  their changes (`RevisedSet`): a reader that walked them knows in O(1) they hold the same since. */
type Members = {
  known: Map<Object3D, readonly Object3D[]>
  meshes: RevisedSet<Mesh>
  models: RevisedSet<LoadedModel>
  /** The meshes wearing a volume material: voxelised into the fog's volume, drawn as no surface. */
  volumes: Set<Mesh>
  /** The meshes wearing a decal material: projected onto the surfaces in their box, drawn as no
   *  surface. */
  decals: Set<Mesh>
  /** The planar reflections, cube captures and fog spheres: nodes the session draws an object of its own for, kept as
   *  they enter and leave, never looked for through the scene. */
  placedObjects: Set<PlacedObject<object>>
  /** The members written, or gone and back, since the last `take`: their domain is read again
   *  there, and those drawn are said `moved`. */
  retyped: Set<Mesh>
  /** Raised when a light entered or left: the session's light store is written again. */
  lit: boolean
  /** How many times a `take` found the scene's shape changed: a node entered, left or moved to
   *  another parent — where a loaded model hangs among the page's nodes may differ since. */
  shape: number
  /** The children found under a parent that did not hold them at the last take, so far; but for one
   *  that brings only nodes with no row yet, counted as they take theirs. */
  hung: number
  /** Whether the session draws a mesh or a model from rows it holds already. */
  draws: (node: Object3D) => boolean
  /** Told each loaded model the scene holds once it is listed. */
  listed: (model: LoadedModel) => void
}

/** What a `take` found entered and left: the drawn meshes, and the loaded models; and the meshes
 *  drawn all along that are read again (`moved`). */
type Taken = {
  added: Mesh[]
  removed: Mesh[]
  moved: Mesh[]
  entered: LoadedModel[]
  left: LoadedModel[]
}

/** `node`'s subtree joins the members. What hangs from its parent is counted (`Members.hung`). */
function enter(members: Members, node: Object3D, taken: Taken) {
  let drawn = false,
    coming = false
  const row = (child: Object3D) => {
    if (members.draws(child)) drawn = true
    else coming = true
  }
  node.traverse((child) => {
    members.known.set(child, child.children)
    members.lit ||= isLightNode(child)
    if (child instanceof PlacedObject) members.placedObjects.add(child)
    if ((child as Mesh).isMesh) {
      const apart = apartOf(members, child)
      if (!apart) row(child)
      if (apart) apart.add(child as Mesh)
      else if (!members.meshes.has(child as Mesh)) {
        members.meshes.add(child as Mesh)
        taken.added.push(child as Mesh)
        enteredWorld(child)
      }
    }
    if (!(child as LoadedModel).isLoadedModel) return
    row(child)
    if (members.models.has(child as LoadedModel)) return
    members.models.add(child as LoadedModel)
    // A model moved to another parent keeps its number: no row of it is looked at again.
    if (!taken.left.includes(child as LoadedModel)) enteredWorld(child)
    taken.entered.push(child as LoadedModel)
    members.listed(child as LoadedModel)
  })
  if (drawn || !coming) members.hung++
}

/** What left with `node`: the subtree as it was known, never read again from the node, which may
 *  be destroyed by now. */
function leave(members: Members, node: Object3D, taken: Taken) {
  const children = members.known.get(node) ?? []
  members.known.delete(node)
  members.lit ||= isLightNode(node)
  if (members.meshes.delete(node as Mesh)) taken.removed.push(node as Mesh)
  members.volumes.delete(node as Mesh)
  members.decals.delete(node as Mesh)
  members.placedObjects.delete(node as PlacedObject<object>)
  members.retyped.delete(node as Mesh)
  if (members.models.delete(node as LoadedModel)) taken.left.push(node as LoadedModel)
  for (const child of children) leave(members, child, taken)
}

/** The set a node is kept in apart from the drawn meshes, by its material's domain: the volumes or
 *  the decals; none for a node drawn as a surface. */
const apartOf = (members: Members, node: object) =>
  isVolumeNode(node) ? members.volumes : isDecalNode(node) ? members.decals : undefined

/** A mesh whose material may have been written moves between the drawn meshes, the volumes and the
 *  decals where the material's domain changed; one drawn as before is read again. */
function retypeMembers(members: Members, { added, removed, moved }: Taken) {
  const { meshes, volumes, decals, retyped } = members
  for (const mesh of retyped) {
    const apart = apartOf(members, mesh)
    const wasVolume = volumes.delete(mesh),
      wasDecal = decals.delete(mesh)
    if (apart) {
      if (meshes.delete(mesh)) removed.push(mesh)
      apart.add(mesh)
    } else if (wasVolume || wasDecal) {
      meshes.add(mesh)
      added.push(mesh)
      enteredWorld(mesh)
    } else moved.push(mesh)
  }
  retyped.clear()
}

/** `mesh`, a member, is read again at the next `take`. */
function retype({ meshes, volumes, decals, retyped }: Members, mesh: Mesh) {
  if (meshes.has(mesh) || volumes.has(mesh) || decals.has(mesh)) retyped.add(mesh)
}

/** `node` entered the scene: compared at the next `take` when it is known — it left and came back
 *  since —, otherwise entered whole with its parent, at no cost of its own. One back under the same
 *  parent neither left nor entered by the children compared, yet nobody was told what was written
 *  to it meanwhile: a mesh is read again and placed after the others, a model listed again. The children it had
 *  at the last `take`, none for one not known. */
function cameBack(members: Members, changed: Set<Object3D>, node: Object3D) {
  const before = members.known.get(node)
  if (!before) return
  changed.add(node)
  retype(members, node as Mesh)
  if (members.meshes.has(node as Mesh)) enteredWorld(node)
  if (members.models.has(node as LoadedModel)) members.listed(node as LoadedModel)
  return before
}

type Diff = {
  parent: Object3D
  inScene: boolean
  before: readonly Object3D[]
  now: readonly Object3D[]
}

/** Every subtree that left a changed parent leaves first, then every one that entered a parent still
 *  in the scene enters. */
function applyDiffs(members: Members, diffs: Diff[], taken: Taken) {
  for (const { before, now } of diffs) {
    const kept = new Set(now)
    for (const child of before) if (!kept.has(child)) leave(members, child, taken)
  }
  for (const { parent, inScene, before, now } of diffs) {
    if (!inScene) continue
    const held = new Set(before)
    for (const child of now) if (!held.has(child)) enter(members, child, taken)
    members.known.set(parent, now)
  }
}

/** What entered and left the scene since the last take, the parents whose children changed
 *  (`changed`) compared with what they held; the shape moved when one did (`Members.shape`). A
 *  node that moved to another parent is no node that left nor one that entered: a mesh is said
 *  `moved`, read again, as one that came back to the same parent or was written is. */
function takeMembers(
  members: Members,
  changed: Set<Object3D>,
  rooted: (node: Object3D) => boolean,
) {
  const { known, meshes, models } = members
  const taken: Taken = { added: [], removed: [], moved: [], entered: [], left: [] }
  members.lit = false
  // A parent destroyed since it was heard holds nothing in the scene any more.
  const diffs = [...changed].map((parent) => {
    const inScene = parent._alive && rooted(parent)
    return {
      parent,
      inScene,
      before: known.get(parent) ?? [],
      now: inScene ? parent.children : [],
    }
  })
  if (changed.size) members.shape++
  changed.clear()
  applyDiffs(members, diffs, taken)
  retypeMembers(members, taken)
  const { entered, left, added, removed } = taken
  // A mesh that left and came back: moved, its row kept.
  const back = added.length && removed.length ? new Set(removed) : undefined
  // A model that left and came back: moved, neither.
  const backModels = entered.length && left.length ? new Set(left) : undefined
  return {
    added: back ? added.filter((mesh) => !back.has(mesh)) : added,
    moved: back ? taken.moved.concat(added.filter((mesh) => back.has(mesh))) : taken.moved,
    removed: removed.filter((mesh) => !meshes.has(mesh)),
    lights: members.lit,
    /** The loaded models that entered and those that left, a model moved neither. */
    models: {
      added: backModels ? entered.filter((model) => !backModels.has(model)) : entered,
      removed: left.length ? left.filter((model) => !models.has(model)) : left,
    },
  }
}

/** The members of a scene nothing entered yet. */
const noMembers = (listed: Members['listed'], draws: Members['draws']): Members => ({
  known: new Map(),
  meshes: new RevisedSet(),
  models: new RevisedSet(),
  volumes: new Set(),
  decals: new Set(),
  placedObjects: new Set(),
  retyped: new Set(),
  lit: false,
  shape: 0,
  hung: 0,
  ...{ listed, draws },
})

/**
 * Who a world's scene draws — its meshes and its loaded models —, kept up to date from the
 * parents whose children changed: each is compared with the children it had, and only the
 * subtrees that left or entered are walked. Adding one mesh to a scene of ten thousand reads
 * the scene root's list of children, never the ten thousand subtrees.
 */
export function createWorldMembers(
  scene: Object3D,
  listed: Members['listed'],
  draws: Members['draws'] = () => false,
) {
  const members = noMembers(listed, draws)
  const { meshes, models, volumes, decals, retyped } = members
  const changed = new Set<Object3D>()
  const rooted = (node: Object3D) => rootedUnder(node, scene)
  return joined({
    meshes,
    volumes,
    decals,
    placedObjects: members.placedObjects,
    models,
    /** Whether a `take` would find a change: a parent's children, or a mesh to read
     *  again (`retyped`). */
    get pending() {
      return changed.size > 0 || retyped.size > 0
    },
    /** The revision of the scene's shape, as the last `take` found it (`Members.shape`). */
    get shape() {
      return members.shape
    },
    /** `Members.hung`: what hangs from a parent is posed by it from now on (`SceneLink.seatEpoch`). */
    get hung() {
      return members.hung
    },
    /** `mesh`'s material was written: its domain is read again at the next `take`. */
    retype: (mesh: Mesh) => retype(members, mesh),
    /** `model` was destroyed: no member any more, at once — the scene's shape moved —, whatever
     *  the next `take` finds. Whether it was one. */
    drop(model: LoadedModel) {
      if (!models.delete(model)) return false
      members.shape++
      return true
    },
    /** `parent`'s children changed: compared at the next `take`. */
    changed(parent: Object3D) {
      changed.add(parent)
    },
    /** `node` entered the scene (`cameBack`). */
    entered: (node: Object3D) => cameBack(members, changed, node),
    /**
     * What entered the scene and what left it since the last call. Every subtree that left any
     * changed parent leaves first, then every one that entered a parent still in the scene
     * enters: a node moved from one parent to another is both, and stays a member.
     */
    take: () => takeMembers(members, changed, rooted),
  })
}
