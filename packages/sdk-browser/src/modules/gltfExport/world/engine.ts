/**
 * The glTF export's world door to the core: the refusal of an export of a world's scene while that
 * world's module is off (`refuseGltfExportOff`), which `scene.exportGlb` and `scene.exportGltf` make
 * before the writer's code is fetched and again as it arrives. It reaches none of the writer: that
 * is the `gltfExport` family's (`check:module-borders`).
 */
export { refuseGltfExportOff } from './word.ts'
