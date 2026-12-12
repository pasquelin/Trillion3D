// The records the nearest translucent layer's sun shadow writes in place at each image that projects onto it
// (`pagedShadowFrontShadow.ts`), and their let-go at the frame's end (`pagedShadowFrameEnd.ts`): a module of their own, which
// the frame's end reads without loading the projection.
import { frameRecord } from '../../../../frame/frameRecord.ts'
import type { PagedShadowProjectionSource } from '../projection/projectionPass.ts'
import type { FrontShadowPackInputs } from '../projection/frontShadowPack.ts'
import type { DenoiseView } from '../denoise/denoisePass.ts'

/** The front layer as the projection reads a source (`PagedShadowProjectionSource`), written in place by each image that projects
 *  onto it. */
export const frontSource: PagedShadowProjectionSource = frameRecord({
  depth: undefined as never,
  normalRough: undefined as never,
  flags: undefined as never,
  subsurface: undefined as never,
  lobes: undefined as never,
})

/** What a front layer's last projection packed from (`FrontShadowHeld`): its mask, its traced radiance and the band's row, its
 *  flags. */
export interface FrontShadowHeld {
  mask: GPUTexture | undefined
  traced: GPUTextureView | undefined
  flags: GPUTextureView | undefined
  row: number
  /** Whether the front pass that drew the layer drew with the shaded stage variant (`FrontLayer.drawnShaded`). */
  shaded: boolean
}

/** What this image would project and pack from, written in place by each image. */
export const frontNow: FrontShadowHeld = frameRecord({
  mask: undefined,
  traced: undefined,
  flags: undefined,
  row: -1,
  shaded: false,
})

/** What the pack of the layer's shares reads and writes (`FrontShadowPackInputs`), written in place by each image that packs it. */
export const frontPack: FrontShadowPackInputs = frameRecord({
  mask: undefined as never,
  depth: undefined as never,
  flags: undefined as never,
  traced: undefined as never,
  width: 0,
  height: 0,
})

/** The denoise of the front layer's mask (`denoiseFrontSuns`): the image's camera and size over the layer's depth and normals, its
 *  suns' passes alone, written in place by each image that denoises it. */
export const frontDenoise = frameRecord({
  view: {
    view: undefined as never,
    projection: undefined as never,
    width: 0,
    height: 0,
    depth: undefined as never,
    normals: undefined as never,
    gate: undefined as never,
  } as DenoiseView,
  iterations: { suns: 0, locals: 0 },
})

/** What the records of the layer's shadow named of the image let go at its end (`endFrameScratch`): the layer's views, its mask, the
 *  traced radiance and the camera, the size and the gate of the denoise, written again by the next image that projects onto it —
 *  where they kept them past a stretch of images with no shadow on the layer, transparents removed or a session closed. */
export function letGoFrontSunShadow() {
  frontSource.depth = frontSource.normalRough = frontSource.flags = undefined as never
  frontSource.subsurface = frontSource.lobes = undefined as never
  frontPack.mask = frontPack.depth = frontPack.flags = frontPack.traced = undefined as never
  frontNow.mask = frontNow.traced = frontNow.flags = undefined
  const { view } = frontDenoise
  view.view = view.projection = view.depth = view.normals = view.gate = undefined as never
}
