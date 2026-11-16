import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { followAtlasModule } from '../../../frame/slots/moduleFollow.ts'
import { wantsFeedback, wearsTextures } from '../../../frame/prepare/feedbackVariant.ts'
import { texturesStream } from '../session/streams.ts'

/**
 * The module stopped: the session's seat lets go of what it asked and heard (`WebgpuTileStreamer.rest`),
 * the pages and what they hold kept — the device's, which every seat reads. Whether the session held
 * something of the streaming: asks or pending tiles let go, or a feedback target its programs write
 * and no longer want (`wantsFeedback`: a diagnostic variant or the feedback A/B keeps its own), which
 * the next image's entry gives back as the programs that write none land (`followFeedback`).
 */
function restTextures(rt: WebgpuPagesRuntime) {
  const asked = rt.vis.textures?.rest() ?? false
  return asked || wantsFeedback(rt) !== rt.vis.writesFeedback
}

/**
 * The virtual textures module turned, or the session opened under its word
 * (`Engine.followModule('virtualTextures')`): the session follows it (`texturesStream`). Off, what it holds of
 * the streaming given back (`restTextures`), its views drawn again once where it held some: each
 * texture drawn from what its pages hold, the programs of a scene that streams nothing swapped in
 * with no frame held; on, its views drawn again once where the scene wears a texture
 * (`wearsTextures`), the next image's entry asking the programs that write the feedback and its
 * passes serving what it names, as a session's first. Whether its image may change: the module's
 * life asks one then.
 */
export const followVirtualTextures = (rt: WebgpuPagesRuntime) =>
  followAtlasModule(
    rt,
    texturesStream(rt),
    () => wearsTextures(rt),
    () => restTextures(rt),
  )
