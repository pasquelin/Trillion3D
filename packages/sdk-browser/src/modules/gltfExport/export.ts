/**
 * A SCENE AS A GLTF 2.0 FILE (`scene.exportGlb`, `scene.exportGltf`): the hierarchy and its poses,
 * each mesh's geometry from the lists the page holds, the materials, their pictures as PNG, the
 * lights, the cameras and the clips it is given, with their events — what an editor or another
 * engine reads back. A compiled model has no vertices on the CPU: it is listed in `skipped` with
 * everything else the export leaves out or writes otherwise (`GltfSkipReason`), never refused.
 * The walk is `nodes.ts`, the clips `animations.ts`; the binary container `glb.ts`.
 */
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { Clip } from '../../../../sdk-core/src/world/animation/engine.ts'
import { GltfWriter, type GltfDocument } from './document.ts'
import { exportContext, type GltfBoundClip, type GltfSkipped } from './context.ts'
import { writeScene } from './nodes.ts'
import { bindClips } from './animationTargets.ts'
import { writeAnimations } from './animations.ts'
import { writtenChildren } from '../../session/saved/write.ts'
import { packGlb } from './glb.ts'

/** What `scene.exportGlb` and `scene.exportGltf` may be told; every field is optional. */
export interface GltfExportOptions {
  /** A camera written as a node of its own at its world pose, when the export does not hold it
   *  already: `world.camera` most often. */
  camera?: Camera
  /** The address `exportGltf` names its buffer by, beside the document; `'scene.bin'` unset. */
  bufferUri?: string
  /** The clips written as the document's animations, each track on the node the mixer that plays
   *  it binds it to (`node.position`, `.quaternion`, `.scale`, `.morphTargetInfluences`): a clip
   *  with its mixer's root (`{ clip, root }`), or a clip alone, played by a mixer on the exported
   *  root. Each keeps its `duration`, and its events are its animation's `extras.events`, which the
   *  compiler reads back (`Clip.events`). A track glTF has no channel for is listed in `skipped`.
   *  @defaultValue [] */
  animations?: readonly (Clip | GltfBoundClip)[]
}

/** A binary glTF file (`scene.exportGlb`) and what it left out. */
export interface GlbExport {
  /** The `.glb` file's bytes. */
  glb: Uint8Array
  /** What the export left out or wrote otherwise than the engine draws it. */
  skipped: GltfSkipped[]
}

/** A glTF document and its buffer (`scene.exportGltf`), and what it left out. */
export interface GltfExport {
  /** The `.gltf` document; its one buffer, when it has one, is named `bufferUri`. */
  json: GltfDocument
  /** The bytes of each buffer the document lists: the one buffer, or none. */
  buffers: Uint8Array[]
  /** What the export left out or wrote otherwise than the engine draws it. */
  skipped: GltfSkipped[]
}

/** A terrain as an export reads it: each present component at its finest, made for the export. */
type ExportedTerrain = Object3D & { isTerrain?: true; _exportMeshes(): Mesh[] }

/** The children of each node an export writes, read once each (`children`): those a save writes
 *  (`writtenChildren`), and before them a terrain's components at their finest, made for the
 *  export — what Unreal's glTF exporter writes of a landscape, each component at its export level,
 *  0 by default (`FGLTFLandscapeMeshConverter`); never the meshes, keepers and collision the
 *  terrain draws with. */
function exportedChildren() {
  const read = new Map<Object3D, readonly Object3D[]>()
  return (o: Object3D) => {
    let children = read.get(o)
    if (!children) {
      const land = o as ExportedTerrain
      children = land.isTerrain
        ? [...land._exportMeshes(), ...writtenChildren(o)]
        : writtenChildren(o)
      read.set(o, children)
    }
    return children
  }
}

/** Every node below `tops` the export writes, `tops` included. */
function collect(tops: readonly Object3D[], children: (o: Object3D) => readonly Object3D[]) {
  const found = new Set<Object3D>()
  const visit = (o: Object3D) => {
    found.add(o)
    children(o).forEach(visit)
  }
  tops.forEach(visit)
  return found
}

/** The document of `root` — the scene's top nodes when it is a scene, else `root` itself — its
 *  buffer, and what it skipped. Every mesh's vertices are read first, a loaded one's included. */
async function documentOf(root: Object3D, options: GltfExportOptions) {
  root.updateWorldMatrix(true, true)
  options.camera?.updateWorldMatrix(true, false)
  const children = exportedChildren()
  const tops = (root as { isScene?: boolean }).isScene ? children(root) : [root]
  const exported = collect(tops, children)
  const meshes = [...exported].filter((o) => (o as Mesh).isMesh) as Mesh[]
  await Promise.all(meshes.map((mesh) => mesh.geometry.loadVertices()))
  const context = exportContext(new GltfWriter(), exported, children)
  // The nodes a channel moves are known before the walk: it writes them by their parts.
  const clips = bindClips(context, root, options.animations ?? [])
  writeScene(context, tops, options.camera)
  writeAnimations(context, clips)
  return { ...(await context.writer.finish()), skipped: context.skipped }
}

/** `root` as a binary glTF 2.0 file (`.glb`). */
export async function exportGlb(
  root: Object3D,
  options: GltfExportOptions = {},
): Promise<GlbExport> {
  const { json, bin, skipped } = await documentOf(root, options)
  return { glb: packGlb(json, bin), skipped }
}

/** `root` as a glTF 2.0 document and its buffer, the buffer named `options.bufferUri`. */
export async function exportGltf(
  root: Object3D,
  options: GltfExportOptions = {},
): Promise<GltfExport> {
  const { json, bin, skipped } = await documentOf(root, options)
  if (json.buffers) json.buffers[0].uri = options.bufferUri ?? 'scene.bin'
  return { json, buffers: json.buffers ? [bin] : [], skipped }
}
