// The glTF export's kit: what the tests and fixtures outside its folder read of it beyond its doors
// (`./engine.ts`, `./world/engine.ts`) — the material extensions whose maps it writes, a written
// file's reading back and the document's type.
export { EXTENSION_MAPS } from './materialExtensions.ts'
export { accessorValues, readGlb } from './glb.fixture.ts'
export type { GltfDocument } from './document.ts'
