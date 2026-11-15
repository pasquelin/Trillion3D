/** The guides' kit: what the tests and fixtures outside the module read of it beyond its other
 *  doors — a packing's two vertex buffers and an empty packing, and the guide pass's shader text.
 *  Test code (`*.fixture.ts`): only a test, a fixture, `bench/`, `scripts/` or `tests/` may import
 *  it (`check:module-borders`). */
export { createVertexPair } from './vertexPair.ts'
export { createGuidePacking } from './guidePack.ts'
export { GUIDE_WGSL } from './guideShaders.ts'
