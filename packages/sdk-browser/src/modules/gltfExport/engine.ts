/**
 * The glTF export's door to the core: the types of an export's options and answers, which a world's
 * scene names (`scene.exportGlb`, `scene.exportGltf`). The writer is the `gltfExport` family's
 * (`./export.ts`), fetched by the first export; the module's word is read through
 * `world/engine.ts`. Tests read the rest through the kit (`./kit.fixture.ts`).
 */
export type { GlbExport, GltfExport, GltfExportOptions } from './export.ts'
