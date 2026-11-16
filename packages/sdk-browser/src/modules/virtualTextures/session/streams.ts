import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { settingsWritten } from '../../../../../sdk-core/src/contracts/settingRules.ts'

/**
 * Whether the virtual textures module lets the session stream its textures: the world's word, read
 * live (`EngineContext.virtualTexturesGate`); absent — a session no world opened —, it does. The one
 * reading the scene's programs' feedback variant (`wantsFeedback`), the image's publish of its
 * feedback, the seat's passes and warm-up asks (`SeatOptions.streams`), the pools' growth, the
 * barrier's convergence and the settling's wait for the tiles named share.
 */
export const texturesStream = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  rt.context.virtualTexturesGate?.drawn !== false

/**
 * The module stopped: the session's seat lets go of what it asked and heard (`WebgpuTileStreamer.rest`),
 * the pages and what they hold kept — the device's, which every seat reads. Whether the session held
 * something of the streaming: asks or pending tiles let go, or a feedback target its programs write,
 * which the next image's entry gives back as the programs that write none land (`followFeedback`).
 */
function restTextures(rt: WebgpuPagesRuntime) {
  const asked = rt.vis.textures?.rest() ?? false
  return asked || rt.vis.writesFeedback
}

/**
 * The virtual textures module turned, or the session opened under its word
 * (`Engine.followVirtualTextures`): the session follows it (`texturesStream`). Off, what it holds of
 * the streaming given back (`restTextures`), its views drawn again once where it held some: each
 * texture drawn from what its pages hold, the programs of a scene that streams nothing swapped in
 * with no frame held; on, its views drawn again once, the next image's entry asking the programs
 * that write the feedback and its passes serving what it names, as a session's first. Whether its
 * image may change: the module's life asks one then.
 */
export function followVirtualTextures(rt: WebgpuPagesRuntime) {
  const changed = texturesStream(rt) || restTextures(rt)
  if (changed) settingsWritten(rt.context)
  return changed
}
