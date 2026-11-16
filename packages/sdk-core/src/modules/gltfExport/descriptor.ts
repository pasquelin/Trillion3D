import { defineModule } from '../descriptor.ts'

/**
 * The glTF export module: the writer of a world's scene, or a subtree of it, as a binary glTF 2.0
 * file or a glTF document and its buffer (`scene.exportGlb`, `scene.exportGltf`), its code fetched by
 * the first export. On unless a source switches it off, so a page that says nothing exports as it
 * always did. Off, an export of a world's scene is refused (`MODULE_OFF`) before anything is
 * fetched, and again where its code arrives after the stop; a world holds nothing of it between two
 * exports, so its stop has nothing to give back. A scene that is no world's exports whatever any
 * world says. It has no parts.
 */
export const GLTF_EXPORT_MODULE = defineModule({
  name: 'gltfExport',
  summary:
    "The glTF export: a world's scene, or a subtree of it, written as a .glb file or a .gltf document another tool reads back.",
  enabledByDefault: true,
  requires: [],
  parts: [],
})
