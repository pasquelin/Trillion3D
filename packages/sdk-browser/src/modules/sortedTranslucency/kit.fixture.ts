// The sorted translucency's kit: what the tests and fixtures outside its folder read of it beyond
// its door (`./engine.ts`) — the combination's text and walk, its pipelines, the frame's ask and the
// buffers' wait and release —, its code loaded as its family loads it, and its family fetched.
// Production files alone: no fixture of a device.
import { families } from '../../session/host/families.ts'

export {
  OIT_COMBINE_DUAL_WGSL,
  OIT_COMBINE_WGSL,
  OIT_INSERT_WGSL,
  OIT_WALK_WGSL,
} from './oitCombineWgsl.ts'
export { askOit } from './oitPass.ts'
export { disposeOit, oitBuffersAwaited, oitCombinePipelines } from './oitResources.ts'

/** The sorted translucency's code, loaded as its family loads it (`session/host/families.ts`): for
 *  a test that serves the family itself (`frame/slots/passSlot.fixture.ts`, `servedFamily`). */
export const loadSortedTranslucencyCode = () => import('./sortedTranslucencyCode.ts')

/** The `sortedTranslucency` family fetched as an image that wants it fetches it, and awaited: the
 *  renderer reads its code from then on (`sortedTranslucencyCode`), for a test that calls the
 *  renderer's steps without a session's frames. */
export async function sortedTranslucencyArrived() {
  const family = families.sortedTranslucency
  family.get()
  await family.settled()
}
