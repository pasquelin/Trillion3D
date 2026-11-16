// The reflection captures' kit: what the tests and fixtures outside their folder read of them
// beyond their door (`./engine.ts`) — the text of their face copy and of their diffuse light —, and
// their code loaded as its family loads it. Production files alone: no fixture of a device.
export { CAPTURE_COPY_CODE, CAPTURE_DIFFUSE_CODE } from './captureWgsl.ts'

/** The captures' code, loaded as its family loads it (`session/host/families.ts`): for a test that
 *  serves the family itself (`frame/slots/passSlot.fixture.ts`, `servedFamily`). */
export const loadReflectionCapturesCode = () => import('./reflectionCapturesCode.ts')
