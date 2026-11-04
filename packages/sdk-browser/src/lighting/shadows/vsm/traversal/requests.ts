/**
 * THE SHADOW VIEWS' REQUESTS, TO THE ENGINE'S ONE REQUEST PATH (`../../../../geometry/residency/descentRequests.ts`):
 * the descent asks for each leaf a view keeps (`traversalWgsl.ts`, `requestPage`) in its readout. The next
 * frame copies the requests at its start, before its descent clears them, and the streaming takes them
 * beside the views' readbacks (`vsmShadowRequestCuts`): every streaming page a shadow view needs is
 * asked, at the priority its category gives it, below the camera's.
 */
import {
  createDescentRequests,
  createRequestMerge,
  type DescentRequests,
} from '../../../../geometry/residency/descentRequests.ts'
import type { ViewReadbacks } from '../../../../geometry/residency/queueState.ts'
import type { VsmResources } from '../resources.ts'

const LABEL = 'vsm.descent.requests'

const requests = new WeakMap<VsmResources, DescentRequests>()
/** The set each session's shadows draw with: what the streaming reads their requests from. */
const sets = new WeakMap<object, VsmResources>()

/** The copy of the descent's readout `out` of `listCap` ranks into a buffer of the ring of `res`. */
export function encodeVsmDescentRequests(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  res: VsmResources,
  out: GPUBuffer,
  listCap: number,
) {
  let held = requests.get(res)
  if (held?.device !== device) {
    releaseVsmDescentRequests(res)
    held = createDescentRequests(device, LABEL)
    requests.set(res, held)
  }
  held.encode(encoder, out, listCap)
}

/** After the frame's submit: the copy maps. */
export function vsmDescentRequestsSubmitted(res: VsmResources | undefined) {
  if (res) requests.get(res)?.submitted()
}

export function releaseVsmDescentRequests(res: VsmResources) {
  requests.get(res)?.destroy()
  requests.delete(res)
}

/** Session `session` draws its shadows with the set `res`: the streaming reads its requests. */
export const noteVsmRequestSet = (session: object, res: VsmResources) => void sets.set(session, res)

const merge = createRequestMerge()
/** The views' readbacks `handed` with the shadow views' last requests behind them. */
export function vsmShadowRequestCuts(session: object, handed: ViewReadbacks): ViewReadbacks {
  const res = sets.get(session)
  return merge(session, handed, res && requests.get(res)?.landed)
}
