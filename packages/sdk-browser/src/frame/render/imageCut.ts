import type { WebgpuPagesCore } from '../backend/runtime.ts'
import { cutImage } from './encoder.ts'

/**
 * THE IMAGE CUT AT ITS FILLS. An image mostly redoes a bounded share of the world's work: the slabs
 * of the world field the camera uncovered, the imprints its budget captures, the shadow pages
 * that changed. A fill does at once what images otherwise spread or never do again: the world field composited whole — its first composite, its resources made anew, its settings
 * changed, too many regions (`encodeDistanceFields` says so) —, or every shadow page of a view drawn
 * into a cache that holds no frame of that view's (`shadowsFill`). Added to the rest of the image in
 * one command buffer, the fills can run longer than the system lets a command buffer hold the GPU —
 * macOS's watchdog ends it
 * (`kIOGPUCommandBufferCallbackErrorImpactingInteractivity`) and the device is lost. A fill therefore
 * ends the part it is encoded in: the image is cut after a field composited whole, and before and
 * after shadow maps drawn from nothing (`encodeDirectLights`), each part a command buffer of its own,
 * all submitted once the image is whole, in order (`cutImage`), as the reference splits a command
 * list past a count of commands (`D3D12.MaxCommandsPerCommandList`, "too many commands in a single
 * command list can cause TDRs"). The image is the same, command for command, every write ahead of its
 * first part.
 *
 * The cut follows the work the image encodes, never the state its view is in: an image that fills
 * nothing is one command buffer — a view still loading (`../loop/firstImage.ts`) or not —, and no
 * cut follows a stage that encoded no fill. A world that has composited its field and drawn its
 * shadows once in each of its views submits one command buffer an image, whatever its sun does — a
 * sun that turns draws its own maps again (`PagedShadowLightCache.updateClipmap`), the cache keeping its
 * frame —, and an image fills again only where the field is composited whole or the shadows' cache
 * began again, wholly or for its view (`PagedShadowCacheManager.restart`: a setting of the pages, a set made
 * anew, a frame that shadowed nothing, an image dropped after its plan, a descent budget raised past
 * a raster, a raster skipped — every image while the shadows' tessellation compiles —, a plan
 * dropped (its tables grown while their programs compile), a view's sun clipmap made anew: left
 * unasked past `shadowCacheMaxLightAgeSinceLastRequest` images of other views, a cube
 * capture's faces or a mirror long out of sight): the image of each view once, the next one keeping
 * what it drew (`keepFrameForNext`). The field's debug settings that composite a clipmap whole at
 * each of its turns — `worldFieldPartialUpdates` off, `worldFieldForceFullUpdate`,
 * `worldFieldForceRecacheOnStreaming` — make every image that composites one a fill, cut
 * after it: a submit more an image, beside the whole clipmap's work the setting asks of it. An image
 * that fills nothing pays the walk of its clipmaps' plans, a few reads of its shadow plan and one
 * look-up of its view in the cache: no encoder, no allocation.
 */

/** Whether this image's shadow plan fills its maps: it draws maps into a cache that holds no frame of
 *  its view's, `view` (`PagedShadowCacheManager.hasPreviousFrame`) — their first image, the first after the
 *  cache began again for it (`PagedShadowCacheManager.restart`), or a view's first beside others that kept
 *  theirs (a mirror's drawn before the main view, a second pane): its own suns' clipmaps all drawn
 *  now. A plan that overflowed keeps no frame and is no fill, nor a cache turned off, which draws
 *  every page every image; before the image's plan (`planPagedShadowFrame`, made with the light lists),
 *  none. */
export function shadowsFill(pagedShadow: WebgpuPagesCore['lights']['pagedShadow'], view: string) {
  if (!pagedShadow?.plan) return false
  const { plan, state } = pagedShadow
  if (plan.overflow || plan.projectionCount === 0) return false
  return state.cache.cacheEnabled && !state.cache.hasPreviousFrame(view)
}

/** The part the image goes on in at the edge of a fill: a new one where `fill` (`cutImage`), else
 *  `encoder` itself. */
export const cutAtFill = (
  rt: WebgpuPagesCore,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  fill: boolean,
) => (fill ? cutImage(rt, device, encoder) : encoder)
