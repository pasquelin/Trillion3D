// THE DISPLACEMENT'S CODE, the `displacement` family (`session/host/families.ts`): the tessellation
// of the displaced surfaces — the instance a raster holds, its programs, resources, losses and
// kernels, the patterns' table, the shadow maps' chain over it —, lent to the renderer as it loads
// (`lendTessellation`: the follow of a raster's instance, which the raster's binning and dicing run,
// and the shadow maps' chain, which their render runs); the programs the first image binds of it,
// asked by the pass slots once it arrived; and what the module's stop and a session's close give
// back (`frame/slots/run.ts`). What the frame reads of the tessellation while this is absent —
// whether an image tessellates, its input, the uniform's word, the displaced shading variants — is
// the visibility's (`visibility/tessellation/`, `./engine.ts`).
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { followTessellationReady, takeFollowed } from '../../visibility/tessellation/ready.ts'
import { tessellationAsked, tessellationDrawable } from '../../visibility/tessellation/wanted.ts'
import { askVelocity } from '../../post/taa/velocityFrame.ts'
import { followTessellation } from './follow.ts'
import { createTessellationPrograms } from './programs.ts'
import { lendTessellation } from './lent.ts'
import { releaseDisplacement } from './release.ts'
import { shadowChainPrograms, vsmShadowTessellation } from './shadows/shadowChain.ts'

/**
 * What the image that tessellates binds of it, asked at a frame's entry once the code arrived
 * (`PassSlotCode.ask`): the raster's instance made at the capacity the settings ask, and the
 * image's word on the tessellation (`followTessellationReady`) — its kernels, the displaced shading
 * variants and the velocity's displaced program asked before the session's first image, swapped in
 * after it — with the velocity's program the word chooses. A frame's entry does it itself before
 * the pass slots (`followTessellationReady`, `askVelocity`, `ensureGpuRaster`), and this one finds
 * the word followed (`takeFollowed`) and works none of it out a second time; it makes them for the
 * first image where the code arrived after the preparation's last entry, whose end waits for them
 * (`finishPreparation`). Nothing where the image may not tessellate.
 */
function askTessellation(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (!tessellationDrawable(rt) || takeFollowed(rt)) return
  rt.vis.gpuRaster?.followTessellation(device, tessellationAsked(rt))
  followTessellationReady(rt, device)
  askVelocity(rt, device)
}

export const passSlot: PassSlotCode = {
  ask: askTessellation,
  release: releaseDisplacement,
}

lendTessellation({
  follow: followTessellation,
  programs: createTessellationPrograms,
  shadow: vsmShadowTessellation,
  shadowPrograms: shadowChainPrograms,
})
