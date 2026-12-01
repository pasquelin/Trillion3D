/**
 * THE WALK OF AN EXPORT: each node in order, its local pose — its position, rotation and scale,
 * or its matrix where it is posed by one — and what it carries: a mesh and its morph weights, the
 * placements of an instanced mesh, a light, a camera, its visibility (`KHR_node_visibility`), the
 * page's `userData` as `extras`. A top node standing under a moved parent is written at its world
 * matrix, so the export stands where the scene shows it. A node a clip's channel moves
 * (`animationTargets.ts`) is written by its own parts, as glTF animates no matrix — read from its
 * matrix where it is posed by one —, under a node of its parent's world matrix where it is a top
 * node under a moved parent; a light so moved is aimed by a turned child (`lights.ts`). `helper`
 * marks are left out, and so is what a loaded model's file carried (`loaded-model`): the model's
 * node stays, with its manifest address, and what the page placed under it is written like any
 * child. A terrain is written as its present components at their finest, never the meshes it draws
 * with (`export.ts`, `exportedChildren`).
 */
import { heldFolders } from '../../geometry/streaming/heldFolders.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import {
  shownPlacements,
  type InstancedMesh,
} from '../../../../sdk-core/src/world/object/instancedMesh.ts'
import type { Light } from '../../../../sdk-core/src/world/light/light.ts'
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { sameElements, sameLinearNear } from '../../../../math/src/matrix/matrixElements.ts'
import { jsonCopy } from '../../../../sdk-core/src/runtime/jsonCopy.ts'
import type { GltfNode } from './document.ts'
import { skip, type ExportContext } from './context.ts'
import { instancesOf, meshOf, writeSkins } from './meshes.ts'
import { nodeWeights } from './morphs.ts'
import { writeLight } from './lights.ts'
import { cameraNode, cameraOf } from './cameras.ts'

/** A loaded model as the walk reads it: its address. */
type Model = Object3D & { isLoadedModel?: boolean; record: { manifestUrl: string } }

const isIdentity = (m: ArrayLike<number>) => sameElements(IDENTITY_MATRIX4, m)

/** A pose of position `t`, rotation `r` and scale `s`, each part left out at rest. */
const partsOf = (t: Vector3, r: Quaternion, s: Vector3): GltfNode => ({
  ...((t.x || t.y || t.z) && { translation: t.toArray() }),
  ...((r.x || r.y || r.z || r.w !== 1) && { rotation: r.toArray() }),
  ...((s.x !== 1 || s.y !== 1 || s.z !== 1) && { scale: s.toArray() }),
})
const posed = new Matrix4(),
  at = new Vector3(),
  turned = new Quaternion(),
  sized = new Vector3()

/** The world matrix of a top node's parent, `null` where it stands at the origin. */
function parentPlace(o: Object3D) {
  const parent = o.parent
  return !parent || isIdentity(parent.matrixWorld.elements) ? null : parent.matrixWorld.elements
}

/** `o`'s written pose: at its world matrix where it is a top node under a moved parent (`place`)
 *  no clip moves; else by its parts where its matrix follows them, or where a clip moves it
 *  (`animated`), as glTF animates no matrix — read from its matrix then, a shear its parts cannot
 *  hold told (`matrix-shear`) —; else by its matrix. */
function poseOf(
  context: ExportContext,
  o: Object3D,
  animated: boolean,
  place: ArrayLike<number> | null,
): GltfNode {
  if (place && !animated) return { matrix: Array.from(o.matrixWorld.elements) }
  if (o.matrixAutoUpdate) return partsOf(o.position, o.quaternion, o.scale)
  const matrix = o._matrixElements
  if (!animated) return isIdentity(matrix) ? {} : { matrix: Array.from(matrix) }
  posed.fromArray(matrix).decompose(at, turned, sized)
  if (!sameLinearNear(matrix, posed.compose(at, turned, sized).elements))
    skip(context, o, 'matrix-shear')
  return partsOf(at, turned, sized)
}

/** `mesh` on `node`: its glTF mesh, its morph weights where they differ from the glTF mesh's, its
 *  skin when every bone is exported, its placements. */
function writeMesh(context: ExportContext, mesh: Mesh, node: GltfNode) {
  const shown = (mesh as InstancedMesh).isInstancedMesh
    ? shownPlacements(mesh as InstancedMesh)
    : null
  // An instanced mesh drawing no placement — none counted, or every one hidden — draws nothing: its
  // node stays, bare.
  if (shown && !shown.length) return
  const written = meshOf(context, mesh)
  if (!written) return
  node.mesh = written.rank
  const weights = nodeWeights(context, mesh, written.rank)
  if (weights) node.weights = weights
  if (written.skinned) context.skins.push([node, mesh.skeleton!])
  if (shown)
    node.extensions = { ...node.extensions, ...instancesOf(context, mesh as InstancedMesh, shown) }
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
    // A model compiled in the page has no address that outlives it (`held://`, the engine's own):
    // skipped with none written.
    const url = model.record.manifestUrl
    if (!heldFolders.holds(url)) extras.manifestUrl = url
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

/** Writes `o` and everything the export keeps below it; returns its node's rank — of the node of
 *  its parent's world matrix it stands under, a top node a clip moves under a moved parent. */
function writeNode(context: ExportContext, o: Object3D, top: boolean): number {
  const nodes = context.writer.json.nodes!,
    animated = context.animated.has(o),
    place = top ? parentPlace(o) : null
  // A top node under a moved parent stands at its world matrix, or, moved by a clip, under it.
  const outer = place && animated ? nodes.push({ matrix: Array.from(place) }) - 1 : undefined
  const node: GltfNode = { ...(o.name && { name: o.name }), ...poseOf(context, o, animated, place) }
  const rank = nodes.push(node) - 1
  if (outer !== undefined) nodes[outer].children = [rank]
  context.nodes.set(o, rank)
  writeContent(context, o, node)
  const below = context.children(o)
  const aimed = (o as Light).isLight
    ? writeLight(context, o as Light, node, below.length)
    : undefined
  const children = below.map((child) => writeNode(context, child, false))
  if (aimed) children.push(nodes.push(aimed) - 1)
  if (children.length) node.children = children
  return outer ?? rank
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
