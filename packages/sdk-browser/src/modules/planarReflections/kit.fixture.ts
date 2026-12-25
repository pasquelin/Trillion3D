// The planar reflections' kit: what the tests and fixtures outside their folder read of them beyond
// their door (`./engine.ts`) — the text of their prefilter and of their composite —, and their code
// loaded as its family loads it. Production files alone: no fixture of a device.
export { PLANAR_ENVIRONMENT_CODE } from './environmentWgsl.ts'
export { PLANAR_COMPOSITE_CODE, PLANAR_PREFILTER_CODE } from './wgsl.ts'

/** The planar reflections' code, loaded as its family loads it (`session/host/families.ts`): for a
 *  test that serves the family itself (`frame/slots/passSlot.fixture.ts`, `servedFamily`). */
export const loadPlanarReflectionsCode = () => import('./planarReflectionsCode.ts')
