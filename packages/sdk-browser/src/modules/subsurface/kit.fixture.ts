// The subsurface scattering's kit: what the tests and fixtures outside its folder read of it beyond
// its doors (`./engine.ts`, `./world/engine.ts`) — its programs' and debug views' texts, and its
// frame's source, which a test reads for the clock its noise turns on. Light: no fake device, no
// session.
export { sssDebugPixelWgsl } from './debugPixel.ts'
export { SSS_VISUALIZE_WGSL } from './visualizeWgsl.ts'
export { sssArgsProgram, sssComputeProgram, sssRasterProgram } from './programs.ts'
export type { SubsurfaceShape } from './shape.ts'

/** The scattering's frame, for a test that reads which clock its noise turns on
 *  (`surfaceCache/lighting/phase.test.ts`). */
export const SUBSURFACE_FRAME_SOURCE = new URL('./frame.ts', import.meta.url)

/** The scattering's code, loaded as its family loads it (`session/host/families.ts`): for a test
 *  that serves the family itself (`frame/slots/passSlot.fixture.ts`, `servedFamily`). */
export const loadSubsurfaceCode = () => import('./subsurfaceCode.ts')
