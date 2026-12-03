// The translucent light volume's kit: what the tests and fixtures outside its folder read of it
// beyond its door (`./engine.ts`) — the text and bindings of its injection and of its filters —,
// and its code loaded as its family loads it. Production files alone: no fixture of a device.
export { INJECT_PROGRAM, injectProgram } from './injectWgsl.ts'
export { FILTER_PROGRAM } from './filterWgsl.ts'

/** The volume's code, loaded as its family loads it (`session/host/families.ts`): for a test that
 *  serves the family itself (`frame/slots/passSlot.fixture.ts`, `servedFamily`). */
export const loadTranslucentLightVolumeCode = () => import('./translucentLightVolumeCode.ts')
