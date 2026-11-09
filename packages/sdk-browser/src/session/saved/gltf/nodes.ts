/**
 * THE WALK OF AN EXPORT: each node in order, its local pose — its position, rotation and scale,
 * or its matrix where it is posed by one — and what it carries: a mesh and its morph weights, the
 * placements of an instanced mesh, a light, a camera, its visibility (`KHR_node_visibility`), the
 * page's `userData` as `extras`. A top node standing under a moved parent is written at its world
 * matrix, so the export stands where the scene shows it. `helper` marks are left out, and so is
 * what a loaded model's file carried (`loaded-model`): the model's node stays, with its manifest
 * address, and what the page placed under it is written like any child.
 */
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { InstancedMesh } from '../../../../../sdk-core/src/world/object/instancedMesh.ts'
import type { Light } from '../../../../../sdk-core/src/world/light/light.ts'
import type { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { isSkinIndex } from '../../../../../sdk-core/src/world/geometry/skin.ts'
import { IDENTITY_MATRIX4 } from '../../../../../math/src/matrix/matrix4.ts'
import { jsonCopy } from '../../../../../sdk-core/src/runtime/jsonCopy.ts'
import { isHelper } from '../../world/helperMark.ts'
import type { GltfNode } from './document.ts'
import { skip, type ExportContext } from './context.ts'
import { instancesOf, meshOf, writeSkins } from './meshes.ts'
import { skinAccessors } from './attributes.ts'
import { nodeWeights } from './morphs.ts'
import { writeLight } from './lights.ts'
import { cameraNode, cameraOf } from './cameras.ts'

/** A loaded model as the walk reads it: its address, and which of its children its file carried. */
type Model = Object3D & {
  isLoadedModel?: boolean
  record: { manifestUrl: string }
  _fromFile(node: Object3D): boolean
}

const isIdentity = (m: ArrayLike<number>) => IDENTITY_MATRIX4.every((value, i) => m[i] === value)

/** The children of `o` an export writes: no `helper` mark, nothing a loaded model's file holds. */
export function exportedChildren(o: Object3D) {
  const model = o as Model
  return o.children.filter((c) => !isHelper(c) && !(model.isLoadedModel && model._fromFile(c)))
}

/** `o`'s pose from its parent: its parts where its matrix follows them, each left out at rest. */
function localPose(o: Object3D): GltfNode {
  if (!o.matrixAutoUpdate)
    return isIdentity(o._matrixElements) ? {} : { matrix: Array.from(o._matrixElements) }
  const { position: t, quaternion: r, scale: s } = o
  return {
    ...((t.x || t.y || t.z) && { translation: t.toArray() }),
    ...((r.x || r.y || r.z || r.w !== 1) && { rotation: r.toArray() }),
    ...((s.x !== 1 || s.y !== 1 || s.z !== 1) && { scale: s.toArray() }),
  }
}

/** A top node's pose: its own under a parent that stands at the origin, its world matrix under
 *  one that does not. */
function topPose(o: Object3D): GltfNode {
  const parent = o.parent
  if (!parent || isIdentity(parent.matrixWorld.elements)) return localPose(o)
  return { matrix: Array.from(o.matrixWorld.elements) }
}

/** `mesh` on `node`: its glTF mesh, its morph weights where they differ from the glTF mesh's, its
 *  skin when every bone is exported, its placements. */
function writeMesh(context: ExportContext, mesh: Mesh, node: GltfNode) {
  const instanced = (mesh as InstancedMesh).isInstancedMesh
  // An instanced mesh drawing no placement draws nothing: its node stays, bare.
  if (instanced && !(mesh as InstancedMesh).count) return
  const skeleton = mesh.skeleton
  const bent = !!skeleton?.bones.length && Object.keys(mesh.geometry.attributes).some(isSkinIndex)
  const held = bent && skeleton!.bones.every((bone) => context.exported.has(bone))
  if (bent && !held) skip(context, mesh, 'skin-outside')
  // Lists that do not pair bend nothing (`skinStreams` refuses them): the mesh is written unbent.
  const skinned = held && Object.keys(skinAccessors(context, mesh.geometry)).length > 0
  const rank = meshOf(context, mesh, skinned)
  if (rank === undefined) return
  node.mesh = rank
  const weights = nodeWeights(context, mesh, rank)
  if (weights) node.weights = weights
  if (skinned) context.skins.push([node, skeleton!])
  if (instanced)
    node.extensions = { ...node.extensions, ...instancesOf(context, mesh as InstancedMesh) }
}

/** What `o` carries besides its pose, on `node`. */
function writeContent(context: ExportContext, o: Object3D, node: GltfNode) {
  const model = o as Model
  const extras: Record<string, unknown> = {}
  if (Object.keys(o.userData).length)
    try {
      Object.assign(extras, jsonCopy(o.userData))
    } catch {
      // Data JSON cannot hold (a cycle, a big integer) stays the page's.
    }
  if (model.isLoadedModel) {
    extras.manifestUrl = model.record.manifestUrl
    skip(context, o, 'loaded-model')
  }
  if (Object.keys(extras).length) node.extras = extras
  if (!o.visible) {
    context.writer.use('KHR_node_visibility')
    node.extensions = { ...node.extensions, KHR_node_visibility: { visible: false } }
  }
  if ((o as Mesh).isMesh) writeMesh(context, o as Mesh, node)
  if ((o as Camera).isCamera) node.camera = cameraOf(context, o as Camera)
}

/** Writes `o` and everything the export keeps below it; returns its node's rank. */
function writeNode(context: ExportContext, o: Object3D, top: boolean): number {
  const nodes = context.writer.json.nodes!
  const node: GltfNode = { ...(o.name && { name: o.name }), ...(top ? topPose(o) : localPose(o)) }
  const rank = nodes.push(node) - 1
  context.nodes.set(o, rank)
  writeContent(context, o, node)
  const below = exportedChildren(o)
  const aimed = (o as Light).isLight
    ? writeLight(context, o as Light, node, below.length)
    : undefined
  const children = below.map((child) => writeNode(context, child, false))
  if (aimed) children.push(nodes.push(aimed) - 1)
  if (children.length) node.children = children
  return rank
}

/** Writes the nodes `tops` and everything below them as the document's one scene, `camera` as a
 *  node of its own when none of them holds it, then the skins their meshes are bent by. */
export function writeScene(context: ExportContext, tops: readonly Object3D[], camera?: Camera) {
  const json = context.writer.json
  const roots = tops.map((top) => writeNode(context, top, true))
  if (camera && !context.nodes.has(camera))
    roots.push(json.nodes!.push(cameraNode(context, camera)) - 1)
  json.scenes = [roots.length ? { nodes: roots } : {}]
  writeSkins(context)
}
