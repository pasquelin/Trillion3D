import type { WebgpuPagesCore } from '../backend/runtime.ts'
import { cutImage } from './encoder.ts'

/**
 * THE COLD IMAGE, CUT AT ITS HEAVY STAGES. A world's first images do at once what its later ones
 * spread or never do again: the global distance field composited whole, the cards of every mesh
 * asked, every shadow page drawn from nothing. In one command buffer, that work can run longer than
 * the system lets a command buffer hold the GPU — macOS's watchdog ends it
 * (`kIOGPUCommandBufferCallbackErrorImpactingInteractivity`) and the device is lost. A cold image is
 * therefore cut after its geometry, after the distance fields, after the cards' capture and after the
 * shadow maps (`encodeDirectLights`): each part a command buffer of its own, all submitted once the
 * image is whole, in order (`cutImage`), as the reference splits a command list past a count of
 * commands (`D3D12.MaxCommandsPerCommandList`, "too many commands in a single command list can cause
 * TDRs"). The image is the same, command for command, every write ahead of its first part.
 *
 * An image is cold while it is withheld — the view still loading what its scene holds, nothing shown
 * (`../loop/firstImage.ts`) — or, from its shadow plan on (`planVsmFrame`, made with the light lists),
 * while that plan draws maps into a cache that holds no frame yet: their first image, or the first after
 * the cache began again. Such an image leaves its maps to the next (`keepFrameForNext`), which is no
 * longer cold for them. A world that has loaded and drawn its shadows once submits one command buffer
 * an image, as it always did: the cut costs it a few reads.
 */
function coldImage(rt: WebgpuPagesCore) {
  return rt.run.imageWithheld || shadowsFromNothing(rt.lights.vsm)
}

/** Whether this image's shadow plan draws maps into a cache that holds no frame: every page it shows
 *  is drawn now. A plan that overflowed keeps no frame either, and is no fill: never cut for it; nor a
 *  cache turned off, which draws every page every image. Before the image's plan, none. */
function shadowsFromNothing(vsm: WebgpuPagesCore['lights']['vsm']) {
  if (!vsm?.plan) return false
  const { plan, state } = vsm
  if (plan.overflow || plan.projectionCount === 0) return false
  return state.cache.cacheEnabled && state.cache.prevFrame === null
}

/** The part the image goes on in after a heavy stage: a new one where the image is cold
 *  (`coldImage`, `cutImage`), else `encoder` itself. */
export const cutColdImage = (rt: WebgpuPagesCore, device: GPUDevice, encoder: GPUCommandEncoder) =>
  coldImage(rt) ? cutImage(rt, device, encoder) : encoder
