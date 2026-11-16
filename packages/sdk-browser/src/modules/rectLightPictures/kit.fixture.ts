// The rectangle lights' pictures' kit: what tests outside their folder read of them beyond their
// door (`./engine.ts`) — the texts of the passes that draw, copy, filter, mip and clear the atlas, which
// the engine's sweep of every WGSL text reads (`gpu/core/engineShaders.rectLightAtlas.fixture.ts`).
// Light: it re-exports no fixture.
export { ADD_WGSL, CLEAR_WGSL, COPY_WGSL, FILTER_WGSL, PICTURE_MIP_WGSL } from './passWgsl.ts'
