/** The guides' kit: what the tests and fixtures outside the module read of it beyond its other
 *  doors — the guides a set holds, a packing's two vertex buffers and an empty packing, an
 *  image of the guide pass encoded, and its shader text.
 *  Test code (`*.fixture.ts`): only a test, a fixture, `bench/`, `scripts/` or `tests/` may import
 *  it (`check:module-borders`). */
export { guidesHeld } from './guideSet.ts'
export { createVertexPair } from './vertexPair.ts'
export { createGuidePacking } from './guidePack.ts'
export { encodeImage } from './guidePass.fixture.ts'
export { GUIDE_WGSL } from './guideShaders.ts'
export { GRID_WGSL } from './guideGridShader.ts'
